// Opens the training range (BACKLOG 167): loaded on the first press, never at boot. main.js lends it read-only things and
// this ties the screen (src/ui/range_ui.js) to the engine (range_client.js). Nothing here can change the hero, the save or
// the world: no store, no command queue and no world object comes in.
//
//   openRange({ content, font, save, cls, own, fighting, gone, toast })
//   save      a hero save to copy (or null)         own       start on that hero (opened in play)
//   fighting  () => true when the live hero is in a fight    gone   () => true when the game behind it left the world
//   kit3d     () => the 3D renderer's kit (renderer3d.js kit3d) while the game draws in 3D, else null: the range's fight
//             picture is then drawn in 3D too (src/render3d/range3d.js, loaded here only then), with a "Flat view" button
// In play the world keeps running, alone and in co-op, as under the replay list: not in a fight, and a fight closes it.
import { loadUiArt } from '../ui/uiassets.js';
import { createGfx } from '../ui/gfx.js';
import { createCharArt } from '../ui/charsprite.js';
import { createRangeShell, createRangeUI } from '../ui/range_ui.js';
import { openEngine } from './range_client.js';
import { linkWorksLine } from './range_links.js';   // skill link slots: the range's "Works with" lines
import { heldEquip } from '../sim/hands.js';   // greatbag

const WATCH_MS = 200;
export const WORDS = { combat: 'Not in combat.', attacked: 'You are under attack. The training range closed.' };
let up = null;

export function openRange({ content, font, save = null, cls = null, own = false, fighting = () => false, gone = () => false, toast = () => {}, makeWorker, kit3d = () => null }) {
  if (up) return up.ready;
  if (fighting()) { toast(WORDS.combat); return Promise.resolve(false); }
  const me = { ui: null, engine: null, shell: null, ready: null, watch: 0 };
  up = me;
  me.shell = createRangeShell({ onClose() {
    clearInterval(me.watch);
    if (me.ui) me.ui.stop();
    if (me.engine) me.engine.close();
    if (up === me) up = null;
  } });
  // the game under it: a blow, or the hero leaving the world (a friend's game ended), closes the range
  me.watch = setInterval(() => { if (fighting()) { me.shell.close(); toast(WORDS.attacked, 5); } else if (gone()) me.shell.close(); }, WATCH_MS);
  const copy = save ? JSON.parse(JSON.stringify(save)) : null;
  me.ready = (async () => {
    try {
      // range3d lane: the 3D stage's code comes only when the game draws in 3D (a 2D game never fetches three.js for it)
      let kit = null;
      try { kit = kit3d() || null; } catch { kit = null; }
      const [art, engine, deep] = await Promise.all([loadUiArt({ font }), openEngine({ content, makeWorker, onState: (m) => me.ui && me.ui.onState(m), onProgress: (m) => me.ui && me.ui.onProgress(m), onFail: (m) => me.ui && me.ui.onFail(m) }),
        kit ? import('../render3d/range3d.js').catch((e) => { console.warn('training range 3D view', e); return null; }) : null]);
      if (me.shell.closed) { engine.close(); return false; }
      me.engine = engine;
      const stage3d = deep ? (o) => deep.createStage3D({ ...o, kit }) : null;
      me.ui = createRangeUI({ shell: me.shell, content, g: createGfx(art), charArt: createCharArt(art), engine, save: copy, cls, own, stage3d, inHands: heldEquip, linkWorks: linkWorksLine });
      return true;
    } catch (e) {
      console.warn('training range', e);
      if (!me.shell.closed) me.shell.sorry('The training range could not start on this device. Close it and try again.');
      return false;
    }
  })();
  return me.ready;
}
export const closeRange = () => { if (up) up.shell.close(); };
/** Drivers and tests: what is open, or null. */
export const rangeProbe = () => (up ? { ...(up.ui ? up.ui.state : {}), engine: up.engine ? up.engine.kind : null, ready: !!up.ui } : null);
