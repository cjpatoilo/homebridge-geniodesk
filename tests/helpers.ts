import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

import type { API, Logging, PlatformConfig } from 'homebridge';
import { vi } from 'vitest';

import type { DataPointCommand, DataPointSpec, DataPointStatus, DeskTransport, DeviceInfo } from '../src/types.js';

export type HAP = API['hap'];
type HapService = InstanceType<HAP['Service']>;
type ServiceConstructor = HAP['Service'] & { readonly UUID: string };

/**
 * Loads the HAP-NodeJS build that the installed Homebridge itself uses:
 * `@homebridge/hap-nodejs` for Homebridge 2.x, `hap-nodejs` for Homebridge 1.x
 * (one CI job runs against Homebridge 1.x).
 */
async function loadHap(): Promise<HAP> {
  const requireFromHomebridge = createRequire(createRequire(import.meta.url).resolve('homebridge'));
  for (const name of ['@homebridge/hap-nodejs', 'hap-nodejs']) {
    let entry: string;
    try {
      entry = requireFromHomebridge.resolve(name);
    } catch {
      continue;
    }
    const module = (await import(pathToFileURL(entry).href)) as HAP & { default?: HAP };
    return module.Service ? module : (module.default as HAP);
  }
  throw new Error('HAP-NodeJS not found next to the installed Homebridge.');
}

export const hap: HAP = await loadHap();

/** Minimal stand-in for Homebridge's PlatformAccessory backed by real HAP services. */
export class FakePlatformAccessory<T = unknown> {
  readonly services: HapService[] = [new hap.Service.AccessoryInformation()];
  context = {} as T;

  constructor(
    public displayName: string,
    public readonly UUID: string,
    public readonly category?: number,
  ) {}

  getService(type: ServiceConstructor): HapService | undefined {
    return this.services.find((service) => service.UUID === type.UUID);
  }

  getServiceById(type: ServiceConstructor, subtype: string): HapService | undefined {
    return this.services.find((service) => service.UUID === type.UUID && service.subtype === subtype);
  }

  addService(type: ServiceConstructor, name?: string, subtype?: string): HapService {
    const Ctor = type as unknown as new (name?: string, subtype?: string) => HapService;
    const service = new Ctor(name ?? this.displayName, subtype);
    this.services.push(service);
    return service;
  }
}

export interface FakeApi extends EventEmitter {
  hap: HAP;
  platformAccessory: typeof FakePlatformAccessory;
  registerPlatform: ReturnType<typeof vi.fn>;
  registerPlatformAccessories: ReturnType<typeof vi.fn>;
  updatePlatformAccessories: ReturnType<typeof vi.fn>;
  unregisterPlatformAccessories: ReturnType<typeof vi.fn>;
  publishExternalAccessories: ReturnType<typeof vi.fn>;
}

export function createApi(): FakeApi & API {
  const api = new EventEmitter() as FakeApi;
  api.hap = hap;
  api.platformAccessory = FakePlatformAccessory;
  api.registerPlatform = vi.fn();
  api.registerPlatformAccessories = vi.fn();
  api.updatePlatformAccessories = vi.fn();
  api.unregisterPlatformAccessories = vi.fn();
  api.publishExternalAccessories = vi.fn();
  return api as FakeApi & API;
}

export interface FakeLog {
  info: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
  debug: ReturnType<typeof vi.fn>;
  success: ReturnType<typeof vi.fn>;
  log: ReturnType<typeof vi.fn>;
}

export function createLog(): FakeLog & Logging {
  const log = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    success: vi.fn(),
    log: vi.fn(),
  };
  return Object.assign(vi.fn(), log) as unknown as FakeLog & Logging;
}

/** Everything written to the log, for secret-leak assertions. */
export function allLogOutput(log: FakeLog): string {
  return [log.info, log.warn, log.error, log.debug, log.success, log.log]
    .flatMap((fn) => fn.mock.calls.map((args: unknown[]) => args.map(String).join(' ')))
    .join('\n');
}

export const GENIODESK_FUNCTIONS: DataPointSpec[] = [
  { code: 'up_down', type: 'Enum', values: { range: ['up', 'down', 'stop'] } },
  { code: 'level', type: 'Enum', values: { range: ['level_1', 'level_2', 'level_3', 'level_4'] } },
  { code: 'child_lock', type: 'Boolean', values: {} },
  { code: 'height', type: 'Integer', values: { unit: 'cm', min: 66, max: 131, scale: 0, step: 1 } },
];

export function geniodesk(id: string, overrides: Partial<DeviceInfo> = {}): DeviceInfo {
  return { id, name: `Desk ${id}`, category: 'sjz', productId: 'ftbc8rp8ipksdfpv', productName: 'geniodesk', online: true, ...overrides };
}

export class FakeTransport implements DeskTransport {
  devices: DeviceInfo[] = [];
  functions = new Map<string, DataPointSpec[]>();
  readonly sendCommand = vi.fn<(deviceId: string, command: DataPointCommand) => Promise<void>>(async () => undefined);
  readonly listDevices = vi.fn(async () => this.devices);
  readonly getDeviceFunctions = vi.fn(async (deviceId: string) => this.functions.get(deviceId) ?? GENIODESK_FUNCTIONS);
  status = new Map<string, DataPointStatus[]>();
  readonly getDeviceStatus = vi.fn(async (deviceId: string) => this.status.get(deviceId) ?? [{ code: 'child_lock', value: false }]);
}

export const BASE_CONFIG: PlatformConfig = {
  platform: 'GenioDeskPlatform',
  name: 'GenioDesk',
  accessId: 'test-access-id-123',
  accessKey: 'test-access-secret-456',
  countryCode: 55,
  username: 'user@example.com',
  password: 'super-secret-password',
};

export function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
