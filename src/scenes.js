// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, Gladys 5.1+).
//
// `get_vehicle`: is the car awake, what is its 12 V battery at, and the last
// value of one AutoPID parameter (state of charge, fuel level...). Read from
// what the adapter said at its last answer: no request, instant. A ready-made
// sentence for a message or a voice answer, and the raw values for the
// conditions of the scene.
// -----------------------------------------------------------------------------

import { ActionFailure } from './hub.js';
import { defaultName, parameterFeatures } from './devices.js';
import { stateOf } from './wican/params.js';
import {
  ACTION_ERRORS,
  formatNumber,
  formatTime,
  pick,
  STATUS_LABELS,
  vehicleSentence,
} from './texts.js';

export const statusOf = (adapter) =>
  adapter.awake === true ? 'awake' : adapter.awake === false ? 'asleep' : 'unknown';

/**
 * The parameter of an adapter matching what the user typed: its name in the
 * adapter (any case) or its display name in any language.
 */
export function findParameter(adapter, wanted) {
  const target = String(wanted ?? '')
    .trim()
    .toLowerCase();
  if (!target) return null;
  for (const language of ['en', 'fr', 'de', 'es']) {
    const found = parameterFeatures(adapter, language).find(
      (p) => p.name.toLowerCase() === target || p.label.toLowerCase() === target,
    );
    if (found) return found;
  }
  return null;
}

export const SCENE_ACTIONS = {
  async get_vehicle(hub, { fields = {} }) {
    const language = hub.config?.language ?? 'fr';
    const adapter = hub.adapterOf(fields.device);
    if (!adapter) {
      throw new ActionFailure(ACTION_ERRORS.unknown_adapter);
    }
    const device = hub.deviceOf(adapter);
    const name = device?.name ?? defaultName(adapter);
    const status = statusOf(adapter);
    const parameter = findParameter(adapter, fields.parameter);
    const raw = parameter ? adapter.values?.[parameter.name] : undefined;
    const value = parameter && raw !== undefined ? stateOf(parameter.spec, raw) : null;
    const localized = parameter
      ? parameterFeatures(adapter, language).find((p) => p.name === parameter.name)
      : null;
    const now = hub.now();
    return {
      sentence: vehicleSentence(
        { name, status, batteryVoltage: adapter.batteryVoltage, since: adapter.since },
        localized && value !== null
          ? {
              label: localized.label,
              text: `${formatNumber(value, language)}${localized.spec.unit === 'percent' ? ' %' : ''}`,
            }
          : null,
        language,
        now,
      ),
      vehicle: name,
      status: pick(STATUS_LABELS, language)[status],
      awake: adapter.awake === true,
      battery_voltage:
        adapter.batteryVoltage === null ? -1 : Math.round(adapter.batteryVoltage * 100) / 100,
      ecu_online: adapter.awake === true && adapter.ecuOnline === true,
      value: value ?? -1,
      value_known: value !== null,
      last_seen: adapter.lastSeen ? formatTime(adapter.lastSeen, language, now) : '',
    };
  },
};
