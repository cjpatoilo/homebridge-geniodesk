import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { PLATFORM_NAME, PLUGIN_NAME } from '../src/settings.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const schema = JSON.parse(readFileSync(new URL('../config.schema.json', import.meta.url), 'utf8')) as {
  pluginAlias: string;
  pluginType: string;
  schema: { required: string[]; properties: Record<string, unknown> };
};

describe('package metadata', () => {
  it('matches Homebridge discovery requirements', () => {
    expect(pkg.name).toBe(PLUGIN_NAME);
    expect(pkg.keywords).toContain('homebridge-plugin');
    expect(pkg.engines).toMatchObject({ homebridge: expect.any(String), node: expect.any(String) });
    expect(pkg.dependencies ?? {}).toEqual({});
  });

  it('uses the platform alias in config.schema.json', () => {
    expect(schema.pluginAlias).toBe(PLATFORM_NAME);
    expect(schema.pluginType).toBe('platform');
  });

  it('keeps required fields minimal', () => {
    expect(schema.schema.required.sort()).toEqual(['accessId', 'accessKey', 'countryCode', 'password', 'username']);
  });
});
