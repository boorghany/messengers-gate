// One-time Telegram Web login: scan the QR code with the phone (Telegram > Settings >
// Devices > Link Desktop Device), wait for the chats, then close the window.
import { loginWindow } from '../browser.js';
import { TG_URL } from './browser.js';

await loginWindow({ messenger: 'telegram', url: TG_URL,
  hint: 'On the phone: Telegram > Settings > Devices > Link Desktop Device, scan the QR code (or log in by phone number), wait for your chats, then close the window.' });
