// The welcome screen's "New this week" card (src/ui/title.js): the newest entry of src/data/whatsnew.js. Add updates
// there, not here. A new `id` shows the card again to everyone who closed the last one.
import { WHATSNEW } from './whatsnew.js';

export const NEWS = WHATSNEW[0] || null;
