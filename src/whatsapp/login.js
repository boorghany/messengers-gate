// One-time WhatsApp Web login: on the phone open WhatsApp > Settings > Linked devices >
// Link a device, scan the QR code, wait for the chats, then close the window.
import { loginWindow } from '../browser.js';
import { WA_URL } from './browser.js';

await loginWindow({ messenger: 'whatsapp', url: WA_URL,
  hint: 'On the phone: WhatsApp > Settings > Linked devices > Link a device. Scan the QR code, wait for your chats to load, then close the window.' });
