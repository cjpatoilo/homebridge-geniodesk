# Homebridge Verified

[Homebridge Verified](https://github.com/homebridge/plugins/wiki/Verified-Plugins) plugins get a badge in the Homebridge UI and more visibility in its plugin search. This page tracks how **Homebridge GenioDesk** meets the [current requirements](https://github.com/homebridge/plugins/wiki/Verified-Plugins#current-requirements) (last checked December 2026), so changes don't break them.

| Requirement | Status | Where |
|---|---|---|
| Dynamic platform plugin | ✅ | `src/platform.ts` (`DynamicPlatformPlugin`) |
| Does not duplicate an existing verified plugin | ✅ | No verified GenioDesk plugin. `homebridge-tuya` exposes generic Tuya devices; this plugin targets the desk's memory presets and Child Lock, with movement safety rules (ADR 0001). |
| Published to npm, source on GitHub, issues enabled | ⏳ | Issues are enabled. Pending the first npm publish. |
| GitHub release with notes for every version | ✅ | `.github/workflows/release.yml` creates it from `changelog.md` |
| Runs on all supported LTS Node.js versions (22, 24, 26) | ✅ | `engines.node`, CI matrix, `src/metadata.test.ts` |
| Installs successfully and does not start unless configured | ✅ | Without a valid config the platform logs the problem and stays idle (`src/platform.test.ts`) |
| No post-install scripts that modify the system | ✅ | Only `prepare` (husky, development only); checked in `src/metadata.test.ts` |
| No TTY or non-standard startup parameters | ✅ | Configured entirely in the Homebridge UI |
| Implements the Plugin Settings GUI | ✅ | `config.schema.json` |
| No analytics or user tracking | ✅ | The only network calls go to the Tuya Cloud OpenAPI |
| Files written only to the Homebridge storage directory | ✅ | The plugin writes no files; pairing data is stored by Homebridge |
| No unhandled exceptions; errors are caught and logged | ✅ | Discovery, commands and Child Lock reads catch and log errors (100% test coverage) |

## Requesting verification

After the first release is on npm:

1. Check this table again against the [current requirements](https://github.com/homebridge/plugins/wiki/Verified-Plugins#current-requirements); they change over time.
1. Open a verification request in [homebridge/plugins](https://github.com/homebridge/plugins/issues/new/choose) and fill in the template.
1. Once approved, add the Homebridge Verified badge from the [homebridge/plugins](https://github.com/homebridge/plugins) README to `readme.md`.
