import { describe, expect, it } from 'vitest';

import { DeskBusyError, DeskNotReadyError, DeviceOfflineError } from '../errors.js';
import { GenioDeskService, hasChildLockSchema, hasMemorySchema, presetCommand, resolvePresetNames } from './geniodesk.js';
import { deferred, FakeTransport, GENIODESK_FUNCTIONS, geniodesk } from '../test-helpers.js';

const NO_OPTIONS = { presetNames: {}, devices: [] };

describe('memory preset mapping', () => {
  it.each([
    [1, 'level_1'],
    [2, 'level_2'],
    [3, 'level_3'],
    [4, 'level_4'],
  ] as const)('maps memory %i to %s', (preset, value) => {
    expect(presetCommand(preset)).toEqual({ code: 'level', value });
  });

  it('resolves preset names with per-device overrides, global defaults and fallbacks', () => {
    expect(resolvePresetNames('Office', { 1: 'Sitting', 2: 'Standing' }, { 2: 'Tall' })).toEqual({
      1: 'Sitting',
      2: 'Tall',
      3: 'Office Memory 3',
      4: 'Office Memory 4',
    });
  });
});

describe('compatible device identification', () => {
  it('accepts the community-reported GenioDesk PRO Smart schema', () => {
    expect(hasMemorySchema(GENIODESK_FUNCTIONS)).toBe(true);
  });

  it.each([
    ['missing level DP', GENIODESK_FUNCTIONS.filter((fn) => fn.code !== 'level')],
    ['wrong type', [{ code: 'level', type: 'Integer', values: { min: 1, max: 4 } }]],
    ['incomplete range', [{ code: 'level', type: 'Enum', values: { range: ['level_1', 'level_2'] } }]],
    ['malformed values', [{ code: 'level', type: 'Enum', values: {} }]],
  ])('rejects %s', (_label, functions) => {
    expect(hasMemorySchema(functions)).toBe(false);
  });

  it('discovers verified desks and ignores other device categories without fetching their schema', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('plug1', { category: 'cz', productId: 'xyz' })];
    const service = new GenioDeskService(transport);

    const result = await service.discover(NO_OPTIONS);

    expect(result.desks.map((desk) => desk.id)).toEqual(['desk1']);
    expect(result.desks[0]).toMatchObject({ model: 'PRO Smart', name: 'Desk desk1' });
    expect(result.skipped).toEqual([]);
    expect(transport.getDeviceFunctions).toHaveBeenCalledTimes(1);
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('skips desks with an unverified product ID unless explicitly opted in', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('other', { productId: 'unknownproduct' })];
    const service = new GenioDeskService(transport);

    const skipped = await service.discover(NO_OPTIONS);
    expect(skipped.desks).toEqual([]);
    expect(skipped.skipped[0]?.reason).toMatch(/unverified product/);
    expect(transport.getDeviceFunctions).not.toHaveBeenCalled();

    const optedIn = await service.discover({ presetNames: {}, devices: [{ id: 'other', presetNames: {}, exclude: false }] });
    expect(optedIn.desks[0]?.model).toBe('Smart Desk (unverified)');
  });

  it('skips verified products whose schema does not match', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1')];
    transport.functions.set('desk1', []);
    const result = await new GenioDeskService(transport).discover(NO_OPTIONS);
    expect(result.desks).toEqual([]);
    expect(result.skipped[0]?.reason).toMatch(/memory preset/);
  });

  it('honours exclusions and custom names for multiple desks', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('desk2'), geniodesk('desk3')];
    const result = await new GenioDeskService(transport).discover({
      presetNames: { 1: 'Sitting' },
      devices: [
        { id: 'desk2', name: 'Office', presetNames: { 1: 'Office Sitting' }, exclude: false },
        { id: 'desk3', presetNames: {}, exclude: true },
      ],
    });
    expect(result.desks.map((desk) => [desk.id, desk.name, desk.presetNames[1]])).toEqual([
      ['desk1', 'Desk desk1', 'Sitting'],
      ['desk2', 'Office', 'Office Sitting'],
    ]);
    expect(result.skipped.map((device) => device.id)).toEqual(['desk3']);
  });
});

describe('configured devices', () => {
  it('reports configured devices that are missing from the account', async () => {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1')];
    const result = await new GenioDeskService(transport).discover({
      presetNames: {},
      devices: [
        { id: 'missing', presetNames: {}, exclude: false },
        { id: 'gone', presetNames: {}, exclude: true },
      ],
    });
    expect(result.skipped).toEqual([{ id: 'missing', name: 'missing', reason: 'not found in the linked Tuya account' }]);
  });
});

describe('preset activation', () => {
  async function ready(): Promise<{ transport: FakeTransport; service: GenioDeskService }> {
    const transport = new FakeTransport();
    transport.devices = [geniodesk('desk1'), geniodesk('desk2')];
    const service = new GenioDeskService(transport);
    await service.discover(NO_OPTIONS);
    return { transport, service };
  }

  it('sends exactly one command for the selected preset', async () => {
    const { transport, service } = await ready();
    await service.activatePreset('desk1', 3);
    expect(transport.sendCommand).toHaveBeenCalledTimes(1);
    expect(transport.sendCommand).toHaveBeenCalledWith('desk1', { code: 'level', value: 'level_3' });
  });

  it('refuses to move a desk that has not been verified', async () => {
    const transport = new FakeTransport();
    const service = new GenioDeskService(transport);
    await expect(service.activatePreset('desk1', 1)).rejects.toBeInstanceOf(DeskNotReadyError);
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('propagates failures without retrying and releases the lock', async () => {
    const { transport, service } = await ready();
    transport.sendCommand.mockRejectedValueOnce(new DeviceOfflineError('offline'));
    await expect(service.activatePreset('desk1', 1)).rejects.toBeInstanceOf(DeviceOfflineError);
    expect(transport.sendCommand).toHaveBeenCalledTimes(1);
    expect(service.isBusy('desk1')).toBe(false);
    await service.activatePreset('desk1', 1);
    expect(transport.sendCommand).toHaveBeenCalledTimes(2);
  });

  it('rejects (does not queue) overlapping commands for the same desk', async () => {
    const { transport, service } = await ready();
    const pending = deferred();
    transport.sendCommand.mockImplementationOnce(() => pending.promise);

    const first = service.activatePreset('desk1', 1);
    await expect(service.activatePreset('desk1', 2)).rejects.toBeInstanceOf(DeskBusyError);
    pending.resolve();
    await first;

    expect(transport.sendCommand).toHaveBeenCalledTimes(1);
    expect(transport.sendCommand).toHaveBeenCalledWith('desk1', { code: 'level', value: 'level_1' });
  });

  it('allows concurrent commands for different desks', async () => {
    const { transport, service } = await ready();
    await Promise.all([service.activatePreset('desk1', 1), service.activatePreset('desk2', 2)]);
    expect(transport.sendCommand).toHaveBeenCalledTimes(2);
  });

  it('supports repeated activation of the same preset', async () => {
    const { transport, service } = await ready();
    await service.activatePreset('desk1', 2);
    await service.activatePreset('desk1', 2);
    expect(transport.sendCommand).toHaveBeenCalledTimes(2);
  });
});

describe('Child Lock', () => {
  async function discovered(transport = new FakeTransport()) {
    transport.devices = transport.devices.length ? transport.devices : [geniodesk('desk1')];
    const service = new GenioDeskService(transport);
    const result = await service.discover(NO_OPTIONS);
    return { transport, service, result };
  }

  it('detects the child_lock data point during discovery', async () => {
    const { result } = await discovered();
    expect(result.desks[0]!.hasChildLock).toBe(true);
    expect(hasChildLockSchema(GENIODESK_FUNCTIONS.filter((fn) => fn.code !== 'child_lock'))).toBe(false);
  });

  it('reads the state from the device status', async () => {
    const transport = new FakeTransport();
    transport.status.set('desk1', [
      { code: 'level', value: 'level_1' },
      { code: 'child_lock', value: true },
    ]);
    const { service } = await discovered(transport);
    await expect(service.readChildLock('desk1')).resolves.toBe(true);
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  it('fails when the status has no boolean child_lock', async () => {
    const transport = new FakeTransport();
    transport.status.set('desk1', [{ code: 'level', value: 'level_1' }]);
    const { service } = await discovered(transport);
    await expect(service.readChildLock('desk1')).rejects.toThrow('Child Lock');
  });

  it('sends exactly one child_lock command', async () => {
    const { service, transport } = await discovered();
    await service.setChildLock('desk1', true);
    expect(transport.sendCommand).toHaveBeenCalledTimes(1);
    expect(transport.sendCommand).toHaveBeenCalledWith('desk1', { code: 'child_lock', value: true });
  });

  it('rejects overlapping commands without blocking presets', async () => {
    const pending = deferred();
    const transport = new FakeTransport();
    const { service } = await discovered(transport);
    transport.sendCommand.mockImplementationOnce(() => pending.promise);
    const first = service.setChildLock('desk1', true);
    await expect(service.setChildLock('desk1', false)).rejects.toBeInstanceOf(DeskBusyError);
    await expect(service.activatePreset('desk1', 1)).resolves.toBeUndefined();
    pending.resolve();
    await first;
  });

  it('refuses desks without the data point or not yet discovered', async () => {
    const transport = new FakeTransport();
    transport.functions.set(
      'desk1',
      GENIODESK_FUNCTIONS.filter((fn) => fn.code !== 'child_lock'),
    );
    const { service } = await discovered(transport);
    await expect(service.setChildLock('desk1', true)).rejects.toBeInstanceOf(DeskNotReadyError);
    await expect(service.readChildLock('other')).rejects.toBeInstanceOf(DeskNotReadyError);
    expect(transport.sendCommand).not.toHaveBeenCalled();
  });

  describe('desk lookup', () => {
    it('returns discovered desks only', async () => {
      const transport = new FakeTransport();
      transport.devices = [geniodesk('desk1')];
      const service = new GenioDeskService(transport);
      expect(service.getDesk('desk1')).toBeUndefined();
      await service.discover(NO_OPTIONS);
      expect(service.getDesk('desk1')).toMatchObject({ id: 'desk1', model: 'PRO Smart' });
      expect(service.getDesk('other')).toBeUndefined();
    });
  });
});
