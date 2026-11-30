// Dedicated Chrome profile for WhatsApp Web, separate from every other messenger.
import { openProfile } from '../browser.js';

export const WA_URL = 'https://web.whatsapp.com/';
export const openWhatsApp = ({ headless }) => openProfile({ messenger: 'whatsapp', url: WA_URL, headless });
