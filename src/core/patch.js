import * as THREE from "three";

/**
 * Small helper to extend three.js lit materials without rewriting them.
 * Adds world position / normal varyings, optional sun-visibility (terrain shade on far objects),
 * custom vertex motion, custom albedo, and two-sided normals that do not flip.
 */
export function patch(mat, o = {}) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, o.uniforms || {});
    if (o.vis) Object.assign(sh.uniforms, { tVis: o.vis.tex, uVisBox: o.vis.box });
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace("#include <common>", `#include <common>
      varying vec3 vW; varying vec3 vWN;
      ${o.vertexPars || ""}`);
    if (o.normal) v = v.replace("#include <beginnormal_vertex>", o.normal);
    if (o.begin) v = v.replace("#include <begin_vertex>", o.begin);
    if (o.vertex) v = v.replace("#include <begin_vertex>", `#include <begin_vertex>
      ${o.vertex}`);
    v = v.replace("#include <project_vertex>", `#include <project_vertex>
      { vec4 wp = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        vW = (modelMatrix * wp).xyz;
        vec3 wn = objectNormal;
        #ifdef USE_INSTANCING
          wn = mat3(instanceMatrix) * wn;
        #endif
        vWN = normalize(mat3(modelMatrix) * wn); }`);
    f = f.replace("#include <common>", `#include <common>
      varying vec3 vW; varying vec3 vWN;
      ${o.vis ? "uniform sampler2D tVis; uniform vec4 uVisBox;" : ""}
      ${o.fragmentPars || ""}`);
    if (o.albedo) f = f.replace("#include <color_fragment>", `#include <color_fragment>
      ${o.albedo}`);
    if (o.rough) f = f.replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      ${o.rough}`);
    if (o.noFlip) f = f.replace(/normal \*= faceDirection;/g, "").replace(/nonPerturbedNormal \*= faceDirection;/g, "");
    if (o.bump) f = f.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      ${o.bump}`);
    if (o.vis) f = f.replace("#include <lights_fragment_begin>", `#include <lights_fragment_begin>
      { vec2 vu = (vW.xz - uVisBox.xy) / uVisBox.zw; float sv = texture2D(tVis, vu).r;
        reflectedLight.directDiffuse *= sv; reflectedLight.directSpecular *= sv; }`);
    if (o.light) f = f.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      ${o.light}`);
    if (o.end) f = f.replace("#include <fog_fragment>", `${o.end}
      #include <fog_fragment>`);
    sh.vertexShader = v; sh.fragmentShader = f;
    if (o.onShader) o.onShader(sh);
  };
  const key = o.key || THREE.MathUtils.generateUUID();
  mat.customProgramCacheKey = () => key;
  return mat;
}
