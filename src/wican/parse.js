// -----------------------------------------------------------------------------
// The answers of the adapter -> checked values. Only the fields listed here
// leave this file: /check_status also carries the Wi-Fi and MQTT passwords of
// the adapter, which are never read.
//
// Formats taken from the firmware (meatpiHQ/wican-fw, GPL-3.0, read only):
// config_server_get_status_json() and autopid_data_read() / autopid_get_config()
// of main/autopid.c.
// -----------------------------------------------------------------------------

import { WicanError } from './client.js';

export const MAX_NAME_LENGTH = 64;

const shortText = (value, max) =>
  typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : null;

/** "12.6V" -> 12.6, "N/A" -> null (no measure yet). */
export function parseVoltage(value) {
  const number =
    typeof value === 'number' ? value : Number.parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(number) && number >= 0 && number <= 60 ? number : null;
}

/**
 * The status of the adapter (/check_status).
 * @returns {{ deviceId: string, firmware: string | null, hardware: string | null,
 *   batteryVoltage: number | null, ecuOnline: boolean | null, autopid: boolean,
 *   sleepEnabled: boolean | null, sleepVoltage: number | null }}
 */
export function parseStatus(raw) {
  const firmware = shortText(raw?.fw_version, 20);
  const hardware = shortText(raw?.hw_version, 40);
  if (!firmware && !hardware) {
    throw new WicanError('invalid', '/check_status: not a WiCAN status', 'NOT_WICAN');
  }
  const id = shortText(raw.device_id, 40)?.toLowerCase();
  if (!id || !/^[0-9a-z_-]+$/.test(id)) {
    // Every WiCAN firmware since 2022 sends it (the MAC address, 12 hex digits).
    throw new WicanError('invalid', '/check_status: no device id', 'NO_DEVICE_ID');
  }
  const ecu = raw.ecu_status;
  const sleep = raw.sleep_status;
  return {
    deviceId: id,
    firmware,
    hardware,
    batteryVoltage: parseVoltage(raw.batt_voltage),
    ecuOnline: ecu === 'online' ? true : ecu === 'offline' ? false : null,
    autopid: raw.protocol === 'auto_pid',
    sleepEnabled: sleep === 'enable' ? true : sleep === 'disable' ? false : null,
    sleepVoltage: parseVoltage(raw.sleep_volt),
  };
}

const validName = (name) =>
  typeof name === 'string' && name.trim() !== '' && name.length <= MAX_NAME_LENGTH;

/**
 * The values of the AutoPID (/autopid_data).
 * @returns {Map<string, number | boolean>} a binary parameter as a boolean
 */
export function parseValues(raw) {
  const values = new Map();
  for (const [name, value] of Object.entries(raw ?? {})) {
    if (!validName(name) || name === 'error') continue;
    if (typeof value === 'number' && Number.isFinite(value)) {
      values.set(name, value);
    } else if (value === 'on' || value === 'off') {
      values.set(name, value === 'on');
    }
  }
  return values;
}

/**
 * The class and unit of each AutoPID parameter (/load_car_config).
 * @returns {Map<string, { cls: string, unit: string }>}
 */
export function parseCarConfig(raw) {
  const config = new Map();
  for (const [name, meta] of Object.entries(raw ?? {})) {
    if (!validName(name) || !meta || typeof meta !== 'object') continue;
    config.set(name, {
      cls: shortText(meta.class, 32)?.toLowerCase() ?? '',
      unit: shortText(meta.unit, 16) ?? '',
    });
  }
  return config;
}
