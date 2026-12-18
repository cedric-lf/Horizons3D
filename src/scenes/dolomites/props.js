import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rng, makeNoise } from "../../core/noise.js";
import { groundDetail, woodPlanks, canvas } from "../../core/textures.js";
import { patch } from "../../core/patch.js";
import { H, lakeE, polar, KNOLL, SIGN, sm } from "./layout.js";

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- limestone boulders and stones
function rockGeometry(seed, detail = 4) {
  const n = makeNoise(seed), g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  const n3 = (x, y, z) => (n(x + z * .7, y) + n(y + x * .6 + 9, z) + n(z + y * .8 - 7, x)) / 3;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let r = 1 + .32 * n3(v.x * 1.1, v.y * 1.1, v.z * 1.1) + .12 * n3(v.x * 3, v.y * 3, v.z * 3) + .04 * n3(v.x * 8, v.y * 8, v.z * 8);
    // a few flat fractures, like broken limestone
    r = Math.min(r, 1.05 - .12 * Math.abs(v.x + .3 * v.z));
    v.multiplyScalar(r); v.y = Math.max(v.y * .72, -.25);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); g.deleteAttribute("uv");
  return g;
}

export function rocks(env, masks, vis) {
  const R = rng(61), det = groundDetail();
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: .85 }), {
    key: "rock", vis, uniforms: { tDet: { value: det } }, fragmentPars: "uniform sampler2D tDet;",
    albedo: /* glsl */`
      vec3 N = normalize(vWN); vec3 an = abs(N);
      vec4 a = texture2D(tDet, vW.zy * .9), b = texture2D(tDet, vW.xz * .9), c = texture2D(tDet, vW.xy * .9);
      vec4 t = (a * an.x + b * an.y + c * an.z) / (an.x + an.y + an.z);
      vec3 col = mix(vec3(.26, .25, .23), vec3(.55, .52, .47), t.b) * (.7 + .45 * t.a);
      col = mix(col, vec3(.16, .2, .07), smoothstep(.55, .9, N.y) * smoothstep(.4, .7, t.a) * .8);    // moss & lichen on top
      col = mix(col, vec3(.55, .5, .32), smoothstep(.72, .8, t.r) * .3);
      diffuseColor.rgb = col;`,
  });
  const geos = [1, 2, 3].map((s) => rockGeometry(s * 17));
  const small = rockGeometry(99, 1);
  const boulders = [[], [], []], stones = [];
  const place = (x, z, s, list) => { if (lakeE(x, z) < 1.15) return; list.push([x, H(x, z) - s * .28, z, s]); };
  for (let i = 0; i < 22; i++) { const [x, z] = polar(95 + R() * 35, 16 + R() * 34); place(x, z, .35 + R() * 1.3, boulders[i % 3]); }
  for (let i = 0; i < 30; i++) { const [x, z] = polar(-175 + R() * 105, 20 + R() * 60); if (lakeE(x, z) > 1.15 && lakeE(x, z) < 1.6) place(x, z, .25 + R() * .7, boulders[i % 3]); }
  for (let i = 0; i < 26; i++) { const a = R() * 360, [x, z] = polar(a, 6 + R() * 70); if (masks.trail(x, z) < .1 && masks.road(x, z) < .1) place(x, z, .2 + R() * .9, boulders[i % 3]); }
  // big ones on the right slope, as in the photo
  [[104, 34, 1.9], [110, 41, 1.4], [99, 29, 1.1], [-25, 58, 1.6], [24, 44, 1.2]].forEach(([th, r, s], i) => { const [x, z] = polar(th, r); place(x, z, s, boulders[i % 3]); });
  for (let i = 0; i < 520 * env.quality; i++) {
    const a = R() * TAU, r = .8 + 26 * Math.pow(R(), 1.4), x = Math.sin(a) * r, z = -Math.cos(a) * r;
    const onPath = masks.trail(x, z) + masks.road(x, z);
    if (R() > .12 + onPath * 1.2) continue;
    place(x, z, .03 + R() * R() * .16, stones);
  }
  const group = new THREE.Group(), d = new THREE.Object3D();
  const inst = (geo, list, layer) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    list.forEach(([x, y, z, s], i) => { d.position.set(x, y, z); d.rotation.set((R() - .5) * .4, R() * TAU, (R() - .5) * .4); d.scale.set(s * (.8 + R() * .5), s * (.7 + R() * .4), s * (.8 + R() * .5)); d.updateMatrix(); m.setMatrixAt(i, d.matrix); });
    m.count = list.length; m.computeBoundingSphere(); m.castShadow = layer === 0; m.receiveShadow = true; if (layer) m.layers.set(layer); group.add(m);
  };
  boulders.forEach((l, i) => inst(geos[i], l, 0)); inst(small, stones, 1);
  return { object: group };
}

// ---------------------------------------------------------------- the refuge on its knoll
export function refuge(vis) {
  const g = new THREE.Group(), det = groundDetail();
  const [kx, kz] = KNOLL, y0 = Math.min(H(kx, kz), H(kx + 5, kz), H(kx - 5, kz), H(kx, kz + 4), H(kx, kz - 4)) - .3;
  const stone = patch(new THREE.MeshStandardMaterial({ roughness: .9 }), { key: "hutstone", vis, uniforms: { tDet: { value: det } }, fragmentPars: "uniform sampler2D tDet;",
    albedo: "vec4 t = texture2D(tDet, (abs(vWN.x) > .5 ? vW.zy : vW.xy) * .25); diffuseColor.rgb = mix(vec3(.38, .36, .33), vec3(.62, .6, .56), t.g) * (.8 + .3 * t.a);" });
  const wood = patch(new THREE.MeshStandardMaterial({ map: woodPlanks({ base: [92, 62, 40], planks: 10, seed: 8 }), roughness: .85 }), { key: "hutwood", vis });
  wood.map.rotation = Math.PI / 2; wood.map.repeat.set(3, 1);
  const roof = patch(new THREE.MeshStandardMaterial({ map: woodPlanks({ base: [58, 48, 44], planks: 16, vary: 18, seed: 4, gap: "rgba(15,12,10,.9)" }), roughness: .8 }), { key: "hutroof", vis });
  roof.map.repeat.set(2, 2);
  const glow = new THREE.MeshStandardMaterial({ color: 0x1a120a, emissive: 0xffa040, emissiveIntensity: 1.6, roughness: .4 });
  const W = 15, Dp = 9, h1 = 3.4, h2 = 3, pitch = .5;
  const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
  box(W, h1, Dp, stone, 0, h1 / 2, 0);
  box(W - .2, h2, Dp - .2, wood, 0, h1 + h2 / 2, 0);
  // gable ends
  const tri = new THREE.Shape([new THREE.Vector2(-Dp / 2, 0), new THREE.Vector2(Dp / 2, 0), new THREE.Vector2(0, Dp / 2 * Math.tan(pitch))]);
  [-1, 1].forEach((s) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(tri), wood); m.rotation.y = Math.PI / 2 * s; m.position.set(s * (W / 2 - .1), h1 + h2, 0); g.add(m); });
  const rl = Dp / 2 / Math.cos(pitch) + .8;
  [-1, 1].forEach((s) => { const r = box(W + 1.4, .3, rl, roof, 0, 0, 0); r.rotation.x = s * pitch; r.position.set(0, h1 + h2 + Dp / 2 * Math.tan(pitch) - Math.sin(pitch) * rl / 2 + .15, s * Math.cos(pitch) * rl / 2); });
  box(.9, 2.6, .9, stone, W / 2 - 2.5, h1 + h2 + 2.2, -1.2);
  // windows glowing warm at dusk
  for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(.9, 1.1), glow); w.position.set(-4.5 + i * 3, h1 + 1.2, Dp / 2 - .08); g.add(w); }
  for (let i = 0; i < 3; i++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(.8, .9), glow); w.position.set(-3 + i * 3, 1.5, Dp / 2 + .01); g.add(w); }
  const door = box(1.2, 2.1, .1, wood, 4.6, 1.05, Dp / 2 + .01); door.castShadow = false;
  g.position.set(kx, y0, kz); g.rotation.y = Math.atan2(-kx, -kz) + .35;   // front faces the meadow
  g.updateMatrixWorld(true);
  const chimney = new THREE.Vector3(W / 2 - 2.5, h1 + h2 + 3.6, -1.2).applyMatrix4(g.matrixWorld);
  return { object: g, chimney, top: new THREE.Vector3(kx, y0 + 9, kz) };
}

// ---------------------------------------------------------------- the trail sign
export function signpost(vis) {
  const g = new THREE.Group(), [x, z] = SIGN, y = H(x, z) - .1;
  const woodTex = woodPlanks({ w: 256, h: 256, planks: 3, base: [120, 92, 62], seed: 21 });
  const wood = patch(new THREE.MeshStandardMaterial({ map: woodTex, roughness: .9 }), { key: "signwood", vis });
  const post = new THREE.Mesh(new THREE.BoxGeometry(.11, 2.4, .11), wood); post.position.y = 1.2; g.add(post);
  // red-white-red trail marker painted on the post
  const mark = canvas(64, 128, (c, w, h) => { c.fillStyle = "#a8432c"; c.fillRect(0, 0, w, h); c.fillStyle = "#e9e2d2"; c.fillRect(0, h / 3, w, h / 3); });
  const mm = new THREE.Mesh(new THREE.BoxGeometry(.114, .3, .114), new THREE.MeshStandardMaterial({ map: mark, roughness: .8 })); mm.position.y = 1.25; g.add(mm);
  const board = (txt, sub, yy, ang) => {
    const tex = canvas(512, 112, (c, w, h) => {
      c.fillStyle = "#7a5a3b"; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) { c.strokeStyle = `rgba(${Math.random() < .5 ? "40,25,15" : "200,170,130"},.12)`; c.beginPath(); const yy2 = Math.random() * h; c.moveTo(0, yy2); c.lineTo(w, yy2 + Math.random() * 4 - 2); c.stroke(); }
      c.fillStyle = "#f0e6d0"; c.font = "700 46px Georgia, 'Times New Roman', serif"; c.fillText(txt, 22, 52);
      c.font = "500 34px Georgia, serif"; c.fillStyle = "#e6d8bc"; c.fillText(sub, 22, 96);
      c.fillStyle = "#a8432c"; c.fillRect(w - 64, 0, 64, h); c.fillStyle = "#e9e2d2"; c.fillRect(w - 64, h / 3, 64, h / 3);
    });
    const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(.82, 0), new THREE.Vector2(.94, .1), new THREE.Vector2(.82, .2), new THREE.Vector2(0, .2)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: .03, bevelEnabled: false });
    const uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / .94, p.getY(i) / .2);
    const m = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ map: tex, roughness: .85 }), wood]);
    m.position.set(.05, yy, -.015); const pv = new THREE.Group(); pv.add(m); pv.rotation.y = ang; g.add(pv);
  };
  board("Tre Cime", "Rif. Locatelli  2h40", 2.0, .45);
  board("Lago", "15 min", 1.7, Math.PI - .2);
  g.position.set(x, y, z); g.rotation.y = .6;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { object: g };
}

// ---------------------------------------------------------------- alpine choughs soaring
export function birds(env) {
  const P = [0, 0, -.25, 0, 0, .3, -.06, 0, 0, .06, 0, 0, -.5, 0, -.02, .5, 0, -.02, -.25, 0, .1, .25, 0, .1];
  const side = [0, 0, 0, 0, -1, 1, -.5, .5], I = [0, 2, 1, 0, 1, 3, 2, 4, 6, 3, 7, 5, 2, 6, 1, 3, 1, 7];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute("side", new THREE.Float32BufferAttribute(side, 1)); geo.setIndex(I);
  const R = rng(31), n = 9, phase = new Float32Array(n); for (let i = 0; i < n; i++) phase[i] = R() * TAU;
  geo.setAttribute("iPhase", new THREE.InstancedBufferAttribute(phase, 1));
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: env.time },
    vertexShader: /* glsl */`attribute float side, iPhase; uniform float uTime;
      void main(){ float fl = smoothstep(-.2, .4, sin(uTime * .35 + iPhase * 3.)); float w = sin(uTime * 7. + iPhase) * .45 * fl + .1;
        vec3 p = position; p.y += abs(side) * w; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.); }`,
    fragmentShader: "void main(){ gl_FragColor = vec4(.012, .011, .012, 1.); }",
  });
  const mesh = new THREE.InstancedMesh(geo, m, n); mesh.frustumCulled = false; mesh.layers.set(1);
  const list = Array.from({ length: n }, (_, i) => {
    const grp = i < 5 ? [-15, 160, 55] : i < 8 ? [40, 220, 90] : [-140, 90, 40];
    const [cx, cz] = polar(grp[0] + (R() - .5) * 20, grp[1]);
    return { c: new THREE.Vector3(cx, H(cx, cz, false) + grp[2] + R() * 30, cz), R: 25 + R() * 60, w: (.08 + R() * .1) * (R() < .5 ? -1 : 1), ph: R() * TAU, s: 1.3 + R() * .5, bob: R() * TAU };
  });
  const d = new THREE.Object3D();
  return {
    object: mesh,
    update(t) {
      list.forEach((b, i) => {
        const a = b.ph + t * b.w, x = b.c.x + Math.cos(a) * b.R, z = b.c.z + Math.sin(a) * b.R * .7, y = b.c.y + Math.sin(t * .3 + b.bob) * 6;
        d.position.set(x, y, z);
        const tx = -Math.sin(a) * Math.sign(b.w), tz = Math.cos(a) * .7 * Math.sign(b.w);
        d.rotation.set(0, Math.atan2(tx, tz), -Math.sign(b.w) * .35); d.scale.setScalar(b.s); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

export { sm };
