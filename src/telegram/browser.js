// Dedicated Chrome profile for Telegram Web (version K), separate from every other messenger.
import { openProfile } from '../browser.js';

export const TG_URL = 'https://web.telegram.org/k/';
export const openTelegram = ({ headless }) => openProfile({ messenger: 'telegram', url: TG_URL, headless });
