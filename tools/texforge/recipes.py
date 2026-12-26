"""texforge recipes: one function per material set. Each takes N (pixels per side) and returns a dict

    color  N x N x 3 linear RGB (base colour; metals: the specular colour)
    height N x N in [0, 1] (0 = deepest, 1 = highest; the physical range is the recipe's depth_m)
    rough  N x N roughness in [0, 1]
    metal  N x N metalness in [0, 1]
    ao     optional N x N (otherwise made from the height)

and META[name] gives tile_m (metres one tile covers in game), depth_m (height range in metres), sheen / clearcoat hints
for the runtime material, and a one-line note. Every recipe draws from periodic fields only (tf_core), with fixed
seeds, so the result tiles and the 1K and 2K sets show the same layout.
"""
import math

import numpy as np
from PIL import Image, ImageDraw

import tf_core as T

F = np.float32


def octs(N, base, finest=3.0):
    """Octaves from a base period until the finest lattice cell is about `finest` pixels."""
    return max(1, int(math.floor(math.log2(N / finest / base))) + 1)


def lines_layer(N, segs, width_px, mode='max', init=0.0, wrap=True):
    """Rasterise line segments into an N x N float layer. segs: list of (x0, y0, x1, y1, value) in unit-square units.
    mode 'max' keeps the largest value at a pixel, 'over' paints in order. Wraps across the edges (tileable)."""
    img = Image.new('F', (N, N), init)
    d = ImageDraw.Draw(img)
    w = max(1, int(round(width_px)))
    offs = [(ox, oy) for ox in (-1, 0, 1) for oy in (-1, 0, 1)] if wrap else [(0, 0)]
    if mode == 'max':
        # sort by value so the largest is drawn last
        segs = sorted(segs, key=lambda s: s[4])
    for x0, y0, x1, y1, v in segs:
        for ox, oy in offs:
            ax, ay, bx, by = (x0 + ox) * N, (y0 + oy) * N, (x1 + ox) * N, (y1 + oy) * N
            if max(ax, bx) < -w or min(ax, bx) > N + w or max(ay, by) < -w or min(ay, by) > N + w:
                continue
            d.line([(ax, ay), (bx, by)], fill=float(v), width=w)
    return np.asarray(img, F)


def finish_noise(N, seed, period=None, amp=1.0):
    """Fine grain: the top octaves only (detail the 1K set lacks shows up in the 2K one)."""
    p = period or max(8, N // 32)
    return T.fbm(N, p, seed, octaves=octs(N, p)) * F(amp)


META = {}


def meta(name, **k):
    META[name] = k


# ------------------------------------------------------------------ stone: weathered natural rock face
meta('stone', tile_m=2.0, depth_m=0.06, note='weathered rock: fractured facets, eroded runnels, lichen, grit')


def stone(N):
    U, V = T.grid(N)
    Wu, Wv = T.warp(N, 0.035, 4, 11)
    vo = T.voronoi(N, 6, 12, jitter=0.95, UV=(Wu, Wv))
    # each fracture cell is a tilted plane plus its own offset: faceted rock
    rx = T.cell_rand(vo['id'], 13, vo['n']) - 0.5
    ry = T.cell_rand(vo['id'], 14, vo['n']) - 0.5
    ro = T.cell_rand(vo['id'], 15, vo['n'])
    du = ((Wu - vo['px'] + 0.5) % 1) - 0.5
    dv = ((Wv - vo['py'] + 0.5) % 1) - 0.5
    facet = rx * du * 6 + ry * dv * 6 + ro * 0.5
    edge = T.smoothstep(0.0, 0.12, vo['f2'] - vo['f1'])
    cmask = T.smoothstep(0.35, 0.65, T.norm01(T.fbm(N, 5, 25, 4)))
    crack = (1 - T.smoothstep(0.0, 0.03, vo['f2'] - vo['f1'])) * cmask
    base = T.fbm(N, 3, 16, octaves=octs(N, 3))
    big = T.norm01(facet * 0.45 + base * 0.75) * (0.85 + 0.15 * edge) - crack * 0.2
    # weathering: droplet erosion at a fixed working size, then the fine grain on top
    W0 = 384
    small = T.resize_periodic(big, W0)
    er = T.erode(T.norm01(small), 17, droplets=40000, steps=40)
    ero = T.resize_periodic(T.blur(er - T.norm01(small), 1.2), N)   # blurred before the upsample: no bilinear steps
    h = T.norm01(big) + ero * 1.4 + finish_noise(N, 18, amp=0.06) + T.ridged(N, 16, 19, octaves=octs(N, 16)) * 0.05
    h = T.norm01(h)
    cav = T.curvature(h, 3)
    # colour: grey with warm and cool cells, dark grit in the low parts, lichen patches, paler worn edges
    tone = T.cell_rand(vo['id'], 20, vo['n'])
    c = T.ramp(T.norm01(T.fbm(N, 5, 21, 4)) * 0.7 + tone * 0.3, [(0, '#5f5a55'), (0.45, '#7c766d'), (0.75, '#8d877c'), (1, '#9a968e')])
    cool = T.ramp(tone, [(0, '#6c7076'), (1, '#80848a')])
    c = T.mix(c, cool, (T.cell_rand(vo['id'], 22, vo['n']) > 0.6).astype(F) * 0.5)
    c = c * (0.86 + 0.28 * h)[..., None]
    c = T.mix(c, c * T.hexc('#c4b7a0') * 1.4, T.smoothstep(0.2, 0.8, cav))
    c = T.mix(c, T.hexc('#2e2a25') * np.ones_like(c), T.smoothstep(-0.2, -0.85, cav) * 0.7 + crack * 0.4)
    lich_m = T.smoothstep(0.42, 0.62, T.norm01(T.fbm(N, 6, 23, octs(N, 6))))
    lich_m *= T.smoothstep(0.35, 0.7, h)
    spots = T.smoothstep(0.55, 0.75, T.norm01(T.fbm(N, 48, 24, octs(N, 48))))
    lich = T.mix(T.hexc('#8e9a62') * np.ones_like(c), T.hexc('#b3b08a') * np.ones_like(c), spots)
    c = T.mix(c, lich, lich_m * 0.75)
    rough = np.clip(0.8 + 0.12 * (1 - h) + lich_m * 0.08 - T.smoothstep(0.3, 1, cav) * 0.12, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ cobble: rounded setts in packed earth joints
meta('cobble', tile_m=2.0, depth_m=0.05, note='rounded cobbles, worn tops, earth and grit in the joints')


def cobble(N):
    Wu, Wv = T.warp(N, 0.012, 8, 31)
    vo = T.voronoi(N, 9, 32, jitter=0.8, UV=(Wu, Wv))
    e = (vo['f2'] - vo['f1'])
    r = T.cell_rand(vo['id'], 33, vo['n'])
    dome = np.sqrt(T.smoothstep(0.02, 0.38, e))
    top = dome * (0.82 + 0.18 * r)
    surf = T.fbm(N, 24, 34, octaves=octs(N, 24)) * 0.06
    joint = 1 - T.smoothstep(0.02, 0.07, e)
    soil = T.fbm(N, 40, 35, octaves=octs(N, 40)) * 0.05 + 0.05
    h = np.maximum(top + surf * dome, soil * joint + 0.02)
    h = T.norm01(h)
    cav = T.curvature(h, 2)
    # stones: grey, blue-grey, warm sandstone and a few dark basalt
    pick = T.cell_rand(vo['id'], 36, vo['n'])
    pal = np.stack([T.hexc(x) for x in ('#7d7871', '#6f7378', '#8f7f69', '#4e4b48', '#857a6f')])
    idx = np.minimum((pick * len(pal)).astype(int), len(pal) - 1)
    c = pal[idx] * (0.85 + 0.3 * T.cell_rand(vo['id'], 37, vo['n']))[..., None]
    c = c * (0.9 + 0.2 * T.norm01(T.fbm(N, 30, 38, octs(N, 30))))[..., None]
    polish = T.smoothstep(0.75, 1.0, top)
    c = T.mix(c, c * 1.18, polish)
    dirt = T.ramp(T.norm01(T.fbm(N, 20, 39, 4)), [(0, '#3b3026'), (1, '#5a4a38')])
    c = T.mix(c, dirt, T.smoothstep(0.6, 0.15, dome))
    c = T.mix(c, c * 0.7, T.smoothstep(0.0, -0.8, cav) * 0.5)
    rough = np.clip(0.72 - polish * 0.2 + joint * 0.25 + T.fbm(N, 16, 40, 4) * 0.05, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ dirt: packed earth with pebbles and dry cracks
meta('dirt', tile_m=2.0, depth_m=0.03, note='packed earth: eroded runnels, pebbles, dry cracks, damp hollows')


def dirt(N):
    base = T.norm01(T.fbm(N, 3, 51, octaves=4))
    W0 = 384
    er = T.erode(T.resize_periodic(base, W0), 52, droplets=50000, steps=40)
    ero = T.resize_periodic(T.blur(er, 1.0), N)
    h = T.norm01(ero) * 0.6 + T.fbm(N, 20, 53, octs(N, 20)) * 0.12
    # crumbly clods: small cells, each its own height, soft edges
    cl = T.voronoi(N, 110, 61, jitter=1.0, UV=T.warp(N, 0.004, 32, 62))
    clod = T.blur(T.cell_rand(cl['id'], 63, cl['n']) * T.smoothstep(0.0, 0.5, cl['f2'] - cl['f1']), N / 1024 * 1.5)
    clod = clod * T.smoothstep(0.35, 0.75, T.norm01(T.fbm(N, 6, 65, 3)))   # patches of crumb, not a crazed sheet
    h = h + clod * 0.12
    # pebbles: irregular (warped cells), varied sizes, a few of them
    vo = T.voronoi(N, 34, 54, jitter=0.9, UV=T.warp(N, 0.006, 24, 64))
    pr = T.cell_rand(vo['id'], 55, vo['n'])
    rad = 0.12 + 0.3 * T.cell_rand(vo['id'], 56, vo['n']) ** 2
    peb = (pr < 0.14) * np.sqrt(np.clip(1 - vo['f1'] / rad, 0, 1))
    h = h + peb * 0.35
    # dry cracks in the high, dry parts
    vc = T.voronoi(N, 7, 57, jitter=1.0, UV=T.warp(N, 0.02, 10, 58))
    crack = (1 - T.smoothstep(0.0, 0.025, vc['f2'] - vc['f1'])) * T.smoothstep(0.5, 0.7, T.norm01(ero))
    h = T.norm01(h - crack * 0.18)
    cav = T.curvature(h, 3)
    damp = T.smoothstep(0.45, 0.2, T.norm01(T.blur(h, N / 64)))
    c = T.ramp(T.norm01(T.fbm(N, 5, 59, 5)), [(0, '#4f3b2a'), (0.5, '#6b5139'), (1, '#806650')])
    c = T.mix(c, c * 0.62, damp)
    pc = T.ramp(T.cell_rand(vo['id'], 60, vo['n']), [(0, '#4a4038'), (0.4, '#5e544a'), (0.8, '#76695a'), (1, '#8a7e6e')])
    c = c * (0.94 + 0.14 * clod)[..., None]
    c = T.mix(c, pc, (peb > 0.02).astype(F) * np.clip(peb * 3, 0, 1))
    c = T.mix(c, c * 0.55, crack)
    c = T.mix(c, c * 1.12, T.smoothstep(0.2, 0.9, cav) * 0.6)
    rough = np.clip(0.92 - damp * 0.28 - (peb > 0.05) * 0.12, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ grass_ground: short turf over soil
meta('grass_ground', tile_m=1.5, depth_m=0.03, sheen=0.3, note='short turf: thousands of blades over soil and thatch')


def grass_ground(N):
    rng = np.random.default_rng(71)
    soil = T.norm01(T.fbm(N, 6, 72, octs(N, 6)))
    clump = T.norm01(T.fbm(N, 5, 73, 4))
    # blades: short strokes, mostly upright in the picture with a lean, longer where clumps are dense
    n = 26000
    x = rng.random(n)
    y = rng.random(n)
    cl = T.sample(clump, x.astype(F), y.astype(F))
    keep = rng.random(n) < (0.35 + 0.65 * cl)
    x, y, cl = x[keep], y[keep], cl[keep]
    m = len(x)
    lean = rng.normal(0, 0.55, m) + (T.sample(T.fbm(64, 2, 74, 2), x.astype(F), y.astype(F)) * 1.2)
    ln = (0.012 + 0.02 * rng.random(m)) * (0.7 + 0.6 * cl)
    hue = rng.random(m)
    segs_h, segs_c = [], []
    for i in range(m):
        a = -math.pi / 2 + lean[i]
        px, py = x[i], y[i]
        for k in range(3):                  # three pieces, rising toward the tip
            nx = px + math.cos(a) * ln[i] / 3
            ny = py + math.sin(a) * ln[i] / 3
            v = 0.35 + 0.65 * (k + 1) / 3
            segs_h.append((px, py, nx, ny, v * (0.75 + 0.25 * cl[i])))
            segs_c.append((px, py, nx, ny, hue[i] * 0.8 + 0.2 * (k + 1) / 3))
            px, py = nx, ny
            a += lean[i] * 0.25
    w = max(1.0, N / 700)
    order = np.argsort([s[4] for s in segs_h])
    hl = lines_layer(N, [segs_h[j] for j in order], w, mode='over', init=-1)
    cl_l = lines_layer(N, [segs_c[j] for j in order], w, mode='over', init=-1)
    blade = (hl >= 0).astype(F)
    hb = np.where(blade > 0, hl, 0)
    h = soil * 0.25 + hb * 0.75
    h = T.norm01(T.blur(h, N / 2048))
    soil_c = T.ramp(soil, [(0, '#2f2517'), (1, '#4a3a26')])
    thatch = T.ramp(T.norm01(T.fbm(N, 30, 75, octs(N, 30))), [(0, '#5d5435'), (1, '#8a7c4e')])
    base = T.mix(soil_c, thatch, T.smoothstep(0.4, 0.7, T.norm01(T.fbm(N, 12, 76, 5))))
    gc = T.ramp(np.clip(cl_l, 0, 1), [(0, '#2f4a1c'), (0.35, '#3f5f22'), (0.7, '#5c7a2e'), (0.88, '#7f8f3c'), (1, '#9a9550')])
    dry = T.smoothstep(0.55, 0.8, T.norm01(T.fbm(N, 4, 77, 4)))
    gc = T.mix(gc, gc * T.hexc('#d8c890') * 2.0, dry * 0.35)
    c = T.mix(base, gc, blade)
    c = c * (0.7 + 0.45 * h)[..., None]
    rough = np.clip(0.88 - blade * 0.12 + dry * 0.05, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ sand: wind ripples, grains, a few shells
meta('sand', tile_m=2.0, depth_m=0.02, note='wind ripples, coarse grains in the troughs, scattered shell bits')


def sand(N):
    U, V = T.grid(N)
    Wu, Wv = T.warp(N, 0.03, 3, 81)
    k = 22                                   # ripples per tile (integer: periodic)
    ph = (Wv * k + T.fbm(N, 4, 82, 3) * 0.6)
    saw = ph - np.floor(ph)
    rip = np.where(saw < 0.7, saw / 0.7, (1 - saw) / 0.3)        # long gentle side, short steep side
    rip = T.smoothstep(0, 1, rip)
    amp = 0.5 + 0.5 * T.norm01(T.fbm(N, 3, 83, 3))
    grain = T.fbm(N, N // 6, 84, octaves=2) * 0.08
    h = T.norm01(rip * amp + T.fbm(N, 4, 85, 4) * 0.4 + grain)
    trough = T.smoothstep(0.35, 0.05, rip)
    c = T.ramp(T.norm01(T.fbm(N, 6, 86, 4)), [(0, '#a28a64'), (0.5, '#b89f76'), (1, '#c9b38a')])
    c = T.mix(c, c * T.hexc('#8a7a64') * 2.4, trough * 0.45)
    speck = T.norm01(T.fbm(N, N // 4, 87, 2))
    c = c * (0.85 + 0.3 * speck)[..., None]
    vo = T.voronoi(N, 30, 88, jitter=1)
    shell = (T.cell_rand(vo['id'], 89, vo['n']) < 0.05) * (vo['f1'] < 0.12)
    c = T.mix(c, T.hexc('#e8e0d0') * np.ones_like(c), shell.astype(F))
    h = T.norm01(h + shell * 0.15)
    rough = np.clip(0.9 + trough * 0.06 - shell * 0.3, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ planks: weathered wood boards
meta('planks', tile_m=2.0, depth_m=0.012, note='boards with grain, growth rings, knots, butt joints, nails, grey weathering')


def wood_grain(U, V, N, seed, along='u', rings=30.0):
    """Wood figure along U (default): long stretched noise plus growth rings from a pith line under the board."""
    if along == 'u':
        a, b = U, V
    else:
        a, b = V, U
    n1 = T.fbm(N, None, seed, octaves=octs(N, 32, 2), sx=(2, 32) if along == 'u' else (32, 2), UV=(U, V))
    dist = (b * rings + n1 * 1.6 + T.fbm(N, None, seed + 1, 3, sx=(4, 8) if along == 'u' else (8, 4), UV=(U, V)) * 0.8)
    ring = dist - np.floor(dist)
    late = T.smoothstep(0.55, 0.95, ring)                    # dark late-wood band
    fine = T.fbm(N, None, seed + 2, octaves=octs(N, 128, 2), sx=(4, 256) if along == 'u' else (256, 4), UV=(U, V))
    return late, fine, n1


def planks(N):
    U, V = T.grid(N)
    rows = 10
    rng = np.random.default_rng(91)
    row = np.floor(V * rows).astype(int)
    fv = V * rows - row
    # butt joints: 1 or 2 per row at random places (the row wraps, so one joint per row is a board of tile length)
    cuts = [sorted(rng.random(rng.integers(1, 3))) for _ in range(rows)]
    board = np.zeros_like(U, dtype=np.int64)
    joint_d = np.full(U.shape, 1.0, F)
    for r in range(rows):
        m = row == r
        cs = cuts[r]
        u = U[m]
        idx = np.searchsorted(cs, u) % len(cs)
        board[m] = r * 4 + idx
        d = np.min(np.stack([np.minimum(np.abs(u - c), 1 - np.abs(u - c)) for c in cs]), 0)
        joint_d[m] = d
    br = np.random.default_rng(92).random(rows * 4).astype(F)[board]
    br2 = np.random.default_rng(93).random(rows * 4).astype(F)[board]
    # each board its own grain offset: shift the coordinates per board
    late, fine, n1 = wood_grain((U + br * 0.37) % 1, (V + br2 * 0.11) % 1, N, 94, 'u', rings=24 + 20 * 0.5)
    gap = 1 - T.smoothstep(0.0, 0.018, np.minimum(fv, 1 - fv))
    jgap = 1 - T.smoothstep(0.0, 0.0035, joint_d)
    cup = 1 - (2 * fv - 1) ** 2                                   # boards cup a little
    # knots: a few per tile, rings bend round them
    kn = T.voronoi(N, 5, 95, jitter=0.9, sx=(3, rows), UV=(U, V))
    knot_on = T.cell_rand(kn['id'], 96, kn['n']) < 0.25
    kd = np.sqrt(((((U - kn['px'] + 0.5) % 1) - 0.5) * 3) ** 2 + ((((V - kn['py'] + 0.5) % 1) - 0.5) * rows) ** 2)
    knot = knot_on * (1 - T.smoothstep(0.08, 0.2, kd))
    knot_ring = knot_on * T.smoothstep(0.6, 0.0, kd) * (0.5 + 0.5 * np.cos(kd * 60))
    h = 0.55 + 0.14 * cup - 0.16 * T.blur(late, 2.5 * N / 1024) + 0.1 * fine - 0.3 * np.maximum(gap, jgap) - 0.06 * knot   # grain reads in the normal, not only the joints
    h += T.fbm(N, 40, 97, octs(N, 40)) * 0.02
    h = T.norm01(np.clip(h, 0, 1))
    # nails near each joint, two per board end
    nails = np.zeros_like(U)
    for r in range(rows):
        for cpos in cuts[r]:
            for side in (-1, 1):
                for yy in (0.28, 0.72):
                    cx = (cpos + side * 0.012) % 1
                    cy = (r + yy) / rows
                    dd = np.sqrt((((U - cx + 0.5) % 1 - 0.5) * N) ** 2 + (((V - cy + 0.5) % 1 - 0.5) * N) ** 2)
                    nails = np.maximum(nails, 1 - T.smoothstep(N * 0.0035, N * 0.0055, dd))
    tone = br
    wood = T.ramp(np.clip(0.25 + 0.5 * tone + 0.15 * n1, 0, 1), [(0, '#5a3c24'), (0.5, '#7a5533'), (1, '#93683f')])
    wood = T.mix(wood, wood * 0.62, late * 0.55)
    wood = wood * (0.88 + 0.24 * T.norm01(fine))[..., None]
    wood = T.mix(wood, wood * 0.55, knot + knot_ring * 0.3)
    weather = T.smoothstep(0.45, 0.85, T.norm01(T.fbm(N, 4, 98, 4)) * 0.6 + br2 * 0.4)
    grey = T.hexc('#8a8378') * (0.8 + 0.4 * fine[..., None] * 0 + 0.0)
    wood = T.mix(wood, grey * np.ones_like(wood) * (0.85 + 0.3 * T.norm01(fine))[..., None], weather * 0.55)
    c = T.mix(wood, T.hexc('#1a130d') * np.ones_like(wood), np.maximum(gap, jgap))
    c = T.mix(c, T.hexc('#3a3634') * np.ones_like(c), nails)
    rough = np.clip(0.68 + 0.12 * weather + 0.1 * late + gap * 0.2 - nails * 0.3, 0, 1)
    metal = nails * 0.85
    h = T.norm01(h + nails * 0.08)
    return {'color': c, 'height': h, 'rough': rough, 'metal': metal}


# ------------------------------------------------------------------ bark: furrowed tree bark
meta('bark', tile_m=1.0, depth_m=0.035, note='deep vertical furrows, plated ridges, moss in the furrows')


def bark(N):
    U, V = T.grid(N)
    Wu, Wv = T.warp(N, 0.04, 4, 101)
    fur = T.ridged(N, None, 102, octaves=octs(N, 14, 2), sx=(14, 1), UV=(Wu, Wv))
    fur2 = T.ridged(N, None, 109, octaves=octs(N, 28, 2), sx=(28, 2), UV=(Wu, Wv))
    plates = T.voronoi(N, None, 103, jitter=0.9, sx=(12, 3), UV=(Wu, Wv))
    pe = T.smoothstep(0.0, 0.2, plates['f2'] - plates['f1'])
    pr = T.cell_rand(plates['id'], 104, plates['n'])
    h = fur * 0.5 + fur2 * 0.2 + pe * (0.18 + 0.1 * pr) + T.fbm(N, None, 105, octaves=octs(N, 64, 2), sx=(64, 16)) * 0.08
    h = T.norm01(h)
    cav = T.curvature(h, 4)
    c = T.ramp(T.norm01(h * 0.7 + pr * 0.3), [(0, '#1e1712'), (0.4, '#3a2c22'), (0.75, '#5a4b3e'), (1, '#7a7064')])
    moss = T.smoothstep(0.5, 0.75, T.norm01(T.fbm(N, 5, 106, 5))) * T.smoothstep(0.1, -0.6, cav)
    c = T.mix(c, T.hexc('#4a5a28') * np.ones_like(c) * (0.7 + 0.5 * T.norm01(T.fbm(N, 60, 107, 3)))[..., None], moss * 0.8)
    lich = T.smoothstep(0.6, 0.8, T.norm01(T.fbm(N, 9, 108, 4))) * T.smoothstep(0.2, 0.8, cav)
    c = T.mix(c, T.hexc('#9aa088') * np.ones_like(c), lich * 0.5)
    rough = np.clip(0.88 + 0.08 * (1 - h) - moss * 0.05, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ plaster: lime render over stone
meta('plaster', tile_m=2.0, depth_m=0.02, note='lime plaster: trowel swirls, hairline cracks, rain streaks, patches fallen off to the stone')


def plaster(N):
    U, V = T.grid(N)
    trowel = T.fbm(N, None, 111, octaves=4, sx=(6, 3), UV=T.warp(N, 0.08, 3, 112))
    swirl = T.ridged(N, 8, 113, octaves=3, UV=T.warp(N, 0.05, 4, 114)) * 0.3
    base = trowel * 0.35 + swirl * 0.45 + T.fbm(N, 64, 115, octs(N, 64)) * 0.12 + T.fbm(N, 16, 126, octs(N, 16)) * 0.12
    # fallen patches show the rubble stone underneath
    holes = T.smoothstep(0.78, 0.83, T.norm01(T.fbm(N, 3, 116, 6)))
    sv = T.voronoi(N, 14, 117, jitter=0.85)
    stone_h = np.sqrt(T.smoothstep(0.02, 0.3, sv['f2'] - sv['f1'])) * 0.5
    h = np.where(holes > 0.5, stone_h * holes - 0.2, 0.55 + base * 0.45)
    # hairline cracks
    vc = T.voronoi(N, 5, 118, jitter=1.0, UV=T.warp(N, 0.03, 12, 119))
    cm = T.smoothstep(0.55, 0.75, T.norm01(T.fbm(N, 3, 120, 3)))
    crack = (1 - T.smoothstep(0.0, 0.01, vc['f2'] - vc['f1'])) * cm
    h = T.norm01(h - crack * 0.2)
    cav = T.curvature(h, 3)
    c = T.ramp(T.norm01(T.fbm(N, 4, 121, 5)), [(0, '#b9ae9a'), (0.5, '#cfc5b2'), (1, '#ddd5c5')])
    # rain streaks: long thin darkening running down (V)
    streak = T.norm01(T.fbm(N, None, 122, octaves=4, sx=(40, 2))) * T.norm01(T.fbm(N, 3, 123, 3))
    c = T.mix(c, c * T.hexc('#7d7466') * 2.2, T.smoothstep(0.35, 0.7, streak) * 0.45)
    damp = T.smoothstep(0.55, 0.85, T.norm01(T.fbm(N, 2, 124, 4)))
    c = T.mix(c, c * 0.75, damp * 0.4)
    stc = T.ramp(T.cell_rand(sv['id'], 125, sv['n']), [(0, '#6d655c'), (1, '#8e857a')])
    stc = T.mix(stc, T.hexc('#5a5248') * np.ones_like(stc), 1 - T.smoothstep(0.02, 0.12, sv['f2'] - sv['f1']))
    c = T.mix(c, stc, holes)
    c = T.mix(c, c * 0.55, crack)
    c = T.mix(c, c * 0.8, T.smoothstep(-0.2, -0.8, cav) * 0.4)
    rough = np.clip(0.9 + 0.05 * damp - 0.04 * swirl, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ roof_tile: clay barrel tiles
meta('roof_tile', tile_m=2.0, depth_m=0.05, note='fired clay barrel tiles in staggered rows, burnt ones, moss at the laps')


def roof_tile(N):
    U, V = T.grid(N)
    rows, cols = 8, 10
    r = np.floor(V * rows).astype(int)
    fv = V * rows - r
    off = (r % 2) * 0.5
    cu = U * cols + off
    c_i = np.floor(cu).astype(int) % cols
    fu = cu - np.floor(cu)
    tid = r * cols + c_i
    tr = np.random.default_rng(131).random(rows * cols).astype(F)[tid]
    tr2 = np.random.default_rng(132).random(rows * cols).astype(F)[tid]
    barrel = np.sin(np.pi * fu) ** 0.6
    # each row's tiles rise toward their lower edge (down the roof = +V) where they lap over the next row
    lap = fv ** 1.2
    # rounded lower end
    end = T.smoothstep(1.0, 0.86, fv + 0.12 * (1 - np.sin(np.pi * fu)))
    h = (0.35 + 0.45 * lap) * (0.45 + 0.55 * barrel) * end + (1 - end) * 0.05
    h += (tr - 0.5) * 0.06
    h += T.fbm(N, 48, 133, octs(N, 48)) * 0.03
    h = T.norm01(h)
    cav = T.curvature(h, 3)
    clay = T.ramp(np.clip(tr * 0.8 + 0.2 * T.norm01(T.fbm(N, 20, 134, 4)), 0, 1),
                  [(0, '#7a3a24'), (0.35, '#94482b'), (0.7, '#a85a36'), (1, '#b97048')])
    burnt = (tr2 < 0.15)[..., None]
    clay = np.where(burnt, clay * T.hexc('#6a5a50') * 3.0, clay)
    clay = clay * (0.82 + 0.3 * barrel)[..., None]
    moss_m = T.smoothstep(0.4, 0.7, T.norm01(T.fbm(N, 4, 135, 5))) * (T.smoothstep(0.0, 0.25, fv) * T.smoothstep(0.5, 0.0, fv) * 0.9 + T.smoothstep(0.1, -0.7, cav) * 0.6)
    moss = T.ramp(T.norm01(T.fbm(N, 60, 136, 3)), [(0, '#3d4a22'), (1, '#6e7a3a')])
    c = T.mix(clay, moss, np.clip(moss_m, 0, 1) * 0.8)
    lv = T.voronoi(N, 60, 137, jitter=1)
    lich = (T.cell_rand(lv['id'], 138, lv['n']) < 0.06) * (1 - T.smoothstep(0.1, 0.4, lv['f1'])) * T.smoothstep(0.5, 0.7, T.norm01(T.fbm(N, 3, 139, 3)))
    c = T.mix(c, T.hexc('#b8b49a') * np.ones_like(c), lich * 0.6)
    c = T.mix(c, T.hexc('#1c1410') * np.ones_like(c), 1 - end)
    rough = np.clip(0.74 + 0.1 * moss_m + 0.06 * (1 - barrel), 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ brick: running bond, worn arrises, mortar
meta('brick', tile_m=1.0, depth_m=0.02, note='running bond bricks with chipped arrises, burnt headers, recessed lime mortar')


def brick(N):
    U, V = T.grid(N)
    rows, cols = 13, 4
    r = np.floor(V * rows).astype(int)
    fv = V * rows - r
    cu = U * cols + (r % 2) * 0.5
    ci = np.floor(cu).astype(int) % cols
    fu = cu - np.floor(cu)
    bid = r * cols + ci
    mort_u = 0.010 / 0.25
    mort_v = 0.010 / (1.0 / rows)
    chip = T.fbm(N, 64, 141, octs(N, 64)) * 0.035
    du = np.minimum(fu, 1 - fu) - mort_u / 2 + chip
    dv = np.minimum(fv, 1 - fv) - mort_v / 2 + chip * 1.5
    inside = T.smoothstep(0.0, 0.025, np.minimum(du * 1.0, dv * 0.3))
    br = np.random.default_rng(142).random(rows * cols).astype(F)[bid]
    h = inside * (0.75 + 0.1 * br + T.fbm(N, 32, 143, octs(N, 32)) * 0.08) + (1 - inside) * (0.2 + T.fbm(N, 128, 144, 3) * 0.05)
    h = T.norm01(h)
    col = T.ramp(np.clip(br * 0.75 + 0.25 * T.norm01(T.fbm(N, 16, 145, 4)), 0, 1),
                 [(0, '#6e3426'), (0.4, '#8a4530'), (0.75, '#9d5a3e'), (1, '#a87252')])
    burnt = (np.random.default_rng(146).random(rows * cols)[bid] < 0.12)[..., None]
    col = np.where(burnt, col * 0.55, col)
    col = col * (0.88 + 0.24 * T.norm01(T.fbm(N, 96, 147, 3)))[..., None]
    mort = T.ramp(T.norm01(T.fbm(N, 40, 148, 4)), [(0, '#8c857a'), (1, '#b0a898')])
    c = T.mix(mort, col, inside)
    eff = T.smoothstep(0.62, 0.8, T.norm01(T.fbm(N, 4, 149, 5)))
    c = T.mix(c, T.hexc('#d8d2c4') * np.ones_like(c), eff * 0.15 * inside * T.norm01(T.fbm(N, 48, 150, 3)))
    rough = np.clip(0.82 + (1 - inside) * 0.12 + eff * 0.05, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ metals
meta('iron', tile_m=1.0, depth_m=0.004, clearcoat=0.0, note='hand-forged iron: hammer dimples, pitting, rust blooms')


def iron(N):
    vo = T.voronoi(N, 22, 151, jitter=0.9)
    dimple = (vo['f1'] ** 2) * 0.6
    pit_v = T.voronoi(N, 90, 152, jitter=1)
    pit = (T.cell_rand(pit_v['id'], 153, pit_v['n']) < 0.25) * (1 - T.smoothstep(0.05, 0.22, pit_v['f1']))
    rust_m = T.smoothstep(0.68, 0.85, T.norm01(T.fbm(N, 6, 154, octs(N, 6)))) * (0.4 + 0.6 * T.norm01(T.fbm(N, 40, 160, 3)))
    h = T.norm01(dimple + T.fbm(N, 16, 155, octs(N, 16)) * 0.15 - pit * 0.4 + rust_m * T.norm01(T.fbm(N, 80, 156, 3)) * 0.3)
    metal_c = T.ramp(T.norm01(T.fbm(N, 6, 157, 5)), [(0, '#3e3e40'), (0.4, '#55565a'), (1, '#727377')])
    rust = T.ramp(T.norm01(T.fbm(N, 40, 158, 4)), [(0, '#4a2412'), (0.5, '#7a3a18'), (1, '#9a5a2a')])
    c = T.mix(metal_c, rust, rust_m)
    c = T.mix(c, c * 0.5, pit)
    rough = np.clip(0.5 + 0.12 * T.norm01(T.fbm(N, 20, 159, 4)) + rust_m * 0.4 + pit * 0.2, 0, 1)
    metal = np.clip(1 - rust_m * 1.0 - pit * 0.3, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': metal}


def scratches(N, seed, n, len_lo, len_hi, dir_sigma=None, base_dir=0.0, val=(0.4, 1.0)):
    rng = np.random.default_rng(seed)
    segs = []
    for _ in range(n):
        x, y = rng.random(), rng.random()
        a = base_dir + (rng.normal(0, dir_sigma) if dir_sigma else rng.random() * math.pi)
        L = len_lo + (len_hi - len_lo) * rng.random() ** 2
        segs.append((x, y, x + math.cos(a) * L, y + math.sin(a) * L, val[0] + (val[1] - val[0]) * rng.random()))
    return lines_layer(N, segs, max(1, N / 1600), mode='max')


meta('steel', tile_m=0.5, depth_m=0.0008, clearcoat=0.25, note='brushed steel: fine linear grain, fine scratches, faint smudges')


def steel(N):
    brush = T.fbm(N, None, 161, octaves=octs(N, 256, 2), sx=(2, 256))
    smudge = T.norm01(T.fbm(N, 3, 162, 4))
    sc = scratches(N, 163, 900, 0.01, 0.12)
    h = T.norm01(brush * 0.5 - sc * 0.6 + T.fbm(N, 32, 164, 4) * 0.1)
    c = T.hexc('#c4c8cc') * np.ones(h.shape + (3,), F) * (0.92 + 0.08 * T.norm01(brush))[..., None]
    c = T.mix(c, c * 0.85, T.smoothstep(0.6, 0.9, smudge) * 0.5)
    rough = np.clip(0.26 + 0.1 * T.norm01(brush) + 0.12 * T.smoothstep(0.6, 0.9, smudge) + sc * 0.15, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.ones_like(h)}


meta('gold', tile_m=0.5, depth_m=0.0008, clearcoat=0.6, note='polished gold: micro scratches, hammered softness, tarnish in the lows')


def gold(N):
    vo = T.voronoi(N, 14, 171, jitter=0.9)
    ham = (vo['f1'] ** 2) * 0.4
    sc = scratches(N, 172, 1400, 0.005, 0.06)
    h = T.norm01(ham + T.fbm(N, 24, 173, 4) * 0.1 - sc * 0.4)
    tarn = T.smoothstep(0.55, 0.8, T.norm01(T.fbm(N, 5, 174, 5))) * T.smoothstep(0.6, 0.2, h)
    c = T.hexc('#f7d478') * np.ones(h.shape + (3,), F)
    c = T.mix(c, T.hexc('#a8833a') * np.ones_like(c), tarn * 0.6)
    rough = np.clip(0.2 + 0.08 * sc + 0.25 * tarn + T.fbm(N, 8, 175, 3) * 0.03, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.ones_like(h)}


# ------------------------------------------------------------------ leather
meta('leather', tile_m=0.5, depth_m=0.002, note='full grain leather: pebble grain, pores, creases, scuffed lighter wear')


def leather(N):
    vo = T.voronoi(N, 70, 181, jitter=0.95, UV=T.warp(N, 0.01, 16, 182))
    grain = np.sqrt(T.smoothstep(0.0, 0.3, vo['f2'] - vo['f1']))
    pores = (1 - T.smoothstep(0.0, 0.08, vo['f1'])) * (T.cell_rand(vo['id'], 183, vo['n']) < 0.3)
    cr = T.ridged(N, 5, 184, octaves=3, UV=T.warp(N, 0.04, 6, 185))
    crease = T.smoothstep(0.86, 0.97, cr)
    h = T.norm01(grain * 0.6 - pores * 0.25 - crease * 0.4 + T.fbm(N, 6, 186, 4) * 0.2)
    c = T.ramp(T.norm01(T.fbm(N, 4, 187, 5)), [(0, '#3f2616'), (0.5, '#5a3820'), (1, '#6e4628')])
    scuff = T.smoothstep(0.6, 0.85, T.norm01(T.fbm(N, 8, 188, 5))) * T.smoothstep(0.4, 0.9, h)
    c = T.mix(c, c * 1.6, scuff * 0.5)
    c = T.mix(c, c * 0.6, crease * 0.6 + pores * 0.3)
    rough = np.clip(0.55 + 0.15 * (1 - grain) + 0.15 * scuff - 0.05 * crease, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ cloth: woven threads
def weave(N, threads, seed, pattern='plain', slub=0.25, fuzz=0.15):
    """Woven cloth height and per-thread tone. threads per tile (integer). pattern 'plain' (1/1) or 'twill' (2/2)."""
    U, V = T.grid(N)
    rng = np.random.default_rng(seed)
    jw = rng.random(threads).astype(F)
    jt = rng.random(threads).astype(F)
    x = U * threads
    y = V * threads
    i = np.floor(x).astype(int)
    j = np.floor(y).astype(int)
    fx = x - i
    fy = y - j
    # slubs: each thread thickens and thins along its length
    sw = T.fbm(N, None, seed + 1, 3, sx=(threads, 6)) * slub
    sf = T.fbm(N, None, seed + 2, 3, sx=(6, threads)) * slub
    warp_prof = np.clip(np.sin(np.pi * np.clip((fx - 0.5) / (0.92 + sw) + 0.5, 0, 1)), 0, 1)
    weft_prof = np.clip(np.sin(np.pi * np.clip((fy - 0.5) / (0.92 + sf) + 0.5, 0, 1)), 0, 1)
    if pattern == 'twill':
        over = ((i + j) % 4) < 2
    else:
        over = ((i + j) % 2) == 0
    # the thread on top arches over its crossing
    warp_h = warp_prof * (0.55 + 0.45 * np.sin(np.pi * fy)) * np.where(over, 1.0, 0.55)
    weft_h = weft_prof * (0.55 + 0.45 * np.sin(np.pi * fx)) * np.where(over, 0.55, 1.0)
    top_warp = warp_h >= weft_h
    h = np.maximum(warp_h, weft_h)
    fib = T.fbm(N, None, seed + 3, octaves=octs(N, threads * 2, 2), sx=(threads * 2, threads * 8))
    fib2 = T.fbm(N, None, seed + 4, octaves=octs(N, threads * 2, 2), sx=(threads * 8, threads * 2))
    h = h + np.where(top_warp, fib, fib2) * fuzz
    tone = np.where(top_warp, jw[i % threads], jt[j % threads])
    return T.norm01(h), tone.astype(F), top_warp


meta('cloth_linen', tile_m=0.2, depth_m=0.0012, sheen=1.0, note='plain-weave linen: slubbed threads, soft fuzz, faint wear')


def cloth_linen(N):
    h, tone, tw = weave(N, 96, 191, 'plain', slub=0.25, fuzz=0.12)
    c = T.ramp(np.clip(0.3 + 0.4 * tone + 0.3 * T.norm01(T.fbm(N, 4, 192, 4)), 0, 1), [(0, '#a89a80'), (0.5, '#bfb197'), (1, '#d2c6ae')])
    c = c * (0.72 + 0.4 * h)[..., None]
    rough = np.clip(0.85 + 0.1 * (1 - h), 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


meta('cloth_wool', tile_m=0.2, depth_m=0.0016, sheen=1.0, note='2/2 twill wool: diagonal ribs, hairy fuzz, pilling')


def cloth_wool(N):
    h, tone, tw = weave(N, 72, 201, 'twill', slub=0.3, fuzz=0.3)
    fuzz = T.norm01(T.fbm(N, 64, 202, octs(N, 64)))
    h = T.norm01(T.blur(h, N / 2048 * 0.8) * 0.8 + fuzz * 0.2)
    pill = T.voronoi(N, 40, 203, jitter=1)
    pills = (T.cell_rand(pill['id'], 204, pill['n']) < 0.08) * (1 - T.smoothstep(0.05, 0.2, pill['f1']))
    h = T.norm01(h + pills * 0.3)
    c = T.ramp(np.clip(0.35 + 0.3 * tone + 0.35 * T.norm01(T.fbm(N, 5, 205, 4)), 0, 1), [(0, '#5b5048'), (0.5, '#72665b'), (1, '#877a6c')])
    c = c * (0.75 + 0.35 * h)[..., None]
    rough = np.clip(0.93 + 0.05 * fuzz, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ skin detail
meta('skin', tile_m=0.08, depth_m=0.0003, note='skin micro detail: pores, fine crossing wrinkles, faint mottling (a detail layer, colour mean neutral)')


def skin(N):
    vo = T.voronoi(N, 110, 211, jitter=1.0, UV=T.warp(N, 0.004, 24, 212))
    pores = (1 - T.smoothstep(0.0, 0.18, vo['f1'])) * (0.5 + 0.5 * T.cell_rand(vo['id'], 213, vo['n']))
    cells = T.smoothstep(0.0, 0.25, vo['f2'] - vo['f1'])
    Wu, Wv = T.warp(N, 0.02, 4, 214)
    w1 = T.ridged(N, None, 215, octaves=3, sx=(4, 40), UV=(Wu, Wv))
    w2 = T.ridged(N, None, 216, octaves=3, sx=(40, 4), UV=(Wv, Wu))
    wr = T.smoothstep(0.75, 0.98, np.maximum(w1, w2 * 0.85))
    h = T.norm01(cells * 0.35 - pores * 0.5 - wr * 0.25 + T.fbm(N, 16, 217, octs(N, 16)) * 0.1)
    mott = T.norm01(T.fbm(N, 3, 218, 5))
    c = T.ramp(mott, [(0, '#b49a8e'), (0.5, '#c0a597'), (1, '#c9a99a')])
    c = T.mix(c, c * T.hexc('#c08070') * 1.5, T.smoothstep(0.6, 0.9, T.norm01(T.fbm(N, 10, 219, 4))) * 0.2)
    c = c * (0.9 + 0.12 * h)[..., None]
    rough = np.clip(0.48 + 0.18 * pores + 0.1 * wr - 0.08 * mott, 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


# ------------------------------------------------------------------ wood: continuous grain (handles, beams, furniture)
meta('wood', tile_m=1.0, depth_m=0.003, note='sawn wood without joints: growth rings, flecks, a few small knots, soft wear')


def wood(N):
    U, V = T.grid(N)
    late, fine, n1 = wood_grain(U, V, N, 231, 'u', rings=14)
    kn = T.voronoi(N, 4, 232, jitter=0.9, sx=(3, 5), UV=(U, V))
    knot_on = T.cell_rand(kn['id'], 233, kn['n']) < 0.2
    kd = np.sqrt(((((U - kn['px'] + 0.5) % 1) - 0.5) * 3) ** 2 + ((((V - kn['py'] + 0.5) % 1) - 0.5) * 5) ** 2)
    knot = knot_on * (1 - T.smoothstep(0.05, 0.14, kd))
    h = T.norm01(0.5 - 0.15 * late + 0.08 * fine - 0.2 * knot + T.fbm(N, 24, 234, octs(N, 24)) * 0.03)
    tone = T.norm01(T.fbm(N, None, 235, 4, sx=(1, 6)))
    c = T.ramp(np.clip(0.3 + 0.4 * tone + 0.2 * n1, 0, 1), [(0, '#5a3a22'), (0.5, '#7a5232'), (1, '#956a43')])
    c = T.mix(c, c * 0.6, late * 0.6)
    c = T.mix(c, c * 0.45, knot)
    c = c * (0.92 + 0.12 * T.norm01(fine))[..., None]
    rough = np.clip(0.62 + 0.12 * late + 0.06 * T.norm01(T.fbm(N, 6, 236, 4)), 0, 1)
    return {'color': c, 'height': h, 'rough': rough, 'metal': np.zeros_like(h)}


SETS = {
    'stone': stone, 'cobble': cobble, 'dirt': dirt, 'grass_ground': grass_ground, 'sand': sand, 'planks': planks,
    'bark': bark, 'plaster': plaster, 'roof_tile': roof_tile, 'brick': brick, 'iron': iron, 'steel': steel,
    'gold': gold, 'leather': leather, 'wood': wood, 'cloth_linen': cloth_linen, 'cloth_wool': cloth_wool, 'skin': skin,
}


# ------------------------------------------------------------------ outfit detail packs (the garment shader's own format)
# src/render3d/outfit/tex.js packs one tileable RGBA detail per garment kind, sampled tri-planar in bind space:
#   R albedo detail (0.5 = the dye as is)  G height  B roughness detail (0.5 = the kind's own)  A metal mask
# (A is read only for mail, uMask; the other kinds keep it opaque so no browser premultiplies their colour away)
# Its tiles are 128 px. These HD packs are 1024 px and cover OUTFIT_REP x OUTFIT_REP of the old tiles (the runtime
# divides the kind's uScale by OUTFIT_REP), so the weave, rings and grain keep their real size at twice the texel density,
# with variation that repeats 4 times less often.
OUTFIT_REP = 4
OUTFIT_KINDS = ('cloth', 'quilt', 'leather', 'mail', 'plate', 'fur')


def outfit_pack(kind, N):
    U, V = T.grid(N)
    K = OUTFIT_REP
    if kind == 'cloth':
        h, tone, _ = weave(N, 16 * K, 301, 'plain', slub=0.3, fuzz=0.14)
        slub = T.norm01(T.fbm(N, 4 * K, 302, 4))
        return [0.42 + 0.14 * h + 0.1 * (slub - 0.5) + 0.06 * (tone - 0.5), h * 0.85 + slub * 0.15, 0.5 + 0.2 * (slub - 0.5), np.ones_like(h)]
    if kind == 'quilt':
        a = ((U + V) * 3 * K) % 1
        b = ((U - V + 1) * 3 * K) % 1
        seam = np.minimum(np.abs(a - 0.5), np.abs(b - 0.5))
        puff = np.minimum(1, np.sin(np.pi * a) * np.sin(np.pi * b) * 1.6)
        wv, tone, _ = weave(N, 48 * K // 2, 303, 'plain', slub=0.2, fuzz=0.1)
        line = T.smoothstep(0.015, 0.035, seam)
        stitch = (1 - line) * (0.5 + 0.5 * np.sign(np.sin((U + V) * np.pi * 2 * 60 * K)))
        h = puff * line * 0.8 + wv * 0.12 - stitch * 0.05
        return [0.36 + 0.16 * puff * line + 0.05 * wv + 0.03 * (tone - 0.5), h, 0.55 + 0.1 * (wv - 0.5), np.ones_like(h)]
    if kind == 'leather':
        vo = T.voronoi(N, 18 * K, 304, jitter=0.95, UV=T.warp(N, 0.01, 4 * K, 305))
        grain = np.sqrt(T.smoothstep(0.0, 0.3, vo['f2'] - vo['f1']))
        pores = (1 - T.smoothstep(0.0, 0.1, vo['f1'])) * (T.cell_rand(vo['id'], 306, vo['n']) < 0.3)
        cr = T.ridged(N, 6 * K // 2, 307, octaves=3, UV=T.warp(N, 0.03, 3 * K, 308))
        crease = T.smoothstep(0.86, 0.97, cr)
        g = T.norm01(T.fbm(N, 8 * K, 309, 4))
        return [0.44 + 0.14 * (g - 0.5) - 0.1 * crease, T.norm01(0.6 * grain - 0.25 * pores - 0.35 * crease + 0.2 * g), 0.45 + 0.25 * (g - 0.5) + 0.15 * crease, np.ones_like(g)]
    if kind == 'mail':
        k = 8 * K
        x = U * k
        y = V * k * 1.25
        best = np.full(U.shape, 9.0, F)
        for dy in (-1, 0, 1):
            ry = np.floor(y) + dy
            off = (np.mod(ry, 2)) * 0.5
            for dx in (-1, 0, 1):
                rx = np.floor(x - off) + dx
                cx = rx + off + 0.5
                cy = ry + 0.5
                d = np.abs(np.hypot((x - cx) * 0.95, y - cy) - 0.42)
                best = np.minimum(best, d)
        ring = np.clip(1 - best / 0.14, 0, 1)
        h = np.sqrt(ring) * (0.92 + 0.08 * T.norm01(T.fbm(N, 64, 310, 3)))
        wear = T.norm01(T.fbm(N, 4 * K, 311, 4))
        return [0.12 + 0.48 * h + 0.05 * (wear - 0.5), h, 0.45 - 0.2 * h + 0.1 * (wear - 0.5), (ring > 0.05).astype(F)]
    if kind == 'plate':
        brush = T.fbm(N, None, 312, octaves=octs(N, 64, 2), sx=(4 * K, 48 * K))
        dent_v = T.voronoi(N, 3 * K, 313, jitter=0.9)
        dent = T.norm01(dent_v['f1'] ** 2 * 0.6 + T.fbm(N, 3 * K, 314, 3) * 0.4)
        sc = scratches(N, 315, 300 * K, 0.005, 0.05)
        return [0.47 + 0.1 * (T.norm01(brush) - 0.5), np.clip(0.5 + 0.35 * (dent - 0.5) + 0.05 * brush - 0.1 * sc, 0, 1), np.clip(0.5 + 0.3 * (T.norm01(brush) - 0.5) + 0.15 * sc, 0, 1), np.ones_like(brush)]
    if kind == 'fur':
        Wu, Wv = T.warp(N, 0.01, 6 * K, 316)
        s = T.norm01(T.fbm(N, None, 317, octaves=octs(N, 24 * K, 2), sx=(72 * K, 14 * K), UV=(Wu, Wv)))
        fine = T.norm01(T.fbm(N, None, 318, octaves=2, sx=(96 * K * 2 // 2, 24 * K), UV=(Wu, Wv)))
        return [0.36 + 0.28 * s + 0.08 * fine, s * 0.8 + fine * 0.2, 0.7 + 0.1 * (fine - 0.5), np.ones_like(s)]
    raise ValueError(kind)
