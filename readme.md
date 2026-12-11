# Homebridge GenioDesk

> Recall your GenioDesk memory presets and lock its keypad from Apple Home.

[![CI Status](https://github.com/cjpatoilo/homebridge-geniodesk/actions/workflows/ci.yml/badge.svg)](https://github.com/cjpatoilo/homebridge-geniodesk/actions/workflows/ci.yml)
[![Version Status](https://badge.fury.io/js/homebridge-geniodesk.svg)](https://www.npmjs.com/package/homebridge-geniodesk)
[![Download Status](https://img.shields.io/npm/dt/homebridge-geniodesk.svg)](https://www.npmjs.com/package/homebridge-geniodesk)

## Why it's awesome

No Home Assistant, no device overrides, no Tuya data points to learn. **Homebridge GenioDesk** finds your GenioDesk smart standing desk in your Tuya account and shows it in Apple Home as one accessory: a picker for its four memory presets, and a power button that locks the desk's keypad (Child Lock). Set it up in the Homebridge UI and we'll take care of the rest for you.

_NOTE: Validated on a GenioDesk PRO Smart (`sjz` / `ftbc8rp8ipksdfpv`). Other Tuya desks with a `level` data point can be opted in manually._

_WARNING: Remote activation moves a heavy piece of furniture. Make sure the area around and under the desk is clear before activating a preset, especially from Siri or automations. The plugin never moves the desk on its own and never retries a command._

## Getting Started

**Requirements**

- Homebridge 1.8+ or 2.x, and Node.js 22.12+, 24 or 26
- The desk paired in the **Smart Life** or **Tuya Smart** app
- A free cloud project on the [Tuya Developer Platform](https://platform.tuya.com/) (see below)

**Install with Homebridge UI**

Open **Plugins**, search for **Homebridge GenioDesk** and install it.

**Install with npm**

```
$ npm install -g homebridge-geniodesk
```

**Create the Tuya cloud project**

1. In the [Tuya Developer Platform](https://platform.tuya.com/), go to **Cloud → Development → Create Cloud Project**, with Development Method **Smart Home** and the same data center as your app account.
2. Make sure the **IoT Core** and **Authorization Token Management** API services are authorized.
3. In **Devices → Link App Account**, scan the QR code with the Smart Life / Tuya Smart app. The desk should appear in the device list with **Controllable** permission.
4. Copy the **Access ID** and **Access Secret** from the **Overview** tab.

_NOTE: The IoT Core trial is free but must be extended periodically in **Cloud → Cloud Services → IoT Core**. A project already used by homebridge-tuya can be reused._

**Add to Apple Home**

Configure the plugin, restart Homebridge, then in Apple Home tap _Add Accessory → More options…_ and choose the desk with the bridge setup code.

## Configuration

Only the Access ID, Access Secret, country code, username and password are required. Everything else is optional.

```json
{
  "platform": "GenioDeskPlatform",
  "accessId": "YOUR_ACCESS_ID",
  "accessKey": "YOUR_ACCESS_SECRET",
  "countryCode": 55,
  "username": "you@example.com",
  "password": "your-app-password",
  "presetNames": { "memory1": "Sitting", "memory2": "Standing" }
}
```

| Option         | Description                                                                         |
| -------------- | ----------------------------------------------------------------------------------- |
| `appSchema`    | `smartlife` (default) or `tuyaSmart`, the app your account was created in.          |
| `endpoint`     | Tuya data center URL. Derived from `countryCode` when omitted.                      |
| `childLock`    | `true` (default) uses the power button as the keypad Child Lock.                    |
| `selectorIcon` | `set-top-box` (default), `audio-receiver`, `streaming-stick`, `speaker` or `television`. |
| `presetNames`  | Names for `memory1`…`memory4`.                                                      |
| `devices[]`    | Per-desk `id`, `name`, `presetNames` or `exclude`. Device IDs are shown in the log. |

## Usage

- **Presets:** choose _Memory 1–4_ in the accessory's input picker to recall the stored position.
- **Child Lock:** the power button locks the desk's keypad. **On = unlocked, off = locked.** It never moves the desk.
- **Siri and automations** can set the preset or the lock, but keep the warning above in mind.

_NOTE: The Home app shows media controls because HomeKit has no generic picker. The selected input is the last preset chosen, not the desk's measured height. Memory positions must be stored with the desk's own controller._

## Troubleshooting

| Log message                              | What to do                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| `Tuya login failed (code 2401)`          | Wrong app username or password.                                                              |
| `Tuya login failed (code 1004/1114)`     | Wrong Access ID or Access Secret.                                                            |
| `Tuya login failed (code 1106/2406)`     | Wrong `appSchema` or data center (`endpoint`).                                               |
| `API subscription has expired`           | Extend the IoT Core trial and restart Homebridge.                                            |
| `No compatible GenioDesk found`          | Check the desk is in the cloud project's device list. `Skipping …` lines explain why.        |
| `unverified product ID`                  | Add the desk `id` under `devices` to opt in, and please open an issue.                       |
| `Command outcome unknown`                | The network failed while sending. It was **not** retried. Try again once the desk is idle.   |

Run Homebridge with `-D` for more detail. Debug logs never contain credentials or tokens.

## Contributing

Want to contribute? Follow these [recommendations](.github/contributing.md). Hardware reports are welcome: see the [validation checklist](docs/HARDWARE_VALIDATION.md).

## License

Designed with ♥ by [CJ Patoilo](https://github.com/cjpatoilo). Licensed under the [MIT License](license). Not affiliated with GenioDesk, Tuya, Apple or Homebridge.
