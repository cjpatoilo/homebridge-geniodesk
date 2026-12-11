# Contributing

We would love for you to contribute to **Homebridge GenioDesk** and help us make it even better! Start reading this document to see it is not as difficult as you might have imagined.

## Table of Contents

- [Open an Issue](#open-an-issue)
- [Submit a Pull Request](#submit-a-pull-request)
- [Guidelines](#guidelines)
- [Style Guide](#style-guide)
- [Test](#test)
- [Try It on Homebridge](#try-it-on-homebridge)
- [Releasing](#releasing)
- [Reporting a New Compatible Desk](#reporting-a-new-compatible-desk)
- [Code of Conduct](#code-of-conduct)
- [License](#license)

## Open an Issue

[Open an Issue](../../../issues/new) to report any problems or improvements. To report a security vulnerability, follow the [security policy](security.md) instead of opening a public issue. Fill in the template, and include the relevant Homebridge log lines (run Homebridge with `-D` for more detail). **Remove credentials, tokens, device IDs and local keys first.**

## Submit a Pull Request

Try to solve one problem per pull request; this increases the chances of acceptance. When in doubt, open a [new issue](#open-an-issue) first so we can answer you. Look at existing issues for ideas, or to see if a similar issue has already been submitted.

1. Fork the GitHub repo and clone it: `git clone https://github.com/<your-user>/homebridge-geniodesk.git`
1. Create a new branch named after the issue: `git checkout -b feature/<issue-number>-<short-description>` (for example `feature/12-child-lock-status`)
1. Commit your changes using [Conventional Commits](https://www.conventionalcommits.org/): `git commit -m 'fix: keep the selected preset after a failed command'`
1. Push to the branch: `git push origin feature/<issue-number>-<short-description>`
1. Submit a pull request and complete the checklist.

## Guidelines

- Keep the scope focused: the plugin recalls stored memory presets and toggles the keypad Child Lock. Height sliders, manual up/down, memory programming and scheduled movements are intentionally out of scope.
- Never add code that could move the desk without an explicit user action, and never retry a command whose outcome is uncertain. See [ADR 0001](../docs/adr/0001-tuya-transport.md).
- Add or update tests for every behaviour change. Tests must never contact real Tuya services or devices.
- Never commit credentials, tokens, local keys, device IDs or personal diagnostics dumps.
- Write code, comments, commits and documentation in English.
- Keep the plugin within the [Homebridge Verified requirements](../docs/HOMEBRIDGE_VERIFIED.md): no install scripts, no analytics, no files outside the Homebridge storage directory, and no unhandled exceptions.

## Style Guide

Look at how the code is being maintained; we must always be consistent. **Homebridge GenioDesk** is written in strict TypeScript (ESM), formatted with [oxfmt](https://oxc.rs/docs/guide/usage/formatter) and linted with [oxlint](https://oxc.rs/docs/guide/usage/linter) (configuration in `.oxfmtrc.json` and `.oxlintrc.json`):

- Let `npm run format` handle layout: semicolons, single quotes, 2 spaces, trailing commas, 140 columns.
- Use `type` imports for types.
- Use curly braces for every block.
- No `any` and no unused variables.
- No `console`: log through the Homebridge logger, and never log secrets.

A pre-commit hook ([husky](https://typicode.github.io/husky/) and [lint-staged](https://github.com/lint-staged/lint-staged)) runs `oxfmt` and `oxlint --fix` on the staged files. It is installed automatically by `npm install`.

_NOTE: the repository has an `.editorconfig` file, which most editors support, to apply these settings._

## Test

First install [Node.js](https://nodejs.org/en/download/) 22.12+, 24 or 26 (`nvm use` picks the version in `.nvmrc`). Then install the dependencies with `npm ci` and run:

```bash
npm run format      # oxfmt (npm run format:check only checks)
npm run lint        # oxlint
npm run typecheck   # TypeScript (strict)
npm test            # Vitest with coverage (all external calls are mocked)
npm run build       # Compile to dist/
npm run check       # All of the above
```

Tests live next to the code they test (`src/config.ts` and `src/config.test.ts`); shared fakes are in `src/test-helpers.ts`. Neither is published. Coverage must stay at 100% (statements, branches, functions and lines): `npm test` fails otherwise.

Tests load HAP-NodeJS through the installed Homebridge (`src/test-helpers.ts`), so never import `@homebridge/hap-nodejs` or `hap-nodejs` directly in tests.

CI also tests Homebridge 1.x on Node.js 22. To reproduce that job locally:

```bash
npm ci
npm install --no-save homebridge@^1.11.4
npm test && npm run typecheck && npm run build
```

## Try It on Homebridge

For a quick local test, run `npm run build && npm link`, then `npm link homebridge-geniodesk` inside your Homebridge storage directory and start Homebridge with `homebridge -D`.

### Installing from source

To run an unpublished version on a Homebridge server, install a packed copy, not a link. Homebridge usually runs as its own user (`homebridge`), which cannot read a link into your home folder, and then logs *No plugin was found*.

```bash
git clone https://github.com/cjpatoilo/homebridge-geniodesk.git
cd homebridge-geniodesk
npm ci && npm run build && npm pack
sudo npm install -g --omit=dev ./homebridge-geniodesk-*.tgz
sudo systemctl restart homebridge
```

Repeat the last four commands (after `git pull`) to update.

## Releasing

Releases are published to npm by the [Release workflow](workflows/release.yml) when a version tag is pushed. It runs `npm run check`, publishes with npm trusted publishing and provenance (no npm token in the repository), and creates a GitHub release from the matching `changelog.md` section.

1. Move the `changelog.md` entries into a new `## [x.y.z] - YYYY-MM-DD` section and update the links at the bottom.
1. Run `npm version x.y.z --no-git-tag-version`, open a pull request and merge it.
1. Tag the merge commit and push the tag: `git tag vx.y.z && git push origin vx.y.z`.

The tag must match the `package.json` version, or the workflow stops before publishing. If the version is already on npm (for example, published by hand), the workflow skips publishing and only creates the GitHub release.

## Reporting a New Compatible Desk

Open an issue with the desk's Tuya **category**, **product ID** and the `level` data point specification (from the Homebridge debug log or the Tuya Developer Platform "Device Debugging" page). Remove device IDs and keys first. Please also complete the [hardware validation checklist](../docs/HARDWARE_VALIDATION.md).

## Code of Conduct

Help us keep **Homebridge GenioDesk** open and inclusive. Please read and follow our thoughts on [Code of Conduct](http://confcodeofconduct.com/).

## License

By contributing your code, you agree to license your contribution under the [MIT License](../license).
