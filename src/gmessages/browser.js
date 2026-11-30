// Google Messages for web (SMS/RCS relayed from the phone) in its own Chrome profile.
import { openProfile } from '../browser.js';

export const GM_URL = 'https://messages.google.com/web/conversations';
export const openGMessages = ({ headless }) => openProfile({ messenger: 'gmessages', url: GM_URL, headless, realKeychain: true });
