// One-time Bale login: scan the QR code, wait for the chat list, close the window.
import { loginWindow } from '../browser.js';
import { BALE_URL } from './browser.js';

await loginWindow({ messenger: 'bale', url: BALE_URL,
  hint: 'Scan the QR code in the Chrome window, wait for your chats to load, then close the window.' });
