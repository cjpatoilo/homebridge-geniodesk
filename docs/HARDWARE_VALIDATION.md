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
- [ ] Homebridge (1.8.x or 2.x) on Node.js 22/24/26 (or Homebridge 1.x on Node.js 20) with the plugin installed;
      `debug` logging enabled for the first run (`homebridge -D`).

## A. Discovery (no movement expected)

- [ ] A1. Start Homebridge. The log shows `Found PRO Smart "<name>" (<id>)`.
- [ ] A2. Four switches appear in Apple Home, named per configuration.
- [ ] A3. **The desk does not move** during startup or discovery.
- [ ] A4. Record the device category and product ID from the log
      (expected: `sjz`, `ftbc8rp8ipksdfpv`). If different, record them here.
- [ ] A5. Restart Homebridge twice. No duplicate accessories, **no movement**.
- [ ] A6. Logs contain no Access Secret, password, access token or local key.

## B. Preset recall

For each memory N in 1..4:

- [ ] B1. Start from a different height. Turn on "Memory N" in Apple Home.
- [ ] B2. The desk moves to stored position N and stops by itself.
- [ ] B3. The switch returns to off within ~1 second.
- [ ] B4. The log shows `Memory N recalled.`

Then:

- [ ] B5. Trigger the **same** preset again after the desk stops: the command is
      accepted (the desk stays or re-adjusts; no error).
- [ ] B6. Turning a switch **off** (if HomeKit lets you while it is on) does not move the desk.
- [ ] B7. Siri: "Hey Siri, turn on <preset name>" recalls the preset.
- [ ] B8. While the desk is moving to one preset, trigger another preset.
      Record the controller's behaviour (stops / redirects / ignores):
      `__________`. The plugin must not queue a delayed movement.

## C. Safety features stay with the controller

- [ ] C1. Anti-collision: place a soft obstacle (e.g. a cushion) in the path and
      recall a preset. The controller stops/reverses as it does with the physical
      keypad.
- [ ] C2. Height limits are respected (no movement beyond configured limits).
- [ ] C3. Child lock (if enabled in the app): record whether remote recall is
      blocked: `__________`.
- [ ] C4. Pressing the physical controller during a remote recall stops the desk.

## D. Failure handling

- [ ] D1. Unplug the desk's power (or disconnect its Wi-Fi). Trigger a preset:
      Apple Home shows "No Response"/error, the switch returns to off, and the log
      says the desk is offline. Restore power: **no delayed movement occurs**.
- [ ] D2. Disconnect the Homebridge host from the internet. Trigger a preset: an
      error is shown, nothing moves after reconnecting.
- [ ] D3. Start Homebridge without internet: cached switches remain, discovery
      retries, no movement when connectivity returns.
- [ ] D4. Enter a wrong password: a clear authentication error is logged, no retries loop.
- [ ] D5. Remove the desk from the Tuya app: after restart its switches are removed.

## Results

| Date | Tester | Firmware / app version | Homebridge / Node | Result | Notes |
|------|--------|------------------------|-------------------|--------|-------|
|      |        |                        |                   |        |       |

Please share results (without device IDs or credentials) in a GitHub issue.
