import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { PLATFORM_NAME, PLUGIN_NAME } from './settings.js';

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

  it('meets the Homebridge Verified package requirements', () => {
    const scripts = (pkg.scripts ?? {}) as Record<string, string>;
    // No install-time scripts that could modify the user's system.
    for (const hook of ['preinstall', 'install', 'postinstall']) {
      expect(scripts).not.toHaveProperty(hook);
    }
    // Runs on every supported LTS Node.js release and on Homebridge 2.x.
    const engines = pkg.engines as { node: string; homebridge: string };
    for (const major of ['^22', '^24', '^26']) {
      expect(engines.node).toContain(major);
    }
    expect(engines.homebridge).toContain('^2.0.0');
    expect(pkg.bugs).toMatchObject({ url: expect.stringContaining('github.com') });
    expect(pkg.funding).toEqual(expect.arrayContaining([expect.objectContaining({ url: expect.any(String) })]));
  });
});
