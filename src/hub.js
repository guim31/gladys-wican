// -----------------------------------------------------------------------------
// The heart of the integration: polls the WiCAN adapters of the configuration
// over HTTP, keeps what they said (src/store.js), publishes the devices and
// their states, fires the scene triggers.
//
// The adapter sleeps when the car is off: its Wi-Fi goes down and it stops
// answering. That is its normal state, not an error: after two cycles without
// an answer it is "asleep or away" (one line at info, a transport badge, the
// `vehicle_asleep` trigger), and "awake" again with its next answer. Nothing
// is logged per failed attempt.
//
// The container polls by itself, with its own timer (should_poll: false):
// the Gladys planner stops at one minute and the user chooses the interval.
// States are published only when they change (publishChangedStates, with a
// 12 h heartbeat), and only for the adapters added to Gladys.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { buildDevice, buildStates, defaultName, deviceIds, featureKeyOf } from './devices.js';
import { ProblemLog } from './problems.js';
import { ACTION_ERRORS, CONNECTION_TEXT, fill, formatVoltage, pick, TEST_LINES } from './texts.js';
import { WicanClient, WicanError } from './wican/client.js';
import { parseCarConfig, parseStatus, parseValues } from './wican/parse.js';
import { CELL_PATTERN, MAX_PARAMETERS, parameterKey } from './wican/params.js';

const logger = createLogger({ name: 'wican' });

export const WIDGET_KEY = 'vehicle';
export const TRIGGERS = ['vehicle_awake', 'vehicle_asleep', 'battery_low'];
export const HEARTBEAT_MS = 12 * 3600 * 1000;
// Cycles without an answer before an awake adapter is declared asleep: one
// lost answer on a weak Wi-Fi is not a sleep.
export const ASLEEP_AFTER_FAILURES = 2;
// Readings below the threshold before "battery low" fires (a starter motor
// pulls the voltage down for a second), and the rise that rearms it.
export const LOW_READINGS = 2;
export const LOW_HYSTERESIS_V = 0.3;
// The parameter list is read again for a new parameter at most this often.
export const CONFIG_RETRY_MS = 10 * 60 * 1000;
// stop() waits that long at most for a cycle in progress.
export const STOP_WAIT_MS = 4000;

/** An error whose message is the multi-language object Gladys shows in red. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

const LANGS = ['en', 'fr', 'de', 'es'];

export class WicanHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store see store.js
   * @param {(baseUrl: string) => WicanClient} [options.client] test seam
   * @param {boolean} [options.timers] false in the tests: they call cycle()
   * @param {() => number} [options.now]
   */
  constructor({ gladys, store, client, timers = true, now = Date.now }) {
    this.gladys = gladys;
    this.store = store;
    this.makeClient = client ?? ((baseUrl) => new WicanClient(baseUrl));
    this.timers = timers;
    this.now = now;
    this.config = null;
    /** @type {Map<string, object>} adapter id -> adapter */
    this.adapters = new Map();
    /** @type {Map<string, { failures: number, invalid: string | null, id: string | null }>} */
    this.addresses = new Map();
    this.problems = new ProblemLog(logger);
    this.timer = null;
    this.running = null;
    this.lastCycle = 0;
  }

  // --- lifecycle -------------------------------------------------------------------

  async start(config) {
    this.stopped = false;
    const saved = await this.store.load();
    for (const adapter of Object.values(saved.adapters ?? {})) {
      if (adapter && typeof adapter.id === 'string') {
        this.adapters.set(adapter.id, {
          params: {},
          values: {},
          awake: null,
          since: null,
          lastSeen: null,
          batteryVoltage: null,
          ecuOnline: null,
          lowCount: 0,
          lowLatched: false,
          ...adapter,
        });
      }
    }
    await this.#apply(config);
    logger.info(
      `Polling ${config.addresses.length} WiCAN address(es) every ${config.pollIntervalMs / 1000} s`,
    );
  }

  async reconfigure(config) {
    await this.#apply(config);
    logger.info('Configuration updated');
  }

  /** Gladys came back: send again what it may have lost. */
  async resync(config) {
    this.gladys.forgetPublishedStates?.();
    // Gladys may have lost the status of the Configuration screen too.
    this.lastStatus = undefined;
    await this.#apply(config);
  }

  async #apply(config) {
    this.config = config;
    for (const address of [...this.addresses.keys()]) {
      if (!config.addresses.includes(address)) this.addresses.delete(address);
    }
    for (const address of config.addresses) {
      if (!this.addresses.has(address)) {
        const known = [...this.adapters.values()].find((a) => a.address === address);
        this.addresses.set(address, { failures: 0, invalid: null, id: known?.id ?? null });
      }
    }
    await this.publishDevices();
    await this.updateStatus();
    await this.publishAllStates();
    this.#schedule();
  }

  #schedule() {
    if (!this.timers) return;
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      this.cycle().catch((err) => logger.error('Polling cycle failed', err));
    }, this.config.pollIntervalMs);
    this.timer.unref?.();
    clearTimeout(this.firstTimer);
    this.firstTimer = setTimeout(() => {
      this.cycle().catch((err) => logger.error('Polling cycle failed', err));
    }, 0);
    this.firstTimer.unref?.();
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.firstTimer);
    this.timer = null;
    // A cycle may wait for a sleeping adapter (timeouts): not longer than the
    // grace delay of Docker; the state is saved again below.
    let timeout;
    await Promise.race([
      this.running?.catch(() => {}),
      new Promise((resolve) => {
        timeout = setTimeout(resolve, STOP_WAIT_MS);
      }),
    ]);
    clearTimeout(timeout);
    this.#save();
    await this.store.flush();
  }

  // --- polling ---------------------------------------------------------------------

  /**
   * One polling cycle of every address; a cycle already running is joined.
   * @param {{ manual?: boolean }} [options] manual (scan, test action): a
   *   missed answer does not count towards "asleep", only the timer's do.
   */
  cycle({ manual = false } = {}) {
    if (this.stopped) return Promise.resolve([]);
    if (!this.running) {
      this.running = this.#cycle(manual).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  /** onPoll of Gladys (never scheduled: should_poll false): a fresh cycle at most. */
  async poll() {
    if (this.now() - this.lastCycle >= (this.config?.pollIntervalMs ?? 0) / 2) {
      await this.cycle();
    }
  }

  async #cycle(manual) {
    if (!this.config) return [];
    this.lastCycle = this.now();
    const results = await Promise.all(
      this.config.addresses.map((address) => this.#pollAddress(address, manual)),
    );
    if (results.some((result) => result.structureChanged)) {
      await this.publishDevices();
    }
    await this.publishAllStates();
    await this.updateStatus();
    if (results.some((result) => result.transition)) {
      this.refreshWidget();
    }
    this.#save();
    return results;
  }

  /**
   * @returns {Promise<{ address: string, outcome: 'awake' | 'asleep' | 'invalid',
   *   adapter?: object, structureChanged?: boolean, transition?: boolean }>}
   */
  async #pollAddress(address, manual) {
    const slot = this.addresses.get(address);
    if (!slot) return { address, outcome: 'asleep' };
    const client = this.makeClient(address);
    let status;
    try {
      status = parseStatus(await client.status());
    } catch (err) {
      if (!(err instanceof WicanError)) throw err;
      return this.#missed(address, slot, err, manual);
    }
    slot.failures = 0;
    slot.invalid = null;
    this.problems.recover(`invalid:${address}`);
    this.problems.recover(`unreached:${address}`);

    let structureChanged = false;
    let adapter = this.adapters.get(status.deviceId);
    if (!adapter) {
      adapter = {
        id: status.deviceId,
        params: {},
        values: {},
        awake: null,
        since: null,
        lastSeen: null,
        batteryVoltage: null,
        ecuOnline: null,
        lowCount: 0,
        lowLatched: false,
      };
      this.adapters.set(adapter.id, adapter);
      structureChanged = true;
      logger.info(`New WiCAN ${adapter.id} found at ${address}`);
    }
    if (adapter.address !== address || adapter.hardware !== status.hardware) {
      structureChanged = structureChanged || adapter.hardware !== status.hardware;
      adapter.address = address;
      adapter.hardware = status.hardware;
    }
    slot.id = adapter.id;
    adapter.firmware = status.firmware;
    adapter.autopid = status.autopid;
    adapter.batteryVoltage = status.batteryVoltage;
    adapter.ecuOnline = status.ecuOnline;
    adapter.sleepEnabled = status.sleepEnabled;

    const wasAwake = adapter.awake;
    const wokeUp = wasAwake !== true;
    if (status.autopid) {
      structureChanged = (await this.#readAutopid(client, adapter, wokeUp)) || structureChanged;
    } else {
      adapter.values = {};
    }

    const now = this.now();
    adapter.awake = true;
    adapter.lastSeen = now;
    let transition = false;
    if (wokeUp) {
      adapter.since = now;
      transition = true;
      if (wasAwake === false) {
        logger.info(`WiCAN ${adapter.id} awake`);
        await this.#fire('vehicle_awake', adapter, {
          battery_voltage: round2(adapter.batteryVoltage),
        });
      }
      this.#publishTransport(adapter);
    }
    await this.#checkBattery(adapter);
    return { address, outcome: 'awake', adapter, structureChanged, transition };
  }

  /**
   * Reads the AutoPID values, and the class and unit of the parameters when
   * the adapter wakes up or shows a parameter the list did not give yet.
   *
   * Only a parameter seen in /autopid_data becomes a feature: the firmware
   * lists every parameter in /load_car_config, but its /autopid_data only
   * fills the first parameter of each PID (main/autopid.c, 4.x), and a
   * feature that never gets a value is of no use.
   */
  async #readAutopid(client, adapter, wokeUp) {
    let values = null;
    try {
      values = parseValues(await client.autopidData());
    } catch (err) {
      if (!(err instanceof WicanError)) throw err;
      // Going to sleep between two requests, or AutoPID still starting.
      logger.debug(`WiCAN ${adapter.id}: no AutoPID values (${err.code})`);
    }
    adapter.catalog ??= {};
    const unknownName = [...(values?.keys() ?? [])].some(
      (name) => !Object.hasOwn(adapter.catalog, name),
    );
    const now = this.now();
    if (
      wokeUp ||
      !adapter.configRead ||
      (unknownName && now - (adapter.configReadAt ?? 0) >= CONFIG_RETRY_MS)
    ) {
      adapter.configReadAt = now;
      try {
        const config = parseCarConfig(await client.carConfig());
        adapter.catalog = Object.fromEntries(config);
        adapter.configRead = true;
      } catch (err) {
        if (!(err instanceof WicanError)) throw err;
        // No car profile yet (`NONE`), an older firmware: the values alone.
        logger.debug(`WiCAN ${adapter.id}: no AutoPID parameter list (${err.code})`);
      }
    }
    // The list gives the class and unit, the values tell a binary parameter
    // ("on"/"off").
    let changed = false;
    for (const [name, value] of values ?? []) {
      const meta = Object.hasOwn(adapter.catalog, name)
        ? adapter.catalog[name]
        : { cls: '', unit: '' };
      changed =
        this.#addParameter(adapter, name, { ...meta, binary: typeof value === 'boolean' }) ||
        changed;
    }
    if (values) {
      adapter.values = Object.fromEntries(values);
    }
    return changed;
  }

  /**
   * Adds a parameter the first time it is seen. Its class, unit and kind are
   * frozen once the adapter is added to Gladys: they decide the category of
   * a feature Gladys keeps.
   * @returns {boolean} true when the parameter list changed
   */
  #addParameter(adapter, name, meta) {
    if (Object.hasOwn(adapter.params, name)) {
      const known = adapter.params[name];
      const completes =
        (!known.unit && !known.cls && (meta.unit || meta.cls)) || (meta.binary && !known.binary);
      if (completes && !this.isAdded(adapter)) {
        adapter.params[name] = {
          cls: known.cls || meta.cls || '',
          unit: known.unit || meta.unit || '',
          binary: known.binary || !!meta.binary,
        };
        return true;
      }
      return false;
    }
    if (CELL_PATTERN.test(name)) {
      return false;
    }
    if (Object.keys(adapter.params).length >= MAX_PARAMETERS) {
      this.problems.fail(
        `cap:${adapter.id}`,
        `WiCAN ${adapter.id}: more than ${MAX_PARAMETERS} AutoPID parameters, the others are ignored`,
        'info',
      );
      return false;
    }
    const key = parameterKey(name);
    if (Object.keys(adapter.params).some((other) => parameterKey(other) === key)) {
      logger.debug(`WiCAN ${adapter.id}: parameter ${name} skipped, same key as another`);
      return false;
    }
    adapter.params[name] = { cls: meta.cls ?? '', unit: meta.unit ?? '', binary: !!meta.binary };
    return true;
  }

  /**
   * No usable answer: unreachable (asleep, away) or invalid (something else
   * answers at the address). For a known adapter both lead to "asleep or
   * away" after two timer cycles: its values are no longer read.
   */
  async #missed(address, slot, err, manual) {
    const invalid = err.kind === 'invalid';
    if (!manual) slot.failures += 1;
    slot.invalid = invalid ? err.code : null;
    if (invalid) {
      this.problems.fail(
        `invalid:${address}`,
        `${address} answers but not as a WiCAN (${err.code}): check the address`,
      );
    } else {
      this.problems.recover(`invalid:${address}`);
    }
    const outcome = invalid ? 'invalid' : 'asleep';
    const adapter = slot.id ? this.adapters.get(slot.id) : null;
    if (!adapter) {
      if (invalid) return { address, outcome };
      // Never reached since the start: a car asleep, or a wrong address.
      if (slot.failures <= 1) {
        this.problems.fail(
          `unreached:${address}`,
          `No WiCAN answered at ${address} yet (${err.code}): the car may be off`,
          'info',
        );
      } else {
        logger.debug(`${address}: still no answer (${err.code})`);
      }
      return { address, outcome };
    }
    logger.debug(`WiCAN ${adapter.id} at ${address}: no answer (${err.code})`);
    if (adapter.awake === true && slot.failures < ASLEEP_AFTER_FAILURES) {
      return { address, outcome, adapter };
    }
    if (adapter.awake !== false) {
      const now = this.now();
      const awakeSince = adapter.since;
      const wasAwake = adapter.awake === true;
      adapter.awake = false;
      adapter.since = now;
      adapter.lowCount = 0;
      logger.info(`WiCAN ${adapter.id} asleep or out of reach`);
      if (wasAwake) {
        await this.#fire('vehicle_asleep', adapter, {
          awake_minutes: awakeSince === null ? -1 : Math.round((now - awakeSince) / 60000),
        });
      }
      this.#publishTransport(adapter);
      return { address, outcome, adapter, transition: true };
    }
    return { address, outcome, adapter };
  }

  async #checkBattery(adapter) {
    const voltage = adapter.batteryVoltage;
    const threshold = this.config.lowVoltage;
    if (voltage === null) return;
    if (voltage < threshold) {
      adapter.lowCount += 1;
      if (adapter.lowCount >= LOW_READINGS && !adapter.lowLatched) {
        adapter.lowLatched = true;
        logger.info(`WiCAN ${adapter.id}: 12 V battery low (${voltage} V)`);
        await this.#fire('battery_low', adapter, {
          battery_voltage: round2(voltage),
          threshold,
        });
      }
    } else {
      adapter.lowCount = 0;
      if (voltage >= threshold + LOW_HYSTERESIS_V) adapter.lowLatched = false;
    }
  }

  // --- Gladys side -----------------------------------------------------------------

  /** The device created in Gladys for an adapter, or undefined. */
  deviceOf(adapter) {
    const externalId = deviceIds(this.gladys, adapter.id).device;
    return (this.gladys.devices ?? []).find((device) => device.external_id === externalId);
  }

  isAdded(adapter) {
    return this.deviceOf(adapter) !== undefined;
  }

  /** The adapter of a device external id (scene and widget fields). */
  adapterOf(externalId) {
    return [...this.adapters.values()].find(
      (adapter) => deviceIds(this.gladys, adapter.id).device === externalId,
    );
  }

  /** The adapters shown: those at a configured address, and those added. */
  visibleAdapters() {
    const addresses = new Set(this.config?.addresses ?? []);
    return [...this.adapters.values()]
      .filter((adapter) => addresses.has(adapter.address) || this.isAdded(adapter))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  async publishDevices() {
    const language = this.config?.language ?? 'fr';
    const devices = this.visibleAdapters().map((adapter) =>
      buildDevice(this.gladys, adapter, language),
    );
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.problems.recover('discovery');
    } catch (err) {
      this.problems.fail('discovery', `Gladys refused the discovered devices: ${err.message}`);
    }
  }

  async publishAllStates() {
    const states = [];
    for (const adapter of this.adapters.values()) {
      const device = this.deviceOf(adapter);
      if (!device) continue;
      const keys = new Set((device.features ?? []).map((f) => featureKeyOf(f.external_id)));
      states.push(...buildStates(this.gladys, adapter, keys));
    }
    if (states.length === 0) return;
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      this.problems.recover('states', 'Gladys accepts the states again');
    } catch (err) {
      this.problems.fail('states', `Gladys refused the states: ${err.message}`);
    }
  }

  /** A device was added (or updated) in Gladys: send everything again. */
  async onDeviceCreated(device) {
    const adapter = this.adapterOf(device.external_id);
    if (adapter) {
      this.gladys.forgetPublishedStates?.(device.external_id);
      await this.publishAllStates();
      this.#publishTransport(adapter);
    }
    this.refreshWidget();
  }

  #publishTransport(adapter) {
    if (adapter.awake === null || !this.isAdded(adapter)) return;
    Promise.resolve(
      this.gladys.publishTransports?.([
        {
          external_id: deviceIds(this.gladys, adapter.id).device,
          transport: adapter.awake ? 'local' : 'unreachable',
        },
      ]),
    ).catch((err) => logger.debug(`Transport badge refused: ${err.message}`));
  }

  async #fire(key, adapter, data) {
    // Only the adapters added to Gladys fire: a scene "any vehicle" must not
    // run for one the user left out.
    const device = this.deviceOf(adapter);
    if (!device) return;
    try {
      await this.gladys.publishSceneEvent(key, {
        device: device.external_id,
        vehicle: device.name ?? defaultName(adapter),
        ...data,
      });
      this.problems.recover('scene');
    } catch (err) {
      this.problems.fail('scene', `Scene event refused by Gladys: ${err.message}`);
    }
  }

  refreshWidget() {
    Promise.resolve(this.gladys.requestWidgetRefresh?.(WIDGET_KEY)).catch(() => {});
  }

  async updateStatus() {
    const config = this.config;
    let message = null;
    if (config.addresses.length === 0) {
      message = config.invalidAddresses.length
        ? CONNECTION_TEXT.invalidAddress
        : CONNECTION_TEXT.noAddress;
    } else if (config.invalidAddresses.length) {
      message = CONNECTION_TEXT.invalidAddress;
    } else if ([...this.addresses.values()].some((slot) => slot.invalid)) {
      message = CONNECTION_TEXT.notWican;
    }
    const key = message ? JSON.stringify(message) : 'ok';
    if (key === this.lastStatus) return;
    try {
      if (message) await this.gladys.setConnectionStatus(false, message);
      else await this.gladys.setConnectionStatus(true);
      this.lastStatus = key;
    } catch (err) {
      logger.debug(`Connection status refused: ${err.message}`);
    }
  }

  #save() {
    const adapters = {};
    for (const [id, adapter] of this.adapters) {
      adapters[id] = adapter;
    }
    return this.store.save({ version: 1, adapters });
  }

  // --- actions ---------------------------------------------------------------------

  /** "Test the adapters": polls every address now and says what answered. */
  async testAdapters() {
    if (!this.config || this.config.addresses.length === 0) {
      throw new ActionFailure(ACTION_ERRORS.no_address);
    }
    const results = await this.cycle({ manual: true });
    const lines = Object.fromEntries(LANGS.map((lang) => [lang, []]));
    for (const result of results) {
      for (const lang of LANGS) {
        const texts = pick(TEST_LINES, lang);
        if (result.outcome !== 'awake') {
          lines[lang].push(fill(texts[result.outcome], { s: result.address }));
          continue;
        }
        const { adapter } = result;
        let line = fill(texts.awake, {
          s: result.address,
          m: adapter.hardware ?? 'WiCAN',
          f: adapter.firmware ?? '?',
          v: formatVoltage(adapter.batteryVoltage, lang),
          n: String(Object.keys(adapter.values).length),
        });
        if (!adapter.autopid) line += texts.noAutopid;
        lines[lang].push(line);
      }
    }
    logger.info(
      `Adapter test: ${results.filter((r) => r.outcome === 'awake').length}/${results.length} answered`,
    );
    const message = Object.fromEntries(LANGS.map((lang) => [lang, lines[lang].join('\n')]));
    if (!results.some((result) => result.outcome === 'awake')) {
      throw new ActionFailure(
        Object.fromEntries(
          LANGS.map((lang) => [lang, `${ACTION_ERRORS.none_answered[lang]}\n${message[lang]}`]),
        ),
      );
    }
    return message;
  }
}

function round2(value) {
  return value === null || value === undefined ? -1 : Math.round(value * 100) / 100;
}
