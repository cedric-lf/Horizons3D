import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createAtmosphere, envFromSky, tagHaze } from "./atmosphere.js";
import { buildWorldUI, stencilSetter } from "../core/worldUI.js";
import { particles, scatter } from "../effects/particles.js";
import { sunFlare } from "../effects/flare.js";
import { canvas, dataTex, macroNoise, groundDetail, woodPlanks } from "../core/textures.js";
import { makeNoise, fbm, ridged } from "../core/noise.js";
import { patch } from "../core/patch.js";
import { textureSet, repeatSet, model, hdr, loadAll } from "../core/assets.js";

// photographic materials and models, when they are available (see assets/arashiyama/README.md)
let A = {};
const std = (set, rep, o = {}) => new THREE.MeshStandardMaterial({ ...(rep ? repeatSet(set, ...rep) : set), roughness: 1, ...o });
import { polar, sm, polarGeometry, sunShade, groundMaterial, soaringBirds, rng, TAU } from "./common.js";

// Arashiyama in autumn, at the bottom of a valley of misty wooded mountains: a stone-paved terrace under red maples,
// a ryokan with its hip-and-gable roof and paper lanterns, the river and its wooden bridge, a five-storey pagoda
// on the hill above the mist, a steaming onsen among mossy rocks, and the path into the bamboo grove.
const SUN = { az: 112, el: 22 };
export const ATMOSPHERE = {
  sun: SUN,
  zenith: [.42, .5, .64], horizonAway: [.86, .85, .84], horizonSun: [1.55, 1.3, 1.0], glow: [.9, .7, .45],
  sunColor: [1.0, .84, .64], cloudSun: [1.45, 1.38, 1.3], cloudAway: [1.02, 1.02, 1.04], cloudShade: [.62, .62, .66],
  ground: [.1, .1, .08], clouds: { cover: .72 }, glare: .2,
  fog: { density: 4.2e-3, falloff: 1.0e-2, base: 0, max: .95 },
};

const n1 = makeNoise(701), n2 = makeNoise(702), n3 = makeNoise(703);
const P = (pts) => pts.map(([t, r]) => polar(t, r));
const RIVER = P([[-12, 900], [-20, 420], [-34, 180], [-50, 95], [-64, 58], [-82, 40], [-104, 34], [-128, 36], [-152, 36], [-178, 48], [158, 75], [140, 140]]);
const PATH = P([[-25, 3], [20, 1.5], [88, 3], [103, 8], [116, 16], [123, 26], [127, 38], [129, 52], [130, 70]]);
const POOL = { c: polar(16, 11.5), a: 3.2, b: 2.2 };
const RYOKAN = polar(-148, 19), BRIDGE = polar(-66, 47), PAGODA = polar(-3, 255);
const WATER = -1.1;

function segDist(px, pz, pts) { let b = 1e9, bi = 0; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))), d = Math.hypot(ax + dx * t - px, az + dz * t - pz); if (d < b) { b = d; bi = i; } } return b; }
const poolE = (x, z) => Math.hypot((x - POOL.c[0]) / POOL.a, (z - POOL.c[1]) / POOL.b) + .12 * n1(x / 1.5, z / 1.5);
const riverW = (x, z) => 13 + Math.hypot(x, z) * .03;
function rawH(x, z) {
  const r = Math.hypot(x, z), th = Math.atan2(x, -z) * 180 / Math.PI;
  let h = .2 * fbm(n3, x / 9, z / 9, 3) + .5 * fbm(n1, x / 40, z / 40, 3) * sm(10, 40, r);
  const dr = segDist(x, z, RIVER);
  // steep wooded mountains close all around: you stand at the bottom of the valley
  const valley = sm(25, 160, dr);
  const front = .6 + .4 * Math.cos((th + 20) * Math.PI / 180);
  h += (110 + 190 * front) * sm(55, 650, r) * valley * (.55 + .45 * ridged(n2, x / 520, z / 520, 5)) + 22 * sm(30, 220, r) * fbm(n1, x / 90, z / 90, 3) * valley;
  const dp = Math.hypot(x - PAGODA[0], z - PAGODA[1]); h = Math.max(h, 75 * Math.exp(-(dp * dp) / (95 * 95)) * (1 - .15 * sm(0, 30, dp)));
  // the river bed
  const w = riverW(x, z);
  if (dr < w * 1.5) h = Math.min(h, WATER - .8 * (1 - sm(w * .2, w * .5, dr)) + .5 * sm(w * .45, w * .6, dr) + .9 * sm(w * .6, w * 1.5, dr));
  const e = poolE(x, z); if (e < 1.5) h -= .55 * (1 - sm(.85, 1.05, e));
  return h;
}
const H0 = rawH(0, 0), H = (x, z) => rawH(x, z) - H0, WL = WATER - H0 + .15;

/** four trees painted side by side: red maple, orange maple, golden ginkgo-like, dark cedar (alpha) */
function forestAtlas() {
  return canvas(1024, 512, (g, W, Hh) => {
    const R = rng(91); g.clearRect(0, 0, W, Hh);
    const pals = [["#8e1a0e", "#b8280f", "#d8441a", "#6a140c"], ["#a8400f", "#d0651a", "#e88a2a", "#7a2c0c"], ["#9a7212", "#c8a22a", "#e2c24a", "#6e5210"], ["#13241a", "#1e3524", "#2a4630", "#0c1810"]];
    const lobes = [0, 1, 2].map(() => { const out = [[0, Hh * .4, 70]]; for (let k = 0; k < 7; k++) { const a = -Math.PI * (.1 + .8 * R()), d = 40 + R() * 55; out.push([Math.cos(a) * d * 1.1, Hh * .42 + Math.sin(a) * d * 1.3 + 40, 34 + R() * 26]); } return out; });
    for (let c = 0; c < 4; c++) {
      const x0 = c * 256, cx = x0 + 128, pal = pals[c], cedar = c === 3;
      g.fillStyle = "#2a1c14"; g.fillRect(cx - 5, Hh * .72, 10, Hh * .28);
      for (let i = 0; i < 2600; i++) {
        let x, y;
        if (cedar) { const t = Math.pow(R(), .85), half = 108 * t; y = Hh * .03 + t * Hh * .8; x = cx + (R() * 2 - 1) * half * (.85 + .15 * Math.sin(t * 50)); }
        else { const L = lobes[c][(R() * lobes[c].length) | 0], a = R() * Math.PI * 2, r = Math.sqrt(R()); x = cx + L[0] + Math.cos(a) * r * L[2]; y = L[1] + Math.sin(a) * r * L[2] * .8; }
        const lowShade = (y - Hh * .2) / Hh, k = R();
        g.fillStyle = pal[k < .15 ? 3 : k < .55 ? 0 : k < .85 ? 1 : 2];
        g.globalAlpha = .85; g.beginPath(); g.ellipse(x, y, cedar ? 4 + R() * 5 : 3 + R() * 6, cedar ? 2 + R() * 2 : 3 + R() * 5, R() * 3, 0, 7); g.fill();
        if (lowShade > .35 && R() < .5) { g.fillStyle = "rgba(10,5,3,.35)"; g.beginPath(); g.ellipse(x, y, 4, 3, 0, 0, 7); g.fill(); }
      }
      g.globalAlpha = 1;
    }
  });
}
/** fallen maple leaves scattered on a transparent tile */
function fallenLeaves() {
  return canvas(512, 512, (g, w, h) => {
    const R = rng(55), pal = ["#a81d0d", "#c9341a", "#d8561c", "#e08a2a", "#8a1a10", "#c8a040", "#6e2a14"];
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 150; i++) {
      const x = R() * w, y = R() * h, s = 7 + R() * 9, a = R() * Math.PI * 2;
      for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
        g.save(); g.translate(x + dx, y + dy); g.rotate(a); g.fillStyle = pal[(R() * pal.length) | 0]; g.globalAlpha = .75 + R() * .25; g.beginPath();
        for (let k = 0; k <= 14; k++) { const t = k / 14 * Math.PI * 2 - Math.PI / 2, lobe = k % 2 ? .45 : 1, rr = s * lobe * (t > Math.PI * .35 && t < Math.PI * .65 ? .4 : 1); g.lineTo(Math.cos(t) * rr, Math.sin(t) * rr); }
        g.closePath(); g.fill(); g.restore();
      }
    }
  }, { repeat: true });
}
function tileTex() {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = "#4a5058"; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) { const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, "#353940"); gr.addColorStop(.5, "#76808a"); gr.addColorStop(1, "#353940"); g.fillStyle = gr; g.fillRect(x, 0, 16, h); }
    for (let y = 0; y < h; y += 22) { g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, y, w, 3); }
  }, { repeat: true });
}
function latticeTex() {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = "#3a2416"; g.fillRect(0, 0, w, h);
    for (let x = 4; x < w; x += 11) { g.fillStyle = "#9a6a42"; g.fillRect(x, 0, 6, h); }
    g.fillStyle = "#4a3020"; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
  }, { repeat: true });
}
function lowerTex() {
  return canvas(512, 256, (g, w, h) => {
    g.fillStyle = "#3a2416"; g.fillRect(0, 0, w, h);
    for (let p = 0; p < 4; p++) {
      const x0 = p * 128 + 8;
      if (p % 2) { g.fillStyle = "#f4dcae"; g.fillRect(x0, 16, 112, h - 32); g.strokeStyle = "#4a3020"; g.lineWidth = 3; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x0 + i * 28, 16); g.lineTo(x0 + i * 28, h - 16); g.stroke(); } for (let i = 1; i < 7; i++) { g.beginPath(); g.moveTo(x0, 16 + i * 32); g.lineTo(x0 + 112, 16 + i * 32); g.stroke(); } }
      else { g.fillStyle = "#1e130b"; g.fillRect(x0, 16, 112, h - 32); for (let x = x0 + 3; x < x0 + 112; x += 9) { g.fillStyle = "#9a6a42"; g.fillRect(x, 16, 5, h - 32); } }
    }
  });
}
function upperTex() {
  return canvas(512, 256, (g, w, h) => {
    g.fillStyle = "#e9dcc4"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#3c2818"; g.fillRect(0, 0, w, 14); g.fillRect(0, h - 14, w, 14);
    for (let x = 0; x <= w; x += 128) g.fillRect(x - 6, 0, 12, h);
    for (let x = 20; x < w; x += 128) { g.fillStyle = "#f6e6c4"; g.fillRect(x, 40, 88, 150); g.strokeStyle = "#4a3020"; g.lineWidth = 3; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + i * 22, 40); g.lineTo(x + i * 22, 190); g.stroke(); } for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(x, 40 + i * 25); g.lineTo(x + 88, 40 + i * 25); g.stroke(); } }
  });
}

function mapleTex() {
  return canvas(512, 512, (g, w, h) => {
    const R = rng(33), pal = ["#b3200f", "#d23b12", "#e0621a", "#c9281a", "#e8962a", "#9e1a12", "#f0b23a"];
    g.clearRect(0, 0, w, h);
    const leaf = (x, y, s, a, c) => {
      g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.beginPath();
      for (let i = 0; i <= 14; i++) { const t = i / 14 * Math.PI * 2 - Math.PI / 2, lobe = i % 2 ? .45 : 1, rr = s * lobe * (t > Math.PI * .35 && t < Math.PI * .65 ? .4 : 1); g.lineTo(Math.cos(t) * rr, Math.sin(t) * rr); }
      g.closePath(); g.fill(); g.strokeStyle = "rgba(60,10,5,.35)"; g.lineWidth = 1; for (let i = 0; i < 5; i++) { const t = -Math.PI / 2 + (i - 2) * .7; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(t) * s * .85, Math.sin(t) * s * .85); g.stroke(); }
      g.restore();
    };
    for (let i = 0; i < 260; i++) { const a = R() * TAU, rr = Math.sqrt(R()) * w * .44; leaf(w / 2 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr, 14 + R() * 14, R() * TAU, pal[(R() * pal.length) | 0]); }
  });
}
function bambooLeafTex() {
  return canvas(256, 256, (g, w, h) => {
    const R = rng(44); g.clearRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = w / 2 + (R() - .5) * w * .8, y = h * (.15 + R() * .8), a = -Math.PI / 2 + (R() - .5) * 2.2, L = 30 + R() * 40;
      g.save(); g.translate(x, y); g.rotate(a); const k = .7 + R() * .5;
      g.fillStyle = `rgb(${60 * k | 0},${110 * k | 0},${40 * k | 0})`; g.beginPath(); g.ellipse(L / 2, 0, L / 2, 4 + R() * 2, 0, 0, TAU); g.fill(); g.restore();
    }
  });
}
function shojiTex() {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = "#f6ead2"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#5a3e28"; g.lineWidth = 5; g.strokeRect(2, 2, w - 4, h - 4); g.lineWidth = 2.5;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke(); }
    for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(0, i * h / 6); g.lineTo(w, i * h / 6); g.stroke(); }
  });
}

function maple(R, leafMat, barkMat, scale) {
  const g = new THREE.Group(), tubes = [], cards = [];
  const trunk = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3((R() - .5) * .6, 1.4, (R() - .5) * .6), new THREE.Vector3((R() - .5) * 1.2, 2.6, (R() - .5) * 1.2)]);
  tubes.push(new THREE.TubeGeometry(trunk, 10, .16, 7));
  const top = trunk.getPoint(1);
  for (let b = 0; b < 6; b++) {
    const a = b / 6 * TAU + R() * .6, L = 2.2 + R() * 1.8, rise = .6 + R() * 1.4;
    const s = trunk.getPoint(.6 + R() * .4), end = s.clone().add(new THREE.Vector3(Math.cos(a) * L, rise, Math.sin(a) * L));
    const c = new THREE.CatmullRomCurve3([s, s.clone().lerp(end, .5).add(new THREE.Vector3(0, .5, 0)), end]);
    tubes.push(new THREE.TubeGeometry(c, 8, .07, 5));
    // layered foliage pads around the branch end, like a Japanese maple
    for (let k = 0; k < 14; k++) {
      const p = end.clone().add(new THREE.Vector3((R() - .5) * 2.6, (R() - .3) * 1.2, (R() - .5) * 2.6));
      const q = new THREE.PlaneGeometry(1.5 + R(), 1.5 + R()).rotateX(-Math.PI / 2 + (R() - .5) * .9).rotateY(R() * TAU).translate(p.x, p.y, p.z);
      const n = q.attributes.normal; for (let i = 0; i < n.count; i++) { const v = new THREE.Vector3(p.x - top.x, 1.6, p.z - top.z).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
      cards.push(q);
    }
  }
  const trunkM = new THREE.Mesh(mergeGeometries(tubes), barkMat); trunkM.castShadow = trunkM.receiveShadow = true;
  const leaves = new THREE.Mesh(mergeGeometries(cards), leafMat); leaves.castShadow = true; leaves.receiveShadow = true;
  g.add(trunkM, leaves); g.scale.setScalar(scale); return g;
}

function lantern(stone, glow) {
  const g = new THREE.Group(), add = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.castShadow = o.receiveShadow = true; g.add(o); };
  add(new THREE.CylinderGeometry(.32, .38, .18, 6), stone, .09);
  add(new THREE.CylinderGeometry(.11, .14, .8, 8), stone, .58);
  add(new THREE.CylinderGeometry(.3, .26, .12, 6), stone, 1.04);
  add(new THREE.BoxGeometry(.34, .3, .34), glow, 1.25);
  add(new THREE.ConeGeometry(.5, .32, 6), stone, 1.56);
  add(new THREE.SphereGeometry(.08, 8, 6), stone, 1.78);
  return g;
}


/** irimoya: a hip roof whose upper part turns into a gable, with eaves lifted at the corners */
function irimoya(w, d, h, over) {
  const ex = w / 2 + over, ez = d / 2 + over, tx = w / 2 * .6, tz = d * .16, ty = h * .5, lift = over * .55;
  const E = (sx, sz) => [sx * ex, (Math.abs(sx) && Math.abs(sz) ? lift : 0), sz * ez];
  const T = (sx, sz) => [sx * tx, ty, sz * tz], Rg = (sx) => [sx * (tx + .3), h, 0];
  const pos = [], uv = [];
  const quad = (a, b, c, d2) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d2); uv.push(a[0] / 3, a[1] / 2 + Math.abs(a[2]) / 2, b[0] / 3, b[1] / 2 + Math.abs(b[2]) / 2, c[0] / 3, c[1] / 2 + Math.abs(c[2]) / 2, a[0] / 3, a[1] / 2 + Math.abs(a[2]) / 2, c[0] / 3, c[1] / 2 + Math.abs(c[2]) / 2, d2[0] / 3, d2[1] / 2 + Math.abs(d2[2]) / 2); };
  // eaves curve gently: an intermediate ring between the eave and the hip top
  const M = (sx, sz) => { const e = E(sx, sz), t = T(sx, sz); return [e[0] * .62 + t[0] * .38, ty * .25 + e[1] * .4, e[2] * .62 + t[2] * .38]; };
  for (const s of [1, -1]) {
    quad(E(-1, s), E(1, s), M(1, s), M(-1, s)); quad(M(-1, s), M(1, s), T(1, s), T(-1, s));       // long sides
    quad(E(s, 1), E(s, -1), M(s, -1), M(s, 1)); quad(M(s, 1), M(s, -1), T(s, -1), T(s, 1));       // hip ends
    quad(T(-1, s), T(1, s), Rg(1), Rg(-1));                                                         // gable slopes
  }
  const roof = new THREE.BufferGeometry(); roof.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); roof.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); roof.computeVertexNormals();
  const gp = []; for (const s of [1, -1]) gp.push(s * tx, ty, tz, s * tx, ty, -tz, s * (tx + .3), h, 0);
  const gable = new THREE.BufferGeometry(); gable.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3)); gable.computeVertexNormals();
  return { roof, gable, ridge: new THREE.BoxGeometry(2 * (tx + .3) + .5, .32, .32).translate(0, h + .05, 0) };
}

function ryokan(vis, R) {
  const g = new THREE.Group();
  const tile = patch(A.roof ? std(A.roof, [3, 3], { side: THREE.DoubleSide, color: 0x9aa0a8 }) : new THREE.MeshStandardMaterial({ map: tileTex(), roughness: .5, metalness: .15, side: THREE.DoubleSide }), { key: "tiles", vis });
  const wood = patch(A.woodDark ? std(A.woodDark, [3, 1], { side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ map: woodPlanks({ base: [92, 62, 40], planks: 8, seed: 12 }), roughness: .8, side: THREE.DoubleSide }), { key: "rwood", vis });
  const dark = A.woodDark ? std(A.woodDark, [1, 2], { color: 0x8a7a70 }) : new THREE.MeshStandardMaterial({ color: 0x3a2617, roughness: .8 });
  const lat = lowerTex(); lat.repeat.set(3, 1);
  const lower = new THREE.MeshStandardMaterial({ map: lat, roughness: .85, emissive: 0xffa050, emissiveMap: lat, emissiveIntensity: .55 });
  const up = upperTex(); up.repeat.set(2, 1);
  const upper = new THREE.MeshStandardMaterial({ map: up, roughness: .9, emissive: 0xffc070, emissiveMap: up, emissiveIntensity: .45 });
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
  const W = 14, Dp = 8, F0 = .9, h1 = 2.8, h2 = 2.5;
  // stilts and the raised floor
  for (let i = 0; i <= 7; i++) for (const zz of [-Dp / 2, Dp / 2 + 1.6]) box(.22, F0, .22, dark, -W / 2 + i * W / 7, F0 / 2, zz);
  box(W, .2, Dp, wood, 0, F0, 0);
  box(W, h1, Dp - .2, lower, 0, F0 + h1 / 2, -.1);
  // the engawa: a veranda with its railing
  box(W, .12, 1.7, wood, 0, F0 - .02, Dp / 2 + .85);
  for (let i = 0; i <= 14; i++) box(.08, .8, .08, dark, -W / 2 + i * W / 14, F0 + .4, Dp / 2 + 1.65);
  box(W, .08, .1, dark, 0, F0 + .82, Dp / 2 + 1.65); box(W, .06, .08, dark, 0, F0 + .45, Dp / 2 + 1.65);
  for (let i = 0; i <= 7; i++) box(.2, h1, .2, dark, -W / 2 + i * W / 7, F0 + h1 / 2, Dp / 2 + 1.6);
  // the pent roof between the floors, then the upper floor and its irimoya roof
  const pent = irimoya(W + 1.2, Dp + 3.4, 1.0, .9);
  const pr = new THREE.Mesh(pent.roof, tile); pr.position.set(0, F0 + h1 + .05, .8); pr.scale.y = .9; pr.castShadow = true; g.add(pr);
  box(W - 2.4, h2, Dp - 2.6, upper, 0, F0 + h1 + h2 / 2 + .35, -.2);
  const ir = irimoya(W - 2.4, Dp - 2.6, 5.2, 2.2);
  const roof = new THREE.Mesh(ir.roof, tile); roof.position.set(0, F0 + h1 + h2 + .3, -.2); roof.castShadow = true; g.add(roof);
  const gab = new THREE.Mesh(ir.gable, wood); gab.position.copy(roof.position); g.add(gab);
  const ridge = new THREE.Mesh(ir.ridge, new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: .5 })); ridge.position.copy(roof.position); g.add(ridge);
  // paper lanterns hanging under the eaves
  const lampM = new THREE.MeshStandardMaterial({ color: 0x5a2a10, emissive: 0xff9a40, emissiveIntensity: 2.2, roughness: .8 });
  [-4.5, 0, 4.5].forEach((x) => { const l = new THREE.Mesh(new THREE.SphereGeometry(.28, 16, 12), lampM); l.scale.set(1, 1.35, 1); l.position.set(x, F0 + h1 - .55, Dp / 2 + 1.25); g.add(l); });
  const lamp = new THREE.PointLight(0xffa050, 3.5, 12, 1.8); lamp.position.set(0, F0 + h1 - .8, Dp / 2 + 2); g.add(lamp);
  void R; return g;
}

function pagoda() {
  const g = new THREE.Group(), body = A.woodDark ? std(A.woodDark, [2, 1], { color: 0xc08070 }) : new THREE.MeshStandardMaterial({ color: 0x5a2f1e, roughness: .8 }), white = new THREE.MeshStandardMaterial({ color: 0xd9d0c0, roughness: .9 }), roofM = A.roof ? std(A.roof, [4, 2]) : new THREE.MeshStandardMaterial({ color: 0x2c2e32, roughness: .6 });
  let y = 0;
  const base = new THREE.Mesh(new THREE.BoxGeometry(9, 1.2, 9), white); base.position.y = .6; g.add(base); y = 1.2;
  for (let k = 0; k < 5; k++) {
    const s = 6.4 * (1 - .11 * k), hb = 3.2 - k * .15;
    const b = new THREE.Mesh(new THREE.BoxGeometry(s, hb, s), k % 2 ? body : body); b.position.y = y + hb / 2; g.add(b);
    const band = new THREE.Mesh(new THREE.BoxGeometry(s + .1, .5, s + .1), white); band.position.y = y + hb - .4; g.add(band);
    y += hb;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(s * .98, 1.7, 4, 1).rotateY(Math.PI / 4), roofM); roof.scale.set(1.45, 1, 1.45); roof.position.y = y + .5; g.add(roof);
    y += .9;
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(.12, .2, 7, 8), new THREE.MeshStandardMaterial({ color: 0x6a5a3a, roughness: .4, metalness: .6 })); spire.position.y = y + 3.5; g.add(spire);
  for (let i = 0; i < 9; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(.42 - i * .02, .06, 6, 16).rotateX(Math.PI / 2), spire.material); r.position.y = y + 1 + i * .5; g.add(r); }
  return g;
}

function bridge(vis) {
  const g = new THREE.Group(), wood = patch(A.woodWarm ? std(A.woodWarm, [1, 1], { color: 0xa08878 }) : new THREE.MeshStandardMaterial({ map: woodPlanks({ base: [96, 70, 50], planks: 12, seed: 31 }), roughness: .85 }), { key: "bwood", vis });
  const L = 30, Wd = 2.6, rise = 1.6, N = 24, curve = (t) => rise * Math.sin(Math.PI * t);
  const dummy = new THREE.Object3D(), planks = new THREE.InstancedMesh(new THREE.BoxGeometry(L / N + .02, .12, Wd), wood, N), posts = [];
  for (let i = 0; i < N; i++) {
    const t = (i + .5) / N, t2 = (i + 1) / N, t1 = i / N, a = Math.atan2(curve(t2) - curve(t1), L / N);
    dummy.position.set(-L / 2 + t * L, curve(t), 0); dummy.rotation.set(0, 0, a); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); planks.setMatrixAt(i, dummy.matrix);
  }
  planks.castShadow = planks.receiveShadow = true; g.add(planks);
  const rail = (zz) => { const pts = []; for (let i = 0; i <= 30; i++) { const t = i / 30; pts.push(new THREE.Vector3(-L / 2 + t * L, curve(t) + .9, zz)); } g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, .06, 6), wood)); };
  rail(Wd / 2 - .05); rail(-Wd / 2 + .05);
  for (let i = 0; i <= 12; i++) { const t = i / 12; for (const zz of [Wd / 2 - .05, -Wd / 2 + .05]) { const p = new THREE.Mesh(new THREE.BoxGeometry(.1, .95, .1), wood); p.position.set(-L / 2 + t * L, curve(t) + .45, zz); g.add(p); posts.push(p); } }
  for (let i = 1; i < 6; i++) { const t = i / 6; for (const zz of [Wd / 2 - .3, -Wd / 2 + .3]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 6, 8), wood); p.position.set(-L / 2 + t * L, curve(t) - 3, zz); p.castShadow = true; g.add(p); } }
  return g;
}

function fences(pathPts, sides, vis, R) {
  const wood = patch(new THREE.MeshStandardMaterial({ color: 0x5a3f2a, roughness: .9 }), { key: "fence", vis });
  const curve = new THREE.CatmullRomCurve3(pathPts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const L = curve.getLength(), n = Math.floor(L / 2), mats = [], dummy = new THREE.Object3D(), T = new THREE.Vector3(), Q = new THREE.Vector3();
  const posts = [], rails = [];
  for (const side of sides) for (let i = 0; i <= n; i++) {
    const u = i / n; curve.getPointAt(u, Q); curve.getTangentAt(u, T);
    const nx = -T.z * side, nz = T.x * side, x = Q.x + nx * 1.7, z = Q.z + nz * 1.7, y = H(x, z);
    posts.push([x, y, z]);
    if (i < n) { const u2 = (i + 1) / n, Q2 = curve.getPointAt(u2), T2 = curve.getTangentAt(u2), x2 = Q2.x - T2.z * side * 1.7, z2 = Q2.z + T2.x * side * 1.7; rails.push([x, y, z, x2, H(x2, z2), z2]); }
  }
  const pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(.06, .07, 1.1, 6).translate(0, .55, 0), wood, posts.length);
  posts.forEach(([x, y, z], i) => { dummy.position.set(x, y - .05, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); pm.setMatrixAt(i, dummy.matrix); });
  const rm = new THREE.InstancedMesh(new THREE.CylinderGeometry(.04, .04, 1, 5).rotateZ(Math.PI / 2), wood, rails.length * 2);
  rails.forEach(([x, y, z, x2, y2, z2], i) => { for (let k = 0; k < 2; k++) { const len = Math.hypot(x2 - x, z2 - z); dummy.position.set((x + x2) / 2, (y + y2) / 2 + .45 + k * .45, (z + z2) / 2); dummy.rotation.set(0, -Math.atan2(z2 - z, x2 - x), 0); dummy.scale.set(len, 1, 1); dummy.updateMatrix(); rm.setMatrixAt(i * 2 + k, dummy.matrix); } });
  pm.castShadow = rm.castShadow = true; void mats; void R;
  const g = new THREE.Group(); g.add(pm, rm);
  if (A.bamboo) {   // a woven bamboo screen between the posts, as along the Sagano path
    const bm = patch(std(A.bamboo, null, { side: THREE.DoubleSide }), { key: "bamboofence", vis });
    const panel = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), bm, rails.length);
    rails.forEach(([x, y, z, x2, y2, z2], i) => { const len = Math.hypot(x2 - x, z2 - z); dummy.position.set((x + x2) / 2, (y + y2) / 2 + .55, (z + z2) / 2); dummy.rotation.set(0, -Math.atan2(z2 - z, x2 - x), 0); dummy.scale.set(len, 1.05, 1); dummy.updateMatrix(); panel.setMatrixAt(i, dummy.matrix); });
    panel.castShadow = panel.receiveShadow = true; g.add(panel);
  }
  return g;
}

export async function buildArashiyama(dest, env, renderer, progress = () => {}) {
  const scene = new THREE.Scene(), tick = () => new Promise((r) => setTimeout(r, 0)), R = rng(71);
  const atm = createAtmosphere({ ...ATMOSPHERE, time: env.time });
  scene.add(atm.sky, atm.glare);
  scene.fog = new THREE.FogExp2(0xffffff, 1e-4);
  const base = new URL("../../assets/arashiyama", import.meta.url).href;
  A = await loadAll({
    ground: textureSet(`${base}/textures/ground`), flag: textureSet(`${base}/textures/flagstone`), cobble: textureSet(`${base}/textures/cobble`),
    roof: textureSet(`${base}/textures/roof`), woodDark: textureSet(`${base}/textures/wood_dark`), woodWarm: textureSet(`${base}/textures/wood_warm`),
    bark: textureSet(`${base}/textures/bark`), bamboo: textureSet(`${base}/textures/bamboo_fence`), stone: textureSet(`${base}/textures/stone_wall`),
    rocks1: model(`${base}/models/rock_moss_set_01.glb`), rocks2: model(`${base}/models/rock_moss_set_02.glb`), boulder: model(`${base}/models/boulder_01.glb`), fern: model(`${base}/models/fern_02.glb`),
    sky: hdr(`${base}/sky/misty_morning.hdr`),
  });
  progress(.08);
  if (A.sky) { const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(A.sky).texture; pm.dispose(); A.sky.dispose(); scene.environmentIntensity = .6; }
  else { scene.environment = envFromSky(renderer, ATMOSPHERE); scene.environmentIntensity = .75; }
  const sun = new THREE.DirectionalLight(new THREE.Color(...ATMOSPHERE.sunColor), 2.6);
  sun.position.copy(atm.sunDir).multiplyScalar(200); sun.castShadow = true;
  const sc = sun.shadow.camera; sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 50; sc.far = 500;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .04;
  scene.add(sun, sun.target);
  progress(.12); await tick();

  // ---- ground: a stone terrace, paved paths, moss and fallen leaves, the hills
  const PN = 512, PH = 64, pd = new Uint8Array(PN * PN * 4);
  for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) {
    const x = -PH + (i + .5) / PN * 2 * PH, z = -PH + (j + .5) / PN * 2 * PH, d = segDist(x, z, PATH), e = poolE(x, z), r = Math.hypot(x, z);
    const o = (j * PN + i) * 4;
    pd[o] = Math.max(1 - sm(1.1, 1.5 + .2 * n2(x / 2, z / 2), d), 1 - sm(8.5, 11 + 1.5 * n2(x / 5, z / 5), r)) * 255;   // pavement
    pd[o + 1] = (1 - sm(1.05, 1.35, e)) * 255;
    const dr = segDist(x, z, RIVER), w = riverW(x, z); pd[o + 2] = (1 - sm(w * .5, w * .8, dr)) * 255;                  // river banks: pebbles
    pd[o + 3] = (1 - sm(1.1, 1.5 + .2 * n2(x / 2, z / 2), segDist(x, z, PATH.slice(3)))) * sm(8, 11, r) * 255;   // the path alone (cobbles)
  }
  const pathTex = dataTex(pd, PN, PN, { repeat: false });
  const vis = sunShade(H, SUN, 96, 4800);
  const ground = groundMaterial(vis, {
    key: A.ground ? "arashi4" : "arashi3", uniforms: { tPath: { value: pathTex }, uPB: { value: new THREE.Vector3(-PH, -PH, PH * 2) }, tLeaf: { value: fallenLeaves() },
      ...(A.ground && A.flag && A.cobble ? { tGc: { value: A.ground.map }, tGn: { value: A.ground.normalMap }, tGr: { value: A.ground.roughnessMap }, tFc: { value: A.flag.map }, tFn: { value: A.flag.normalMap }, tFr: { value: A.flag.roughnessMap }, tCc: { value: A.cobble.map }, tCn: { value: A.cobble.normalMap }, tCr: { value: A.cobble.roughnessMap } } : {}) },
    pars: "uniform sampler2D tPath, tLeaf; uniform vec3 uPB;" + (A.ground ? "uniform sampler2D tGc, tGn, tGr, tFc, tFn, tFr, tCc, tCn, tCr;" : ""),
    albedo: /* glsl */`
      vec4 mac = texture2D(tMac, P.xz / 300.), mac2 = texture2D(tMac, P.xz / 17.), mac3 = texture2D(tMac, P.xz / 3.), det = texture2D(tDet, P.xz / 1.1);
      vec2 pu = (P.xz - uPB.xy) / uPB.z; vec4 pm = (pu.x > 0. && pu.x < 1. && pu.y > 0. && pu.y < 1.) ? texture2D(tPath, pu) : vec4(0.);
      vec3 moss = mix(vec3(.05, .1, .03), vec3(.15, .21, .06), mac2.r * .7 + mac3.g * .5 - .1) * (.55 + .6 * det.r);
      moss = mix(moss, vec3(.2, .15, .08) * (.7 + .5 * det.a), smoothstep(.55, .75, mac2.a) * .7);   // bare earth between the moss
      // large flagstones, worn and damp
      vec4 fl = texture2D(tDet, P.xz / 17. + vec2(.37, .11));
      vec3 flag = mix(vec3(.36, .33, .3), vec3(.52, .49, .45), fl.b) * (.8 + .3 * mac3.a);
      flag *= mix(.4, 1., smoothstep(.1, .22, fl.g));                       // dark joints between the stones
      // maple leaves scattered everywhere
      vec4 l1 = texture2D(tLeaf, P.xz / 2.3), l2 = texture2D(tLeaf, mat2(.8, -.6, .6, .8) * P.xz / 3.1 + .37);
      float under = smoothstep(.35, .75, mac2.b) * .6 + .4;
      float leaves = clamp(l1.a * under + l2.a * (under - .3), 0., 1.) * (1. - smoothstep(25., 60., dist));
      vec3 leafC = l1.a > l2.a ? l1.rgb : l2.rgb;
      vec3 pebbles = mix(vec3(.35, .34, .32), vec3(.55, .53, .5), det.g);
      vec4 cr = texture2D(tMac, P.xz / 38.), cr2 = texture2D(tMac, P.xz / 9.);
      float k = cr.r * .6 + cr2.g * .4;
      // from afar the slopes are a canopy: rounded crowns of red, orange and gold, with dark cedars between
      vec4 cw = texture2D(tDet, P.xz / 150.), cc = texture2D(tMac, P.xz / 70.);
      float crown = smoothstep(.15, .65, cw.g);
      vec3 cA = mix(vec3(.5, .08, .03), vec3(.68, .26, .05), smoothstep(.35, .6, cc.r));
      cA = mix(cA, vec3(.62, .46, .12), smoothstep(.62, .75, cc.g));
      cA = mix(cA, vec3(.05, .09, .05), smoothstep(.5, .66, cc.b + (k - .5) * .4));
      vec3 hills = cA * (.3 + .85 * crown) * (.8 + .4 * cr2.b);
      float far = smoothstep(40., 140., dist);
      vec3 col = mix(moss, flag, pm.r);
      col = mix(col, pebbles, pm.b);
      col = mix(col, leafC, leaves * (1. - pm.b * .7));
      col = mix(col, vec3(.25, .24, .22), pm.g);
      col = mix(col, hills, far);
      diffuseColor.rgb = col;
      gHgt = mix(det.r, fl.g * 1.5, pm.r) * (1. - far) + leaves * .4 + crown * far * 4.;
      gBump = mix(.015 * (1. - smoothstep(8., 40., dist)), 1.2, far * (1. - smoothstep(400., 1500., dist)));
      gRough = mix(.95, .55, pm.r);` + (A.ground && A.flag && A.cobble ? /* glsl */`
      { // photographed forest floor, irregular flagstones on the terrace, mossy cobbles on the path
        vec2 g1 = P.xz / 1.3, g2 = mat2(.8, -.6, .6, .8) * P.xz / 1.9 + .37;
        float gm = smoothstep(.35, .65, mac2.g);
        vec3 gC = mix(texture2D(tGc, g1).rgb, texture2D(tGc, g2).rgb, gm);
        vec3 gN = mix(texture2D(tGn, g1).rgb, texture2D(tGn, g2).rgb, gm) * 2. - 1.;
        float gR = mix(texture2D(tGr, g1).r, texture2D(tGr, g2).r, gm);
        vec2 f1 = P.xz / 2.6; vec3 fC = texture2D(tFc, f1).rgb, fN = texture2D(tFn, f1).rgb * 2. - 1.; float fR = texture2D(tFr, f1).r;
        vec2 c1 = P.xz / 1.6; vec3 cC = texture2D(tCc, c1).rgb, cN = texture2D(tCn, c1).rgb * 2. - 1.; float cR = texture2D(tCr, c1).r;
        float onPath = pm.a, onFlag = clamp(pm.r - pm.a, 0., 1.);
        vec3 base = mix(moss, gC, smoothstep(.5, .8, mac2.b * .7 + mac.g * .5) * .75);           // moss in the open, leaf litter under the trees
        vec3 c = mix(base, fC * (.85 + .25 * mac3.a), onFlag); c = mix(c, cC, onPath);
        c = mix(c, leafC, leaves * .5 * (1. - pm.b * .7));
        c = mix(c, pebbles, pm.b); c = mix(c, vec3(.25, .24, .22), pm.g);
        diffuseColor.rgb = mix(c, hills, far);
        vec3 tn = mix(mix(gN, fN, onFlag), cN, onPath);
        gNrm = vec3(tn.x, 0., -tn.y) * (1. - far) * .9; gBump = far * gBump;
        gRough = mix(mix(mix(gR, fR, onFlag), cR, onPath), .95, far);
      }` : ""),
  });
  const dens = (th) => 1 + 1.6 * Math.exp(-(((th + 60) / 60) ** 2));
  const full = new THREE.Mesh(polarGeometry(H, { nA: env.mobile ? 480 : 600, dens }), ground);
  const lite = new THREE.Mesh(polarGeometry(H, { nA: 200, dens, k: 2.4 }), ground);
  full.receiveShadow = lite.receiveShadow = true; full.frustumCulled = lite.frustumCulled = false;
  scene.add(full, lite);
  progress(.3); await tick();

  // ---- the river, the bridge, the ryokan, the pagoda
  const rpts = RIVER.map(([x, z]) => new THREE.Vector3(x, WL, z)), rc = new THREE.CatmullRomCurve3(rpts), NS = 220, rpos = [], ruv = [], ridx = [];
  for (let i = 0; i <= NS; i++) { const u = i / NS, p = rc.getPointAt(u), t = rc.getTangentAt(u), w = riverW(p.x, p.z) * .62; for (const s of [-1, 1]) { rpos.push(p.x - t.z * w * s, WL, p.z + t.x * w * s); ruv.push(s, u); } }
  for (let i = 0; i < NS; i++) { const a = i * 2; ridx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.Float32BufferAttribute(rpos, 3)); rg.setAttribute("uv", new THREE.Float32BufferAttribute(ruv, 2)); rg.setIndex(ridx);
  const waterMat = new THREE.ShaderMaterial({
    uniforms: { uTime: env.time, tMac: { value: macroNoise() } },
    vertexShader: "varying vec3 vW; varying vec2 vU; void main(){ vU = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform float uTime; uniform sampler2D tMac; varying vec3 vW; varying vec2 vU; ${atm.SKY}
      void main(){ vec3 v = vW - cameraPosition; float dist = length(v); vec3 V = -v / dist;
        float h = texture2D(tMac, vW.xz * .08 + vec2(uTime * .03, uTime * .01)).r - texture2D(tMac, vW.xz * .2 - uTime * .02).g;
        vec3 N = normalize(vec3(h * .3, 1., -h * .25)); float f = .03 + .97 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 c = mix(vec3(.08, .14, .13), skyColor(reflect(-V, N)) * .92, f);
        c = mix(c, vec3(.85, .86, .87), (1. - exp(-dist / 300.)) * .7 + .12);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const river = new THREE.Mesh(rg, waterMat); river.frustumCulled = false; scene.add(river);
  const br = bridge(vis);
  { let bu = 0, bd = 1e9; for (let i = 0; i <= 400; i++) { const p = rc.getPointAt(i / 400), d = Math.hypot(p.x - BRIDGE[0], p.z - BRIDGE[1]); if (d < bd) { bd = d; bu = i / 400; } }
    const p = rc.getPointAt(bu), t = rc.getTangentAt(bu); br.position.set(p.x, WL + .9, p.z); br.rotation.y = Math.atan2(-t.x, -t.z); }
  scene.add(br);
  const ry = ryokan(vis, R), [rx, rz] = RYOKAN, rY = Math.min(H(rx, rz), H(rx + 5, rz), H(rx - 5, rz));
  ry.position.set(rx, rY - .1, rz); ry.rotation.y = Math.atan2(-rx, -rz) + Math.PI + .65; scene.add(ry);
  // the pagoda stands on the crest you see from the terrace, above the mist
  const [gx, gz] = PAGODA;
  const pg = pagoda(); pg.position.set(gx, H(gx, gz) - 1.5, gz); pg.rotation.y = .4; pg.scale.setScalar(1.6); scene.add(pg);
  progress(.45); await tick();

  // ---- maples, and the forest on the slopes
  const leafMat = patch(new THREE.MeshStandardMaterial({ map: mapleTex(), alphaTest: .4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: .7 }), {
    key: "maple", noFlip: true, uniforms: { uTime: env.time }, vertexPars: "uniform float uTime;",
    vertex: "transformed.x += sin(uTime * 1.3 + position.z * .8) * .04 * smoothstep(1.5, 5., position.y); transformed.z += sin(uTime * 1.1 + position.x * .7) * .03 * smoothstep(1.5, 5., position.y);",
    light: "{ vec3 Vd = normalize(vW - cameraPosition); float bl = pow(max(dot(Vd, normalize(vec3(.88, .37, .35))), 0.), 4.); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1., .7, .4) * bl * 1.6; }",
  });
  const barkMat = A.bark ? std(A.bark, [4, 1], { color: 0xb8a898 }) : new THREE.MeshStandardMaterial({ color: 0x3a2d24, roughness: .9 });
  if (A.bark) for (const k of ["map", "normalMap", "roughnessMap"]) { barkMat[k].rotation = Math.PI / 2; }
  const maples = [[-112, 10, 1.25], [-178, 9, 1.1], [-62, 21, 1.25], [-30, 31, 1.1], [32, 19, 1.3], [50, 26, 1.2], [64, 15, 1.05], [5, 34, 1.15], [-88, 15, .9]];
  maples.forEach(([th, r, s]) => { const [x, z] = polar(th, r), t = maple(R, leafMat, barkMat, s); t.position.set(x, H(x, z) - .05, z); t.rotation.y = R() * TAU; scene.add(t); });
  const atlas = forestAtlas();
  const forestM = patch(new THREE.MeshStandardMaterial({ map: atlas, alphaTest: .45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: .85 }), {
    key: "forestcards", vis, noFlip: true, vertexPars: "attribute float aCell;",
    vertex: "vMapUv.x = vMapUv.x * .25 + aCell * .25;",
    light: "{ vec3 Vd = normalize(vW - cameraPosition); float bl = pow(max(dot(Vd, normalize(vec3(.88, .37, .35))), 0.), 4.); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1., .75, .45) * bl * 1.2; }",
  });
  const cardG = mergeGeometries([0, 1, 2].map((i) => new THREE.PlaneGeometry(.5, 1, 2, 2).translate(0, .5, 0).rotateY(i * Math.PI / 3)));
  { const p = cardG.attributes.position, n = cardG.attributes.normal; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), hh = Math.hypot(x, z); const v = new THREE.Vector3(hh ? x / hh * Math.min(1, hh * 5) : 0, .6 + (y - .5) * .4, hh ? z / hh * Math.min(1, hh * 5) : 0).normalize(); n.setXYZ(i, v.x, v.y, v.z); } }
  const trees = [];
  for (let i = 0; i < 40000 && trees.length < 4200 * env.quality; i++) {
    const a = R() * 360, r = 85 + Math.pow(R(), .85) * 560, [x, z] = polar(a, r);
    if (a > 60 && a < 170 && r < 95) continue;
    if (a > -40 && a < 25 && r < 230 && R() < .75) continue;               // keep the view to the pagoda
    if (segDist(x, z, RIVER) < riverW(x, z) * .75) continue;
    const y = H(x, z), slopeK = .5 + .5 * n2(x / 140, z / 140);
    if (R() > .55 + .45 * slopeK) continue;
    const cedarK = .08 + .22 * sm(-.2, .5, n1(x / 260, z / 260)) * sm(150, 350, r), cell = R() < cedarK ? 3 : (R() < .45 ? 0 : R() < .65 ? 1 : 2);
    trees.push([x, y, z, (cell === 3 ? 16 + R() * 12 : 9 + R() * 7) * (1 + r / 450), cell]);
  }
  const cells = new Float32Array(trees.length);
  const forest = new THREE.InstancedMesh(cardG, forestM, trees.length), dummy = new THREE.Object3D(), col = new THREE.Color();
  trees.forEach(([x, y, z, s, cell], i) => { dummy.position.set(x, y - s * .18, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.set(s * (cell === 3 ? .55 : 1.1), s, s * (cell === 3 ? .55 : 1.1)); dummy.updateMatrix(); forest.setMatrixAt(i, dummy.matrix); forest.setColorAt(i, col.setScalar(.8 + R() * .35)); cells[i] = cell; });
  cardG.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 1));
  forest.computeBoundingSphere(); scene.add(forest);
  // trimmed azalea bushes and young maples around the terrace, as in a Japanese garden
  const bushG = new THREE.IcosahedronGeometry(1, 3), bpos = bushG.attributes.position;
  for (let i = 0; i < bpos.count; i++) { const k = 1 + .1 * n3(bpos.getX(i) * 2.5 + bpos.getZ(i), bpos.getY(i) * 2.5) + .04 * n1(bpos.getX(i) * 9, bpos.getZ(i) * 9); bpos.setXYZ(i, bpos.getX(i) * k, Math.max(-.25, bpos.getY(i) * k * .7), bpos.getZ(i) * k); }
  bushG.computeVertexNormals();
  const bushM = patch(new THREE.MeshStandardMaterial({ roughness: .95 }), { key: "azalea", vis, uniforms: { tDet: { value: groundDetail() } }, fragmentPars: "uniform sampler2D tDet;",
    albedo: "vec4 t = texture2D(tDet, vW.xz * 1.6 + vW.y); diffuseColor.rgb *= .45 + .9 * t.r * (.6 + .5 * t.a);",
    bump: "{ vec4 t = texture2D(tDet, vW.xz * 1.6 + vW.y); normal = normalize(normal + vec3(t.r - .5, t.g - .5, 0.) * .8); }" });
  const bushes = [];
  for (let i = 0; i < 600 && bushes.length < (A.fern ? 0 : 22); i++) { const a = R() * 360, r = 7 + R() * 22, [x, z] = polar(a, r); if (segDist(x, z, PATH) < 2.4 || poolE(x, z) < 1.4 || segDist(x, z, RIVER) < riverW(x, z) * .65 || Math.hypot(x - RYOKAN[0], z - RYOKAN[1]) < 10) continue; bushes.push([x, H(x, z), z, .5 + R() * .7]); }
  const bush = new THREE.InstancedMesh(bushG, bushM, Math.max(1, bushes.length)); bush.count = bushes.length;
  const bushPal = [[.06, .12, .04], [.05, .1, .035], [.08, .14, .045], [.38, .08, .04], [.07, .13, .04]];
  bushes.forEach(([x, y, z, s], i) => { dummy.position.set(x, y + s * .15, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.set(s * (1.2 + R() * .5), s, s * (1.2 + R() * .5)); dummy.updateMatrix(); bush.setMatrixAt(i, dummy.matrix); bush.setColorAt(i, col.setRGB(...bushPal[(R() * bushPal.length) | 0])); });
  bush.castShadow = bush.receiveShadow = true; bush.computeBoundingSphere(); scene.add(bush);
  progress(.6); await tick();

  // ---- bamboo grove along the path to the right, with its fences
  const culms = [];
  for (let i = 0; i < 3000 && culms.length < 340 * env.quality; i++) { const a = 80 + R() * 95, r = 6 + Math.pow(R(), .8) * 45, [x, z] = polar(a, r); if (segDist(x, z, PATH) < 2.2) continue; culms.push([x, H(x, z), z, 10 + R() * 9, .045 + R() * .04]); }
  const bambooM = patch(new THREE.MeshStandardMaterial({ roughness: .45 }), {
    key: "bamboo", vis, uniforms: { uTime: env.time }, vertexPars: "uniform float uTime; varying float vSeed;",
    vertex: "vec3 iT2 = instanceMatrix[3].xyz; vSeed = fract(iT2.x * 1.7 + iT2.z * 3.1); transformed.x += sin(uTime * .9 + iT2.x) * .25 * position.y * position.y; transformed.z += cos(uTime * .7 + iT2.z) * .15 * position.y * position.y;",
    fragmentPars: "varying float vSeed;",
    albedo: "float nd = fract(vW.y / .42 + vSeed * 7.); vec3 c = mix(vec3(.28, .42, .14), vec3(.45, .55, .2), vSeed); c *= 1. - .45 * smoothstep(.9, .97, nd) + .25 * smoothstep(.97, 1., nd); diffuseColor.rgb = c;",
  });
  const culm = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, .5, 0), bambooM, culms.length);
  culms.forEach(([x, y, z, h, w], i) => { dummy.position.set(x, y - .1, z); dummy.rotation.set((R() - .5) * .08, 0, (R() - .5) * .08); dummy.scale.set(w, h, w); dummy.updateMatrix(); culm.setMatrixAt(i, dummy.matrix); });
  culm.castShadow = culm.receiveShadow = true; culm.computeBoundingSphere(); scene.add(culm);
  const bLeafM = patch(new THREE.MeshStandardMaterial({ map: bambooLeafTex(), alphaTest: .45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: .7 }), {
    key: "bleaf", noFlip: true, uniforms: { uTime: env.time }, vertexPars: "uniform float uTime;",
    vertex: "vec3 iT3 = instanceMatrix[3].xyz; transformed.x += sin(uTime * 1.6 + iT3.x * .5 + position.y) * .12;",
  });
  const sprayG = mergeGeometries([0, 1].map((i) => new THREE.PlaneGeometry(2.2, 2.6).rotateY(i * Math.PI / 2)));
  const sprays = new THREE.InstancedMesh(sprayG, bLeafM, culms.length * 4); let si = 0;
  culms.forEach(([x, y, z, h]) => { for (let k = 0; k < 4; k++) { dummy.position.set(x + (R() - .5) * .8, y + h * (.55 + k * .12), z + (R() - .5) * .8); dummy.rotation.set((R() - .5) * .6, R() * TAU, (R() - .5) * .6); dummy.scale.setScalar(.8 + R() * .6); dummy.updateMatrix(); sprays.setMatrixAt(si++, dummy.matrix); } });
  sprays.castShadow = true; sprays.computeBoundingSphere(); scene.add(sprays);
  scene.add(fences(PATH.slice(3), [1, -1], vis, R));
  scene.add(fences(P([[-118, 8.5], [-96, 9.5], [-78, 11.5], [-62, 14.5]]), [1], vis, R));
  progress(.75); await tick();

  // ---- onsen among mossy boulders, stone lanterns
  const [px, pz] = POOL.c, wy = H(px + POOL.a * 1.2, pz) - .18;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 48).scale(POOL.a * 1.08, POOL.b * 1.08, 1).rotateX(-Math.PI / 2), waterMat); pool.position.set(px, wy, pz); scene.add(pool);
  const rockM = patch(new THREE.MeshStandardMaterial({ roughness: .95, color: 0x77726a }), { key: "arock", vis, uniforms: { tDet: { value: groundDetail() } }, fragmentPars: "uniform sampler2D tDet;",
    albedo: "vec3 N = normalize(vWN); vec4 t = texture2D(tDet, vW.xz * .7 + vW.y * .3); diffuseColor.rgb = mix(vec3(.36, .35, .32), vec3(.5, .48, .44), t.b); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.1, .16, .05) * (.6 + .6 * t.r), smoothstep(.35, .8, N.y + (t.a - .5) * .5));" });
  const rockG = new THREE.IcosahedronGeometry(1, 4), rp = rockG.attributes.position;
  for (let i = 0; i < rp.count; i++) { const k = 1 + .13 * n3(rp.getX(i) * 1.1 + rp.getZ(i) * .7, rp.getY(i) * 1.1) + .025 * n1(rp.getX(i) * 5, rp.getZ(i) * 5 + rp.getY(i) * 3); rp.setXYZ(i, rp.getX(i) * k, Math.max(-.3, rp.getY(i) * k * .7), rp.getZ(i) * k); }
  rockG.computeVertexNormals();
  const rockList = [];
  for (let i = 0; i < 20; i++) { const a = i / 20 * TAU; rockList.push([px + Math.cos(a) * POOL.a * 1.15, pz + Math.sin(a) * POOL.b * 1.15, .35 + R() * .4]); }
  [[28, 7.5, 1.4], [36, 9.5, .9], [8, 8.5, .8], [-40, 9.5, .7], [-70, 16, 1.1], [-95, 19, 1.3], [-55, 30, 1.2], [-75, 33, 1.5]].forEach(([th, r, s]) => { const [x, z] = polar(th, r); rockList.push([x, z, s]); });
  [[-60, 26, .8], [-75, 29, 1], [-92, 31, .7], [-112, 33, 1.1], [-48, 40, .9], [-58, 66, 1.3], [-70, 49, .8], [-130, 34, .9]].forEach(([th, r, s2]) => { const [x, z] = polar(th, r); rockList.push([x, z, s2]); });
  const scanned = [];
  for (const k of ["rocks1", "rocks2"]) if (A[k]) { A[k].updateMatrixWorld(true); A[k].traverse((o) => { if (o.isMesh) { o.geometry = o.geometry.clone().applyMatrix4(o.matrixWorld); o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox, sz = new THREE.Vector3(); b.getSize(sz); scanned.push({ geo: o.geometry, mat: o.material, k: 1 / Math.max(sz.x, sz.z), lift: -b.min.y / Math.max(sz.x, sz.z) }); } }); }
  // the large boulders are a scanned rock face with lichen; the smaller ones come from the mossy rock sets
  if (A.boulder) {
    A.boulder.updateMatrixWorld(true); let bm = null;
    A.boulder.traverse((o) => { if (o.isMesh && !bm) { const g = o.geometry.clone().applyMatrix4(o.matrixWorld); g.computeBoundingBox(); const sz = new THREE.Vector3(); g.boundingBox.getSize(sz); g.translate(0, -g.boundingBox.min.y, 0); bm = { geo: g, mat: o.material, k: 1 / Math.max(sz.x, sz.z) }; } });
    const big = rockList.filter((r) => r[2] >= 1.1); for (const b of big) rockList.splice(rockList.indexOf(b), 1);
    if (bm && big.length) {
      const inst = new THREE.InstancedMesh(bm.geo, bm.mat, big.length);
      big.forEach(([x, z, s2], i) => { dummy.position.set(x, H(x, z) - s2 * .35, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.setScalar(s2 * 2.4 * bm.k); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); });
      inst.castShadow = inst.receiveShadow = true; inst.computeBoundingSphere(); scene.add(inst);
    }
  }
  if (scanned.length) {
    const groups = scanned.map(() => []);
    rockList.forEach((r, i) => groups[i % scanned.length].push(r));
    scanned.forEach((m, j) => {
      if (!groups[j].length) return;
      const inst = new THREE.InstancedMesh(m.geo, m.mat, groups[j].length);
      groups[j].forEach(([x, z, s2], i) => { const sc = s2 * 2 * m.k; dummy.position.set(x, H(x, z) - s2 * .25, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.setScalar(sc); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); });
      inst.castShadow = inst.receiveShadow = true; inst.computeBoundingSphere(); scene.add(inst);
    });
  } else {
    const rocks = new THREE.InstancedMesh(rockG, rockM, rockList.length);
    rockList.forEach(([x, z, s2], i) => { dummy.position.set(x, H(x, z) + s2 * .1, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.set(s2 * 1.3, s2, s2); dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix); });
    rocks.castShadow = rocks.receiveShadow = true; rocks.computeBoundingSphere(); scene.add(rocks);
  }
  // ferns in the shade of the garden
  if (A.fern) {
    const ferns = []; A.fern.updateMatrixWorld(true); A.fern.traverse((o) => { if (o.isMesh) { o.geometry = o.geometry.clone().applyMatrix4(o.matrixWorld); o.geometry.translate(0, 0, 0); o.geometry.computeBoundingBox(); const sz = new THREE.Vector3(); o.geometry.boundingBox.getSize(sz); o.material.side = THREE.DoubleSide; ferns.push({ geo: o.geometry, mat: o.material, k: 1 / Math.max(sz.x, sz.y, sz.z) }); } });
    const spots = [];
    for (let i = 0; i < 2000 && spots.length < 90 * env.quality; i++) { const a = R() * 360, r = 6 + R() * 22, [x, z] = polar(a, r); if (segDist(x, z, PATH) < 2 || poolE(x, z) < 1.25 || Math.hypot(x, z) < 9.5 || segDist(x, z, RIVER) < riverW(x, z) * .6 || Math.hypot(x - RYOKAN[0], z - RYOKAN[1]) < 10) continue; spots.push([x, z]); }
    ferns.forEach((f, j) => {
      const mine = spots.filter((_, i) => i % ferns.length === j); if (!mine.length) return;
      const inst = new THREE.InstancedMesh(f.geo, f.mat, mine.length);
      mine.forEach(([x, z], i) => { dummy.position.set(x, H(x, z) - .03, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.setScalar(f.k * (1.1 + R() * .7)); dummy.updateMatrix(); inst.setMatrixAt(i, dummy.matrix); });
      inst.castShadow = true; inst.receiveShadow = true; inst.computeBoundingSphere(); scene.add(inst);
    });
  }
  const stoneM = patch(A.stone ? std(A.stone, [.6, .6]) : new THREE.MeshStandardMaterial({ color: 0x8a867c, roughness: .95 }), { key: "lstone", vis });
  const glowM = new THREE.MeshStandardMaterial({ color: 0x241406, emissive: 0xffa040, emissiveIntensity: 1.6 });
  [[-6, 9], [30, 13.5], [98, 5.5], [-75, 9]].forEach(([th, r]) => { const [x, z] = polar(th, r), l = lantern(stoneM, glowM); l.position.set(x, H(x, z) - .05, z); scene.add(l); });
  progress(.88); await tick();

  // ---- mist in layers along the mountainsides, steam, falling leaves, crows, the sun
  const mistM = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: env.time },
    vertexShader: "varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "uniform float uTime; varying vec2 vU; float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } void main(){ float b = sin(vU.y * 3.1416); float k = n(vec2(vU.x * 60. + uTime * .02, vU.y * 2.)) * .55 + n(vec2(vU.x * 160. - uTime * .03, vU.y * 4.)) * .45; float a = b * smoothstep(.2, .65, k); gl_FragColor = vec4(vec3(.93, .94, .95), a * .78); }",
  });
  [[130, 6, 14], [230, 22, 26], [360, 40, 40], [560, 70, 55], [850, 110, 70]].forEach(([r, y, hh]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, hh, 128, 1, true), mistM); m.position.y = y; m.renderOrder = 4; scene.add(m); });
  const ctx = { sunDir: atm.sunDir, time: env.time, px: env.px };
  const leafPal = [[.86, .22, .1], [.95, .45, .12], [.75, .12, .08], [.95, .7, .2]];
  const falling = particles("leaves", scatter(Math.round(240 * env.quality), 47, (R2) => { const [th, r, s] = maples[(R2() * maples.length) | 0], [x, z] = polar(th, r); return { p: [x + (R2() - .5) * 8 * s, H(x, z) + 4 + R2() * 4, z + (R2() - .5) * 8 * s], s: R2(), size: .1 + R2() * .08, c: leafPal[(R2() * 4) | 0] }; }), ctx, { life: 11, rise: 6, wind: [.4, .2], alpha: 1 });
  const steam = particles("smoke", scatter(80, 44, (R2) => ({ p: [px + (R2() - .5) * POOL.a * 1.6, wy + .1, pz + (R2() - .5) * POOL.b * 1.6], s: R2(), size: 1 + R2() * 1.2 })), ctx, { color: [.95, .95, .96], alpha: .22, life: 6, rise: 3.5, wind: [.4, .2] });
  const riverMist = particles("smoke", scatter(70, 48, (R2) => { const p = rc.getPointAt(.45 + R2() * .5); return { p: [p.x + (R2() - .5) * 6, WL + .3, p.z + (R2() - .5) * 6], s: R2(), size: 5 + R2() * 4 }; }), ctx, { color: [.92, .93, .95], alpha: .16, life: 14, rise: 2, wind: [1, .3] });
  [falling, steam, riverMist].forEach((p) => p.layers.set(1)); scene.add(falling, steam, riverMist);
  const crows = soaringBirds(env.time, [0, 1, 2].map((i) => { const [x, z] = polar(-40 + i * 30, 150 + i * 40); return { c: new THREE.Vector3(x, 60 + i * 15, z), R: 30 + i * 10, w: .1 + i * .03, ph: i * 2, s: 1.5 }; }));
  scene.add(crows.object);
  const flare = sunFlare(atm.sunDir, (P2, L) => { for (let t = 4; t < 3000; t *= 1.3) if (H(P2.x + L.x * t, P2.z + L.z * t) > P2.y + L.y * t) return 0; return .7; });
  scene.add(flare.object);

  // ---- points of interest
  const refs = {
    bamboo: () => PATH.slice(3).map(([x, z]) => new THREE.Vector3(x, H(x, z) + .1, z)),
    ryokan: () => new THREE.Vector3(rx, rY + 9, rz),
    onsen: () => new THREE.Vector3(px, wy + 1.4, pz),
  };
  const ui = buildWorldUI(scene, dest, { anchor: (o) => refs[o.ref](), path: (o) => refs[o.ref]() });

  const live = [falling, flare.object, riverMist];
  tagHaze(scene, atm.hazeId);
  let lod = null;
  progress(1);
  return {
    scene, ...ui, avg: [1, .5, .3], setStencil: stencilSetter(scene),
    setFull(on) { if (lod === on) return; lod = on; full.visible = on; lite.visible = !on; live.forEach((o) => (o.visible = on)); },
    update(t, cam) { crows.update(t); if (lod) flare.update(cam); },
  };
}
