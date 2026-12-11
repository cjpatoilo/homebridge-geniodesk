import { describe, expect, it } from 'vitest';

import { ConfigError, defaultEndpoint, parseConfig } from './config.js';
import { BASE_CONFIG } from './test-helpers.js';

describe('parseConfig', () => {
  it('accepts the minimal configuration with sensible defaults', () => {
    const config = parseConfig(BASE_CONFIG);
    expect(config.name).toBe('GenioDesk');
    expect(config.credentials).toMatchObject({
      countryCode: 55,
      appSchema: 'smartlife',
      endpoint: 'https://openapi.tuyaus.com',
    });
    expect(config.devices).toEqual([]);
    expect(config.presetNames).toEqual({});
  });

  it.each(['accessId', 'accessKey', 'username', 'password'])('requires %s', (key) => {
    expect(() => parseConfig({ ...BASE_CONFIG, [key]: '' })).toThrow(ConfigError);
  });

  it('rejects an invalid country code', () => {
    expect(() => parseConfig({ ...BASE_CONFIG, countryCode: 'abc' })).toThrow(/countryCode/);
  });

  it('accepts a known endpoint and rejects arbitrary hosts', () => {
    expect(parseConfig({ ...BASE_CONFIG, endpoint: 'https://openapi.tuyaeu.com/' }).credentials.endpoint).toBe(
      'https://openapi.tuyaeu.com',
    );
    expect(() => parseConfig({ ...BASE_CONFIG, endpoint: 'https://evil.example.com' })).toThrow(/endpoint/);
  });

  it('parses preset names and device entries', () => {
    const config = parseConfig({
      ...BASE_CONFIG,
      presetNames: { memory1: 'Sitting', memory2: ' Standing ', memory3: '' },
      devices: [
        { id: 'abc123', name: 'Office', presetNames: { memory4: 'Tall' } },
        { id: 'def456', exclude: true },
      ],
    });
    expect(config.presetNames).toEqual({ 1: 'Sitting', 2: 'Standing' });
    expect(config.devices).toEqual([
      { id: 'abc123', name: 'Office', presetNames: { 4: 'Tall' }, exclude: false },
      { id: 'def456', name: undefined, presetNames: {}, exclude: true },
    ]);
  });

  it('rejects duplicate or missing device IDs', () => {
    expect(() => parseConfig({ ...BASE_CONFIG, devices: [{ id: 'a' }, { id: 'a' }] })).toThrow(/more than once/);
    expect(() => parseConfig({ ...BASE_CONFIG, devices: [{ name: 'x' }] })).toThrow(/id/);
    expect(() => parseConfig({ ...BASE_CONFIG, devices: [{ exclude: true }] })).toThrow(/id/);
    expect(() => parseConfig({ ...BASE_CONFIG, devices: [{ presetNames: { memory1: 'Sitting' } }] })).toThrow(/id/);
  });
});

describe('defaultEndpoint', () => {
  it.each([
    [55, 'https://openapi.tuyaus.com'],
    [1, 'https://openapi.tuyaus.com'],
    [351, 'https://openapi.tuyaeu.com'],
    [49, 'https://openapi.tuyaeu.com'],
    [86, 'https://openapi.tuyacn.com'],
    [91, 'https://openapi.tuyain.com'],
    [99999, 'https://openapi.tuyaus.com'],
  ])('maps country code %i to %s', (code, endpoint) => {
    expect(defaultEndpoint(code)).toBe(endpoint);
  });

  it('defaults to a set-top-box selector icon and accepts the others', () => {
    expect(parseConfig(BASE_CONFIG).selectorIcon).toBe('set-top-box');
    expect(parseConfig({ ...BASE_CONFIG, selectorIcon: 'speaker' }).selectorIcon).toBe('speaker');
  });

  it('rejects unknown icons and ignores options from earlier versions', () => {
    expect(() => parseConfig({ ...BASE_CONFIG, selectorIcon: 'desk' })).toThrow(ConfigError);
    expect(() => parseConfig({ ...BASE_CONFIG, display: 'switches', childLockControl: 'switch' })).not.toThrow();
  });

  it('enables Child Lock unless set to false', () => {
    expect(parseConfig(BASE_CONFIG).childLock).toBe(true);
    expect(parseConfig({ ...BASE_CONFIG, childLock: false }).childLock).toBe(false);
  });

  it('ignores empty placeholder rows saved by the Homebridge UI', () => {
    const config = parseConfig({
      ...BASE_CONFIG,
      devices: [{ exclude: false }, {}, null, { presetNames: {} }, { name: ' ', presetNames: { memory1: '' } }, { id: 'abc123' }],
    });
    expect(config.devices).toEqual([{ id: 'abc123', name: undefined, presetNames: {}, exclude: false }]);
  });

  it('rejects devices that are not an array and defaults the platform name', () => {
    expect(() => parseConfig({ ...BASE_CONFIG, devices: { id: 'abc' } })).toThrow(/must be an array/);
    expect(parseConfig({ ...BASE_CONFIG, name: undefined }).name).toBe('GenioDesk');
  });
});
