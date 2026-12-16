// -----------------------------------------------------------------------------
// A WiCAN adapter -> a Gladys device, and its last reading -> feature states.
//
// One device per adapter, keyed on the `device_id` of /check_status (the MAC
// address of the adapter, stable for its life): the vehicle is the one the
// adapter is plugged into. Three features every adapter has (12 V battery
// voltage, awake, ECU responding), then one per AutoPID parameter, in the
// order they were first seen (wican/params.js decides the category/type).
//
// "Awake" and "ECU responding" are input/binary (1 = yes): two features of
// the same couple make the dashboard show their names.
//
// Feature keys are forever: never renamed.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CAT,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';
import { parameterKey, specOf, stateOf } from './wican/params.js';
import { NAMES, parameterName, pick } from './texts.js';

export const DEVICE_TYPE = 'wican';

export const FIXED_FEATURES = {
  battery_voltage: {
    category: CAT.ENERGY_SENSOR,
    type: TYPE.ENERGY_SENSOR.VOLTAGE,
    unit: UNIT.VOLT,
    min: 0,
    max: 30,
  },
  awake: { category: CAT.INPUT, type: TYPE.SENSOR.BINARY, min: 0, max: 1 },
  ecu_online: { category: CAT.INPUT, type: TYPE.SENSOR.BINARY, min: 0, max: 1 },
};

export function deviceIds(gladys, id) {
  return gladys.externalIds(DEVICE_TYPE, id);
}

/** `ext:...:wican:abc:pid-soc` -> `pid-soc`. */
export function featureKeyOf(externalId) {
  return externalId.slice(externalId.lastIndexOf(':') + 1);
}

export function defaultName(adapter) {
  return `WiCAN ${adapter.id.slice(-6)}`;
}

/**
 * The parameters of an adapter that become features, with their key, spec
 * and display name.
 */
export function parameterFeatures(adapter, language) {
  return Object.entries(adapter.params ?? {}).map(([name, meta]) => {
    const spec = specOf(name, meta);
    let label = parameterName(name, language);
    if (spec.unitLabel) label = `${label} (${spec.unitLabel})`;
    return { name, key: parameterKey(name), spec, label };
  });
}

/**
 * @param {object} gladys
 * @param {object} adapter see hub.js
 * @param {string} language
 */
export function buildDevice(gladys, adapter, language) {
  const ids = deviceIds(gladys, adapter.id);
  const names = new Set();
  // A translated parameter name may meet a name already taken.
  const unique = (name, fallback) => {
    let candidate = name;
    if (names.has(candidate)) candidate = `${name} (${fallback})`;
    let index = 2;
    while (names.has(candidate)) {
      candidate = `${name} (${fallback} ${index})`;
      index += 1;
    }
    names.add(candidate);
    return candidate;
  };
  const feature = (key, name, { category, type, unit, min, max }) => ({
    name,
    external_id: ids.feature(key),
    selector: ids.feature(key),
    category,
    type,
    ...(unit ? { unit } : {}),
    min,
    max,
    read_only: true,
    has_feedback: false,
  });
  const fixedNames = pick(NAMES, language);
  const features = Object.entries(FIXED_FEATURES).map(([key, spec]) =>
    feature(key, unique(fixedNames[key], key), spec),
  );
  for (const { name, key, spec, label } of parameterFeatures(adapter, language)) {
    features.push(feature(key, unique(label, name), spec));
  }
  return {
    name: adapter.name ?? defaultName(adapter),
    external_id: ids.device,
    selector: ids.device,
    model: adapter.hardware ?? 'WiCAN',
    // The container polls the adapters itself (should_poll is read once, at
    // the creation, and the Gladys planner stops at one minute).
    should_poll: false,
    features,
  };
}

/**
 * The states of an adapter, for the features the device has (`keys`).
 * Asleep: only "awake" and "ECU responding" (both 0); the other values stay
 * the last ones read.
 * @returns {{ device_feature_external_id: string, state: number }[]}
 */
export function buildStates(gladys, adapter, keys) {
  const ids = deviceIds(gladys, adapter.id);
  const states = [];
  const add = (key, state) => {
    if (keys.has(key) && state !== null && state !== undefined) {
      states.push({ device_feature_external_id: ids.feature(key), state });
    }
  };
  if (adapter.awake === null || adapter.awake === undefined) {
    return states;
  }
  add('awake', adapter.awake ? 1 : 0);
  if (!adapter.awake) {
    add('ecu_online', 0);
    return states;
  }
  if (adapter.ecuOnline !== null) add('ecu_online', adapter.ecuOnline ? 1 : 0);
  if (adapter.batteryVoltage !== null) {
    add('battery_voltage', Math.round(adapter.batteryVoltage * 100) / 100);
  }
  for (const { name, key, spec } of parameterFeatures(adapter, 'en')) {
    if (adapter.values && Object.hasOwn(adapter.values, name)) {
      add(key, stateOf(spec, adapter.values[name]));
    }
  }
  return states;
}
