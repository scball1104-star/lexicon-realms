// BACKLOG 185 (partyfix): a step sounds when a foot lands. The landing points are read again from the clip file.
import fs from 'node:fs';
import { assert, eq } from './_helpers.mjs';
import { GAITS, gaitFor, stepMs, reportFeet, takeFeet, isSneaking } from '../../src/core/footfall.js';

/** Clip lengths from the GLB (the JSON chunk's accessor max times). */
function clipLengths() {
  const b = fs.readFileSync(new URL('../../assets3d/ual/UAL_clips.glb', import.meta.url));
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
  return Object.fromEntries(j.animations.map((a) => [a.name, Math.max(...a.samplers.map((s) => j.accessors[s.input].max[0]))]));
}
/** Play `clip` for `sec` at 60 frames a second as actors.js does; the times a step sounds. */
function play(id, clip, ts, sec, t0 = 0) {
  const at = [];
  for (let f = 0; f <= sec * 60; f++) { const t = f / 60; reportFeet(id, clip, (t0 + t * ts) % GAITS[clip].dur, t < 0.09 ? 0.2 : 1); if (takeFeet(id)) at.push(t); }
  return at;
}

export const tests = [
  { name: 'footsteps: the gait table matches the clip files (the library and ours, assets3d/anim/lr_clips.json)', fn() {
    const len = clipLengths();
    const J = JSON.parse(fs.readFileSync(new URL('../../assets3d/anim/lr_clips.json', import.meta.url), 'utf8'));
    for (const c of J.clips) len[c.n] = c.d;
    for (const [n, g] of Object.entries(GAITS)) assert(Math.abs(len[n] - g.dur) < 0.01, `${n}: ${len[n]} s in the file, ${g.dur} in the table`);
    // our run cycles say where their heels strike (tools/animforge/clips/run.mjs events.land)
    for (const c of J.clips) if (GAITS[c.n] && c.ev && c.ev.land) eq(JSON.stringify(GAITS[c.n].land), JSON.stringify(c.ev.land), c.n + ' landings');
  } },
  { name: 'footsteps: one sound per foot at every pace, at the pace the timer (2D, friends out of view) uses too', fn() {
    for (const [v, sneak] of [[4.5, 0], [3.15, 0], [2.25, 0], [5.85, 0], [3.15, 1]]) {
      const g = gaitFor(v, !!sneak), at = play(`p${v}${sneak}`, g.clip, g.ts, 10);
      const avg = (at.at(-1) - at[0]) / (at.length - 1) * 1000;
      assert(Math.abs(avg - stepMs(v, !!sneak)) < 25, `${v} m/s: ${avg} ms against ${stepMs(v, !!sneak)}`);
    }
    assert(stepMs(3.15) > stepMs(4.5) && stepMs(4.5) > stepMs(5.85), 'slower legs, slower steps');
  } },
  { name: 'footsteps: none while a clip fades in, standing, sitting or jumping; a stop in mid stride puts the foot down once; no body means the timer', fn() {
    assert(play('a', 'Jog_Fwd_Loop', 1, 0.3).length === 0, 'the first step waits for a real landing');
    reportFeet('a', 'Sword_Idle', 0); eq(takeFeet('a'), 1, 'the foot in the air comes down'); reportFeet('a', 'Sword_Idle', 0.1); eq(takeFeet('a'), 0, 'once');
    play('b', 'Jog_Fwd_Loop', 1, 0.3); reportFeet('b', null, 0); eq(takeFeet('b'), 0, 'a jump: nothing lands');
    for (let i = 0; i < 4; i++) takeFeet('b'); eq(takeFeet('b'), null, 'not posed lately: the timer'); eq(takeFeet('nobody'), null, 'never posed');
    assert(isSneaking({ auras: [{ id: 'inkblade_stealth' }] }) && !isSneaking({}), 'sneaking');
  } },
];
