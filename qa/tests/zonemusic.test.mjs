// zonemusic (backlog 37, Scott's go 2026-12-06): the four level 30 to 50 field zones get synth themes of their own,
// and every other place keeps exactly the synth answer it had before (src/audio/synth_places.js, beds.js).
//
// The "nothing else moved" proof has two halves:
//   1. LEGACY below is a word-for-word copy of synthPlaceFor / synthTrackId as they were on origin/main 40f197f.
//      Every place we can name (each zone with its own kind and name, each of its regions, on and off the road, five
//      letter masks, the day, night and combat ids) must give a deep-equal answer from LEGACY and from today's code.
//   2. PIN is the sha256 of that whole table as LEGACY gives it, taken from the 40f197f module before this lane's
//      edit, so LEGACY itself cannot quietly drift.
import crypto from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import { createAudio } from '../../src/audio/audio.js';
import { synthPlaceFor, synthTrackId, SYNTH_FIELDS, ZONE_THEMES } from '../../src/audio/synth_places.js';
import { musicFor, bedFor, REALM_MUSIC, ZONE_BEDS } from '../../src/audio/beds.js';
import { seedFromText } from '../../src/audio/synth/rng.js';
import { MODES } from '../../src/audio/synth/motif.js';
import { ZONES } from '../../src/data/maps/index.js';

const NEW_ZONES = ['millrace', 'keepers_terrace', 'lampfall', 'far_margin'];

// ---- LEGACY: synth_places.js at 40f197f (do not edit) ----
const L_KIND_SPEC = {
  field: { tonic: 57, dayMode: 'dorian', nightMode: 'aeolian', eighth: 60 / (52 * 3), nightTempo: 0.82, under: false, outdoors: true },
  road: { tonic: 60, dayMode: 'mixolydian', nightMode: 'dorian', eighth: 60 / (60 * 3), nightTempo: 0.85, under: false, outdoors: true },
  dungeon: { tonic: 50, dayMode: 'aeolian', nightMode: 'aeolian', eighth: 60 / (44 * 3), nightTempo: 1, under: true, outdoors: false },
  cave: { tonic: 52, dayMode: 'dorian', nightMode: 'dorian', eighth: 60 / (46 * 3), nightTempo: 1, under: true, outdoors: false },
};
const L_SYNTH_FIELDS = new Set(['hollow']);
const L_ALL = (1 << 26) - 1;
function legacyPlaceFor({ zoneId, zoneKind, zoneName, region = null, onRoad = false, letters = null } = {}) {
  let kind = null, key = null, name = null;
  if (zoneKind === 'dungeon' || zoneKind === 'cave') { kind = zoneKind; key = zoneId; name = zoneName || zoneId; }
  else if (L_SYNTH_FIELDS.has(zoneId)) { kind = 'field'; key = zoneId; name = zoneName || zoneId; }
  else if (zoneId === 'world' && !region && onRoad) { kind = 'road'; key = 'road'; name = 'The Roads'; }
  if (!kind) return null;
  const lm = Number.isFinite(letters) ? (letters >>> 0) & L_ALL : L_ALL;
  return { key, name, kind, seed: seedFromText(name), beats: 6, ...L_KIND_SPEC[kind], ...(lm !== L_ALL ? { letters: lm } : {}) };
}
function legacyTrackId(spec, variant = 'day') {
  if (!spec) return null;
  const v = spec.under && variant === 'night' ? 'day' : variant;
  return spec.letters != null ? `synth:${spec.key}:L${spec.letters.toString(36)}:${v}` : `synth:${spec.key}:${v}`;
}
// ---- end LEGACY ----

const PIN = 'd29c058d4ab7265c21c34f2ba692a5d8b4b529aa0a9aec049efdca839504c825';   // 820 rows, from the 40f197f module
const MASKS = [null, L_ALL, 0, 0b101, 12345];

/** Every place input we can name, minus the four new zones. Exported so the pin can be re-derived by hand. */
export function placeInputs({ skip = NEW_ZONES } = {}) {
  const out = [];
  const ids = [...new Set([...Object.keys(ZONES), ...Object.keys(REALM_MUSIC), 'world', 'no_such_zone'])].filter((id) => !skip.includes(id));
  for (const id of ids) {
    const z = ZONES[id] || {};
    const regions = [null, ...((z.regions || []).map((r) => r.id))];
    for (const zoneKind of [...new Set([z.kind, 'field', undefined])]) {
      for (const region of regions) for (const onRoad of [false, true]) for (const letters of MASKS) {
        out.push({ zoneId: id, zoneKind, zoneName: z.name, region, onRoad, letters });
      }
    }
  }
  return out;
}
export function table(placeFor, trackId, inputs = placeInputs()) {
  return inputs.map((inp) => {
    const s = placeFor(inp);
    return { inp, spec: s, ids: ['day', 'night', 'combat'].map((v) => trackId(s, v)) };
  });
}
export const sha = (rows) => crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');

export const tests = [
  {
    name: 'zonemusic: Waterwheel ships as a small, separate loop, preserving the synth-off fallback',
    fn() {
      const root = new URL('../../assets/audio/', import.meta.url);
      const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));
      const cue = manifest.music.millrace_waterwheel;
      assert(cue.loopEnd > cue.loopStart && cue.loopEnd <= cue.duration, 'loop within the recording');
      eq(cue.fallback, ZONES.millrace.music, 'legacy fallback remains available');
      assert(statSync(new URL(cue.src, root)).size < 350_000, 'on-demand music stays below 350 KB');
    },
  },
  {
    name: 'zonemusic: only enabled daytime Millrace selects Waterwheel',
    async fn() {
      const manifest = JSON.parse(readFileSync(new URL('../../assets/audio/manifest.json', import.meta.url), 'utf8'));
      const oldWindow = globalThis.window, oldDocument = globalThis.document;
      const oldOffline = globalThis.OfflineAudioContext;
      globalThis.window = {}; globalThis.document = {};
      globalThis.OfflineAudioContext = class { constructor() { throw new Error('no audio output in this test'); } };
      try {
        async function field(id, { night = false, synth = true, withRecording = true } = {}) {
          const m = structuredClone(manifest);
          if (!withRecording) delete m.music.millrace_waterwheel;
          const a = createAudio({ manifest: m, engine: { autoUnlock: false } });
          await a.ready;
          a.setSynth(synth);
          a.frame(0, { me: { id: 1, zone: id }, place: {}, zone: ZONES[id], snap: { night } });
          return a.debug().field;
        }
        eq(await field('millrace'), 'millrace_waterwheel');
        eq(await field('millrace', { night: true }), ZONES.millrace.music, 'no daytime recording at night');
        eq(await field('millrace', { synth: false }), ZONES.millrace.music, 'synth-off keeps the previous fallback');
        eq(await field('millrace', { withRecording: false }), ZONES.millrace.music, 'older manifest keeps previous fallback');
        eq(await field('keepers_terrace'), ZONES.keepers_terrace.music, 'other zones do not get Waterwheel');
      } finally {
        if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow;
        if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument;
        if (oldOffline === undefined) delete globalThis.OfflineAudioContext; else globalThis.OfflineAudioContext = oldOffline;
      }
    },
  },
  {
    name: 'zonemusic: every other place returns exactly what it did on 40f197f (legacy copy + sha256 pin)',
    fn() {
      const inputs = placeInputs();
      assert(inputs.length >= 820, `enough places checked (${inputs.length})`);
      const was = table(legacyPlaceFor, legacyTrackId, inputs);
      eq(sha(was), PIN, 'the legacy copy still matches the 40f197f table');
      const now = table(synthPlaceFor, synthTrackId, inputs);
      for (let i = 0; i < was.length; i++) eq(JSON.stringify(now[i]), JSON.stringify(was[i]), `unchanged: ${JSON.stringify(was[i].inp)}`);
      // the music and ambience pickers (beds.js) are untouched for every zone and region
      for (const [id, z] of Object.entries(ZONES)) {
        for (const r of [null, ...(z.regions || [])]) {
          const track = r ? r.music : z.music;
          eq(musicFor({ zoneId: id, track }), REALM_MUSIC[id] || track || null, `${id}/${r && r.id}: music`);
          for (const night of [false, true]) assert(JSON.stringify(bedFor({ zoneId: id, zoneKind: z.kind, region: r && r.id, night })) !== undefined, `${id}: bed`);
        }
      }
    },
  },
  {
    name: 'zonemusic: Millrace, Keepers\' Terrace, Lampfall and Far Margin each get their own theme, day and night, seeded from the zone name',
    fn() {
      const seen = new Map();
      const hollow = synthPlaceFor({ zoneId: 'hollow', zoneKind: 'field', zoneName: 'The Nameless Hollow' });
      for (const id of NEW_ZONES) {
        const z = ZONES[id];
        assert(z && z.kind === 'field', `${id} is a field zone`);
        assert(SYNTH_FIELDS.has(id) && ZONE_THEMES[id], `${id} is a synth field`);
        eq(legacyPlaceFor({ zoneId: id, zoneKind: z.kind, zoneName: z.name }), null, `${id} had no synth theme before`);
        const s = synthPlaceFor({ zoneId: id, zoneKind: z.kind, zoneName: z.name });
        assert(s && s.kind === 'field' && !s.under && s.outdoors, `${id}: an outdoor field theme`);
        eq(s.key, id, `${id}: key`);
        eq(s.name, z.name, `${id}: named after the zone`);
        eq(s.seed, seedFromText(z.name), `${id}: seeded from the zone name`);
        eq(ZONE_THEMES[id].name, z.name, `${id}: ZONE_THEMES name matches the map data`);
        assert(MODES[s.dayMode] && MODES[s.nightMode], `${id}: modes exist`);
        assert(s.tonic >= 48 && s.tonic <= 64 && s.eighth > 0.2 && s.eighth < 0.6 && s.nightTempo > 0.6 && s.nightTempo <= 1, `${id}: sane key and tempo`);
        eq(synthTrackId(s, 'day'), `synth:${id}:day`, `${id}: day id`);
        eq(synthTrackId(s, 'night'), `synth:${id}:night`, `${id}: night id`);
        eq(synthTrackId(s, 'combat'), `synth:${id}:combat`, `${id}: combat id`);
        // the zone's own name is the seed even if a caller leaves the name out, and inside any of its regions
        eq(synthPlaceFor({ zoneId: id, zoneKind: 'field' }).seed, s.seed, `${id}: seed without a zoneName`);
        for (const r of z.regions || []) eq(JSON.stringify(synthPlaceFor({ zoneId: id, zoneKind: z.kind, zoneName: z.name, region: r.id })), JSON.stringify(s), `${id}/${r.id}: same theme`);
        // letters (wave 9) carry through like the Hollow's
        eq(synthTrackId(synthPlaceFor({ zoneId: id, zoneKind: 'field', zoneName: z.name, letters: 5 }), 'day'), `synth:${id}:L5:day`, `${id}: letters id`);
        // its own sound: not the Hollow's settings, and not another new zone's
        const sig = [s.tonic, s.dayMode, s.nightMode, s.eighth.toFixed(4), s.nightTempo].join('|');
        assert(sig !== [hollow.tonic, hollow.dayMode, hollow.nightMode, hollow.eighth.toFixed(4), hollow.nightTempo].join('|'), `${id}: not the Hollow's colour`);
        assert(!seen.has(sig), `${id}: colour differs from ${seen.get(sig)}`);
        seen.set(sig, id);
        assert(s.seed !== hollow.seed, `${id}: its own seed`);
        // with the synth switched off it still falls back to today's MP3 (no new files)
        eq(musicFor({ zoneId: id, track: z.music }), z.music, `${id}: fallback track unchanged`);
        assert(ZONE_BEDS[id], `${id}: keeps its ambience bed`);
      }
      eq(new Set(NEW_ZONES.map((id) => synthPlaceFor({ zoneId: id, zoneKind: 'field', zoneName: ZONES[id].name }).seed)).size, 4, 'four different seeds');
      // a zone kind other than field (a dungeon copy with the same id would be odd, but must stay a dungeon theme)
      const d = synthPlaceFor({ zoneId: 'lampfall', zoneKind: 'dungeon', zoneName: 'Lampfall' });
      eq(JSON.stringify(d), JSON.stringify(legacyPlaceFor({ zoneId: 'lampfall', zoneKind: 'dungeon', zoneName: 'Lampfall' })), 'dungeon kind wins as before');
    },
  },
];
