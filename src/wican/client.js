// -----------------------------------------------------------------------------
// HTTP client of the WiCAN adapter (firmware meatpiHQ/wican-fw, the web server
// of main/config_server.c). Three read-only GET requests, no authentication:
//
//   /check_status     status JSON: device id, versions, battery voltage
//                     ("12.6V"), ECU status, sleep settings... and, in clear,
//                     the Wi-Fi and MQTT passwords of the adapter: the body is
//                     never logged nor stored, parse.js keeps the safe fields.
//   /autopid_data     the last values of the AutoPID: a flat object, a number
//                     per parameter, "on"/"off" for a binary one;
//                     {"error":"No data available"} when AutoPID is not set up.
//   /load_car_config  the class and unit of each AutoPID parameter
//                     ({"SOC": {"class": "battery", "unit": "%"}}).
//
// The adapter sleeps when the car is off (its Wi-Fi goes down): a timeout or
// a refused connection is `unreachable`, the normal state of a parked car,
// never an error. An answer that is not the expected JSON is `invalid`.
// -----------------------------------------------------------------------------

export const TIMEOUT_MS = 5000;
// /autopid_data may make the adapter query the car first (AutoPID polling
// disabled): a longer delay.
export const DATA_TIMEOUT_MS = 8000;
// A WiCAN Pro with every cell voltage of a big pack stays under 64 KB.
export const MAX_BODY_BYTES = 512 * 1024;

export class WicanError extends Error {
  /**
   * @param {'unreachable' | 'invalid'} kind
   * @param {string} message never an URL with credentials, never a body
   * @param {string} [code] ECONNREFUSED, ETIMEDOUT, ENOTFOUND, HTTP_404...
   */
  constructor(kind, message, code) {
    super(message);
    this.name = 'WicanError';
    this.kind = kind;
    this.code = code;
  }
}

async function readCapped(response, max) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) {
    throw new WicanError('invalid', `answer too large (${declared} bytes)`, 'TOO_LARGE');
  }
  if (!response.body) {
    return '';
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      throw new WicanError('invalid', `answer too large (over ${max} bytes)`, 'TOO_LARGE');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function networkCode(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'ETIMEDOUT';
  return err?.cause?.code ?? err?.code ?? 'EFETCH';
}

export class WicanClient {
  /**
   * @param {string} baseUrl `http://host[:port]` (config.normalizeAddress)
   * @param {{ fetch?: typeof fetch }} [options] test seam
   */
  constructor(baseUrl, { fetch: fetchImpl = globalThis.fetch } = {}) {
    this.baseUrl = baseUrl;
    this.fetch = fetchImpl;
  }

  /** GET a path -> its body as text; throws a WicanError. */
  async getText(path, timeoutMs = TIMEOUT_MS) {
    let response;
    try {
      response = await this.fetch(`${this.baseUrl}${path}`, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json' },
        redirect: 'error',
      });
    } catch (err) {
      const code = networkCode(err);
      throw new WicanError('unreachable', `${path}: no answer (${code})`, code);
    }
    let body;
    try {
      body = await readCapped(response, MAX_BODY_BYTES);
    } catch (err) {
      if (err instanceof WicanError) throw err;
      // The connection dropped mid-answer: the adapter is going to sleep.
      const code = networkCode(err);
      throw new WicanError('unreachable', `${path}: answer cut (${code})`, code);
    }
    if (!response.ok) {
      throw new WicanError(
        'invalid',
        `${path}: HTTP ${response.status}`,
        `HTTP_${response.status}`,
      );
    }
    return body;
  }

  /** GET a path -> its JSON object; throws a WicanError. */
  async getJson(path, timeoutMs) {
    const body = await this.getText(path, timeoutMs);
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      // `NONE` (no car profile) or an HTML page: not an error of the network.
      throw new WicanError('invalid', `${path}: not JSON`, 'NOT_JSON');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new WicanError('invalid', `${path}: not a JSON object`, 'NOT_OBJECT');
    }
    return data;
  }

  status() {
    return this.getJson('/check_status');
  }

  autopidData() {
    return this.getJson('/autopid_data', DATA_TIMEOUT_MS);
  }

  carConfig() {
    return this.getJson('/load_car_config');
  }
}
