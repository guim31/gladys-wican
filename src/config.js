// -----------------------------------------------------------------------------
// DEFAULT_CONFIG mirrors the manifest defaults (test/manifest.test.js checks
// it), normalizeConfig turns what Gladys returns into checked values.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Thresholds of the "12 V battery low" trigger, in volts (a `select`: the
// number fields of Gladys only accept integers).
export const LOW_VOLTAGES = ['11.5', '11.8', '12.0', '12.2', '12.4'];

// Several adapters (several cars) at most, one address each.
export const MAX_ADDRESSES = 5;

export const DEFAULT_CONFIG = {
  address: '',
  poll_interval: 30,
  low_voltage: '12.0',
  language: 'fr',
};

export const LIMITS = {
  // 20 s at least: even 80 parameters changing at every reading stay under
  // the 300 states per minute of the core (only changes are published).
  poll_interval: { min: 20, max: 3600 },
};

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function integer(value, key) {
  const number = typeof value === 'string' ? Number(value.replace(',', '.')) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) {
    return DEFAULT_CONFIG[key];
  }
  const { min, max } = LIMITS[key];
  return Math.min(max, Math.max(min, Math.round(number)));
}

/**
 * One address as typed by the user -> `http://host[:port]`, or null.
 * Accepts `192.0.2.10`, `192.0.2.10:8080`, `http://wican.lan/`, `[2001:db8::1]`.
 */
export function normalizeAddress(raw) {
  let value = text(raw);
  if (!value) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `http://${value}`;
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  // The adapter serves plain HTTP on its own network; no credentials, no path.
  if (url.protocol !== 'http:' || url.username || url.password || !url.hostname) {
    return null;
  }
  return `http://${url.host}`;
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const typed = text(source.address)
    .split(/[\s,;]+/)
    .filter(Boolean);
  const addresses = [];
  const invalid = [];
  for (const entry of typed) {
    const address = normalizeAddress(entry);
    if (!address) {
      invalid.push(entry);
    } else if (!addresses.includes(address) && addresses.length < MAX_ADDRESSES) {
      addresses.push(address);
    }
  }
  const voltage = text(source.low_voltage).replace(',', '.');
  return {
    addresses,
    invalidAddresses: invalid,
    pollIntervalMs:
      integer(source.poll_interval ?? DEFAULT_CONFIG.poll_interval, 'poll_interval') * 1000,
    lowVoltage: Number(LOW_VOLTAGES.includes(voltage) ? voltage : DEFAULT_CONFIG.low_voltage),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
