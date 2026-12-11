import type { API, DynamicPlatformPlugin, Logging, PlatformAccessory, PlatformConfig } from 'homebridge';

import { PresetSelectorAccessory, selectorAccessoryUuid, selectorCategory } from './accessories/preset-selector.js';
import { TuyaCloudTransport } from './adapters/tuya.js';
import { ConfigError, parseConfig } from './config.js';
import { DISCOVERY_RETRY_MAX_MS, DISCOVERY_RETRY_MIN_MS } from './constants.js';
import { AuthenticationError, GenioDeskError } from './errors.js';
import { redactString } from './redact.js';
import { GenioDeskService } from './services/geniodesk.js';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings.js';
import type { Desk, DeskTransport, GenioDeskConfig } from './types.js';

export interface PlatformDependencies {
  /** Overrides the Tuya Cloud transport (used by tests). */
  readonly createTransport?: (config: GenioDeskConfig, log: Logging) => DeskTransport;
}

/**
 * Homebridge dynamic platform. Exposes each compatible GenioDesk as one preset
 * selector: an external Television accessory whose inputs are the four memory
 * presets and whose power state is the keypad Child Lock.
 */
export class GenioDeskPlatform implements DynamicPlatformPlugin {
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
      this.log.error(`Invalid configuration: ${error.message} The plugin will stay idle until this is fixed.`);
    }

    if (this.config) {
      const createTransport =
        dependencies.createTransport ??
        ((config, log) => TuyaCloudTransport.create(config.credentials, { debug: (message) => log.debug(message) }));
      this.service = new GenioDeskService(createTransport(this.config, this.log));
    }

    this.api.on('didFinishLaunching', () => {
      void this.discover();
    });
    this.api.on('shutdown', () => this.shutdown());
  }

  /**
   * The plugin no longer keeps bridged accessories. Anything in the cache is a
   * memory preset switch from an earlier version and is removed.
   */
  configureAccessory(accessory: PlatformAccessory): void {
    this.log.info(`Removing "${accessory.displayName}": replaced by the preset selector.`);
    this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
  }

  /** Read-only discovery followed by publishing the selectors. Concurrent calls share one run. */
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
      for (const desk of result.desks) {
        this.log.info(`Found ${desk.model} "${desk.name}" (${desk.id}).`);
        this.synchronizeSelector(desk);
      }
    } catch (error) {
      this.handleDiscoveryError(error);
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
    this.log.warn(`Discovery failed: ${message} Retrying in ${Math.round(delay / 1000)}s.`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.discover();
    }, delay);
  }

  private shutdown(): void {
    this.shuttingDown = true;
    clearTimeout(this.retryTimer);
  }
}
