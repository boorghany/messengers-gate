// One-time Bale login: opens a visible Chrome window on web.bale.ai so the person
// can scan the QR code. Close the window when the chat list is showing.
import { openBale } from './browser.js';

const { context } = await openBale({ headless: false });
console.log('Scan the QR code in the Chrome window, wait for your chats to load, then close the window.');
await new Promise((resolve) => context.on('close', resolve));
console.log('Login window closed; session saved in the profile.');
