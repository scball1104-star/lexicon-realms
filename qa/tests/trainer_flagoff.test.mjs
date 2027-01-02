// A class trainer's dialog with every lane flag off (src/ui/dialog.js): exactly main's options, in main's order, every
// row inside the window. Your own class: "Train me." then "Goodbye."; another class: "I only train Wardens." then
// "Goodbye.". Written after the Epithet offer (?calling=1) split "Train me." from its else and the flag-off game showed
// both lines and lost "Goodbye." (verify 12/30). This file imports only the dialog, so it reads the game as main does.
import { assert, eq } from './_helpers.mjs';
import { drawDialog, dialogFromInteract } from '../../src/ui/dialog.js';

const noop = () => {};
const ctx = new Proxy({}, { get: (_, k) => (k === 'globalAlpha' ? 1 : k === 'canvas' ? { width: 640, height: 360 } : k === 'getTransform' ? () => ({ e: 0, f: 0 }) : String(k).startsWith('create') ? () => ({ addColorStop: noop }) : noop), set: () => true });
const fakeG = new Proxy({ lh: 11, big: false, textW: (s) => String(s).length * 5, mid: (n) => n,
  wrap: (s, w) => { const out = []; let ln = ''; for (const word of String(s).split(' ')) { const t = ln ? `${ln} ${word}` : word; if (t.length * 5 > w && ln) { out.push(ln); ln = word; } else ln = t; } if (ln) out.push(ln); return out; },
  clip: (s) => s, ls: (n) => n, text: () => {}, portrait: () => false }, { get: (o, k) => (k in o ? o[k] : () => 0) });
const LAYERS = [{ name: 'desktop', touch: false, minHit: 0, W: 640, H: 360 }, { name: 'wide phone', touch: true, minHit: 41, W: 780, H: 360 },
  { name: 'upright phone', touch: true, minHit: 44, W: 640, H: 1385 }];

function options(L, cls, level, builds2) {
  const st = { dialog: dialogFromInteract({ type: 'interact', id: 77, npc: 'holt', trainer: { cls: 'warden', offer: [] } }), open: new Set() };
  Object.assign(st.dialog, { offers: [], turnins: [], progress: [], soon: [] });
  const m = { player: { cls, clsName: cls, level, name: 'Wwwwwwwwwwww', look: 0 }, gold: 500, bar: [], ...(builds2 ? { builds2 } : {}) };
  const regions = [];
  drawDialog(ctx, { g: fakeG, L }, m, st, regions, { closeDialog: noop, openVendor: noop, close: noop, b2: noop, send: noop });
  const win = regions.find((r) => r.kind === 'window');
  return { labels: regions.filter((r) => r.kind === 'button' && r.label).map((r) => r.label), regions, win };
}

export const tests = [
  {
    name: 'trainer, flags off: your own class sees "Train me." and "Goodbye."; another class sees "I only train Wardens." and "Goodbye."; every row inside the window (desktop, wide and upright phone)',
    fn() {
      for (const L of LAYERS) for (const level of [12, 45]) for (const b2 of [null, { tracks: true }]) {
        const tag = `${L.name} L${level}${b2 ? ' builds2' : ''}`;
        const own = options(L, 'warden', level, b2);
        eq(JSON.stringify(own.labels), JSON.stringify(['Train me.', 'Goodbye.']), `own class: ${tag}`);
        const other = options(L, 'mender', level, b2);
        eq(JSON.stringify(other.labels), JSON.stringify(['I only train Wardens.', 'Goodbye.']), `another class: ${tag}`);
        for (const o of [own, other]) {
          if (!o.win || !o.win.rect) continue;
          const w = o.win.rect;
          for (const r of o.regions.filter((x) => x.kind === 'button' && x.label)) {
            assert(r.rect.y >= w.y && r.rect.y + r.rect.h <= w.y + w.h, `${tag}: "${r.label}" inside the window`);
          }
        }
      }
    },
  },
];
