// Bale web session in its own Chrome profile.
import { openProfile } from '../browser.js';

export const BALE_URL = 'https://web.bale.ai/';
export const openBale = ({ headless }) => openProfile({ messenger: 'bale', url: BALE_URL, headless });
