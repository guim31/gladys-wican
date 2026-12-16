# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-16

### Added

- Your WiCAN OBD-II adapter (MeatPi) in Gladys, read locally over its HTTP API
  on your home Wi-Fi: one vehicle per adapter, several adapters supported.
- 12 V battery voltage, adapter awake or asleep, ECU responding, and one
  feature per AutoPID parameter of the adapter (state of charge, speed,
  temperatures, tyre pressures, odometer, range, on/off values...), named in
  English, French, German or Spanish for the common ones.
- A sleeping adapter (car off) is shown as asleep, without errors in the logs.
- Scene triggers: vehicle wakes up, vehicle falls asleep, 12 V battery low
  (adjustable threshold, once per drop).
- Scene action "Get the state of a vehicle": a ready-made sentence and the
  values, without waking the car.
- "WiCAN vehicle" dashboard widget: 12 V battery, chosen AutoPID values as live
  tiles, state of the adapter.
- "Test the adapters" action in the configuration screen.
- Documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-wican/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-wican/releases/tag/v1.0.0
