import * as THREE from "three";
import { PI } from "./util.js";
import { floorText, footTex, drawCardLabel } from "../ui/labels.js";

function roundRect(s, w, h, r) {
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, PI / 2, PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, PI, PI * 1.5); return s;
}

/** a floating window onto a destination: portal surface (stencil), thin frame, label, footsteps */
export function buildCard(i, dest, world, cfg) {
  const { w, h, y } = cfg.card, ref = i + 1;
  const g = new THREE.Group();
  const win = new THREE.Mesh(new THREE.ShapeGeometry(roundRect(new THREE.Shape(), w, h, .06), 6), new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, depthTest: false, stencilWrite: true, stencilRef: ref,
    stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }));
  win.position.y = y; win.renderOrder = 50; win.userData.i = i; g.add(win);
  const fs = roundRect(new THREE.Shape(), w + .03, h + .03, .075); fs.holes.push(roundRect(new THREE.Path(), w, h, .06));
  const fm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55, depthWrite: false, depthTest: false, toneMapped: false });
  const frame = new THREE.Mesh(new THREE.ShapeGeometry(fs, 6), fm); frame.position.y = y; frame.renderOrder = 51; g.add(frame);
  const lc = document.createElement("canvas"); lc.width = 600; lc.height = 200;
  const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace; lt.anisotropy = 8;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 3), new THREE.MeshBasicMaterial({ map: lt, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
  label.position.set(0, y - h / 2 - .2, .02); label.renderOrder = 52; g.add(label);
  // footsteps leading to the card (positioned every frame from where you stand)
  const fp = new THREE.Group(), fl = footTex(-1), fr = footTex(1), steps = [];
  const sm = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false });
  [.75, 1.25, 1.75].forEach((d, j) => { const side = j % 2 ? -1 : 1, f = new THREE.Mesh(new THREE.PlaneGeometry(.15, .3), sm(side > 0 ? fr : fl)); f.rotation.order = "YXZ"; f.rotation.x = -PI / 2; f.renderOrder = 60; f.userData = { d, side, i }; fp.add(f); steps.push(f); });
  { const t = new THREE.Mesh(new THREE.PlaneGeometry(1.6 * .6, .36 * .6), sm(floorText("Step forward to enter"))); t.rotation.order = "YXZ"; t.rotation.x = -PI / 2; t.renderOrder = 60; t.userData = { d: .45, side: 0, txt: true, i }; fp.add(t); steps.push(t); }
  const cam = new THREE.PerspectiveCamera(70, 1, .15, 20000); cam.rotation.order = "YXZ"; cam.layers.enable(1);
  const col = new THREE.Vector3(...world.avg);
  return {
    i, ref, dest, world, g, win, frame, fm, label, lc, lt, fp, steps, cam, col,
    a: 0, ta: 0, lift: 0, exit: 0, f0: 0, E: new THREE.Vector3(),
    drawLabel(pct) { drawCardLabel(lc, dest, pct); lt.needsUpdate = true; },
  };
}

