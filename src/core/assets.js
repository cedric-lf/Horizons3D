import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

// Photographic resources (CC0, Poly Haven and ambientCG), loaded when a scene has them.
// If anything fails to load, the scene falls back to its painted materials.

const texLoader = new THREE.TextureLoader();
const tex = (url, srgb) => texLoader.loadAsync(url).then((t) => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
});

/** a material set: { map, normalMap, roughnessMap } */
export async function textureSet(base) {
  const [map, normalMap, roughnessMap] = await Promise.all([tex(`${base}/color.jpg`, true), tex(`${base}/normal.jpg`, false), tex(`${base}/rough.jpg`, false)]);
  return { map, normalMap, roughnessMap };
}
/** the same set with every map repeated */
export function repeatSet(set, u, v = u) {
  const out = {};
  for (const k in set) { const t = set[k].clone(); t.repeat.set(u, v); t.needsUpdate = true; out[k] = t; }
  return out;
}
export async function model(url) { return (await new GLTFLoader().loadAsync(url)).scene; }
export async function hdr(url) { const t = await new HDRLoader().loadAsync(url); t.mapping = THREE.EquirectangularReflectionMapping; return t; }

/** load a dictionary of { key: promise }, tolerating failures */
export async function loadAll(jobs) {
  const keys = Object.keys(jobs), res = await Promise.allSettled(keys.map((k) => jobs[k]));
  const out = {}; let ok = true;
  res.forEach((r, i) => { if (r.status === "fulfilled") out[keys[i]] = r.value; else { ok = false; console.warn("asset failed", keys[i], r.reason); } });
  return { ...out, ok };
}
