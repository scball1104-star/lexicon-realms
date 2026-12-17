// The training range's Web Worker: the engine room (range_host.js) off the page's thread, so a fight at 20x and a compare
// never stall a tap. First message: { t: 'content', content } (the fight tables, range.js rangeContent). Ending the
// worker ends every timer and frees the sandbox.
import { createRangeHost } from './range_host.js';

let host = null;
self.onmessage = (ev) => {
  const m = ev.data;
  if (m.t === 'content') { host = createRangeHost({ content: m.content, post: (o) => self.postMessage(o), now: () => performance.now() }); self.postMessage({ t: 'ready' }); return; }
  if (host) host.handle(m);
};
