# ADR 0001: Tuya transport strategy

- **Status:** Accepted
- **Date:** 2026-11-30
- **Context version:** `@homebridge-plugins/homebridge-tuya` 2.7.1 (latest stable; 2.7.2-beta.9 inspected as well)

## Context

The plugin must send one Tuya data point command (`{ "code": "level", "value": "level_N" }`)
to a GenioDesk and discover which devices are compatible. The brief asks us to
prefer reusing the existing `@homebridge-plugins/homebridge-tuya` infrastructure
(`TuyaOpenAPI`, `TuyaDeviceManager`, `TuyaHomeDeviceManager`) over
reimplementing the Tuya protocol, evaluating four strategies in order.

Findings from inspecting the published 2.7.1 package (and 2.7.2-beta.9):

1. **No public API.** `package.json` has no `exports` or `types`; `dist/` ships no
   `.d.ts` files. `TuyaOpenAPI`, `TuyaDeviceManager` and `TuyaHomeDeviceManager`
   are internal modules of a Homebridge plugin, reachable only via deep imports
   such as `dist/core/TuyaOpenAPI.js`. No other supported Tuya SDK for Node.js
   with an app-account ("Smart Home") login exists on npm.
2. **Unsafe retry semantics for movement.** `TuyaOpenAPI.request()` wraps every
   request (including `POST /v1.0/devices/{id}/commands`) in `async-await-retry`
   with up to 10 retries and exponential back-off on network errors. A network
   error after the request reached Tuya (e.g. a reset connection) would replay a
   movement command, possibly seconds later. This directly conflicts with the
   requirement "do not automatically retry movement commands when the outcome of
   a previous request is uncertain". The retry is not configurable.
3. **Side effects and weight.** `TuyaDeviceManager` constructs an MQTT client
   (`TuyaOpenMQ`) in its constructor, and the package pulls in
   `@homebridge/camera-utils`, `mqtt`, `lodash`, `crypto-js` and others. Loggers
   are module-global (`initLogger`). Using the package at runtime would add
   ~200 transitive packages to a plugin that needs five HTTP endpoints.
4. **What we actually need is small:** HMAC-SHA256 request signing, app-account
   login, token refresh, three read endpoints, and one command endpoint.

## Options considered

| #   | Strategy                                                 | Verdict                                                                                                                                                                                                                                                  |
| --- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Reuse a public SDK / exported API                        | Not available (finding 1).                                                                                                                                                                                                                               |
| 2   | Isolated adapter over upstream internals, pinned version | Technically possible for reads, but movement commands would inherit the 10× retry (finding 2). Working around it means calling private `_getSign`/`_getStringToSign` methods — more fragile than owning ~150 lines. Heavy runtime footprint (finding 3). |
| 3   | Upstream contribution extracting a reusable client       | Desirable long-term; cannot block this MVP. Proposed below.                                                                                                                                                                                              |
| 4   | Minimal independent transport                            | **Selected**, with a compatibility test against upstream.                                                                                                                                                                                                |

## Decision

Implement a minimal, zero-dependency Tuya OpenAPI client
(`src/adapters/tuya-client.ts`) using `node:crypto` and the global `fetch`, and a
`TuyaCloudTransport` (`src/adapters/tuya.ts`) implementing the domain-facing
`DeskTransport` interface (`listDevices`, `getDeviceFunctions`, `sendCommand`).

To avoid divergence from the proven upstream implementation:

- The signing algorithm, login flow (`/v1.0/iot-01/associated-users/actions/authorized-login`),
  token refresh (`/v1.0/token/{refresh_token}`), discovery endpoints
  (`/v1.0/users/{uid}/homes`, `/v1.0/homes/{id}/devices`, `/v1.0/devices/{id}/specifications`)
  and error codes mirror upstream 2.7.1.
- `@homebridge-plugins/homebridge-tuya` is pinned **exactly** (`2.7.1`) as a
  **devDependency only**. `tests/tuya-signature-compat.test.ts` loads upstream's
  `TuyaOpenAPI` and asserts that our string-to-sign and signature are
  byte-for-byte identical for GET, GET-with-query, command and login requests.
  Upstream code is never loaded at runtime.

Behavioural differences from upstream, by design:

- Every request is sent **once**. Network errors, timeouts and unreadable
  responses on a command raise `CommandOutcomeUnknownError` and are not retried.
- A command rejected with a token error (`1010`/`1011`) was definitively not
  executed, so it is re-sent exactly once after re-authenticating.
- Discovery (read-only) failures are retried by the platform with back-off
  (30 s → 15 min). Authentication failures are not retried.
- Nothing logs credentials, tokens, local keys or request bodies.

The domain (`GenioDeskService`) owns the device profile (category `sjz`,
verified product IDs, `level` Enum mapping) and depends only on `DeskTransport`,
so a local-network (LAN protocol 3.3/3.4/3.5) transport can be added later without
touching the HomeKit layer.

The plugin registers its own platform only; it never instantiates or registers
the upstream Tuya platform. Accessory UUIDs are namespaced
(`geniodesk:{deviceId}:memory:{n}`) so they cannot collide with homebridge-tuya
accessories (which use the raw device ID as seed).

## Consequences

- (+) Smallest reliable solution: ~300 lines of transport code, zero runtime
  dependencies, explicit safety semantics, full unit-test coverage with mocks.
- (+) Upstream signing changes are detected by CI through the compatibility test.
- (−) We own a small amount of Tuya protocol code (signing, login, refresh). It
  must be kept in sync with Tuya API changes; the compatibility test only covers
  signing.
- (−) Running this plugin and homebridge-tuya with the **same Tuya account** may
  invalidate each other's tokens (Tuya error 1010). Both plugins re-authenticate
  automatically; this is a Tuya Cloud limitation, documented in the README.

## Upstream contribution proposal

Propose to `homebridge-plugins/homebridge-tuya` (issue first, then PR):

1. Extract `TuyaOpenAPI` into a small package (e.g. `@homebridge-plugins/tuya-openapi`)
   or add an `exports` entry with type declarations for `./core/TuyaOpenAPI`.
2. Add a per-request `retry` option (default unchanged) and pass `retry: false`
   for non-idempotent calls such as `/commands`, scene triggers and lock
   operations, which today can be replayed after an ambiguous network error.
3. Decouple `TuyaDeviceManager` from MQTT construction so discovery helpers can be
   used without side effects.

If accepted, `TuyaCloudTransport` can delegate to the extracted client and
`tuya-client.ts` can be deleted, without changes to the domain or HomeKit layers.
