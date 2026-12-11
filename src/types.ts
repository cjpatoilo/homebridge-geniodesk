/** Memory preset slot number exposed by the GenioDesk controller. */
export type PresetNumber = 1 | 2 | 3 | 4;

/** A single Tuya data point (DP) command, e.g. `{ code: 'level', value: 'level_2' }`. */
export interface DataPointCommand {
  readonly code: string;
  readonly value: string | number | boolean;
}

/** Current value of one data point, as reported by the device status. */
export interface DataPointStatus {
  readonly code: string;
  readonly value: unknown;
}

/** Writable data point declared by the device specification ("functions"). */
export interface DataPointSpec {
  readonly code: string;
  readonly type: string;
  /** Parsed `values` JSON, e.g. `{ range: ['level_1', ...] }` for Enum data points. */
  readonly values: Readonly<Record<string, unknown>>;
}

/** Transport-neutral description of a device in the user's account. */
export interface DeviceInfo {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly productId: string;
  readonly productName?: string;
  readonly online: boolean;
}

/**
 * Minimal transport contract used by the domain layer.
 *
 * Implementations must never retry `sendCommand` when the outcome of a request
 * is uncertain (network error, timeout). The Tuya Cloud implementation lives in
 * `adapters/tuya.ts`; a future local-network implementation can satisfy the same
 * interface without changes to the HomeKit layer.
 */
export interface DeskTransport {
  listDevices(): Promise<DeviceInfo[]>;
  getDeviceFunctions(deviceId: string): Promise<DataPointSpec[]>;
  getDeviceStatus(deviceId: string): Promise<DataPointStatus[]>;
  sendCommand(deviceId: string, command: DataPointCommand): Promise<void>;
}

/** Display names for the four memory presets of one desk. */
export type PresetNames = Readonly<Record<PresetNumber, string>>;

/** A positively identified, compatible GenioDesk. */
export interface Desk {
  readonly id: string;
  readonly name: string;
  readonly model: string;
  readonly productId: string;
  readonly presetNames: PresetNames;
  /** The desk declares a writable `child_lock` Boolean (keypad lock). */
  readonly hasChildLock: boolean;
}

/** Tuya data center endpoints supported by the Tuya OpenAPI. */
export type TuyaEndpoint =
  | 'https://openapi.tuyaus.com'
  | 'https://openapi-ueaz.tuyaus.com'
  | 'https://openapi.tuyaeu.com'
  | 'https://openapi-weaz.tuyaeu.com'
  | 'https://openapi.tuyacn.com'
  | 'https://openapi.tuyain.com';

export interface TuyaCredentials {
  readonly accessId: string;
  readonly accessKey: string;
  readonly countryCode: number;
  readonly username: string;
  readonly password: string;
  readonly appSchema: string;
  readonly endpoint: TuyaEndpoint;
}

export interface DeviceConfig {
  readonly id: string;
  readonly name?: string;
  readonly presetNames: Partial<Record<PresetNumber, string>>;
  readonly exclude: boolean;
}

/** How each desk is exposed to HomeKit. */
export type DisplayMode = 'switches' | 'selector';

/** Icon (HAP category) of the selector accessory. Only media categories render a Television picker. */
export type SelectorIcon = 'set-top-box' | 'audio-receiver' | 'streaming-stick' | 'speaker' | 'television';

/** How the selector exposes the keypad lock. */
export type ChildLockControl = 'switch' | 'power';

export interface GenioDeskConfig {
  readonly name: string;
  readonly display: DisplayMode;
  readonly selectorIcon: SelectorIcon;
  /** Show a Child Lock switch on the selector when the desk supports it. */
  readonly childLock: boolean;
  readonly childLockControl: ChildLockControl;
  readonly credentials: TuyaCredentials;
  readonly presetNames: Partial<Record<PresetNumber, string>>;
  readonly devices: readonly DeviceConfig[];
}
