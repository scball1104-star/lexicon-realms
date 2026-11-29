// Casters. Mender: the lantern staff in the LEFT hand (gear.js keeps the staff upright in the world whatever the hand
// does) and the hand bell in the right. Scribe: the quill in the LEFT hand (its glyph ring above it) and the book in
// the right. Per class: charge (a loop while the cast bar fills), channel (a loop while a channel runs), quick (an
// instant spell, 0.55 s) and big (the release after a full cast, 0.9 s, a wind-up and a throw of the whole body).
import { P, breathingKeys, flat } from './common.mjs';

const LEGS = flat({ root: [0, -0.05, 0], L_thigh: [-0.26, -0.1, 0.12], L_calf: [0.3, 0, 0], R_thigh: [0.14, 0.28, 0.1], R_calf: [0.3, 0, 0] });
const BODY = P(LEGS, { spine_01: [0.08, 0, 0], spine_02: [0.03, 0, 0], neck_01: [-0.04, 0, 0], grip: 0.6 });
const ik = (L, R) => ({ L_hand: L, R_hand: R });
const at = (t, p) => ({ ...t, p });
const loop = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n, (i / n) * Math.PI * 2));

// ---------- Mender (staff left, bell right) ----------
const M_STAFF = { p: [0.32, 1.12, 0.3], pole: [0.7, 0.9, -0.2] };
const M_BELL = { p: [-0.2, 1.15, 0.3], pole: [-0.7, 0.9, -0.2] };
const M_BODY = P(BODY, { L_grip: 0.95, R_grip: 0.8 });
// ---------- Scribe (quill left, book right) ----------
// the book's covers are the hand's local x (gear.js turns Book_7 a quarter about the hand's z): x up and forward shows
// the cover to the game camera (40 degrees down) instead of the spine; OUT turns the cover to face the target
function bookAim(N) {   // the hand's y and z for a cover facing N (x = y cross z; z stays near the hero's left)
  const n = Math.hypot(...N), x = N.map((v) => v / n), d = x[0];
  const z = [1 - d * x[0], -d * x[1], -d * x[2]], zn = Math.hypot(...z), zz = z.map((v) => v / zn);
  return { z: zz, y: [zz[1] * x[2] - zz[2] * x[1], zz[2] * x[0] - zz[0] * x[2], zz[0] * x[1] - zz[1] * x[0]] };
}
const S_BOOK = { p: [-0.08, 1.16, 0.38], ...bookAim([0.2, 0.6, 0.77]), pole: [-0.7, 0.9, -0.2] };
const S_BOOK_OUT = { ...S_BOOK, ...bookAim([0.1, 0.28, 0.95]) };
const S_QUILL = { p: [0.1, 1.28, 0.36], pole: [0.7, 0.9, -0.2] };
const S_BODY = P(BODY, { spine_01: [0.14, 0, 0], neck_01: [0.08, 0, 0], Head: [0.16, -0.05, 0], L_grip: 0.85, R_grip: 0.9 });

function charge(name, body, Lh, Rh, gather) {
  // the off hand circles over the focus as the power gathers; the body leans in; loops every 1.2 s
  return { name, group: name.includes('Staff') ? 'staff' : 'book', loop: true, plant: LEGS,
    keys: loop(8, (u, ph) => ({ t: u * 1.2, ease: 'linear',
      pose: P(body, { spine_01: [0.14 + 0.02 * Math.sin(ph), 0.05 * Math.sin(ph), 0], neck_01: [0.04, 0, 0] }),
      ik: gather(ph) })) };
}
function channel(name, body, gather) {
  return { name, group: name.includes('Staff') ? 'staff' : 'book', loop: true, plant: LEGS,
    keys: loop(8, (u, ph) => ({ t: u * 1.6, ease: 'linear',
      pose: P(body, { root: [0.01 * Math.sin(ph), -0.07, 0.02], spine_01: [0.04, 0.04 * Math.sin(ph), 0], spine_02: [-0.08, 0, 0], neck_01: [-0.04, 0, 0], Head: [-0.06, 0, 0] }),
      ik: gather(ph) })) };
}

export default [
  charge('LR_Staff_Charge', M_BODY, M_STAFF, M_BELL, (ph) => ik(at(M_STAFF, [0.3, 1.2, 0.36]), at(M_BELL, [-0.12 + 0.05 * Math.cos(ph), 1.32 + 0.05 * Math.sin(ph), 0.42]))),
  channel('LR_Staff_Channel', M_BODY, (ph) => ik(at(M_STAFF, [0.26, 1.42 + 0.02 * Math.sin(ph), 0.42]), at(M_BELL, [-0.2, 1.42 + 0.03 * Math.sin(ph + 1), 0.52]))),
  // quick: a big readable flick: the bell drawn back high over the shoulder, then flung out wide at the target while
  // the staff (and its lantern) is thrust up high and forward and the body lunges in from the hips
  { name: 'LR_Staff_Quick', group: 'staff', plant: LEGS, events: { hit: 0.12 },
    keys: [
      { t: 0, pose: M_BODY, ik: ik(M_STAFF, M_BELL) },
      { t: 0.07, pose: P(M_BODY, { root: [0, -0.05, -0.04], spine_01: [-0.02, -0.35, 0], spine_02: [-0.04, -0.2, 0], neck_01: [0, 0.3, 0] }), ease: 'outQuad', ik: ik(at(M_STAFF, [0.32, 1.08, 0.2]), at(M_BELL, [-0.36, 1.58, -0.02])) },
      { t: 0.14, pose: P(M_BODY, { root: [0, -0.13, 0.09], spine_01: [0.32, 0.28, 0], spine_02: [0.12, 0.16, 0], neck_01: [-0.14, -0.28, 0] }), ease: 'inOut', ik: ik(at(M_STAFF, [0.22, 1.64, 0.5]), at(M_BELL, [-0.42, 1.55, 0.62])) },
      { t: 0.28, pose: P(M_BODY, { root: [0, -0.12, 0.08], spine_01: [0.3, 0.25, 0], spine_02: [0.12, 0.14, 0] }), ease: 'outCubic', ik: ik(at(M_STAFF, [0.22, 1.6, 0.48]), at(M_BELL, [-0.42, 1.5, 0.58])) },
      { t: 0.55, pose: M_BODY, ease: 'inOut', ik: ik(M_STAFF, M_BELL) },
    ] },
  // big: the staff goes up high, then strikes down and forward as the spell leaves (0.3 s), the knees give
  { name: 'LR_Staff_Big', group: 'staff', plant: LEGS, events: { hit: 0.3 },
    keys: [
      { t: 0, pose: P(M_BODY, { spine_01: [0.16, 0, 0] }), ik: ik(at(M_STAFF, [0.3, 1.2, 0.36]), at(M_BELL, [-0.12, 1.32, 0.42])) },
      { t: 0.18, pose: P(M_BODY, { root: [0, -0.05, -0.04], spine_01: [-0.12, 0, 0], spine_02: [-0.1, 0, 0], neck_01: [0.15, 0, 0], Head: [-0.15, 0, 0] }), ease: 'outQuad', ik: ik(at(M_STAFF, [0.22, 1.78, 0.18]), at(M_BELL, [-0.3, 1.75, 0.15])) },
      { t: 0.3, pose: P(M_BODY, { root: [0, -0.15, 0.04], spine_01: [0.42, 0, 0], spine_02: [0.15, 0, 0], neck_01: [-0.25, 0, 0], Head: [-0.1, 0, 0] }), ease: 'inQuad', ik: ik(at(M_STAFF, [0.26, 1.1, 0.58]), at(M_BELL, [-0.15, 1.3, 0.72])) },
      { t: 0.45, pose: P(M_BODY, { root: [0, -0.14, 0.04], spine_01: [0.4, 0, 0], spine_02: [0.14, 0, 0], neck_01: [-0.22, 0, 0] }), ease: 'linear', ik: ik(at(M_STAFF, [0.26, 1.08, 0.56]), at(M_BELL, [-0.15, 1.28, 0.7])) },
      { t: 0.9, pose: M_BODY, ease: 'inOut', ik: ik(M_STAFF, M_BELL) },
    ] },

  // Scribe: the quill writes in the air over the open book while the bar fills
  charge('LR_Book_Charge', S_BODY, S_QUILL, S_BOOK, (ph) => ik(at(S_QUILL, [0.02 + 0.07 * Math.cos(ph * 2), 1.3 + 0.04 * Math.sin(ph), 0.42]), S_BOOK)),
  channel('LR_Book_Channel', S_BODY, (ph) => ik(at(S_QUILL, [0.16, 1.48 + 0.03 * Math.sin(ph), 0.58]), at(S_BOOK, [-0.12, 1.32 + 0.02 * Math.sin(ph + 1), 0.4]))),
  // quick: the book is pulled in and the quill drawn back, then the book is thrust at the target cover first while the
  // quill slashes past it, the whole body leaning in
  { name: 'LR_Book_Quick', group: 'book', plant: LEGS, events: { hit: 0.12 },
    keys: [
      { t: 0, pose: S_BODY, ik: ik(S_QUILL, S_BOOK) },
      { t: 0.07, pose: P(S_BODY, { root: [0, -0.04, -0.03], spine_01: [0.04, 0.3, 0], spine_02: [-0.04, 0.12, 0], neck_01: [0, -0.25, 0] }), ease: 'outQuad', ik: ik(at(S_QUILL, [0.34, 1.62, 0.02]), at(S_BOOK, [-0.18, 1.2, 0.22])) },
      { t: 0.14, pose: P(S_BODY, { root: [0, -0.12, 0.08], spine_01: [0.3, -0.22, 0], spine_02: [0.1, -0.14, 0], neck_01: [-0.1, 0.2, 0] }), ease: 'inOut', ik: ik(at(S_QUILL, [0.02, 1.3, 0.76]), at(S_BOOK_OUT, [-0.16, 1.42, 0.62])) },
      { t: 0.28, pose: P(S_BODY, { root: [0, -0.11, 0.07], spine_01: [0.28, -0.2, 0], spine_02: [0.1, -0.12, 0] }), ease: 'outCubic', ik: ik(at(S_QUILL, [0.04, 1.26, 0.7]), at(S_BOOK_OUT, [-0.16, 1.4, 0.58])) },
      { t: 0.55, pose: S_BODY, ease: 'inOut', ik: ik(S_QUILL, S_BOOK) },
    ] },
  // big: the book lifts high and open, the quill hand sweeps a wide arc, then both thrust at the target
  { name: 'LR_Book_Big', group: 'book', plant: LEGS, events: { hit: 0.3 },
    keys: [
      { t: 0, pose: S_BODY, ik: ik(S_QUILL, S_BOOK) },
      { t: 0.18, pose: P(S_BODY, { root: [0, -0.05, -0.04], spine_01: [-0.1, 0.1, 0], spine_02: [-0.1, 0, 0], neck_01: [0.05, 0, 0], Head: [-0.2, 0, 0] }), ease: 'outQuad', ik: ik(at(S_QUILL, [0.5, 1.7, 0.0]), at(S_BOOK, [-0.18, 1.65, 0.25])) },
      { t: 0.3, pose: P(S_BODY, { root: [0, -0.14, 0.04], spine_01: [0.38, -0.05, 0], spine_02: [0.14, 0, 0], neck_01: [-0.2, 0, 0], Head: [-0.05, 0, 0] }), ease: 'inQuad', ik: ik(at(S_QUILL, [0.12, 1.42, 0.76]), at(S_BOOK_OUT, [-0.14, 1.42, 0.6])) },
      { t: 0.45, pose: P(S_BODY, { root: [0, -0.13, 0.04], spine_01: [0.36, -0.05, 0], spine_02: [0.13, 0, 0], neck_01: [-0.18, 0, 0] }), ease: 'linear', ik: ik(at(S_QUILL, [0.12, 1.4, 0.73]), at(S_BOOK_OUT, [-0.14, 1.4, 0.57])) },
      { t: 0.9, pose: S_BODY, ease: 'inOut', ik: ik(S_QUILL, S_BOOK) },
    ] },
];
