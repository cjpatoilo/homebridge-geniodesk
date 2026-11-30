import type { API } from 'homebridge';

import { GenioDeskPlatform } from './platform.js';
import { PLATFORM_NAME } from './settings.js';

/** Registers the GenioDesk platform with Homebridge. */
export default (api: API): void => {
  api.registerPlatform(PLATFORM_NAME, GenioDeskPlatform);
};
