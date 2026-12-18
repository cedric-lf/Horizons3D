import * as THREE from "three";
import { rng } from "../core/noise.js";
import { dataTex, groundDetail, macroNoise } from "../core/textures.js";
import { patch } from "../core/patch.js";

// Building blocks shared by the outdoor scenes.
const TAU = Math.PI * 2, D = Math.PI / 180;
export const polar = (th, r) => [r * Math.sin(th * D), -r * Math.cos(th * D)];
export const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const angDiff = (a, b) => { let d = (a - b) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };
export const sunVector = (sun) => new THREE.Vector3(Math.sin(sun.az * D) * Math.cos(sun.el * D), Math.sin(sun.el * D), -Math.cos(sun.az * D) * Math.cos(sun.el * D));

/** a ground mesh in rings around the viewer: dense underfoot, coarse far away */
export function polarGeometry(H, { nA = 512, dens = () => 1, step = (r) => (r < 30 ? .045 : r < 600 ? .05 : .035), rMax = 9000, k = 1 } = {}) {
  const M = 7200, cum = new Float64Array(M + 1);
  for (let i = 0; i < M; i++) cum[i + 1] = cum[i] + dens(-180 + (i + .5) * 360 / M);
  const A = new Float64Array(nA); let j = 0;
  for (let a = 0; a < nA; a++) { const tg = a / nA * cum[M]; while (cum[j + 1] < tg) j++; A[a] = (-180 + (j + (tg - cum[j]) / (cum[j + 1] - cum[j])) * 360 / M) * D; }
  const R = []; for (let r = .35; r < rMax; r *= 1 + step(r) * k) R.push(r); R.push(rMax);
  const nR = R.length, N = nA * nR + 1, pos = new Float32Array(N * 3);
  pos[1] = H(0, 0);
  for (let i = 0; i < nR; i++) for (let a = 0; a < nA; a++) {
    const v = 1 + i * nA + a, x = R[i] * Math.sin(A[a]), z = -R[i] * Math.cos(A[a]);
    pos[v * 3] = x; pos[v * 3 + 1] = H(x, z); pos[v * 3 + 2] = z;
  }
  const idx = new Uint32Array(nA * 3 + (nR - 1) * nA * 6); let o = 0;
  for (let a = 0; a < nA; a++) { idx[o++] = 0; idx[o++] = 1 + (a + 1) % nA; idx[o++] = 1 + a; }
  for (let i = 0; i < nR - 1; i++) for (let a = 0; a < nA; a++) {
    const p = 1 + i * nA + a, q = 1 + i * nA + (a + 1) % nA;
    idx[o++] = p; idx[o++] = q; idx[o++] = p + nA; idx[o++] = q; idx[o++] = q + nA; idx[o++] = p + nA;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals(); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), rMax * 1.3);
  return g;
}

/** sun visibility on a coarse grid, as a texture the materials read (valleys in shade, crests lit) */
export function sunShade(H, sun, N = 96, half = 4800) {
  const L = sunVector(sun), out = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -half + (i + .5) / N * 2 * half, z = -half + (j + .5) / N * 2 * half, y0 = H(x, z) + 2;
    let v = 1;
    for (let k = 0, t = 20; k < 22 && v > 0; k++, t *= 1.3) v = Math.min(v, sm(-2 - .03 * t, 2 + .05 * t, y0 + L.y * t - H(x + L.x * t, z + L.z * t)));
    const o = (j * N + i) * 4; out[o] = out[o + 1] = out[o + 2] = v * 255; out[o + 3] = 255;
  }
  return { tex: { value: dataTex(out, N, N, { repeat: false, mips: false }) }, box: { value: new THREE.Vector4(-half, -half, half * 2, half * 2) } };
}

/** lit ground material: `albedo` GLSL sets diffuseColor.rgb, may set gRough, gHgt, gBump, gBoost */
export function groundMaterial(vis, { key, albedo, uniforms = {}, pars = "", light = "" }) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), {
    key, vis, uniforms: { tDet: { value: groundDetail() }, tMac: { value: macroNoise() }, ...uniforms },
    fragmentPars: `uniform sampler2D tDet, tMac; float gRough = 1., gHgt = 0., gBump = 0., gBoost = 0.; vec3 gNrm = vec3(0.); ${pars}`,
    albedo: `vec3 P = vW, N = normalize(vWN); float dist = length(P - cameraPosition), slope = 1. - N.y;\n${albedo}`,
    rough: "roughnessFactor = gRough;",
    light: "reflectedLight.directDiffuse *= 1. + gBoost;" + light,
    bump: /* glsl */`
      { vec3 pos = -vViewPosition, dpx = dFdx(pos), dpy = dFdy(pos);
        float hx = dFdx(gHgt), hy = dFdy(gHgt);
        vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float dt = dot(dpx, r1);
        normal = normalize(abs(dt) * normal - gBump * sign(dt) * (hx * r1 + hy * r2));
        normal = normalize(normal + mat3(viewMatrix) * gNrm); }`,
  });
}

/** fire: layered flame sheets driven by noise, and glowing logs */
export function flames(time, scale = 1) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: time },
    vertexShader: "varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: /* glsl */`uniform float uTime; varying vec2 vU;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec2 u = vU; float t = uTime;
        float f = n(vec2(u.x * 6., u.y * 3. - t * 2.2)) * .6 + n(vec2(u.x * 13., u.y * 6. - t * 3.7)) * .4;
        float shape = (1. - u.y) * (1. - pow(abs(u.x - .5) * 2., 2.));
        float fl = smoothstep(.25, .75, f * shape * 1.6 - u.y * .3);
        vec3 c = mix(vec3(1., .25, .03), vec3(1., .78, .35), fl);
        gl_FragColor = vec4(c * fl * 2.2, 1.);
      }`,
  });
  const g = new THREE.Group();
  [[0, .9, .5, 0], [.18, .7, .42, 1.1], [-.2, .65, .38, -1.2]].forEach(([x, w, h, a], i) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x * .3, h / 2, -.02 - i * .03); p.rotation.y = a * (scale > 1 ? 1 : 0); g.add(p); });
  const logM = new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: 0xff5010, emissiveIntensity: .35, roughness: 1 });
  [[-.2, .1], [.2, -.1]].forEach(([x, a]) => { const l = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, .7, 10), logM); l.rotation.set(0, a + (scale > 1 ? 1.2 : 0), Math.PI / 2); l.position.set(x * .5, .05, -.02); g.add(l); });
  g.scale.setScalar(scale);
  return g;
}

/** birds soaring in loose circles: list of { c: Vector3, R, w, ph, s } */
export function soaringBirds(time, list, color = 0x030303) {
  const P = [0, 0, -.25, 0, 0, .3, -.06, 0, 0, .06, 0, 0, -.5, 0, -.02, .5, 0, -.02, -.25, 0, .1, .25, 0, .1];
  const side = [0, 0, 0, 0, -1, 1, -.5, .5], I = [0, 2, 1, 0, 1, 3, 2, 4, 6, 3, 7, 5, 2, 6, 1, 3, 1, 7];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute("side", new THREE.Float32BufferAttribute(side, 1)); geo.setIndex(I);
  const n = list.length, phase = new Float32Array(n); list.forEach((b, i) => (phase[i] = b.ph));
  geo.setAttribute("iPhase", new THREE.InstancedBufferAttribute(phase, 1));
  const c = new THREE.Color(color);
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: time, uCol: { value: c } },
    vertexShader: /* glsl */`attribute float side, iPhase; uniform float uTime;
      void main(){ float fl = smoothstep(-.2, .4, sin(uTime * .35 + iPhase * 3.)); float w = sin(uTime * 6.5 + iPhase) * .45 * fl + .1;
        vec3 p = position; p.y += abs(side) * w; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.); }`,
    fragmentShader: "uniform vec3 uCol; void main(){ gl_FragColor = vec4(uCol, 1.); }",
  });
  const mesh = new THREE.InstancedMesh(geo, m, n); mesh.frustumCulled = false; mesh.layers.set(1);
  const d = new THREE.Object3D();
  return {
    object: mesh,
    update(t) {
      list.forEach((b, i) => {
        const a = b.ph + t * b.w, sg = Math.sign(b.w);
        d.position.set(b.c.x + Math.cos(a) * b.R, b.c.y + Math.sin(t * .3 + b.ph) * 4, b.c.z + Math.sin(a) * b.R * .7);
        d.rotation.set(0, Math.atan2(-Math.sin(a) * sg, Math.cos(a) * .7 * sg), -sg * .35); d.scale.setScalar(b.s); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** random helper for scatter loops */
export { rng, TAU, D };
