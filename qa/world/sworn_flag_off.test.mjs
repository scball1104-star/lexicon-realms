// wardencall2 (?sworn=1, the Sworn Company talent): with the flag off the game is exactly today's. The golden
// (sworn_flag_off.golden.json) was taken from live main d71ed90 (first 0b1754c; refreshed when duelistkit shipped), without any wardencall2 code, with qa/world/sworn_digest.mjs.
//   1. buildContent() hashes key by key to the golden (the Warden's Builds 2 data on its own key).
//   2. A flag-off Iron Marshal (level 25) calls his Ashsworn, taunts and fights: tick for tick today's (state hash every
//      50 ticks, his HUD block, his save).
//   3. applySworn() on one content object changes nothing shared: a fresh build and a fresh trace are still golden.
// Not covered on purpose: a HURT staying pet's save string now ends in ~<health> (wardencall2 item 1, not behind the flag);
// qa/tests/wardencall2.test.mjs tests that, and that unhurt pets save as today.
// Regenerate (only when today's game changes on purpose, never for Sworn Company work):
//   node qa/world/sworn_digest.mjs --print --root <git archive of the new main>, then keep its content and trace here
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assert, eq } from '../tests/_helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const golden = JSON.parse(fs.readFileSync(path.join(here, 'sworn_flag_off.golden.json'), 'utf8'));
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
let fresh = null;
const digests = () => (fresh || (fresh = JSON.parse(execFileSync(process.execPath, [path.join(here, 'sworn_digest.mjs'), '--print'], { cwd: ROOT, timeout: 170000, maxBuffer: 1 << 24 }).toString())));

export const tests = [
  { name: 'sworn flag off: buildContent() is key for key main d71ed90\'s content', fn() {
    const d = diff(golden.content, digests().content);
    eq(d.length, 0, `content keys changed with the flag off: ${d.join(', ')}`);
    assert(Object.keys(golden.content).length > 60 && golden.content['builds2.classes.warden'], 'the golden covers the whole content, the Warden on its own key');
  } },
  { name: 'sworn flag off: an Iron Marshal calls his Ashsworn, taunts and fights, tick for tick main\'s (hash, HUD, save)', fn() {
    const d = diff(golden.trace, digests().trace);
    eq(d.length, 0, `the flag-off world changed: ${d.join(', ')}`);
    assert(Object.keys(golden.trace).filter((k) => k[0] === 't').length >= 14, 'the trace has its hashes');
  } },
  { name: 'sworn flag off: applySworn() on one content object changes nothing shared (fresh build and trace still golden)', fn() {
    const { after } = digests();
    assert(after.sworn, 'the Sworn Company content module exists');
    eq(diff(golden.content, after.content).length, 0, 'the content applySworn was given is unchanged');
    eq(diff(golden.content, after.fresh).length, 0, 'a fresh buildContent() after it is unchanged');
    eq(diff(golden.trace, after.trace).length, 0, 'the flag-off world changed after applySworn');
  } },
];
