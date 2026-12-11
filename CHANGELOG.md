# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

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
