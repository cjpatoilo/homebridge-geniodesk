# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-11

### Added

- Security policy (`.github/security.md`) with a private channel for reporting vulnerabilities.

### Changed

- Shorter readme, focused on installing, configuring and using the plugin.
- Removed the `childLock` option. The power button is always the Child Lock on desks with the `child_lock` data point; an old `childLock` value is ignored.
- Documented and recorded on hardware that choosing a preset while the keypad is locked does not turn the power on, so the Child Lock stays on.

## [0.1.0] - 2026-12-11

First release.

Published as `homebridge-geniodesk`.

### Added

- `GenioDeskPlatform` dynamic platform for Homebridge 1.8+ and 2.x, on Node.js 22.12+, 24 and 26.
- Tuya Cloud transport (Smart Home project, app-account login) with zero runtime dependencies.
- Read-only discovery of compatible GenioDesk desks (category `sjz`, verified product ID, `level` memory data point).
- Preset selector: each desk is one accessory with a picker for the four memory presets, listed in order (HomeKit Television service, published as an external accessory), with configurable names and media icon (`selectorIcon`).
- Child Lock on the selector's power button (`child_lock` data point): on = keypad unlocked, off = keypad locked. The state is read from the device status on demand. Disable with `childLock: false`.
- Safety measures: single-attempt commands, overlap rejection, no movement during startup, discovery or restore, and the power button never moves the desk.
- Empty placeholder rows in `devices`, as saved by the Homebridge UI form, are ignored.
- Homebridge UI configuration schema, `funding` links for the Homebridge UI donate button, a Homebridge Verified requirements checklist, CI (Node.js 22, 24 and 26; Homebridge 1.x and 2.x), tag-based npm release workflow with provenance, Dependabot, issue and pull request templates, tests next to the code with 100% coverage enforced, oxfmt formatting and oxlint linting with a pre-commit hook, ADR, and hardware validation checklist.

[Unreleased]: https://github.com/cjpatoilo/homebridge-geniodesk/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/cjpatoilo/homebridge-geniodesk/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/cjpatoilo/homebridge-geniodesk/releases/tag/v0.1.0
