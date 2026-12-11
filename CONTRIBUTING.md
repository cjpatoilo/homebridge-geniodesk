# Contributing

Thanks for helping improve Homebridge GenioDesk!

## Development

Requirements: Node.js 22.12+, 24 or 26.

CI also tests Homebridge 1.x on Node.js 22. To reproduce that job locally:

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

### Installing from source

To run an unpublished version on a Homebridge server, install a packed copy, not
a link. Homebridge usually runs as its own user (`homebridge`), which cannot read
a link into your home folder, and then logs *No plugin was found*.

```bash
git clone https://github.com/cjpatoilo/homebridge-geniodesk.git
cd homebridge-geniodesk
npm ci && npm run build && npm pack
sudo npm install -g --omit=dev ./cjpatoilo-homebridge-geniodesk-*.tgz
sudo systemctl restart homebridge
```

Repeat the last four commands (after `git pull`) to update.

## Guidelines

- Keep the scope focused: the plugin recalls stored memory presets and toggles
  the keypad Child Lock. Height sliders, manual up/down, memory programming and
  scheduled movements are intentionally out of scope.
- Never add code that could move the desk without an explicit user action, and
  never retry a command whose outcome is uncertain. See
  [ADR 0001](docs/adr/0001-tuya-transport.md).
- Add or update tests for every behaviour change. Tests must never contact real
  Tuya services or devices.
- Never commit credentials, tokens, local keys, device IDs or personal
  diagnostics dumps. Redact them in issues and pull requests.
- Use [Conventional Commits](https://www.conventionalcommits.org/) and English.

## Releasing

Releases are published to npm by the [Release workflow](.github/workflows/release.yml)
when a version tag is pushed. It runs `npm run check`, publishes with npm
trusted publishing and provenance (no npm token in the repository), and creates
a GitHub release from the matching `CHANGELOG.md` section.

1. Move the `CHANGELOG.md` entries into a new `## [x.y.z] - YYYY-MM-DD` section and update the links at the bottom.
2. Run `npm version x.y.z --no-git-tag-version`, open a pull request and merge it.
3. Tag the merge commit and push the tag: `git tag vx.y.z && git push origin vx.y.z`.

The tag must match the `package.json` version, or the workflow stops before
publishing.

## Reporting a new compatible desk

Open an issue with the desk's Tuya **category**, **product ID** and the
`level` data point specification (from the Homebridge debug log or Tuya
Developer Platform "Device Debugging"). Remove device IDs and keys first. Please
also complete the [hardware validation checklist](docs/HARDWARE_VALIDATION.md).
