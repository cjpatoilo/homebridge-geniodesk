import { createHash, createHmac, randomUUID } from 'node:crypto';

import { REQUEST_TIMEOUT_MS } from '../constants.js';
import { AuthenticationError, CloudUnavailableError, CommandOutcomeUnknownError, DeviceOfflineError, TuyaApiError } from '../errors.js';
import { redactString } from '../redact.js';
import type { TuyaCredentials } from '../types.js';

/*
 * Minimal Tuya OpenAPI client ("Smart Home" project, app-account login).
 *
 * The request signing scheme mirrors @homebridge-plugins/homebridge-tuya 2.7.1
 * (src/core/TuyaOpenAPI.ts) and is verified against it by
 * tests/tuya-signature-compat.test.ts. Unlike upstream, requests are sent
 * exactly once: non-idempotent commands are never retried after an uncertain
 * outcome. See docs/adr/0001-tuya-transport.md.
 */

export type HttpMethod = 'GET' | 'POST';
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface TuyaResponse<T = unknown> {
  readonly success: boolean;
  readonly result?: T;
  readonly code?: number | string;
  readonly msg?: string;
}

interface TokenResult {
  readonly access_token: string;
  readonly refresh_token: string;
  readonly uid: string;
  readonly expire_time: number;
  readonly platform_url?: string;
}

interface Session {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly uid: string;
  readonly expiresAt: number;
}

export interface RequestOptions {
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: unknown;
  /**
   * `false` for requests that may move the desk. Network errors and timeouts
   * then surface as `CommandOutcomeUnknownError` and are never retried.
   */
  readonly idempotent: boolean;
}

export interface TuyaClientOptions {
  readonly fetch?: FetchLike;
  readonly now?: () => number;
  readonly nonce?: () => string;
  readonly timeoutMs?: number;
  readonly debug?: (message: string) => void;
}

/** Error codes that mean "your token was rejected", i.e. the request was definitely not executed. */
const TOKEN_ERROR_CODES = new Set(['1010', '1011']);
const DEVICE_OFFLINE_CODE = '2001';

const LOGIN_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  '1004': 'Invalid signature. Check your Access ID and Access Secret.',
  '1106':
    'Permission denied. Check country code, username, password and app schema, ' +
    'and that the app account is linked to your Tuya cloud project.',
  '1114': 'Invalid client. Check your Access ID and Access Secret.',
  '2401': 'The Tuya/Smart Life app username or password is wrong.',
  '2406':
    'Wrong data center. Select the data center where your app account is located ' +
    'and make sure it is linked to your Tuya cloud project.',
};

const API_NOT_SUBSCRIBED =
  'Required Tuya Cloud API is not authorized. In the Tuya Developer Platform open your project > ' +
  'Service API and authorize "IoT Core" and "Authorization Token Management".';

const API_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  '1106': 'Permission denied by Tuya Cloud. Make sure the device belongs to the linked app account.',
  '2008': 'The device rejected the command (not supported).',
  '28841002': 'Your Tuya Cloud API subscription has expired. Renew the "IoT Core" trial/subscription in the Tuya Developer Platform.',
  '28841101': API_NOT_SUBSCRIBED,
  '28841105': API_NOT_SUBSCRIBED,
};

const TOKEN_PATH_PREFIX = '/v1.0/token';
const LOGIN_PATH = '/v1.0/iot-01/associated-users/actions/authorized-login';

/** Builds the canonical query string used for signing (sorted, unencoded, like upstream). */
export function buildSignUrl(path: string, query?: Readonly<Record<string, string | number>>): string {
  if (!query) {
    return path;
  }
  const pairs = Object.keys(query)
    .sort()
    .filter((key) => query[key] !== undefined && query[key] !== null)
    .map((key) => `${key}=${query[key]}`);
  return `${path}?${pairs.join('&')}`;
}

export function buildStringToSign(
  accessId: string,
  method: HttpMethod,
  path: string,
  query: Readonly<Record<string, string | number>> | undefined,
  bodyText: string,
): string {
  const contentHash = createHash('sha256').update(bodyText).digest('hex');
  const signedHeaders = `client_id:${accessId}\n`;
  return [method.toUpperCase(), contentHash, signedHeaders, buildSignUrl(path, query)].join('\n');
}

export function computeSignature(
  accessId: string,
  accessKey: string,
  accessToken: string,
  timestamp: number,
  nonce: string,
  stringToSign: string,
): string {
  const message = `${accessId}${accessToken}${timestamp}${nonce}${stringToSign}`;
  return createHmac('sha256', accessKey).update(message).digest('hex').toUpperCase();
}

function isTokenResult(value: unknown): value is TokenResult {
  const record = value as Partial<TokenResult> | undefined;
  return (
    typeof record?.access_token === 'string' &&
    typeof record.refresh_token === 'string' &&
    typeof record.uid === 'string' &&
    typeof record.expire_time === 'number'
  );
}

export class TuyaOpenApiClient {
  private endpoint: string;
  private session: Session | undefined;
  private sessionPromise: Promise<Session> | undefined;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly nonce: () => string;
  private readonly timeoutMs: number;
  private readonly debug: (message: string) => void;

  constructor(
    private readonly credentials: TuyaCredentials,
    options: TuyaClientOptions = {},
  ) {
    this.endpoint = credentials.endpoint;
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init));
    this.now = options.now ?? Date.now;
    this.nonce = options.nonce ?? randomUUID;
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
    this.debug = options.debug ?? (() => undefined);
  }

  /** Tuya user ID of the linked app account (logs in if needed). */
  async userId(): Promise<string> {
    return (await this.ensureSession()).uid;
  }

  async get<T>(path: string, query?: Readonly<Record<string, string | number>>): Promise<T> {
    return this.request<T>('GET', path, { query, idempotent: true });
  }

  /**
   * Sends an authenticated request. A request rejected because of an invalid
   * token was definitely not executed, so it is re-sent once after
   * re-authenticating. Any other failure is thrown to the caller.
   */
  async request<T>(method: HttpMethod, path: string, options: RequestOptions): Promise<T> {
    let session = await this.ensureSession();
    let response = await this.send<T>(method, path, options, session.accessToken);

    if (!response.success && TOKEN_ERROR_CODES.has(String(response.code))) {
      this.debug('Access token rejected by Tuya Cloud; signing in again.');
      this.invalidateSession();
      session = await this.ensureSession();
      response = await this.send<T>(method, path, options, session.accessToken);
    }

    if (!response.success) {
      throw this.toApiError(response);
    }
    return response.result as T;
  }

  private invalidateSession(): void {
    this.session = undefined;
  }

  private async ensureSession(): Promise<Session> {
    const current = this.session;
    if (current && current.expiresAt - 60_000 > this.now()) {
      return current;
    }
    // Deduplicate concurrent logins/refreshes.
    this.sessionPromise ??= (current ? this.refresh(current) : this.login()).finally(() => {
      this.sessionPromise = undefined;
    });
    this.session = await this.sessionPromise;
    return this.session;
  }

  private async refresh(current: Session): Promise<Session> {
    try {
      const response = await this.send<unknown>('GET', `${TOKEN_PATH_PREFIX}/${current.refreshToken}`, { idempotent: true }, '');
      if (response.success && isTokenResult(response.result)) {
        this.debug('Access token refreshed.');
        return this.toSession(response.result);
      }
      this.debug(`Token refresh rejected (code ${String(response.code)}); signing in again.`);
    } catch (error) {
      this.debug('Token refresh failed; signing in again.');
    }
    return this.login();
  }

  private async login(): Promise<Session> {
    const { countryCode, username, password, appSchema } = this.credentials;
    const isPreHashed = /^[a-f0-9]{32}$/i.test(password);
    const response = await this.send<unknown>(
      'POST',
      LOGIN_PATH,
      {
        idempotent: true,
        body: {
          country_code: countryCode,
          username,
          password: isPreHashed ? password.toLowerCase() : createHash('md5').update(password).digest('hex'),
          schema: appSchema,
        },
      },
      '',
    );

    if (!response.success || !isTokenResult(response.result)) {
      const code = String(response.code ?? 'unknown');
      const hint = LOGIN_ERROR_MESSAGES[code] ?? API_ERROR_MESSAGES[code] ?? this.sanitize(response.msg ?? 'Unknown error');
      throw new AuthenticationError(`Tuya login failed (code ${code}): ${hint}`, response.code);
    }
    if (response.result.platform_url) {
      this.endpoint = response.result.platform_url.replace(/\/+$/, '');
    }
    this.debug('Signed in to Tuya Cloud.');
    return this.toSession(response.result);
  }

  private toSession(result: TokenResult): Session {
    return {
      accessToken: result.access_token,
      refreshToken: result.refresh_token,
      uid: result.uid,
      expiresAt: this.now() + result.expire_time * 1000,
    };
  }

  private toApiError(response: TuyaResponse): Error {
    const code = String(response.code ?? 'unknown');
    if (code === DEVICE_OFFLINE_CODE) {
      return new DeviceOfflineError('The desk is offline. Check its power and Wi-Fi connection.');
    }
    if (TOKEN_ERROR_CODES.has(code)) {
      return new AuthenticationError(
        'Tuya Cloud rejected the access token. Running several integrations with the same Tuya account can cause this.',
        response.code,
      );
    }
    const message = API_ERROR_MESSAGES[code] ?? this.sanitize(response.msg ?? 'Unknown error');
    return new TuyaApiError(`Tuya Cloud error (code ${code}): ${message}`, response.code ?? 'unknown');
  }

  private sanitize(text: string): string {
    const { accessId, accessKey, username, password } = this.credentials;
    return redactString(text, [accessKey, accessId, password, username, this.session?.accessToken, this.session?.refreshToken]);
  }

  private async send<T>(method: HttpMethod, path: string, options: RequestOptions, accessToken: string): Promise<TuyaResponse<T>> {
    const bodyText = options.body === undefined ? '' : JSON.stringify(options.body);
    const timestamp = this.now();
    const nonce = this.nonce();
    const { accessId, accessKey } = this.credentials;
    const signToken = path.startsWith(TOKEN_PATH_PREFIX) ? '' : accessToken;
    const sign = computeSignature(
      accessId,
      accessKey,
      signToken,
      timestamp,
      nonce,
      buildStringToSign(accessId, method, path, options.query, bodyText),
    );

    const search = options.query
      ? `?${new URLSearchParams(Object.entries(options.query).map(([key, value]): [string, string] => [key, String(value)])).toString()}`
      : '';
    const logPath = path.startsWith(TOKEN_PATH_PREFIX) ? TOKEN_PATH_PREFIX : path;
    this.debug(`${method} ${logPath}`);

    const fail = (reason: string, cause?: unknown): Error =>
      options.idempotent
        ? new CloudUnavailableError(`Tuya Cloud request failed: ${reason}`, { cause })
        : new CommandOutcomeUnknownError(`Command outcome unknown (${reason}). It was not retried to avoid unexpected movement.`, {
            cause,
          });

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.endpoint}${path}${search}`, {
        method,
        headers: {
          t: String(timestamp),
          client_id: accessId,
          nonce: nonce,
          'Signature-Headers': 'client_id',
          sign: sign,
          sign_method: 'HMAC-SHA256',
          access_token: accessToken,
          lang: 'en',
          'Content-Type': 'application/json',
        },
        body: bodyText === '' ? undefined : bodyText,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw fail(timedOut ? 'timeout' : 'network error', error);
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch (error) {
      throw fail(`HTTP ${response.status} with an invalid response body`, error);
    }
    if (parsed === null || typeof parsed !== 'object' || typeof (parsed as TuyaResponse).success !== 'boolean') {
      throw fail(`HTTP ${response.status} with an unexpected response shape`);
    }
    return parsed as TuyaResponse<T>;
  }
}
