import * as THREE from "three";
import { rng } from "../core/noise.js";

/**
 * Sun rays and lens ghosts when you look towards the sun.
 * `visible(origin, dir)` says how much of the sun is unobstructed from the eye (0..1).
 */
function burstTex() {
  const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d"), R = rng(17), m = 256;
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 90; i++) {
    const a = R() * Math.PI * 2, main = i < 8, L = (main ? .8 + R() * .2 : .25 + R() * .55) * m, w = main ? 2.6 : .8 + R() * 1.4;
    const gr = g.createLinearGradient(m, m, m + Math.cos(a) * L, m + Math.sin(a) * L);
    gr.addColorStop(0, `rgba(255,240,210,${main ? .55 : .3})`); gr.addColorStop(1, "rgba(255,200,140,0)");
    g.strokeStyle = gr; g.lineWidth = w; g.beginPath(); g.moveTo(m, m); g.lineTo(m + Math.cos(a) * L, m + Math.sin(a) * L); g.stroke();
  }
  const core = g.createRadialGradient(m, m, 0, m, m, m * .35);
  core.addColorStop(0, "rgba(255,250,235,1)"); core.addColorStop(.15, "rgba(255,230,190,.55)"); core.addColorStop(1, "rgba(255,180,110,0)");
  g.fillStyle = core; g.fillRect(0, 0, 512, 512);
  // a faint horizontal streak
  const st = g.createLinearGradient(0, m, 512, m); st.addColorStop(0, "rgba(255,190,130,0)"); st.addColorStop(.5, "rgba(255,220,180,.35)"); st.addColorStop(1, "rgba(255,190,130,0)");
  g.fillStyle = st; g.fillRect(0, m - 2, 512, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function ghostTex(ring) {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (ring) { gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(.75, "rgba(255,255,255,.08)"); gr.addColorStop(.9, "rgba(255,255,255,.5)"); gr.addColorStop(1, "rgba(255,255,255,0)"); }
  else { gr.addColorStop(0, "rgba(255,255,255,.55)"); gr.addColorStop(.7, "rgba(255,255,255,.3)"); gr.addColorStop(1, "rgba(255,255,255,0)"); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function sunFlare(sunDir, visible, { size = 1 } = {}) {
  const group = new THREE.Group();
  const mk = (map, col) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: col, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, opacity: 0 })); s.renderOrder = 90; s.layers.set(1); group.add(s); return s; };
  const burst = mk(burstTex(), 0xffffff);
  const ring = ghostTex(true), disc = ghostTex(false);
  const ghosts = [[.55, .5, ring, 0xffc89a], [1.35, .22, disc, 0x9fd0ff], [1.7, .38, ring, 0xb8ffcf], [2.15, .14, disc, 0xffb08a], [2.6, .6, ring, 0xffe0a0]].map(([t, s, tex, c]) => ({ t, s, sp: mk(tex, c) }));
  const D = 10, P = new THREE.Vector3(), F = new THREE.Vector3(), N = new THREE.Vector3();
  let vis = 0, k = 0;
  return {
    object: group,
    update(cam) {
      cam.getWorldPosition(P); cam.getWorldDirection(F);
      if ((k++ & 3) === 0) vis = visible(P, sunDir);
      const front = F.dot(sunDir);
      N.copy(P).addScaledVector(sunDir, 100).project(cam);
      const edge = Math.max(Math.abs(N.x), Math.abs(N.y));
      const a = front > 0 ? vis * (1 - THREE.MathUtils.smoothstep(edge, .1, 1.25)) : 0;
      burst.position.copy(P).addScaledVector(sunDir, D); burst.scale.setScalar(D * .55 * size * (.85 + .25 * a));
      burst.material.opacity = a * .95; burst.material.rotation = cam.rotation.y * .6;
      const look = THREE.MathUtils.smoothstep(front, .6, .98);
      ghosts.forEach((g) => {
        const gx = N.x * (1 - g.t), gy = N.y * (1 - g.t);
        g.sp.position.set(gx, gy, .5).unproject(cam).sub(P).normalize().multiplyScalar(D).add(P);
        g.sp.scale.setScalar(D * g.s * .25 * size); g.sp.material.opacity = a * look * .35;
      });
    },
  };
}
