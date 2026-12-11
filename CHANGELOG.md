# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Preset selector: each desk is one accessory with a picker for the four memory presets (HomeKit Television service, published as an external accessory), with a configurable media icon (`selectorIcon`).
- Child Lock on the selector's power button (`child_lock` data point): on = keypad unlocked, off = keypad locked. The state is read from the device status on demand. Disable with `childLock: false`.
- Best-effort support for Node.js 20.19+ with Homebridge 1.x (Node.js 20 is end of life; Homebridge 2.x requires Node.js 22.12+).
- CI job for Node.js 20 against Homebridge 1.x.

### Fixed

- The Home app now lists the presets in order (Memory 1, 2, 3, 4) via the Television `DisplayOrder` characteristic.
- Empty rows in `devices` (such as `{ "exclude": false }`, saved by the Homebridge UI form) no longer stop the plugin with "Every entry in "devices" needs an "id"". Rows that set a name, preset names or `exclude: true` without an ID are still rejected.

### Changed

- **Breaking:** the four memory preset switches are replaced by the preset selector. Cached switches are removed on startup; the selector must be added in the Home app with the bridge setup code.
- Test runner downgraded from Vitest 5 to Vitest 4.1, the latest major that runs on Node.js 20.

## [0.1.0] - Unreleased

### Added

- `GenioDeskPlatform` dynamic platform for Homebridge 1.8+ and 2.x.
- Tuya Cloud transport (Smart Home project, app-account login) with zero runtime dependencies.
- Read-only discovery of compatible GenioDesk desks (category `sjz`, verified product ID, `level` memory data point).
- Four momentary `Switch` accessories per desk (Memory 1–4) with stable UUIDs and configurable names.
- Safety measures: single-attempt commands, overlap rejection, no movement during startup, discovery or cache restoration.
- Homebridge UI configuration schema, CI, ADR, and hardware validation checklist.

[Unreleased]: https://github.com/cjpatoilo/homebridge-geniodesk/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/cjpatoilo/homebridge-geniodesk/releases/tag/v0.1.0
