import * as THREE from "three";
import { EYE, dirFromUV } from "../core/util.js";
import { buildWorldUI, stencilSetter } from "../core/worldUI.js";

/**
 * A destination shown as its 360° photo, at full resolution and without any reconstruction:
 * the fallback until it gets its own 3D scene.
 */
export async function buildPhotoWorld(dest) {
  const scene = new THREE.Scene();
  const tex = await new THREE.TextureLoader().loadAsync(dest.photo);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  const R = 500, geo = new THREE.SphereGeometry(R, 128, 64);
  geo.scale(-1, 1, 1);
  // align: u = dest.u0 straight ahead (-Z)
  const sphere = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, depthWrite: false, fog: false }));
  sphere.rotation.y = (dest.u0 - .75) * Math.PI * 2;
  sphere.position.y = EYE; sphere.renderOrder = -10;
  scene.add(sphere);
  // average colour, for the glow the window casts in the room
  const c = document.createElement("canvas"); c.width = c.height = 8; const g = c.getContext("2d"); g.drawImage(tex.image, 0, 0, 8, 8);
  const d = g.getImageData(0, 0, 8, 8).data; const avg = [0, 0, 0]; for (let i = 0; i < 64; i++) for (let k = 0; k < 3; k++) avg[k] += d[i * 4 + k] / 255 / 64;
  const P = (u, v, r = 40) => dirFromUV(u - dest.u0 + .5, v).multiplyScalar(r).add(new THREE.Vector3(0, EYE, 0));
  const ui = buildWorldUI(scene, dest, {
    anchor: (o) => P(o.at[0], o.at[1]),
    path: (o) => o.path.map(([u, v], i, a) => P(u, v, 14 + 26 * i / (a.length - 1))),
  });
  ui.exit.position.y = 0;
  return { scene, ...ui, avg, setFull() {}, update() {}, setStencil: stencilSetter(scene), sphere };
}
