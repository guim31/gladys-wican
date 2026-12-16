// -----------------------------------------------------------------------------
// A fake WiCAN, faithful to the web server of the firmware (meatpiHQ/wican-fw,
// main/config_server.c): the same three GET routes, the same bodies (from
// test/fixtures/wican, built from the status fields of the firmware and the
// Kia EV6 profile of vehicle_profiles.json), `NONE` without a car profile,
// {"error":"No data available"} without AutoPID, 404 elsewhere.
//
// /autopid_data reproduces the firmware 4.x (main/autopid.c, autopid_init and
// autopid_update_values): it keeps one slot per PID, named after the first
// parameter of the PID, and fills the slots by position: past a PID with
// several parameters, the names no longer match and the values stay empty.
// With the Kia EV6 profile (7 PIDs, 66 parameters) only SPEED comes out.
// `allValues: true` plays a firmware that fills every parameter.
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
    pids: fixture('ev6-pids'),
  }),
  std: () => ({
    status: fixture('std-status'),
    carConfig: fixture('std-car-config'),
    values: fixture('std-autopid-data'),
  }),
};

export class FakeWican {
  /**
   * @param {'ev6' | 'std'} profile
   * @param {{ allValues?: boolean }} [options]
   */
  constructor(profile = 'ev6', { allValues = false } = {}) {
    Object.assign(this, PROFILES[profile]());
    this.allValues = allValues;
    this.asleep = false;
    this.requests = [];
  }

  get deviceId() {
    return this.status.device_id;
  }

  setVoltage(volts) {
    this.status.batt_voltage = `${volts.toFixed(1)}V`;
  }

  /** What /autopid_data returns: the slots of autopid_values that match. */
  autopidData() {
    if (this.allValues || !this.pids) return this.values;
    const slots = this.pids.map((parameters) => parameters[0]);
    const data = {};
    let index = 0;
    for (const parameters of this.pids) {
      for (const name of parameters) {
        if (slots[index] === name && name in this.values) data[name] = this.values[name];
        index += 1;
      }
    }
    // Values added by a test outside the profile: a PID of one parameter.
    for (const [name, value] of Object.entries(this.values)) {
      if (!this.pids.some((parameters) => parameters.includes(name))) data[name] = value;
    }
    return data;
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
        return json(this.autopidData());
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
  const [profile = 'ev6', port = '8080', mode] = process.argv.slice(3);
  const fake = new FakeWican(profile, { allValues: mode === 'all' });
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
