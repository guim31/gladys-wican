// -----------------------------------------------------------------------------
// The HTTP client of the adapter against a real HTTP server on the loopback
// (the fake WiCAN of test/helpers), and the parsing of its answers: a sleeping
// adapter is `unreachable`, anything that is not the firmware's JSON is
// `invalid`, and the passwords of /check_status never come out of parse.js.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { WicanClient, WicanError } from '../src/wican/client.js';
import { parseCarConfig, parseStatus, parseValues, parseVoltage } from '../src/wican/parse.js';
import { FakeWican } from './helpers/fake-wican.js';

async function serve(t, fake) {
  const server = await fake.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

async function rejects(promise, kind, code) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof WicanError, err.message);
    assert.equal(err.kind, kind);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

test('reads the status, the AutoPID values and the parameter list over HTTP', async (t) => {
  const fake = new FakeWican('ev6', { allValues: true });
  const client = new WicanClient(await serve(t, fake));
  const status = parseStatus(await client.status());
  assert.deepEqual(status, {
    deviceId: '0a1b2c3d4e5f',
    firmware: '4.48',
    hardware: 'WiCAN-OBD-PRO',
    batteryVoltage: 12.6,
    ecuOnline: true,
    autopid: true,
    sleepEnabled: true,
    sleepVoltage: 13.1,
  });
  assert.ok(!JSON.stringify(status).includes('secret'), 'no password leaves parse.js');
  const values = parseValues(await client.autopidData());
  assert.equal(values.get('SOC'), 78);
  assert.equal(values.get('IGNITION'), true);
  assert.equal(values.get('CHARGING'), false);
  const config = parseCarConfig(await client.carConfig());
  assert.deepEqual(config.get('TYRE_P_FL'), { cls: 'pressure', unit: 'psi' });
  assert.deepEqual(fake.requests, ['/check_status', '/autopid_data', '/load_car_config']);
});

test('firmware 4.x: /autopid_data fills only the first parameter of each PID', async (t) => {
  const fake = new FakeWican('ev6');
  const client = new WicanClient(await serve(t, fake));
  assert.deepEqual([...parseValues(await client.autopidData())], [['SPEED', 0]]);
  assert.equal(parseCarConfig(await client.carConfig()).size, 69, 'the list has them all');
});

test('an adapter going to sleep (connection dropped) is unreachable', async (t) => {
  const fake = new FakeWican('ev6');
  const client = new WicanClient(await serve(t, fake));
  fake.asleep = true;
  await rejects(client.status(), 'unreachable');
});

test('a closed port and a silent host are unreachable, never an error', async (t) => {
  // A port just freed: connection refused.
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  await rejects(
    new WicanClient(`http://127.0.0.1:${port}`).status(),
    'unreachable',
    'ECONNREFUSED',
  );

  // Accepts, never answers: the timeout.
  const silent = createServer(() => {});
  await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    silent.close();
  });
  const client = new WicanClient(`http://127.0.0.1:${silent.address().port}`);
  await rejects(client.getJson('/check_status', 200), 'unreachable', 'ETIMEDOUT');
});

test('what is not the JSON of the firmware is invalid', async (t) => {
  const fake = new FakeWican('ev6');
  const client = new WicanClient(await serve(t, fake));
  await rejects(client.getJson('/nothing'), 'invalid', 'HTTP_404');

  // No car profile: the firmware answers `NONE`.
  const none = createHttpServer((request, response) => response.end('NONE'));
  await new Promise((resolve) => none.listen(0, '127.0.0.1', resolve));
  t.after(() => none.close());
  const noneClient = new WicanClient(`http://127.0.0.1:${none.address().port}`);
  await rejects(noneClient.carConfig(), 'invalid', 'NOT_JSON');

  // A router or another device at the address.
  assert.throws(() => parseStatus({ hello: 'world' }), /not a WiCAN status/);
  assert.throws(() => parseStatus({ fw_version: '4.48' }), /no device id/);
});

test('an answer too large is refused without reading it all', async (t) => {
  const big = createHttpServer((request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(`{"a":"${'x'.repeat(600 * 1024)}"}`);
  });
  await new Promise((resolve) => big.listen(0, '127.0.0.1', resolve));
  t.after(() => big.close());
  const client = new WicanClient(`http://127.0.0.1:${big.address().port}`);
  await rejects(client.status(), 'invalid', 'TOO_LARGE');
});

test('values: numbers and on/off only, the error of a WiCAN without AutoPID ignored', () => {
  assert.deepEqual(parseValues({ error: 'No data available' }), new Map());
  const values = parseValues({ A: 1.5, B: 'on', C: 'off', D: 'text', E: null, '': 2 });
  assert.deepEqual(
    [...values],
    [
      ['A', 1.5],
      ['B', true],
      ['C', false],
    ],
  );
  assert.equal(parseVoltage('12.6V'), 12.6);
  assert.equal(parseVoltage('N/A'), null);
  assert.equal(parseVoltage(undefined), null);
});
