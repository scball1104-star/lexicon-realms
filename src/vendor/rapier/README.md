# Rapier 3D 0.21.0 (vendored)

- Version: 0.21.0, npm package `@dimforge/rapier3d-compat@0.21.0` (the -compat build: the .wasm is inlined as base64,
  so the game loads one ES module and no .wasm file). Apache-2.0 license (`LICENSE`, from the same package).
- Source: https://registry.npmjs.org/@dimforge/rapier3d-compat/-/rapier3d-compat-0.21.0.tgz, staged and hash-checked by the
  orchestrator 2026-12-25 (tarball sha512 matches the registry's dist.integrity
  `sha512-tCl1HPGwOhn5aCQbgqWbOH+Nx/5fnr3IPAnzQuR7zIhC/raqi2yxC6LhvZqjdI2El5hQgY5RDAwDrAjAi2FdPA==`). Scott's OK: 2026-12-25
  ("OK Rapier").
- `rapier3d-compat.min.js` is the package's `dist/rapier.mjs`, unmodified, byte for byte (renamed so the site build copies
  it as is, as it does `*.min.js`). sha512:
  `fccbf6d86a122fddc017f88024ba5286016e5a303e9ef1e03d840118856993abec0e06d8594342e60d81634978843031c1a9cbc068f3f97b4909601d53ca4993`
  (4,340,292 bytes). Its last line names a source map that is not vendored; only an open DevTools asks for it.
- Used only by src/render3d/phys/phys3d.js, which renderer3d.js loads with `?phys=1` on a desktop (src/render3d/gfx_flag.js
  physOn). With the flag off no player downloads it. Render-only: nothing it computes reaches src/sim.
