import Settings from '../models/Settings.js';
import { memo } from './cache.js';

/** Settings for read-only storefront paths (product page, cart view). Cleared when an admin saves settings. */
export const getSettingsCached = () => memo('settings:v1', 30_000, async () => (await Settings.get()).toObject());
