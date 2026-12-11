import type { PlatformAccessory, PlatformConfig } from 'homebridge';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MemoryPresetContext } from '../src/accessories/memory-preset.js';
import { presetAccessoryUuid } from '../src/accessories/memory-preset.js';
import { AuthenticationError, CloudUnavailableError } from '../src/errors.js';
import registerPlugin from '../src/index.js';
import { GenioDeskPlatform } from '../src/platform.js';
import { PLATFORM_NAME, PLUGIN_NAME } from '../src/settings.js';
import { allLogOutput, BASE_CONFIG, createApi, createLog, FakePlatformAccessory, FakeTransport, geniodesk, hap } from './helpers.js';

type Accessory = PlatformAccessory<MemoryPresetContext>;

function start(options: { config?: PlatformConfig; cached?: FakePlatformAccessory<MemoryPresetContext>[]; transport?: FakeTransport } = {}) {
  const api = createApi();
  const log = createLog();
  const transport = options.transport ?? new FakeTransport();
  const platform = new GenioDeskPlatform(log, options.config ?? BASE_CONFIG, api, { createTransport: () => transport });
  for (const accessory of options.cached ?? []) {
    platform.configureAccessory(accessory as unknown as PlatformAccessory);
  }
  return { api, log, transport, platform };
}

function cachedAccessory(deskId: string, preset: 1 | 2 | 3 | 4, name = `Cached ${preset}`) {
  const api = createApi();
  const accessory = new FakePlatformAccessory<MemoryPresetContext>(name, presetAccessoryUuid(api, deskId, preset));
  accessory.context = { deskId, preset };
  return accessory;
}

function registered(api: ReturnType<typeof createApi>): Accessory[] {
  return api.registerPlatformAccessories.mock.calls.flatMap((call: unknown[]) => call[2] as Accessory[]);
}

function onCharacteristic(accessory: Accessory | FakePlatformAccessory<MemoryPresetContext>) {
  return (accessory as unknown as FakePlatformAccessory).getService(hap.Service.Switch)!.getCharacteristic(hap.Characteristic.On);
}

describe('GenioDeskPlatform', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('registers the platform under the documented alias', () => {
    const api = createApi();
    registerPlugin(api);
    expect(api.registerPlatform).toHaveBeenCalledWith(PLATFORM_NAME, GenioDeskPlatform);
  });

  it('registers four switches per compatible desk with stable UUIDs and no commands', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('desk2')];
    const { api, platform } = start({ transport, config: { ...BASE_CONFIG, presetNames: { memory1: 'Sitting', memory2: 'Standing' } } });

    api.emit('didFinishLaunching');
    await platform.discover();

    const accessories = registered(api);
    // didFinishLaunching + explicit discover must not register duplicates.
    expect(accessories).toHaveLength(8);
    expect(api.registerPlatformAccessories).toHaveBeenCalledWith(PLUGIN_NAME, PLATFORM_NAME, expect.any(Array));
    expect(accessories.map((a) => a.UUID)).toEqual(
      ['desk1', 'desk2'].flatMap((id) => ([1, 2, 3, 4] as const).map((preset) => presetAccessoryUuid(api, id, preset))),
    );
    expect(accessories.slice(0, 4).map((a) => a.displayName)).toEqual(['Sitting', 'Standing', 'Desk desk1 Memory 3', 'Desk desk1 Memory 4']);
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('switches send the right preset to the right desk', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('desk2')];
    const { api, platform } = start({ transport });
    await platform.discover();

    const target = registered(api).find((a) => a.context.deskId === 'desk2' && a.context.preset === 4)!;
    await onCharacteristic(target).handleSetRequest(true);

    expect(transport.sendCommand).toHaveBeenCalledTimes(1);
    expect(transport.sendCommand).toHaveBeenCalledWith('desk2', { code: 'level', value: 'level_4' });
  });

  it('restores cached accessories without re-registering, moving, or changing UUIDs', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1')];
    const cached = ([1, 2, 3, 4] as const).map((preset) => cachedAccessory('desk1', preset));
    const { api, platform } = start({ transport, cached, config: { ...BASE_CONFIG, presetNames: { memory1: 'Sitting' } } });

    await platform.discover();

    expect(api.registerPlatformAccessories).not.toHaveBeenCalled();
    expect(api.unregisterPlatformAccessories).not.toHaveBeenCalled();
    expect(api.updatePlatformAccessories).toHaveBeenCalledTimes(1);
    expect(cached[0]!.displayName).toBe('Sitting');
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('rejects cached switches before the desk is verified', async () => {
    const cached = cachedAccessory('desk1', 1);
    const { transport } = start({ cached: [cached] });

    await expect(onCharacteristic(cached).handleSetRequest(true)).rejects.toBe(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('removes accessories of desks that disappeared or were excluded', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('desk2')];
    const cached = [cachedAccessory('desk1', 1), cachedAccessory('gone', 1)];
    const { api, platform } = start({
      transport,
      cached,
      config: { ...BASE_CONFIG, devices: [{ id: 'desk2', exclude: true }] },
    });

    await platform.discover();

    const removed = api.unregisterPlatformAccessories.mock.calls.flatMap((call: unknown[]) => call[2] as Accessory[]);
    expect(removed.map((a) => a.context.deskId)).toEqual(['gone']);
    expect(registered(api).every((a) => a.context.deskId === 'desk1')).toBe(true);
  });

  it('removes unrecognized cached accessories', () => {
    const stray = new FakePlatformAccessory('Stray', 'some-uuid');
    const { api } = start({ cached: [stray as unknown as FakePlatformAccessory<MemoryPresetContext>] });
    expect(api.unregisterPlatformAccessories).toHaveBeenCalledWith(PLUGIN_NAME, PLATFORM_NAME, [stray]);
  });

  it('keeps cached accessories and retries discovery when Tuya Cloud is unavailable', async () => {
    vi.useFakeTimers();
    const transport = new FakeTransport();
    transport.listDevices.mockRejectedValueOnce(new CloudUnavailableError('Tuya Cloud request failed: network error'));
    transport.devices = [geniodesk('desk1')];
    const cached = [cachedAccessory('desk1', 1)];
    const { api, log, platform } = start({ transport, cached });

    await platform.discover();
    expect(api.unregisterPlatformAccessories).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('retrying in 30s'));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(transport.listDevices).toHaveBeenCalledTimes(2);
    expect(registered(api)).toHaveLength(3);
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('does not retry after authentication failures and does not log secrets', async () => {
    vi.useFakeTimers();
    const transport = new FakeTransport();
    transport.listDevices.mockRejectedValue(new AuthenticationError('Tuya login failed (code 2401): wrong password'));
    const { log, platform } = start({ transport });

    await platform.discover();
    await vi.advanceTimersByTimeAsync(60 * 60_000);

    expect(transport.listDevices).toHaveBeenCalledTimes(1);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('2401'));
    const output = allLogOutput(log);
    for (const secret of [BASE_CONFIG.accessKey, BASE_CONFIG.password]) {
      expect(output).not.toContain(secret);
    }
  });

  it('stays idle with an invalid configuration and keeps the cache', async () => {
    const cached = cachedAccessory('desk1', 1);
    const { api, log, platform, transport } = start({ config: { platform: PLATFORM_NAME }, cached: [cached] });
    await platform.discover();
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('Invalid configuration'));
    expect(transport.listDevices).not.toHaveBeenCalled();
    expect(api.unregisterPlatformAccessories).not.toHaveBeenCalled();
    await expect(onCharacteristic(cached).handleSetRequest(true)).rejects.toBe(hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
  });

  it('cancels discovery retries on shutdown', async () => {
    vi.useFakeTimers();
    const transport = new FakeTransport();
    transport.listDevices.mockRejectedValue(new CloudUnavailableError('down'));
    const { api, platform } = start({ transport });
    await platform.discover();
    api.emit('shutdown');
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(transport.listDevices).toHaveBeenCalledTimes(1);
  });

  describe('selector display mode', () => {
    const SELECTOR_CONFIG = { ...BASE_CONFIG, display: 'selector', presetNames: { memory1: 'Sitting', memory2: 'Standing' } };

    function published(api: ReturnType<typeof createApi>): FakePlatformAccessory[] {
      return api.publishExternalAccessories.mock.calls.flatMap((call: unknown[]) => call[1] as FakePlatformAccessory[]);
    }

    it('publishes one external selector per desk, once, and no switches', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      const { api, platform } = start({ transport, config: SELECTOR_CONFIG });

      await platform.discover();
      await platform.discover();

      const selectors = published(api);
      expect(selectors).toHaveLength(1);
      expect(api.publishExternalAccessories).toHaveBeenCalledWith(PLUGIN_NAME, expect.any(Array));
      expect(selectors[0]!.category).toBe(hap.Categories.TV_SET_TOP_BOX);
      expect(selectors[0]!.getService(hap.Service.Television)).toBeDefined();
      expect(api.registerPlatformAccessories).not.toHaveBeenCalled();
      expect(transport.sendCommand).not.toHaveBeenCalled();
    });

    it('sends the chosen preset to the desk', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      const { api, platform } = start({ transport, config: SELECTOR_CONFIG });
      await platform.discover();

      const tv = published(api)[0]!.getService(hap.Service.Television)!;
      await tv.getCharacteristic(hap.Characteristic.ActiveIdentifier).handleSetRequest(2);
      expect(transport.sendCommand).toHaveBeenCalledWith('desk1', { code: 'level', value: 'level_2' });
    });

    it('uses the configured icon', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      const { api, platform } = start({ transport, config: { ...SELECTOR_CONFIG, selectorIcon: 'audio-receiver' } });
      await platform.discover();
      expect(published(api)[0]!.category).toBe(hap.Categories.AUDIO_RECEIVER);
    });

    it('adds a Child Lock switch by default and reads its state at startup', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      transport.status.set('desk1', [{ code: 'child_lock', value: true }]);
      const { api, platform } = start({ transport, config: SELECTOR_CONFIG });
      await platform.discover();
      await vi.waitFor(() => expect(transport.getDeviceStatus).toHaveBeenCalledWith('desk1'));

      const lock = published(api)[0]!.getServiceById(hap.Service.Switch, 'child-lock')!;
      await vi.waitFor(() => expect(lock.getCharacteristic(hap.Characteristic.On).value).toBe(true));
      await lock.getCharacteristic(hap.Characteristic.On).handleSetRequest(false);
      expect(transport.sendCommand).toHaveBeenCalledWith('desk1', { code: 'child_lock', value: false });
    });

    it('maps the Child Lock to the power state when configured', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      const { api, platform } = start({ transport, config: { ...SELECTOR_CONFIG, childLockControl: 'power' } });
      await platform.discover();
      const accessory = published(api)[0]!;
      expect(accessory.getServiceById(hap.Service.Switch, 'child-lock')).toBeUndefined();
      await accessory.getService(hap.Service.Television)!.getCharacteristic(hap.Characteristic.Active)
        .handleSetRequest(hap.Characteristic.Active.INACTIVE);
      expect(transport.sendCommand).toHaveBeenCalledWith('desk1', { code: 'child_lock', value: true });
    });

    it('omits the Child Lock switch when disabled in the config', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      const { api, platform } = start({ transport, config: { ...SELECTOR_CONFIG, childLock: false } });
      await platform.discover();
      expect(published(api)[0]!.getServiceById(hap.Service.Switch, 'child-lock')).toBeUndefined();
      expect(transport.getDeviceStatus).not.toHaveBeenCalled();
    });

    it('removes cached switches when switching to the selector', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      const cached = ([1, 2, 3, 4] as const).map((preset) => cachedAccessory('desk1', preset));
      const { api, platform, log } = start({ transport, config: SELECTOR_CONFIG, cached });
      await platform.discover();

      const removed = api.unregisterPlatformAccessories.mock.calls.flatMap((call: unknown[]) => call[2] as unknown[]);
      expect(removed).toHaveLength(4);
      expect(log.info).toHaveBeenCalledWith(expect.stringContaining('replaced by the preset selector'));
    });
  });
});
