import * as THREE from "three";
import { tileNoise } from "./noise.js";
import { rng } from "./util.js";

// Every surface detail is generated here, at load time: no image files.

export function dataTex(data, w, h, { srgb = false, repeat = true, mips = true } = {}) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mips; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true; return t;
}
export function canvas(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const pack = (w, h, chans) => { const d = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = Math.max(0, Math.min(255, chans[c](i) * 255)); return d; };

/** tileable voronoi (distance to nearest and second nearest feature point), for pebbles and cells */
function voronoi(w, h, cells, seed) {
  const R = rng(seed), pts = new Float32Array(cells * cells * 2);
  for (let i = 0; i < cells * cells; i++) { pts[i * 2] = R(); pts[i * 2 + 1] = R(); }
  const f1 = new Float32Array(w * h), f2 = new Float32Array(w * h), id = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = x / w * cells, fy = y / h * cells, cx = Math.floor(fx), cy = Math.floor(fy);
    let d1 = 9, d2 = 9, best = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j, k = ((gy + cells) % cells) * cells + ((gx + cells) % cells);
      const dx = gx + pts[k * 2] - fx, dy = gy + pts[k * 2 + 1] - fy, d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { d2 = d1; d1 = d; best = k; } else if (d < d2) d2 = d;
    }
    f1[y * w + x] = d1; f2[y * w + x] = d2; id[y * w + x] = (best * 0.6180339) % 1;
  }
  return { f1, f2, id };
}

let _ground;
/** ground detail, tileable, linear: R grass blades, G pebbles, B rock cracks & strata, A mottling */
export function groundDetail() {
  if (_ground) return _ground;
  const W = 512;
  const g1 = tileNoise(W, W, 64, 3, 11, .6), g2 = tileNoise(W, W, 8, 4, 12);
  const v = voronoi(W, W, 22, 13), pn = tileNoise(W, W, 32, 3, 14);
  const r1 = tileNoise(W, W, 6, 5, 15, .55), r2 = tileNoise(W, W, 24, 3, 16);
  const m = tileNoise(W, W, 4, 5, 17, .55);
  const d = pack(W, W, [
    (i) => .25 + .9 * (g1[i] - .5) + .55 * (g2[i] - .5) + .5,
    (i) => { const p = Math.max(0, 1 - v.f1[i] / .55); const edge = Math.min(1, (v.f2[i] - v.f1[i]) * 4); return .18 + .7 * Math.pow(p, .6) * edge * (.6 + .5 * v.id[i]) + .2 * (pn[i] - .5); },
    (i) => { const crack = Math.min(1, Math.abs(r2[i] - .5) * 14); const y = Math.floor(i / W); const strata = .5 + .5 * Math.sin(y / W * Math.PI * 2 * 9 + r1[i] * 6); return (.35 + .6 * r1[i]) * (.5 + .5 * crack) * (.95 + .05 * strata); },
    (i) => m[i],
  ]);
  return (_ground = dataTex(d, W, W));
}

let _macro;
/** large-scale mottling, 4 independent channels */
export function macroNoise() {
  if (_macro) return _macro;
  const W = 256, a = tileNoise(W, W, 4, 5, 21), b = tileNoise(W, W, 6, 5, 22), c = tileNoise(W, W, 3, 4, 23), e = tileNoise(W, W, 10, 4, 24);
  return (_macro = dataTex(pack(W, W, [(i) => a[i], (i) => b[i], (i) => c[i], (i) => e[i]]), W, W));
}

/** a spruce branch seen from above: twig with dense needles (alpha) */
export function spruceBranch() {
  return canvas(256, 256, (g, w, h) => {
    const R = rng(5);
    g.clearRect(0, 0, w, h);
    const twig = (x0, y0, ang, len, width, depth) => {
      const x1 = x0 + Math.cos(ang) * len, y1 = y0 + Math.sin(ang) * len;
      g.strokeStyle = "#3b2a1c"; g.lineWidth = width; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      const n = Math.floor(len / 2.2);
      for (let i = 0; i < n; i++) {
        const t = i / n, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t, nl = (5 + 9 * (1 - t * .6)) * (depth ? .8 : 1);
        for (const s of [-1, 1]) {
          const a = ang + s * (.75 + R() * .35), l = nl * (.7 + R() * .5);
          const k = .7 + R() * .5 + t * .15;
          g.strokeStyle = `rgb(${18 * k | 0},${52 * k | 0},${30 * k | 0})`; g.lineWidth = 1.7;
          g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke();
        }
        if (depth < 1 && i % 6 === 3 && t < .8) twig(px, py, ang + (R() < .5 ? -1 : 1) * (.6 + R() * .3), len * (1 - t) * .5, width * .6, depth + 1);
      }
      // lighter new growth at the tip
      g.fillStyle = "rgba(80,120,60,.5)"; g.beginPath(); g.ellipse(x1, y1, 6, 3, ang, 0, 7); g.fill();
    };
    twig(6, h / 2, 0, w - 20, 3.5, 0);
    twig(40, h / 2, -.55, w * .45, 2, 1); twig(70, h / 2, .6, w * .4, 2, 1);
  }, { srgb: true });
}

/** a whole distant spruce, front view (alpha), for cross billboards */
export function spruceSilhouette() {
  return canvas(256, 512, (g, w, h) => {
    const R = rng(9);
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#2a1d14"; g.fillRect(w / 2 - 4, h * .82, 8, h * .18);
    for (let i = 0; i < 2600; i++) {
      const t = Math.pow(R(), .8), y = h * .02 + t * h * .84;     // t: 0 top, 1 bottom
      const half = (w * .46) * Math.pow(t, .95) * (.75 + .25 * Math.sin(t * 40 + R()));
      const x = w / 2 + (R() * 2 - 1) * half;
      const edge = Math.abs(x - w / 2) / Math.max(half, 1);
      const lit = .55 + .45 * (1 - edge) * (R() * .5 + .5);
      g.fillStyle = `rgb(${(18 + 30 * lit) | 0},${(38 + 55 * lit) | 0},${(20 + 25 * lit) | 0})`;
      g.beginPath(); g.ellipse(x, y, 3 + R() * 6, 1.5 + R() * 2.5, (R() - .5) * .6 + (x < w / 2 ? .35 : -.35), 0, 7); g.fill();
    }
  });
}

/** planks / weathered wood, tileable along u */
export function woodPlanks({ w = 512, h = 512, planks = 6, base = [118, 86, 60], vary = 26, gap = "rgba(30,20,12,.8)", seed = 3, grain = 1 } = {}) {
  return canvas(w, h, (g) => {
    const R = rng(seed), ph = h / planks;
    for (let p = 0; p < planks; p++) {
      const k = (R() - .5) * vary;
      g.fillStyle = `rgb(${base[0] + k | 0},${base[1] + k * .8 | 0},${base[2] + k * .6 | 0})`; g.fillRect(0, p * ph, w, ph);
      for (let i = 0; i < 70 * grain; i++) {
        const y = p * ph + R() * ph, a = .05 + R() * .12;
        g.strokeStyle = R() < .5 ? `rgba(40,25,15,${a})` : `rgba(255,230,200,${a * .6})`; g.lineWidth = .5 + R() * 1.5;
        g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * .02 + p + i) * 2 * R()); g.stroke();
      }
      if (R() < .6) { g.fillStyle = "rgba(50,30,18,.5)"; g.beginPath(); g.ellipse(R() * w, p * ph + ph / 2, 6 + R() * 6, 3 + R() * 2, 0, 0, 7); g.fill(); }
      g.fillStyle = gap; g.fillRect(0, p * ph, w, 2);
    }
  }, { repeat: true });
}
