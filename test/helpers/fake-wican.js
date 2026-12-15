// -----------------------------------------------------------------------------
// A fake WiCAN, faithful to the web server of the firmware (meatpiHQ/wican-fw,
// main/config_server.c): the same three GET routes, the same bodies (from
// test/fixtures/wican, built from the status fields of the firmware and the
// Kia EV6 profile of vehicle_profiles.json), `NONE` without a car profile,
// {"error":"No data available"} without AutoPID, 404 elsewhere.
//
// Asleep, its Wi-Fi is down: a fetch fails as on a real network (no route to
// the host), and the HTTP server, when it serves, drops the connection.
//
// Used by the tests (`fetch`) and, through `node test/helpers/fake-wican.js
// --serve <profile> <port>`, as a real HTTP server for the checks in Docker.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/wican/${name}.json`, import.meta.url), 'utf8'));

export const PROFILES = {
  ev6: () => ({
    status: fixture('ev6-status'),
    carConfig: fixture('ev6-car-config'),
    values: fixture('ev6-autopid-data'),
  }),
  std: () => ({
    status: fixture('std-status'),
    carConfig: fixture('std-car-config'),
    values: fixture('std-autopid-data'),
  }),
};

export class FakeWican {
  /** @param {'ev6' | 'std'} profile */
  constructor(profile = 'ev6') {
    Object.assign(this, PROFILES[profile]());
    this.asleep = false;
    this.requests = [];
  }

  get deviceId() {
    return this.status.device_id;
  }

  setVoltage(volts) {
    this.status.batt_voltage = `${volts.toFixed(1)}V`;
  }

  /** The answer of the firmware to a GET, or null when asleep. */
  answer(path) {
    this.requests.push(path);
    if (this.asleep) return null;
    const json = (body) => ({
      status: 200,
      type: 'application/json',
      body: JSON.stringify(body),
    });
    switch (path) {
      case '/check_status':
        return json(this.status);
      case '/autopid_data':
        if (this.status.protocol !== 'auto_pid' || !this.values) {
          return json({ error: 'No data available' });
        }
        return json(this.values);
      case '/load_car_config':
        // autopid_get_config(): 500 when AutoPID is not running.
        if (this.status.protocol !== 'auto_pid') {
          return { status: 500, type: 'text/plain', body: 'Failed to generate JSON' };
        }
        return json(this.carConfig);
      default:
        return { status: 404, type: 'text/plain', body: 'Nothing matches the URI' };
    }
  }

  /** A `fetch` for the WicanClient. */
  fetch = async (url, options = {}) => {
    const { pathname } = new URL(url);
    if (options.signal?.aborted) throw options.signal.reason;
    const answer = this.answer(pathname);
    if (!answer) {
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect EHOSTUNREACH'), { code: 'EHOSTUNREACH' }),
      });
    }
    return new Response(answer.body, {
      status: answer.status,
      headers: { 'content-type': answer.type },
    });
  };

  /** A real HTTP server (the checks in Docker). */
  listen(port, host = '0.0.0.0') {
    const server = createServer((request, response) => {
      const answer = this.answer(new URL(request.url, 'http://x').pathname);
      if (!answer) {
        request.socket.destroy();
        return;
      }
      response.writeHead(answer.status, { 'content-type': answer.type });
      response.end(answer.body);
    });
    return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
  }
}

/** Routes every address to its fake WiCAN; an unknown address never answers. */
export function fakeNetwork(fakes) {
  return async (url, options) => {
    const { origin } = new URL(url);
    const fake = fakes[origin];
    if (!fake) {
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' }),
      });
    }
    return fake.fetch(url, options);
  };
}

// `node --test` runs this file too: it serves only when asked.
if (
  import.meta.url === pathToFileURL(process.argv[1] ?? '').href &&
  process.argv[2] === '--serve'
) {
  const [profile = 'ev6', port = '8080'] = process.argv.slice(3);
  const fake = new FakeWican(profile);
  // SIGUSR1 puts it to sleep, SIGUSR2 wakes it up.
  process.on('SIGUSR1', () => {
    fake.asleep = true;
  });
  process.on('SIGUSR2', () => {
    fake.asleep = false;
  });
  await fake.listen(Number(port));
  console.log(`Fake WiCAN (${profile}) on port ${port}`);
}
