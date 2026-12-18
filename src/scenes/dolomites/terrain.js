import * as THREE from "three";
import { H, D, TRAIL_S, ROAD_S, lakeE, forestDensity, sm, n2, WATER } from "./layout.js";
import { dataTex, groundDetail, macroNoise } from "../../core/textures.js";
import { patch } from "../../core/patch.js";

// ---------------------------------------------------------------- path & shore masks (top-down texture around the viewer)
export const MASK_HALF = 128, MASK_N = 1024;
export function buildMasks() {
  const N = MASK_N, S = MASK_HALF * 2 / N, dT = new Float32Array(N * N).fill(1e9), dR = new Float32Array(N * N).fill(1e9);
  const raster = (pts, dist, pad) => {
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s], [bx, bz] = pts[s + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad + MASK_HALF) / S)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + pad + MASK_HALF) / S));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - pad + MASK_HALF) / S)), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + pad + MASK_HALF) / S));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = -MASK_HALF + (i + .5) * S, pz = -MASK_HALF + (j + .5) * S;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)), ex = ax + dx * t - px, ez = az + dz * t - pz;
        const d = Math.sqrt(ex * ex + ez * ez), k = j * N + i; if (d < dist[k]) dist[k] = d;
      }
    }
  };
  raster(TRAIL_S, dT, 2); raster(ROAD_S, dR, 3);
  const data = new Uint8Array(N * N * 4), trail = new Float32Array(N * N), road = new Float32Array(N * N), wet = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = -MASK_HALF + (i + .5) * S, z = -MASK_HALF + (j + .5) * S, r = Math.hypot(x, z);
    let mt = 0, mr = 0, mw = 0, mb = 0;
    if (dT[k] < 2 || dR[k] < 3) {
      const nw = n2(x / 3, z / 3) * .18, n4 = n2(x * 1.7, z * 1.7) * .08;
      const tw = .5 + .25 * sm(0, 30, r) + nw + n4, rw = 1.3 + nw * 1.5 + n4;
      mt = 1 - sm(tw * .55, tw, dT[k]); mr = 1 - sm(rw * .8, rw, dR[k]);
    }
    if (r < 125) { const e = lakeE(x, z); if (e < 1.6) { mw = 1 - sm(1.05, 1.45, e); mb = 1 - sm(.95, 1.12, e); } }
    trail[k] = mt; road[k] = mr; wet[k] = mw;
    data[k * 4] = mt * 255; data[k * 4 + 1] = mr * 255; data[k * 4 + 2] = mw * 255; data[k * 4 + 3] = mb * 255;
  }
  const tex = dataTex(data, N, N, { repeat: false });
  const at = (arr, x, z) => { const i = Math.floor((x + MASK_HALF) / S), j = Math.floor((z + MASK_HALF) / S); return i < 0 || j < 0 || i >= N || j >= N ? 0 : arr[j * N + i]; };
  return { tex, box: new THREE.Vector4(-MASK_HALF, -MASK_HALF, MASK_HALF * 2, MASK_HALF * 2), trail: (x, z) => at(trail, x, z), road: (x, z) => at(road, x, z), wet: (x, z) => at(wet, x, z) };
}

// ---------------------------------------------------------------- polar terrain: dense under your feet, coarse far away
function angles(n) {
  // more columns towards the Tre Cime and the peaks behind
  const dens = (th) => 1 + 3.2 * Math.exp(-((th / 22) ** 2)) + .8 * Math.exp(-(((Math.abs(th) - 165) / 18) ** 2));
  const M = 7200, cum = new Float64Array(M + 1);
  for (let i = 0; i < M; i++) cum[i + 1] = cum[i] + dens(-180 + (i + .5) * 360 / M);
  const out = new Float64Array(n); let j = 0;
  for (let k = 0; k < n; k++) { const target = k / n * cum[M]; while (cum[j + 1] < target) j++; const f = (target - cum[j]) / (cum[j + 1] - cum[j]); out[k] = (-180 + (j + f) * 360 / M) * D; }
  return out;
}
function rings(k) {
  const out = []; let r = .35;
  while (r < 9500) { out.push(r); const g = r < 30 ? .045 : r < 900 ? .05 : r < 2300 ? .02 : r < 3100 ? .009 : .04; r *= 1 + g * k; }
  out.push(9500); return out;
}

export function terrainGeometry({ nA = 576, k = 1 } = {}) {
  const A = angles(nA), R = rings(k), nR = R.length;
  const N = nA * nR + 1, pos = new Float32Array(N * 3), forest = new Float32Array(N);
  pos[1] = H(0, 0);
  for (let i = 0; i < nR; i++) for (let a = 0; a < nA; a++) {
    const v = 1 + i * nA + a, x = R[i] * Math.sin(A[a]), z = -R[i] * Math.cos(A[a]);
    pos[v * 3] = x; pos[v * 3 + 1] = H(x, z); pos[v * 3 + 2] = z;
  }
  const idx = new Uint32Array((nA * 3) + (nR - 1) * nA * 6); let o = 0;
  for (let a = 0; a < nA; a++) { idx[o++] = 0; idx[o++] = 1 + (a + 1) % nA; idx[o++] = 1 + a; }
  for (let i = 0; i < nR - 1; i++) for (let a = 0; a < nA; a++) {
    const p = 1 + i * nA + a, q = 1 + i * nA + (a + 1) % nA, p2 = p + nA, q2 = q + nA;
    idx[o++] = p; idx[o++] = q; idx[o++] = p2; idx[o++] = q; idx[o++] = q2; idx[o++] = p2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const nrm = g.attributes.normal.array;
  for (let v = 0; v < N; v++) forest[v] = forestDensity(pos[v * 3], pos[v * 3 + 2], pos[v * 3 + 1], 1 - nrm[v * 3 + 1]);
  g.setAttribute("aForest", new THREE.BufferAttribute(forest, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 12000);
  return g;
}

export function terrainMaterial(masks, vis) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  return patch(m, {
    key: "terrain", vis,
    uniforms: { tDet: { value: groundDetail() }, tMac: { value: macroNoise() }, tMask: { value: masks.tex }, uMaskBox: { value: masks.box }, uWater: { value: WATER } },
    vertexPars: "attribute float aForest; varying float vForest;",
    vertex: "vForest = aForest;",
    fragmentPars: /* glsl */`
      uniform sampler2D tDet, tMac, tMask; uniform vec4 uMaskBox; uniform float uWater; varying float vForest;
      float tRough = 1., tHgt = 0., tBump = 0., tCanopy = 0., tRockLit = 0.;`,
    albedo: /* glsl */`
      vec3 P = vW, N = normalize(vWN); float dist = length(P - cameraPosition), slope = 1. - N.y;
      vec4 mac = texture2D(tMac, P.xz / 420.), mac2 = texture2D(tMac, P.xz / 37.), mac3 = texture2D(tMac, P.xz / 7.);
      vec4 det = texture2D(tDet, P.xz / 1.6), det2 = texture2D(tDet, P.xz / 5.1);
      vec2 muv = (P.xz - uMaskBox.xy) / uMaskBox.zw;
      vec4 msk = (muv.x > 0. && muv.x < 1. && muv.y > 0. && muv.y < 1.) ? texture2D(tMask, muv) : vec4(0.);
      // alpine meadow
      vec3 grass = mix(vec3(.09, .13, .04), vec3(.21, .25, .085), mac2.r * .8 + mac3.g * .4 - .1);
      grass = mix(grass, vec3(.36, .31, .13), smoothstep(.52, .78, mac.g) * .5 + smoothstep(.6, .8, mac3.b) * .25);
      float gd = mix(det.r, det2.r, .35);
      grass *= .7 + .6 * gd;
      grass = mix(grass, grass * vec3(.62, .72, .6), smoothstep(.55, .75, mac2.g) * .7);
      // seen from a little further, flowers read as speckles of colour in the grass
      float fz = smoothstep(.55, .7, mac2.b) * smoothstep(5., 12., dist) * (1. - smoothstep(60., 140., dist));
      vec4 sp = texture2D(tDet, P.xz / .45);
      grass = mix(grass, mix(vec3(.85, .62, .05), vec3(.5, .3, .7), step(.5, mac3.a)), step(.74, sp.a) * fz * .8);
      grass = mix(grass, vec3(.85, .85, .8), step(.8, sp.r) * fz * .5);
      float canopy = smoothstep(.25, .7, vForest + (mac3.r - .5) * .5 + (mac2.g - .5) * .4);
      grass = mix(grass, vec3(.022, .042, .024) * (.6 + .8 * mac3.a), canopy * smoothstep(60., 260., dist));
      // trail: packed earth with small stones; road: fine gravel
      vec4 peb = texture2D(tDet, P.xz / .55);
      vec3 earth = mix(vec3(.27, .2, .13), vec3(.38, .3, .21), det2.a) * (.85 + .3 * det.a);
      vec3 dirt = mix(earth, vec3(.5, .46, .4) * (.7 + .5 * peb.b), smoothstep(.55, .8, peb.g) * .35);
      vec3 gravel = mix(vec3(.33, .3, .26), vec3(.5, .47, .42), peb.g) * (.85 + .25 * det2.a);
      // limestone: ledges and gullies read from far away, cracks up close
      vec2 ruv = abs(N.x) > abs(N.z) ? P.zy : P.xy;
      vec4 rd = texture2D(tDet, ruv / 31.), rd2 = texture2D(tDet, ruv / 7.);
      float gully = texture2D(tMac, vec2((P.x - P.z) / 140., P.y / 1100.)).b;
      float ledge = smoothstep(.56, .64, texture2D(tMac, vec2((P.x + P.z) / 1900., P.y / 71. + mac.r * .8)).g) * smoothstep(.45, .7, texture2D(tMac, P.xz / 900.).a);
      vec3 rock = mix(vec3(.38, .35, .32), vec3(.66, .6, .53), mac.b * .6 + rd.a * .4 + ledge * .12);
      rock *= (.6 + .5 * rd.b * (.6 + .5 * rd2.b)) * mix(1., (.4 + .95 * gully) * (.6 + .8 * texture2D(tMac, ruv / 260.).r), smoothstep(150., 600., dist));
      vec3 scree = mix(vec3(.46, .44, .41), vec3(.64, .61, .57), det2.g) * (.8 + .3 * mac2.a);
      float alt = P.y;
      float steep = mix(.55, .32, smoothstep(120., 380., alt));
      float rockW = smoothstep(steep, steep + .18, slope + (mac2.a - .5) * .25) * smoothstep(3., 25., dist);
      float screeW = smoothstep(260., 420., alt + (mac.r - .5) * 220.) * (1. - rockW);
      float snowW = smoothstep(700., 950., alt + (mac.b - .5) * 320.) * (1. - smoothstep(.38, .62, slope));
      snowW += screeW * smoothstep(.64, .74, mac2.b + (alt - 400.) / 1200.) * .9;
      snowW += rockW * ledge * smoothstep(650., 900., alt) * .6 + rockW * (1. - smoothstep(.5, .62, gully)) * smoothstep(750., 1000., alt) * .7;
      vec3 col = mix(grass, scree, screeW);
      col = mix(col, rock, rockW);
      col = mix(col, vec3(.86, .88, .92) * (.9 + .1 * det2.a), clamp(snowW, 0., 1.));
      col = mix(col, dirt, msk.r);
      col = mix(col, gravel, msk.g);
      // wet bank and pebbly lake bed
      col = mix(col, mix(gravel * .6, dirt * .7, det2.a), msk.a);
      col *= 1. - .35 * msk.b;
      diffuseColor.rgb = col;
      tRockLit = rockW;
      tCanopy = (1. - rockW) * (1. - screeW) * (1. - clamp(snowW, 0., 1.)) * (1. - msk.r) * (1. - msk.g) * (1. - msk.b);
      tRough = mix(.92, .97, msk.r + msk.g);
      tRough = mix(tRough, .55, clamp(snowW, 0., 1.));
      tRough = mix(tRough, .45, msk.b * (1. - msk.a));
      tHgt = gd * (1. - msk.r - msk.g) + peb.g * (msk.r + msk.g) * .5 + rd.b * rockW * 2.;
      tBump = .012 * (1. - smoothstep(15., 70., dist));`,
    rough: "roughnessFactor = tRough;",
    // a meadow is a canopy of upright blades: it catches a low sun far better than bare flat ground
    light: "reflectedLight.directDiffuse *= (1. + 1.6 * tCanopy) * mix(vec3(1.), vec3(1.3, .95, .72), tRockLit);",
    bump: /* glsl */`
      { vec3 pos = -vViewPosition, dpx = dFdx(pos), dpy = dFdy(pos);
        float hx = dFdx(tHgt), hy = dFdy(tHgt);
        vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float dt = dot(dpx, r1);
        vec3 grad = sign(dt) * (hx * r1 + hy * r2);
        normal = normalize(abs(dt) * normal - tBump * grad); }`,
  });
}
