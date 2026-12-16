// -----------------------------------------------------------------------------
// A test world: the SDK's fake Gladys, the real wiring (src/app.js), the real
// HTTP client of the adapter on fake WiCANs (test/helpers/fake-wican.js), a
// controlled clock, a /data in a temporary folder. No timers: the tests call
// world.cycle().
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { WicanClient } from '../../src/wican/client.js';
import { FakeWican, fakeNetwork } from './fake-wican.js';

process.env.LOG_LEVEL ??= 'silent';
process.env.TZ = 'Europe/Paris';

// 15/12/2026 09:00:00 Paris.
export const T0 = 1797321600000;

export const EV6 = 'http://192.0.2.21';
export const STD = 'http://192.0.2.22';

export async function createWorld({
  config = {},
  devices = [],
  dataDir,
  fakes = { [EV6]: new FakeWican('ev6', { allValues: true }) },
} = {}) {
  const clock = { now: T0 };
  const fake = createFakeGladys({
    config: { language: 'en', address: '192.0.2.21', ...config },
    devices,
  });
  const directory = dataDir ?? mkdtempSync(join(tmpdir(), 'gladys-wican-'));
  const network = fakeNetwork(fakes);
  const app = registerHandlers(fake, {
    store: new Store(directory),
    client: (baseUrl) => new WicanClient(baseUrl, { fetch: network }),
    timers: false,
    now: () => clock.now,
  });
  await fake.connect();
  await app.ready;
  const world = {
    fake: fake.fake,
    gladys: fake,
    app,
    hub: app.hub,
    fakes,
    clock,
    directory,
    /** One polling cycle, `ms` after the previous one. */
    async cycle(ms = 30_000) {
      clock.now += ms;
      return world.hub.cycle();
    },
    /** Adds every discovered device to Gladys, as the user would. */
    async addAll() {
      for (const device of fake.fake.discoveredDevices) {
        await fake.fake.deviceCreated(device);
      }
    },
    /** The last published state of a feature key (`awake`, `pid-soc`...). */
    state(key, deviceId) {
      const states = fake.fake.states.filter(
        (s) =>
          s.device_feature_external_id.endsWith(`:${key}`) &&
          (!deviceId || s.device_feature_external_id.includes(`:${deviceId}:`)),
      );
      return states.at(-1)?.state;
    },
    events(key) {
      return fake.fake.sceneEvents.filter((event) => event.key === key);
    },
  };
  return world;
}
