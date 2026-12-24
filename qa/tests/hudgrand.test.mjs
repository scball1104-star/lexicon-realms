// hudgrand (2026-12-18): the Grand tome HUD (src/ui/tome/). Its boxes at the four sizes Scott looks at (PC 1920x1080 and
// 1280x800, a phone upright 390x844 and on its side 844x390): nothing off the screen, the main pieces never overlap,
// every touch target at least 44 css px, every bar slot hit-testable, and the regions frame() hands the UI come from
// the same boxes the painter draws. Classic stays the old layout, and Grand tome is the default.
import { tomeLayout, pcScale } from '../../src/ui/tome/layout.js';
import { createTomeHud } from '../../src/ui/tome/hud_tome.js';
import { hudLayout } from '../../src/ui/layout.js';
import { DEFAULT_OPTIONS } from '../../src/ui/save.js';

const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const hit = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const inside = (r, W, H) => r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01;

// [name, layout args]: PC 1080p and 1280x800 (3D fill layer at base 3 and 2), phones at dpr 3 (base 5, HUD = css * 3 / 5)
export const SIZES = [
  ['1920x1080', { W: 640, H: 360, cssPerHud: 3 }],
  ['1280x800', { W: 640, H: 400, cssPerHud: 2 }],
  ['1280x720 2D', { W: 640, H: 360, cssPerHud: 2 }],
  ['390x844', { touch: true, W: 234, H: 506, cssPerHud: 5 / 3, minHit: 27 }],
  ['844x390', { touch: true, W: 506, H: 234, cssPerHud: 5 / 3, minHit: 27 }],
  ['375x667', { touch: true, W: 225, H: 400, cssPerHud: 5 / 3, minHit: 27 }],
  ['667x375', { touch: true, W: 400, H: 225, cssPerHud: 5 / 3, minHit: 27 }],
];

/** The design boxes that must stay clear of each other (design px). */
function pieces(L) {
  const d = L.tome.d, out = [['player', d.player], ['target', d.target], ['minimap', d.mm], ['ribbon', d.ribbon], ['orbL', d.orbL], ['orbR', d.orbR],
    ['quest', { ...d.quest, h: 40 }]];
  if (L.touch) {
    out.push(['skills', d.skills], ['tray', d.tray], ['chatBtn', d.chatBtn], ['mount', d.mount], ...d.acts.map((b) => [b.id, b]), ...d.mapBtns.map((b) => [b.id, b]));
    out.push(['dash', d.dash], ['leave', d.leave]);   // peydoor 2026-12-23: the Dash button and the Leave dungeon plate
    for (let i = 0; i < 3; i++) out.push([`party${i}`, d.party(i)]);
  } else {
    out.push(['book', d.book], ['chat', d.chat], ['loot', d.loot], ...d.micro.map((b) => [`micro:${b.id}`, b]), ['leave', d.leave]);   // leave: peydoor
    for (let i = 0; i < 3; i++) out.push([`party${i}`, d.party(i)]);
  }
  return out;
}

const fakeG = { frame: () => [0, 0, 24, 24], iconSrc: () => null };
function model() {
  const bar = Array.from({ length: 8 }, (_, i) => (i < 6 ? { slot: i + 1, ability: `ab${i}`, icon: 'x', cdLeft: i === 1 ? 3 : 0, cdTotal: 6, usable: true, inRange: true, gcdLeft: 0, gcdTotal: 1 }
    : i === 6 ? { slot: 7, item: 'minor_potion', icon: 'x', count: 2, usable: true, inRange: true, cdLeft: 0 } : { slot: 8, ability: null }));
  return {
    player: { id: 1, name: 'Wren', level: 20, cls: 'warden', clsName: 'Warden', hp: 300, hpMax: 400, res: { kind: 'resolve', cur: 40, max: 100, frac: 0.4 }, xp: 10, xpToLevel: 100, inCombat: true, mounts: ['horse'] },
    target: { id: 9, name: 'Gutterlick', level: 3, faction: 'hostile', kind: 'mob', hp: 50, hpMax: 100, hpFrac: 0.5, hpPct: 50, elite: true,
      auras: [{ id: 'burn', name: 'Burn', kind: 'debuff', left: 4, mine: true }, { id: 'bleed', name: 'Bleed', kind: 'debuff', left: 9, mine: true }] },
    party: [{ id: 2, name: 'Tamsin', cls: 'mender', clsName: 'Mender', level: 20, hp: 10, hpMax: 10, hpFrac: 1, auras: [] }],
    myAuras: [{ id: 'ward', name: 'Ward', kind: 'buff', left: 7 }],
    bar, tracked: [{ id: 'q1', name: 'Clear the Thornback Wolves', objectives: [{ text: 'Wolves slain', cur: 3, need: 8 }] }, { id: 'q2', name: 'A Letter', objectives: [{ text: 'Letter', cur: 0, need: 1 }] }],
    quests: [], selectedQuest: 'q1', zone: { name: 'Willowmere' }, minimap: { zone: 'z', x: 160, y: 160, markers: [] }, bag: { items: [] }, castBar: null,
  };
}

export const tests = [
  {
    name: 'hudgrand: Grand tome is the default, Classic keeps the old layout (no tome boxes)',
    fn() {
      assert(DEFAULT_OPTIONS.hudStyle === 'tome', `default hudStyle ${DEFAULT_OPTIONS.hudStyle}`);
      const c = hudLayout({ W: 640, H: 360 });
      assert(!c.tome && c.player.x === 4 && c.player.y === 4, 'classic layout changed');
      assert(tomeLayout({ W: 640, H: 360, cssPerHud: 3 }).style === 'tome', 'tome layout not marked');
    },
  },
  {
    name: 'hudgrand: PC scale follows the window like the prototype (1 at 1920x1080, clamped 0.7 to 1.25)',
    fn() {
      assert(pcScale(1920, 1080) === 1, `1080p ${pcScale(1920, 1080)}`);
      assert(pcScale(1280, 800) === 0.7, `1280x800 ${pcScale(1280, 800)}`);
      assert(pcScale(3840, 2160) === 1.25, `4k ${pcScale(3840, 2160)}`);
    },
  },
  {
    name: 'hudgrand: at every size nothing is off the screen and the main pieces never overlap',
    fn() {
      for (const [name, a] of SIZES) {
        const L = tomeLayout(a), DW = L.tome.DW, DH = L.tome.DH;
        const list = pieces(L);
        for (const [n, r] of list) assert(inside(r, DW, DH), `${name}: ${n} off screen ${JSON.stringify(r)} in ${DW}x${DH}`);
        // by design: the ribbon hangs over the minimap's rim, the orbs over the book's ends (the prototype's -22 px)
        const meant = new Set(['minimap|ribbon', 'orbL|book', 'orbR|book']);
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const [na, ra] = list[i], [nb, rb] = list[j];
          if (meant.has(`${na}|${nb}`) || meant.has(`${nb}|${na}`)) continue;
          assert(!hit(ra, rb), `${name}: ${na} overlaps ${nb}`);
        }
        for (const s of L.tome.d.slots) for (const [n, r] of list) if (!['book', 'skills'].includes(n)) assert(!hit(s, r), `${name}: a slot overlaps ${n}`);
        // the HUD px fields every other module reads are on the layer too
        for (const k of ['player', 'target', 'minimap', 'zoneLabel']) assert(inside(L[k], L.W, L.H), `${name}: L.${k} off the layer`);
      }
    },
  },
  {
    name: 'hudgrand: phone touch targets are at least 44 css px (skills, buttons, tray, menu, chat, map buttons)',
    fn() {
      for (const [name, a] of SIZES.filter(([, x]) => x.touch)) {
        const L = tomeLayout(a), css = (r) => ({ w: r.w * a.cssPerHud, h: r.h * a.cssPerHud });
        const all = [...L.cluster, L.menuTray, ...L.menuBar, L.chatBtn, L.mountBtn, ...L.mapBtns, L.dashBtn, L.leaveBtn];   // dash, leave: peydoor
        for (const r of all) { const c = css(r); assert(c.w >= 43.9 && c.h >= 43.9, `${name}: ${r.id} is ${c.w.toFixed(1)}x${c.h.toFixed(1)} css`); }
        // the open menu stays on screen and clear of the skills, orbs and buttons
        const d = L.tome.d;
        for (const b of d.menu) {
          assert(inside(b, L.tome.DW, L.tome.DH), `${name}: menu ${b.id} off screen`);
          for (const r of [d.skills, d.orbL, d.orbR, ...d.acts]) assert(!hit(b, r), `${name}: menu ${b.id} overlaps the controls`);
        }
      }
    },
  },
  {
    name: 'hudgrand: every bar slot is hit-testable from the regions frame() returns (PC book, phone panel)',
    fn() {
      const tome = createTomeHud({ g: fakeG });
      for (const [name, a] of SIZES) {
        const L = tomeLayout(a), st = { now: 1, open: new Set() };
        const regions = tome.frame(model(), L, st, { act: { send() {} }, log: [{ ch: 'system', text: 'Hello' }], keyLabels: ['1', '2', '3', '4', '5', '6', '7', '8'] });
        const top = (x, y) => { for (let i = regions.length - 1; i >= 0; i--) { const r = regions[i].rect; if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return regions[i]; } return null; };
        const slots = L.touch ? L.cluster.filter((b) => b.slot) : L.bar;
        for (const b of slots) {
          if (!L.touch && b.slot === 8) continue;   // an empty slot is a drop target only while dragging (as on Classic)
          const r = top(b.x + b.w / 2, b.y + b.h / 2);
          assert(r && r.kind === 'slot' && r.slot === b.slot, `${name}: slot ${b.slot} answered ${r && r.kind}`);
        }
        for (const k of ['player', 'target', 'minimap', 'xp']) assert(regions.some((r) => r.kind === k), `${name}: no ${k} region`);
        assert(regions.filter((r) => r.kind === 'orb').length === 2, `${name}: orbs`);
        assert(regions.some((r) => r.kind === 'tracker_quest' && r.id === 'q1'), `${name}: tracker row`);
        assert(regions.some((r) => r.kind === 'aura' && r.id === 'burn'), `${name}: target debuff`);
        assert(regions.some((r) => r.kind === 'party' && r.id === 2), `${name}: party frame`);
        if (L.touch) for (const id of ['attack', 'interact', 'next_target', 'mount']) assert(regions.some((r) => r.kind === id), `${name}: ${id}`);
        else for (const id of ['character', 'bags', 'quests', 'talents', 'map', 'menu']) assert(regions.some((r) => r.kind === 'menu_button' && r.id === id), `${name}: menu ${id}`);
        // dragging (st.itemDrag) makes the empty slot a drop target too
        if (!L.touch) {
          const r2 = tome.frame(model(), L, { now: 1, open: new Set(), itemDrag: { active: true } }, {});
          assert(r2.some((r) => r.kind === 'slot' && r.slot === 8), `${name}: empty slot not a drop target while dragging`);
        }
      }
    },
  },
  {
    name: 'hudgrand: a phone tray opens the seven menus; the regions land where the painter draws them',
    fn() {
      const tome = createTomeHud({ g: fakeG });
      const L = tomeLayout(SIZES[3][1]);
      tome.frame(model(), L, { now: 0, open: new Set() }, {});
      const closed = [], open = [];
      tome.menuRegions(L, { trayOpen: false }, closed);
      tome.menuRegions(L, { trayOpen: true }, open);
      assert(closed.length === 1 && closed[0].kind === 'menu_tray', 'closed tray');
      assert(open.filter((r) => r.kind === 'menu_button').length === 7, 'seven menu buttons');
      const k = L.tome.k, t = L.tome.d.tray;
      assert(Math.abs(closed[0].rect.x - t.x * k) < 1e-6 && Math.abs(closed[0].rect.w - t.w * k) < 1e-6, 'tray region = painted box');
    },
  },
];
