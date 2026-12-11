import type { PlatformAccessory, PlatformConfig } from 'homebridge';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthenticationError, CloudUnavailableError } from './errors.js';
import registerPlugin from './index.js';
import { TuyaCloudTransport } from './adapters/tuya.js';
import { GenioDeskPlatform } from './platform.js';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings.js';
import {
  allLogOutput,
  BASE_CONFIG,
  createApi,
  createLog,
  FakePlatformAccessory,
  FakeTransport,
  GENIODESK_FUNCTIONS,
  geniodesk,
  hap,
} from './test-helpers.js';

const CONFIG: PlatformConfig = { ...BASE_CONFIG, presetNames: { memory1: 'Sitting', memory2: 'Standing' } };

function start(options: { config?: PlatformConfig; cached?: FakePlatformAccessory[]; transport?: FakeTransport } = {}) {
  const api = createApi();
  const log = createLog();
  const transport = options.transport ?? new FakeTransport();
  const platform = new GenioDeskPlatform(log, options.config ?? CONFIG, api, { createTransport: () => transport });
  for (const accessory of options.cached ?? []) {
    platform.configureAccessory(accessory as unknown as PlatformAccessory);
  }
  return { api, log, transport, platform };
}

function published(api: ReturnType<typeof createApi>): FakePlatformAccessory[] {
  return api.publishExternalAccessories.mock.calls.flatMap((call: unknown[]) => call[1] as FakePlatformAccessory[]);
}

function television(accessory: FakePlatformAccessory) {
  return accessory.getService(hap.Service.Television)!;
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

  it('publishes one external selector per desk, once, without sending commands', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('desk2')];
    const { api, platform } = start({ transport });

    api.emit('didFinishLaunching');
    await platform.discover();
    await platform.discover();

    const selectors = published(api);
    expect(selectors).toHaveLength(2);
    expect(api.publishExternalAccessories).toHaveBeenCalledWith(PLUGIN_NAME, expect.any(Array));
    expect(selectors[0]!.category).toBe(hap.Categories.TV_SET_TOP_BOX);
    const inputs = selectors[0]!.services.filter((service) => service.UUID === hap.Service.InputSource.UUID);
    expect(inputs.map((input) => input.getCharacteristic(hap.Characteristic.ConfiguredName).value)).toEqual([
      'Sitting',
      'Standing',
      'Desk desk1 Memory 3',
      'Desk desk1 Memory 4',
    ]);
    expect(api.registerPlatformAccessories).not.toHaveBeenCalled();
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('sends the chosen preset to the right desk', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('desk2')];
    const { api, platform } = start({ transport });
    await platform.discover();

    await television(published(api)[1]!).getCharacteristic(hap.Characteristic.ActiveIdentifier).handleSetRequest(4);
    expect(transport.sendCommand).toHaveBeenCalledTimes(1);
    expect(transport.sendCommand).toHaveBeenCalledWith('desk2', { code: 'level', value: 'level_4' });
  });

  it('uses the configured icon', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1')];
    const { api, platform } = start({ transport, config: { ...CONFIG, selectorIcon: 'audio-receiver' } });
    await platform.discover();
    expect(published(api)[0]!.category).toBe(hap.Categories.AUDIO_RECEIVER);
  });

  it('uses the power state as the Child Lock and reads it at startup', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1')];
    transport.status.set('desk1', [{ code: 'child_lock', value: true }]);
    const { api, platform } = start({ transport });
    await platform.discover();

    const active = television(published(api)[0]!).getCharacteristic(hap.Characteristic.Active);
    await vi.waitFor(() => expect(active.value).toBe(hap.Characteristic.Active.INACTIVE));
    expect(published(api)[0]!.getService(hap.Service.Switch)).toBeUndefined();

    await active.handleSetRequest(hap.Characteristic.Active.ACTIVE);
    expect(transport.sendCommand).toHaveBeenCalledWith('desk1', { code: 'child_lock', value: false });
  });

  it('keeps power cosmetic on desks without the child_lock data point', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1')];
    transport.functions.set(
      'desk1',
      GENIODESK_FUNCTIONS.filter((fn) => fn.code !== 'child_lock'),
    );
    const { api, platform } = start({ transport });
    await platform.discover();

    const active = television(published(api)[0]!).getCharacteristic(hap.Characteristic.Active);
    await active.handleSetRequest(hap.Characteristic.Active.INACTIVE);
    expect(transport.getDeviceStatus).not.toHaveBeenCalled();
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('removes cached switches from earlier versions', () => {
    const legacy = [new FakePlatformAccessory('GenioDesk Memory 1', 'uuid-1'), new FakePlatformAccessory('GenioDesk Memory 2', 'uuid-2')];
    const { api, log } = start({ cached: legacy });
    expect(api.unregisterPlatformAccessories).toHaveBeenCalledWith(PLUGIN_NAME, PLATFORM_NAME, [legacy[0]]);
    expect(api.unregisterPlatformAccessories).toHaveBeenCalledWith(PLUGIN_NAME, PLATFORM_NAME, [legacy[1]]);
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('replaced by the preset selector'));
  });

  it('ignores options from earlier versions', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1')];
    const { api, log, platform } = start({ transport, config: { ...CONFIG, display: 'switches', childLockControl: 'switch' } });
    await platform.discover();
    expect(log.error).not.toHaveBeenCalled();
    expect(published(api)).toHaveLength(1);
  });

  it('retries discovery when Tuya Cloud is unavailable', async () => {
    vi.useFakeTimers();
    const transport = new FakeTransport();
    transport.listDevices.mockRejectedValueOnce(new CloudUnavailableError('Tuya Cloud request failed: network error'));
    transport.devices = [geniodesk('desk1')];
    const { api, log, platform } = start({ transport });

    await platform.discover();
    expect(published(api)).toHaveLength(0);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Retrying in 30s'));

    await vi.advanceTimersByTimeAsync(30_000);
    expect(transport.listDevices).toHaveBeenCalledTimes(2);
    expect(published(api)).toHaveLength(1);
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

  it('stays idle with an invalid configuration', async () => {
    const { api, log, platform, transport } = start({ config: { platform: PLATFORM_NAME } });
    await platform.discover();
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('Invalid configuration'));
    expect(transport.listDevices).not.toHaveBeenCalled();
    expect(published(api)).toHaveLength(0);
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

  it('rethrows unexpected configuration errors', () => {
    expect(() => new GenioDeskPlatform(createLog(), null as unknown as PlatformConfig, createApi())).toThrow(TypeError);
  });

  it('creates the Tuya Cloud transport by default and routes its debug output to the log', () => {
    const create = vi.spyOn(TuyaCloudTransport, 'create');
    const log = createLog();
    new GenioDeskPlatform(log, CONFIG, createApi());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ username: BASE_CONFIG.username }), expect.any(Object));
    const options = create.mock.calls[0]![1]!;
    options.debug?.('GET /v1.0/x');
    expect(log.debug).toHaveBeenCalledWith('GET /v1.0/x');
  });

  it('explains skipped devices and warns when no desk is found', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('other', { productId: 'unknown-product' })];
    const { api, log, platform } = start({ transport });
    await platform.discover();
    expect(log.info).toHaveBeenCalledWith(expect.stringContaining('Skipping "Desk other" (other): unverified product ID'));
    expect(log.warn).toHaveBeenCalledWith('No compatible GenioDesk found in the linked Tuya account.');
    expect(published(api)).toHaveLength(0);
  });

  it('logs unexpected discovery errors generically and retries', async () => {
    vi.useFakeTimers();
    const transport = new FakeTransport();
    transport.listDevices.mockRejectedValueOnce(new Error(`boom ${String(BASE_CONFIG.password)}`));
    const { log, platform } = start({ transport });
    await platform.discover();
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Unexpected error during discovery.'));
    expect(log.debug).toHaveBeenCalledWith(expect.stringContaining('boom'));
    expect(allLogOutput(log)).not.toContain(String(BASE_CONFIG.password));
  });
});
