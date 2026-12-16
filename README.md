# WiCAN for Gladys Assistant

Gladys Assistant integration for the [WiCAN](https://www.meatpi.com/) OBD-II
adapters of MeatPi (open-source firmware
[meatpiHQ/wican-fw](https://github.com/meatpiHQ/wican-fw)). It reads the
adapter locally, over its HTTP API, on your home Wi-Fi. Each adapter becomes a
vehicle in Gladys:

- 12 V battery voltage, adapter awake (or asleep), ECU responding;
- one feature per **AutoPID** parameter set up on the adapter (state of charge,
  speed, temperatures, tyre pressures, odometer, range...), its kind taken from
  its unit and class;
- scene triggers when the vehicle wakes up, falls asleep and when its 12 V
  battery is low (adjustable threshold); a scene action that reads the state of
  a vehicle without waking it; a dashboard widget.

**Developed without the hardware: feedback welcome.** The tests replay the
answers of the firmware, rebuilt from its source code and its vehicle profiles
(unit tests, and the Docker image under the sandbox constraints of Gladys
against a fake WiCAN over HTTP); it has not run with a real adapter nor on a
real Gladys instance yet. Please report how it works on
[the issues](https://github.com/guim31/gladys-wican/issues).

## Requirements

- Gladys Assistant 5.2.0 or later.
- A WiCAN (OBD, Pro or USB) joined to your home Wi-Fi with a fixed IP address,
  in the AutoPID protocol with a vehicle profile.

## Installation

In Gladys, **Integrations → Install from GitHub**, address
`https://github.com/guim31/gladys-wican`. Then follow the
[documentation](docs/en.md) (also in [French](docs/fr.md),
[German](docs/de.md) and [Spanish](docs/es.md)).

## How it works

- Every polling interval (30 s by default), the container reads
  `/check_status`, `/autopid_data` and, when the adapter wakes up,
  `/load_car_config` on each configured address. The status of the adapter
  holds its Wi-Fi and MQTT passwords in clear: they are never read, logged nor
  stored.
- The adapter sleeps when the car is off and stops answering: after two
  readings without an answer it is "asleep or away", one log line, no error.
- Only the changed values are published (12 h heartbeat), for the adapters
  added to Gladys. The adapters seen (id, model, AutoPID parameters, last
  values) are kept in `/data/wican-adapters.json`.
- MQTT is not used: the HTTP API answers whatever the MQTT settings of the
  adapter, and needs no broker.

## Limits

- The HTTP API of the WiCAN firmware 4.x only fills the first parameter of
  each PID of a vehicle profile (`autopid_init`/`autopid_update_values` in
  `main/autopid.c`): with the Kia EV6 profile, only the speed comes out.
  Standard and one-parameter custom PIDs come out in full. Only parameters
  that received a value become features, so none stays empty.
- Local only: the car must be within reach of the Wi-Fi. A sleeping adapter
  and a car on the road look the same.
- Read-only: nothing is sent to the car, no setting of the adapter is changed.
- Per-cell voltages are left out; 80 AutoPID parameters at most per adapter,
  5 adapters at most.
- The `.local` name of the adapter does not resolve in the sandbox of Gladys:
  use its IP address.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
node test/helpers/fake-wican.js --serve ev6 8080   # a fake WiCAN over HTTP
```

See [CLAUDE.md](CLAUDE.md) for the project rules and the notes on WiCAN.

## Credits

- The HTTP API, the status fields, the AutoPID formats, the standard PIDs and
  the vehicle profiles (the Kia EV6 profile of the fixtures) come from the
  firmware [meatpiHQ/wican-fw](https://github.com/meatpiHQ/wican-fw) (GPL-3.0),
  read only: no code of it is copied. The fixtures use invented ids,
  addresses and passwords.
- The handling of sleep, per-cell values and units follows the Home Assistant
  integration [jay-oswald/ha-wican](https://github.com/jay-oswald/ha-wican)
  (MIT).
- Built from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js)
  and on the architecture of [gladys-torque](https://github.com/guim31/gladys-torque).

Not affiliated with MeatPi Electronics nor any car maker. WiCAN is a trademark
of its owner.

## License

Apache-2.0, see [LICENSE](LICENSE).
