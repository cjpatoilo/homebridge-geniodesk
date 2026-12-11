import {
  DESK_CATEGORY,
  MEMORY_DP_CODE,
  MEMORY_DP_TYPE,
  PRESET_DP_VALUES,
  PRESET_NUMBERS,
  SUPPORTED_PRODUCTS,
  UNVERIFIED_MODEL,
} from '../constants.js';
import { DeskBusyError, DeskNotReadyError } from '../errors.js';
import type {
  DataPointCommand,
  DataPointSpec,
  Desk,
  DeskTransport,
  DeviceConfig,
  DeviceInfo,
  PresetNames,
  PresetNumber,
} from '../types.js';

export interface SkippedDevice {
  readonly id: string;
  readonly name: string;
  readonly reason: string;
}

export interface DiscoveryResult {
  readonly desks: readonly Desk[];
  readonly skipped: readonly SkippedDevice[];
}

export interface DiscoveryOptions {
  readonly presetNames: Partial<Record<PresetNumber, string>>;
  readonly devices: readonly DeviceConfig[];
}

/** Maps a memory preset slot to the Tuya data point command that recalls it. */
export function presetCommand(preset: PresetNumber): DataPointCommand {
  return { code: MEMORY_DP_CODE, value: PRESET_DP_VALUES[preset] };
}

/** True when the device declares a writable `level` Enum with all four memory values. */
export function hasMemorySchema(functions: readonly DataPointSpec[]): boolean {
  const memory = functions.find((fn) => fn.code === MEMORY_DP_CODE);
  if (!memory || memory.type !== MEMORY_DP_TYPE) {
    return false;
  }
  const range = memory.values.range;
  return Array.isArray(range) && PRESET_NUMBERS.every((preset) => range.includes(PRESET_DP_VALUES[preset]));
}

export function resolvePresetNames(
  deskName: string,
  defaults: Partial<Record<PresetNumber, string>>,
  overrides: Partial<Record<PresetNumber, string>> = {},
): PresetNames {
  const names = {} as Record<PresetNumber, string>;
  for (const preset of PRESET_NUMBERS) {
    names[preset] = overrides[preset] ?? defaults[preset] ?? `${deskName} Memory ${preset}`;
  }
  return names;
}

/**
 * Domain service: identifies compatible GenioDesks and recalls memory presets.
 * Knows nothing about HomeKit or about Tuya transport details.
 */
export class GenioDeskService {
  private readonly desks = new Map<string, Desk>();
  private readonly inFlight = new Set<string>();

  constructor(private readonly transport: DeskTransport) {}

  /**
   * Read-only discovery. Never sends a command to any device.
   *
   * A device is accepted only if it is a standing desk (`sjz`), its product ID
   * is a verified GenioDesk (or the user explicitly listed its ID), and its
   * specification exposes the expected memory data point.
   */
  async discover(options: DiscoveryOptions): Promise<DiscoveryResult> {
    const configured = new Map(options.devices.map((device) => [device.id, device]));
    const desks: Desk[] = [];
    const skipped: SkippedDevice[] = [];

    const devices = await this.transport.listDevices();
    for (const device of devices) {
      const config = configured.get(device.id);
      const verdict = await this.evaluate(device, config);
      if (typeof verdict === 'string') {
        if (device.category === DESK_CATEGORY || config) {
          skipped.push({ id: device.id, name: device.name, reason: verdict });
        }
        continue;
      }
      const name = config?.name ?? device.name;
      desks.push({
        id: device.id,
        name,
        model: verdict.model,
        productId: device.productId,
        presetNames: resolvePresetNames(name, options.presetNames, config?.presetNames),
      });
    }

    const found = new Set(devices.map((device) => device.id));
    for (const config of options.devices) {
      if (!config.exclude && !found.has(config.id)) {
        skipped.push({ id: config.id, name: config.name ?? config.id, reason: 'not found in the linked Tuya account' });
      }
    }

    this.desks.clear();
    for (const desk of desks) {
      this.desks.set(desk.id, desk);
    }
    return { desks, skipped };
  }

  private async evaluate(device: DeviceInfo, config: DeviceConfig | undefined): Promise<{ model: string } | string> {
    if (config?.exclude) {
      return 'excluded in the plugin configuration';
    }
    if (device.category !== DESK_CATEGORY) {
      return `not a standing desk (category "${device.category}")`;
    }
    const product = SUPPORTED_PRODUCTS[device.productId];
    if (!product && !config) {
      return `unverified product ID "${device.productId}"; add the device ID to "devices" to opt in`;
    }
    const functions = await this.transport.getDeviceFunctions(device.id);
    if (!hasMemorySchema(functions)) {
      return 'device does not expose the expected memory preset data point';
    }
    return { model: product?.model ?? UNVERIFIED_MODEL };
  }

  getDesk(deskId: string): Desk | undefined {
    return this.desks.get(deskId);
  }

  isBusy(deskId: string): boolean {
    return this.inFlight.has(deskId);
  }

  /**
   * Sends exactly one memory recall command. Overlapping requests for the same
   * desk are rejected (never queued), so no movement can start unexpectedly later.
   */
  async activatePreset(deskId: string, preset: PresetNumber): Promise<void> {
    if (!this.desks.has(deskId)) {
      throw new DeskNotReadyError('The desk has not been verified yet. Wait for discovery to finish.');
    }
    if (this.inFlight.has(deskId)) {
      throw new DeskBusyError('Another memory preset command for this desk is still in progress.');
    }
    this.inFlight.add(deskId);
    try {
      await this.transport.sendCommand(deskId, presetCommand(preset));
    } finally {
      this.inFlight.delete(deskId);
    }
  }
}
