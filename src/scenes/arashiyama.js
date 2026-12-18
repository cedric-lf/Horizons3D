import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createAtmosphere, envFromSky, tagHaze } from "./atmosphere.js";
import { buildWorldUI, stencilSetter } from "../core/worldUI.js";
import { particles, scatter } from "../effects/particles.js";
import { sunFlare } from "../effects/flare.js";
import { canvas, dataTex, macroNoise, woodPlanks } from "../core/textures.js";
import { makeNoise, fbm, ridged } from "../core/noise.js";
import { patch } from "../core/patch.js";
import { polar, sm, polarGeometry, sunShade, groundMaterial, soaringBirds, rng, TAU } from "./common.js";

// Arashiyama in autumn: a moss garden under red maples, a little onsen steaming between rocks,
// a ryokan with glowing shoji, stone lanterns, a bamboo grove, and wooded hills in autumn colours.
const SUN = { az: 106, el: 36 };
export const ATMOSPHERE = {
  sun: SUN,
  zenith: [.2, .36, .7], horizonAway: [.78, .8, .84], horizonSun: [1.5, 1.25, .95], glow: [1.2, .9, .6],
  sunColor: [1.0, .86, .68], cloudSun: [1.7, 1.55, 1.4], cloudAway: [1.1, 1.08, 1.1], cloudShade: [.55, .56, .62],
  ground: [.1, .1, .07], clouds: { cover: .42 }, glare: .22,
  fog: { density: 4.5e-4, falloff: 2.2e-3, base: 0, max: .9 },
};

const n1 = makeNoise(701), n2 = makeNoise(702), n3 = makeNoise(703);
const POOL = { c: polar(14, 12.5), a: 3.2, b: 2.2 };
const PATH = [[-170, 5], [-150, 2.2], [80, 1.2], [100, 4], [112, 9], [120, 15], [126, 22], [130, 30], [133, 40], [135, 52]].map(([t, r]) => polar(t, r));
const RYOKAN = { c: polar(-42, 21), rot: 0 };

function segDist(px, pz, pts) { let b = 1e9; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))); b = Math.min(b, Math.hypot(ax + dx * t - px, az + dz * t - pz)); } return b; }
const poolE = (x, z) => Math.hypot((x - POOL.c[0]) / POOL.a, (z - POOL.c[1]) / POOL.b) + .12 * n1(x / 1.5, z / 1.5);
function rawH(x, z) {
  const r = Math.hypot(x, z), th = Math.atan2(x, -z) * 180 / Math.PI;
  let h = .25 * fbm(n3, x / 9, z / 9, 3) + .6 * fbm(n1, x / 40, z / 40, 3);
  // wooded hills all around, highest ahead and to the left (Arashiyama), lower behind
  const front = .55 + .45 * Math.cos((th + 25) * Math.PI / 180);
  h += (60 + 330 * front) * sm(90, 1400, r) * (.55 + .45 * ridged(n2, x / 900, z / 900, 5)) + 30 * sm(50, 300, r) * fbm(n1, x / 150, z / 150, 3);
  const e = poolE(x, z); if (e < 1.5) h -= .55 * (1 - sm(.85, 1.05, e));
  return h;
}
const H0 = rawH(0, 0), H = (x, z) => rawH(x, z) - H0;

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

export async function buildArashiyama(dest, env, renderer, progress = () => {}) {
  const scene = new THREE.Scene(), tick = () => new Promise((r) => setTimeout(r, 0)), R = rng(71);
  const atm = createAtmosphere({ ...ATMOSPHERE, time: env.time });
  scene.add(atm.sky, atm.glare);
  scene.fog = new THREE.FogExp2(0xffffff, 1e-4);
  scene.environment = envFromSky(renderer, ATMOSPHERE); scene.environmentIntensity = .7;
  const sun = new THREE.DirectionalLight(new THREE.Color(...ATMOSPHERE.sunColor), 3.2);
  sun.position.copy(atm.sunDir).multiplyScalar(200); sun.castShadow = true;
  const sc = sun.shadow.camera; sc.left = sc.bottom = -45; sc.right = sc.top = 45; sc.near = 50; sc.far = 500;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .04;
  scene.add(sun, sun.target);
  progress(.15); await tick();

  // ---- ground: moss and fallen leaves, a gravel path, autumn hills
  const PN = 512, PH = 64, pd = new Uint8Array(PN * PN * 4);
  for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) { const x = -PH + (i + .5) / PN * 2 * PH, z = -PH + (j + .5) / PN * 2 * PH, d = segDist(x, z, PATH), e = poolE(x, z); const o = (j * PN + i) * 4; pd[o] = (1 - sm(.7, 1.15 + .25 * n2(x / 2, z / 2), d)) * 255; pd[o + 1] = (1 - sm(1.05, 1.35, e)) * 255; pd[o + 2] = 0; pd[o + 3] = 255; }
  const pathTex = dataTex(pd, PN, PN, { repeat: false });
  const vis = sunShade(H, SUN, 96, 4800);
  const ground = groundMaterial(vis, {
    key: "arashi", uniforms: { tPath: { value: pathTex }, uPB: { value: new THREE.Vector3(-PH, -PH, PH * 2) } }, pars: "uniform sampler2D tPath; uniform vec3 uPB;",
    albedo: /* glsl */`
      vec4 mac = texture2D(tMac, P.xz / 300.), mac2 = texture2D(tMac, P.xz / 17.), mac3 = texture2D(tMac, P.xz / 3.), det = texture2D(tDet, P.xz / 1.1);
      vec2 pu = (P.xz - uPB.xy) / uPB.z; vec4 pm = (pu.x > 0. && pu.x < 1. && pu.y > 0. && pu.y < 1.) ? texture2D(tPath, pu) : vec4(0.);
      vec3 moss = mix(vec3(.06, .13, .035), vec3(.2, .28, .07), mac2.r * .7 + mac3.g * .5 - .1) * (.6 + .6 * det.r);
      // red and gold maple leaves scattered on the moss
      vec4 lf = texture2D(tDet, P.xz / .37 + mac.rg * 3.);
      float under = smoothstep(.45, .75, mac2.b);                         // leaves gather in drifts
      float leaves = step(.8 - under * .2, lf.a) * (.6 + .4 * under);
      moss = mix(moss, mix(vec3(.55, .1, .03), vec3(.72, .36, .06), lf.r), leaves);
      vec3 gravel = mix(vec3(.55, .53, .5), vec3(.75, .73, .7), det.g) * (.85 + .25 * mac3.a);
      // the hills: a canopy of autumn crowns with evergreens between
      vec4 cr = texture2D(tMac, P.xz / 38.), cr2 = texture2D(tMac, P.xz / 9.);
      float k = cr.r * .6 + cr2.g * .4;
      vec3 hills = k < .42 ? vec3(.06, .11, .05) : k < .52 ? vec3(.62, .1, .03) : k < .6 ? vec3(.78, .33, .06) : vec3(.72, .56, .14);
      hills *= .55 + .7 * cr2.b;
      float far = smoothstep(40., 140., dist);
      vec3 col = mix(moss, hills, far);
      col = mix(col, gravel, pm.r * (1. - far));
      col = mix(col, vec3(.25, .24, .22), pm.g);
      diffuseColor.rgb = col;
      gHgt = det.g * pm.r + det.r * (1. - pm.r) + cr2.b * far * 3.;
      gBump = mix(.012 * (1. - smoothstep(8., 40., dist)), 1.2, far * (1. - smoothstep(400., 1500., dist)));
      gRough = .95;`,
  });
  const full = new THREE.Mesh(polarGeometry(H, { nA: env.mobile ? 480 : 600 }), ground);
  const lite = new THREE.Mesh(polarGeometry(H, { nA: 200, k: 2.4 }), ground);
  full.receiveShadow = lite.receiveShadow = true; full.frustumCulled = lite.frustumCulled = false;
  scene.add(full, lite);
  progress(.35); await tick();

  // ---- maples
  const leafMat = patch(new THREE.MeshStandardMaterial({ map: mapleTex(), alphaTest: .4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: .7 }), {
    key: "maple", noFlip: true, uniforms: { uTime: env.time }, vertexPars: "uniform float uTime;",
    vertex: "transformed.x += sin(uTime * 1.3 + position.z * .8) * .04 * smoothstep(1.5, 5., position.y); transformed.z += sin(uTime * 1.1 + position.x * .7) * .03 * smoothstep(1.5, 5., position.y);",
    light: "{ vec3 Vd = normalize(vW - cameraPosition); float bl = pow(max(dot(Vd, normalize(vec3(.94, .59, .26))), 0.), 4.); reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1., .7, .4) * bl * 1.6; }",
  });
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x3a2d24, roughness: .9 });
  const maples = [[-115, 7, 1.15], [-75, 9, 1], [-20, 16, 1.2], [35, 11, .95], [55, 17, 1.1], [-150, 13, 1.25], [170, 10, 1.05], [-55, 32, 1.4], [15, 30, 1.3]];
  maples.forEach(([th, r, s]) => { const [x, z] = polar(th, r), t = maple(R, leafMat, barkMat, s); t.position.set(x, H(x, z) - .05, z); t.rotation.y = R() * TAU; scene.add(t); });
  // a ring of maples and cedars further out, as crossed cards
  const mapleFar = new THREE.MeshStandardMaterial({ map: mapleTex(), alphaTest: .45, side: THREE.DoubleSide, roughness: .8 });
  const crossG = mergeGeometries([[0, 1, 0, 1], [.6, .8, .3, .7], [-.5, .9, -.4, .75], [.1, 1.5, -.3, .6], [-.2, .7, .6, .65]].map(([x, y, z, r], k) => {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const f = 1 + .22 * n2(p.getX(i) * 3 + k * 7, p.getY(i) * 3 + p.getZ(i) * 2); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * .8, p.getZ(i) * f); }
    g.translate(x, y, z); g.deleteAttribute("uv"); return g;
  }));
  crossG.computeVertexNormals();
  const farList = [];
  for (let i = 0; i < 900 && farList.length < 150; i++) { const a = R() * 360, r = 45 + R() * 90, [x, z] = polar(a, r); if (a > 60 && a < 165 && r < 70) continue; farList.push([x, H(x, z), z, 3 + R() * 3]); }
  const farM = patch(new THREE.MeshStandardMaterial({ roughness: .9 }), { key: "crowns", vis, uniforms: { tDet: { value: (await import("../core/textures.js")).groundDetail() } }, fragmentPars: "uniform sampler2D tDet;",
    albedo: "vec4 t = texture2D(tDet, vW.xy * .35 + vW.zy * .2); diffuseColor.rgb *= .55 + .7 * t.r * t.a + .2 * t.g;" });
  const crowns = new THREE.InstancedMesh(crossG, farM, farList.length), dummy = new THREE.Object3D(), col = new THREE.Color();
  const palette = [[.5, .09, .04], [.62, .22, .06], [.62, .42, .12], [.09, .16, .07], [.12, .2, .08], [.55, .14, .05]];
  farList.forEach(([x, y, z, s], i) => { dummy.position.set(x, y + s * .5, z); dummy.scale.set(s, s * 1.1, s); dummy.rotation.set(0, R() * TAU, 0); dummy.updateMatrix(); crowns.setMatrixAt(i, dummy.matrix); const p = palette[(R() * palette.length) | 0]; crowns.setColorAt(i, col.setRGB(...p)); });
  crowns.castShadow = true; crowns.computeBoundingSphere(); scene.add(crowns);
  void mapleFar;
  progress(.55); await tick();

  // ---- bamboo grove to the right
  const culms = [];
  for (let i = 0; i < 2000 && culms.length < 300 * env.quality; i++) { const a = 62 + R() * 105, r = 7 + Math.pow(R(), .8) * 40, [x, z] = polar(a, r); if (segDist(x, z, PATH) < 1.4) continue; culms.push([x, H(x, z), z, 9 + R() * 8, .045 + R() * .035]); }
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
  progress(.7); await tick();

  // ---- onsen: water between rocks, steam
  const [px, pz] = POOL.c, wy = H(px + POOL.a * 1.2, pz) - .18;
  const water = new THREE.Mesh(new THREE.CircleGeometry(1, 48).scale(POOL.a * 1.08, POOL.b * 1.08, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uTime: env.time, tMac: { value: macroNoise() } },
    vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform float uTime; uniform sampler2D tMac; varying vec3 vW; ${atm.SKY}
      void main(){ vec3 V = normalize(cameraPosition - vW); float h = texture2D(tMac, vW.xz * .3 + uTime * .02).r - texture2D(tMac, vW.xz * .3 - uTime * .015).g;
        vec3 N = normalize(vec3(h * .25, 1., -h * .2)); float f = .03 + .97 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 c = mix(vec3(.05, .16, .15), skyColor(reflect(-V, N)) * .9, f); gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  water.position.set(px, wy, pz); scene.add(water);
  const rockM = patch(new THREE.MeshStandardMaterial({ roughness: .85, color: 0x77726a }), { key: "arock", vis });
  const rockG = new THREE.IcosahedronGeometry(1, 2), rp = rockG.attributes.position;
  for (let i = 0; i < rp.count; i++) { const k = 1 + .25 * n3(rp.getX(i) * 1.5 + rp.getZ(i), rp.getY(i) * 1.5); rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k * .6, rp.getZ(i) * k); }
  rockG.computeVertexNormals();
  const rocks = new THREE.InstancedMesh(rockG, rockM, 22);
  for (let i = 0; i < 22; i++) { const a = i / 22 * TAU, s = .35 + R() * .45, x = px + Math.cos(a) * POOL.a * 1.15, z = pz + Math.sin(a) * POOL.b * 1.15; dummy.position.set(x, H(x, z) + .05, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.set(s * 1.3, s, s); dummy.updateMatrix(); rocks.setMatrixAt(i, dummy.matrix); }
  rocks.castShadow = rocks.receiveShadow = true; rocks.computeBoundingSphere(); scene.add(rocks);

  // ---- ryokan
  const ry = new THREE.Group(), [rx, rz] = RYOKAN.c, rY = H(rx, rz);
  const wood = new THREE.MeshStandardMaterial({ map: woodPlanks({ base: [86, 58, 38], planks: 8, seed: 12 }), roughness: .8 });
  const shoji = new THREE.MeshStandardMaterial({ map: shojiTex(), emissive: 0xffc58a, emissiveIntensity: .55, emissiveMap: shojiTex(), roughness: .9 });
  const tile = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: .55, metalness: .1 });
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; ry.add(b); return b; };
  box(13, .6, 8, wood, 0, .3, 0); box(14, .12, 9.4, wood, 0, .62, .6);
  box(12, 2.6, .1, shoji, 0, 1.95, 3.6); box(.1, 2.6, 7, shoji, -6, 1.95, 0); box(.1, 2.6, 7, shoji, 6, 1.95, 0);
  for (let i = 0; i <= 6; i++) box(.18, 2.8, .18, wood, -6 + i * 2, 2, 3.65);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4), tile); roof.scale.set(11.2, 2.8, 7.6); roof.position.y = 4.6; roof.castShadow = true; ry.add(roof);
  box(16.5, .14, 11.5, tile, 0, 3.3, 0);
  ry.position.set(rx, rY, rz); ry.rotation.y = Math.atan2(-rx, -rz) + Math.PI; scene.add(ry);
  const ryLight = new THREE.PointLight(0xffb070, 3, 14, 1.8); ryLight.position.set(rx * .85, rY + 1.8, rz * .85); scene.add(ryLight);
  // stone lanterns along the path
  const stoneM = patch(new THREE.MeshStandardMaterial({ color: 0x8a867c, roughness: .95 }), { key: "lstone", vis });
  const glowM = new THREE.MeshStandardMaterial({ color: 0x241406, emissive: 0xffa040, emissiveIntensity: 1.4 });
  [[95, 5], [118, 13], [-150, 4.5], [-10, 7.5]].forEach(([th, r]) => { const [x, z] = polar(th, r), l = lantern(stoneM, glowM); l.position.set(x + 1.2, H(x + 1.2, z) - .05, z); scene.add(l); });
  // stepping stones on the path near you
  const stepM = patch(new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: .9 }), { key: "steps", vis });
  const curve = new THREE.CatmullRomCurve3(PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const steps = new THREE.InstancedMesh(new THREE.CylinderGeometry(.34, .38, .12, 9), stepM, 46);
  for (let i = 0; i < 46; i++) { const p = curve.getPointAt(i / 46); dummy.position.set(p.x + (R() - .5) * .3, H(p.x, p.z) + .02, p.z + (R() - .5) * .3); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.set(1 + R() * .3, 1, .8 + R() * .3); dummy.updateMatrix(); steps.setMatrixAt(i, dummy.matrix); }
  steps.receiveShadow = true; steps.computeBoundingSphere(); scene.add(steps);
  progress(.85); await tick();

  // ---- life: falling leaves, steam, mist on the hills, crows, sun rays
  const ctx = { sunDir: atm.sunDir, time: env.time, px: env.px };
  const leafPal = [[.86, .22, .1], [.95, .45, .12], [.75, .12, .08], [.95, .7, .2]];
  const falling = particles("leaves", scatter(Math.round(220 * env.quality), 47, (R2) => { const [th, r, s] = maples[(R2() * maples.length) | 0], [x, z] = polar(th, r); return { p: [x + (R2() - .5) * 8 * s, H(x, z) + 4 + R2() * 4, z + (R2() - .5) * 8 * s], s: R2(), size: .1 + R2() * .08, c: leafPal[(R2() * 4) | 0] }; }), ctx, { life: 11, rise: 6, wind: [.4, .2], alpha: 1 });
  const steam = particles("smoke", scatter(80, 44, (R2) => ({ p: [px + (R2() - .5) * POOL.a * 1.6, wy + .1, pz + (R2() - .5) * POOL.b * 1.6], s: R2(), size: 1 + R2() * 1.2 })), ctx, { color: [.95, .95, .96], alpha: .2, life: 6, rise: 3.5, wind: [.4, .2] });
  [falling, steam].forEach((p) => p.layers.set(1)); scene.add(falling, steam);
  const mistM = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: env.time },
    vertexShader: "varying vec2 vU; varying vec3 vW; void main(){ vU = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: "uniform float uTime; varying vec2 vU; varying vec3 vW; float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } void main(){ float a = sin(vU.y * 3.1416) * (n(vec2(vU.x * 40. + uTime * .03, vU.y * 3.)) * .6 + .4); gl_FragColor = vec4(vec3(.9, .92, .95), a * .32); }",
  });
  [[700, 60, 90], [1100, 120, 130]].forEach(([r, y, hh]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, hh, 96, 1, true), mistM); m.position.y = y; m.renderOrder = 4; scene.add(m); });
  const crows = soaringBirds(env.time, [0, 1, 2].map((i) => { const [x, z] = polar(-40 + i * 30, 150 + i * 40); return { c: new THREE.Vector3(x, 60 + i * 15, z), R: 30 + i * 10, w: .1 + i * .03, ph: i * 2, s: 1.5 }; }));
  scene.add(crows.object);
  const flare = sunFlare(atm.sunDir, (P, L) => { if (L.y < .2) return 0; for (let t = 4; t < 3000; t *= 1.3) if (H(P.x + L.x * t, P.z + L.z * t) > P.y + L.y * t) return 0; return .8; });
  scene.add(flare.object);

  // ---- points of interest
  const refs = {
    bamboo: () => PATH.slice(3).map(([x, z]) => new THREE.Vector3(x, H(x, z) + .1, z)),
    ryokan: () => new THREE.Vector3(rx, rY + 6, rz),
    onsen: () => new THREE.Vector3(px, wy + 1.4, pz),
  };
  const ui = buildWorldUI(scene, dest, { anchor: (o) => refs[o.ref](), path: (o) => refs[o.ref]() });

  const live = [falling, flare.object];
  tagHaze(scene, atm.hazeId);
  let lod = null;
  progress(1);
  return {
    scene, ...ui, avg: [1, .5, .3], setStencil: stencilSetter(scene),
    setFull(on) { if (lod === on) return; lod = on; full.visible = on; lite.visible = !on; live.forEach((o) => (o.visible = on)); },
    update(t, cam) { crows.update(t); if (lod) flare.update(cam); },
  };
}
