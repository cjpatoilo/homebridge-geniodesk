import type { API, CharacteristicValue, Logging, PlatformAccessory, Service } from 'homebridge';

import { GENIODESK_MANUFACTURER, PRESET_NUMBERS } from '../constants.js';
import { DeskBusyError, GenioDeskError } from '../errors.js';
import type { Desk, PresetNumber, SelectorIcon } from '../types.js';
import type { PresetActivator } from './memory-preset.js';

export interface PresetSelectorOptions {
  readonly api: API;
  readonly log: Logging;
  readonly activator: PresetActivator;
}

/** HAP accessory categories the Home app accepts for a Television service. */
export function selectorCategory(api: API, icon: SelectorIcon): number {
  const { Categories } = api.hap;
  switch (icon) {
    case 'television':
      return Categories.TELEVISION;
    case 'audio-receiver':
      return Categories.AUDIO_RECEIVER;
    case 'streaming-stick':
      return Categories.TV_STREAMING_STICK;
    case 'speaker':
      return Categories.SPEAKER;
    case 'set-top-box':
    default:
      return Categories.TV_SET_TOP_BOX;
  }
}

/**
 * Stable UUID for the selector of one desk. The icon is part of the seed because
 * HomeKit only reads the category when the accessory is added: a new icon needs a
 * new accessory.
 */
export function selectorAccessoryUuid(api: API, deskId: string, icon: SelectorIcon): string {
  return api.hap.uuid.generate(`geniodesk:${deskId}:selector:${icon}`);
}

function isPreset(value: CharacteristicValue): value is PresetNumber {
  return PRESET_NUMBERS.includes(value as PresetNumber);
}

/**
 * One accessory per desk that exposes the four memory presets as the "inputs"
 * of a HomeKit Television service, which the Home app renders as a picker.
 *
 * - Choosing an input recalls that preset. Nothing is sent on creation or restore.
 * - The power state is cosmetic: the selector always reports "on", and turning
 *   it off never moves the desk.
 * - The selected input is the last preset recalled through HomeKit, not a
 *   measured desk position (the desk can also be moved from its keypad).
 */
export class PresetSelectorAccessory {
  private readonly television: Service;
  private readonly inputs = new Map<PresetNumber, Service>();
  private selected: PresetNumber = 1;

  constructor(
    private readonly accessory: PlatformAccessory,
    private readonly deskId: string,
    private readonly options: PresetSelectorOptions,
  ) {
    const { Service, Characteristic } = options.api.hap;

    this.television = accessory.getService(Service.Television) ?? accessory.addService(Service.Television);
    this.television.setCharacteristic(Characteristic.SleepDiscoveryMode, Characteristic.SleepDiscoveryMode.ALWAYS_DISCOVERABLE);
    this.television.updateCharacteristic(Characteristic.Active, Characteristic.Active.ACTIVE);
    this.television.getCharacteristic(Characteristic.Active)
      .onGet(() => Characteristic.Active.ACTIVE)
      .onSet((value) => this.handleActive(value));
    this.television.updateCharacteristic(Characteristic.ActiveIdentifier, this.selected);
    this.television.getCharacteristic(Characteristic.ActiveIdentifier)
      .onGet(() => this.selected)
      .onSet((value) => this.handleSelect(value));
    // Required by the Control Center remote; the desk has no remote keys.
    this.television.getCharacteristic(Characteristic.RemoteKey).onSet(() => undefined);

    for (const preset of PRESET_NUMBERS) {
      const subtype = `memory-${preset}`;
      const input = accessory.getServiceById(Service.InputSource, subtype)
        ?? accessory.addService(Service.InputSource, `Memory ${preset}`, subtype);
      input
        .setCharacteristic(Characteristic.Identifier, preset)
        .setCharacteristic(Characteristic.IsConfigured, Characteristic.IsConfigured.CONFIGURED)
        .setCharacteristic(Characteristic.InputSourceType, Characteristic.InputSourceType.OTHER)
        .setCharacteristic(Characteristic.CurrentVisibilityState, Characteristic.CurrentVisibilityState.SHOWN);
      this.television.addLinkedService(input);
      this.inputs.set(preset, input);
    }
  }

  get selectedPreset(): PresetNumber {
    return this.selected;
  }

  /** Applies (possibly renamed) desk metadata. Never sends commands. */
  update(desk: Desk): void {
    const { Characteristic, Service } = this.options.api.hap;
    this.accessory.displayName = desk.name;
    this.television
      .setCharacteristic(Characteristic.Name, desk.name)
      .setCharacteristic(Characteristic.ConfiguredName, desk.name);
    for (const [preset, input] of this.inputs) {
      const name = desk.presetNames[preset];
      input
        .setCharacteristic(Characteristic.Name, name)
        .setCharacteristic(Characteristic.ConfiguredName, name);
    }
    (this.accessory.getService(Service.AccessoryInformation) ?? this.accessory.addService(Service.AccessoryInformation))
      .setCharacteristic(Characteristic.Manufacturer, GENIODESK_MANUFACTURER)
      .setCharacteristic(Characteristic.Model, desk.model)
      .setCharacteristic(Characteristic.SerialNumber, desk.id)
      .setCharacteristic(Characteristic.Name, desk.name);
  }

  private handleActive(value: CharacteristicValue): void {
    const { Characteristic } = this.options.api.hap;
    if (value !== Characteristic.Active.ACTIVE) {
      // Power off is a no-op: it must never move the desk. Bounce back to "on".
      setImmediate(() => this.television.updateCharacteristic(Characteristic.Active, Characteristic.Active.ACTIVE));
    }
  }

  private async handleSelect(value: CharacteristicValue): Promise<void> {
    const { HapStatusError, HAPStatus, Characteristic } = this.options.api.hap;
    if (!isPreset(value)) {
      throw new HapStatusError(HAPStatus.INVALID_VALUE_IN_REQUEST);
    }

    const name = this.accessory.displayName;
    const previous = this.selected;
    this.selected = value;
    try {
      await this.options.activator.activatePreset(this.deskId, value);
      this.options.log.info(`[${name}] Memory ${value} recalled.`);
    } catch (error) {
      this.selected = previous;
      const message = error instanceof GenioDeskError ? error.message : 'Unexpected error.';
      if (error instanceof DeskBusyError) {
        this.options.log.warn(`[${name}] Ignored: ${message}`);
      } else {
        this.options.log.error(`[${name}] Failed to recall memory ${value}: ${message}`);
        if (!(error instanceof GenioDeskError)) {
          this.options.log.debug(String(error));
        }
      }
      setImmediate(() => this.television.updateCharacteristic(Characteristic.ActiveIdentifier, previous));
      throw new HapStatusError(error instanceof DeskBusyError ? HAPStatus.RESOURCE_BUSY : HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
  }
}
