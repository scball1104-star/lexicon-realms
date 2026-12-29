// Species in the sim (slice 1, BACKLOG 249). The table arrives as content.species ONLY with ?species=1 (src/data/species.js
// applySpecies); without it every function here is a no-op, so the flag off is today's game.
//
//   speciesTraitMods(content, e)      the hero's species mods (tagged src 'species'), for data.js talentInfo
//   speciesMod(content, e, stat)      { add, mul } of the hero's species mods for one stat (the four utility hooks)
//   cleanSpeciesId(raw)               a stored id kept as it is (an unknown, newer id is never lost), or null
//
// An unknown or missing id plays as the table's default (Hearthkin). Pure: imports nothing.
export const cleanSpeciesId = (raw) => (typeof raw === 'string' && /^[a-z][a-z0-9_]{0,23}$/.test(raw) ? raw : null);

export function speciesEntry(content, e) {
  const S = content && content.species;
  if (!S || !e || e.kind !== 'player') return null;
  return (typeof e.species === 'string' && Object.hasOwn(S.list, e.species) ? S.list[e.species] : null) || S.list[S.def] || null;   // own keys only ('constructor' is not a people)
}
/** The id a hero plays as with the flag on (an unknown or missing id: the default); null with the flag off. */
export function speciesIdOf(content, e) { const s = speciesEntry(content, e); return s ? s.id : null; }

export function speciesTraitMods(content, e) {
  const s = speciesEntry(content, e);
  if (!s) return [];
  const out = [];
  for (const t of s.traits) for (const m of t.mods) out.push({ ...m, src: 'species' });
  return out;
}

export function speciesMod(content, e, stat) {
  let add = 0, mul = 1;
  const s = speciesEntry(content, e);
  if (!s) return { add, mul };
  for (const t of s.traits) for (const m of t.mods) {
    if (m.stat !== stat) continue;
    if (m.add != null) add += m.add;
    if (m.mul != null) mul *= m.mul;
  }
  return { add, mul };
}
