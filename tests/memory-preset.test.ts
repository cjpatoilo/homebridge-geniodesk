import * as hap from '@homebridge/hap-nodejs';
import type { PlatformAccessory } from 'homebridge';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MemoryPresetContext, PresetActivator } from '../src/accessories/memory-preset.js';
import { MemoryPresetAccessory, presetAccessoryUuid } from '../src/accessories/memory-preset.js';
import { CommandOutcomeUnknownError, DeskBusyError } from '../src/errors.js';
import type { Desk } from '../src/types.js';
import { createApi, createLog, deferred, FakePlatformAccessory } from './helpers.js';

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
  const accessory = new FakePlatformAccessory<MemoryPresetContext>('Standing', presetAccessoryUuid(api, 'desk1', 2));
  accessory.context = { deskId: 'desk1', preset: 2 };
  const activator = { activatePreset: vi.fn(activate) };
  const handler = new MemoryPresetAccessory(accessory as unknown as PlatformAccessory<MemoryPresetContext>, {
    api, log, activator, resetDelayMs: 1000,
  });
  handler.update(DESK);
  const on = accessory.getService(hap.Service.Switch)!.getCharacteristic(hap.Characteristic.On);
  return { api, log, accessory, activator, handler, on };
}

describe('MemoryPresetAccessory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes a switch that starts off and sends nothing on creation', async () => {
    const { activator, on, accessory } = setup();
    expect(on.value).toBe(false);
    await expect(on.handleGetRequest()).resolves.toBe(false);
    expect(activator.activatePreset).not.toHaveBeenCalled();
    expect(accessory.displayName).toBe('Standing');
    const info = accessory.getService(hap.Service.AccessoryInformation)!;
    expect(info.getCharacteristic(hap.Characteristic.Manufacturer).value).toBe('GenioDesk');
    expect(info.getCharacteristic(hap.Characteristic.Model).value).toBe('PRO Smart');
  });

  it('activates the preset and resets the switch automatically', async () => {
    const { activator, on } = setup();
    await on.handleSetRequest(true);
    expect(activator.activatePreset).toHaveBeenCalledWith('desk1', 2);
    await expect(on.handleGetRequest()).resolves.toBe(true);

    vi.advanceTimersByTime(1000);
    expect(on.value).toBe(false);
    await expect(on.handleGetRequest()).resolves.toBe(false);
  });

  it('supports repeated activation of the same preset', async () => {
    const { activator, on } = setup();
    await on.handleSetRequest(true);
    vi.advanceTimersByTime(1000);
    await on.handleSetRequest(true);
    await on.handleSetRequest(true);
    expect(activator.activatePreset).toHaveBeenCalledTimes(3);
  });

  it('never sends a command when switched off', async () => {
    const { activator, on } = setup();
    await on.handleSetRequest(false);
    await on.handleSetRequest(true);
    await on.handleSetRequest(false);
    expect(activator.activatePreset).toHaveBeenCalledTimes(1);
    expect(on.value).toBe(false);
  });

  it('reports a communication failure and returns to off when the command fails', async () => {
    const { on, log } = setup(async () => {
      throw new CommandOutcomeUnknownError('Command outcome unknown (timeout).');
    });
    await expect(on.handleSetRequest(true)).rejects.toBe(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    vi.runAllTimers();
    expect(on.value).toBe(false);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('timeout'));
  });

  it('reports busy when another command is in flight', async () => {
    const { on, log } = setup(async () => {
      throw new DeskBusyError('busy');
    });
    await expect(on.handleSetRequest(true)).rejects.toBe(hap.HAPStatus.RESOURCE_BUSY);
    expect(log.warn).toHaveBeenCalled();
  });

  it('keeps the switch on while the command is in flight', async () => {
    const pending = deferred();
    const { on } = setup(() => pending.promise);
    const request = on.handleSetRequest(true);
    await expect(on.handleGetRequest()).resolves.toBe(true);
    pending.resolve();
    await request;
  });

  it('renames without changing the UUID', () => {
    const { handler, accessory } = setup();
    const uuid = accessory.UUID;
    handler.update({ ...DESK, presetNames: { ...DESK.presetNames, 2: 'Tall' } });
    expect(accessory.displayName).toBe('Tall');
    expect(accessory.UUID).toBe(uuid);
  });

  it('cancels pending resets on dispose', async () => {
    const { handler, on } = setup();
    await on.handleSetRequest(true);
    handler.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('presetAccessoryUuid', () => {
  it('is stable and unique per desk and preset', () => {
    const api = createApi();
    const uuids = ['desk1', 'desk2'].flatMap((desk) => ([1, 2, 3, 4] as const).map((preset) => presetAccessoryUuid(api, desk, preset)));
    expect(new Set(uuids).size).toBe(8);
    expect(presetAccessoryUuid(api, 'desk1', 1)).toBe(presetAccessoryUuid(api, 'desk1', 1));
    expect(presetAccessoryUuid(api, 'desk1', 1)).toBe(hap.uuid.generate('geniodesk:desk1:memory:1'));
  });
});
