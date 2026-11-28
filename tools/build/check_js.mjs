// Parses each file of a JSON list as an ES module without running it (tools/build/build_site.mjs runs this with
// --experimental-vm-modules). Prints JS_CHECK: files=<n> bad=<n>, and each failure above it.
import fs from 'node:fs';
import vm from 'node:vm';

const list = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
let bad = 0;
for (const f of list) {
  try { new vm.SourceTextModule(fs.readFileSync(f, 'utf8'), { identifier: f }); } catch (e) { bad++; console.log(`BAD ${f}: ${String(e && e.message).slice(0, 300)}`); }
}
console.log(`JS_CHECK: files=${list.length} bad=${bad}`);
