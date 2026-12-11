import { describe, expect, it, vi } from 'vitest';

import type { TuyaApi } from './tuya.js';
import { TuyaCloudTransport } from './tuya.js';
import { TuyaOpenApiClient } from './tuya-client.js';
import { TuyaApiError } from '../errors.js';

function fakeApi(routes: Record<string, unknown>, commandResult: unknown = true) {
  const api = {
    userId: vi.fn(async () => 'uid-1'),
    get: vi.fn(async (path: string) => {
      if (!(path in routes)) {
        throw new Error(`unexpected GET ${path}`);
      }
      return routes[path];
    }),
    request: vi.fn(async () => commandResult),
  };
  return api as typeof api & TuyaApi;
}

describe('TuyaCloudTransport', () => {
  it('lists devices across homes and de-duplicates shared devices', async () => {
    const api = fakeApi({
      '/v1.0/users/uid-1/homes': [{ home_id: 1 }, { home_id: 2 }],
      '/v1.0/homes/1/devices': [
        {
          id: 'desk1',
          name: 'Desk',
          category: 'sjz',
          product_id: 'ftbc8rp8ipksdfpv',
          product_name: 'geniodesk',
          online: true,
          local_key: 'secret',
        },
      ],
      '/v1.0/homes/2/devices': [
        { id: 'desk1', name: 'Desk (shared)', category: 'sjz', product_id: 'ftbc8rp8ipksdfpv', online: true },
        { id: 'plug1', name: ' ', category: 'cz', product_id: 'p', online: false },
      ],
    });
    const devices = await new TuyaCloudTransport(api).listDevices();
    expect(devices).toEqual([
      { id: 'desk1', name: 'Desk', category: 'sjz', productId: 'ftbc8rp8ipksdfpv', productName: 'geniodesk', online: true },
      { id: 'plug1', name: 'plug1', category: 'cz', productId: 'p', productName: undefined, online: false },
    ]);
    // Local keys are never carried into the domain model.
    expect(JSON.stringify(devices)).not.toContain('secret');
  });

  it('handles accounts without homes', async () => {
    const api = fakeApi({ '/v1.0/users/uid-1/homes': [] });
    await expect(new TuyaCloudTransport(api).listDevices()).resolves.toEqual([]);
  });

  it('parses device functions, tolerating malformed values', async () => {
    const api = fakeApi({
      '/v1.0/devices/desk1/specifications': {
        category: 'sjz',
        functions: [
          { code: 'level', type: 'Enum', values: '{"range":["level_1","level_2","level_3","level_4"]}' },
          { code: 'broken', type: 'Enum', values: '{not json' },
        ],
        status: [],
      },
    });
    await expect(new TuyaCloudTransport(api).getDeviceFunctions('desk1')).resolves.toEqual([
      { code: 'level', type: 'Enum', values: { range: ['level_1', 'level_2', 'level_3', 'level_4'] } },
      { code: 'broken', type: 'Enum', values: {} },
    ]);
  });

  it('sends a single non-idempotent command', async () => {
    const api = fakeApi({});
    await new TuyaCloudTransport(api).sendCommand('desk1', { code: 'level', value: 'level_2' });
    expect(api.request).toHaveBeenCalledTimes(1);
    expect(api.request).toHaveBeenCalledWith('POST', '/v1.0/devices/desk1/commands', {
      body: { commands: [{ code: 'level', value: 'level_2' }] },
      idempotent: false,
    });
  });

  it('treats a non-true command result as a failure', async () => {
    const api = fakeApi({}, false);
    await expect(new TuyaCloudTransport(api).sendCommand('desk1', { code: 'level', value: 'level_1' })).rejects.toBeInstanceOf(
      TuyaApiError,
    );
  });

  it('rejects device IDs that could alter the request path', async () => {
    const api = fakeApi({});
    const transport = new TuyaCloudTransport(api);
    await expect(transport.sendCommand('../users/x', { code: 'level', value: 'level_1' })).rejects.toBeInstanceOf(TuyaApiError);
    await expect(transport.getDeviceFunctions('a/b')).rejects.toBeInstanceOf(TuyaApiError);
    expect(api.request).not.toHaveBeenCalled();
  });

  it('reads the device status', async () => {
    const api = fakeApi({
      '/v1.0/devices/desk1/status': [{ code: 'child_lock', value: true }, { value: 'no code' }, { code: 'level', value: 'level_2' }],
    });
    await expect(new TuyaCloudTransport(api).getDeviceStatus('desk1')).resolves.toEqual([
      { code: 'child_lock', value: true },
      { code: 'level', value: 'level_2' },
    ]);
  });

  it('rejects invalid device IDs before reading status', async () => {
    const api = fakeApi({});
    await expect(new TuyaCloudTransport(api).getDeviceStatus('a/b')).rejects.toBeInstanceOf(TuyaApiError);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('creates a transport backed by the Tuya OpenAPI client', () => {
    const transport = TuyaCloudTransport.create({
      accessId: 'id',
      accessKey: 'key',
      countryCode: 55,
      username: 'user',
      password: 'pass',
      appSchema: 'smartlife',
      endpoint: 'https://openapi.tuyaus.com',
    });
    expect(transport).toBeInstanceOf(TuyaCloudTransport);
    expect((transport as unknown as { api: unknown }).api).toBeInstanceOf(TuyaOpenApiClient);
  });

  it('tolerates empty responses and missing device fields', async () => {
    const api = fakeApi({
      '/v1.0/users/uid-1/homes': undefined,
      '/v1.0/devices/desk1/specifications': undefined,
      '/v1.0/devices/desk1/status': undefined,
    });
    const transport = new TuyaCloudTransport(api);
    await expect(transport.listDevices()).resolves.toEqual([]);
    await expect(transport.getDeviceFunctions('desk1')).resolves.toEqual([]);
    await expect(transport.getDeviceStatus('desk1')).resolves.toEqual([]);

    const sparse = fakeApi({
      '/v1.0/users/uid-1/homes': [{ home_id: 1 }, { home_id: 2 }],
      '/v1.0/homes/1/devices': undefined,
      '/v1.0/homes/2/devices': [{ id: 'd1' }],
    });
    await expect(new TuyaCloudTransport(sparse).listDevices()).resolves.toEqual([
      { id: 'd1', name: 'd1', category: '', productId: '', productName: undefined, online: false },
    ]);
  });

  it('treats missing or non-object function values as empty', async () => {
    const api = fakeApi({
      '/v1.0/devices/desk1/specifications': {
        functions: [
          { code: 'a', type: 'Boolean' },
          { code: 'b', type: 'Enum', values: '[1,2]' },
          { code: 'c', type: 'Enum', values: 'null' },
        ],
      },
    });
    await expect(new TuyaCloudTransport(api).getDeviceFunctions('desk1')).resolves.toEqual([
      { code: 'a', type: 'Boolean', values: {} },
      { code: 'b', type: 'Enum', values: {} },
      { code: 'c', type: 'Enum', values: {} },
    ]);
  });
});
