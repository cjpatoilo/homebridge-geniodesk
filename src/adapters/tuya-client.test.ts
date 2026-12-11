import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type { FetchLike } from './tuya-client.js';
import { buildStringToSign, computeSignature, TuyaOpenApiClient } from './tuya-client.js';
import { AuthenticationError, CloudUnavailableError, CommandOutcomeUnknownError, DeviceOfflineError, TuyaApiError } from '../errors.js';
import type { TuyaCredentials } from '../types.js';

const CREDENTIALS: TuyaCredentials = {
  accessId: 'test-access-id-123',
  accessKey: 'test-access-secret-456',
  countryCode: 55,
  username: 'user@example.com',
  password: 'super-secret-password',
  appSchema: 'smartlife',
  endpoint: 'https://openapi.tuyaus.com',
};

const LOGIN_PATH = '/v1.0/iot-01/associated-users/actions/authorized-login';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function loginOk(token = 'access-token-1', expire = 7200): Response {
  return json({ success: true, result: { access_token: token, refresh_token: `refresh-${token}`, uid: 'uid-1', expire_time: expire } });
}

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

function recorder(responder: (call: Call, index: number) => Response | Promise<Response>): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const call: Call = {
      url,
      method: String(init.method),
      headers: init.headers as Record<string, string>,
      body: init.body as string | undefined,
    };
    calls.push(call);
    return responder(call, calls.length - 1);
  };
  return { fetch, calls };
}

describe('TuyaOpenApiClient', () => {
  it('logs in with an MD5-hashed password and signs requests', async () => {
    const { fetch, calls } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: true, result: [] })));
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch, now: () => 1_700_000_000_000, nonce: () => 'nonce-1' });

    await client.get('/v1.0/users/uid-1/homes');

    expect(calls).toHaveLength(2);
    const [login, get] = calls as [Call, Call];
    expect(JSON.parse(login.body ?? '{}')).toEqual({
      country_code: 55,
      username: 'user@example.com',
      password: createHash('md5').update('super-secret-password').digest('hex'),
      schema: 'smartlife',
    });
    expect(login.body).not.toContain('super-secret-password');
    expect(get.headers.access_token).toBe('access-token-1');
    expect(get.headers.sign).toBe(
      computeSignature(
        CREDENTIALS.accessId,
        CREDENTIALS.accessKey,
        'access-token-1',
        1_700_000_000_000,
        'nonce-1',
        buildStringToSign(CREDENTIALS.accessId, 'GET', '/v1.0/users/uid-1/homes', undefined, ''),
      ),
    );
    expect(JSON.stringify(calls)).not.toContain(CREDENTIALS.accessKey);
  });

  it('follows the platform_url returned at login', async () => {
    const { fetch, calls } = recorder((call) =>
      call.url.includes(LOGIN_PATH)
        ? json({
            success: true,
            result: { access_token: 'a', refresh_token: 'r', uid: 'u', expire_time: 7200, platform_url: 'https://openapi.tuyaeu.com' },
          })
        : json({ success: true, result: [] }),
    );
    await new TuyaOpenApiClient(CREDENTIALS, { fetch }).get('/v1.0/x');
    expect(calls[1]?.url).toBe('https://openapi.tuyaeu.com/v1.0/x');
  });

  it('turns login failures into AuthenticationError without leaking secrets', async () => {
    const { fetch } = recorder(() => json({ success: false, code: 2401, msg: 'bad password super-secret-password' }));
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch });
    const error = await client.userId().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthenticationError);
    expect((error as Error).message).toMatch(/username or password/);
    expect((error as Error).message).not.toContain('super-secret-password');
  });

  it('redacts secrets echoed in unknown error messages', async () => {
    const { fetch } = recorder(() => json({ success: false, code: 9999, msg: 'echo test-access-secret-456' }));
    const error = await new TuyaOpenApiClient(CREDENTIALS, { fetch }).userId().catch((e: unknown) => e);
    expect((error as Error).message).not.toContain('test-access-secret-456');
  });

  it('deduplicates concurrent logins', async () => {
    const { fetch, calls } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: true, result: 1 })));
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch });
    await Promise.all([client.get('/a'), client.get('/b'), client.get('/c')]);
    expect(calls.filter((call) => call.url.includes(LOGIN_PATH))).toHaveLength(1);
  });

  it('refreshes an expired token and falls back to a full login when refresh fails', async () => {
    let now = 0;
    const { fetch, calls } = recorder((call) => {
      if (call.url.includes(LOGIN_PATH)) {
        return loginOk(`token-${calls.length}`, 120);
      }
      if (call.url.includes('/v1.0/token/')) {
        return json({ success: false, code: 1010, msg: 'token invalid' });
      }
      return json({ success: true, result: 'ok' });
    });
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch, now: () => now });
    await client.get('/a');
    now = 10 * 60_000;
    await client.get('/b');

    const paths = calls.map((call) => new URL(call.url).pathname);
    expect(paths).toEqual([LOGIN_PATH, '/a', '/v1.0/token/refresh-token-1', LOGIN_PATH, '/b']);
    // Token management APIs are signed without an access token.
    const refresh = calls[2] as Call;
    expect(refresh.headers.sign).toBe(
      computeSignature(
        CREDENTIALS.accessId,
        CREDENTIALS.accessKey,
        '',
        now,
        refresh.headers.nonce as string,
        buildStringToSign(CREDENTIALS.accessId, 'GET', '/v1.0/token/refresh-token-1', undefined, ''),
      ),
    );
  });

  it('re-authenticates once when a request is rejected for an invalid token', async () => {
    let commandAttempts = 0;
    const { fetch, calls } = recorder((call) => {
      if (call.url.includes(LOGIN_PATH)) {
        return loginOk(`token-${calls.length}`);
      }
      commandAttempts++;
      return commandAttempts === 1 ? json({ success: false, code: 1010, msg: 'token invalid' }) : json({ success: true, result: true });
    });
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch });
    await expect(client.request('POST', '/v1.0/devices/d/commands', { body: {}, idempotent: false })).resolves.toBe(true);
    expect(commandAttempts).toBe(2);
    expect(calls[3]?.headers.access_token).toBe('token-3');
  });

  it('fails with AuthenticationError when the token is rejected twice', async () => {
    const { fetch } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: false, code: 1010 })));
    await expect(new TuyaOpenApiClient(CREDENTIALS, { fetch }).get('/a')).rejects.toBeInstanceOf(AuthenticationError);
  });

  it('maps device offline responses', async () => {
    const { fetch } = recorder((call) =>
      call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: false, code: 2001, msg: 'device is offline' }),
    );
    await expect(
      new TuyaOpenApiClient(CREDENTIALS, { fetch }).request('POST', '/c', { body: {}, idempotent: false }),
    ).rejects.toBeInstanceOf(DeviceOfflineError);
  });

  it('explains expired API subscriptions', async () => {
    const { fetch } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: false, code: 28841002 })));
    const error = await new TuyaOpenApiClient(CREDENTIALS, { fetch }).get('/a').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TuyaApiError);
    expect((error as Error).message).toMatch(/subscription has expired/);
  });

  it('never retries a command after a network error', async () => {
    let commandAttempts = 0;
    const { fetch } = recorder((call) => {
      if (call.url.includes(LOGIN_PATH)) {
        return loginOk();
      }
      commandAttempts++;
      throw new TypeError('fetch failed');
    });
    const error = await new TuyaOpenApiClient(CREDENTIALS, { fetch })
      .request('POST', '/v1.0/devices/d/commands', { body: {}, idempotent: false })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CommandOutcomeUnknownError);
    expect(commandAttempts).toBe(1);
  });

  it('never retries a command after a timeout or an unreadable response', async () => {
    const responses = [
      () => Promise.reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' })),
      () => new Response('<html>Bad gateway</html>', { status: 502 }),
    ];
    for (const respond of responses) {
      let commandAttempts = 0;
      const { fetch } = recorder((call) => {
        if (call.url.includes(LOGIN_PATH)) {
          return loginOk();
        }
        commandAttempts++;
        return respond();
      });
      await expect(
        new TuyaOpenApiClient(CREDENTIALS, { fetch }).request('POST', '/c', { body: {}, idempotent: false }),
      ).rejects.toBeInstanceOf(CommandOutcomeUnknownError);
      expect(commandAttempts).toBe(1);
    }
  });

  it('reports read failures as CloudUnavailableError', async () => {
    const fetch = vi.fn<FetchLike>().mockRejectedValue(new TypeError('getaddrinfo ENOTFOUND'));
    await expect(new TuyaOpenApiClient(CREDENTIALS, { fetch }).get('/a')).rejects.toBeInstanceOf(CloudUnavailableError);
  });

  it('never writes secrets or tokens to the debug log', async () => {
    const debug = vi.fn();
    const { fetch } = recorder((call) => {
      if (call.url.includes(LOGIN_PATH)) {
        return loginOk('very-secret-token', 120);
      }
      return json({ success: true, result: 1 });
    });
    let now = 0;
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch, debug, now: () => now });
    await client.get('/a');
    now = 10 * 60_000;
    await client.get('/b');
    const output = debug.mock.calls.flat().join('\n');
    for (const secret of [
      'very-secret-token',
      'refresh-very-secret-token',
      CREDENTIALS.accessKey,
      CREDENTIALS.password,
      CREDENTIALS.username,
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  it('uses the global fetch by default', async () => {
    const fetch = vi.fn<FetchLike>(async (url) => (url.includes(LOGIN_PATH) ? loginOk() : json({ success: true, result: 'ok' })));
    vi.stubGlobal('fetch', fetch);
    try {
      await expect(new TuyaOpenApiClient(CREDENTIALS).get('/a')).resolves.toBe('ok');
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reuses a valid session without signing in again', async () => {
    const { fetch, calls } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: true, result: 1 })));
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch, now: () => 0 });
    await client.get('/a');
    await client.get('/b');
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([LOGIN_PATH, '/a', '/b']);
  });

  it('uses a refreshed token when the refresh succeeds', async () => {
    let now = 0;
    const debug = vi.fn<(message: string) => void>();
    const { fetch, calls } = recorder((call) => {
      if (call.url.includes(LOGIN_PATH)) {
        return loginOk('token-1', 120);
      }
      if (call.url.includes('/v1.0/token/')) {
        return json({ success: true, result: { access_token: 'token-2', refresh_token: 'refresh-2', uid: 'uid-1', expire_time: 7200 } });
      }
      return json({ success: true, result: 'ok' });
    });
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch, debug, now: () => now });
    await client.get('/a');
    now = 10 * 60_000;
    await client.get('/b');

    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([LOGIN_PATH, '/a', '/v1.0/token/refresh-token-1', '/b']);
    expect(calls[3]?.headers.access_token).toBe('token-2');
    expect(debug).toHaveBeenCalledWith('Access token refreshed.');
  });

  it('signs in again when the token refresh cannot reach Tuya Cloud', async () => {
    let now = 0;
    const { fetch, calls } = recorder((call) => {
      if (call.url.includes('/v1.0/token/')) {
        throw new TypeError('network down');
      }
      return call.url.includes(LOGIN_PATH) ? loginOk(`token-${calls.length}`, 120) : json({ success: true, result: 'ok' });
    });
    const client = new TuyaOpenApiClient(CREDENTIALS, { fetch, now: () => now });
    await client.get('/a');
    now = 10 * 60_000;
    await client.get('/b');
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([LOGIN_PATH, '/a', '/v1.0/token/refresh-token-1', LOGIN_PATH, '/b']);
  });

  it('sends a pre-hashed MD5 password as is, in lower case', async () => {
    const hashed = createHash('md5').update('super-secret-password').digest('hex').toUpperCase();
    const { fetch, calls } = recorder(() => loginOk());
    await new TuyaOpenApiClient({ ...CREDENTIALS, password: hashed }, { fetch }).userId();
    expect(JSON.parse(calls[0]?.body ?? '{}').password).toBe(hashed.toLowerCase());
  });

  it.each([
    ['an API error code', { success: false, code: 28841002 }, /code 28841002\): Your Tuya Cloud API subscription has expired/],
    ['no code and no message', { success: false }, /code unknown\): Unknown error/],
    ['a successful response without a token', { success: true, result: {} }, /code unknown\): Unknown error/],
  ])('explains login failures with %s', async (_label, body, message) => {
    const { fetch } = recorder(() => json(body));
    const error = await new TuyaOpenApiClient(CREDENTIALS, { fetch }).userId().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthenticationError);
    expect((error as Error).message).toMatch(message);
  });

  it('reports API errors without a code or message', async () => {
    const { fetch } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: false })));
    const error = await new TuyaOpenApiClient(CREDENTIALS, { fetch }).get('/a').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TuyaApiError);
    expect((error as TuyaApiError).code).toBe('unknown');
    expect((error as Error).message).toBe('Tuya Cloud error (code unknown): Unknown error');
  });

  it('sends query parameters and signs them', async () => {
    const { fetch, calls } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json({ success: true, result: 1 })));
    await new TuyaOpenApiClient(CREDENTIALS, { fetch, now: () => 1, nonce: () => 'n' }).get('/v1.0/devices', {
      page_size: 20,
      kind: 'desk',
    });
    const request = calls[1] as Call;
    expect(request.url).toBe('https://openapi.tuyaus.com/v1.0/devices?page_size=20&kind=desk');
    expect(request.headers.sign).toBe(
      computeSignature(
        CREDENTIALS.accessId,
        CREDENTIALS.accessKey,
        'access-token-1',
        1,
        'n',
        buildStringToSign(CREDENTIALS.accessId, 'GET', '/v1.0/devices', { page_size: 20, kind: 'desk' }, ''),
      ),
    );
  });

  it.each([
    ['an array', []],
    ['null', null],
    ['an object without success', { result: 1 }],
  ])('rejects responses shaped as %s', async (_label, body) => {
    const { fetch } = recorder((call) => (call.url.includes(LOGIN_PATH) ? loginOk() : json(body)));
    const error = await new TuyaOpenApiClient(CREDENTIALS, { fetch }).get('/a').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CloudUnavailableError);
    expect((error as Error).message).toContain('unexpected response shape');
  });
});
