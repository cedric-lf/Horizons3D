import { makeNoise, fbm, ridged } from "../../core/noise.js";

// The shape of the land around the viewer, inspired by the photo: a flowered alpine meadow with a
// dirt trail climbing to the right, an emerald lake on the left behind a gravel road, a refuge on a
// knoll ahead, a deep forested valley, and the three towers of the Tre Cime above it all.
// Units are metres. The viewer stands at (0, 0, 0) and faces -Z; azimuths are in degrees, + to the right.

export const D = Math.PI / 180;
export const polar = (th, r) => [r * Math.sin(th * D), -r * Math.cos(th * D)];
export const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const g2 = (x, z, c, R) => { const dx = x - c[0], dz = z - c[1]; return Math.exp(-(dx * dx + dz * dz) / (R * R)); };
export const angDiff = (a, b) => { let d = (a - b) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };

export const SUN = { az: -112, el: 8 };
let WATER_Y = 0;
const LAKE_TH = -122;
export const LAKE = { c: polar(LAKE_TH, 50), a: 40, b: 19, tx: Math.cos(LAKE_TH * D), tz: Math.sin(LAKE_TH * D), rx: Math.sin(LAKE_TH * D), rz: -Math.cos(LAKE_TH * D) };
export const KNOLL = polar(14, 185);
const RHILL = polar(112, 150), RHILL2 = polar(62, 105);

// paths (polar points), smoothed later
export const TRAIL = [[-150, 4.5], [175, 1.6], [40, .9], [42, 3], [50, 7], [62, 12], [78, 19], [95, 27], [110, 38], [120, 52], [127, 70], [132, 92], [136, 118]].map(([t, r]) => polar(t, r));
export const ROAD = [[-178, 16], [-150, 14.5], [-120, 13], [-95, 13.5], [-72, 16], [-55, 22], [-44, 32], [-37, 48], [-33, 70], [-31, 100], [-30, 130]].map(([t, r]) => polar(t, r));
export const SIGN = polar(86, 17.2);

const PEAKS = [
  [-174, 950, 560, 420], [-160, 1150, 430, 330], [178, 1050, 480, 380],
  [150, 1550, 640, 450], [162, 1350, 780, 400], [140, 1800, 520, 500], [-140, 2600, 700, 700], [120, 2900, 800, 700],
].map(([th, r, h, R], i) => { const [x, z] = polar(th, r); return { x, z, h, R, s: i * 3.7 }; });
const TOWERS = [
  [-9, 2720, 270, 430, .16], [-1.8, 2650, 370, 600, .05], [5.8, 2680, 310, 520, .1], [11.2, 2620, 140, 250, .35],
].map(([th, r, w, h, pt], i) => { const [x, z] = polar(th, r); return { x, z, w, h, pt, s: i * 1.9 }; });

const n1 = makeNoise(101), n2 = makeNoise(202), n3 = makeNoise(303);

/** distance from p to a polyline */
function segDist(px, pz, pts) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
    const ex = ax + dx * t - px, ez = az + dz * t - pz, d = ex * ex + ez * ez;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
/** smooth a polyline (Chaikin) */
function chaikin(pts, it = 3) {
  for (let k = 0; k < it; k++) {
    const o = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1]; o.push([ax * .75 + bx * .25, az * .75 + bz * .25], [ax * .25 + bx * .75, az * .25 + bz * .75]); }
    o.push(pts[pts.length - 1]); pts = o;
  }
  return pts;
}
export const TRAIL_S = chaikin(TRAIL), ROAD_S = chaikin(ROAD);

export function lakeE(x, z) {
  const dx = x - LAKE.c[0], dz = z - LAKE.c[1];
  const u = dx * LAKE.tx + dz * LAKE.tz, v = dx * LAKE.rx + dz * LAKE.rz;
  return Math.hypot(u / LAKE.a, v / LAKE.b) + .09 * n1(x / 7, z / 7);
}

/** trail and road masks in [0,1] (1 = on the path) */
export function pathMasks(x, z) {
  const r = Math.hypot(x, z);
  if (r > 150) return [0, 0];
  const nw = n2(x / 3, z / 3) * .18;
  const dt = segDist(x, z, TRAIL_S), dr = segDist(x, z, ROAD_S);
  const tw = .55 + .25 * sm(0, 30, r) + nw, rw = 1.25 + nw * 1.5;
  return [1 - sm(tw * .6, tw, dt), 1 - sm(rw * .75, rw, dr)];
}

function rawH(x, z, masks = true, towers = true) {
  const r = Math.hypot(x, z) + 1e-6, th = Math.atan2(x, -z) / D, f = -z;
  let h = 1.0 * fbm(n1, x / 48, z / 48, 4) + .22 * fbm(n1, x / 8, z / 8, 3) + .012 * x;
  h += 24 * g2(x, z, RHILL, 120) + 9 * g2(x, z, RHILL2, 60) - 1.8 * g2(x, z, LAKE.c, 40) + 15 * g2(x, z, KNOLL, 85);
  h += 55 * sm(150, 600, r) * Math.pow(Math.max(0, -Math.cos(th * D)), 2);
  if (r > 300) {
    h -= 270 * Math.exp(-(((f - 1100) / 360) ** 2));
    if (r > 600) {
      let A = 1050 * sm(650, 2600, r);
      A *= 1 - .72 * Math.exp(-((angDiff(th, SUN.az) / 32) ** 2));
      A *= 1 - .85 * Math.exp(-((th / 28) ** 2)) * (1 - sm(3200, 4200, r));
      const wx = x + 600 * n3(x / 3000, z / 3000), wz = z + 600 * n3(x / 3000 + 5, z / 3000);
      const m = ridged(n2, wx / 2300, wz / 2300, 5, 2.05, .56);
      h += A * (.62 * Math.pow(m, 1.9) + .38 * m * (.5 + .5 * fbm(n1, wx / 1500, wz / 1500, 4))) + 120 * fbm(n3, x / 700, z / 700, 3) * sm(600, 1500, r);
    }
    if (f > 1300) h += 450 * sm(1600, 2400, f) * Math.exp(-((x / 1200) ** 2)) * (.8 + .3 * ridged(n3, x / 900, z / 900, 4));
    h += 170 * Math.exp(-((angDiff(th, -62) / 24) ** 2)) * Math.exp(-(((r - 1750) / 520) ** 2)) * (.7 + .5 * fbm(n3, x / 400, z / 400, 3));
    for (const p of PEAKS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.R) { const k = sm(0, 1, 1 - d / p.R); h += p.h * k * (.4 + .8 * Math.pow(ridged(n3, x / 420 + p.s, z / 420, 4, 2.1, .55), 1.3)); }
    }
    if (towers && f > 2000 && Math.abs(x) < 1100) for (const t of TOWERS) {
      const dx = x - t.x, dz = z - t.z;
      if (Math.abs(dx) > t.w * 1.4 || Math.abs(dz) > t.w * 1.2) continue;
      let dd = Math.hypot(dx / t.w, dz / (t.w * .72));
      const a = Math.atan2(dz, dx);
      dd *= 1 + .11 * Math.pow(Math.abs(Math.sin(a * 4.5 + t.s)), 10) + .09 * fbm(n3, x / 110 + t.s, z / 110, 4);
      if (dd < 1) {
        const k = Math.pow(1 - sm(.55, 1, dd), .5), top = 1 - t.pt * dd * dd - .05 * Math.max(0, n3(x / 60, z / 60));
        h += t.h * k * top;
      }
    }
  }
  // the lake bed and its banks
  if (r < 130) {
    const e = lakeE(x, z);
    if (e < 1.8) {
      const target = e < 1 ? WATER_Y - .12 - 2.4 * Math.pow(Math.max(0, 1 - e * e), .55) : WATER_Y - .12 + .8 * (e - 1);
      h = target + (h - target) * sm(1.15, 1.75, e);
    }
    if (e > 1.12 && e < 3) h = Math.max(h, WATER_Y + .06 + .35 * (e - 1.12));
    if (masks) { const [mt, mr] = pathMasks(x, z); h -= .09 * mt + .05 * mr; }
  }
  return h;
}
const H0 = rawH(0, 0, false);
WATER_Y = H0 - 2.0;
export const H = (x, z, masks = true, towers = true) => rawH(x, z, masks, towers) - H0;
export const WATER = WATER_Y - H0;

/** density of forest, used both to place trees and to darken the ground under far forests */
export function forestDensity(x, z, h, slope) {
  const r = Math.hypot(x, z), th = Math.atan2(x, -z) / D;
  if (r < 22 || h > 330 || slope > .62) return 0;
  let d = .5 + .9 * fbm(n2, x / 260, z / 260, 3) + .35 * fbm(n1, x / 60, z / 60, 2);
  // clusters seen in the photo
  if (r < 260) {
    let c = 0;
    if (th > -175 && th < -95 && r > 40) c = 1;                 // beyond the lake
    if (th > -78 && th < -36 && r > 45) c = Math.max(c, .9);    // left of the valley
    if (th > 55 && th < 150 && r > 26) c = Math.max(c, .55);    // right slope, scattered
    d = d * .5 + c * .8 - .35;
    if (Math.abs(th) < 30 && r < 450) d = Math.min(d, .06);     // keep the view open
    if (th > -128 && th < -96) d = Math.min(d, .04);             // and the sun visible over the lake
  } else if (Math.abs(th) < 26 && r < 520) d = Math.min(d - .5, .08);   // meadow around the refuge
  d *= 1 - sm(220, 330, h);
  return Math.max(0, Math.min(1, d));
}

/** sun visibility on a coarse grid (the sun is low: whole valleys fall in shade, peaks glow) */
export function sunGrid(N = 112, half = 4800) {
  const el = SUN.el * D, az = SUN.az * D;
  const L = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const out = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -half + (i + .5) / N * 2 * half, z = -half + (j + .5) / N * 2 * half;
    const y0 = H(x, z, false) + 3;
    let v = 1;
    for (let k = 0, t = 30; k < 22 && v > 0; k++, t *= 1.3) {
      const sx = x + L[0] * t, sz = z + L[2] * t, sy = y0 + L[1] * t;
      v = Math.min(v, sm(-2 - .03 * t, 2 + .05 * t, sy - H(sx, sz, false, false)));
    }
    const o = (j * N + i) * 4; out[o] = out[o + 1] = out[o + 2] = v * 255; out[o + 3] = 255;
  }
  return { data: out, N, half };
}

export { n1, n2, n3 };
