# Contributing

Thanks for helping improve Homebridge GenioDesk!

## Development

Requirements: Node.js 22.12+, 24 or 26. Node.js 20.19+ also works (best effort).

CI tests Node.js 20 against Homebridge 1.x, because Homebridge 2.x requires
Node.js 22.12+. To reproduce that job locally on Node.js 20:

```bash
npm ci
npm install --no-save homebridge@^1.11.4
npm test && npm run typecheck && npm run build
```

Tests load HAP-NodeJS through the installed Homebridge (`tests/helpers.ts`), so
never import `@homebridge/hap-nodejs` or `hap-nodejs` directly in tests.

```bash
npm ci
npm run lint        # ESLint
npm run typecheck   # TypeScript (strict)
npm test            # Vitest (all external calls are mocked)
npm run build       # Compile to dist/
npm run check       # All of the above
```

To try the plugin locally, run `npm run build && npm link`, then
`npm link @cjpatoilo/homebridge-geniodesk` inside your Homebridge storage
directory and start Homebridge with `homebridge -D`.

## Guidelines

- Keep the scope focused: the MVP only recalls stored memory presets.
  Height sliders, manual up/down, memory programming and scheduled movements
  are intentionally out of scope.
- Never add code that could move the desk without an explicit user action, and
  never retry a command whose outcome is uncertain. See
  [ADR 0001](docs/adr/0001-tuya-transport.md).
- Add or update tests for every behaviour change. Tests must never contact real
  Tuya services or devices.
- Never commit credentials, tokens, local keys, device IDs or personal
  diagnostics dumps. Redact them in issues and pull requests.
- Use [Conventional Commits](https://www.conventionalcommits.org/) and English.

## Reporting a new compatible desk

Open an issue with the desk's Tuya **category**, **product ID** and the
`level` data point specification (from the Homebridge debug log or Tuya
Developer Platform "Device Debugging"). Remove device IDs and keys first. Please
also complete the [hardware validation checklist](docs/HARDWARE_VALIDATION.md).
