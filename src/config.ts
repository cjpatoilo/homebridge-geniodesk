import type { PlatformConfig } from 'homebridge';

import { PRESET_NUMBERS } from './constants.js';
import type { ChildLockControl, DeviceConfig, DisplayMode, GenioDeskConfig, PresetNumber, SelectorIcon, TuyaEndpoint } from './types.js';

export const TUYA_ENDPOINTS: readonly TuyaEndpoint[] = [
  'https://openapi.tuyaus.com',
  'https://openapi-ueaz.tuyaus.com',
  'https://openapi.tuyaeu.com',
  'https://openapi-weaz.tuyaeu.com',
  'https://openapi.tuyacn.com',
  'https://openapi.tuyain.com',
];

/*
 * Country calling code -> data center mapping. Data adapted from
 * @homebridge-plugins/homebridge-tuya (MIT), src/core/TuyaOpenAPI.ts.
 * Unknown codes fall back to the Americas data center, like upstream.
 * Login also follows the `platform_url` returned by Tuya, so this is only the
 * starting point.
 */
const CHINA = [86];
const INDIA = [91];
const EUROPE = [
  7, 20, 27, 30, 31, 32, 33, 34, 36, 39, 40, 41, 43, 44, 45, 46, 47, 48, 49, 61, 65, 90, 92, 93, 94, 212, 213, 216, 218, 220, 221,
  222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 240, 241, 242, 243, 244, 248, 250, 251, 252,
  253, 254, 255, 256, 257, 258, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 291, 297, 298, 299, 350, 351, 352, 353, 354, 355,
  356, 357, 358, 359, 370, 371, 372, 373, 374, 375, 376, 377, 378, 379, 380, 381, 382, 385, 386, 387, 389, 420, 421, 423, 501, 503,
  504, 505, 506, 507, 508, 509, 590, 592, 596, 673, 676, 679, 680, 681, 685, 687, 688, 689, 691, 692, 855, 856, 880, 960, 961, 962,
  964, 965, 966, 967, 968, 971, 972, 973, 974, 975, 976, 977, 992, 993, 994, 995, 996, 998, 1242, 1246, 1264, 1268, 1284, 1340,
  1345, 1441, 1473, 1649, 1664, 1670, 1671, 1684, 1758, 1767, 1784, 1868, 1869, 1876,
];

export function defaultEndpoint(countryCode: number): TuyaEndpoint {
  if (CHINA.includes(countryCode)) {
    return 'https://openapi.tuyacn.com';
  }
  if (INDIA.includes(countryCode)) {
    return 'https://openapi.tuyain.com';
  }
  if (EUROPE.includes(countryCode)) {
    return 'https://openapi.tuyaeu.com';
  }
  return 'https://openapi.tuyaus.com';
}

export const DISPLAY_MODES: readonly DisplayMode[] = ['switches', 'selector'];
export const SELECTOR_ICONS: readonly SelectorIcon[] = ['set-top-box', 'audio-receiver', 'streaming-stick', 'speaker', 'television'];

export const CHILD_LOCK_CONTROLS: readonly ChildLockControl[] = ['switch', 'power'];

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function requiredString(config: PlatformConfig, key: string): string {
  const value: unknown = config[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError(`"${key}" is required.`);
  }
  return value.trim();
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function parsePresetNames(value: unknown): Partial<Record<PresetNumber, string>> {
  const names: Partial<Record<PresetNumber, string>> = {};
  if (value === null || typeof value !== 'object') {
    return names;
  }
  const record = value as Record<string, unknown>;
  for (const preset of PRESET_NUMBERS) {
    const name = optionalString(record[`memory${preset}`]);
    if (name) {
      names[preset] = name;
    }
  }
  return names;
}

function parseDevices(value: unknown): DeviceConfig[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new ConfigError('"devices" must be an array.');
  }
  const seen = new Set<string>();
  const devices: DeviceConfig[] = [];
  for (const entry of value as unknown[]) {
    const record = (entry ?? {}) as Record<string, unknown>;
    const id = optionalString(record.id);
    if (!id) {
      throw new ConfigError('Every entry in "devices" needs an "id".');
    }
    if (seen.has(id)) {
      throw new ConfigError(`Device "${id}" is listed more than once in "devices".`);
    }
    seen.add(id);
    devices.push({
      id,
      name: optionalString(record.name),
      presetNames: parsePresetNames(record.presetNames),
      exclude: record.exclude === true,
    });
  }
  return devices;
}

/** Validates the raw Homebridge platform config. Throws `ConfigError` with a user-facing message. */
export function parseConfig(config: PlatformConfig): GenioDeskConfig {
  const accessId = requiredString(config, 'accessId');
  const accessKey = requiredString(config, 'accessKey');
  const username = requiredString(config, 'username');
  const password = requiredString(config, 'password');

  const countryCode = Number(config.countryCode);
  if (!Number.isInteger(countryCode) || countryCode <= 0) {
    throw new ConfigError('"countryCode" must be your country calling code, e.g. 55 for Brazil or 1 for the USA.');
  }

  const rawEndpoint = optionalString(config.endpoint);
  let endpoint: TuyaEndpoint;
  if (rawEndpoint) {
    const match = TUYA_ENDPOINTS.find((candidate) => candidate === rawEndpoint.replace(/\/+$/, ''));
    if (!match) {
      throw new ConfigError(`"endpoint" must be one of: ${TUYA_ENDPOINTS.join(', ')}.`);
    }
    endpoint = match;
  } else {
    endpoint = defaultEndpoint(countryCode);
  }

  const display = optionalString(config.display) ?? 'switches';
  if (!DISPLAY_MODES.includes(display as DisplayMode)) {
    throw new ConfigError(`"display" must be one of: ${DISPLAY_MODES.join(', ')}.`);
  }
  const selectorIcon = optionalString(config.selectorIcon) ?? 'set-top-box';
  if (!SELECTOR_ICONS.includes(selectorIcon as SelectorIcon)) {
    throw new ConfigError(`"selectorIcon" must be one of: ${SELECTOR_ICONS.join(', ')}.`);
  }

  const childLockControl = optionalString(config.childLockControl) ?? 'switch';
  if (!CHILD_LOCK_CONTROLS.includes(childLockControl as ChildLockControl)) {
    throw new ConfigError(`"childLockControl" must be one of: ${CHILD_LOCK_CONTROLS.join(', ')}.`);
  }

  return {
    name: optionalString(config.name) ?? 'GenioDesk',
    display: display as DisplayMode,
    selectorIcon: selectorIcon as SelectorIcon,
    childLock: config.childLock !== false,
    childLockControl: childLockControl as ChildLockControl,
    credentials: {
      accessId,
      accessKey,
      countryCode,
      username,
      password,
      appSchema: optionalString(config.appSchema) ?? 'smartlife',
      endpoint,
    },
    presetNames: parsePresetNames(config.presetNames),
    devices: parseDevices(config.devices),
  };
}
