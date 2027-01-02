// The heroes' summons, as bodies of their own (playtest 12/22: "the summon on the ranger is just a purple dot not a bird").
// Before this every one but the Ashsworn was the ink double's disc. All code-built or from bodies already in the game.
//
//   summonBody(L, e, ownerSpec) -> Promise<body | null>   for a snapshot object whose sprite is summon_*: a 'creature'
//     body for actors.js ({ type, c: { o, mats, height, lights, update(dt, st) } }); st.e, st.target (world, or null),
//     st.root (the actor's group) are read by the bird
//   inkOver(ch)        turns an assembled hero into an ink double of it (Mirrorshade, Afterimage, Mirage, Inkdouble)
//   groundSummon(e)    the bell or the well that stands in a healer's ring (Great Bell, Well of Names), or null
import * as THREE from '../vendor/three/three.module.min.js';
import { beastBody } from './creatures.js';
import { buildCreature } from './creature_kit.js';
import { RECIPES } from './creature_recipes.js';
import { radial } from './textures.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
const smooth = (k) => { const t = Math.max(0, Math.min(1, k)); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- the Sand Kestrel
/** One flat feathered panel from an outline in (x out along the wing, z back). */
function panel(pts, mat, thick = 0.012) {
  const s = new THREE.Shape(); pts.forEach(([x, z], i) => (i ? s.lineTo(x, z) : s.moveTo(x, z))); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }); g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, mat);
}
export function makeKestrel() {
  const back = std('#9c6c38'), pale = std('#d9c7a0'), dark = std('#33231a'), bar = std('#5e3c1e'), gold = std('#f0b428', { roughness: 0.4 }), eye = std('#0c0806', { roughness: 0.15 });
  const mats = [back, pale, dark, bar, gold, eye];
  for (const m of [back, pale, dark, bar]) m.side = THREE.DoubleSide;
  const o = new THREE.Group(), fly = new THREE.Group(); o.add(fly);
  const ball = (r, m, x, y, z, sx = 1, sy = 1, sz = 1, to = fly) => { const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m); b.position.set(x, y, z); b.scale.set(sx, sy, sz); to.add(b); return b; };
  ball(0.105, back, 0, 0.012, 0, 0.95, 0.85, 2.1);                       // body, faces +z
  ball(0.1, pale, 0, -0.02, 0.04, 0.92, 0.85, 1.85);                    // breast
  for (let i = 0; i < 9; i++) ball(0.012, bar, (i % 3 - 1) * 0.045, -0.1 + Math.abs(i % 3 - 1) * 0.014, 0.15 - Math.floor(i / 3) * 0.07, 1, 0.5, 1.8);   // streaks
  const head = new THREE.Group(); head.position.set(0, 0.075, 0.25); fly.add(head);
  ball(0.085, back, 0, 0.01, 0, 0.95, 0.95, 1.08, head); ball(0.075, pale, 0, -0.018, 0.018, 0.98, 0.8, 1.05, head);
  for (const s of [-1, 1]) {
    ball(0.019, eye, 0.062 * s, 0.022, 0.05, 1, 1, 1, head);
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.07, 0.02), dark); st.position.set(0.069 * s, -0.022, 0.044); head.add(st);   // the falcon's moustache
  }
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.06, 6), gold); beak.rotation.x = Math.PI / 2 + 0.5; beak.position.set(0, -0.006, 0.1); head.add(beak);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.03, 5), dark); tip.rotation.x = Math.PI; tip.position.set(0, -0.03, 0.118); head.add(tip);
  for (let i = 0; i < 4; i++) { const b = ball(0.03, bar, 0, 0.094 - Math.abs(i - 1.2) * 0.006, 0.12 - i * 0.075, 2.1, 0.3, 0.45); void b; }   // bars across the back
  // long tail: a fan with a dark band and a pale edge
  const tail = new THREE.Group(); tail.position.set(0, 0.01, -0.2); fly.add(tail);
  const quills = [];
  for (let i = -2; i <= 2; i++) {
    const q = new THREE.Group(); q.position.y = 0.002 * (2 - Math.abs(i)); tail.add(q); quills.push([q, i]);
    q.add(panel([[-0.024, 0], [0.024, 0], [0.034, 0.24], [-0.034, 0.24]], back)); q.add(panel([[-0.034, 0.24], [0.034, 0.24], [0.034, 0.29], [-0.034, 0.29]], dark)); q.add(panel([[-0.034, 0.29], [0.034, 0.29], [0.02, 0.32], [-0.02, 0.32]], pale));
  }
  // two-part pointed wings: an arm and a hand, hinged
  const wings = [-1, 1].map((s) => {
    const arm = new THREE.Group(); arm.position.set(0.075 * s, 0.05, 0.1); arm.scale.x = s; fly.add(arm);
    arm.add(panel([[0, -0.04], [0.26, -0.09], [0.28, 0.13], [0.14, 0.2], [0, 0.17]], back));
    const under = panel([[0.02, -0.03], [0.25, -0.075], [0.26, 0.1], [0.02, 0.13]], pale, 0.006); under.position.y = -0.008; arm.add(under);
    arm.add(panel([[0.02, 0.15], [0.14, 0.18], [0.27, 0.12], [0.27, 0.17], [0.14, 0.23], [0.02, 0.2]], dark));
    const hand = new THREE.Group(); hand.position.set(0.265, 0, 0); arm.add(hand);
    hand.add(panel([[0, -0.09], [0.16, -0.06], [0.42, 0.13], [0.22, 0.14], [0, 0.13]], back));
    hand.add(panel([[0.16, -0.055], [0.44, 0.15], [0.3, 0.16], [0.24, 0.2], [0.17, 0.18], [0.1, 0.2], [0, 0.17], [0, 0.11], [0.2, 0.1]], dark));
    return { arm, hand, s };
  });
  const legs = new THREE.Group(); legs.position.set(0, -0.1, -0.03); fly.add(legs);
  for (const s of [-1, 1]) {
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.11, 5), gold); l.position.set(0.045 * s, -0.045, 0); legs.add(l);
    for (const a of [-0.5, 0, 0.5]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.06), gold); t.position.set(0.045 * s + Math.sin(a) * 0.03, -0.1, Math.cos(a) * 0.03); t.rotation.y = a; legs.add(t); }
  }
  o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  fly.scale.setScalar(1.4);                                              // read at game zoom: about 0.75 m long, 2 m across
  return { o, fly, wings, tail, quills, head, legs, mats };
}
const HEAD_H = 1.7, PERCH_H = 0.31, DIVE = 0.75;
function kestrel() {
  const B = makeKestrel();
  const S = { up: 1, still: 0, yaw: null, bank: 0, phase: 0, tuck: 0 };
  const d = new THREE.Vector3();
  return {
    o: B.o, mats: B.mats, height: 1.9, lights: [], family: 'summon', state: S,
    update(dt, st) {
      const now = st.t, dive = st.attackT != null && now >= st.attackT && now - st.attackT < DIVE ? (now - st.attackT) / DIVE : null;
      // it settles by its hero once nothing has moved for a while, and is up again at once
      S.still = st.moving || dive != null || st.busy ? 0 : S.still + dt;
      S.up += ((S.still > 2.5 ? 0 : 1) - S.up) * Math.min(1, dt * (S.still > 2.5 ? 1.8 : 6));
      const up = smooth(S.up);
      const yaw = st.root ? st.root.rotation.y : 0;
      const turn = S.yaw == null ? 0 : Math.atan2(Math.sin(yaw - S.yaw), Math.cos(yaw - S.yaw)) / Math.max(dt, 1e-3);
      S.yaw = yaw; S.bank += (Math.max(-0.9, Math.min(0.9, -turn * 0.22)) * up - S.bank) * Math.min(1, dt * 7);
      let x = 0, z = 0, y = PERCH_H + (HEAD_H - PERCH_H) * up + Math.sin(now * 2.1) * 0.06 * up, pitch = 0, face = 0, tuck = 0;
      if (dive != null && st.target && st.root) {
        // down on the foe with the wings half shut, a strike, and back up to its place
        d.copy(st.target).sub(st.root.position);
        const c = Math.cos(-yaw), s = Math.sin(-yaw), lx = d.x * c + d.z * s, lz = -d.x * s + d.z * c;
        const k = dive < 0.42 ? smooth(dive / 0.42) : 1 - smooth((dive - 0.42) / 0.58);
        x = lx * k; z = lz * k; y += (0.95 - y) * k;
        face = Math.atan2(lx, lz) + (dive > 0.5 ? Math.PI * smooth((dive - 0.5) / 0.2) : 0);
        pitch = dive < 0.42 ? 0.75 * Math.sin((dive / 0.42) * Math.PI) : -0.45 * Math.sin(((dive - 0.42) / 0.58) * Math.PI);
        tuck = dive < 0.42 ? 0.55 * Math.sin((dive / 0.42) * Math.PI) : 0;
      }
      B.fly.position.set(x, y, z);
      B.fly.rotation.set(pitch - 0.8 * (1 - up), face, S.bank, 'YXZ');
      // wings: quick beats on the move and on the climb, a slow row when it hangs by its hero, folded along the back at rest
      S.phase += dt * (dive != null ? 20 : st.moving ? 13 : 9);
      const beat = Math.sin(S.phase), lag = Math.sin(S.phase - 0.9), fold = 1 - up, amp = (st.moving || dive != null ? 0.55 : 0.42) * up * (1 - tuck);
      for (const w of B.wings) {
        w.arm.rotation.set(0, w.s * (tuck * 0.6 + fold * 1.4), w.s * (0.12 * up + beat * amp) - w.s * fold * 0.25, 'YXZ');
        w.hand.rotation.set(0, tuck * 0.8 + fold * 0.1, lag * amp * 0.9 - 0.05 * up);
        w.arm.scale.set(w.s * (1 - fold * 0.25), 1, 1 - fold * 0.35);
      }
      const fan = (0.16 + 0.12 * Math.abs(S.bank)) * up + 0.02;
      for (const [q, i] of B.quills) q.rotation.y = i * fan;
      B.tail.rotation.x = 0.12 * up - 0.1;
      B.legs.rotation.x = up * (dive != null && dive > 0.25 && dive < 0.55 ? -0.7 : 1.25);
      B.legs.position.y = -0.1 + 0.03 * up;
      B.legs.rotation.x += 0.8 * (1 - up);                              // stands upright on its legs
      B.head.rotation.x = 0.75 * (1 - up) - pitch * 0.4; B.head.rotation.y = up < 0.2 ? Math.sin(now * 0.7) * 0.5 : 0;
    },
  };
}

// ---------------------------------------------------------------- Kindred Light
function kindredLight() {
  const warm = new THREE.MeshStandardMaterial({ color: '#c89a50', emissive: '#ffa840', emissiveIntensity: 0.62, roughness: 0.4 });
  const veil = new THREE.MeshStandardMaterial({ color: '#b87a34', emissive: '#e08a34', emissiveIntensity: 0.3, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6 });
  const face = std('#5a3a10');
  const halo = new THREE.SpriteMaterial({ map: radial('rgba(255,240,190,0.9)', 'rgba(255,190,90,0.25)'), color: '#ffd890', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.2 });
  const o = new THREE.Group(), body = new THREE.Group(); o.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), warm); head.position.y = 0.34; body.add(head);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), face); e.position.set(0.05 * s, 0.35, 0.14); e.scale.y = 1.6; body.add(e); }
  const robe = new THREE.Mesh(new THREE.LatheGeometry([[0.07, 0.24], [0.15, 0.12], [0.19, -0.05], [0.15, -0.22], [0.07, -0.38], [0.01, -0.5]].map(([r, y]) => new THREE.Vector2(r, y)), 18), veil); body.add(robe);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), warm); core.scale.y = 1.7; core.position.y = 0.02; body.add(core);
  const arms = [-1, 1].map((s) => { const a = new THREE.Group(); a.position.set(0.12 * s, 0.17, 0); a.scale.x = s; a.add(panel([[0, -0.03], [0.2, -0.07], [0.4, 0.03], [0.22, 0.07], [0, 0.05]], veil, 0.008)); body.add(a); return a; });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 6, 28), warm); ring.rotation.x = Math.PI / 2 - 0.2; ring.position.y = 0.55; body.add(ring);
  const motes = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.03), warm); o.add(m); return m; });
  const sp = new THREE.Sprite(halo); sp.scale.setScalar(1.3); sp.position.y = 0.1; body.add(sp);
  return {
    o, mats: [warm, veil, face, halo], height: 1.6, lights: [{ obj: core, color: '#ffd070', k: 0.6 }], family: 'summon',
    update(dt, st) {
      const t = st.t, hit = st.attackT != null && t - st.attackT < 0.4 && t >= st.attackT ? Math.sin(((t - st.attackT) / 0.4) * Math.PI) : 0;
      body.position.set(0, 0.95 + Math.sin(t * 1.8) * 0.07, hit * 0.35);
      body.rotation.x = (st.moving ? 0.25 : 0) + hit * 0.35;
      arms.forEach((a, i) => { a.rotation.z = Math.sin(t * 2.4) * 0.25 + 0.3 + hit * 0.8; void i; });
      warm.emissiveIntensity = 0.62 + hit * 1.2; robe.scale.x = 1 + Math.sin(t * 3) * 0.04; ring.rotation.z = t;
      motes.forEach((m, i) => { const a = t * 1.3 + i * 1.571; m.position.set(Math.cos(a) * 0.42, 0.9 + Math.sin(t * 1.7 + i) * 0.22, Math.sin(a) * 0.42); m.rotation.y = t * 2; });
    },
  };
}

// ---------------------------------------------------------------- the Ink Hound: the wolf's body, written in ink
async function inkHound(L) {
  const c = await beastBody(L, { f: 'wolf', tint: '#3a3550', eyes: '#c9a0ff', size: 0.8 });
  for (const m of c.mats) if (m.emissive && !(m.emissiveIntensity > 1.5)) { m.emissive = new THREE.Color('#3a1f90'); m.emissiveIntensity = 0.06; m.roughness = 0.25; }
  c.family = 'wolf'; c.o.scale.setScalar(0.85); c.height *= 0.85;
  return c;
}

// ---------------------------------------------------------------- a bonded beast (taming slice 1, ?tame=1 only)
// The wild foe's own kit body (e.beast: its mob template; an unknown one is the Briar Wolf), a size smaller, with the kit's
// collar part in leaf green: the bond mark. Its own recipe id, so the kit caches it apart from the wild one.
const BOND_GREEN = '#58b848';
function bondedBeast(e) {
  const base = RECIPES[e.beast] || RECIPES.briar_wolf;
  const recipe = { ...base, id: `${base.id}__bonded`, size: (base.size || 1) * 0.88, parts: [...(base.parts || []), 'collar'], palette: { ...(base.palette || {}), metal: BOND_GREEN } };
  const c = buildCreature(THREE, recipe);
  c.family = 'kit';
  return c;
}

export const isSummon3d = (e) => e.kind === 'object' && /^summon_(kestrel|light|hound|beast)$/.test(e.sprite || '');
export async function summonBody(L, e) {
  const c = e.sprite === 'summon_kestrel' ? kestrel() : e.sprite === 'summon_light' ? kindredLight() : e.sprite === 'summon_beast' ? bondedBeast(e) : await inkHound(L);
  return { type: 'creature', c, lights: c.lights, height: c.height, sig: 'obj' };
}

export function inkOver(ch) {
  const ink = new THREE.MeshStandardMaterial({ color: '#0e0824', emissive: '#3c1f96', emissiveIntensity: 0.09, roughness: 0.18, metalness: 0.1, transparent: true, opacity: 0.8 });
  ch.o.traverse((m) => { if (m.isMesh) m.material = ink; });
  ch.mats.push(ink);
}

export function groundSummon(e) {
  const g = new THREE.Group();
  if (e.template === 'mender_great_bell') {
    const brass = new THREE.MeshStandardMaterial({ color: '#d8a848', roughness: 0.35, metalness: 0.7, emissive: '#ffc860', emissiveIntensity: 0.35, side: THREE.DoubleSide });
    const swing = new THREE.Group(); swing.position.y = 2.5; g.add(swing);
    const bell = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.22, -0.03], [0.34, -0.2], [0.4, -0.6], [0.52, -0.95], [0.66, -1.1]].map(([r, y]) => new THREE.Vector2(r, y)), 24), brass); swing.add(bell);
    const clap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), brass); clap.position.y = -1.1; swing.add(clap);
    g.userData.summonTick = (now) => { swing.rotation.z = Math.sin(now * 3.14) * 0.3; };
  } else if (e.template === 'mender_well_of_names') {
    const stone = std('#c8bfa8'), glow = new THREE.MeshBasicMaterial({ color: '#fff1b8', transparent: true, opacity: 0.85 });
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34 + (i % 3) * 0.04, 0.2), stone); b.position.set(Math.cos(a) * 0.52, 0.17, Math.sin(a) * 0.52); b.rotation.y = Math.PI / 2 - a; g.add(b); }
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.46, 24), glow); water.rotation.x = -Math.PI / 2; water.position.y = 0.26; g.add(water);
    g.userData.summonTick = (now) => { glow.opacity = 0.7 + Math.sin(now * 2.5) * 0.15; };
  } else return null;
  g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  return g;
}
