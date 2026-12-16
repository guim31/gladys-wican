// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `vehicle`.
//
// One vehicle (the first added when none is chosen): its 12 V battery and up
// to five AutoPID values as tiles, live when the feature exists in Gladys
// (device-bound tiles follow the states with no refresh), and a status block
// (awake or asleep since, ECU, firmware) that can be hidden. The name shown is
// the one given in Gladys. The hub nudges the widget when an adapter wakes up
// or falls asleep, and when a device is created, updated or deleted.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { defaultName, deviceIds, featureKeyOf, parameterFeatures } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { findParameter, statusOf } from './scenes.js';
import { stateOf } from './wican/params.js';
import { fill, formatNumber, formatTime, NAMES, pick, STATUS_LABELS } from './texts.js';

export { WIDGET_KEY };

export const MAX_VALUES = 5;

// Shown when no parameter is chosen, the first ones the adapter has.
export const DEFAULT_PARAMETERS = [
  'SOC',
  'FUEL',
  'FuelTankLevel',
  'RANGE',
  'SPEED',
  'VehicleSpeed',
  'COOLANT_TMP',
  'EngineCoolantTemp',
  'ODOMETER',
  'Odometer',
];

export const TEXT = {
  empty: {
    en: 'No WiCAN added to Gladys yet: add it from the Discovery tab once it has answered.',
    fr: "Aucun WiCAN ajouté à Gladys : ajoutez-le depuis l'onglet Découverte après sa première réponse.",
    de: 'Noch kein WiCAN in Gladys: Füge ihn nach seiner ersten Antwort im Tab Erkennung hinzu.',
    es: 'Ningún WiCAN añadido a Gladys: añádalo desde la pestaña Descubrimiento tras su primera respuesta.',
  },
  state: { en: 'Adapter', fr: 'Adaptateur', de: 'Adapter', es: 'Adaptador' },
  since: { en: 'since %t', fr: 'depuis %t', de: 'seit %t', es: 'desde %t' },
  ecu: { en: 'ECU', fr: 'Calculateur', de: 'Steuergerät', es: 'Centralita' },
  ecuOn: { en: 'Responding', fr: 'Joignable', de: 'Antwortet', es: 'Responde' },
  ecuOff: { en: 'Not responding', fr: 'Muet', de: 'Antwortet nicht', es: 'No responde' },
  firmware: { en: 'Firmware', fr: 'Firmware', de: 'Firmware', es: 'Firmware' },
  battery: { en: '12 V battery', fr: 'Batterie 12 V', de: '12-V-Batterie', es: 'Batería 12 V' },
};

const SHORT_UNITS = {
  percent: '%',
  volt: 'V',
  millivolt: 'mV',
  ampere: 'A',
  milliampere: 'mA',
  kilowatt: 'kW',
  watt: 'W',
  'kilowatt-hour': 'kWh',
  'watt-hour': 'Wh',
  celsius: '°C',
  fahrenheit: '°F',
  'kilometer-per-hour': 'km/h',
  'meter-per-second': 'm/s',
  km: 'km',
  mile: 'mi',
  m: 'm',
  psi: 'psi',
  kPa: 'kPa',
  bar: 'bar',
  hPa: 'hPa',
  pascal: 'Pa',
  ppm: 'ppm',
  hours: 'h',
  minutes: 'min',
  seconds: 's',
  degree: '°',
  liter: 'L',
};

const STATUS_COLORS = {
  awake: WIDGET_COLORS.SUCCESS,
  asleep: WIDGET_COLORS.NEUTRAL,
  unknown: WIDGET_COLORS.WARNING,
};

const truncate = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The parameters to show: those typed in the settings, or the defaults. */
function chosenParameters(adapter, setting) {
  const typed = String(setting ?? '')
    .split(/[,;\n]+/)
    .map((name) => name.trim())
    .filter(Boolean);
  const found = [];
  const add = (parameter) => {
    if (parameter && !found.some((p) => p.name === parameter.name)) found.push(parameter);
  };
  if (typed.length) {
    for (const name of typed) add(findParameter(adapter, name));
  } else {
    for (const name of DEFAULT_PARAMETERS) {
      if (Object.hasOwn(adapter.params ?? {}, name)) add(findParameter(adapter, name));
    }
  }
  return found.slice(0, MAX_VALUES);
}

/**
 * @param {object} hub
 * @param {{ settings?: object, language?: string }} request
 */
export function buildContent(hub, { settings = {}, language = 'en' } = {}) {
  const lang = NAMES[language] ? language : 'en';
  const added = hub
    .visibleAdapters()
    .map((adapter) => ({ adapter, device: hub.deviceOf(adapter) }))
    .filter(({ device }) => device);
  const chosen =
    (settings.device && added.find(({ device }) => device.external_id === settings.device)) ||
    added[0];
  if (!chosen) {
    return {
      ttl_seconds: 300,
      components: [{ type: 'text', variant: 'body', text: pick(TEXT.empty, lang) }],
    };
  }
  const { adapter, device } = chosen;
  const ids = deviceIds(hub.gladys, adapter.id);
  const features = new Set((device.features ?? []).map((f) => featureKeyOf(f.external_id)));
  const components = [
    { type: 'text', variant: 'heading', text: truncate(device.name ?? defaultName(adapter), 40) },
  ];

  // Tiles: live when the feature exists in Gladys, else the last value read.
  const tile = (key, label, value, unit) => {
    if (features.has(key)) {
      return { type: 'value', label: truncate(label, 24), device_feature: ids.feature(key) };
    }
    if (value === null || value === undefined) return null;
    return {
      type: 'value',
      label: truncate(label, 24),
      value: formatNumber(value, lang),
      ...(unit ? { unit } : {}),
    };
  };
  const tiles = [
    tile('battery_voltage', pick(TEXT.battery, lang), adapter.batteryVoltage, 'V'),
    ...chosenParameters(adapter, settings.parameters).map((parameter) => {
      const localized = parameterFeatures(adapter, lang).find((p) => p.name === parameter.name);
      const raw = adapter.values?.[parameter.name];
      return tile(
        parameter.key,
        localized.label,
        raw === undefined ? null : stateOf(parameter.spec, raw),
        SHORT_UNITS[parameter.spec.unit],
      );
    }),
  ].filter(Boolean);
  components.push(...tiles);

  if (settings.show_status !== false) {
    const status = statusOf(adapter);
    const now = hub.now();
    const since =
      adapter.since && status !== 'unknown'
        ? ` ${fill(pick(TEXT.since, lang), { t: formatTime(adapter.since, lang, now) })}`
        : '';
    const items = [
      {
        label: pick(TEXT.state, lang),
        value: truncate(`${pick(STATUS_LABELS, lang)[status]}${since}`, 40),
        color: STATUS_COLORS[status],
      },
    ];
    if (status === 'awake' && adapter.ecuOnline !== null) {
      items.push({
        label: pick(TEXT.ecu, lang),
        value: pick(adapter.ecuOnline ? TEXT.ecuOn : TEXT.ecuOff, lang),
        color: adapter.ecuOnline ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
      });
    }
    if (adapter.firmware) {
      items.push({
        label: pick(TEXT.firmware, lang),
        value: truncate(`${adapter.hardware ?? 'WiCAN'} ${adapter.firmware}`, 40),
      });
    }
    components.push({ type: 'status', items });
  }
  return { ttl_seconds: 60, components };
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    get(hub, request) {
      return buildContent(hub, request ?? {});
    },
  },
};
