// The screen's end of the training range engine: one Web Worker (range_worker.js), or the same engine room on the page in
// small slices where a browser cannot start a module worker. ask() returns a promise; tell() does not answer.
import { rangeContent } from '../sim/range.js';
import { createRangeHost } from './range_host.js';

const START_MS = 8000;

export async function openEngine({ content, onState, onProgress, onFail, makeWorker = () => new Worker(new URL('./range_worker.js', import.meta.url), { type: 'module' }) }) {
  const tables = rangeContent(content), open = new Map();
  let n = 0, worker = null, host = null, closed = false;
  function take(m) {
    if (closed) return;
    if (m.t === 'state') onState(m);
    else if (m.t === 'progress') onProgress(m);
    else if (m.t === 'fail') onFail(m);
    else if (m.t === 'reply') { const f = open.get(m.n); open.delete(m.n); if (f) f(m); }
  }
  async function tryWorker() {
    let w;
    try { w = makeWorker(); } catch { return null; }
    const ok = await new Promise((done) => {
      const t = setTimeout(() => done(false), START_MS), end = (v) => { clearTimeout(t); done(v); };
      w.onmessage = (ev) => { if (ev.data.t === 'ready') end(true); };
      w.onerror = (ev) => { if (ev.preventDefault) ev.preventDefault(); end(false); };
      try { w.postMessage({ t: 'content', content: tables }); } catch { end(false); }
    });
    if (!ok) { w.terminate(); return null; }
    w.onmessage = (ev) => take(ev.data);
    w.onerror = null;
    return w;
  }
  worker = await tryWorker();
  if (!worker) host = createRangeHost({ content: tables, post: take, now: () => performance.now() });
  const send = (m) => { if (closed) return; if (worker) worker.postMessage(m); else host.handle(m); };
  return {
    kind: worker ? 'worker' : 'page',
    tell: send,
    ask(m) { const id = ++n; return new Promise((done) => { open.set(id, done); send({ ...m, n: id }); }); },
    close() { if (closed) return; closed = true; open.clear(); if (worker) worker.terminate(); if (host) host.stop(); worker = host = null; },
  };
}
