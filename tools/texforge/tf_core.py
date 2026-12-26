"""texforge core: tileable (periodic) fields on an N x N grid, all float32 in numpy.

Every field here is periodic on the unit square, sampled at pixel centres (i + 0.5) / N, so a texture made from them
tiles with no seam, and the same recipe at 1024 and 2048 gives the same picture (the 2K one has more detail, not a
different layout). Seeds make every field deterministic.

Fields:   grad_noise, fbm, ridged, voronoi (F1, F2, id, nearest point), erode (hydraulic droplets)
Filters:  blur (periodic Gaussian via FFT), warp (periodic domain warp), sample (periodic bilinear), resize_periodic
Maps:     normal_from_height, ao_from_height, curvature
"""
import numpy as np

F = np.float32


def grid(N):
    """Pixel-centre coordinates in [0, 1): (U, V) each N x N (U along columns, V along rows)."""
    c = (np.arange(N, dtype=F) + 0.5) / N
    return np.meshgrid(c, c)


def _fade(t):
    return t * t * t * (t * (t * 6 - 15) + 10)


def grad_noise_at(U, V, period, seed, sx=None):
    """Periodic gradient noise at arbitrary coordinates (U, V in unit-square units), period lattice cells per unit.
    sx: an optional (px, py) to stretch: px cells along U, py along V (both integers). Range about [-1, 1]."""
    px, py = (period, period) if sx is None else sx
    rng = np.random.default_rng(seed)
    ang = rng.uniform(0, 2 * np.pi, (py, px)).astype(F)
    gx, gy = np.cos(ang), np.sin(ang)
    x = U * px
    y = V * py
    xi = np.floor(x)
    yi = np.floor(y)
    xf = (x - xi).astype(F)
    yf = (y - yi).astype(F)
    xi = xi.astype(np.int64)
    yi = yi.astype(np.int64)
    x0 = xi % px
    x1 = (xi + 1) % px
    y0 = yi % py
    y1 = (yi + 1) % py

    def d(ix, iy, dx, dy):
        return gx[iy, ix] * dx + gy[iy, ix] * dy

    n00 = d(x0, y0, xf, yf)
    n10 = d(x1, y0, xf - 1, yf)
    n01 = d(x0, y1, xf, yf - 1)
    n11 = d(x1, y1, xf - 1, yf - 1)
    u = _fade(xf)
    v = _fade(yf)
    a = n00 + (n10 - n00) * u
    b = n01 + (n11 - n01) * u
    return ((a + (b - a) * v) * F(1.41421356)).astype(F)


def grad_noise(N, period, seed, sx=None):
    U, V = grid(N)
    return grad_noise_at(U, V, period, seed, sx)


def fbm(N, period, seed, octaves=5, gain=0.5, lac=2, sx=None, UV=None):
    """Fractal sum of periodic gradient noise, normalised to about [-1, 1]. lac must be an integer (keeps it periodic)."""
    U, V = UV if UV is not None else grid(N)
    out = np.zeros(U.shape, F)
    amp, tot = 1.0, 0.0
    px, py = (period, period) if sx is None else sx
    for o in range(octaves):
        out += F(amp) * grad_noise_at(U, V, None, seed * 7919 + o * 104729, (px, py))
        tot += amp
        amp *= gain
        px *= lac
        py *= lac
    return out / F(tot)


def ridged(N, period, seed, octaves=5, gain=0.5, sx=None, UV=None):
    """Ridged multifractal style sum in [0, 1]: sharp crests where the noise crosses zero."""
    U, V = UV if UV is not None else grid(N)
    out = np.zeros(U.shape, F)
    amp, tot = 1.0, 0.0
    px, py = (period, period) if sx is None else sx
    for o in range(octaves):
        n = 1 - np.abs(grad_noise_at(U, V, None, seed * 6007 + o * 7727, (px, py)))
        out += F(amp) * n * n
        tot += amp
        amp *= gain
        px *= 2
        py *= 2
    return out / F(tot)


def voronoi(N, cells, seed, jitter=0.9, sx=None, UV=None, metric='euclid', chunk=256):
    """Periodic Voronoi (Worley) on cells x cells feature points (one jittered point per cell).
    Returns dict: f1, f2 (distances in cell units), id (int cell index), px, py (nearest point, unit-square units).
    sx = (cx, cy) for a non-square cell grid (e.g. stretched stones). metric: 'euclid' or 'cheb' (squarer cells)."""
    cx, cy = (cells, cells) if sx is None else sx
    rng = np.random.default_rng(seed)
    jx = (0.5 + (rng.random((cy, cx)) - 0.5) * jitter).astype(F)
    jy = (0.5 + (rng.random((cy, cx)) - 0.5) * jitter).astype(F)
    U, V = UV if UV is not None else grid(N)
    H = U.shape[0]
    f1 = np.empty(U.shape, F)
    f2 = np.empty(U.shape, F)
    ids = np.empty(U.shape, np.int64)
    npx = np.empty(U.shape, F)
    npy = np.empty(U.shape, F)
    for r0 in range(0, H, chunk):
        u = U[r0:r0 + chunk] * cx
        v = V[r0:r0 + chunk] * cy
        iu = np.floor(u).astype(np.int64)
        iv = np.floor(v).astype(np.int64)
        b1 = np.full(u.shape, 1e9, F)
        b2 = np.full(u.shape, 1e9, F)
        bid = np.zeros(u.shape, np.int64)
        bx = np.zeros(u.shape, F)
        by = np.zeros(u.shape, F)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                gxi = iu + dx
                gyi = iv + dy
                wx = gxi % cx
                wy = gyi % cy
                fx = gxi + jx[wy, wx]
                fy = gyi + jy[wy, wx]
                ddx = fx - u
                ddy = fy - v
                if metric == 'cheb':
                    dist = np.maximum(np.abs(ddx), np.abs(ddy)).astype(F)
                else:
                    dist = np.sqrt(ddx * ddx + ddy * ddy).astype(F)
                closer = dist < b1
                b2 = np.where(closer, b1, np.minimum(b2, dist))
                b1 = np.where(closer, dist, b1)
                bid = np.where(closer, wy * cx + wx, bid)
                bx = np.where(closer, fx / cx, bx)
                by = np.where(closer, fy / cy, by)
        f1[r0:r0 + chunk] = b1
        f2[r0:r0 + chunk] = b2
        ids[r0:r0 + chunk] = bid
        npx[r0:r0 + chunk] = bx
        npy[r0:r0 + chunk] = by
    return {'f1': f1, 'f2': f2, 'id': ids, 'px': npx, 'py': npy, 'n': cx * cy}


def cell_rand(ids, seed, n=None):
    """A stable random value in [0, 1) per cell id."""
    m = int(ids.max()) + 1 if n is None else n
    return np.random.default_rng(seed).random(m).astype(F)[ids]


def blur(a, sigma_px):
    """Periodic Gaussian blur (FFT). sigma in pixels of a."""
    if sigma_px <= 0:
        return a
    H, W = a.shape
    fy = np.fft.fftfreq(H).astype(F)
    fx = np.fft.rfftfreq(W).astype(F)
    g = np.exp(-2 * (np.pi ** 2) * (sigma_px ** 2) * (fy[:, None] ** 2 + fx[None, :] ** 2)).astype(F)
    return np.fft.irfft2(np.fft.rfft2(a) * g, s=a.shape).astype(F)


def sample(a, U, V):
    """Periodic bilinear sample of field a at unit-square coordinates U, V."""
    H, W = a.shape
    x = U * W - 0.5
    y = V * H - 0.5
    x0 = np.floor(x)
    y0 = np.floor(y)
    fx = (x - x0).astype(F)
    fy = (y - y0).astype(F)
    x0 = x0.astype(np.int64) % W
    y0 = y0.astype(np.int64) % H
    x1 = (x0 + 1) % W
    y1 = (y0 + 1) % H
    top = a[y0, x0] * (1 - fx) + a[y0, x1] * fx
    bot = a[y1, x0] * (1 - fx) + a[y1, x1] * fx
    return (top * (1 - fy) + bot * fy).astype(F)


def warp(N, amount, period, seed, octaves=3):
    """Domain-warped coordinates (U', V') = (U, V) + amount * periodic noise. amount in unit-square units."""
    U, V = grid(N)
    wu = fbm(N, period, seed, octaves)
    wv = fbm(N, period, seed + 1, octaves)
    return (U + F(amount) * wu) % 1, (V + F(amount) * wv) % 1


def resize_periodic(a, N):
    """Resample a periodic field to N x N (bilinear, wrap)."""
    U, V = grid(N)
    return sample(a, U, V)


def norm01(a, lo=0.0, hi=1.0, clip=0.2):
    """Map to [lo, hi] by robust percentiles (clip % at each end is clamped), so one spike cannot flatten the rest."""
    if clip > 0:
        sub = a[::max(1, a.shape[0] // 256), ::max(1, a.shape[1] // 256)] if a.ndim == 2 else a
        mn, mx = (float(x) for x in np.percentile(sub, [clip, 100 - clip]))
    else:
        mn, mx = float(a.min()), float(a.max())
    return (np.clip((a - mn) / max(mx - mn, 1e-9), 0, 1) * (hi - lo) + lo).astype(F)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return (t * t * (3 - 2 * t)).astype(F)


def normal_from_height(h, depth_px):
    """Tangent-space normal map (OpenGL convention: +X right, +Y up the image, as three.js and glTF expect with the
    texture's default flipY) from a periodic height field in [0, 1]. depth_px: the full height range in pixels."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * F(0.5 * depth_px)
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * F(0.5 * depth_px)   # + = downward in the image
    nx = -dx
    ny = dy          # up the image = -row: n.y = -dh/d(up) = +dh/drow
    nz = np.ones_like(h)
    L = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / L, ny / L, nz / L], -1).astype(F)


def ao_from_height(h, depth_px, radii=(2, 6, 16, 40), strength=1.0):
    """Cheap periodic ambient occlusion: how far each point sits below its blurred neighbourhood at a few radii,
    weighted by the slope that depth means at that radius."""
    occ = np.zeros_like(h)
    for r in radii:
        b = blur(h, r)
        occ += np.clip((b - h) * depth_px / (r * 1.6), 0, 1) * F(1.0 / len(radii))
    return np.clip(1 - occ * F(2.2 * strength), 0, 1).astype(F)


def curvature(h, r=2):
    """Convexity in about [-1, 1]: + on crests and edges (wear, highlights), - in cavities (dirt)."""
    c = h - blur(h, r)
    s = float(np.percentile(np.abs(c), 98)) + 1e-6
    return np.clip(c / s, -1, 1).astype(F)


def erode(h, seed, droplets=60000, steps=48, inertia=0.08, capacity=6.0, erode_k=0.35, deposit_k=0.25,
          evap=0.03, min_slope=0.002, gravity=6.0, batch=20000, radius_blur=0.6):
    """Hydraulic erosion by droplets, vectorised, on a periodic height field (values about 0..1, grid units of the
    field's own pixels). Returns the eroded field (same shape)."""
    H, W = h.shape
    h = h.astype(np.float64).copy()
    rng = np.random.default_rng(seed)
    scale = H / 256.0                     # keep the look the same at any working size

    def bil(px, py):
        x0 = np.floor(px).astype(np.int64)
        y0 = np.floor(py).astype(np.int64)
        fx = px - x0
        fy = py - y0
        x0 %= W
        y0 %= H
        x1 = (x0 + 1) % W
        y1 = (y0 + 1) % H
        a, b, c, d = h[y0, x0], h[y0, x1], h[y1, x0], h[y1, x1]
        hh = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy
        gxv = (b - a) * (1 - fy) + (d - c) * fy
        gyv = (c - a) * (1 - fx) + (d - b) * fx
        return hh, gxv, gyv, (x0, y0, x1, y1, fx, fy)

    def splat(cell, amt):
        x0, y0, x1, y1, fx, fy = cell
        np.add.at(h, (y0, x0), amt * (1 - fx) * (1 - fy))
        np.add.at(h, (y0, x1), amt * fx * (1 - fy))
        np.add.at(h, (y1, x0), amt * (1 - fx) * fy)
        np.add.at(h, (y1, x1), amt * fx * fy)

    done = 0
    while done < droplets:
        k = min(batch, droplets - done)
        done += k
        px = rng.random(k) * W
        py = rng.random(k) * H
        dx = np.zeros(k)
        dy = np.zeros(k)
        sp = np.ones(k)
        wa = np.ones(k)
        sed = np.zeros(k)
        alive = np.ones(k, bool)
        for _ in range(steps):
            hh, gx, gy, cell = bil(px, py)
            dx = dx * inertia - gx * (1 - inertia) * scale
            dy = dy * inertia - gy * (1 - inertia) * scale
            L = np.sqrt(dx * dx + dy * dy)
            alive &= L > 1e-9
            L = np.where(L > 1e-9, L, 1)
            dx /= L
            dy /= L
            nx = px + dx
            ny = py + dy
            nh = bil(nx, ny)[0]
            dh = nh - hh
            cap = np.maximum(-dh, min_slope) * sp * wa * capacity
            dep = np.where((sed > cap) | (dh > 0), np.where(dh > 0, np.minimum(dh, sed), (sed - cap) * deposit_k), 0.0)
            ero = np.where((sed <= cap) & (dh <= 0), np.minimum((cap - sed) * erode_k, -dh), 0.0)
            amt = np.clip((dep - ero) * alive, -0.02, 0.02)   # guards: a step never moves the ground more than this
            splat(cell, amt)
            sp = np.minimum(sp, 8.0)
            sed = sed - dep + ero
            sp = np.sqrt(np.maximum(sp * sp + dh * -gravity, 0.0))
            wa *= (1 - evap)
            px = nx % W
            py = ny % H
    out = np.nan_to_num(np.clip(h, -2, 3)).astype(F)
    return blur(out, radius_blur * scale) if radius_blur > 0 else out


def tile_seam_score(img):
    """How visible the wrap seam is: the mean jump across the wrap edge (last column to first, last row to first)
    divided by the largest mean jump between any two neighbouring columns (rows) inside. A pattern edge that falls on
    the tile edge (a row of roof tiles, a board) has its twins inside, so a seamless tile scores 1.0 or less; a broken
    wrap stands out above every inside step. img: H x W or H x W x C, any range."""
    a = img.astype(np.float64)
    col = np.abs(np.diff(a, axis=1)).mean(axis=tuple(i for i in range(a.ndim) if i != 1))
    row = np.abs(np.diff(a, axis=0)).mean(axis=tuple(i for i in range(a.ndim) if i != 0))
    seam_x = np.abs(a[:, 0] - a[:, -1]).mean()
    seam_y = np.abs(a[0] - a[-1]).mean()
    return float(max(seam_x / max(col.max(), 1e-9), seam_y / max(row.max(), 1e-9)))


def srgb_from_linear(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055).astype(F)


def linear_from_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4)).astype(F)


def hexc(s):
    """'#rrggbb' -> linear RGB float32 (3,)."""
    s = s.lstrip('#')
    return linear_from_srgb(np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)], F))


def ramp(t, stops):
    """Colour ramp: t in [0,1] (any shape) -> linear RGB (..., 3). stops: [(pos, '#hex'), ...] sorted by pos."""
    pos = np.array([p for p, _ in stops], F)
    cols = np.stack([hexc(c) for _, c in stops])
    t = np.clip(t, 0, 1)
    out = np.empty(t.shape + (3,), F)
    for ch in range(3):
        out[..., ch] = np.interp(t, pos, cols[:, ch])
    return out


def mix(a, b, t):
    t = t[..., None] if (t.ndim == a.ndim - 1) else t
    return (a + (b - a) * t).astype(F)
