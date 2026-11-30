// One-time Google Messages pairing in a plain Chrome window: sign in with Google or scan the
// QR code (phone: Messages > Device pairing), wait for conversations, then quit that Chrome (⌘Q).
import { loginWindow } from '../browser.js';
import { GM_URL } from './browser.js';

await loginWindow({ messenger: 'gmessages', url: GM_URL, plain: true,
  hint: 'Pair with your Google account or the QR code (phone: Messages > Device pairing > QR code scanner; keep "Remember this computer" on). When conversations appear, quit that Chrome window with Cmd+Q.' });
