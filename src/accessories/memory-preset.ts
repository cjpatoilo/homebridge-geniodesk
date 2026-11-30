import type { API, CharacteristicValue, Logging, PlatformAccessory, Service } from 'homebridge';

import { GENIODESK_MANUFACTURER, SWITCH_RESET_DELAY_MS } from '../constants.js';
import { DeskBusyError, GenioDeskError } from '../errors.js';
import type { Desk, PresetNumber } from '../types.js';

/** Persisted in the Homebridge accessory cache. Contains no secrets. */
export interface MemoryPresetContext {
  deskId: string;
  preset: PresetNumber;
}

export interface PresetActivator {
  activatePreset(deskId: string, preset: PresetNumber): Promise<void>;
}

export interface MemoryPresetOptions {
  readonly api: API;
  readonly log: Logging;
  readonly activator: PresetActivator;
  readonly resetDelayMs?: number;
}

/** Stable accessory UUID derived from the device identity and preset slot. */
export function presetAccessoryUuid(api: API, deskId: string, preset: PresetNumber): string {
  return api.hap.uuid.generate(`geniodesk:${deskId}:memory:${preset}`);
}

/**
 * A momentary HomeKit switch that recalls one memory preset.
 *
 * The "on" state represents command activation, not the desk's position:
 * the switch returns to "off" automatically, and turning it off never moves the desk.
 */
export class MemoryPresetAccessory {
  private readonly service: Service;
  private on = false;
  private resetTimer: NodeJS.Timeout | undefined;
  private readonly resetDelayMs: number;

  constructor(
    private readonly accessory: PlatformAccessory<MemoryPresetContext>,
    private readonly options: MemoryPresetOptions,
  ) {
    const { Service, Characteristic } = options.api.hap;
    this.resetDelayMs = options.resetDelayMs ?? SWITCH_RESET_DELAY_MS;

    this.service = accessory.getService(Service.Switch) ?? accessory.addService(Service.Switch);
    // Never restore an "on" state from the cache.
    this.service.updateCharacteristic(Characteristic.On, false);
    this.service.getCharacteristic(Characteristic.On)
      .onGet(() => this.on)
      .onSet((value) => this.handleSet(value));
  }

  get deskId(): string {
    return this.accessory.context.deskId;
  }

  get preset(): PresetNumber {
    return this.accessory.context.preset;
  }

  /** Applies (possibly renamed) desk metadata. Does not change the UUID and never sends commands. */
  update(desk: Desk): void {
    const { Characteristic, Service } = this.options.api.hap;
    const name = desk.presetNames[this.preset];
    this.accessory.displayName = name;
    this.service.setCharacteristic(Characteristic.Name, name);
    (this.accessory.getService(Service.AccessoryInformation) ?? this.accessory.addService(Service.AccessoryInformation))
      .setCharacteristic(Characteristic.Manufacturer, GENIODESK_MANUFACTURER)
      .setCharacteristic(Characteristic.Model, desk.model)
      .setCharacteristic(Characteristic.SerialNumber, `${desk.id}-M${this.preset}`)
      .setCharacteristic(Characteristic.Name, name);
  }

  /** Cancels a pending reset (used on shutdown and accessory removal). */
  dispose(): void {
    clearTimeout(this.resetTimer);
    this.resetTimer = undefined;
  }

  private async handleSet(value: CharacteristicValue): Promise<void> {
    if (value !== true) {
      // Deactivation is a no-op: it must never move the desk.
      this.setOn(false);
      return;
    }

    const name = this.accessory.displayName;
    this.dispose();
    this.on = true;
    try {
      await this.options.activator.activatePreset(this.deskId, this.preset);
      this.options.log.info(`[${name}] Memory ${this.preset} recalled.`);
      this.resetTimer = setTimeout(() => this.setOn(false), this.resetDelayMs);
    } catch (error) {
      this.on = false;
      const message = error instanceof GenioDeskError ? error.message : 'Unexpected error.';
      if (error instanceof DeskBusyError) {
        this.options.log.warn(`[${name}] Ignored: ${message}`);
      } else {
        this.options.log.error(`[${name}] Failed to recall memory ${this.preset}: ${message}`);
        if (!(error instanceof GenioDeskError)) {
          this.options.log.debug(String(error));
        }
      }
      // Let HomeKit settle on "off" after reporting the failure.
      setImmediate(() => this.setOn(false));
      const { HapStatusError, HAPStatus } = this.options.api.hap;
      throw new HapStatusError(error instanceof DeskBusyError ? HAPStatus.RESOURCE_BUSY : HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
  }

  private setOn(value: boolean): void {
    this.on = value;
    this.service.updateCharacteristic(this.options.api.hap.Characteristic.On, value);
  }
}
