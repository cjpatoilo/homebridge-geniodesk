import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';

import type { MemoryPresetContext, PresetActivator } from './accessories/memory-preset.js';
import { MemoryPresetAccessory, presetAccessoryUuid } from './accessories/memory-preset.js';
import { PresetSelectorAccessory, selectorAccessoryUuid, selectorCategory } from './accessories/preset-selector.js';
import { TuyaCloudTransport } from './adapters/tuya.js';
import { ConfigError, parseConfig } from './config.js';
import { DISCOVERY_RETRY_MAX_MS, DISCOVERY_RETRY_MIN_MS, PRESET_NUMBERS } from './constants.js';
import { AuthenticationError, DeskNotReadyError, GenioDeskError } from './errors.js';
import { redactString } from './redact.js';
import { GenioDeskService } from './services/geniodesk.js';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings.js';
import type { Desk, DeskTransport, GenioDeskConfig } from './types.js';

export interface PlatformDependencies {
  /** Overrides the Tuya Cloud transport (used by tests). */
  readonly createTransport?: (config: GenioDeskConfig, log: Logging) => DeskTransport;
}

const DISABLED_ACTIVATOR: PresetActivator = {
  activatePreset: () => Promise.reject(new DeskNotReadyError('The plugin is not configured correctly. Check the Homebridge logs.')),
};

function isPresetContext(value: unknown): value is MemoryPresetContext {
  const context = value as Partial<MemoryPresetContext> | undefined;
  return typeof context?.deskId === 'string' && PRESET_NUMBERS.includes(context.preset as never);
}

/**
 * Homebridge dynamic platform. Depending on `display`, exposes each compatible
 * GenioDesk either as one momentary switch per memory preset (bridged, cached)
 * or as one preset selector (an external Television accessory).
 */
export class GenioDeskPlatform implements DynamicPlatformPlugin {
  private readonly cached = new Map<string, PlatformAccessory<MemoryPresetContext>>();
  private readonly handlers = new Map<string, MemoryPresetAccessory>();
  /** Selectors are external accessories: published once per process, never cached. */
  private readonly selectors = new Map<string, PresetSelectorAccessory>();
  private readonly config: GenioDeskConfig | undefined;
  private readonly service: GenioDeskService | undefined;
  private retryTimer: NodeJS.Timeout | undefined;
  private retryDelayMs = DISCOVERY_RETRY_MIN_MS;
  private shuttingDown = false;
  private discovery: Promise<void> | undefined;

  constructor(
    private readonly log: Logging,
    rawConfig: PlatformConfig,
    private readonly api: API,
    dependencies: PlatformDependencies = {},
  ) {
    try {
      this.config = parseConfig(rawConfig);
    } catch (error) {
      if (!(error instanceof ConfigError)) {
        throw error;
      }
      // Keep cached accessories untouched so HomeKit automations survive a config typo.
      this.log.error(`Invalid configuration: ${error.message} The plugin will stay idle until this is fixed.`);
    }

    if (this.config) {
      const createTransport = dependencies.createTransport
        ?? ((config, log) => TuyaCloudTransport.create(config.credentials, { debug: (message) => log.debug(message) }));
      this.service = new GenioDeskService(createTransport(this.config, this.log));
    }

    this.api.on('didFinishLaunching', () => {
      void this.discover();
    });
    this.api.on('shutdown', () => this.shutdown());
  }

  /** Restores a cached accessory. Never sends a command; switches reject until the desk is verified. */
  configureAccessory(accessory: PlatformAccessory): void {
    if (!isPresetContext(accessory.context)) {
      this.log.warn(`Removing unrecognized cached accessory "${accessory.displayName}".`);
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
      return;
    }
    const typed = accessory as PlatformAccessory<MemoryPresetContext>;
    this.log.debug(`Restoring cached accessory "${accessory.displayName}".`);
    this.cached.set(accessory.UUID, typed);
    this.attachHandler(typed);
  }

  private attachHandler(accessory: PlatformAccessory<MemoryPresetContext>): MemoryPresetAccessory {
    let handler = this.handlers.get(accessory.UUID);
    if (!handler) {
      handler = new MemoryPresetAccessory(accessory, {
        api: this.api,
        log: this.log,
        activator: this.service ?? DISABLED_ACTIVATOR,
      });
      this.handlers.set(accessory.UUID, handler);
    }
    return handler;
  }

  /** Read-only discovery followed by accessory synchronization. Concurrent calls share one run. */
  discover(): Promise<void> {
    this.discovery ??= this.runDiscovery().finally(() => {
      this.discovery = undefined;
    });
    return this.discovery;
  }

  private async runDiscovery(): Promise<void> {
    if (!this.config || !this.service || this.shuttingDown) {
      return;
    }
    try {
      const result = await this.service.discover(this.config);
      this.retryDelayMs = DISCOVERY_RETRY_MIN_MS;
      for (const device of result.skipped) {
        this.log.info(`Skipping "${device.name}" (${device.id}): ${device.reason}.`);
      }
      if (result.desks.length === 0) {
        this.log.warn('No compatible GenioDesk found in the linked Tuya account.');
      }
      this.synchronize(result.desks);
    } catch (error) {
      this.handleDiscoveryError(error);
    }
  }

  private synchronize(desks: readonly Desk[]): void {
    const active = new Set<string>();
    const added: PlatformAccessory<MemoryPresetContext>[] = [];
    const updated: PlatformAccessory<MemoryPresetContext>[] = [];

    const selectorMode = this.config?.display === 'selector';
    for (const desk of desks) {
      this.log.info(`Found ${desk.model} "${desk.name}" (${desk.id}).`);
      if (selectorMode) {
        this.synchronizeSelector(desk);
        continue;
      }
      for (const preset of PRESET_NUMBERS) {
        const uuid = presetAccessoryUuid(this.api, desk.id, preset);
        active.add(uuid);
        let accessory = this.cached.get(uuid);
        if (accessory) {
          updated.push(accessory);
        } else {
          accessory = new this.api.platformAccessory<MemoryPresetContext>(desk.presetNames[preset], uuid);
          accessory.context = { deskId: desk.id, preset };
          this.cached.set(uuid, accessory);
          added.push(accessory);
        }
        this.attachHandler(accessory).update(desk);
      }
    }

    if (added.length > 0) {
      this.log.info(`Adding ${added.length} memory preset switch(es).`);
      this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, added);
    }
    if (updated.length > 0) {
      this.api.updatePlatformAccessories(updated);
    }

    const stale = [...this.cached.values()].filter((accessory) => !active.has(accessory.UUID));
    if (stale.length > 0) {
      for (const accessory of stale) {
        const reason = selectorMode ? 'replaced by the preset selector' : 'desk no longer available or excluded';
        this.log.info(`Removing "${accessory.displayName}": ${reason}.`);
        this.handlers.get(accessory.UUID)?.dispose();
        this.handlers.delete(accessory.UUID);
        this.cached.delete(accessory.UUID);
      }
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, stale);
    }
  }

  private synchronizeSelector(desk: Desk): void {
    const existing = this.selectors.get(desk.id);
    if (existing) {
      existing.update(desk);
      return;
    }
    if (!this.config || !this.service) {
      return;
    }
    const icon = this.config.selectorIcon;
    const accessory = new this.api.platformAccessory(
      desk.name,
      selectorAccessoryUuid(this.api, desk.id, icon),
      selectorCategory(this.api, icon),
    );
    const childLock = desk.hasChildLock && this.config.childLock ? this.service : undefined;
    const selector = new PresetSelectorAccessory(accessory, desk.id, {
      api: this.api,
      log: this.log,
      activator: this.service,
      childLock,
      childLockControl: this.config.childLockControl,
    });
    selector.update(desk);
    void selector.refreshChildLock(true);
    this.selectors.set(desk.id, selector);
    this.api.publishExternalAccessories(PLUGIN_NAME, [accessory]);
    this.log.info(
      `Publishing preset selector "${desk.name}". Add it in the Home app (Add Accessory > More options) with the bridge setup code.`,
    );
  }

  private handleDiscoveryError(error: unknown): void {
    const credentials = this.config?.credentials;
    const raw = error instanceof GenioDeskError ? error.message : 'Unexpected error during discovery.';
    const message = redactString(raw, [credentials?.accessKey, credentials?.accessId, credentials?.password]);

    if (error instanceof AuthenticationError) {
      // Retrying bad credentials is pointless and may lock the account.
      this.log.error(`${message} Fix the configuration and restart Homebridge.`);
      return;
    }
    if (!(error instanceof GenioDeskError)) {
      this.log.debug(redactString(String(error), [credentials?.accessKey, credentials?.password]));
    }
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(this.retryDelayMs * 2, DISCOVERY_RETRY_MAX_MS);
    this.log.warn(`Discovery failed: ${message} Cached accessories are kept; retrying in ${Math.round(delay / 1000)}s.`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.discover();
    }, delay);
  }

  private shutdown(): void {
    this.shuttingDown = true;
    clearTimeout(this.retryTimer);
    for (const handler of this.handlers.values()) {
      handler.dispose();
    }
  }
}
