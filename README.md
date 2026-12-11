# Homebridge GenioDesk

[![CI](https://github.com/cjpatoilo/homebridge-geniodesk/actions/workflows/ci.yml/badge.svg)](https://github.com/cjpatoilo/homebridge-geniodesk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Homebridge plugin for GenioDesk smart standing desks. Each desk appears in Apple
Home as one accessory: a picker for its four memory presets, and a power button
that locks the desk's keypad (Child Lock).

> **Status: 0.1.0.** Discovery, preset recall and Child Lock have been validated on
> a GenioDesk PRO Smart. Some safety checks are still open. See
> [Hardware validation status](#hardware-validation-status).

## Features

- One accessory per desk with a picker for **Memory 1–4**. Choosing a preset recalls that stored position.
- **Child Lock** on the power button: on = keypad unlocked, off = keypad locked (desks with the `child_lock` data point).
- Custom names such as _Sitting_ or _Standing_.
- Finds compatible desks in your Tuya account automatically, including multiple desks.
- Setup through the Homebridge UI. You don't need to know Tuya data points, write device overrides, or run Home Assistant.
- No runtime dependencies. Commands are sent once and never replayed.

What it intentionally does **not** do: height sliders, manual up/down, memory
programming, height sync, or scheduled movements. The GenioDesk controller keeps
full responsibility for movement, height limits and anti-collision.

## ⚠️ Safety

Remote activation moves a heavy piece of furniture. **Make sure the movement area
around and under the desk is clear before activating a preset**, especially from
Siri, automations or outside the room. Be careful with HomeKit automations
that trigger presets when nobody is at the desk.

The plugin:

- never moves the desk at startup, during discovery, during cache restoration or on reconnection;
- sends each command exactly once and never retries when the result is uncertain;
- rejects a new command while another one for the same desk is in flight (instead of queueing it);
- never moves the desk when the power button (Child Lock) is used.

## Supported devices

| Device              | Tuya category | Product ID         | Status                    |
| ------------------- | ------------- | ------------------ | ------------------------- |
| GenioDesk PRO Smart | `sjz`         | `ftbc8rp8ipksdfpv` | Validated (December 2026) |

Only devices that match **all** of the following are exposed: category `sjz`, a
verified product ID, and a writable `level` Enum data point with `level_1`…`level_4`.
Other Tuya desks with the same data point can be opted in manually. See
[Configuration](#configuration).

## Requirements

- Homebridge 1.8+ or 2.x
- Node.js 22.12+, 24 or 26
- The desk paired in the **Smart Life** or **Tuya Smart** app
- A **Tuya Developer Platform cloud project**. See below.

### Do I need a Tuya cloud project or a subscription?

Yes, you need a cloud project. The plugin controls the desk through the official
Tuya Cloud OpenAPI, which requires a free cloud project on the
[Tuya Developer Platform](https://platform.tuya.com/) linked to your app account.
The required **IoT Core** API service is included in a free trial. Tuya requires
you to extend that trial periodically from the platform (free for personal use,
at the time of writing). If it expires, the plugin logs a clear error and the
desk stops responding to HomeKit until you renew it. Local LAN control is a possible
future improvement.

### Compatibility

| Node.js | Homebridge 1.x | Homebridge 2.x |
| ------- | -------------- | -------------- |
| 22.12+  | ✔              | ✔              |
| 24      | ✔              | ✔              |
| 26      | —              | ✔              |

Node.js 20 is not supported: it reached end of life on 30 April 2026.

## Installation

1. In the Homebridge UI, open **Plugins**, search for **Homebridge GenioDesk** and install it.
   Or use the command line: `npm install -g @cjpatoilo/homebridge-geniodesk`
2. Set up the Tuya cloud project (next section).
3. Configure the plugin in the Homebridge UI and restart Homebridge.
4. In Apple Home, tap _Add Accessory → More options…_, choose the desk and enter
   the bridge setup code. The desk is published as a separate accessory, so it
   does not appear with the bridge automatically.

## Tuya cloud project setup

These are the same steps used by the official Homebridge Tuya plugin. If you already
have a working project for it, you can reuse the same Access ID and Secret.

1. Sign in to <https://platform.tuya.com/> (create a free account if needed).
2. Go to **Cloud → Development → Create Cloud Project**:
   - Development Method: **Smart Home**
   - Data Center: the same region as your app account (e.g. _Western America_ for Brazil and the USA, _Central Europe_ for most of Europe).
3. When asked to authorize API services, make sure **IoT Core** and
   **Authorization Token Management** are included. You can check later under
   the project's **Service API** tab.
4. Open the project's **Devices → Link App Account** tab, click **Add App Account**
   and scan the QR code with the Smart Life / Tuya Smart app (_Me → scan icon_).
   Your desk should now appear in the project's device list.
5. Copy the **Access ID/Client ID** and **Access Secret/Client Secret** from the
   project's **Overview** tab.

## Configuration

In the Homebridge UI, the required fields are the Access ID, the Access Secret, and
your app account's country code, username and password. Everything else is optional.

```json
{
  "platforms": [
    {
      "platform": "GenioDeskPlatform",
      "name": "GenioDesk",
      "accessId": "YOUR_ACCESS_ID",
      "accessKey": "YOUR_ACCESS_SECRET",
      "countryCode": 55,
      "username": "you@example.com",
      "password": "your-app-password",
      "appSchema": "smartlife",
      "presetNames": {
        "memory1": "Sitting",
        "memory2": "Standing",
        "memory3": "Position 3",
        "memory4": "Position 4"
      }
    }
  ]
}
```

| Option                          | Required | Description                                                                                                             |
| ------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `accessId`                      | ✔        | Access ID/Client ID of the Tuya cloud project.                                                                          |
| `accessKey`                     | ✔        | Access Secret/Client Secret of the Tuya cloud project.                                                                  |
| `countryCode`                   | ✔        | Country calling code of the app account (e.g. `55` Brazil, `1` USA, `351` Portugal).                                    |
| `username`                      | ✔        | Smart Life / Tuya Smart app email or phone number.                                                                      |
| `password`                      | ✔        | App password. It is sent only as an MD5 hash, as the Tuya API requires.                                                 |
| `appSchema`                     |          | `smartlife` (default) or `tuyaSmart`.                                                                                   |
| `endpoint`                      |          | Tuya data center URL. Derived from `countryCode` when omitted.                                                          |
| `childLock`                     |          | `true` (default): the power button is the Child Lock when the desk supports it. `false`: the power button does nothing. |
| `selectorIcon`                  |          | Icon of the accessory: `set-top-box` (default), `audio-receiver`, `streaming-stick`, `speaker` or `television`.         |
| `presetNames.memory1`…`memory4` |          | Names for the four presets. Default: `<desk name> Memory N`.                                                            |
| `devices[]`                     |          | Per-desk settings (see below).                                                                                          |

Per-desk settings are useful with several desks, or to opt in a desk with an
unverified product ID:

```json
"devices": [
  {
    "id": "DEVICE_ID_FROM_THE_LOG",
    "name": "Office Desk",
    "presetNames": { "memory1": "Office Sitting", "memory2": "Office Standing" }
  },
  { "id": "ANOTHER_DEVICE_ID", "exclude": true }
]
```

Device IDs are shown in the Homebridge log during discovery. The accessory UUID is
derived from the device ID and icon, so renaming never re-creates the accessory. After a device has been added to Apple Home,
Apple Home may keep the name you gave it there. Rename it in the Home app if
needed.

## Using Apple Home and Siri

HomeKit has no generic picker, so the plugin reuses the Television service: the
desk's four "inputs" are its memory presets, and the Home app shows them as a
picker. The Home app therefore shows media controls.

- **Presets.** Open the accessory and choose a preset in the input picker. The
  selected input is the last preset chosen in HomeKit. It is not the desk's
  measured height, and it resets to Memory 1 when Homebridge restarts.
- **Child Lock.** The power button locks the desk's physical keypad so children
  cannot move it with the buttons. **On = keypad unlocked, off = keypad locked.**
  The tile shows "Off" while the desk is locked, and _"Hey Siri, turn off
  GenioDesk"_ locks it. The power button never moves the desk, and presets keep
  working while the keypad is locked. The lock state is read at startup and then
  at most every 30 seconds when the Home app asks for it, so a change made on the
  desk itself can take a moment to show up.
- **Icon.** Only media icons can show the picker (`selectorIcon`). Changing it
  creates a new accessory: remove the old one in the Home app and add the new one.
- **Automations** can set the input (preset) or the power state (Child Lock), but
  keep the [safety notes](#️-safety) in mind.

## Troubleshooting

| Log message                                                                     | What to do                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Tuya login failed (code 2401)`                                                 | Wrong app username or password.                                                                                                                                                                                                                                                                                                                                               |
| `Tuya login failed (code 1004/1114)`                                            | Wrong Access ID or Access Secret.                                                                                                                                                                                                                                                                                                                                             |
| `Tuya login failed (code 2406)`                                                 | Wrong data center. Set `endpoint` to your project's data center and check the app account is linked.                                                                                                                                                                                                                                                                          |
| `Tuya login failed (code 1106)`                                                 | Usually the wrong `appSchema`: an account created in the **Tuya Smart** app needs `tuyaSmart`, not `smartlife`. The cloud project's **Devices → Link App Account** tab shows which app the linked account uses. Otherwise check country code, username and password.                                                                                                          |
| `API subscription has expired` (`code 28841002`)                                | The IoT Core trial ended. In the Tuya Developer Platform open **Cloud → Cloud Services → IoT Core → View Details** and click **Extend Trial Period** (free for personal use; approval can take from minutes to a few days). Restart Homebridge once it is approved.                                                                                                           |
| `Required Tuya Cloud API is not authorized`                                     | Authorize _IoT Core_ and _Authorization Token Management_ under **Service API**.                                                                                                                                                                                                                                                                                              |
| `No compatible GenioDesk found`                                                 | Check that the desk shows up in the cloud project's device list. Look for `Skipping …` lines that explain why.                                                                                                                                                                                                                                                                |
| `unverified product ID`                                                         | Your desk model has not been verified. Add its `id` under `devices` to opt in, and please open an issue.                                                                                                                                                                                                                                                                      |
| `The desk is offline`                                                           | Check the desk's power and Wi-Fi, and confirm it responds in the Smart Life app.                                                                                                                                                                                                                                                                                              |
| `Command outcome unknown`                                                       | The network failed while the command was being sent. It was **not** retried, to avoid unexpected movement. Try again once the desk is idle.                                                                                                                                                                                                                                   |
| Presets or Child Lock fail although the desk was found                          | In the cloud project's **Devices** tab, the desk's **Device Permission** must be **Controllable**, not **Read**. Click **Change** next to it.                                                                                                                                                                                                                                 |
| `No plugin was found for the platform "GenioDeskPlatform"` (Homebridge message) | The plugin is not installed where Homebridge can read it. If you installed from a local clone, install a packed copy instead of a link: see [Installing from source](CONTRIBUTING.md#installing-from-source).                                                                                                                                                                 |
| The accessory does not show up in _Add Accessory → More options…_               | It is still paired, for example after removing it from the Home app while Homebridge was offline. Stop Homebridge, move `persist/AccessoryInfo.<ID>.json` and `persist/IdentifierCache.<ID>.json` out of the Homebridge storage folder (`<ID>` is the accessory's MAC address without colons, listed in **Settings → Reset Individual Bridges**), and start Homebridge again. |
| `Access token rejected … several integrations`                                  | You are using the same Tuya account in another integration (e.g. homebridge-tuya or Home Assistant). The plugin signs in again automatically.                                                                                                                                                                                                                                 |

Run Homebridge in debug mode (`-D`) for more detail. Debug logs never contain
credentials or tokens. Still check logs before sharing them.

**Using homebridge-tuya at the same time?** Both plugins can run side by side;
their accessories never collide. To avoid exposing the desk twice, hide it in
homebridge-tuya with `"deviceOverrides": [{ "id": "<device id>", "category": "hidden" }]`.

## Known limitations

- Some safety checks (anti-collision, height limits, failure handling) have not been validated on hardware yet. See below.
- Needs Tuya Cloud and internet access. There is no local LAN control yet.
- Relies on the Tuya IoT Core trial, which must be extended periodically.
- The accessory doesn't reflect the desk's height or movement state.
- Memory positions must be stored with the desk's physical controller.
- Outbound requests use Node's built-in `fetch`. If your Homebridge host needs an
  HTTP proxy, start Node with `NODE_USE_ENV_PROXY=1` (Node 24+).

## Hardware validation status

| Device              | Discovery | Preset recall | Safety checks                             | Validated by                                              |
| ------------------- | --------- | ------------- | ----------------------------------------- | --------------------------------------------------------- |
| GenioDesk PRO Smart | ✅        | ✅            | ⏳ partial: Child Lock ✅, others pending | [@cjpatoilo](https://github.com/cjpatoilo), December 2026 |

The checklist is in [docs/HARDWARE_VALIDATION.md](docs/HARDWARE_VALIDATION.md).
Reports are very welcome.

## Architecture and upstream dependency

```
Apple HomeKit → Homebridge → Preset selector, external accessory (accessories/)
             → GenioDesk domain service (services/) → DeskTransport
             → Tuya Cloud transport (adapters/) → Tuya Cloud → GenioDesk
```

The Tuya request signing, login and token handling mirror
[`@homebridge-plugins/homebridge-tuya`](https://github.com/homebridge-plugins/homebridge-tuya)
**2.7.1**. That package is pinned as a development dependency only. A test checks
that this plugin's request signatures match it exactly, and its code is never
loaded at runtime. It isn't used directly because it has no public API, and its
HTTP layer retries every request, including movement commands, up to 10 times. See
[ADR 0001](docs/adr/0001-tuya-transport.md) for the full rationale and a proposed
upstream contribution.

## Credits and acknowledgments

- [homebridge-plugins/homebridge-tuya](https://github.com/homebridge-plugins/homebridge-tuya)
  and the original [0x5e/homebridge-tuya-platform](https://github.com/0x5e/homebridge-tuya-platform)
  for the Tuya OpenAPI groundwork (MIT).
- [mhalano](https://gist.github.com/mhalano/0999974ba010dc247c72c4583f27f39c) and the
  Home Assistant community for the GenioDesk diagnostics.
- [homebridge/homebridge-plugin-template](https://github.com/homebridge/homebridge-plugin-template).
- Similar projects: [orro-cli](https://github.com/yashiels/orro-cli) and
  [homebridge_idasen](https://github.com/Pob4acke/homebridge_idasen).

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md).

## Disclaimer

This is an independent, community-maintained project. It is **not** affiliated
with, endorsed by or supported by GenioDesk, Tuya, Apple, or the Homebridge
project. All trademarks belong to their respective owners. Use at your own risk.

## License

[MIT](LICENSE) © cjpatoilo
