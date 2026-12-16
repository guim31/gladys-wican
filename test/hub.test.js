// -----------------------------------------------------------------------------
// The integration end to end: the real wiring (src/app.js) on the SDK's fake
// Gladys, the real HTTP client on fake WiCANs faithful to the firmware.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FakeWican } from './helpers/fake-wican.js';
import { createWorld, EV6, STD, T0 } from './helpers/world.js';
import { HEARTBEAT_MS } from '../src/hub.js';

const ID = '0a1b2c3d4e5f';

/** Captures what the SDK loggers write, at `level` and above. */
function captureLogs(t, level = 'debug') {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.mock.method(console, 'log', (...args) => lines.push(args.join(' ')));
  t.mock.method(console, 'error', (...args) => lines.push(args.join(' ')));
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}

test('an adapter appears in Discovery at its first answer, its states once added', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 0, 'nothing before an answer');
  await world.cycle();
  const [device] = world.fake.discoveredDevices;
  assert.equal(device.external_id, `ext:test-integration:wican:${ID}`);
  assert.equal(device.should_poll, false);
  assert.equal(device.model, 'WiCAN-OBD-PRO');
  assert.equal(world.fake.states.length, 0, 'no state for a device not added');

  await world.addAll();
  assert.equal(world.state('awake'), 1);
  assert.equal(world.state('ecu_online'), 1);
  assert.equal(world.state('battery_voltage'), 12.6);
  assert.equal(world.state('pid-soc'), 78);
  assert.equal(world.state('pid-tyre_p_fl'), 36.5);
  assert.equal(world.state('pid-ignition'), 1);
  assert.equal(world.state('pid-charging'), 0);
  assert.ok(world.fake.widgetRefreshes.length >= 1, 'widget nudged on creation');
  assert.deepEqual(world.fake.transports.at(-1), {
    device_external_id: device.external_id,
    transport: 'local',
  });

  // Only the changes afterwards.
  const before = world.fake.states.length;
  world.fakes[EV6].values.SOC = 79;
  await world.cycle();
  assert.deepEqual(
    world.fake.states
      .slice(before)
      .map((s) => [s.device_feature_external_id.split(':').pop(), s.state]),
    [['pid-soc', 79]],
  );
});

test('asleep after two cycles without answer, awake again with the next one', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  const fake = world.fakes[EV6];

  fake.asleep = true;
  await world.cycle();
  assert.equal(world.state('awake'), 1, 'one lost answer is not a sleep');
  assert.equal(world.events('vehicle_asleep').length, 0);
  await world.cycle();
  assert.equal(world.state('awake'), 0);
  assert.equal(world.state('ecu_online'), 0);
  assert.equal(world.state('pid-soc'), 78, 'the last values stay');
  const [asleep] = world.events('vehicle_asleep');
  assert.deepEqual(asleep.data, {
    device: `ext:test-integration:wican:${ID}`,
    vehicle: `WiCAN ${ID.slice(-6)}`,
    awake_minutes: 1,
  });
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');

  // A long night: nothing more.
  for (let i = 0; i < 20; i += 1) await world.cycle();
  assert.equal(world.events('vehicle_asleep').length, 1);

  fake.asleep = false;
  fake.setVoltage(14.4);
  await world.cycle();
  assert.equal(world.state('awake'), 1);
  assert.equal(world.state('battery_voltage'), 14.4);
  const [awake] = world.events('vehicle_awake');
  assert.equal(awake.data.battery_voltage, 14.4);
  assert.equal(world.fake.transports.at(-1).transport, 'local');
  assert.ok(world.fake.widgetRefreshes.length >= 3, 'widget nudged on each change');
});

test('quiet logs: normal cycles write nothing at info, a sleep one line each way', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  const lines = captureLogs(t, 'info');
  for (let i = 0; i < 5; i += 1) {
    world.fakes[EV6].values.SOC = 70 + i;
    await world.cycle();
  }
  assert.deepEqual(lines, []);

  world.fakes[EV6].asleep = true;
  for (let i = 0; i < 10; i += 1) await world.cycle();
  world.fakes[EV6].asleep = false;
  await world.cycle();
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /asleep or out of reach/);
  assert.match(lines[1], /awake/);
});

test('no password of the adapter in the logs nor under /data', async (t) => {
  const lines = captureLogs(t, 'debug');
  const world = await createWorld();
  await world.cycle();
  await world.addAll();
  world.fakes[EV6].asleep = true;
  await world.cycle();
  await world.cycle();
  await world.fake.action('test_adapters', {});
  await world.app.stop();
  const saved = await readFile(join(world.directory, 'wican-adapters.json'), 'utf8');
  for (const text of [lines.join('\n'), saved]) {
    assert.ok(!/fake-(wifi|mqtt)-secret|HomeWifi|meatpi/.test(text), text.slice(0, 300));
  }
  assert.ok(lines.length > 0, 'debug lines were captured');
});

test('12 V battery low: two readings under the threshold, once per drop', async (t) => {
  const world = await createWorld({ config: { low_voltage: '12.0' } });
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  const fake = world.fakes[EV6];

  fake.setVoltage(11.9);
  await world.cycle();
  assert.equal(world.events('battery_low').length, 0, 'one reading may be the starter');
  await world.cycle();
  assert.deepEqual(world.events('battery_low')[0].data, {
    device: `ext:test-integration:wican:${ID}`,
    vehicle: `WiCAN ${ID.slice(-6)}`,
    battery_voltage: 11.9,
    threshold: 12,
  });
  await world.cycle();
  fake.setVoltage(12.1);
  await world.cycle();
  fake.setVoltage(11.8);
  await world.cycle();
  await world.cycle();
  assert.equal(world.events('battery_low').length, 1, 'not rearmed under threshold + 0.3 V');

  fake.setVoltage(12.4);
  await world.cycle();
  fake.setVoltage(11.7);
  await world.cycle();
  await world.cycle();
  assert.equal(world.events('battery_low').length, 2);
});

test('no trigger for an adapter the user did not add', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  world.fakes[EV6].setVoltage(11);
  await world.cycle();
  await world.cycle();
  world.fakes[EV6].asleep = true;
  await world.cycle();
  await world.cycle();
  assert.deepEqual(world.fake.sceneEvents, []);
});

test('a restart while the car sleeps keeps the vehicle and its parameters', async (t) => {
  const first = await createWorld();
  await first.cycle();
  await first.addAll();
  const devices = first.fake.devices;
  await first.app.stop();

  const fake = new FakeWican('ev6', { allValues: true });
  fake.asleep = true;
  const world = await createWorld({ dataDir: first.directory, devices, fakes: { [EV6]: fake } });
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.equal(world.fake.discoveredDevices[0].features.length, 69);
  // Saved awake: asleep after two cycles, then the trigger.
  await world.cycle();
  await world.cycle();
  assert.equal(world.state('awake'), 0);
  assert.equal(world.events('vehicle_asleep').length, 1);
});

test('new parameters: proposed as an update, the existing features never change', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const fake = world.fakes[EV6];
  // A parameter first seen in the values, its unit given later by the list.
  delete fake.carConfig.SOC;
  await world.cycle();
  await world.addAll();
  const created = world.fake.devices[0].features.find((f) => f.external_id.endsWith(':pid-soc'));
  assert.equal(created.category, 'unknown');

  fake.carConfig.SOC = { class: 'battery', unit: '%' };
  fake.carConfig.NEW_ONE = { class: 'temperature', unit: '°C' };
  fake.values.NEW_ONE = 21;
  fake.asleep = true;
  await world.cycle();
  await world.cycle();
  fake.asleep = false;
  await world.cycle();
  const [device] = world.fake.discoveredDevices;
  const soc = device.features.find((f) => f.external_id.endsWith(':pid-soc'));
  assert.equal(soc.category, 'unknown', 'frozen once added');
  assert.ok(device.features.some((f) => f.external_id.endsWith(':pid-new_one')));
  assert.equal(world.state('pid-new_one'), undefined, 'not in Gladys until updated');
});

test('a parameter becomes a feature once it has a value, binary from its on/off', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const fake = world.fakes[EV6];
  delete fake.values.IGNITION;
  await world.cycle();
  const feature = () =>
    world.fake.discoveredDevices[0].features.find((f) => f.external_id.endsWith(':pid-ignition'));
  assert.equal(feature(), undefined, 'listed by the adapter, but no value yet');
  fake.values.IGNITION = 'on';
  await world.cycle();
  assert.equal(`${feature().category}/${feature().type}`, 'input/binary');
});

test('firmware 4.x: only the parameters /autopid_data fills become features', async (t) => {
  const world = await createWorld({ fakes: { [EV6]: new FakeWican('ev6') } });
  t.after(() => world.app.stop());
  await world.cycle();
  const names = world.fake.discoveredDevices[0].features.map((f) => f.external_id.split(':').pop());
  assert.deepEqual(names, ['battery_voltage', 'awake', 'ecu_online', 'pid-speed']);
});

test('a new parameter while awake gets its unit from the list read again', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const fake = world.fakes[EV6];
  await world.cycle();
  fake.carConfig.NEW_TEMP = { class: 'temperature', unit: '°C' };
  fake.values.NEW_TEMP = 21;
  await world.cycle(11 * 60_000);
  const feature = world.fake.discoveredDevices[0].features.find((f) =>
    f.external_id.endsWith(':pid-new_temp'),
  );
  assert.equal(`${feature.category}/${feature.unit}`, 'temperature-sensor/celsius');
});

test('scan and test action do not count towards "asleep", nor make it sooner', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  world.fakes[EV6].asleep = true;
  await world.cycle();
  await world.fake.action('test_adapters', {});
  await world.fake.scanRequest();
  assert.equal(world.events('vehicle_asleep').length, 0);
  await world.cycle();
  assert.equal(world.events('vehicle_asleep').length, 1);
});

test('another device answering at the address of a known adapter: asleep', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  world.fakes[EV6].status = { hello: 'router' };
  await world.cycle();
  await world.cycle();
  assert.equal(world.state('awake'), 0);
  assert.equal(world.events('vehicle_asleep').length, 1);
  assert.equal(world.fake.connectionStatus.connected, false);
});

test('a reconnection of Gladys sends the connection status again', async (t) => {
  const world = await createWorld({ config: { address: '' } });
  t.after(() => world.app.stop());
  const count = () => world.fake.connectionStatuses.length;
  const before = count();
  await world.gladys.disconnect();
  await world.gladys.connect();
  assert.equal(count(), before + 1);
});

test('a WiCAN without AutoPID: its battery and sleep only', async (t) => {
  const fake = new FakeWican('std');
  fake.status.protocol = 'elm327';
  const world = await createWorld({ config: { address: '192.0.2.22' }, fakes: { [STD]: fake } });
  t.after(() => world.app.stop());
  await world.cycle();
  assert.equal(world.fake.discoveredDevices[0].features.length, 3);
  const ack = await world.fake.action('test_adapters', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /AutoPID n'est pas activé/);
  assert.deepEqual(fake.requests, ['/check_status', '/check_status']);
});

test('the configuration status: no address, an invalid one, not a WiCAN', async (t) => {
  const empty = await createWorld({ config: { address: '' } });
  t.after(() => empty.app.stop());
  assert.equal(empty.fake.connectionStatus.connected, false);
  assert.match(empty.fake.connectionStatus.message.fr, /adresse IP/);

  const typo = await createWorld({ config: { address: 'http://user:pw@192.0.2.21' } });
  t.after(() => typo.app.stop());
  assert.match(typo.fake.connectionStatus.message.en, /not valid/);

  const router = new FakeWican('ev6', { allValues: true });
  router.status = { model: 'some router' };
  const world = await createWorld({ fakes: { [EV6]: router } });
  t.after(() => world.app.stop());
  assert.equal(world.fake.connectionStatus.connected, true);
  await world.cycle();
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /not a WiCAN/);
  router.status = new FakeWican('ev6', { allValues: true }).status;
  await world.cycle();
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('"Test the adapters": red when none answers, green with what answered', async (t) => {
  const world = await createWorld({
    config: { address: '192.0.2.21, 192.0.2.22' },
    fakes: { [EV6]: new FakeWican('ev6', { allValues: true }) },
  });
  t.after(() => world.app.stop());
  let ack = await world.fake.action('test_adapters', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /192\.0\.2\.21: WiCAN-OBD-PRO awake, firmware 4\.48, 12\.6 V/);
  assert.match(ack.data.message.fr, /192\.0\.2\.22 : pas de réponse/);

  world.fakes[EV6].asleep = true;
  ack = await world.fake.action('test_adapters', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Aucun WiCAN n'a répondu/);

  const empty = await createWorld({ config: { address: '' } });
  t.after(() => empty.app.stop());
  ack = await empty.fake.action('test_adapters', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.de, /IP-Adresse/);
});

test('scene action: the state of a vehicle, red for an unknown one', async (t) => {
  const world = await createWorld({ config: { language: 'fr' } });
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  const device = world.fake.devices[0].external_id;
  let ack = await world.fake.sceneAction('get_vehicle', { device, parameter: 'niveau de charge' });
  assert.equal(ack.success, true);
  assert.equal(
    ack.data.outputs.sentence,
    `WiCAN ${ID.slice(-6)} est éveillé, batterie 12 V à 12,6 V, Niveau de charge : 78 %.`,
  );
  assert.equal(ack.data.outputs.value, 78);
  assert.equal(ack.data.outputs.value_known, true);

  ack = await world.fake.sceneAction('get_vehicle', { device, parameter: 'NOPE' });
  assert.equal(ack.data.outputs.value_known, false);
  assert.equal(ack.data.outputs.value, -1);

  ack = await world.fake.sceneAction('get_vehicle', { device: 'ext:test-integration:wican:x' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /jamais répondu/);
});

test('widget: chosen parameters as live tiles, status that can be hidden', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  let ack = await world.fake.widgetGet('vehicle', { settings: {}, language: 'en' });
  assert.match(ack.data.content.components[0].text, /No WiCAN added/);

  await world.cycle();
  await world.addAll();
  ack = await world.fake.widgetGet('vehicle', {
    settings: { parameters: 'TYRE_P_FL, soc, unknown' },
    language: 'de',
  });
  const { components } = ack.data.content;
  assert.deepEqual(
    components
      .filter((c) => c.type === 'value')
      .map((c) => [c.label, c.device_feature.split(':').pop()]),
    [
      ['12-V-Batterie', 'battery_voltage'],
      ['TYRE_P_FL', 'pid-tyre_p_fl'],
      ['Ladestand', 'pid-soc'],
    ],
  );
  assert.equal(components.find((c) => c.type === 'status').items[0].value, 'Wach seit 09:00');

  ack = await world.fake.widgetGet('vehicle', { settings: { show_status: false }, language: 'en' });
  assert.ok(!ack.data.content.components.some((c) => c.type === 'status'));
});

test('the container polls by itself, with no call of onPoll (should_poll false)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { createFakeGladys } = await import('@gladysassistant/integration-sdk/testing');
  const { registerHandlers } = await import('../src/app.js');
  const { Store } = await import('../src/store.js');
  const { WicanClient } = await import('../src/wican/client.js');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const fake = new FakeWican('ev6', { allValues: true });
  const gladys = createFakeGladys({ config: { address: '192.0.2.21', poll_interval: 20 } });
  const app = registerHandlers(gladys, {
    store: new Store(mkdtempSync(join(tmpdir(), 'gladys-wican-'))),
    client: (baseUrl) => new WicanClient(baseUrl, { fetch: fake.fetch }),
    now: () => T0,
  });
  t.after(() => app.stop());
  await gladys.connect();
  await app.ready;
  const settle = async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  t.mock.timers.tick(0);
  await settle();
  const first = fake.requests.filter((r) => r === '/check_status').length;
  assert.equal(first, 1, 'a first cycle at the start');
  t.mock.timers.tick(20_000);
  await settle();
  t.mock.timers.tick(20_000);
  await settle();
  assert.equal(fake.requests.filter((r) => r === '/check_status').length, 3);
});

test('onPoll of a Gladys that would poll anyway: one cycle at most per half period', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  const count = () => world.fakes[EV6].requests.filter((r) => r === '/check_status').length;
  const before = count();
  await world.fake.poll(world.fake.devices[0]);
  assert.equal(count(), before, 'just polled');
  world.clock.now += 20_000;
  await world.fake.poll(world.fake.devices[0]);
  assert.equal(count(), before + 1);
});

test('heartbeat: states go through publishChangedStates with a 12 h heartbeat', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  const calls = [];
  const original = world.gladys.publishChangedStates.bind(world.gladys);
  t.mock.method(world.gladys, 'publishChangedStates', (states, options) => {
    calls.push(options);
    return original(states, options);
  });
  await world.addAll();
  await world.cycle();
  assert.ok(calls.length >= 2);
  assert.ok(calls.every((options) => options.heartbeat === HEARTBEAT_MS));
  assert.equal(HEARTBEAT_MS, 12 * 3600 * 1000);
});

test('a reconnection of Gladys sends every state again', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await world.cycle();
  await world.addAll();
  const before = world.fake.states.length;
  await world.gladys.disconnect();
  await world.gladys.connect();
  assert.ok(world.fake.states.length - before >= 60);
});
