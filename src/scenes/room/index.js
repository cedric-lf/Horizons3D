import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createAtmosphere } from "../atmosphere.js";
import { particles } from "../../effects/particles.js";
import { sunFlare } from "../../effects/flare.js";
import { rng, makeNoise } from "../../core/noise.js";
import { spruceSilhouette } from "../../core/textures.js";
import { oakFloor, plaster, boucle, juteRug, walnut, abstractArt, leafTex } from "./textures.js";

const TAU = Math.PI * 2;
// The room: viewer at the origin facing the TV wall (-Z). The bay window is behind (+Z), the sun sets beyond it.
const X0 = -4.6, X1 = 4.6, Z0 = -4.4, Z1 = 5.0, HT = 3.0;
export const ROOM_ATM = {
  sun: { az: -168, el: 7 },
  zenith: [.15, .25, .55], horizonAway: [.86, .64, .62], horizonSun: [2.6, 1.2, .45], glow: [2.8, 1.25, .4],
  sunColor: [1.0, .62, .34], cloudSun: [2.4, 1.05, .45], cloudAway: [1.2, .75, .7], cloudShade: [.4, .33, .42],
  ground: [.12, .08, .05], clouds: { cover: .38 }, glare: .45,
};

export async function buildLivingRoom(env, renderer) {
  const scene = new THREE.Scene(), interior = new THREE.Group(); scene.add(interior);
  const R = rng(5), add = (m, cast = true, recv = true) => { m.castShadow = cast; m.receiveShadow = recv; interior.add(m); return m; };
  const std = (o) => new THREE.MeshStandardMaterial(o);

  // ---------- outside: sunset sky, hills, pines, a terrace
  const atm = createAtmosphere({ ...ROOM_ATM, time: env.time });
  interior.add(atm.sky, atm.glare);
  interior.add(outsideHills(atm));
  {
    const sil = spruceSilhouette(), m = new THREE.MeshBasicMaterial({ map: sil, alphaTest: .5, color: 0x2a2420, side: THREE.DoubleSide });
    const g = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0);
    [[-9, 11, 11], [-12.5, 14, 14], [-7, 17, 9], [10, 12, 12], [13, 15, 15], [8.5, 19, 10], [-16, 22, 13], [17, 24, 14]].forEach(([x, z, h]) => {
      for (const a of [0, Math.PI / 2]) { const t = new THREE.Mesh(g, m); t.scale.set(h * .5, h, 1); t.position.set(x, -1.5, z); t.rotation.y = a; interior.add(t); }
    });
    const deckTex = walnut(); deckTex.repeat.set(3, 6); deckTex.rotation = Math.PI / 2;
    add(new THREE.Mesh(new THREE.BoxGeometry(14, .1, 2.8), std({ map: deckTex, color: 0x9a8a80, roughness: .8 })), false).position.set(0, -.05, Z1 + 1.5);
    const rail = std({ color: 0x1b1b1d, roughness: .35, metalness: .6 });
    add(new THREE.Mesh(new THREE.BoxGeometry(14, .05, .06), rail)).position.set(0, 1.02, Z1 + 2.8);
    const glassR = new THREE.Mesh(new THREE.PlaneGeometry(14, 1), std({ color: 0x9fb4b8, transparent: true, opacity: .12, roughness: .05, depthWrite: false }));
    glassR.position.set(0, .5, Z1 + 2.8); interior.add(glassR);
  }

  // ---------- shell
  const floorT = oakFloor(); [floorT.color, floorT.rough].forEach((t) => t.repeat.set((X1 - X0) / 2.4, (Z1 - Z0) / 2.4));
  const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0, Z1 - Z0), std({ map: floorT.color, roughnessMap: floorT.rough, roughness: 1, metalness: 0 })), false);
  floor.rotation.x = -Math.PI / 2; floor.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
  const pl = plaster(); pl.repeat.set(3, 1.2);
  const wallM = std({ map: pl, roughness: .95 }), ceilM = std({ map: pl, color: 0xffffff, roughness: .95, emissive: 0x2a2018, emissiveIntensity: .6 });
  const ceil = add(new THREE.Mesh(new THREE.PlaneGeometry(X1 - X0 + .6, Z1 - Z0 + .6), ceilM), true); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, HT, (Z0 + Z1) / 2);
  const wall = (w, h, d, x, y, z, m = wallM) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)).position.set(x, y, z);
  const HW = HT + .3;
  wall(X1 - X0 + .4, HW, .2, 0, HW / 2, Z0 - .1);
  wall(.2, HW, Z1 - Z0 + .4, X0 - .1, HW / 2, (Z0 + Z1) / 2);
  wall(.2, HW, Z1 - Z0 + .4, X1 + .1, HW / 2, (Z0 + Z1) / 2);
  wall(1.2, HW, .2, X0 + .6, HW / 2, Z1 + .1); wall(1.2, HW, .2, X1 - .6, HW / 2, Z1 + .1);
  wall(X1 - X0, .52, .2, 0, HT + .04, Z1 + .1);
  // skirting and a shadow gap at the ceiling
  const skirt = std({ color: 0xe9dfd2, roughness: .7 });
  add(new THREE.Mesh(new THREE.BoxGeometry(X1 - X0, .08, .015), skirt), false).position.set(0, .04, Z0 + .008);
  // the bay window: black steel frame, four tall panes
  const frame = std({ color: 0x141416, roughness: .4, metalness: .5 });
  const WX0 = -3.4, WX1 = 3.4, WY = 2.78;
  for (let i = 0; i <= 4; i++) add(new THREE.Mesh(new THREE.BoxGeometry(.06, WY, .1), frame)).position.set(WX0 + (WX1 - WX0) * i / 4, WY / 2, Z1);
  add(new THREE.Mesh(new THREE.BoxGeometry(WX1 - WX0 + .06, .07, .12), frame)).position.set(0, WY, Z1);
  add(new THREE.Mesh(new THREE.BoxGeometry(WX1 - WX0 + .06, .05, .12), frame)).position.set(0, .025, Z1);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(WX1 - WX0, WY), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .06, roughness: .02, metalness: 0, depthWrite: false, envMapIntensity: .6 }));
  glass.position.set(0, WY / 2, Z1 + .01); glass.rotation.y = Math.PI; interior.add(glass);
  // sheer curtains gathered at both ends
  const curtainM = std({ color: 0xf3e9dc, roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: .93 });
  [[-3.95, 1], [3.95, -1]].forEach(([x]) => {
    const g = new THREE.PlaneGeometry(1.1, HT - .05, 40, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 26) * .045 + Math.sin(p.getX(i) * 9) * .03);
    g.computeVertexNormals(); const c = add(new THREE.Mesh(g, curtainM)); c.position.set(x, (HT - .05) / 2, Z1 - .18);
  });

  // ---------- light
  const sun = new THREE.DirectionalLight(new THREE.Color(...ROOM_ATM.sunColor), 7.5);
  sun.position.copy(atm.sunDir).multiplyScalar(30); sun.target.position.set(0, 0, 0);
  sun.castShadow = true; const sc = sun.shadow.camera; sc.left = sc.bottom = -8; sc.right = sc.top = 8; sc.near = 5; sc.far = 70;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0003; sun.shadow.normalBias = .02; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xc4cce0, 0xd9b896, .7); scene.add(hemi);

  // ---------- furniture
  const fab = boucle(), fabM = std({ map: fab, color: 0xfff7ee, roughness: 1, bumpMap: fab, bumpScale: 1.5 });
  const rust = boucle([168, 78, 44]), rustM = std({ map: rust, roughness: 1, bumpMap: rust, bumpScale: 1 });
  const beige = boucle([196, 172, 140]), beigeM = std({ map: beige, roughness: 1, bumpMap: beige, bumpScale: 1 });
  fab.repeat.set(3, 3); rust.repeat.set(2, 2); beige.repeat.set(2, 2);
  const wal = walnut(), walM = std({ map: wal, roughness: .45 });
  const rb = (w, h, d, r, m, x, y, z, ry = 0) => { const o = add(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m)); o.position.set(x, y, z); o.rotation.y = ry; return o; };

  // rug
  const rug = add(new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, .016, 96), [std({ color: 0x8a6c49, roughness: 1 }), std({ map: juteRug(), roughness: 1 }), std({ color: 0x8a6c49 })]), false);
  rug.position.set(.2, .008, 1.5);
  // L-shaped sofa with its back to the window
  const sofa = new THREE.Group();
  rb(3.0, .42, .98, .06, fabM, -.1, .21, 3.35);                       // base
  rb(3.0, .5, .26, .1, fabM, -.1, .63, 3.76);                          // back
  for (let i = 0; i < 3; i++) rb(.96, .16, .78, .07, fabM, -1.1 + i * 1.0, .5, 3.28);      // seat cushions
  for (let i = 0; i < 3; i++) rb(.92, .46, .2, .09, fabM, -1.1 + i * 1.0, .74, 3.58, 0).rotation.x = -.12;
  rb(1.05, .42, 2.0, .06, fabM, 1.95, .21, 2.85); rb(1.0, .16, 1.9, .07, fabM, 1.95, .5, 2.82);     // chaise
  rb(.26, .54, 1.0, .1, fabM, -1.72, .48, 3.35);                       // arm
  [[-1.3, rustM, .1], [-.75, beigeM, -.15], [.6, beigeM, .2], [1.15, rustM, -.1], [1.6, beigeM, .1]].forEach(([x, m, a]) => { const c = rb(.46, .44, .14, .07, m, x, .78, 3.45, a); c.rotation.x = -.25; });
  const throwM = std({ map: rust, roughness: 1, bumpMap: rust, bumpScale: 1, side: THREE.DoubleSide });
  { // profile (z, y) along the seat, round the front edge, down the front; x across the chaise
    const prof = [], add2 = (z, y) => prof.push([z, y]);
    for (let i = 0; i <= 10; i++) add2(2.75 - i * .08, .6);
    for (let i = 1; i <= 6; i++) { const a = i / 6 * Math.PI / 2; add2(1.95 - Math.sin(a) * .09, .51 + Math.cos(a) * .09); }
    for (let i = 1; i <= 8; i++) add2(1.855, .51 - i * .05);
    const NX = 18, pos = [], uv = [], idx = [], fold = makeNoise(31);
    prof.forEach(([z, y], j) => {
      for (let i = 0; i <= NX; i++) {
        const u = i / NX, x = 1.5 + u * .85, out = .012 + .018 * Math.max(0, fold(u * 4, j * .35)) + .01 * Math.sin(u * 19 + j * .3) ** 2;
        // push outward from the cushion surface only, so it never sinks into it
        const onTop = j <= 10, onFront = j > 16;
        pos.push(x, y + (onTop ? out : 0), z - (onFront ? out : 0) - (!onTop && !onFront ? out * .7 : 0)); uv.push(u, j / (prof.length - 1));
      }
    });
    for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + NX + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    add(new THREE.Mesh(g, throwM));
  }
  void sofa;
  // round coffee table with a vase of branches, books and a bowl
  add(new THREE.Mesh(new THREE.CylinderGeometry(.62, .6, .07, 64), walM)).position.set(.1, .335, 1.95);
  add(new THREE.Mesh(new THREE.CylinderGeometry(.42, .46, .3, 48), walM)).position.set(.1, .15, 1.95);
  const ceramic = std({ color: 0xe8dfd3, roughness: .55 }), dark = std({ color: 0x2c2724, roughness: .6 });
  add(new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [.07, 0], [.1, .08], [.09, .2], [.05, .28], [.055, .3]].map(([a, b]) => new THREE.Vector2(a, b)), 32), ceramic)).position.set(.0, .37, 1.85);
  add(branches(R), false).position.set(0, .62, 1.85);
  const bookC = [0xd9cbb5, 0x8b6a4e, 0x3e4a52];
  bookC.forEach((c, i) => add(new THREE.Mesh(new THREE.BoxGeometry(.34 - i * .03, .035, .25 - i * .02), std({ color: c, roughness: .8 }))).position.set(.38, .39 + i * .035, 2.1));
  add(new THREE.Mesh(new THREE.CylinderGeometry(.11, .07, .05, 32), dark)).position.set(-.25, .395, 2.15);
  // armchair
  { const a = new THREE.Group(), wood = std({ map: wal, color: 0xd9b48c, roughness: .5 });
    const side = (s) => { const m = new THREE.Mesh(new RoundedBoxGeometry(.06, .55, .85, 2, .025), wood); m.position.set(s * .38, .32, 0); a.add(m); };
    side(-1); side(1);
    const seat = new THREE.Mesh(new RoundedBoxGeometry(.72, .14, .72, 3, .06), fabM); seat.position.set(0, .38, .02); a.add(seat);
    const back = new THREE.Mesh(new RoundedBoxGeometry(.72, .6, .16, 3, .07), fabM); back.position.set(0, .7, .36); back.rotation.x = -.25; a.add(back);
    const pil = new THREE.Mesh(new RoundedBoxGeometry(.38, .34, .12, 3, .06), rustM); pil.position.set(.12, .6, .22); pil.rotation.set(-.3, .2, .1); a.add(pil);
    a.position.set(-2.4, 0, .9); a.rotation.y = -2.2; a.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); interior.add(a); }
  // knitted pouf
  { const g = new THREE.LatheGeometry([[0, 0], [.4, 0], [.46, .1], [.47, .22], [.42, .36], [.25, .41], [0, .42]].map(([a, b]) => new THREE.Vector2(a, b)), 48);
    const knit = boucle([222, 212, 196]); knit.repeat.set(8, 2);
    add(new THREE.Mesh(g, std({ map: knit, bumpMap: knit, bumpScale: 2, roughness: 1 }))).position.set(2.3, 0, .2); }
  // arc floor lamp over the chaise
  { const metal = std({ color: 0x6b4c30, roughness: .3, metalness: .85 });
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(3.3, .05, 3.9), new THREE.Vector3(3.2, 2.7, 3.6), new THREE.Vector3(2.15, 2.05, 2.7));
    add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, .015, 8), metal));
    add(new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, .03, 32), dark)).position.set(3.3, .015, 3.9);
    const shade = add(new THREE.Mesh(new THREE.SphereGeometry(.22, 32, 16, 0, TAU, 0, Math.PI / 2), std({ color: 0x8a5a35, roughness: .35, metalness: .8, side: THREE.DoubleSide })));
    shade.position.set(2.15, 1.85, 2.7);
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(.2, 32), new THREE.MeshBasicMaterial({ color: 0xffd9a0 })); bulb.rotation.x = Math.PI / 2; bulb.position.set(2.15, 1.849, 2.7); interior.add(bulb);
  }

  // ---------- TV wall: console, screen, lit shelves, fireplace
  rb(3.2, .45, .44, .02, walM, -2.1, .225, Z0 + .22);
  for (let i = 0; i < 4; i++) add(new THREE.Mesh(new THREE.BoxGeometry(.004, .38, .005), dark), false).position.set(-3.3 + i * .8, .23, Z0 + .443);
  const tv = add(new THREE.Mesh(new THREE.BoxGeometry(1.82, 1.04, .04), std({ color: 0x050506, roughness: .12, metalness: .2 })), false); tv.position.set(-2.05, 1.52, Z0 + .03);
  // shelves niche with warm strips
  { const nx = .3, nw = 1.2, shelfM = std({ map: wal, roughness: .5 }), strip = new THREE.MeshBasicMaterial({ color: 0xffc27a });
    for (let i = 0; i < 4; i++) {
      const y = .7 + i * .48;
      add(new THREE.Mesh(new THREE.BoxGeometry(nw, .035, .3), shelfM)).position.set(nx, y, Z0 + .15);
      const s = new THREE.Mesh(new THREE.BoxGeometry(nw - .04, .008, .015), strip); s.position.set(nx, y - .022, Z0 + .27); interior.add(s);
      decorate(interior, R, nx, y + .0175, Z0 + .15, nw, std);
    }
    const glowWall = new THREE.Mesh(new THREE.PlaneGeometry(nw, 2.0), new THREE.MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: .2, blending: THREE.AdditiveBlending, depthWrite: false }));
    glowWall.position.set(nx, 1.6, Z0 + .005); interior.add(glowWall);
  }
  // fireplace
  const stone = std({ map: pl, color: 0xe2dbd1, roughness: .9 });
  // a stone chimney breast with a real opening
  const FX = 2.25, FW = 2.0, OW = 1.0, OY0 = .45, OY1 = 1.07, FD = .5;
  add(new THREE.Mesh(new THREE.BoxGeometry((FW - OW) / 2, 2.7, FD), stone)).position.set(FX - FW / 2 + (FW - OW) / 4, 1.35, Z0 + FD / 2);
  add(new THREE.Mesh(new THREE.BoxGeometry((FW - OW) / 2, 2.7, FD), stone)).position.set(FX + FW / 2 - (FW - OW) / 4, 1.35, Z0 + FD / 2);
  add(new THREE.Mesh(new THREE.BoxGeometry(OW, 2.7 - OY1, FD), stone)).position.set(FX, OY1 + (2.7 - OY1) / 2, Z0 + FD / 2);
  add(new THREE.Mesh(new THREE.BoxGeometry(OW, OY0, FD), stone)).position.set(FX, OY0 / 2, Z0 + FD / 2);
  const soot = std({ color: 0x0d0a08, roughness: 1, side: THREE.BackSide });
  add(new THREE.Mesh(new THREE.BoxGeometry(OW - .012, OY1 - OY0 - .012, FD + .02), soot), false).position.set(FX, (OY0 + OY1) / 2, Z0 + FD / 2 - .02);
  add(new THREE.Mesh(new THREE.BoxGeometry(2.4, .1, .42), stone)).position.set(FX, .05, Z0 + FD + .2);
  const fire = flames(env); fire.position.set(FX, OY0, Z0 + .28); interior.add(fire);
  const fireLight = new THREE.PointLight(0xff7a2a, 2.5, 6, 2); fireLight.position.set(2.25, .75, Z0 + .75); interior.add(fireLight);
  // table lamp on the console
  const lamp = tableLamp(std); lamp.position.set(-3.35, .45, Z0 + .22); interior.add(lamp);
  const lampLight = new THREE.PointLight(0xffb36b, 1.6, 5, 2); lampLight.position.set(-3.35, 1.0, Z0 + .4); interior.add(lampLight);

  // ---------- right wall: art over a sideboard, a big plant
  rb(.46, .62, 2.0, .02, walM, X1 - .23, .31, -.6);
  const art = add(new THREE.Mesh(new THREE.BoxGeometry(.04, 1.1, 1.32), [std({ color: 0x1a1612 }), std({ map: abstractArt(), roughness: .9 }), std({ color: 0x1a1612 }), std({ color: 0x1a1612 }), std({ color: 0x1a1612 }), std({ color: 0x1a1612 })]));
  art.position.set(X1 - .02, 1.65, -.6);
  const lamp2 = tableLamp(std); lamp2.position.set(X1 - .25, .62, -1.35); interior.add(lamp2);
  decorate(interior, R, X1 - .23, .62, -.2, .8, std, true);
  const plant = bigPlant(R, std); plant.position.set(3.85, 0, 4.15); interior.add(plant);
  // ---------- left wall: built-in bookcase
  { const shelfM = std({ map: wal, roughness: .5 });
    add(new THREE.Mesh(new THREE.BoxGeometry(.36, HT, 3.2), shelfM)).position.set(X0 + .18, HT / 2, -1.3);
    const back = add(new THREE.Mesh(new THREE.BoxGeometry(.02, HT - .2, 3.0), std({ color: 0x3a2a1e, roughness: .9 })), false); back.position.set(X0 + .37, HT / 2, -1.3); back.scale.x = 1;
    for (let i = 0; i < 6; i++) { const y = .1 + i * .5; add(new THREE.Mesh(new THREE.BoxGeometry(.38, .03, 3.0), shelfM)).position.set(X0 + .38, y, -1.3); if (i < 5) books(interior, R, X0 + .38, y + .015, -1.3, 2.9, std); }
  }
  // downlights in the ceiling
  const dl = new THREE.MeshBasicMaterial({ color: 0xfff0dc });
  [[-2.5, -2.5], [0, -2.5], [2.5, -2.5], [-2.5, 1], [2.5, 1], [0, 3.6]].forEach(([x, z]) => { const d = new THREE.Mesh(new THREE.CircleGeometry(.05, 20), dl); d.rotation.x = Math.PI / 2; d.position.set(x, HT - .002, z); interior.add(d); });

  // ---------- sunbeams and dust
  const panes = [0, 1, 2, 3].map((i) => ({ x0: WX0 + (WX1 - WX0) * i / 4 + .04, x1: WX0 + (WX1 - WX0) * (i + 1) / 4 - .04 }));
  const beams = sunBeams(panes, WY, atm.sunDir, env); interior.add(beams);
  const L = atm.sunDir.clone().negate(), dustList = [];
  while (dustList.length < Math.round(420 * env.quality)) {
    const p = panes[(R() * 4) | 0], t = .3 + R() * 7;
    const q = new THREE.Vector3(p.x0 + R() * (p.x1 - p.x0), .1 + R() * (WY - .2), Z1).addScaledVector(L, t);
    if (q.y < .05 || q.z < Z0 + .2 || q.length() < .5) continue;
    dustList.push({ p: q.toArray(), s: R(), size: .005 + R() * .009 });
  }
  const dust = particles("dust", dustList, { sunDir: atm.sunDir, time: env.time, px: env.px }, { additive: true, color: [1, .82, .55], alpha: .9, scatter: 1 });
  interior.add(dust);

  const flare = sunFlare(atm.sunDir, (P, L) => {
    if (L.z <= 0) return 0; const t = (Z1 - P.z) / L.z, x = P.x + L.x * t, y = P.y + L.y * t;
    if (x < WX0 || x > WX1 || y < .05 || y > WY) return 0;
    for (let i = 0; i <= 4; i++) if (Math.abs(x - (WX0 + (WX1 - WX0) * i / 4)) < .05) return .35;
    return 1;
  }, { size: 1.1 });
  interior.add(flare.object);

  // ---------- light from the windows onto the room
  const cardLights = [0, 1, 2, 3].map(() => { const l = new THREE.PointLight(0xffffff, 0, 4.5, 2); scene.add(l); return l; });

  // image-based light captured from the room itself: soft bounce light everywhere
  renderer.shadowMap.needsUpdate = true;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(scene, .02, .05, 60, { position: new THREE.Vector3(0, 1.5, .8) }).texture; pm.dispose();
  scene.environmentIntensity = .55; hemi.intensity = .45;

  const fn = makeNoise(9);
  return {
    scene, interior, sun, cardLights,
    setReal(on) { interior.visible = !on; hemi.visible = sun.visible = !on; },
    update(t, cam) {
      if (cam) flare.update(cam);
      fireLight.intensity = 2.2 + .22 * fn(t * 1.1, 0) + .08 * fn(t * 2.3, 5);
    },
  };
}

// a sweep of distant hills under the sunset, dark against the light, softened by haze
function outsideHills(atm) {
  const n = makeNoise(77), N = 200, M = 26, pos = [], idx = [];
  for (let j = 0; j < M; j++) for (let i = 0; i <= N; i++) {
    const a = (i / N - .5) * Math.PI * 1.3, r = 60 * Math.pow(80, j / (M - 1)), x = Math.sin(a) * r, z = Math.cos(a) * r + 6;
    const h = -14 - 3 * j / M + (r > 300 ? (r / 900) * 120 * Math.max(0, n(x / 1400, z / 1400) * .7 + .3) : 0) + 4 * n(x / 120, z / 120);
    pos.push(x, h, z);
  }
  for (let j = 0; j < M - 1; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */`varying vec3 vW; ${atm.SKY}
      void main(){ vec3 v = vW - cameraPosition; float d = length(v); vec3 rd = v / d;
        vec3 hz = skyColor(normalize(vec3(rd.x, .02, rd.z)));
        float haze = 1. - exp(-d / 1900.);
        vec3 c = mix(vec3(.05, .045, .05), hz, clamp(haze * .95, 0., 1.));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; return o;
}

function branches(R) {
  const parts = [], wood = [.25, .18, .12], leaf = [.32, .38, .2];
  const col = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; };
  for (let b = 0; b < 5; b++) {
    const a = b * 1.3 + R(), tilt = .2 + R() * .3, L = .45 + R() * .3;
    const dir = new THREE.Vector3(Math.sin(a) * tilt, 1, Math.cos(a) * tilt).normalize();
    const stem = new THREE.CylinderGeometry(.003, .005, L, 4).translate(0, L / 2, 0);
    stem.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
    parts.push(col(stem, wood));
    for (let k = 0; k < 9; k++) {
      const t = .3 + k / 9 * .7, p = dir.clone().multiplyScalar(L * t);
      const lf = new THREE.PlaneGeometry(.028, .05).translate(0, .025, 0).rotateZ((k % 2 ? 1 : -1) * (.8 + R() * .4)).rotateY(R() * TAU).translate(p.x, p.y, p.z);
      parts.push(col(lf, leaf));
    }
  }
  const m = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide }));
  m.castShadow = true; return m;
}

function decorate(group, R, x, y, z, w, std, onTop = false) {
  const n = onTop ? 2 : 2 + (R() * 2 | 0);
  for (let i = 0; i < n; i++) {
    const px = x + (onTop ? 0 : (R() - .5) * (w - .25)), pz = onTop ? z + (i - .5) * .5 : z;
    const k = R();
    if (k < .4 && !onTop) { const c = [0xd2c3ad, 0x6d4b33, 0x2f3a3f, 0xa8826a][(R() * 4) | 0]; for (let b = 0; b < 4 + (R() * 5 | 0); b++) { const m = new THREE.Mesh(new THREE.BoxGeometry(.03 + R() * .02, .2 + R() * .1, .17), std({ color: c, roughness: .8 })); m.position.set(px + b * .045, y + .12, pz); m.castShadow = true; group.add(m); } }
    else { const h = .12 + R() * .2, m = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [.05, 0], [.07, h * .4], [.04, h * .85], [.03, h]].map(([a, b]) => new THREE.Vector2(a, b)), 24), std({ color: [0xe9e1d6, 0x2b2522, 0x9c6b4a, 0xc9b39a][(R() * 4) | 0], roughness: .45 })); m.position.set(px, y, pz); m.castShadow = true; group.add(m); }
  }
}

function books(group, R, x, y, z, len, std) {
  const cols = [0xd8cdb8, 0x8c6b50, 0x2f3b42, 0xb59a7a, 0x5a3f30, 0xe9e2d6, 0x6f7a6d, 0x9b5a3c];
  let p = z - len / 2 + .05;
  const dummy = new THREE.Object3D(), list = [];
  while (p < z + len / 2 - .05) {
    if (R() < .12) { p += .12 + R() * .25; continue; }
    const t = .025 + R() * .03, h = .2 + R() * .12;
    list.push([p + t / 2, h, t, cols[(R() * cols.length) | 0], (R() < .08 ? .25 : 0)]); p += t + .002;
  }
  const geo = new THREE.BoxGeometry(1, 1, 1), m = new THREE.InstancedMesh(geo, std({ roughness: .8 }), list.length), c = new THREE.Color();
  list.forEach(([pz, h, t, col, lean], i) => { dummy.position.set(x - .03, y + h / 2, pz); dummy.rotation.set(lean, 0, 0); dummy.scale.set(.22, h, t); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, c.set(col)); });
  m.castShadow = m.receiveShadow = true; group.add(m);
}

function tableLamp(std) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [.08, 0], [.11, .1], [.1, .22], [.04, .3], [.015, .36]].map(([a, b]) => new THREE.Vector2(a, b)), 32), std({ color: 0x1e2226, roughness: .25, metalness: .1 }));
  const shade = new THREE.Mesh(new THREE.SphereGeometry(.17, 32, 16), new THREE.MeshStandardMaterial({ color: 0xfff1de, emissive: 0xffc98a, emissiveIntensity: 1.6, roughness: .9 }));
  shade.position.y = .5; shade.scale.y = .85; base.castShadow = true;
  g.add(base, shade); return g;
}

function bigPlant(R, std) {
  const g = new THREE.Group(), tex = leafTex();
  const pot = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [.22, 0], [.27, .1], [.28, .45], [.26, .5]].map(([a, b]) => new THREE.Vector2(a, b)), 40), std({ color: 0xeae4da, roughness: .6 }));
  pot.castShadow = pot.receiveShadow = true; g.add(pot);
  const lm = new THREE.MeshStandardMaterial({ map: tex, alphaTest: .5, side: THREE.DoubleSide, roughness: .55 });
  const stemM = std({ color: 0x3d5a2a, roughness: .7 });
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4 + R() * .5, tilt = .25 + R() * .5, L = .7 + R() * .8;
    const top = new THREE.Vector3(Math.sin(a) * tilt * L, .45 + L, Math.cos(a) * tilt * L);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, .45, 0), new THREE.Vector3(top.x * .3, .45 + L * .7, top.z * .3), top);
    const st = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, .008, 5), stemM); st.castShadow = true; g.add(st);
    const lg = new THREE.PlaneGeometry(.46, .85, 4, 6), p = lg.attributes.position;
    for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k); p.setZ(k, -Math.abs(x) * .35 + Math.sin((y + .31) * 2.5) * .06); }
    lg.translate(0, .4, 0); lg.computeVertexNormals();
    const leaf = new THREE.Mesh(lg, lm); leaf.position.copy(top);
    leaf.lookAt(top.clone().add(new THREE.Vector3(Math.sin(a), .3, Math.cos(a)))); leaf.rotateX(-Math.PI / 2 + .6); leaf.castShadow = true; g.add(leaf);
  }
  return g;
}

// fire: layered flame sheets driven by noise
function flames(env) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: env.time },
    vertexShader: "varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: /* glsl */`uniform float uTime; varying vec2 vU;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec2 u = vU; float t = uTime;
        float f = n(vec2(u.x * 6., u.y * 3. - t * 2.2)) * .6 + n(vec2(u.x * 13., u.y * 6. - t * 3.7)) * .4;
        float shape = (1. - u.y) * (1. - pow(abs(u.x - .5) * 2., 2.)) ;
        float fl = smoothstep(.25, .75, f * shape * 1.6 - u.y * .3);
        vec3 c = mix(vec3(1., .25, .03), vec3(1., .78, .35), fl);
        gl_FragColor = vec4(c * fl * 2.2, 1.);
      }`,
  });
  const g = new THREE.Group();
  [[0, .9, .5], [.18, .7, .42], [-.2, .65, .38]].forEach(([x, w, h], i) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, h / 2, -.02 - i * .03); g.add(p); });
  const logM = new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: 0xff5010, emissiveIntensity: .35, roughness: 1 });
  [[-.2, .1], [.2, -.1]].forEach(([x, a]) => { const l = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, .7, 10), logM); l.rotation.set(0, a, Math.PI / 2); l.position.set(x * .5, .05, -.02); g.add(l); });
  return g;
}

// volumes of light coming through the panes, faint, with drifting brighter strands
function sunBeams(panes, WY, sunDir, env) {
  const L = sunDir.clone().negate(), len = 11, g = new THREE.Group();
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: env.time, uL: { value: L } },
    vertexShader: "attribute float aT; varying float vT; varying vec3 vW; void main(){ vT = aT; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */`uniform float uTime; uniform vec3 uL; varying float vT; varying vec3 vW;
      void main(){
        vec3 V = normalize(vW - cameraPosition);
        float look = .35 + 2.2 * pow(max(dot(V, -uL), 0.), 6.) + .4 * pow(max(dot(V, uL), 0.), 4.);
        float strands = .7 + .3 * sin(vW.x * 9. + vW.y * 4. + uTime * .3) * sin(vW.y * 6. - uTime * .2);
        float a = (1. - vT) * smoothstep(0., .06, vT) * .06 * look * strands;
        if (vW.y < 0.) discard;
        a *= 1. - smoothstep(2.3, 2.9, vW.y);
        gl_FragColor = vec4(vec3(1., .72, .45) * a, 1.);
      }`,
  });
  panes.forEach((p) => {
    // the pane's rectangle swept along the light
    const c = [[p.x0, .05], [p.x1, .05], [p.x1, WY - .05], [p.x0, WY - .05]].map(([x, y]) => new THREE.Vector3(x, y, 5.0));
    const pos = [], tt = [], idx = [];
    c.forEach((v, i) => { const w = v.clone().addScaledVector(L, len); pos.push(v.x, v.y, v.z, w.x, w.y, w.z); tt.push(0, 1); });
    for (let i = 0; i < 4; i++) { const a = i * 2, b = ((i + 1) % 4) * 2; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("aT", new THREE.Float32BufferAttribute(tt, 1)); geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, m); mesh.renderOrder = 20; mesh.frustumCulled = false; g.add(mesh);
  });
  return g;
}
