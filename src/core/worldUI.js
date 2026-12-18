import * as THREE from "three";
import { EYE, TAU } from "./util.js";
import { poiPanel, tagTex, fadeTex, floorText, footTex } from "../ui/labels.js";

/**
 * Points of interest (dots, glowing tracks, floating glass panels) and the footsteps to leave,
 * shared by every destination. Points are given in world space.
 * All of it lives on layer 1 so that reflections ignore it.
 */
export function buildWorldUI(scene, dest, { anchor, path, groundY = 0 }) {
  const poi = new THREE.Group(); poi.visible = false; scene.add(poi);
  const poiMats = [], panels = [];
  const eye = new THREE.Vector3(0, EYE + groundY, 0);
  const onSphere = (v, r) => v.clone().sub(eye).normalize().multiplyScalar(r).add(eye);
  (dest.poi || []).forEach((o) => {
    const col = new THREE.Color(o.col);
    const m = () => { const x = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthTest: false, fog: false, toneMapped: false }); poiMats.push(x); return x; };
    const pr = o.path ? path(o) : anchor(o), pts = Array.isArray(pr) ? pr : null;
    const a = (pts ? pts[0] : pr).clone(); a.y += .1;
    const dist = a.distanceTo(eye);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(Math.max(.05, dist * .009), 16, 12), m()); dot.position.copy(a); dot.renderOrder = 100; poi.add(dot);
    if (pts) {
      poi.add(track(pts.map((p) => p.clone().setY(p.y + .08 + p.distanceTo(eye) * .006)), eye, m()));
      const tg = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex("Start", o.col), transparent: true, depthTest: false, opacity: 0, fog: false, toneMapped: false }));
      tg.position.copy(onSphere(a, Math.min(dist, 4.5))).y += .3; tg.renderOrder = 101; poi.add(tg); panels.push({ s: tg, tag: true });
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: poiPanel(o), transparent: true, depthTest: false, opacity: 0, fog: false, toneMapped: false }));
    const ppos = onSphere(a, 6.5); ppos.y = Math.max(ppos.y, eye.y - .2) + (o.up || 1.35); sp.position.copy(ppos); sp.renderOrder = 102; poi.add(sp); panels.push({ s: sp });
    const lm = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0, depthTest: false, fog: false, toneMapped: false }); poiMats.push(lm);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([ppos.clone().setY(ppos.y - .45), onSphere(a, 6.4)]), lm); line.renderOrder = 100; poi.add(line);
  });

  const exit = new THREE.Group(); scene.add(exit);
  const stepMat = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  const fl = footTex(-1), fr = footTex(1), exitParts = [];
  [-2.5, -1.9, -1.3].forEach((z, j) => {
    const side = j % 2 ? 1 : -1, f = new THREE.Mesh(new THREE.PlaneGeometry(.17, .34), stepMat(side > 0 ? fr : fl));
    f.rotation.set(-Math.PI / 2, 0, Math.PI); f.position.set(side * .09, .03, z); f.renderOrder = 60; exit.add(f); exitParts.push({ m: f, j });
  });
  { const t = new THREE.Mesh(new THREE.PlaneGeometry(1.6 * .7, .36 * .7), stepMat(floorText("Step back to leave"))); t.rotation.set(-Math.PI / 2, 0, 0); t.position.set(0, .03, -.6); t.renderOrder = 60; exit.add(t); exitParts.push({ m: t, txt: true }); }
  exit.position.y = groundY;
  poi.traverse((o) => o.layers.set(1)); exit.traverse((o) => o.layers.set(1));
  return { poi, poiMats, panels, exit, exitParts };
}

/** a glowing track: a tube whose thickness grows with distance, fading out at its far end */
function track(pts, eye, mat) {
  const curve = new THREE.CatmullRomCurve3(pts), N = 200, R = 6, pos = [], uv = [], idx = [];
  const frames = curve.computeFrenetFrames(N, false);
  for (let i = 0; i <= N; i++) {
    const t = i / N, c = curve.getPointAt(t), r = Math.max(.03, c.distanceTo(eye) * .0055);
    for (let k = 0; k <= R; k++) {
      const a = k / R * TAU, n = frames.normals[i].clone().multiplyScalar(Math.cos(a)).add(frames.binormals[i].clone().multiplyScalar(Math.sin(a)));
      pos.push(c.x + n.x * r, c.y + n.y * r, c.z + n.z * r); uv.push(t, k / R);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < R; k++) { const a = i * (R + 1) + k, b = a + R + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  mat.alphaMap = fadeTex;
  const m = new THREE.Mesh(g, mat); m.renderOrder = 100; return m;
}

/** stencil 0 = draw everywhere; n = only inside portal n */
export function stencilSetter(scene) {
  let cur = null;
  return (ref) => {
    if (cur === ref) return; cur = ref;
    scene.traverse((o) => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      ms.forEach((m) => { m.stencilWrite = ref > 0; m.stencilRef = ref; m.stencilFunc = THREE.EqualStencilFunc; m.stencilFail = m.stencilZFail = m.stencilZPass = THREE.KeepStencilOp; });
    });
  };
}
