import type { PlatformAccessory } from 'homebridge';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PresetActivator } from '../src/accessories/memory-preset.js';
import { PresetSelectorAccessory, selectorAccessoryUuid, selectorCategory } from '../src/accessories/preset-selector.js';
import { CommandOutcomeUnknownError, DeskBusyError } from '../src/errors.js';
import type { Desk } from '../src/types.js';
import { createApi, createLog, FakePlatformAccessory, hap } from './helpers.js';

const DESK: Desk = {
  id: 'desk1',
  name: 'Office',
  model: 'PRO Smart',
  productId: 'ftbc8rp8ipksdfpv',
  presetNames: { 1: 'Sitting', 2: 'Standing', 3: 'Position 3', 4: 'Position 4' },
  hasChildLock: true,
};

function setup(activate: PresetActivator['activatePreset'] = async () => undefined) {
  const api = createApi();
  const log = createLog();
  const accessory = new FakePlatformAccessory('Office', selectorAccessoryUuid(api, 'desk1', 'set-top-box'));
  const activator = { activatePreset: vi.fn(activate) };
  const selector = new PresetSelectorAccessory(accessory as unknown as PlatformAccessory, 'desk1', { api, log, activator });
  selector.update(DESK);
  const tv = accessory.getService(hap.Service.Television)!;
  const active = tv.getCharacteristic(hap.Characteristic.Active);
  const identifier = tv.getCharacteristic(hap.Characteristic.ActiveIdentifier);
  return { api, log, accessory, activator, selector, tv, active, identifier };
}

describe('PresetSelectorAccessory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes four named, linked inputs and sends nothing on creation', () => {
    const { accessory, tv, activator } = setup();
    const inputs = accessory.services.filter((service) => service.UUID === hap.Service.InputSource.UUID);
    expect(inputs).toHaveLength(4);
    expect(inputs.map((input) => input.getCharacteristic(hap.Characteristic.ConfiguredName).value))
      .toEqual(['Sitting', 'Standing', 'Position 3', 'Position 4']);
    expect(inputs.map((input) => input.getCharacteristic(hap.Characteristic.Identifier).value)).toEqual([1, 2, 3, 4]);
    expect(tv.linkedServices).toHaveLength(4);
    expect(tv.getCharacteristic(hap.Characteristic.ConfiguredName).value).toBe('Office');
    expect(activator.activatePreset).not.toHaveBeenCalled();
  });

  it('recalls the chosen preset', async () => {
    const { identifier, activator, selector } = setup();
    await identifier.handleSetRequest(3);
    expect(activator.activatePreset).toHaveBeenCalledWith('desk1', 3);
    expect(selector.selectedPreset).toBe(3);
    await expect(identifier.handleGetRequest()).resolves.toBe(3);
  });

  it('rejects identifiers that are not presets', async () => {
    const { identifier, activator } = setup();
    await expect(identifier.handleSetRequest(9)).rejects.toBe(hap.HAPStatus.INVALID_VALUE_IN_REQUEST);
    expect(activator.activatePreset).not.toHaveBeenCalled();
  });

  it('keeps the previous selection and reports failure when the command fails', async () => {
    const { identifier, selector, log } = setup(async () => {
      throw new CommandOutcomeUnknownError('Command outcome unknown (timeout).');
    });
    await expect(identifier.handleSetRequest(2)).rejects.toBe(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    expect(selector.selectedPreset).toBe(1);
    vi.runAllTimers();
    expect(identifier.value).toBe(1);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('timeout'));
  });

  it('reports busy when another command is in flight', async () => {
    const { identifier } = setup(async () => {
      throw new DeskBusyError('busy');
    });
    await expect(identifier.handleSetRequest(2)).rejects.toBe(hap.HAPStatus.RESOURCE_BUSY);
  });

  it('always reports on, and turning it off never moves the desk', async () => {
    const { active, activator } = setup();
    await expect(active.handleGetRequest()).resolves.toBe(hap.Characteristic.Active.ACTIVE);
    await active.handleSetRequest(hap.Characteristic.Active.INACTIVE);
    vi.runAllTimers();
    expect(active.value).toBe(hap.Characteristic.Active.ACTIVE);
    expect(activator.activatePreset).not.toHaveBeenCalled();
  });

  it('renames inputs without recreating services', () => {
    const { selector, accessory } = setup();
    const count = accessory.services.length;
    selector.update({ ...DESK, presetNames: { ...DESK.presetNames, 2: 'Tall' } });
    expect(accessory.services).toHaveLength(count);
    const input = accessory.getServiceById(hap.Service.InputSource, 'memory-2')!;
    expect(input.getCharacteristic(hap.Characteristic.ConfiguredName).value).toBe('Tall');
  });
});

describe('PresetSelectorAccessory Child Lock', () => {
  function lockSetup(initial = false) {
    const api = createApi();
    const log = createLog();
    const accessory = new FakePlatformAccessory('Office', selectorAccessoryUuid(api, 'desk1', 'set-top-box'));
    const childLock = {
      readChildLock: vi.fn(async () => initial),
      setChildLock: vi.fn(async () => undefined),
    };
    const selector = new PresetSelectorAccessory(accessory as unknown as PlatformAccessory, 'desk1', {
      api, log, activator: { activatePreset: vi.fn() }, childLock, childLockRefreshMs: 30_000,
    });
    selector.update(DESK);
    const on = accessory.getServiceById(hap.Service.Switch, 'child-lock')!.getCharacteristic(hap.Characteristic.On);
    return { api, log, accessory, selector, childLock, on };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is absent without a controller', () => {
    const { accessory } = setup();
    expect(accessory.getServiceById(hap.Service.Switch, 'child-lock')).toBeUndefined();
  });

  it('loads the state on refresh and names the switch after the desk', async () => {
    const { selector, on, accessory } = lockSetup(true);
    await selector.refreshChildLock(true);
    expect(on.value).toBe(true);
    const service = accessory.getServiceById(hap.Service.Switch, 'child-lock')!;
    expect(service.getCharacteristic(hap.Characteristic.ConfiguredName).value).toBe('Office Child Lock');
  });

  it('throttles reads triggered by HomeKit', async () => {
    vi.useFakeTimers();
    const { selector, on, childLock } = lockSetup();
    await selector.refreshChildLock(true);
    await on.handleGetRequest();
    await on.handleGetRequest();
    expect(childLock.readChildLock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    await on.handleGetRequest();
    expect(childLock.readChildLock).toHaveBeenCalledTimes(2);
  });

  it('locks and unlocks the keypad', async () => {
    const { on, childLock, selector } = lockSetup();
    await on.handleSetRequest(true);
    expect(childLock.setChildLock).toHaveBeenCalledWith('desk1', true);
    expect(selector.childLockState).toBe(true);
    await on.handleSetRequest(false);
    expect(childLock.setChildLock).toHaveBeenLastCalledWith('desk1', false);
  });

  it('reverts and reports failure when the command fails', async () => {
    vi.useFakeTimers();
    const { on, childLock, selector, log } = lockSetup();
    childLock.setChildLock.mockRejectedValueOnce(new CommandOutcomeUnknownError('timeout'));
    await expect(on.handleSetRequest(true)).rejects.toBe(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    expect(selector.childLockState).toBe(false);
    vi.runAllTimers();
    expect(on.value).toBe(false);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('Child Lock'));
  });

  it('keeps the cached state when a read fails', async () => {
    const { selector, childLock, log } = lockSetup();
    childLock.readChildLock.mockRejectedValueOnce(new CommandOutcomeUnknownError('down'));
    await selector.refreshChildLock(true);
    expect(selector.childLockState).toBe(false);
    expect(log.debug).toHaveBeenCalled();
  });
});

describe('PresetSelectorAccessory Child Lock on power', () => {
  function powerSetup(initial = false) {
    const api = createApi();
    const log = createLog();
    const accessory = new FakePlatformAccessory('Office', selectorAccessoryUuid(api, 'desk1', 'set-top-box'));
    const childLock = {
      readChildLock: vi.fn(async () => initial),
      setChildLock: vi.fn(async () => undefined),
    };
    const activator = { activatePreset: vi.fn(async () => undefined) };
    const selector = new PresetSelectorAccessory(accessory as unknown as PlatformAccessory, 'desk1', {
      api, log, activator, childLock, childLockControl: 'power', childLockRefreshMs: 30_000,
    });
    selector.update(DESK);
    const tv = accessory.getService(hap.Service.Television)!;
    return {
      accessory, selector, childLock, activator, log,
      active: tv.getCharacteristic(hap.Characteristic.Active),
      identifier: tv.getCharacteristic(hap.Characteristic.ActiveIdentifier),
    };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('has no separate switch', () => {
    const { accessory } = powerSetup();
    expect(accessory.getServiceById(hap.Service.Switch, 'child-lock')).toBeUndefined();
  });

  it('reports off while locked and on while unlocked', async () => {
    const { selector, active } = powerSetup(true);
    await selector.refreshChildLock(true);
    expect(active.value).toBe(hap.Characteristic.Active.INACTIVE);
    await expect(active.handleGetRequest()).resolves.toBe(hap.Characteristic.Active.INACTIVE);
  });

  it('locks on power off and unlocks on power on, without moving the desk', async () => {
    const { active, childLock, activator, selector } = powerSetup();
    await active.handleSetRequest(hap.Characteristic.Active.INACTIVE);
    expect(childLock.setChildLock).toHaveBeenLastCalledWith('desk1', true);
    expect(selector.childLockState).toBe(true);
    await active.handleSetRequest(hap.Characteristic.Active.ACTIVE);
    expect(childLock.setChildLock).toHaveBeenLastCalledWith('desk1', false);
    expect(activator.activatePreset).not.toHaveBeenCalled();
  });

  it('reverts the power state when the command fails', async () => {
    vi.useFakeTimers();
    const { active, childLock, selector } = powerSetup();
    childLock.setChildLock.mockRejectedValueOnce(new CommandOutcomeUnknownError('timeout'));
    await expect(active.handleSetRequest(hap.Characteristic.Active.INACTIVE)).rejects.toBe(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    expect(selector.childLockState).toBe(false);
    vi.runAllTimers();
    expect(active.value).toBe(hap.Characteristic.Active.ACTIVE);
  });

  it('still recalls presets while locked', async () => {
    const { selector, identifier, activator, childLock } = powerSetup(true);
    await selector.refreshChildLock(true);
    await identifier.handleSetRequest(2);
    expect(activator.activatePreset).toHaveBeenCalledWith('desk1', 2);
    expect(childLock.setChildLock).not.toHaveBeenCalled();
  });
});

describe('selector helpers', () => {
  it('maps icons to media categories, defaulting to a set-top box', () => {
    const api = createApi();
    expect(selectorCategory(api, 'set-top-box')).toBe(hap.Categories.TV_SET_TOP_BOX);
    expect(selectorCategory(api, 'audio-receiver')).toBe(hap.Categories.AUDIO_RECEIVER);
    expect(selectorCategory(api, 'streaming-stick')).toBe(hap.Categories.TV_STREAMING_STICK);
    expect(selectorCategory(api, 'speaker')).toBe(hap.Categories.SPEAKER);
    expect(selectorCategory(api, 'television')).toBe(hap.Categories.TELEVISION);
  });

  it('derives a stable UUID per desk and icon', () => {
    const api = createApi();
    expect(selectorAccessoryUuid(api, 'desk1', 'set-top-box')).toBe(selectorAccessoryUuid(api, 'desk1', 'set-top-box'));
    expect(selectorAccessoryUuid(api, 'desk1', 'set-top-box')).not.toBe(selectorAccessoryUuid(api, 'desk1', 'speaker'));
    expect(selectorAccessoryUuid(api, 'desk1', 'set-top-box')).not.toBe(selectorAccessoryUuid(api, 'desk2', 'set-top-box'));
  });
});
