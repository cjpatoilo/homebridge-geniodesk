# Homebridge GenioDesk

[![CI](https://github.com/cjpatoilo/homebridge-geniodesk/actions/workflows/ci.yml/badge.svg)](https://github.com/cjpatoilo/homebridge-geniodesk/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Homebridge plugin for GenioDesk smart standing desks. It exposes the desk's four
memory presets to Apple HomeKit as switches, so you can say *"Hey Siri, turn on
Standing"*.

> **Status: 0.1.0, awaiting hardware validation.** The device profile comes from
> community diagnostics. Physical compatibility has **not** been confirmed yet. See
> [Hardware validation status](#hardware-validation-status).

## Features

- Four HomeKit switches per desk: **Memory 1–4**. Each one recalls a stored position.
- Momentary behaviour: the switch turns itself off after the command is sent.
- Custom names such as *Sitting* or *Standing*. Renaming keeps your automations.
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
- does nothing when a switch is turned off.

## Supported devices

| Device | Tuya category | Product ID | Status |
|--------|---------------|------------|--------|
| GenioDesk PRO Smart | `sjz` | `ftbc8rp8ipksdfpv` | Community-reported, pending hardware validation |

Only devices that match **all** of the following are exposed: category `sjz`, a
verified product ID, and a writable `level` Enum data point with `level_1`…`level_4`.
Other Tuya desks with the same data point can be opted in manually. See
[Configuration](#configuration).

## Requirements

- Homebridge 1.8+ or 2.x
- Node.js 22.12+, 24 or 26 (recommended), or Node.js 20.19+ with Homebridge 1.x (best effort, see below)
- The desk paired in the **Smart Life** or **Tuya Smart** app
- A **Tuya Developer Platform cloud project**. See below.

### Do I need a Tuya cloud project or a subscription?

Yes, you need a cloud project. The plugin controls the desk through the official
Tuya Cloud OpenAPI, which requires a free cloud project on the
[Tuya Developer Platform](https://platform.tuya.com/) linked to your app account.
The required **IoT Core** API service is included in a free trial. Tuya requires
you to extend that trial periodically from the platform (free for personal use,
at the time of writing). If it expires, the plugin logs a clear error and the
switches stop working until you renew it. Local LAN control is a possible
future improvement.

### Node.js 20

Node.js 20 reached end of life on 30 April 2026 and no longer receives security
updates, so upgrading to Node.js 22 or 24 is strongly recommended. Homebridge 2.x
requires Node.js 22.12+, so on Node.js 20 you must stay on Homebridge 1.x
(tested with 1.11.4). Node.js 20 is supported on a best-effort basis: it is covered
by CI, and may be dropped in a future minor release.

| Node.js | Homebridge 1.x | Homebridge 2.x | Support |
|---------|----------------|----------------|---------|
| 20.19+ | ✔ | ✘ (requires Node.js 22.12+) | Best effort (end of life) |
| 22.12+ | ✔ | ✔ | Full |
| 24 | ✔ | ✔ | Full |
| 26 | — | ✔ | Full |

## Installation

1. In the Homebridge UI, open **Plugins**, search for **Homebridge GenioDesk** and install it.
   Or use the command line: `npm install -g @cjpatoilo/homebridge-geniodesk`
2. Set up the Tuya cloud project (next section).
3. Configure the plugin in the Homebridge UI and restart Homebridge.
4. Open Apple Home. The four memory switches appear under the Homebridge bridge.

## Tuya cloud project setup

These are the same steps used by the official Homebridge Tuya plugin. If you already
have a working project for it, you can reuse the same Access ID and Secret.

1. Sign in to <https://platform.tuya.com/> (create a free account if needed).
2. Go to **Cloud → Development → Create Cloud Project**:
   - Development Method: **Smart Home**
   - Data Center: the same region as your app account (e.g. *Western America* for Brazil and the USA, *Central Europe* for most of Europe).
3. When asked to authorize API services, make sure **IoT Core** and
   **Authorization Token Management** are included. You can check later under
   the project's **Service API** tab.
4. Open the project's **Devices → Link App Account** tab, click **Add App Account**
   and scan the QR code with the Smart Life / Tuya Smart app (*Me → scan icon*).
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

| Option | Required | Description |
|--------|----------|-------------|
| `accessId` | ✔ | Access ID/Client ID of the Tuya cloud project. |
| `accessKey` | ✔ | Access Secret/Client Secret of the Tuya cloud project. |
| `countryCode` | ✔ | Country calling code of the app account (e.g. `55` Brazil, `1` USA, `351` Portugal). |
| `username` | ✔ | Smart Life / Tuya Smart app email or phone number. |
| `password` | ✔ | App password. It is sent only as an MD5 hash, as the Tuya API requires. |
| `appSchema` | | `smartlife` (default) or `tuyaSmart`. |
| `endpoint` | | Tuya data center URL. Derived from `countryCode` when omitted. |
| `display` | | `switches` (default): four switches per desk. `selector`: one accessory per desk with a preset picker (see below). |
| `childLock` | | Selector only. `true` (default) adds a Child Lock switch when the desk supports it. |
| `childLockControl` | | Selector only. `switch` (default): separate Child Lock switch. `power`: the selector's power is the lock (on = unlocked, off = locked). |
| `selectorIcon` | | Icon of the selector: `set-top-box` (default), `audio-receiver`, `streaming-stick`, `speaker` or `television`. |
| `presetNames.memory1`…`memory4` | | Names for the four presets. Default: `<desk name> Memory N`. |
| `devices[]` | | Per-desk settings (see below). |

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

Device IDs are shown in the Homebridge log during discovery. Accessory UUIDs are
derived from the device ID and preset number, so renaming never re-creates
accessories or breaks automations. After a device has been added to Apple Home,
Apple Home may keep the name you gave it there. Rename it in the Home app if
needed.

### Preset selector (`"display": "selector"`)

HomeKit has no generic picker, so the selector reuses the Television service:
each desk becomes one accessory whose four "inputs" are the memory presets, and
the Home app shows them as a picker.

- It is published as a **separate accessory**, outside the bridge. Add it in the
  Home app with *Add Accessory → More options…* and the bridge setup code. The
  Homebridge log shows *Publishing preset selector …* when it is ready.
- The Home app shows media controls. The power button does nothing and the
  selector always reports "on".
- Only media icons can show the picker. Changing `selectorIcon` creates a new
  accessory: remove the old one in the Home app and add the new one.
- The selected input is the last preset chosen in HomeKit. It is not the desk's
  measured height, and it resets to Memory 1 when Homebridge restarts.
- Switching from `switches` to `selector` removes the four switches, and any
  automations that used them.
- Siri works less naturally than with switches.

**Child Lock.** When the desk declares the `child_lock` data point, the selector
also has a *Child Lock* switch that locks the desk's physical keypad, so children
cannot move it with the buttons. It is meant to block only the keypad; presets
chosen in HomeKit are expected to keep working, but this has not been verified on
every desk. The switch never moves the desk. Its state is read at startup and then
again at most every 30 seconds when the Home app asks for it, so a change made
on the desk itself can take a moment to show up. Set `"childLock": false` to
hide it.

With `"childLockControl": "power"` there is no separate switch: the selector's
power button is the lock. **On = keypad unlocked, off = keypad locked.** The tile
shows "Off" while the desk is locked, and *"Hey Siri, turn off GenioDesk"* locks
it. Check how the Home app behaves on your device: some apps turn a Television
accessory on before changing its input, which here would unlock the keypad when
you pick a preset while it is locked.

## Using Apple Home and Siri

- Tap a memory switch to recall that position. The switch turns off by itself after about one second.
- Siri: *"Hey Siri, turn on Standing."*
- Automations and scenes can turn on a preset switch, but keep the [safety notes](#️-safety) in mind.
- The switch shows that a command was sent. It does **not** show the desk's current height.

## Troubleshooting

| Log message | What to do |
|-------------|------------|
| `Tuya login failed (code 2401)` | Wrong app username or password. |
| `Tuya login failed (code 1004/1114)` | Wrong Access ID or Access Secret. |
| `Tuya login failed (code 2406)` | Wrong data center. Set `endpoint` to your project's data center and check the app account is linked. |
| `Tuya login failed (code 1106)` | Check country code, username, password and app schema, and that the app account is linked to the project. |
| `API subscription has expired` | Extend the IoT Core trial in the Tuya Developer Platform. |
| `Required Tuya Cloud API is not authorized` | Authorize *IoT Core* and *Authorization Token Management* under **Service API**. |
| `No compatible GenioDesk found` | Check that the desk shows up in the cloud project's device list. Look for `Skipping …` lines that explain why. |
| `unverified product ID` | Your desk model has not been verified. Add its `id` under `devices` to opt in, and please open an issue. |
| `The desk is offline` | Check the desk's power and Wi-Fi, and confirm it responds in the Smart Life app. |
| `Command outcome unknown` | The network failed while the command was being sent. It was **not** retried, to avoid unexpected movement. Try again once the desk is idle. |
| `Access token rejected … several integrations` | You are using the same Tuya account in another integration (e.g. homebridge-tuya or Home Assistant). The plugin signs in again automatically. |

Run Homebridge in debug mode (`-D`) for more detail. Debug logs never contain
credentials or tokens. Still check logs before sharing them.

**Using homebridge-tuya at the same time?** Both plugins can run side by side;
their accessories never collide. To avoid exposing the desk twice, hide it in
homebridge-tuya with `"deviceOverrides": [{ "id": "<device id>", "category": "hidden" }]`.

## Known limitations

- Hardware validation is pending. See below.
- Needs Tuya Cloud and internet access. There is no local LAN control yet.
- Relies on the Tuya IoT Core trial, which must be extended periodically.
- The switches don't reflect the desk's height or movement state.
- Memory positions must be stored with the desk's physical controller.
- Outbound requests use Node's built-in `fetch`. If your Homebridge host needs an
  HTTP proxy, start Node with `NODE_USE_ENV_PROXY=1` (Node 24+).

## Hardware validation status

| Device | Discovery | Preset recall | Safety checks | Validated by |
|--------|-----------|---------------|---------------|--------------|
| GenioDesk PRO Smart | ⏳ pending | ⏳ pending | ⏳ pending | — |

The checklist is in [docs/HARDWARE_VALIDATION.md](docs/HARDWARE_VALIDATION.md).
Reports are very welcome.

## Architecture and upstream dependency

```
Apple HomeKit → Homebridge → Memory preset switches (accessories/)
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
