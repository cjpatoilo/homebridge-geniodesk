import type { API, CharacteristicValue, Logging, PlatformAccessory, Service } from 'homebridge';

import { CHILD_LOCK_REFRESH_MS, GENIODESK_MANUFACTURER, PRESET_NUMBERS } from '../constants.js';
import { DeskBusyError, GenioDeskError } from '../errors.js';
import type { Desk, PresetNumber, SelectorIcon } from '../types.js';

/** Recalls a memory preset. Implemented by `GenioDeskService`. */
export interface PresetActivator {
  activatePreset(deskId: string, preset: PresetNumber): Promise<void>;
}

/** Keypad lock operations. Neither call moves the desk. */
export interface ChildLockController {
  readChildLock(deskId: string): Promise<boolean>;
  setChildLock(deskId: string, locked: boolean): Promise<void>;
}

export interface PresetSelectorOptions {
  readonly api: API;
  readonly log: Logging;
  readonly activator: PresetActivator;
  /**
   * When set, the selector's power state is the keypad lock (on = unlocked,
   * off = locked). Otherwise power is cosmetic and always "on".
   */
  readonly childLock?: ChildLockController;
  readonly childLockRefreshMs?: number;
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

/**
 * Encodes the HomeKit `DisplayOrder` TLV8 value: one `0x01` item (4-byte
 * little-endian identifier) per input, separated by empty `0x00` items.
 * Without it the Home app lists inputs in an arbitrary order.
 */
export function displayOrderTlv(identifiers: readonly number[]): string {
  const parts: Buffer[] = [];
  identifiers.forEach((identifier, index) => {
    if (index > 0) {
      parts.push(Buffer.from([0x00, 0x00]));
    }
    const item = Buffer.alloc(6);
    item.writeUInt8(0x01, 0);
    item.writeUInt8(4, 1);
    item.writeUInt32LE(identifier, 2);
    parts.push(item);
  });
  return Buffer.concat(parts).toString('base64');
}

function isPreset(value: CharacteristicValue): value is PresetNumber {
  return PRESET_NUMBERS.includes(value as PresetNumber);
}

/**
 * One accessory per desk that exposes the four memory presets as the "inputs"
 * of a HomeKit Television service, which the Home app renders as a picker.
 *
 * - Choosing an input recalls that preset. Nothing is sent on creation or restore.
 * - The power state is the keypad Child Lock: on = unlocked, off = locked.
 *   Without Child Lock support it is cosmetic and always "on". Power never
 *   moves the desk.
 * - The selected input is the last preset recalled through HomeKit, not a
 *   measured desk position (the desk can also be moved from its keypad).
 */
export class PresetSelectorAccessory {
  private readonly television: Service;
  private readonly inputs = new Map<PresetNumber, Service>();
  private selected: PresetNumber = 1;
  private readonly lockOnPower: boolean;
  private locked = false;
  private lockReadAt = 0;
  private lockRead: Promise<void> | undefined;

  constructor(
    private readonly accessory: PlatformAccessory,
    private readonly deskId: string,
    private readonly options: PresetSelectorOptions,
  ) {
    const { Service, Characteristic } = options.api.hap;
    this.lockOnPower = options.childLock !== undefined;

    this.television = accessory.getService(Service.Television) ?? accessory.addService(Service.Television);
    this.television.setCharacteristic(Characteristic.SleepDiscoveryMode, Characteristic.SleepDiscoveryMode.ALWAYS_DISCOVERABLE);
    this.television.updateCharacteristic(Characteristic.Active, Characteristic.Active.ACTIVE);
    this.television.getCharacteristic(Characteristic.Active)
      .onGet(() => {
        if (!this.lockOnPower) {
          return Characteristic.Active.ACTIVE;
        }
        void this.refreshChildLock();
        return this.activeValue();
      })
      .onSet((value) => (this.lockOnPower
        ? this.handleChildLock(value !== Characteristic.Active.ACTIVE)
        : this.handleActive(value)));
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
    // Show the inputs as Memory 1, 2, 3, 4 in the Home app.
    this.television.setCharacteristic(Characteristic.DisplayOrder, displayOrderTlv(PRESET_NUMBERS));
  }

  get childLockState(): boolean {
    return this.locked;
  }

  /**
   * Re-reads the keypad lock in the background, at most once per refresh window.
   * HomeKit gets the cached value immediately; the power state updates when the read returns.
   */
  refreshChildLock(force = false): Promise<void> {
    const controller = this.options.childLock;
    if (!controller) {
      return Promise.resolve();
    }
    const window = this.options.childLockRefreshMs ?? CHILD_LOCK_REFRESH_MS;
    if (this.lockRead || (!force && Date.now() - this.lockReadAt < window)) {
      return this.lockRead ?? Promise.resolve();
    }
    this.lockReadAt = Date.now();
    this.lockRead = controller.readChildLock(this.deskId)
      .then((locked) => {
        this.locked = locked;
        this.pushLockState();
      })
      .catch((error: unknown) => {
        const message = error instanceof GenioDeskError ? error.message : 'Unexpected error.';
        this.options.log.debug(`[${this.accessory.displayName}] Could not read Child Lock: ${message}`);
      })
      .finally(() => {
        this.lockRead = undefined;
      });
    return this.lockRead;
  }

  private activeValue(): number {
    const { Active } = this.options.api.hap.Characteristic;
    return this.locked ? Active.INACTIVE : Active.ACTIVE;
  }

  /** Mirrors the cached lock state to whichever characteristic represents it. */
  private pushLockState(): void {
    if (this.lockOnPower) {
      this.television.updateCharacteristic(this.options.api.hap.Characteristic.Active, this.activeValue());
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

  private async handleChildLock(locked: boolean): Promise<void> {
    const controller = this.options.childLock!;
    const { HapStatusError, HAPStatus } = this.options.api.hap;
    const name = this.accessory.displayName;
    const previous = this.locked;
    this.locked = locked;
    try {
      await controller.setChildLock(this.deskId, locked);
      this.lockReadAt = Date.now();
      this.options.log.info(`[${name}] Child Lock ${locked ? 'on' : 'off'}.`);
    } catch (error) {
      this.locked = previous;
      const message = error instanceof GenioDeskError ? error.message : 'Unexpected error.';
      if (error instanceof DeskBusyError) {
        this.options.log.warn(`[${name}] Ignored: ${message}`);
      } else {
        this.options.log.error(`[${name}] Failed to turn Child Lock ${locked ? 'on' : 'off'}: ${message}`);
      }
      setImmediate(() => this.pushLockState());
      throw new HapStatusError(error instanceof DeskBusyError ? HAPStatus.RESOURCE_BUSY : HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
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
