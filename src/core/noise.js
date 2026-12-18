// Deterministic 2D noise for building terrain and placing things (CPU side).
/** deterministic random */
export function rng(seed = 1) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 4294967296); }

const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];

/** simplex noise in [-1, 1] */
export function makeNoise(seed = 1) {
  const R = rng(seed), p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = (R() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
  const perm = new Uint8Array(512); for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return function n2(x, y) {
    const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s), t = (i + j) * G2;
    const x0 = x - (i - t), y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0, tt, g;
    tt = .5 - x0 * x0 - y0 * y0; if (tt > 0) { g = GRAD[perm[ii + perm[jj]] & 7]; tt *= tt; n += tt * tt * (g[0] * x0 + g[1] * y0); }
    tt = .5 - x1 * x1 - y1 * y1; if (tt > 0) { g = GRAD[perm[ii + i1 + perm[jj + j1]] & 7]; tt *= tt; n += tt * tt * (g[0] * x1 + g[1] * y1); }
    tt = .5 - x2 * x2 - y2 * y2; if (tt > 0) { g = GRAD[perm[ii + 1 + perm[jj + 1]] & 7]; tt *= tt; n += tt * tt * (g[0] * x2 + g[1] * y2); }
    return 70 * n;
  };
}

/** fractal sum, roughly in [-1, 1] */
export function fbm(n, x, y, oct = 5, lac = 2.03, gain = .5) {
  let s = 0, a = 1, f = 1, w = 0;
  for (let i = 0; i < oct; i++) { s += a * n(x * f + i * 17.1, y * f - i * 9.3); w += a; a *= gain; f *= lac; }
  return s / w;
}

/** ridged fractal in [0, 1]: sharp crests, as in eroded mountain ranges */
export function ridged(n, x, y, oct = 6, lac = 2.1, gain = .5) {
  let s = 0, a = 1, f = 1, w = 0, prev = 1;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(n(x * f + i * 31.7, y * f + i * 11.3)); v *= v;
    s += a * v * prev; prev = Math.min(1, v * 1.6); w += a; a *= gain; f *= lac;
  }
  return s / w;
}

/** periodic value noise fbm on a w×h grid (tiles seamlessly), values ~[0,1]. period = cells across at octave 0 */
export function tileNoise(w, h, period, oct, seed, gain = .5) {
  const out = new Float32Array(w * h), H = (i, j, o) => { let k = Math.imul(i * 374761393 + j * 668265263 + o * 2147483647 + seed * 1442695041, 1274126177); k ^= k >>> 13; k = Math.imul(k, 1911520717); k ^= k >>> 16; return (k >>> 0) / 4294967296; };
  const q = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, a = 1, ws = 0;
    for (let o = 0; o < oct; o++) {
      const P = period << o, fx = x / w * P, fy = y / h * P, ix = Math.floor(fx), iy = Math.floor(fy), tx = q(fx - ix), ty = q(fy - iy);
      const x0 = ix % P, x1 = (ix + 1) % P, y0 = iy % P, y1 = (iy + 1) % P;
      const v = (H(x0, y0, o) * (1 - tx) + H(x1, y0, o) * tx) * (1 - ty) + (H(x0, y1, o) * (1 - tx) + H(x1, y1, o) * tx) * ty;
      s += a * v; ws += a; a *= gain;
    }
    out[y * w + x] = s / ws;
  }
  return out;
}
