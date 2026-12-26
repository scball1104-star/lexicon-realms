# texforge

Lexicon Realms' own texture factory (lane gfxmat, 2026-12-24). Scott, 12/24: "If you can't alone, build an
application to do it." Every texforge texel is made here from layered periodic noise, Voronoi cells, droplet erosion
and weave, brick, board and tile patterns, so the sets are ours (CC0, like the rest of assets3d).

Later on 12/24 Scott OK'd free CC0 textures (GFX_BRIEF.md: polyhaven.com and ambientcg.com only, image files only).
`cc0_sets.json` names a scanned Poly Haven set for each texforge set it beats (ground, stone, wood, bark, plaster,
roof, brick, leather, cloth); metals, skin and the garment packs stay texforge. `cc0_fetch.py` brings the 2K JPG
originals into `qa/out/gfxmat/cc0_src/<asset>/` (gitignored, never shipped), `texforge.py cc0` packs them as WebP into
`assets3d/tex_hd/cc0/polyhaven/<asset>/`, lists them in the manifest next to the texforge set (`sets.<name>.cc0`,
`prefer: 'cc0'`), keeps texforge's 1K as the fallback, and writes `assets3d/tex_hd/cc0/CREDITS.md`.

```
python tools/texforge/texforge.py build [--low]                       every set at its shipped sizes into assets3d/tex_hd/
python tools/texforge/texforge.py build --sets stone --sizes 512 --out <scratch>   a trial (keeps other sizes)
python tools/texforge/texforge.py check [--seams]                      budget, files, seams (decodes every file with --seams)
python tools/texforge/texforge.py sheet --png <png>                    flat contact sheet (colour, normal, ORM, 2 x 2 wrap)
python tools/texforge/hd_shots.py --out <dir> --sheet --dump --perf 5  in-game stills off / HD, material dump, fps (heavy)
tools/texforge/sheet.html?size=1024                                    the 3D material sheet (tile + sphere per set, texforge and CC0)
python tools/texforge/cc0_fetch.py [--go]                              CC0 sets: dry run lists files, URLs, sizes; --go downloads
python tools/texforge/texforge.py cc0                                  pack the fetched CC0 sets, credits, manifest
```
In game, `?gfxsrc=tf` shows texforge's sets even where a CC0 set is preferred (for comparisons).

Last line of build and check: `TEXFORGE_DONE: sets= files= bytes= budget= seam_max= ok=`.

## Files

| file | what |
|---|---|
| `tf_core.py` | periodic fields on N x N: gradient noise, fBm, ridged, Voronoi (F1, F2, cell id), FFT blur, domain warp, droplet erosion, normal and AO from height, seam score |
| `recipes.py` | one function per set plus `META` (tile size in metres, height range, sheen / clearcoat hints) |
| `texforge.py` | the build: maps per set and size, WebP, `assets3d/tex_hd/manifest.json`, budget and seam check |
| `sheet.html` | every set on a tilted tile and a sphere in three.js with standard maps (proves the conventions) |
| `cc0_sets.json`, `cc0_fetch.py` | which scanned CC0 set stands in for which texforge set; the fetcher (image files only, checked by type and signature, bounded) |
| `hd_shots.py` | the game at 1920 x 1080: flag off, `?gfx=hd`, optional untouched base tree; material dump; fps |

## Sets

stone, cobble, dirt, grass_ground, sand, planks, bark, plaster, roof_tile, brick (1K and 2K: big surfaces seen up
close); iron, steel, gold, leather, wood, cloth_linen, cloth_wool, skin (1K: small or detail surfaces).

Per set and size: `<set>_<N>_c.webp` (base colour, sRGB; metals: the specular colour), `_n.webp` (normal, OpenGL
convention, +Y up the image, right for three's default `flipY`), `_orm.webp` (R ambient occlusion, G roughness,
B metalness: three's `aoMap`, `roughnessMap` and `metalnessMap` read exactly those channels, so one texture is all
three), `_h.webp` (height, 0 = deepest). The manifest gives each set's `tile_m` (metres one repeat covers),
`depth_m`, mean linear colour (for tinting a set to a surface's own palette), mean roughness and metalness.

Seamless: every field is periodic on the unit square and sampled at pixel centres, so a tile wraps exactly; the 1K and
2K sets show the same layout (2K adds the finer octaves). `check --seams` measures each file's wrap step against the
biggest step inside it (`seam <= 1.05`).

## Why WebP and not KTX2 / Basis

The vendored three.js (r170, `src/vendor/three/`) has no `KTX2Loader` and the repo has no Basis transcoder in its
`vendor/` trees, and the lane rules forbid downloading one. So the pack is high-quality WebP (colour q88, normal q90,
ORM q88, height q82) and the GPU builds the mipmaps on upload (three's default for power-of-two textures). If a
transcoder is vendored later, `texforge.py save()` is the one place to add a KTX2 writer.

## Budget

The whole of `assets3d/tex_hd/`, CC0 sets included, must stay within 50 MB (gfxmat's share of the 80 MB HD pack in
GFX_BRIEF.md; `BUDGET` in texforge.py; the gfxmat test checks it). It is
fetched only with the HD flag on, and only the sets a scene uses, at one size: 2K on a desktop GeForce or Radeon, 1K
otherwise (`?gfxtex=1k|2k` pins it; `materials_hd.js pickSize`).

## Runtime

`src/render3d/materials_hd.js`, imported by `renderer3d.js` only when `gfxHD()` is on. See its header for the modes
(tri-planar replace, detail over a kit's own maps, UV tiles, MeshPhysical clearcoat / sheen in place).
