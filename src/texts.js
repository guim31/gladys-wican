// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface (German says "du", Spanish "usted"). Picked with the `language`
// field of the configuration: a device integration and its scene actions do
// not receive the user's language (a widget does).
// -----------------------------------------------------------------------------

export const pick = (table, language) => table[language] ?? table.en;

// Names of the features every adapter has (frozen at the device creation).
export const NAMES = {
  en: {
    battery_voltage: '12 V battery voltage',
    awake: 'Adapter awake',
    ecu_online: 'ECU responding',
  },
  fr: {
    battery_voltage: 'Tension de la batterie 12 V',
    awake: 'Adaptateur éveillé',
    ecu_online: 'Calculateur joignable',
  },
  de: {
    battery_voltage: '12-V-Batteriespannung',
    awake: 'Adapter wach',
    ecu_online: 'Steuergerät antwortet',
  },
  es: {
    battery_voltage: 'Tensión de la batería de 12 V',
    awake: 'Adaptador activo',
    ecu_online: 'Centralita responde',
  },
};

// Names of well-known AutoPID parameters, keyed by their name in upper case
// without separators (`VehicleSpeed` -> VEHICLESPEED). Any other parameter
// keeps the name the adapter gives it.
export const PARAMETER_NAMES = {
  en: {
    SOC: 'State of charge',
    SOH: 'Battery health (SOH)',
    SPEED: 'Speed',
    ENGINERPM: 'Engine speed (rpm)',
    COOLANTTMP: 'Coolant temperature',
    FUEL: 'Fuel level',
    ODOMETER: 'Odometer',
    RANGE: 'Range',
    CALCENGINELOAD: 'Engine load',
    AMBIENTAIRTEMP: 'Outside temperature',
    CONTROLMODULEVOLT: 'ECU voltage',
    HVV: 'HV battery voltage',
    HVA: 'HV battery current',
    CHARGING: 'Charging',
  },
  fr: {
    SOC: 'Niveau de charge',
    SOH: 'Santé de la batterie (SOH)',
    SPEED: 'Vitesse',
    ENGINERPM: 'Régime moteur (tr/min)',
    COOLANTTMP: 'Température liquide de refroidissement',
    FUEL: 'Niveau de carburant',
    ODOMETER: 'Kilométrage',
    RANGE: 'Autonomie',
    CALCENGINELOAD: 'Charge moteur',
    AMBIENTAIRTEMP: 'Température extérieure',
    CONTROLMODULEVOLT: 'Tension du calculateur',
    HVV: 'Tension de la batterie HT',
    HVA: 'Courant de la batterie HT',
    CHARGING: 'En charge',
  },
  de: {
    SOC: 'Ladestand',
    SOH: 'Batteriezustand (SOH)',
    SPEED: 'Geschwindigkeit',
    ENGINERPM: 'Motordrehzahl (U/min)',
    COOLANTTMP: 'Kühlmitteltemperatur',
    FUEL: 'Tankfüllstand',
    ODOMETER: 'Kilometerstand',
    RANGE: 'Reichweite',
    CALCENGINELOAD: 'Motorlast',
    AMBIENTAIRTEMP: 'Außentemperatur',
    CONTROLMODULEVOLT: 'Steuergerätespannung',
    HVV: 'HV-Batteriespannung',
    HVA: 'HV-Batteriestrom',
    CHARGING: 'Lädt',
  },
  es: {
    SOC: 'Estado de carga',
    SOH: 'Salud de la batería (SOH)',
    SPEED: 'Velocidad',
    ENGINERPM: 'Régimen del motor (rpm)',
    COOLANTTMP: 'Temperatura del refrigerante',
    FUEL: 'Nivel de combustible',
    ODOMETER: 'Cuentakilómetros',
    RANGE: 'Autonomía',
    CALCENGINELOAD: 'Carga del motor',
    AMBIENTAIRTEMP: 'Temperatura exterior',
    CONTROLMODULEVOLT: 'Tensión de la centralita',
    HVV: 'Tensión de la batería de AT',
    HVA: 'Corriente de la batería de AT',
    CHARGING: 'Cargando',
  },
};

// Other spellings of the same parameters (standard PIDs, vehicle profiles).
const ALIASES = {
  VEHICLESPEED: 'SPEED',
  RPM: 'ENGINERPM',
  ENGINECOOLANTTEMP: 'COOLANTTMP',
  COOLANTTEMP: 'COOLANTTMP',
  FUELTANKLEVEL: 'FUEL',
  FUELLEVEL: 'FUEL',
  ODO: 'ODOMETER',
};

/** The display name of a parameter in `language`. */
export function parameterName(name, language) {
  const compact = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const known = ALIASES[compact] ?? compact;
  return pick(PARAMETER_NAMES, language)[known] ?? name;
}

// State of an adapter: widget status, scene action output.
export const STATUS_LABELS = {
  en: { awake: 'Awake', asleep: 'Asleep or away', unknown: 'Never reached' },
  fr: { awake: 'Éveillé', asleep: 'En veille ou absent', unknown: 'Jamais joint' },
  de: { awake: 'Wach', asleep: 'Schläft oder weg', unknown: 'Nie erreicht' },
  es: { awake: 'Activo', asleep: 'En reposo o ausente', unknown: 'Nunca alcanzado' },
};

// Connection status shown in the Configuration screen (multi-language).
export const CONNECTION_TEXT = {
  noAddress: {
    en: 'Enter the IP address of your WiCAN (on your home Wi-Fi) in the configuration.',
    fr: "Saisissez l'adresse IP de votre WiCAN (sur le Wi-Fi de la maison) dans la configuration.",
    de: 'Trage die IP-Adresse deines WiCAN (im WLAN zu Hause) in der Konfiguration ein.',
    es: 'Introduzca la dirección IP de su WiCAN (en el Wi-Fi de casa) en la configuración.',
  },
  invalidAddress: {
    en: 'An address is not valid (expected e.g. 192.168.1.50): check the configuration.',
    fr: "Une adresse n'est pas valide (attendu par ex. 192.168.1.50) : vérifiez la configuration.",
    de: 'Eine Adresse ist ungültig (erwartet z. B. 192.168.1.50): Prüfe die Konfiguration.',
    es: 'Una dirección no es válida (se espera p. ej. 192.168.1.50): revise la configuración.',
  },
  notWican: {
    en: 'An address answers but is not a WiCAN: check the address in the configuration.',
    fr: "Une adresse répond mais n'est pas un WiCAN : vérifiez l'adresse dans la configuration.",
    de: 'Eine Adresse antwortet, ist aber kein WiCAN: Prüfe die Adresse in der Konfiguration.',
    es: 'Una dirección responde pero no es un WiCAN: revise la dirección en la configuración.',
  },
  initFailed: {
    en: 'The integration could not start: see its logs.',
    fr: "L'intégration n'a pas pu démarrer : consultez ses journaux.",
    de: 'Die Integration konnte nicht starten: Sieh dir ihre Protokolle an.',
    es: 'La integración no ha podido iniciarse: consulte sus registros.',
  },
};

// Errors of the actions (shown in red) and of the scene action.
export const ACTION_ERRORS = {
  no_address: CONNECTION_TEXT.noAddress,
  none_answered: {
    en: 'No WiCAN answered: the car is off (adapter asleep), away, or the address is wrong.',
    fr: "Aucun WiCAN n'a répondu : voiture coupée (adaptateur en veille), absente, ou mauvaise adresse.",
    de: 'Kein WiCAN hat geantwortet: Auto aus (Adapter schläft), weg oder falsche Adresse.',
    es: 'Ningún WiCAN ha respondido: coche apagado (adaptador en reposo), ausente o dirección errónea.',
  },
  unknown_adapter: {
    en: 'This WiCAN has never answered the integration yet.',
    fr: "Ce WiCAN n'a encore jamais répondu à l'intégration.",
    de: 'Dieser WiCAN hat der Integration noch nie geantwortet.',
    es: 'Este WiCAN todavía no ha respondido nunca a la integración.',
  },
};

// Success line of the "Test the adapters" action, one per address.
export const TEST_LINES = {
  en: {
    awake: '%s: %m awake, firmware %f, %v, %n AutoPID value(s).',
    asleep: '%s: no answer (asleep or away).',
    invalid: '%s: not a WiCAN.',
    noAutopid: ' AutoPID is not enabled on the adapter.',
  },
  fr: {
    awake: '%s : %m éveillé, firmware %f, %v, %n valeur(s) AutoPID.',
    asleep: '%s : pas de réponse (en veille ou absent).',
    invalid: "%s : ce n'est pas un WiCAN.",
    noAutopid: " L'AutoPID n'est pas activé sur l'adaptateur.",
  },
  de: {
    awake: '%s: %m wach, Firmware %f, %v, %n AutoPID-Wert(e).',
    asleep: '%s: keine Antwort (schläft oder weg).',
    invalid: '%s: kein WiCAN.',
    noAutopid: ' AutoPID ist auf dem Adapter nicht aktiviert.',
  },
  es: {
    awake: '%s: %m activo, firmware %f, %v, %n valor(es) AutoPID.',
    asleep: '%s: sin respuesta (en reposo o ausente).',
    invalid: '%s: no es un WiCAN.',
    noAutopid: ' AutoPID no está activado en el adaptador.',
  },
};

/** `%s is %v` + { s, v } -> the text; the values are never parsed again. */
export function fill(template, values) {
  return template.replace(/%([a-z])/g, (match, key) =>
    Object.hasOwn(values, key) ? values[key] : match,
  );
}

const LOCALES = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };

/** `12.6 V` with the decimal separator of the language, `?` when unknown. */
export function formatVoltage(value, language) {
  if (value === null || value === undefined) return '? V';
  const text = value.toLocaleString(LOCALES[language] ?? LOCALES.en, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });
  return `${text} V`;
}

/** A number with the decimal separator of the language. */
export function formatNumber(value, language, digits = 2) {
  return value.toLocaleString(LOCALES[language] ?? LOCALES.en, {
    maximumFractionDigits: digits,
  });
}

/**
 * A time for a widget or a scene: `14:05` today, `03/11 14:05` before.
 * @param {number} ms
 * @param {string} language
 * @param {number} now
 */
export function formatTime(ms, language, now) {
  const locale = LOCALES[language] ?? LOCALES.en;
  const date = new Date(ms);
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (new Date(now).toLocaleDateString(locale) === date.toLocaleDateString(locale)) {
    return time;
  }
  const day = date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
  return `${day} ${time}`;
}

// The sentence of the scene action `get_vehicle`.
const SENTENCES = {
  en: {
    awake: '%s is awake, 12 V battery at %v',
    asleep: '%s is asleep or away since %t',
    unknown: '%s has never answered',
    value: ', %p: %x',
  },
  fr: {
    awake: '%s est éveillé, batterie 12 V à %v',
    asleep: '%s est en veille ou absent depuis %t',
    unknown: "%s n'a jamais répondu",
    value: ', %p : %x',
  },
  de: {
    awake: '%s ist wach, 12-V-Batterie bei %v',
    asleep: '%s schläft oder ist weg seit %t',
    unknown: '%s hat nie geantwortet',
    value: ', %p: %x',
  },
  es: {
    awake: '%s está activo, batería de 12 V a %v',
    asleep: '%s está en reposo o ausente desde %t',
    unknown: '%s nunca ha respondido',
    value: ', %p: %x',
  },
};

/**
 * "Zoe is awake, 12 V battery at 12.6 V, State of charge: 80."
 * @param {{ name: string, status: string, batteryVoltage: number | null,
 *   since: number | null }} view
 * @param {{ label: string, text: string } | null} parameter
 */
export function vehicleSentence(view, parameter, language, now) {
  const texts = pick(SENTENCES, language);
  let sentence = fill(texts[view.status], {
    s: view.name,
    v: formatVoltage(view.batteryVoltage, language),
    t: view.since === null ? '?' : formatTime(view.since, language, now),
  });
  if (parameter) {
    sentence += fill(texts.value, { p: parameter.label, x: parameter.text });
  }
  return `${sentence}.`;
}
