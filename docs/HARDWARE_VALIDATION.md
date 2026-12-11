# Hardware validation checklist — GenioDesk PRO Smart

Automated tests use mocks only. **Compatibility with physical hardware is not
claimed until this checklist has been completed and the results recorded below.**

> ⚠️ Before every test that can move the desk: clear the movement area (above,
> below and around the desk, including cables, chairs, people and pets), and stay
> next to the desk with the physical controller within reach.

## Prerequisites

- [ ] GenioDesk PRO Smart paired in the Tuya Smart or Smart Life app; all four
      memory positions (M1–M4) stored using the physical controller.
- [ ] Tuya Developer Platform cloud project created, app account linked, "IoT Core"
      and "Authorization Token Management" APIs authorized.
- [ ] Homebridge (1.8.x or 2.x) on Node.js 22/24/26 with the plugin installed;
      `debug` logging enabled for the first run (`homebridge -D`).

## A. Discovery (no movement expected)

- [ ] A1. Start Homebridge. The log shows `Found PRO Smart "<name>" (<id>)`.
- [ ] A2. The log shows `Publishing preset selector`. Add it in Apple Home (_Add Accessory → More options…_); its four inputs are named per configuration.
- [ ] A3. **The desk does not move** during startup or discovery.
- [ ] A4. Record the device category and product ID from the log
      (expected: `sjz`, `ftbc8rp8ipksdfpv`). If different, record them here.
- [ ] A5. Restart Homebridge twice. No duplicate accessories, **no movement**.
- [ ] A6. Logs contain no Access Secret, password, access token or local key.

## B. Preset recall

For each memory N in 1..4:

- [ ] B1. Start from a different height. Choose "Memory N" in the accessory's input picker.
- [ ] B2. The desk moves to stored position N and stops by itself.
- [ ] B3. The picker shows Memory N as the selected input.
- [ ] B4. The log shows `Memory N recalled.`

Then:

- [ ] B5. Trigger the **same** preset again after the desk stops: the command is
      accepted (the desk stays or re-adjusts; no error).
- [ ] B6. Turning the power button off and on (Child Lock) does not move the desk.
- [ ] B7. With the power off (keypad locked), choosing a preset still recalls it and the power stays off.
- [ ] B8. While the desk is moving to one preset, trigger another preset.
      Record the controller's behaviour (stops / redirects / ignores):
      `__________`. The plugin must not queue a delayed movement.

## C. Safety features stay with the controller

- [ ] C1. Anti-collision: place a soft obstacle (e.g. a cushion) in the path and
      recall a preset. The controller stops/reverses as it does with the physical
      keypad.
- [ ] C2. Height limits are respected (no movement beyond configured limits).
- [ ] C3. Child Lock: with the power off, the physical keypad does not move the desk;
      with the power on, it does again. Changing the lock in the Tuya app shows up
      in Apple Home within ~30 seconds of opening the accessory.
- [ ] C4. Pressing the physical controller during a remote recall stops the desk.

## D. Failure handling

- [ ] D1. Unplug the desk's power (or disconnect its Wi-Fi). Trigger a preset:
      Apple Home shows "No Response"/error, the picker keeps the previous input, and the log
      says the desk is offline. Restore power: **no delayed movement occurs**.
- [ ] D2. Disconnect the Homebridge host from the internet. Trigger a preset: an
      error is shown, nothing moves after reconnecting.
- [ ] D3. Start Homebridge without internet: discovery retries, the accessory is
      published once connectivity returns, and nothing moves.
- [ ] D4. Enter a wrong password: a clear authentication error is logged, no retries loop.
- [ ] D5. Remove the desk from the Tuya app: after restart its accessory is no longer published (remove it in Apple Home).

## Results

| Date       | Tester     | Firmware / app version                                   | Homebridge / Node                                    | Result       | Notes                                                                                                                                                                                              |
| ---------- | ---------- | -------------------------------------------------------- | ---------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-11 | @cjpatoilo | GenioDesk PRO Smart (`ftbc8rp8ipksdfpv`), Tuya Smart app | Homebridge 2.5.1 / Node.js 22.24.0, Orange Pi Zero 3 | Partial pass | A (discovery) and B (preset recall through the selector) passed. C3 passed: with Child Lock on, the keypad does not move the desk and HomeKit presets still work. C1, C2, C4 and D not tested yet. |

Please share results (without device IDs or credentials) in a GitHub issue.
