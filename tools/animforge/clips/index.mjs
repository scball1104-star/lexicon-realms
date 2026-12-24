// Every AnimForge clip, in the brief's priority order (tools/animforge/build.mjs bakes them all).
import bow from './bow.mjs';
import warden from './warden.mjs';
import inkblade from './inkblade.mjs';
import cast from './cast.mjs';
import body from './body.mjs';
import run from './run.mjs';   // animpolish: run cycles built from foot paths
export const GROUPS = { bow, warden, inkblade, cast, body, run };
export const ALL = Object.values(GROUPS).flat();
