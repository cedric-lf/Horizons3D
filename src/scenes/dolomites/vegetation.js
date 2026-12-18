import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rng } from "../../core/noise.js";
import { spruceBranch, spruceSilhouette, macroNoise } from "../../core/textures.js";
import { patch } from "../../core/patch.js";
import { H, lakeE, forestDensity, polar, sm, n1, n2 } from "./layout.js";

const TAU = Math.PI * 2;
const WIND = /* glsl */`
  vec3 iT = vec3(0.);
  #ifdef USE_INSTANCING
    iT = instanceMatrix[3].xyz;
  #endif
  float wph = uTime * 1.3 + iT.x * .11 + iT.z * .07;
  float wsw = (sin(wph) * .6 + sin(wph * 2.3 + 1.7) * .25);`;

// ---------------------------------------------------------------- spruces
function spruceParts(seed) {
  const R = rng(seed), P = [], Nn = [], U = [], I = [];
  const card = (a, y, L, W, droop, roll, tilt) => {
    const d = [Math.cos(a), 0, Math.sin(a)], s0 = [-Math.sin(a), 0, Math.cos(a)];
    const side = [s0[0] * Math.cos(roll), Math.sin(roll), s0[2] * Math.cos(roll)];
    const base = P.length / 3, rows = 3;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1), along = .01 + t * L, dy = -droop * t * t + tilt * t * L;
      for (const v of [0, 1]) {
        const w = (v - .5) * W * (.55 + .45 * Math.sin(Math.PI * (.15 + .85 * t)));
        const x = d[0] * along + side[0] * w, yy = y + dy + side[1] * w, z = d[2] * along + side[2] * w;
        P.push(x, yy, z);
        const h = Math.hypot(x, z) || 1, n = [x / h * 1.1, .55 + (yy - .5) * .4, z / h * 1.1], nl = Math.hypot(...n);
        Nn.push(n[0] / nl, n[1] / nl, n[2] / nl); U.push(t, v);
      }
    }
    for (let r = 0; r < rows - 1; r++) { const a0 = base + r * 2; I.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2); }
  };
  const K = 14, wide = .85 + R() * .35;
  for (let k = 0; k < K; k++) {
    const y = .07 + .9 * Math.pow(k / (K - 1), .85) + (R() - .5) * .012;
    const L = (.3 * Math.pow(1 - y, .8) + .028) * wide * (.85 + .3 * R()), nb = Math.max(4, Math.round(4 + 5 * (1 - y)));
    for (let j = 0; j < nb; j++) {
      if (R() < .12 && y < .8) continue;                       // a few gaps, as in real trees
      const a = k * 2.39996 + j * TAU / nb + (R() - .5) * .6, droop = L * (.3 + .35 * R()), W = L * (.95 + .3 * R());
      card(a, y, L, W, droop, (R() - .5) * .8, .12);
      card(a + .25, y - .012, L * .92, W * .75, droop * .8, Math.PI / 2 + (R() - .5) * .4, .08);
    }
  }
  const fol = new THREE.BufferGeometry();
  fol.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); fol.setAttribute("normal", new THREE.Float32BufferAttribute(Nn, 3)); fol.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)); fol.setIndex(I);
  const trunk = new THREE.CylinderGeometry(.006, .022, .86, 7, 1, true).translate(0, .43, 0);
  const cone = new THREE.ConeGeometry(.085, .8, 8, 1, true).translate(0, .12 + .4, 0);
  const tint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); g.deleteAttribute("uv"); return g; };
  const core = mergeGeometries([tint(trunk, [.2, .14, .1]), tint(cone, [.012, .025, .014])]);
  return { fol, core };
}

function billboardTree() {
  const gs = [0, 60, 120].map((deg) => { const g = new THREE.PlaneGeometry(.5, 1, 2, 2).translate(0, .5, 0).rotateY(deg * Math.PI / 180); return g; });
  const g = mergeGeometries(gs), p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), h = Math.hypot(x, z); const v = new THREE.Vector3(h ? x / h * 1.2 * Math.min(1, h * 6) : 0, .55 + (y - .5) * .3, h ? z / h * 1.2 * Math.min(1, h * 6) : 0).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

function farTree() {
  const g = new THREE.ConeGeometry(.26, 1, 5, 1, true).translate(0, .5, 0), p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); c.set([.02 + .03 * y, .045 + .05 * y, .022 + .02 * y], i * 3); }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3)); return g;
}

export function forests(env, vis, masks) {
  const q = env.quality, group = new THREE.Group(), time = env.time;
  const near = [], mid = [], far = [];
  const R = rng(77);
  const slopeAt = (x, z, e) => { const hx = H(x + e, z, false) - H(x - e, z, false), hz = H(x, z + e, false) - H(x, z - e, false); return 1 - 1 / Math.sqrt(1 + (hx * hx + hz * hz) / (4 * e * e)); };
  const tryPlace = (x, z, list, hmin, hmax, prob = 1) => {
    const r = Math.hypot(x, z);
    if (r < 60 && (masks.trail(x, z) > .05 || masks.road(x, z) > .05)) return;
    if (r < 130 && lakeE(x, z) < 1.35) return;
    const h = H(x, z, false), s = slopeAt(x, z, Math.max(1, r * .01));
    const d = forestDensity(x, z, h, s);
    if (R() > d * d * prob) return;
    const n = list === far ? 3 + (R() * 4 | 0) : 1;
    for (let i = 0; i < n; i++) {
      const jx = n > 1 ? x + (R() - .5) * 34 : x, jz = n > 1 ? z + (R() - .5) * 34 : z, jh = n > 1 ? H(jx, jz, false) : h;
      list.push({ x: jx, z: jz, y: jh - .25, s: hmin + (hmax - hmin) * Math.pow(R(), 1.3) * (.8 + .4 * d) });
    }
  };
  const grid = (r0, r1, step, list, hmin, hmax, prob) => {
    for (let z = -r1; z < r1; z += step) for (let x = -r1; x < r1; x += step) {
      const px = x + R() * step, pz = z + R() * step, r = Math.hypot(px, pz);
      if (r < r0 || r >= r1) continue;
      tryPlace(px, pz, list, hmin, hmax, prob);
    }
  };
  grid(12, 120, 5.5 / Math.sqrt(q), near, 8, 21, 1);
  grid(120, 900, 13 / Math.sqrt(q), mid, 10, 24, 1.4);
  grid(900, 2300, 40 / Math.sqrt(q), far, 18, 28, 1.6);

  // ---- near: branch cards, three shapes
  const branch = spruceBranch();
  const folMat = patch(new THREE.MeshStandardMaterial({ map: branch, alphaTest: .42, side: THREE.DoubleSide, roughness: .88, alphaToCoverage: true }), {
    key: "spruce", vis, noFlip: true, uniforms: { uTime: time },
    vertexPars: "uniform float uTime;",
    vertex: WIND + "transformed.x += wsw * .012 * position.y * position.y; transformed.z += wsw * .008 * position.y * position.y;",
    light: /* glsl */`{ vec3 Vd = normalize(vW - cameraPosition); float bl = pow(max(dot(Vd, normalize(vec3(-.98, .14, .1))), 0.), 5.);
      reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1., .55, .25) * bl * 1.2; }`,
  });
  const coreMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), { key: "sprucecore", vis });
  const parts = [1, 2, 3].map((s) => spruceParts(s * 13));
  const dummy = new THREE.Object3D(), col = new THREE.Color();
  const fill = (mesh, list, k, j, tilt = .04) => {
    let n = 0;
    list.forEach((t, i) => {
      if (i % k !== j) return;
      dummy.position.set(t.x, t.y, t.z); dummy.rotation.set((R() - .5) * tilt, R() * TAU, (R() - .5) * tilt);
      const w = .85 + R() * .3; dummy.scale.set(t.s * w, t.s, t.s * w); dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      col.setRGB(.8 + R() * .35, .85 + R() * .3, .75 + R() * .3); mesh.setColorAt(n, col);
      n++;
    });
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  parts.forEach((p, j) => {
    const cnt = Math.ceil(near.length / 3) + 1;
    const f = new THREE.InstancedMesh(p.fol, folMat, cnt), c = new THREE.InstancedMesh(p.core, coreMat, cnt);
    fill(f, near, 3, j);
    const m4 = new THREE.Matrix4();   // the core shares the placement
    for (let i = 0; i < f.count; i++) { f.getMatrixAt(i, m4); c.setMatrixAt(i, m4); }
    c.count = f.count; c.computeBoundingSphere();
    f.castShadow = c.castShadow = true; f.receiveShadow = c.receiveShadow = true;
    group.add(f, c);
  });

  // ---- mid: crossed billboards
  const sil = spruceSilhouette();
  const midMat = patch(new THREE.MeshStandardMaterial({ map: sil, alphaTest: .45, side: THREE.DoubleSide, roughness: .92, alphaToCoverage: true }), {
    key: "midtree", vis, noFlip: true, uniforms: { uTime: time }, vertexPars: "uniform float uTime;",
    vertex: WIND + "transformed.x += wsw * .01 * position.y * position.y;",
  });
  const mm = new THREE.InstancedMesh(billboardTree(), midMat, mid.length + 1); fill(mm, mid, 1, 0, .02); group.add(mm);

  // ---- far: tiny cones
  const farMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), { key: "fartree", vis });
  const fm = new THREE.InstancedMesh(farTree(), farMat, far.length + 1); fill(fm, far, 1, 0, .02); group.add(fm);

  return { object: group, count: { near: near.length, mid: mid.length, far: far.length } };
}

// ---------------------------------------------------------------- grass
function bladeGeometry() {
  const ys = [0, .28, .52, .76], ws = [1, .86, .62, .34], P = [], U = [], I = [];
  ys.forEach((y, i) => { P.push(-.5 * ws[i], y, 0, .5 * ws[i], y, 0); U.push(0, y, 1, y); });
  P.push(0, 1, 0); U.push(.5, 1);
  for (let i = 0; i < 3; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  I.push(6, 7, 8);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(P.length).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setIndex(I); return g;
}

/** ground colour of the meadow at (x, z), matching the terrain shader */
function meadowColor(x, z) {
  const img = macroNoise().image, W = img.width, d = img.data;
  const s = (sc, c) => { let u = (x / sc) % 1, v = (z / sc) % 1; if (u < 0) u += 1; if (v < 0) v += 1; return d[((v * W | 0) * W + (u * W | 0)) * 4 + c] / 255; };
  const k = Math.min(1, Math.max(0, s(37, 0) * .8 + s(7, 1) * .4 - .1));
  let c = [.085 + (.22 - .085) * k, .13 + (.26 - .13) * k, .03 + (.065 - .03) * k];
  const dry = sm(.52, .78, s(420, 1)) * .55 + sm(.6, .8, s(7, 2)) * .25;
  c = c.map((v, i) => v + ([.33, .29, .12][i] - v) * dry);
  return c;
}

export function grass(env, masks, sun) {
  const q = env.quality, N = Math.round((env.mobile ? 26000 : 42000) * q), R = rng(91);
  const pos = [], par = [], colA = [];
  let tries = 0;
  while (pos.length / 3 < N && tries++ < N * 6) {
    const a = R() * TAU, r = .45 + 12.5 * Math.pow(R(), 1.6), x = Math.sin(a) * r, z = -Math.cos(a) * r;
    const mt = masks.trail(x, z), mr = masks.road(x, z), mw = masks.wet(x, z);
    if (R() < mt * 1.4 + mr * 2 + mw * 1.6) continue;
    if (lakeE(x, z) < 1.18) continue;
    const clump = .5 + .5 * n2(x / 1.7, z / 1.7), patchy = .5 + .5 * n1(x / 6, z / 6);
    if (R() > .35 + .65 * clump) continue;
    const y = H(x, z) - .02;
    const hgt = (.12 + .26 * clump * (.6 + .6 * patchy) + R() * .08) * (1 - .55 * mt) * (r > 10 ? 1.1 : 1);
    const wid = (.009 + R() * .008) * (1 + Math.max(0, r - 5) / 14);
    pos.push(x, y, z); par.push(hgt, wid, R() * TAU, R());
    const c = meadowColor(x, z), k = .95 + R() * .45, dry = R() < .12 ? 1 : 0;
    colA.push(...c.map((v, i) => v * k * (1 - dry) + [.42, .36, .16][i] * dry * (.8 + R() * .3)));
  }
  const g = bladeGeometry();
  g.setAttribute("iPos", new THREE.InstancedBufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("iA", new THREE.InstancedBufferAttribute(new Float32Array(par), 4));
  g.setAttribute("iCol", new THREE.InstancedBufferAttribute(new Float32Array(colA), 3));
  g.instanceCount = pos.length / 3;
  const m = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .75 }), {
    key: "grass", noFlip: true, uniforms: { uTime: env.time, uSunDir: { value: sun.dir }, uSunCol: { value: sun.col } },
    vertexPars: "attribute vec3 iPos, iCol; attribute vec4 iA; uniform float uTime; varying float vGY; varying vec3 vGC;",
    normal: /* glsl */`
      float gy = position.y, hgt = iA.x, wid = iA.y, yaw = iA.z, sd = iA.w;
      vec3 fwd = vec3(cos(yaw), 0., sin(yaw)), side = vec3(-fwd.z, 0., fwd.x);
      float wnd = sin(uTime * 1.5 + iPos.x * .35 + iPos.z * .21 + sd * 6.) * .55 + sin(uTime * 2.6 + iPos.x * .9 - iPos.z * .4 + sd * 3.) * .25 + .2;
      vec3 bendV = fwd * (.12 + .38 * fract(sd * 7.31)) + normalize(vec3(.8, 0., .35)) * wnd * .3;
      vec3 objectNormal = normalize(mix(fwd, vec3(0., 1., 0.), .3) - bendV * .3);`,
    begin: /* glsl */`
      vec3 transformed = iPos + side * position.x * wid * (1. - gy * .2) + vec3(0., gy * hgt * (1. - .25 * dot(bendV, bendV)), 0.) + bendV * gy * gy * hgt;
      vGY = gy; vGC = iCol;`,
    fragmentPars: "uniform vec3 uSunDir, uSunCol; varying float vGY; varying vec3 vGC;",
    albedo: "diffuseColor.rgb = vGC * mix(.5, 1.1, pow(vGY, .6)) * mix(vec3(1.), vec3(1.12, 1.08, .8), smoothstep(.75, 1., vGY));",
    light: /* glsl */`{ vec3 Vd = normalize(vW - cameraPosition); float bl = pow(max(dot(Vd, uSunDir), 0.), 4.) * vGY;
      float through = max(0., -dot(normalize(vWN), uSunDir)) * .45 + bl * 1.3;
      reflectedLight.directDiffuse += uSunCol * 2.5 * diffuseColor.rgb * through * (.4 + .6 * vGY); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.layers.set(1);
  return { object: mesh, count: pos.length / 3 };
}

// ---------------------------------------------------------------- wild flowers
function flowerGeo(kind) {
  const parts = [], green = [.12, .24, .05];
  const col = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(Array.isArray(c[0]) ? c[i % c.length] : c, i * 3); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; };
  const hgt = .3;
  parts.push(col(new THREE.CylinderGeometry(.0018, .0025, hgt, 3, 1, true).translate(0, hgt / 2, 0), green));
  parts.push(col(new THREE.PlaneGeometry(.025, .012).rotateX(-1.1).translate(.01, hgt * .35, 0), green));
  if (kind === 0) {          // buttercup: glossy yellow cup
    for (let i = 0; i < 5; i++) parts.push(col(new THREE.CircleGeometry(.009, 6).scale(1, 1.3, 1).rotateX(-1.0).translate(0, 0, .009).rotateY(i * TAU / 5).translate(0, hgt, 0), [1, .72, .03]));
    parts.push(col(new THREE.SphereGeometry(.004, 5, 3).translate(0, hgt + .002, 0), [.7, .55, .05]));
  } else if (kind === 1) {   // ox-eye daisy
    for (let i = 0; i < 13; i++) parts.push(col(new THREE.PlaneGeometry(.0055, .016).translate(0, .012, 0).rotateX(-1.45).rotateY(i * TAU / 13).translate(0, hgt, 0), [.95, .95, .92]));
    parts.push(col(new THREE.CylinderGeometry(.0055, .006, .003, 8).translate(0, hgt + .001, 0), [.95, .65, .06]));
  } else {                   // bellflower: nodding purple bells
    for (let i = 0; i < 3; i++) parts.push(col(new THREE.ConeGeometry(.007, .014, 6, 1, true).rotateX(Math.PI).rotateZ(.5).translate(.006 * Math.cos(i * 2.1), hgt - .012 - i * .03, .006 * Math.sin(i * 2.1)), [.42, .2, .78]));
  }
  return mergeGeometries(parts);
}

export function flowers(env, masks) {
  const R = rng(57), q = env.quality, kinds = [[], [], []];
  const clumps = Math.round(190 * q);
  for (let c = 0; c < clumps; c++) {
    const a = R() * TAU, r = 1.3 + 15 * Math.pow(R(), 1.2), cx = Math.sin(a) * r, cz = -Math.cos(a) * r;
    const kind = R() < .5 ? 0 : R() < .55 ? 1 : 2, n = 5 + (R() * 16 | 0);
    for (let i = 0; i < n; i++) {
      const x = cx + (R() - .5) * 1.6, z = cz + (R() - .5) * 1.6;
      if (masks.trail(x, z) > .2 || masks.road(x, z) > .2 || masks.wet(x, z) > .3 || lakeE(x, z) < 1.25) continue;
      kinds[R() < .85 ? kind : (R() * 3 | 0)].push([x, H(x, z) - .02, z, .65 + R() * .7]);
    }
  }
  const m = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, side: THREE.DoubleSide }), {
    key: "flower", noFlip: true, uniforms: { uTime: env.time }, vertexPars: "uniform float uTime;",
    vertex: WIND + "float fy = position.y / .3; transformed.x += (wsw * .05 + sin(uTime * 3.1 + iT.x * 2.) * .012) * fy * fy; transformed.z += wsw * .025 * fy * fy;",
  });
  const group = new THREE.Group(), d = new THREE.Object3D();
  kinds.forEach((list, k) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(flowerGeo(k), m, list.length);
    list.forEach(([x, y, z, s], i) => { d.position.set(x, y, z); d.rotation.set((R() - .5) * .25, R() * TAU, (R() - .5) * .25); d.scale.setScalar(s); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); });
    mesh.computeBoundingSphere(); mesh.receiveShadow = true; mesh.layers.set(1); group.add(mesh);
  });
  return { object: group };
}

export { polar };
