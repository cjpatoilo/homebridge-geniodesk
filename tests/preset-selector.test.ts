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
