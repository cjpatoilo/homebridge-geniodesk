/** Base class for all errors raised by this plugin. Messages never contain secrets. */
export class GenioDeskError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** Credentials were rejected or the Tuya project is misconfigured. */
export class AuthenticationError extends GenioDeskError {
  constructor(
    message: string,
    readonly code?: number | string,
  ) {
    super(message);
  }
}

/** Tuya Cloud responded with a business error. */
export class TuyaApiError extends GenioDeskError {
  constructor(
    message: string,
    readonly code: number | string,
  ) {
    super(message);
  }
}

/** Tuya Cloud could not be reached or returned an unusable response. */
export class CloudUnavailableError extends GenioDeskError {}

/**
 * A movement command may or may not have reached the device (network error,
 * timeout, malformed response). It is never retried automatically.
 */
export class CommandOutcomeUnknownError extends GenioDeskError {}

/** The device is offline according to Tuya Cloud. */
export class DeviceOfflineError extends GenioDeskError {}

/** Another command for the same desk is still in flight. */
export class DeskBusyError extends GenioDeskError {}

/** The desk has not been positively identified as compatible (yet). */
export class DeskNotReadyError extends GenioDeskError {}
