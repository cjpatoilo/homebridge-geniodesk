# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `childLockControl: "power"`: use the selector's power state as the Child Lock (on = unlocked, off = locked) instead of a separate switch.
- Child Lock switch on the preset selector (`child_lock` data point): locks the desk's keypad, reads its state from the device status on demand. Disable with `childLock: false`.
- `display: "selector"` option: one accessory per desk with a picker for the four presets (HomeKit Television service, published as an external accessory), with a configurable media icon (`selectorIcon`).
- Best-effort support for Node.js 20.19+ with Homebridge 1.x (Node.js 20 is end of life; Homebridge 2.x requires Node.js 22.12+).
- CI job for Node.js 20 against Homebridge 1.x.

### Changed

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
