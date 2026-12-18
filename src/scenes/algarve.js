import * as THREE from "three";
import { createAtmosphere, envFromSky, tagHaze } from "./atmosphere.js";
import { buildWorldUI, stencilSetter } from "../core/worldUI.js";
import { particles, scatter } from "../effects/particles.js";
import { sunFlare } from "../effects/flare.js";
import { canvas, dataTex, macroNoise } from "../core/textures.js";
import { makeNoise, fbm, ridged } from "../core/noise.js";
import { patch } from "../core/patch.js";
import { polar, sm, polarGeometry, sunShade, groundMaterial, soaringBirds, rng, TAU } from "./common.js";

// The Algarve at sunset: a clifftop of red earth and scrub above a golden sandstone coast,
// a little cove with a beach and sea stacks, a white town along the headland, the Atlantic to the horizon.
const SUN = { az: -77, el: 7 };
export const ATMOSPHERE = {
  sun: SUN,
  zenith: [.12, .24, .55], horizonAway: [.78, .66, .66], horizonSun: [2.4, 1.2, .5], glow: [2.4, 1.1, .4],
  sunColor: [1.0, .6, .32], cloudSun: [2.3, 1.1, .5], cloudAway: [1.15, .8, .72], cloudShade: [.38, .34, .45],
  ground: [.12, .1, .08], clouds: { cover: .45 }, glare: .34,
  fog: { density: 1.4e-4, falloff: 1.0e-3, base: 0, max: .9 },
};

const n1 = makeNoise(601), n2 = makeNoise(602), n3 = makeNoise(603);
const COAST = [[-165, 22], [-120, 9], [-78, 7], [-48, 14], [-30, 52], [-19, 82], [-6, 104], [7, 100], [15, 122], [21, 190], [25, 300], [23, 480], [18, 700], [40, 900], [70, 1300], [90, 3200]].map(([t, r]) => polar(t, r));
const BAY = polar(0, 104), STACKS = [[-12, 74, 7, 21], [-24, 70, 5, 15], [-62, 95, 8, 22], [-70, 140, 6, 17]].map(([t, r, R, h]) => { const [x, z] = polar(t, r); return { x, z, R, h }; });
const TOP = 26;

function coastSD(x, z) {
  let best = 1e9, sign = 1;
  for (let i = 0; i < COAST.length - 1; i++) {
    const [ax, az] = COAST[i], [bx, bz] = COAST[i + 1], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), ex = ax + dx * t - x, ez = az + dz * t - z, d = Math.hypot(ex, ez);
    if (d < best) { best = d; sign = dx * (z - az) - dz * (x - ax) > 0 ? 1 : -1; }
  }
  return best * sign;
}
function rawH(x, z) {
  let sd = coastSD(x, z);
  sd += 2.2 * n1(x / 9, z / 9) + 1.2 * n2(x / 3, z / 3);
  const bw = Math.exp(-(((x - BAY[0]) ** 2 + (z - BAY[1]) ** 2) / (34 * 34)));
  const cliffAt = 16 * bw;                                     // in the cove the cliff stands back behind a beach
  const top = TOP + 3.5 * Math.exp(-(x * x + z * z) / 300) + .7 * fbm(n3, x / 40, z / 40, 3) + 130 * sm(700, 4500, sd) * (.45 + .55 * ridged(n2, x / 1800, z / 1800, 4)) + 8 * sm(60, 600, sd) * fbm(n1, x / 200, z / 200, 3);
  let h;
  if (sd > cliffAt + 3) h = top;
  else if (sd > cliffAt) h = THREE.MathUtils.lerp(bw > .3 ? 1.6 + .1 * cliffAt : -1.5, top, Math.pow(sm(cliffAt, cliffAt + 3, sd), .35));
  else if (sd > 0) h = 1.6 + .1 * sd - (1 - bw) * 3;
  else h = (bw > .3 ? 1.2 + .25 * sd : -2) - 9 * sm(0, 140, -sd);
  for (const s of STACKS) { const d = Math.hypot(x - s.x, z - s.z) / s.R * (1 + .3 * n2(x / 5, z / 5) + .12 * n3(x / 1.5, z / 1.5)); if (d < 1.4) h = Math.max(h, -2 + (s.h + 2) * Math.pow(1 - sm(.55, 1.25, d), .5) * (1 - .25 * d * d) * (.85 + .2 * n1(x / 6, z / 6))); }
  return h;
}
const H0 = rawH(0, 0);
const H = (x, z) => rawH(x, z) - H0;
const SEA = -H0;

function wallTex() {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = "#f1ece3"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(150,130,110,${Math.random() * .06})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
    g.fillStyle = "#c79a3a"; g.fillRect(0, h - 18, w, 18);                      // the painted band at the foot of the walls
    g.fillStyle = "#2a3440"; [[40, 70], [150, 70], [40, 160], [150, 160]].forEach(([x, y]) => { g.fillRect(x, y, 46, 58); g.fillStyle = "#3a6fa0"; g.fillRect(x - 6, y, 5, 58); g.fillRect(x + 47, y, 5, 58); g.fillStyle = "#2a3440"; });
  });
}

export async function buildAlgarve(dest, env, renderer, progress = () => {}) {
  const scene = new THREE.Scene(), tick = () => new Promise((r) => setTimeout(r, 0)), R = rng(21);
  const atm = createAtmosphere({ ...ATMOSPHERE, time: env.time });
  scene.add(atm.sky, atm.glare);
  scene.fog = new THREE.FogExp2(0xffffff, 1e-4);
  scene.environment = envFromSky(renderer, ATMOSPHERE); scene.environmentIntensity = .5;
  const sun = new THREE.DirectionalLight(new THREE.Color(...ATMOSPHERE.sunColor), 4);
  sun.position.copy(atm.sunDir).multiplyScalar(400); sun.castShadow = true;
  const sc = sun.shadow.camera; sc.left = sc.bottom = -70; sc.right = sc.top = 70; sc.near = 50; sc.far = 900;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .05;
  scene.add(sun, sun.target);
  progress(.15); await tick();

  // ---- land and cliffs
  const vis = sunShade(H, SUN, 96, 4800);
  const ground = groundMaterial(vis, {
    key: "algarve", uniforms: { uSea: { value: SEA } }, pars: "uniform float uSea;",
    albedo: /* glsl */`
      vec4 mac = texture2D(tMac, P.xz / 260.), mac2 = texture2D(tMac, P.xz / 21.), det = texture2D(tDet, P.xz / 1.4);
      float alt = P.y - uSea;
      // clifftop: red earth, dry grass, dark scrub
      vec3 soil = mix(vec3(.5, .26, .14), vec3(.62, .4, .22), mac2.r);
      vec3 dry = mix(vec3(.5, .45, .24), vec3(.62, .56, .32), det.r);
      vec3 scrub = vec3(.13, .16, .07) * (.7 + .6 * det.r);
      vec3 top = mix(soil, dry, smoothstep(.4, .6, mac2.g));
      top = mix(top, scrub, smoothstep(.55, .72, mac2.b + mac.g * .3) * .9);
      top *= .8 + .35 * det.a;
      // sandstone: golden and rust bands, darker and wet at the waterline
      vec2 ruv = abs(N.x) > abs(N.z) ? P.zy : P.xy;
      vec4 rd = texture2D(tDet, ruv / 6.), rm = texture2D(tMac, vec2((P.x + P.z) / 60., P.y / 9.));
      float band = sin(P.y * 1.1 + rm.r * 5.) * .5 + .5;
      vec3 stone = mix(vec3(.82, .55, .27), vec3(.7, .36, .17), band * .7) * (.7 + .45 * rd.b) * (.85 + .3 * rm.g);
      stone = mix(stone * .45, stone, smoothstep(.5, 2.5, alt));
      vec3 sand = mix(vec3(.88, .74, .55), vec3(.8, .66, .48), det.a) * (alt < .9 ? .75 : 1.);
      float cliff = smoothstep(.35, .6, slope);
      float beach = (1. - smoothstep(4., 6., alt)) * (1. - cliff);
      vec3 col = mix(top, stone, cliff);
      col = mix(col, sand, beach);
      col = mix(col, vec3(.38, .4, .28) * (.7 + .5 * mac.r), smoothstep(300., 900., dist) * (1. - cliff));
      diffuseColor.rgb = col;
      gHgt = det.r * (1. - cliff) + rd.b * cliff * 2.;
      gBump = .012 * (1. - smoothstep(10., 60., dist));
      gBoost = .9 * (1. - cliff) * (1. - beach) * (1. - smoothstep(200., 600., dist));`,
  });
  const dens = (th) => 1 + 2.5 * Math.exp(-(((th + 60) / 60) ** 2)) + 1.5 * Math.exp(-(((th - 10) / 25) ** 2));
  const full = new THREE.Mesh(polarGeometry(H, { nA: env.mobile ? 520 : 640, dens, step: (r) => (r < 30 ? .03 : r < 400 ? .035 : .05) }), ground);
  const lite = new THREE.Mesh(polarGeometry(H, { nA: 220, dens, k: 2.4 }), ground);
  full.receiveShadow = lite.receiveShadow = true; full.frustumCulled = lite.frustumCulled = false;
  scene.add(full, lite);
  progress(.45); await tick();

  // ---- the Atlantic
  const DN = 192, DH = 420, dd = new Uint8Array(DN * DN * 4);
  for (let j = 0; j < DN; j++) for (let i = 0; i < DN; i++) { const x = -DH + (i + .5) / DN * 2 * DH, z = -DH + (j + .5) / DN * 2 * DH, d = Math.max(0, Math.min(1, (SEA - H(x, z)) / 12)); const o = (j * DN + i) * 4; dd[o] = dd[o + 1] = dd[o + 2] = d * 255; dd[o + 3] = 255; }
  const depthTex = dataTex(dd, DN, DN, { repeat: false, mips: false });
  const seaMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: env.time, tMac: { value: macroNoise() }, tDepth: { value: depthTex }, uBox: { value: new THREE.Vector3(-DH, -DH, DH * 2) }, uSun: { value: atm.sunDir }, uSunCol: { value: atm.sunColor } },
    vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */`
      uniform float uTime; uniform sampler2D tMac, tDepth; uniform vec3 uBox, uSun, uSunCol; varying vec3 vW;
      ${atm.SKY}
      float hgt(vec2 p, float lod){
        return texture2D(tMac, p * .012 + uTime * vec2(.004, .0016)).r * .55 + texture2D(tMac, p * .045 - uTime * vec2(.003, .007)).g * .3 * lod + texture2D(tMac, p * .16 + uTime * vec2(.01, -.004)).b * .15 * lod;
      }
      void main(){
        vec3 v = vW - cameraPosition; float dist = length(v); vec3 V = -v / dist;
        float lod = 1. - smoothstep(150., 1500., dist), e = .5 + dist * .004;
        vec2 p = vW.xz; float h0 = hgt(p, lod);
        vec2 gr = vec2(hgt(p + vec2(e, 0.), lod) - h0, hgt(p + vec2(0., e), lod) - h0) / e;
        vec3 N = normalize(vec3(-gr.x * 4. * (.3 + .7 * lod), 1., -gr.y * 4. * (.3 + .7 * lod)));
        float fres = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 refl = skyColor(reflect(-V, N));
        vec2 du = (vW.xz - uBox.xy) / uBox.z; float depth = (du.x > 0. && du.x < 1. && du.y > 0. && du.y < 1.) ? texture2D(tDepth, du).r * 12. : 12.;
        vec3 body = mix(vec3(.04, .32, .32), vec3(.01, .06, .11), smoothstep(.5, 8., depth));
        vec3 col = mix(body, refl, fres);
        vec3 Hh = normalize(uSun + V);
        col += uSunCol * (pow(max(dot(N, Hh), 0.), 500.) * 28. + pow(max(dot(N, Hh), 0.), 60.) * .5);
        // surf on the sand and around the rocks
        float foam = (1. - smoothstep(.05, .9, depth)) * (.55 + .45 * sin(uTime * 1.3 - depth * 9. + h0 * 6.));
        col = mix(col, vec3(.95, .95, .92), clamp(foam, 0., 1.) * .8);
        float alpha = max(mix(.45, 1., smoothstep(0., 2.5, depth)), fres);
        col = mix(col, skyColor(normalize(vec3(-V.x, .02, -V.z))), 1. - exp(-dist / 5500.));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sea = new THREE.Mesh(new THREE.CircleGeometry(12000, 96).rotateX(-Math.PI / 2), seaMat);
  sea.position.y = SEA; sea.renderOrder = 5; scene.add(sea);
  progress(.6); await tick();

  // ---- the white town along the headland
  const houses = [], dummy = new THREE.Object3D();
  for (let i = 0; i < 900 && houses.length < 150; i++) {
    const th = 26 + R() * 34, r = 140 + Math.pow(R(), .8) * 330, [x, z] = polar(th, r), y = H(x, z);
    if (coastSD(x, z) < 8 || Math.abs(y - (H(x + 4, z) + H(x - 4, z)) / 2) > 1.5) continue;
    if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < 8.5)) continue;
    houses.push({ x, y, z, w: 6 + R() * 4, d: 5 + R() * 4, h: 3.2 + (R() < .4 ? 3 : 0) + R(), a: .35 + (R() < .5 ? 0 : Math.PI / 2) + (R() - .5) * .2, roof: R() < .6 });
  }
  const wall = new THREE.MeshStandardMaterial({ map: wallTex(), roughness: .85 });
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), wall, houses.length);
  const roofs = houses.filter((h) => h.roof);
  const roofM = new THREE.MeshStandardMaterial({ color: 0xb4572e, roughness: .8, flatShading: true });
  const roofMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(.75, 1, 4, 1).rotateY(Math.PI / 4).translate(0, .5, 0), roofM, roofs.length);
  houses.forEach((h, i) => { dummy.position.set(h.x, h.y - 1, h.z); dummy.rotation.set(0, h.a, 0); dummy.scale.set(h.w, h.h + 1, h.d); dummy.updateMatrix(); walls.setMatrixAt(i, dummy.matrix); });
  roofs.forEach((h, i) => { dummy.position.set(h.x, h.y + h.h, h.z); dummy.rotation.set(0, h.a, 0); dummy.scale.set(h.w * 1.02, 2.2, h.d * 1.02); dummy.updateMatrix(); roofMesh.setMatrixAt(i, dummy.matrix); });
  walls.castShadow = roofMesh.castShadow = true; walls.receiveShadow = roofMesh.receiveShadow = true;
  walls.computeBoundingSphere(); roofMesh.computeBoundingSphere();
  scene.add(walls, roofMesh);

  // ---- scrub, agaves and stones on the clifftop
  const bushM = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), { key: "bush", vis });
  const bushGeo = new THREE.IcosahedronGeometry(1, 3), bp = bushGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) { const k = 1 + .22 * n3(bp.getX(i) * 2.2, bp.getY(i) * 2.2 + bp.getZ(i)) + .12 * n2(bp.getX(i) * 7, bp.getZ(i) * 7 + bp.getY(i) * 3); bp.setXYZ(i, bp.getX(i) * k, Math.max(-.2, bp.getY(i) * k * .65), bp.getZ(i) * k); }
  bushGeo.computeVertexNormals();
  const bushes = [];
  for (let i = 0; i < 1200 && bushes.length < 260 * env.quality; i++) {
    const a = R() * 360, r = 4 + 160 * Math.pow(R(), 1.4), [x, z] = polar(a, r);
    if (coastSD(x, z) < 4 + R() * 3 || (a > 24 && a < 62 && r > 120)) continue;
    bushes.push([x, H(x, z), z, .22 + R() * R() * .75]);
  }
  const bush = new THREE.InstancedMesh(bushGeo, bushM, bushes.length), col = new THREE.Color();
  bushes.forEach(([x, y, z, s], i) => { dummy.position.set(x, y + s * .2, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.set(s * (1 + R() * .4), s, s * (1 + R() * .4)); dummy.updateMatrix(); bush.setMatrixAt(i, dummy.matrix); bush.setColorAt(i, col.setRGB(.13 + R() * .1, .17 + R() * .08, .07 + R() * .04)); });
  bush.castShadow = bush.receiveShadow = true; bush.computeBoundingSphere(); scene.add(bush);
  // agaves: rosettes of thick blue-green leaves
  const leaves = [];
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4, tilt = .35 + (i % 6) * .14, L = .9 - (i % 6) * .08;
    const g = new THREE.ConeGeometry(.07, L, 4, 1).scale(1, 1, .35).translate(0, L / 2, 0);
    g.rotateZ(-tilt * 1.4); g.rotateY(a); leaves.push(g);
  }
  const agaveGeo = (await import("three/addons/utils/BufferGeometryUtils.js")).mergeGeometries(leaves.map((g) => g.toNonIndexed()));
  const agaveM = patch(new THREE.MeshStandardMaterial({ color: 0x5f7f72, roughness: .55, flatShading: true }), { key: "agave", vis });
  const agaves = [];
  for (let i = 0; i < 400 && agaves.length < 30; i++) { const a = R() * 360, r = 3 + 40 * R(), [x, z] = polar(a, r); if (coastSD(x, z) > 4) agaves.push([x, H(x, z), z, .7 + R() * .8]); }
  const agave = new THREE.InstancedMesh(agaveGeo, agaveM, agaves.length);
  agaves.forEach(([x, y, z, s], i) => { dummy.position.set(x, y - .05, z); dummy.rotation.set(0, R() * TAU, 0); dummy.scale.setScalar(s); dummy.updateMatrix(); agave.setMatrixAt(i, dummy.matrix); });
  agave.castShadow = agave.receiveShadow = true; agave.computeBoundingSphere(); scene.add(agave);
  progress(.8); await tick();

  // ---- life: gulls, sun rays, a little dust
  const gulls = soaringBirds(env.time, Array.from({ length: 8 }, (_, i) => { const [x, z] = polar(-60 + i * 18 + R() * 10, 60 + R() * 120); return { c: new THREE.Vector3(x, SEA + 30 + R() * 30, z), R: 15 + R() * 30, w: (.12 + R() * .1) * (R() < .5 ? -1 : 1), ph: R() * TAU, s: 1.8 }; }), 0xe9e4dc);
  scene.add(gulls.object);
  const ctx = { sunDir: atm.sunDir, time: env.time, px: env.px };
  const motes = particles("motes", scatter(Math.round(160 * env.quality), 41, (R2) => { const a = R2() * TAU, r = .8 + R2() * 6; return { p: [Math.sin(a) * r, H(Math.sin(a) * r, -Math.cos(a) * r) + .3 + R2() * 2.4, -Math.cos(a) * r], s: R2(), size: .01 + R2() * .015 }; }), ctx, { additive: true, color: [1, .8, .55], alpha: .7, scatter: 1 });
  motes.layers.set(1); scene.add(motes);
  const flare = sunFlare(atm.sunDir, (P, L) => { for (let t = 4; t < 6000; t *= 1.25) if (H(P.x + L.x * t, P.z + L.z * t) > P.y + L.y * t) return 0; return 1; });
  scene.add(flare.object);

  // ---- points of interest
  const lift = (pts) => pts.map(([x, z]) => new THREE.Vector3(x, H(x, z) + .1, z));
  const trail = [[120, 10], [128, 28], [138, 50], [146, 78], [152, 110], [157, 150], [160, 200]].map(([t, r]) => polar(t, r));
  const refs = {
    caves: () => { const s = STACKS[2]; return new THREE.Vector3(s.x, SEA + 6, s.z); },
    trail: () => lift(trail),
    town: () => { const [x, z] = polar(42, 270); return new THREE.Vector3(x, H(x, z) + 8, z); },
  };
  const ui = buildWorldUI(scene, dest, { anchor: (o) => refs[o.ref](), path: (o) => refs[o.ref]() });

  const live = [motes, flare.object];
  tagHaze(scene, atm.hazeId);
  let lod = null;
  progress(1);
  return {
    scene, ...ui, avg: [1, .62, .42], setStencil: stencilSetter(scene),
    setFull(on) { if (lod === on) return; lod = on; full.visible = on; lite.visible = !on; live.forEach((o) => (o.visible = on)); },
    update(t, cam) { gulls.update(t); if (lod) flare.update(cam); },
  };
}
