import type { PresetNumber } from './types.js';

/**
 * GenioDesk PRO Smart device profile.
 *
 * Community-reported via a Home Assistant Tuya diagnostics dump; pending
 * validation against physical hardware (see docs/HARDWARE_VALIDATION.md).
 */
export const GENIODESK_MANUFACTURER = 'GenioDesk';

/** Tuya category code for lifting tables / standing desks. */
export const DESK_CATEGORY = 'sjz';

/** Tuya product IDs known to be GenioDesk desks with a compatible memory DP. */
export const SUPPORTED_PRODUCTS: Readonly<Record<string, { readonly model: string }>> = {
  ftbc8rp8ipksdfpv: { model: 'PRO Smart' },
};

/** Model reported for desks the user explicitly opted in, but whose product ID is not verified. */
export const UNVERIFIED_MODEL = 'Smart Desk (unverified)';

/** Tuya data point that recalls a stored memory position. */
export const MEMORY_DP_CODE = 'level';
export const MEMORY_DP_TYPE = 'Enum';

/** Tuya data point that locks the desk's physical keypad. Does not move the desk. */
export const CHILD_LOCK_DP_CODE = 'child_lock';
export const CHILD_LOCK_DP_TYPE = 'Boolean';

/** The Child Lock state is re-read from Tuya Cloud at most this often, and only when HomeKit asks. */
export const CHILD_LOCK_REFRESH_MS = 30_000;

export const PRESET_NUMBERS: readonly PresetNumber[] = [1, 2, 3, 4];

/** Maps a preset slot to its Tuya Enum value. */
export const PRESET_DP_VALUES: Readonly<Record<PresetNumber, string>> = {
  1: 'level_1',
  2: 'level_2',
  3: 'level_3',
  4: 'level_4',
};

/** How long a momentary switch stays "on" after a successful command. */
export const SWITCH_RESET_DELAY_MS = 1_000;

/** Timeout for a single Tuya Cloud HTTP request. */
export const REQUEST_TIMEOUT_MS = 8_000;

/** Back-off schedule for retrying (read-only) discovery after a failure. */
export const DISCOVERY_RETRY_MIN_MS = 30_000;
export const DISCOVERY_RETRY_MAX_MS = 15 * 60_000;
