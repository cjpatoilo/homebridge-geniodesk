import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import { buildStringToSign, computeSignature } from '../src/adapters/tuya-client.js';

/*
 * Compatibility test against the pinned upstream implementation
 * (@homebridge-plugins/homebridge-tuya, devDependency only). If upstream changes
 * its signing algorithm, this test fails and docs/adr/0001-tuya-transport.md
 * must be revisited. Upstream is never loaded at runtime.
 */
const require = createRequire(import.meta.url);

interface UpstreamTuyaOpenAPI {
  _getStringToSign(method: string, path: string, params: Record<string, unknown> | null, body: unknown): string;
  _getSign(accessId: string, accessKey: string, accessToken: string, timestamp: number, nonce: string, stringToSign: string): string;
}

const upstreamPackage = require('@homebridge-plugins/homebridge-tuya/package.json') as { version: string };
const UpstreamClass = (
  require('@homebridge-plugins/homebridge-tuya/dist/core/TuyaOpenAPI.js') as {
    default: new (endpoint: string, accessId: string, accessKey: string) => UpstreamTuyaOpenAPI;
  }
).default;

const ACCESS_ID = 'compat-access-id';
const ACCESS_KEY = 'compat-access-key';

describe('Tuya signature compatibility with upstream homebridge-tuya', () => {
  it('is tested against the pinned upstream version', () => {
    expect(upstreamPackage.version).toBe('2.7.1');
  });

  const upstream = new UpstreamClass('https://openapi.tuyaus.com', ACCESS_ID, ACCESS_KEY);

  it.each([
    ['GET', '/v1.0/users/uid/homes', undefined, undefined],
    ['GET', '/v1.0/devices', { device_ids: 'a,b', page_size: 20 }, undefined],
    ['POST', '/v1.0/devices/abc/commands', undefined, { commands: [{ code: 'level', value: 'level_2' }] }],
    [
      'POST',
      '/v1.0/iot-01/associated-users/actions/authorized-login',
      undefined,
      { country_code: 55, username: 'u', password: 'p', schema: 'smartlife' },
    ],
  ] as const)('%s %s', (method, path, query, body) => {
    const bodyText = body === undefined ? '' : JSON.stringify(body);
    const ours = buildStringToSign(ACCESS_ID, method, path, query, bodyText);
    const theirs = upstream._getStringToSign(method.toLowerCase(), path, query ?? null, body ?? null);
    expect(ours).toBe(theirs);

    const timestamp = 1_700_000_000_123;
    expect(computeSignature(ACCESS_ID, ACCESS_KEY, 'token', timestamp, 'nonce', ours)).toBe(
      upstream._getSign(ACCESS_ID, ACCESS_KEY, 'token', timestamp, 'nonce', theirs),
    );
  });
});
