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
const S_BOOK = { p: [-0.12, 1.2, 0.32], z: [0.5, 0.85, 0.2], y: [0, 0.2, 1], pole: [-0.7, 0.9, -0.2] };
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
  // quick: the bell hand flicks out at the target
  { name: 'LR_Staff_Quick', group: 'staff', plant: LEGS, events: { hit: 0.12 },
    keys: [
      { t: 0, pose: M_BODY, ik: ik(M_STAFF, M_BELL) },
      { t: 0.07, pose: P(M_BODY, { spine_01: [0.02, -0.25, 0], spine_02: [0, -0.15, 0], neck_01: [0, 0.2, 0] }), ease: 'outQuad', ik: ik(M_STAFF, at(M_BELL, [-0.2, 1.35, 0.15])) },
      { t: 0.14, pose: P(M_BODY, { root: [0, -0.08, 0.06], spine_01: [0.22, 0.2, 0], spine_02: [0.08, 0.12, 0], neck_01: [-0.08, -0.2, 0] }), ease: 'inQuad', ik: ik(at(M_STAFF, [0.32, 1.15, 0.34]), at(M_BELL, [-0.08, 1.42, 0.7])) },
      { t: 0.26, pose: P(M_BODY, { root: [0, -0.08, 0.05], spine_01: [0.2, 0.18, 0], spine_02: [0.08, 0.1, 0] }), ease: 'linear', ik: ik(at(M_STAFF, [0.32, 1.15, 0.34]), at(M_BELL, [-0.09, 1.4, 0.66])) },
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
  { name: 'LR_Book_Quick', group: 'book', plant: LEGS, events: { hit: 0.12 },
    keys: [
      { t: 0, pose: S_BODY, ik: ik(S_QUILL, S_BOOK) },
      { t: 0.07, pose: P(S_BODY, { spine_01: [0.08, 0.25, 0], neck_01: [0, -0.2, 0] }), ease: 'outQuad', ik: ik(at(S_QUILL, [0.22, 1.45, 0.15]), S_BOOK) },
      { t: 0.14, pose: P(S_BODY, { root: [0, -0.08, 0.06], spine_01: [0.24, -0.2, 0], spine_02: [0.08, -0.12, 0], neck_01: [-0.05, 0.18, 0] }), ease: 'inQuad', ik: ik(at(S_QUILL, [0.1, 1.45, 0.72]), at(S_BOOK, [-0.14, 1.18, 0.28])) },
      { t: 0.26, pose: P(S_BODY, { root: [0, -0.08, 0.05], spine_01: [0.22, -0.18, 0], spine_02: [0.08, -0.1, 0] }), ease: 'linear', ik: ik(at(S_QUILL, [0.11, 1.43, 0.68]), at(S_BOOK, [-0.14, 1.18, 0.28])) },
      { t: 0.55, pose: S_BODY, ease: 'inOut', ik: ik(S_QUILL, S_BOOK) },
    ] },
  // big: the book lifts high and open, the quill hand sweeps a wide arc, then both thrust at the target
  { name: 'LR_Book_Big', group: 'book', plant: LEGS, events: { hit: 0.3 },
    keys: [
      { t: 0, pose: S_BODY, ik: ik(S_QUILL, S_BOOK) },
      { t: 0.18, pose: P(S_BODY, { root: [0, -0.05, -0.04], spine_01: [-0.1, 0.1, 0], spine_02: [-0.1, 0, 0], neck_01: [0.05, 0, 0], Head: [-0.2, 0, 0] }), ease: 'outQuad', ik: ik(at(S_QUILL, [0.5, 1.7, 0.0]), at(S_BOOK, [-0.18, 1.65, 0.25])) },
      { t: 0.3, pose: P(S_BODY, { root: [0, -0.14, 0.04], spine_01: [0.38, -0.05, 0], spine_02: [0.14, 0, 0], neck_01: [-0.2, 0, 0], Head: [-0.05, 0, 0] }), ease: 'inQuad', ik: ik(at(S_QUILL, [0.12, 1.42, 0.76]), at(S_BOOK, [-0.12, 1.4, 0.55])) },
      { t: 0.45, pose: P(S_BODY, { root: [0, -0.13, 0.04], spine_01: [0.36, -0.05, 0], spine_02: [0.13, 0, 0], neck_01: [-0.18, 0, 0] }), ease: 'linear', ik: ik(at(S_QUILL, [0.12, 1.4, 0.73]), at(S_BOOK, [-0.12, 1.38, 0.52])) },
      { t: 0.9, pose: S_BODY, ease: 'inOut', ik: ik(S_QUILL, S_BOOK) },
    ] },
];
