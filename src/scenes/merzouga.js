import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createAtmosphere, envFromSky, tagHaze } from "./atmosphere.js";
import { buildWorldUI, stencilSetter } from "../core/worldUI.js";
import { particles, scatter } from "../effects/particles.js";
import { sunFlare } from "../effects/flare.js";
import { canvas } from "../core/textures.js";
import { makeNoise, fbm, ridged } from "../core/noise.js";
import { polar, sm, angDiff, polarGeometry, sunShade, groundMaterial, flames, rng, TAU } from "./common.js";

// Erg Chebbi at dusk: a Berber camp in a hollow between great dunes, a campfire, and a caravan on the crest.
const SUN = { az: -100, el: 8 };
export const ATMOSPHERE = {
  sun: SUN,
  zenith: [.07, .12, .34], horizonAway: [.62, .42, .52], horizonSun: [2.4, .95, .32], glow: [2.6, .9, .25],
  sunColor: [1.0, .48, .2], cloudSun: [2.2, .8, .35], cloudAway: [.9, .55, .6], cloudShade: [.3, .22, .32],
  ground: [.18, .1, .06], clouds: { cover: .3 }, glare: .38, stars: 1.6,
  fog: { density: 1.2e-4, falloff: 1.5e-3, base: 0, max: .85 },
};

const n1 = makeNoise(501), n2 = makeNoise(502), n3 = makeNoise(503);
const WIND = [Math.cos(.5), Math.sin(.5)];
const BIG = [[30, 330, 95, 260], [-132, 112, 24, 95], [-60, 520, 120, 330], [80, 600, 140, 380], [170, 420, 85, 280], [-170, 900, 160, 500]].map(([th, r, h, R]) => { const [x, z] = polar(th, r); return { x, z, h, R }; });
function rawH(x, z) {
  const r = Math.hypot(x, z);
  const s = x * WIND[0] + z * WIND[1], t = -x * WIND[1] + z * WIND[0];
  const lam = 90 + 160 * sm(100, 2500, r);
  const ph = s / lam + .45 * n1(t / 320, s / 700) + .2 * n2(t / 90, s / 200);
  const f = ph - Math.floor(ph);
  const prof = f < .72 ? Math.pow(f / .72, 1.6) : Math.pow((1 - f) / .28, 1.25);   // gentle windward slope, steep slip face
  const A = (5 + 26 * sm(60, 350, r) + 30 * sm(350, 1200, r) + 60 * sm(1200, 3500, r)) * (.55 + .45 * (.5 + .5 * n2(x / 900, z / 900)));
  let h = A * prof + 3 * fbm(n3, x / 60, z / 60, 3) + 25 * sm(200, 1500, r) * (.5 + .5 * fbm(n3, x / 700, z / 700, 3));
  for (const b of BIG) { const d = Math.hypot(x - b.x, z - b.z); if (d < b.R) { const k = sm(0, 1, 1 - d / b.R), a = Math.atan2(z - b.z, x - b.x), arms = Math.pow(Math.cos(1.5 * a + b.x * .01), 2); h += b.h * Math.pow(k, 1.25) * (.72 + .28 * arms); } }
  // the camp sits in a flat hollow
  const flat = 1 - sm(32, 95, r);
  return h * (1 - flat) + flat * (.6 * fbm(n3, x / 25, z / 25, 2) + .002 * r * r * .3);
}
const H0 = rawH(0, 0);
const H = (x, z) => rawH(x, z) - H0;

const CARAVAN = [[-162, 102], [-152, 106], [-142, 109], [-132, 112], [-122, 115], [-112, 119], [-102, 125]].map(([t, r]) => polar(t, r));

function fabric(base, stripe) {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) { g.fillStyle = `rgba(0,0,0,${.08 + Math.random() * .1})`; g.fillRect(0, y, w, 1); }
    for (let i = 0; i < 4; i++) { g.fillStyle = stripe; g.fillRect(0, 40 + i * 56, w, 6); }
  }, { repeat: true });
}
function kilim() {
  return canvas(256, 384, (g, w, h) => {
    g.fillStyle = "#8a2a1a"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#e3b04b"; g.lineWidth = 10; g.strokeRect(14, 14, w - 28, h - 28);
    g.fillStyle = "#1d2a4a"; for (let i = 0; i < 5; i++) { const y = 60 + i * 66; g.beginPath(); g.moveTo(w / 2, y - 26); g.lineTo(w / 2 + 50, y); g.lineTo(w / 2, y + 26); g.lineTo(w / 2 - 50, y); g.closePath(); g.fill(); }
    g.fillStyle = "#f0dcb0"; for (let i = 0; i < 5; i++) { const y = 60 + i * 66; g.fillRect(w / 2 - 8, y - 8, 16, 16); }
  });
}

function camel() {
  // a dromedary from simple volumes; legs are separate so they can stride
  const dark = new THREE.MeshStandardMaterial({ color: 0x5a3c26, roughness: .9 });
  const g = new THREE.Group(), body = [];
  const e = (rx, ry, rz, x, y, zz) => { const m = new THREE.SphereGeometry(1, 14, 10); m.scale(rx, ry, rz); m.translate(x, y, zz); body.push(m); };
  e(.95, .5, .42, 0, 1.75, 0); e(.42, .42, .32, -.05, 2.12, 0);
  const neck = new THREE.CylinderGeometry(.13, .2, .9, 8); neck.rotateZ(-.9); neck.translate(.95, 1.95, 0); body.push(neck);
  e(.3, .14, .13, 1.4, 2.28, 0); e(.08, .32, .07, -.95, 1.55, 0);
  g.add(new THREE.Mesh(mergeGeometries(body), dark));
  const legs = [[.6, .22], [.6, -.22], [-.6, .22], [-.6, -.22]].map(([x, zz]) => {
    const p = new THREE.Group(); p.position.set(x, 1.45, zz);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(.07, .05, 1.45, 6).translate(0, -.72, 0), dark); p.add(l); g.add(p); return p;
  });
  // a saddle blanket in Berber red
  const sad = new THREE.Mesh(new THREE.BoxGeometry(.7, .05, .95), new THREE.MeshStandardMaterial({ color: 0x9a2c1c, roughness: .9 })); sad.position.set(-.05, 2.38, 0); g.add(sad);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { g, legs };
}
function guide() {
  const g = new THREE.Group(), robe = new THREE.MeshStandardMaterial({ color: 0x1c2f5a, roughness: .9 });
  const b = new THREE.Mesh(new THREE.CylinderGeometry(.18, .3, 1.45, 10).translate(0, .73, 0), robe);
  const h = new THREE.Mesh(new THREE.SphereGeometry(.14, 12, 8).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: 0x14204a, roughness: .9 }));
  g.add(b, h); return g;
}

export async function buildMerzouga(dest, env, renderer, progress = () => {}) {
  const scene = new THREE.Scene(), tick = () => new Promise((r) => setTimeout(r, 0));
  const atm = createAtmosphere({ ...ATMOSPHERE, time: env.time });
  scene.add(atm.sky, atm.glare);
  scene.fog = new THREE.FogExp2(0xffffff, 1e-4);
  scene.environment = envFromSky(renderer, ATMOSPHERE); scene.environmentIntensity = .5;
  const sun = new THREE.DirectionalLight(new THREE.Color(...ATMOSPHERE.sunColor), 4.6);
  sun.position.copy(atm.sunDir).multiplyScalar(400); sun.castShadow = true;
  const sc = sun.shadow.camera; sc.left = sc.bottom = -60; sc.right = sc.top = 60; sc.near = 50; sc.far = 900;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05;
  scene.add(sun, sun.target);
  progress(.2); await tick();

  // ---- sand
  const vis = sunShade(H, SUN, 96, 4800);
  const sand = groundMaterial(vis, {
    key: "sand", uniforms: { uWind: { value: new THREE.Vector2(...WIND) } }, pars: "uniform vec2 uWind;",
    albedo: /* glsl */`
      vec4 mac = texture2D(tMac, P.xz / 300.), mac2 = texture2D(tMac, P.xz / 23.), det = texture2D(tDet, P.xz / 1.3);
      vec3 col = mix(vec3(.86, .46, .21), vec3(.95, .6, .32), mac.r * .7 + mac2.g * .3);
      col *= .9 + .2 * det.a;
      // footprints and trampled sand around the camp
      float camp = 1. - smoothstep(18., 40., length(P.xz));
      col = mix(col, col * vec3(.92, .88, .85), camp * smoothstep(.45, .7, mac2.b));
      diffuseColor.rgb = col;
      // wind ripples running across the slopes
      float wv = dot(P.xz, uWind) * 11. + mac2.r * 9. + texture2D(tMac, P.xz / 3.).g * 4.;
      gHgt = sin(wv) * .5 + .5 + det.g * .2;
      gBump = .012 * (1. - smoothstep(6., 60., dist)) * (1. - camp * .6);
      gRough = .95;`,
  });
  const full = new THREE.Mesh(polarGeometry(H, { nA: env.mobile ? 480 : 600 }), sand);
  const lite = new THREE.Mesh(polarGeometry(H, { nA: 200, k: 2.4 }), sand);
  full.receiveShadow = lite.receiveShadow = true; full.frustumCulled = lite.frustumCulled = false;
  scene.add(full, lite);
  progress(.5); await tick();

  // ---- the camp
  const camp = new THREE.Group(); scene.add(camp);
  const R = rng(9);
  const tentM = new THREE.MeshStandardMaterial({ map: fabric("#2e231d", "#3a2c24"), roughness: 1, side: THREE.DoubleSide });
  const glowM = new THREE.MeshStandardMaterial({ color: 0x1a0d06, emissive: 0xffa050, emissiveIntensity: 1.3 });
  const rugM = new THREE.MeshStandardMaterial({ map: kilim(), roughness: .95 });
  const tents = [[-24, 30, 0], [-5, 33, .1], [14, 34, -.1], [31, 28, -.3], [44, 20, -.6]];
  tents.forEach(([th, r, rot]) => {
    const [x, z] = polar(th, r), y = H(x, z), t = new THREE.Group();
    const w = 6.5, d = 4.2, wall = 1.0, top = 2.5;
    const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(d / 2, wall), new THREE.Vector2(0, top), new THREE.Vector2(-d / 2, wall)]);
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }), tentM); body.rotation.y = Math.PI / 2; body.position.x = -w / 2;
    body.castShadow = body.receiveShadow = true; t.add(body);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.6), glowM); door.position.set(0, .8, d / 2 + .02); t.add(door);
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.2), rugM); rug.rotation.x = -Math.PI / 2; rug.position.set(0, .03, d / 2 + 1.9); rug.receiveShadow = true; t.add(rug);
    t.position.set(x, y - .05, z); t.rotation.y = Math.atan2(-x, -z) + Math.PI + rot; camp.add(t);
  });
  // fire, its stones and the light it throws
  const [fx, fz] = polar(1, 13), fy = H(fx, fz);
  const fire = flames(env.time, 1.5); fire.position.set(fx, fy, fz); camp.add(fire);
  const fire2 = flames(env.time, 1.5); fire2.position.set(fx, fy, fz); fire2.rotation.y = Math.PI / 2; camp.add(fire2);
  const stoneM = new THREE.MeshStandardMaterial({ color: 0x6b5a4c, roughness: 1 });
  for (let i = 0; i < 11; i++) { const a = i / 11 * TAU, s = new THREE.Mesh(new THREE.IcosahedronGeometry(.16 + R() * .07, 0), stoneM); s.position.set(fx + Math.cos(a) * .85, fy + .06, fz + Math.sin(a) * .85); s.rotation.set(R() * 3, R() * 3, 0); camp.add(s); }
  const fireLight = new THREE.PointLight(0xff8a3a, 6, 22, 1.6); fireLight.position.set(fx, fy + 1.1, fz); camp.add(fireLight);
  const cushionM = new THREE.MeshStandardMaterial({ color: 0x8e2f1c, roughness: 1 });
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + .3, c = new THREE.Mesh(new THREE.BoxGeometry(1.4, .3, .55), cushionM); c.position.set(fx + Math.cos(a) * 2.6, fy + .15, fz + Math.sin(a) * 2.6); c.rotation.y = -a; c.castShadow = true; camp.add(c); }
  // lanterns along the camp
  const lampM = new THREE.MeshStandardMaterial({ color: 0x281a10, emissive: 0xffb060, emissiveIntensity: 2.2 });
  const poleM = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: .8 });
  for (let i = 0; i < 9; i++) {
    const [x, z] = polar(-40 + i * 11, 19 + (i % 2) * 6), y = H(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1.4, 6), poleM); pole.position.set(x, y + .7, z); camp.add(pole);
    const l = new THREE.Mesh(new THREE.CylinderGeometry(.1, .12, .26, 8), lampM); l.position.set(x, y + 1.5, z); camp.add(l);
  }
  const campLight = new THREE.PointLight(0xffa860, 2, 30, 1.8); { const [x, z] = polar(10, 30); campLight.position.set(x, H(x, z) + 3, z); } camp.add(campLight);
  // a few tamarisk shrubs
  const shrubM = new THREE.MeshStandardMaterial({ color: 0x3e4a2a, roughness: 1, flatShading: true });
  for (let i = 0; i < 14; i++) { const [x, z] = polar(R() * 360, 30 + R() * 90), s = .5 + R() * .9, b = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), shrubM); b.scale.set(s * 1.3, s * .7, s * 1.3); b.position.set(x, H(x, z) + s * .3, z); b.castShadow = true; scene.add(b); }
  progress(.7); await tick();

  // ---- the caravan walking along the crest
  const path = new THREE.CatmullRomCurve3(CARAVAN.map(([x, z]) => new THREE.Vector3(x, H(x, z), z)));
  const plen = path.getLength(), crew = [];
  for (let i = 0; i < 5; i++) { const c = camel(); scene.add(c.g); crew.push({ ...c, off: -i * 3.4 - 3 }); }
  const man = guide(); scene.add(man); crew.unshift({ g: man, legs: [], off: 0 });
  const V = new THREE.Vector3(), T = new THREE.Vector3();

  // ---- life: embers, drifting sand, sun rays
  const ctx = { sunDir: atm.sunDir, time: env.time, px: env.px };
  const embers = particles("embers", scatter(80, 45, (R2) => ({ p: [fx + (R2() - .5) * .6, fy + .3, fz + (R2() - .5) * .6], s: R2(), size: .05 + R2() * .05, c: [1, .55 + R2() * .3, .15] })), ctx, { additive: true, life: 3.2, rise: 4.5 });
  const smoke = particles("smoke", scatter(30, 46, (R2) => ({ p: [fx, fy + 1.5, fz], s: R2(), size: 1.4 + R2() })), ctx, { color: [.35, .3, .3], alpha: .2, life: 8, rise: 7, wind: [1.5, .4] });
  const blown = particles("sand", scatter(Math.round(320 * env.quality), 47, (R2) => { const a = R2() * TAU, r = 2 + R2() * 14; return { p: [Math.sin(a) * r, H(Math.sin(a) * r, -Math.cos(a) * r) + .03, -Math.cos(a) * r], s: R2(), size: .012 + R2() * .012 }; }), ctx, { color: [.95, .7, .45], alpha: .5, life: 2.5, rise: 3.2, wind: [.9, .3] });
  [embers, smoke, blown].forEach((p) => p.layers.set(1));
  scene.add(embers, smoke, blown);
  const flare = sunFlare(atm.sunDir, (P, L) => { for (let t = 4; t < 6000; t *= 1.25) if (H(P.x + L.x * t, P.z + L.z * t) > P.y + L.y * t) return 0; return 1; });
  scene.add(flare.object);

  // ---- points of interest
  const lift = (pts) => pts.map(([x, z]) => new THREE.Vector3(x, H(x, z) + .1, z));
  const bike = [[108, 12], [122, 28], [136, 52], [148, 85], [157, 125], [163, 170]].map(([t, r]) => polar(t, r));
  const refs = {
    caravan: () => { const p = path.getPointAt(.55); return p.setY(p.y + 2.5); },
    bike: () => lift(bike),
    tent: () => { const [x, z] = polar(14, 34); return new THREE.Vector3(x, H(x, z) + 2.6, z); },
  };
  const ui = buildWorldUI(scene, dest, { anchor: (o) => refs[o.ref](), path: (o) => refs[o.ref]() });

  const live = [embers, blown, flare.object];
  const setStencil = stencilSetter(scene);
  tagHaze(scene, atm.hazeId);
  let lod = null;
  progress(1);
  return {
    scene, ...ui, avg: [1, .55, .32], setStencil, crew,
    setFull(on) { if (lod === on) return; lod = on; full.visible = on; lite.visible = !on; live.forEach((o) => (o.visible = on)); },
    update(t, cam) {
      crew.forEach((c, i) => {
        const lead = 22 + (t * .9) % (plen - 26), u = Math.max(0, lead + c.off) / plen;
        path.getPointAt(u, V); path.getTangentAt(u, T);
        c.g.position.copy(V); c.g.rotation.y = Math.atan2(-T.z, T.x);
        c.legs.forEach((l, j) => (l.rotation.z = Math.sin(t * 2.6 + i + (j % 2 ? Math.PI : 0) + (j > 1 ? Math.PI / 2 : 0)) * .32));
      });
      fireLight.intensity = 5.5 + .5 * Math.sin(t * 7.3) * Math.sin(t * 3.1);
      if (lod) flare.update(cam);
    },
  };
}
export { angDiff };
