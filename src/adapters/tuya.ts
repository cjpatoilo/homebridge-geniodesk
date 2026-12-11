import { TuyaApiError } from '../errors.js';
import type { DataPointCommand, DataPointSpec, DataPointStatus, DeskTransport, DeviceInfo, TuyaCredentials } from '../types.js';
import type { TuyaClientOptions } from './tuya-client.js';
import { TuyaOpenApiClient } from './tuya-client.js';

/** The subset of the Tuya client used by this adapter (eases testing). */
export interface TuyaApi {
  userId(): Promise<string>;
  get<T>(path: string, query?: Readonly<Record<string, string | number>>): Promise<T>;
  request<T>(method: 'POST', path: string, options: { body: unknown; idempotent: false }): Promise<T>;
}

interface TuyaHome {
  readonly home_id: number | string;
}

interface TuyaDevice {
  readonly id: string;
  readonly name?: string;
  readonly category?: string;
  readonly product_id?: string;
  readonly product_name?: string;
  readonly online?: boolean;
}

interface TuyaSpecification {
  readonly functions?: readonly { readonly code: string; readonly type: string; readonly values?: string }[];
}

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function assertValidDeviceId(deviceId: string): void {
  if (!DEVICE_ID_PATTERN.test(deviceId)) {
    throw new TuyaApiError(`Invalid device ID "${deviceId}".`, 'invalid_device_id');
  }
}

function parseValues(raw: string | undefined): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Tuya Cloud implementation of `DeskTransport`.
 *
 * Discovery is read-only. `sendCommand` is the only call that can move the desk:
 * it is sent exactly once and never retried on an uncertain outcome.
 */
export class TuyaCloudTransport implements DeskTransport {
  constructor(private readonly api: TuyaApi) {}

  static create(credentials: TuyaCredentials, options?: TuyaClientOptions): TuyaCloudTransport {
    return new TuyaCloudTransport(new TuyaOpenApiClient(credentials, options));
  }

  async listDevices(): Promise<DeviceInfo[]> {
    const uid = await this.api.userId();
    const homes = (await this.api.get<TuyaHome[] | undefined>(`/v1.0/users/${encodeURIComponent(uid)}/homes`)) ?? [];
    const devices = new Map<string, DeviceInfo>();
    for (const home of homes) {
      const path = `/v1.0/homes/${encodeURIComponent(String(home.home_id))}/devices`;
      const homeDevices = (await this.api.get<TuyaDevice[] | undefined>(path)) ?? [];
      for (const device of homeDevices) {
        // A device shared across homes is reported more than once.
        if (typeof device.id !== 'string' || devices.has(device.id)) {
          continue;
        }
        devices.set(device.id, {
          id: device.id,
          name: device.name?.trim() || device.id,
          category: device.category ?? '',
          productId: device.product_id ?? '',
          productName: device.product_name,
          online: device.online === true,
        });
      }
    }
    return [...devices.values()];
  }

  async getDeviceFunctions(deviceId: string): Promise<DataPointSpec[]> {
    assertValidDeviceId(deviceId);
    const spec = await this.api.get<TuyaSpecification | undefined>(`/v1.0/devices/${deviceId}/specifications`);
    return (spec?.functions ?? []).map((fn) => ({ code: fn.code, type: fn.type, values: parseValues(fn.values) }));
  }

  async getDeviceStatus(deviceId: string): Promise<DataPointStatus[]> {
    assertValidDeviceId(deviceId);
    const status =
      (await this.api.get<readonly { readonly code?: unknown; readonly value?: unknown }[] | undefined>(
        `/v1.0/devices/${deviceId}/status`,
      )) ?? [];
    return status
      .filter((entry): entry is { code: string; value: unknown } => typeof entry?.code === 'string')
      .map((entry) => ({ code: entry.code, value: entry.value }));
  }

  async sendCommand(deviceId: string, command: DataPointCommand): Promise<void> {
    assertValidDeviceId(deviceId);
    const result = await this.api.request<unknown>('POST', `/v1.0/devices/${deviceId}/commands`, {
      body: { commands: [{ code: command.code, value: command.value }] },
      idempotent: false,
    });
    if (result !== true) {
      throw new TuyaApiError('Tuya Cloud did not accept the command.', 'command_not_accepted');
    }
  }
}
