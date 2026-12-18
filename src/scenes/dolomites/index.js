import * as THREE from "three";
import { createAtmosphere, envFromSky, tagHaze } from "../atmosphere.js";
import { buildWorldUI, stencilSetter } from "../../core/worldUI.js";
import { particles, scatter } from "../../effects/particles.js";
import { dataTex } from "../../core/textures.js";
import { H, SUN, TRAIL_S, ROAD_S, sunGrid, polar } from "./layout.js";
import { buildMasks, terrainGeometry, terrainMaterial } from "./terrain.js";
import { lake } from "./water.js";
import { forests, grass, flowers } from "./vegetation.js";
import { rocks, refuge, signpost, birds } from "./props.js";
import { sunFlare } from "../../effects/flare.js";

const TAU = Math.PI * 2;
export const ATMOSPHERE = {
  sun: SUN,
  zenith: [.11, .22, .55], horizonAway: [.74, .62, .70], horizonSun: [1.9, 1.0, .5], glow: [2.0, 1.0, .42],
  sunColor: [1.0, .55, .28], cloudSun: [2.3, 1.1, .5], cloudAway: [1.25, .78, .66], cloudShade: [.34, .31, .44],
  ground: [.1, .085, .05], clouds: { cover: .6 }, glare: .3,
  fog: { density: 1.7e-4, falloff: 1.1e-3, base: 0, max: .93 },
};

/** the Dolomites at sunset, generated entirely in code */
export async function buildDolomites(dest, env, renderer, progress = () => {}) {
  const scene = new THREE.Scene();
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const atm = createAtmosphere({ ...ATMOSPHERE, time: env.time });
  scene.add(atm.sky, atm.glare);
  scene.fog = new THREE.FogExp2(0xffffff, 1e-4);          // enables the haze chunk installed by createAtmosphere
  scene.environment = envFromSky(renderer, ATMOSPHERE); scene.environmentIntensity = .42;

  const sun = new THREE.DirectionalLight(new THREE.Color(...ATMOSPHERE.sunColor), 4.0);
  sun.position.copy(atm.sunDir).multiplyScalar(400); sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  const sc = sun.shadow.camera; sc.left = sc.bottom = -70; sc.right = sc.top = 70; sc.near = 50; sc.far = 900;
  sun.shadow.mapSize.set(env.mobile ? 2048 : 4096, env.mobile ? 2048 : 4096); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05;
  scene.add(sun, sun.target);
  progress(.1); await tick();

  // terrain shade from the low sun (whole valleys in shadow, peaks lit)
  const sg = sunGrid(112, 4800);
  const visTex = dataTex(sg.data, sg.N, sg.N, { repeat: false, mips: false });
  const vis = { tex: { value: visTex }, box: { value: new THREE.Vector4(-sg.half, -sg.half, sg.half * 2, sg.half * 2) } };
  const masks = buildMasks();
  progress(.25); await tick();

  const tMat = terrainMaterial(masks, vis);
  const full = new THREE.Mesh(terrainGeometry({ nA: env.mobile ? 512 : 640, k: 1 }), tMat);
  const lite = new THREE.Mesh(terrainGeometry({ nA: 220, k: 2.4 }), tMat);
  full.receiveShadow = lite.receiveShadow = true; full.frustumCulled = lite.frustumCulled = false;
  scene.add(full, lite);
  progress(.45); await tick();

  const water = lake(env, atm); scene.add(water.object);
  const trees = forests(env, vis, masks); scene.add(trees.object);
  progress(.65); await tick();
  const sunInfo = { dir: atm.sunDir, col: new THREE.Color(...ATMOSPHERE.sunColor) };
  const meadow = grass(env, masks, sunInfo); scene.add(meadow.object);
  const fl = flowers(env, masks); scene.add(fl.object);
  const stones = rocks(env, masks, vis); scene.add(stones.object);
  const hut = refuge(vis); scene.add(hut.object);
  const sign = signpost(vis); scene.add(sign.object);
  const flock = birds(env); scene.add(flock.object);
  progress(.85); await tick();

  // smoke from the refuge chimney, pollen in the low sun
  const ctx = { sunDir: atm.sunDir, time: env.time, px: env.px };
  const smoke = particles("smoke", scatter(46, 43, (R) => ({ p: hut.chimney.toArray(), s: R(), size: 2.4 + R() * 2 })), ctx, { color: [.62, .56, .55], alpha: .32, life: 12, rise: 16, wind: [6, -2] });
  const motes = particles("motes", scatter(Math.round(240 * env.quality), 41, (R) => { const a = R() * TAU, r = .8 + R() * 7; return { p: [Math.sin(a) * r, .3 + R() * 2.6, -Math.cos(a) * r], s: R(), size: .01 + R() * .016 }; }), ctx, { additive: true, color: [1, .82, .55], alpha: .8, scatter: 1 });
  motes.layers.set(1); smoke.layers.set(1);
  scene.add(smoke, motes);

  // points of interest, on the real paths
  const lift = (pts) => pts.map(([x, z]) => new THREE.Vector3(x, H(x, z) + .05, z));
  const refs = {
    trail: () => lift(TRAIL_S.filter((_, i) => i >= 6)),
    road: () => { const k = ROAD_S.findIndex(([x, z]) => Math.atan2(x, -z) * 180 / Math.PI > -100); return lift(ROAD_S.slice(Math.max(0, k))); },
    refuge: () => hut.top.clone(),
    sign: () => { const [x, z] = polar(86, 17.2); return new THREE.Vector3(x, H(x, z) + 2.2, z); },
  };
  const flare = sunFlare(atm.sunDir, (P, L) => {
    for (let t = 4; t < 9000; t *= 1.25) { const x = P.x + L.x * t, z = P.z + L.z * t; if (H(x, z, false) > P.y + L.y * t) return 0; }
    return 1;
  });
  scene.add(flare.object);
  const ui = buildWorldUI(scene, dest, { anchor: (o) => refs[o.ref](), path: (o) => refs[o.ref]() });

  const liveOnly = [meadow.object, fl.object, motes, flare.object];
  const setStencil = stencilSetter(scene);
  let lod = null;
  tagHaze(scene, atm.hazeId);
  progress(1);
  return {
    scene, ...ui, avg: [1, .62, .38], sun,
    setFull(on) {
      if (lod === on) return; lod = on;
      full.visible = on; lite.visible = !on; liveOnly.forEach((o) => (o.visible = on)); water.setLive(on);
    },
    update(t, cam) { flock.update(t); if (lod) flare.update(cam); },
    setStencil,
    stats: { trees: trees.count, blades: meadow.count },
  };
}
