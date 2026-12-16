// -----------------------------------------------------------------------------
// AutoPID parameters -> feature fields: the units of the standard PIDs and of
// the vehicle profiles of the firmware, the classes, the well-known names.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CELL_PATTERN, parameterKey, specOf, stateOf } from '../src/wican/params.js';
import { parameterName } from '../src/texts.js';

const couple = (spec) => `${spec.category}/${spec.type}${spec.unit ? ` ${spec.unit}` : ''}`;

test('the unit decides the couple, the class and the name refine it', () => {
  const cases = [
    ['SOC', { cls: 'battery', unit: '%' }, 'electrical-vehicle-battery/battery-level percent'],
    ['SOH', { cls: 'none', unit: '%' }, 'level-sensor/liquid-level-percent percent'],
    [
      'FuelTankLevel',
      { cls: 'volume_storage', unit: '%' },
      'level-sensor/liquid-level-percent percent',
    ],
    [
      'EngineCoolantTemp',
      { cls: 'temperature', unit: 'degC' },
      'temperature-sensor/decimal celsius',
    ],
    ['TMP_A', { cls: 'none', unit: '°C' }, 'temperature-sensor/decimal celsius'],
    ['VehicleSpeed', { cls: 'speed', unit: 'km/h' }, 'speed-sensor/decimal kilometer-per-hour'],
    ['EngineRPM', { cls: 'speed', unit: 'rpm' }, 'speed-sensor/integer'],
    ['ENGINE_RPM', { cls: 'frequency', unit: 'RPM' }, 'speed-sensor/integer'],
    ['ControlModuleVolt', { cls: 'voltage', unit: 'V' }, 'energy-sensor/voltage volt'],
    ['HV_A', { cls: 'current', unit: 'A' }, 'energy-sensor/current ampere'],
    ['HV_W', { cls: 'power', unit: 'W' }, 'energy-sensor/power watt'],
    ['REGEN_MAX', { cls: 'power', unit: 'kW' }, 'energy-sensor/power kilowatt'],
    ['KWH_CHARGED', { cls: 'energy', unit: 'kWh' }, 'energy-sensor/energy kilowatt-hour'],
    ['ODOMETER', { cls: 'distance', unit: 'km' }, 'electrical-vehicle-state/odometer km'],
    ['ODOMETER_MI', { cls: 'distance', unit: 'mi' }, 'electrical-vehicle-state/odometer mile'],
    [
      'RANGE',
      { cls: 'distance', unit: 'km' },
      'electrical-vehicle-battery/battery-range-estimate km',
    ],
    ['TYRE_P_FL', { cls: 'pressure', unit: 'psi' }, 'electrical-vehicle-state/tire-pressure psi'],
    ['FUEL_PRESSURE', { cls: 'pressure', unit: 'kPa' }, 'pressure-sensor/decimal kPa'],
    ['OP_TIME', { cls: 'none', unit: 'hours' }, 'duration/decimal hours'],
    ['STEER_ANGLE', { cls: 'none', unit: 'deg' }, 'angle-sensor/integer degree'],
    ['CHARGING', { cls: 'battery_charging', unit: '' }, 'battery/charging'],
    ['CHARGING_DC', { cls: 'plug', unit: '' }, 'electrical-vehicle-charge/plugged'],
    ['IGNITION', { cls: 'none', unit: '', binary: true }, 'input/binary'],
    ['HV_AH_CHARGED', { cls: 'none', unit: 'Ah' }, 'unknown/unknown'],
    ['HV_C_D_MIN_NO', { cls: 'none', unit: 'none' }, 'unknown/unknown'],
    ['CO2', { cls: 'none', unit: 'ppm' }, 'unknown/unknown'],
  ];
  for (const [name, meta, expected] of cases) {
    assert.equal(couple(specOf(name, meta)), expected, name);
  }
  assert.equal(specOf('HV_AH_CHARGED', { unit: 'Ah' }).unitLabel, 'Ah');
  assert.equal(specOf('X', { unit: '' }).unitLabel, null);
});

test('values are converted and rounded, binaries are 0/1', () => {
  const mph = specOf('SPEED', { unit: 'mph' });
  assert.equal(mph.unit, 'kilometer-per-hour');
  assert.equal(stateOf(mph, 60), 96.6);
  assert.equal(stateOf(specOf('SOC', { unit: '%' }), 80.456), 80.5);
  assert.equal(stateOf(specOf('RPM', { unit: 'rpm' }), 812.25), 812);
  assert.equal(stateOf(specOf('HV_A', { unit: 'A' }), -0.001), 0);
  assert.equal(stateOf(specOf('IGNITION', { binary: true }), true), 1);
  assert.equal(stateOf(specOf('IGNITION', { binary: true }), 0), 0);
  assert.equal(stateOf(specOf('X', {}), Number.NaN), null);
});

test('feature keys are stable slugs; per-cell values are recognized', () => {
  assert.equal(parameterKey('SOC'), 'pid-soc');
  assert.equal(parameterKey('Vehicle Speed'), 'pid-vehicle_speed');
  assert.equal(parameterKey('HV_T_1'), 'pid-hv_t_1');
  assert.equal(parameterKey('Température'), 'pid-temperature');
  assert.equal(parameterKey('***'), 'pid-x');
  assert.ok(CELL_PATTERN.test('HV_C_V_001'));
  assert.ok(!CELL_PATTERN.test('HV_C_V_MAX'));
});

test('well-known parameters get a name in the language, the others keep theirs', () => {
  assert.equal(parameterName('SOC', 'fr'), 'Niveau de charge');
  assert.equal(parameterName('VehicleSpeed', 'de'), 'Geschwindigkeit');
  assert.equal(parameterName('ENGINE_RPM', 'es'), 'Régimen del motor (rpm)');
  assert.equal(parameterName('TYRE_P_FL', 'fr'), 'TYRE_P_FL');
});
