// -----------------------------------------------------------------------------
// An AutoPID parameter of the adapter -> a Gladys feature.
//
// The parameters are those the user set up in the AutoPID page of the WiCAN
// (a vehicle profile, standard PIDs, custom PIDs): their names, classes and
// units come from the adapter, the integration does not know them in advance.
// The unit decides the category/type couple (only couples the Gladys front
// knows, test/gladys-rules.test.js), the class and a few well-known names
// refine it (state of charge, odometer, range, tyre pressure, plugged in,
// charging). A unit Gladys has no couple for gives `unknown/unknown`, with
// the unit written in the name.
//
// Units seen in the firmware: the standard PIDs of main/obd2_standard_pids.h
// (degC, km/h, rpm, %, V, kPa, km, deg, hours, minutes, seconds, count...) and
// the vehicle profiles of vehicle_profiles.json (V, °C, %, km, psi, kW, kWh,
// A, Ah, W, Wh, mi, ...).
//
// The feature key is derived from the parameter name and is forever: the
// same name always gives the same key.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CAT,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';

// Per-cell voltages and deteriorations (HV_C_V_001 ... HV_C_V_188 in the
// vehicle profiles): hundreds of values nobody automates on. Their minimum,
// maximum and spread (HV_C_V_MAX...) are kept.
export const CELL_PATTERN = /^HV_C_(V|D)_\d+$/i;

// More would flood the device page and the 300 states per minute of the core
// (the Kia EV6 profile has 66 parameters, per-cell values aside).
export const MAX_PARAMETERS = 80;

/** The feature key of a parameter: `pid-` and its name in [a-z0-9_]. */
export function parameterKey(name) {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `pid-${slug || 'x'}`;
}

/** A unit as written by the adapter -> a short canonical form. */
export function canonicalUnit(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/°|º|deg(rees?)?/g, 'deg')
    .replace(/\s+/g, '');
}

const KMH_PER_MPH = 1.609344;

const sensor = (category, type, unit, min, max, digits = 2) => ({
  category,
  type,
  unit,
  min,
  max,
  digits,
});

// Canonical unit -> feature fields. `convert` turns the raw value into the
// published unit.
const BY_UNIT = {
  '%': sensor(CAT.LEVEL_SENSOR, TYPE.LEVEL_SENSOR.LIQUID_LEVEL_PERCENT, UNIT.PERCENT, 0, 100, 1),
  v: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.VOLTAGE, UNIT.VOLT, 0, 1000),
  volts: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.VOLTAGE, UNIT.VOLT, 0, 1000),
  mv: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.VOLTAGE, UNIT.MILLI_VOLT, 0, 100000, 0),
  a: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.CURRENT, UNIT.AMPERE, -2000, 2000),
  ma: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.CURRENT, UNIT.MILLI_AMPERE, -100000, 100000, 0),
  kw: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.POWER, UNIT.KILOWATT, -1000, 1000),
  w: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.POWER, UNIT.WATT, -1000000, 1000000, 0),
  kwh: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.ENERGY, UNIT.KILOWATT_HOUR, 0, 1000000),
  wh: sensor(CAT.ENERGY_SENSOR, TYPE.ENERGY_SENSOR.ENERGY, UNIT.WATT_HOUR, 0, 1000000000, 0),
  degc: sensor(CAT.TEMPERATURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.CELSIUS, -60, 250, 1),
  c: sensor(CAT.TEMPERATURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.CELSIUS, -60, 250, 1),
  degf: sensor(CAT.TEMPERATURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.FAHRENHEIT, -76, 482, 1),
  f: sensor(CAT.TEMPERATURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.FAHRENHEIT, -76, 482, 1),
  'km/h': sensor(CAT.SPEED_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.KILOMETER_PER_HOUR, 0, 400, 1),
  kmh: sensor(CAT.SPEED_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.KILOMETER_PER_HOUR, 0, 400, 1),
  kph: sensor(CAT.SPEED_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.KILOMETER_PER_HOUR, 0, 400, 1),
  // The speed sensors of Gladys have no mph: converted.
  mph: {
    ...sensor(CAT.SPEED_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.KILOMETER_PER_HOUR, 0, 400, 1),
    convert: (value) => value * KMH_PER_MPH,
  },
  'm/s': sensor(CAT.SPEED_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.METER_PER_SECOND, 0, 120, 1),
  km: sensor(CAT.DISTANCE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.KM, 0, 2000000, 1),
  mi: sensor(CAT.DISTANCE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.MILE, 0, 1250000, 1),
  mile: sensor(CAT.DISTANCE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.MILE, 0, 1250000, 1),
  miles: sensor(CAT.DISTANCE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.MILE, 0, 1250000, 1),
  m: sensor(CAT.DISTANCE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.M, 0, 1000000, 1),
  psi: sensor(CAT.PRESSURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.PSI, 0, 1000, 1),
  kpa: sensor(CAT.PRESSURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.KILO_PASCAL, 0, 7000, 1),
  bar: sensor(CAT.PRESSURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.BAR, 0, 70),
  hpa: sensor(CAT.PRESSURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.HECTO_PASCAL, 0, 2000, 1),
  pa: sensor(CAT.PRESSURE_SENSOR, TYPE.SENSOR.DECIMAL, UNIT.PASCAL, 0, 1000000, 0),
  // Engine speed: a speed without unit (the speed sensors of Gladys have no
  // rpm), as the Torque Pro integration does.
  rpm: sensor(CAT.SPEED_SENSOR, TYPE.SENSOR.INTEGER, undefined, 0, 20000, 0),
  ppm: sensor(CAT.CO2_SENSOR, TYPE.SENSOR.INTEGER, UNIT.PPM, 0, 10000, 0),
  h: sensor(CAT.DURATION, TYPE.DURATION.DECIMAL, UNIT.HOURS, 0, 1000000, 1),
  hours: sensor(CAT.DURATION, TYPE.DURATION.DECIMAL, UNIT.HOURS, 0, 1000000, 1),
  min: sensor(CAT.DURATION, TYPE.DURATION.DECIMAL, UNIT.MINUTES, 0, 10000000, 0),
  minutes: sensor(CAT.DURATION, TYPE.DURATION.DECIMAL, UNIT.MINUTES, 0, 10000000, 0),
  s: sensor(CAT.DURATION, TYPE.DURATION.DECIMAL, UNIT.SECONDS, 0, 1000000000, 0),
  seconds: sensor(CAT.DURATION, TYPE.DURATION.DECIMAL, UNIT.SECONDS, 0, 1000000000, 0),
  deg: sensor(CAT.ANGLE_SENSOR, TYPE.SENSOR.INTEGER, UNIT.DEGREE, -360, 360, 0),
  l: sensor(CAT.VOLUME_SENSOR, TYPE.VOLUME_SENSOR.DECIMAL, UNIT.LITER, 0, 1000, 1),
  count: sensor(CAT.COUNTER_SENSOR, TYPE.SENSOR.INTEGER, undefined, 0, 1000000000, 0),
};

const UNKNOWN = sensor(CAT.UNKNOWN, TYPE.UNKNOWN.UNKNOWN, undefined, -1000000, 1000000);

const BINARY = { category: CAT.INPUT, type: TYPE.SENSOR.BINARY, min: 0, max: 1, digits: 0 };

/** Upper case, letters and digits only: `Vehicle Speed` -> `VEHICLESPEED`. */
const compact = (name) => name.toUpperCase().replace(/[^A-Z0-9]/g, '');

// SOC, SOC_D, LV_SOC... (a state of health in % is not a charge level).
const isStateOfCharge = (name) => /SOC/i.test(name) && !/SOH/i.test(name);

/**
 * The feature fields of a parameter.
 * @param {string} name the name of the parameter in the adapter
 * @param {{ cls?: string, unit?: string, binary?: boolean }} meta
 * @returns {{ category: string, type: string, unit?: string, min: number,
 *   max: number, digits: number, binary: boolean, unitLabel: string | null,
 *   convert?: (value: number) => number }}
 */
export function specOf(name, { cls = '', unit = '', binary = false } = {}) {
  if (binary || cls === 'plug' || cls === 'battery_charging') {
    if (cls === 'plug') {
      return {
        ...BINARY,
        category: CAT.ELECTRICAL_VEHICLE_CHARGE,
        type: TYPE.ELECTRICAL_VEHICLE_CHARGE.PLUGGED,
        binary: true,
        unitLabel: null,
      };
    }
    if (cls === 'battery_charging') {
      return {
        ...BINARY,
        category: CAT.BATTERY,
        type: TYPE.BATTERY.CHARGING,
        binary: true,
        unitLabel: null,
      };
    }
    return { ...BINARY, binary: true, unitLabel: null };
  }

  let canonical = canonicalUnit(unit);
  if (canonical === '' || canonical === 'none') {
    // No unit: the class may tell.
    if (cls === 'temperature') canonical = 'degc';
    else if (cls === 'battery' && isStateOfCharge(name)) canonical = '%';
    else if (cls === 'speed' && /RPM/i.test(name)) canonical = 'rpm';
  }
  const known = BY_UNIT[canonical];
  if (!known) {
    // `Ah`, `kOhm`, `g/s`, `Nm`, `count`, `ratio`...: no Gladys couple.
    const label = canonical === '' || canonical === 'none' ? null : String(unit).trim();
    return { ...UNKNOWN, binary: false, unitLabel: label };
  }
  if (known.category === CAT.CO2_SENSOR && cls !== 'carbon_dioxide') {
    return { ...UNKNOWN, binary: false, unitLabel: 'ppm' };
  }
  const spec = { ...known, binary: false, unitLabel: null };
  const upper = compact(name);

  // State of charge of a battery (HV or 12 V).
  if (canonical === '%' && isStateOfCharge(name)) {
    return {
      ...spec,
      category: CAT.ELECTRICAL_VEHICLE_BATTERY,
      type: TYPE.ELECTRICAL_VEHICLE_BATTERY.BATTERY_LEVEL,
    };
  }
  if (spec.category === CAT.DISTANCE_SENSOR && (spec.unit === UNIT.KM || spec.unit === UNIT.MILE)) {
    if (/ODO/.test(upper)) {
      return {
        ...spec,
        category: CAT.ELECTRICAL_VEHICLE_STATE,
        type: TYPE.ELECTRICAL_VEHICLE_STATE.ODOMETER,
      };
    }
    if (/RANGE/.test(upper)) {
      return {
        ...spec,
        category: CAT.ELECTRICAL_VEHICLE_BATTERY,
        type: TYPE.ELECTRICAL_VEHICLE_BATTERY.BATTERY_RANGE_ESTIMATE,
      };
    }
  }
  if (
    spec.category === CAT.PRESSURE_SENSOR &&
    [UNIT.BAR, UNIT.PSI, UNIT.KILO_PASCAL].includes(spec.unit) &&
    /TYRE|TIRE/.test(upper)
  ) {
    return {
      ...spec,
      category: CAT.ELECTRICAL_VEHICLE_STATE,
      type: TYPE.ELECTRICAL_VEHICLE_STATE.TIRE_PRESSURE,
    };
  }
  return spec;
}

/**
 * A raw value -> the published state (converted, rounded), or null when it
 * cannot be published.
 */
export function stateOf(spec, value) {
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  if (spec.binary) {
    return value > 0 ? 1 : 0;
  }
  const converted = spec.convert ? spec.convert(value) : value;
  const factor = 10 ** spec.digits;
  const rounded = Math.round(converted * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}
