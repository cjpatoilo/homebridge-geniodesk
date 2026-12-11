# Security Policy

**Homebridge GenioDesk** handles Tuya Cloud credentials and sends commands that move a heavy piece of furniture, so security reports are taken seriously.

## Supported Versions

Only the latest release on [npm](https://www.npmjs.com/package/homebridge-geniodesk) receives security fixes.

## Reporting a Vulnerability

**Please do not open a public issue.** Report it privately by email to [cjpatoilo@gmail.com](mailto:cjpatoilo@gmail.com) with:

- a description of the problem and its impact;
- steps to reproduce, or a proof of concept;
- the plugin, Homebridge and Node.js versions.

Remove real credentials, tokens, device IDs and local keys from anything you send.

You can expect an acknowledgment within a few days. Once the issue is confirmed, a fix is released as soon as possible and the report is credited in the changelog, unless you prefer to stay anonymous.

## Scope

In scope: leaking credentials or tokens (for example in logs), sending commands without an explicit user action, retrying a movement command, or anything that lets a third party control the desk.

Out of scope: vulnerabilities in Homebridge, HAP-NodeJS, the Tuya Cloud or the Tuya apps themselves; please report those to their maintainers.
