import * as THREE from "three";
import { GLSL_NOISE } from "../core/util.js";

/**
 * Sky, clouds, sun and aerial perspective for an outdoor scene, all procedural.
 * The same sky function colours the sky dome, the haze on distant terrain and the image-based light,
 * so mountains melt into the horizon exactly where the sky meets them.
 */
const v3 = (c) => `vec3(${c.map((x) => x.toFixed(4)).join(",")})`;

export function skyGLSL(o) {
  return /* glsl */`
  const vec3 SUN_DIR = ${v3(o.sunDir.toArray())};
  const vec3 SKY_ZEN = ${v3(o.zenith)};
  const vec3 SKY_HA = ${v3(o.horizonAway)};
  const vec3 SKY_HS = ${v3(o.horizonSun)};
  const vec3 SKY_GLOW = ${v3(o.glow)};
  vec3 skyColor(vec3 d){
    float h = max(d.y, 0.), mu = dot(d, SUN_DIR);
    float side = pow(max(.5 + .5 * mu, 0.), 2.2);
    vec3 hor = mix(SKY_HA, SKY_HS, side);
    vec3 c = mix(hor, SKY_ZEN, smoothstep(0., 1., pow(h, .5)));
    c += SKY_GLOW * (pow(max(mu, 0.), 6.) * .45 + pow(max(mu, 0.), 48.) * 1.4) * (1. - .7 * h);
    return c;
  }`;
}

export function createAtmosphere(o) {
  const el = THREE.MathUtils.degToRad(o.sun.el), az = THREE.MathUtils.degToRad(o.sun.az);
  const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  const cfg = { ...o, sunDir };
  const SKY = skyGLSL(cfg);
  const time = o.time;

  // ---------- aerial perspective: replaces three.js fog for every lit material in the scene
  const hazeId = o.fog ? installFog(SKY, o.fog) : 0;

  // ---------- the sky dome, with slowly drifting sunset clouds
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthWrite: false, fog: false,
    uniforms: { uTime: time, uCloud: { value: o.clouds?.cover ?? .5 } },
    defines: o.env ? { ENV: 1 } : {},
    vertexShader: /* glsl */`varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = vec4(p.xy, p.w * .99999, p.w); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uCloud; varying vec3 vD;
      ${SKY}
      ${GLSL_NOISE}
      float fbm5(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= .5; } return s / .97; }
      void main(){
        vec3 d = normalize(vD);
        vec3 c = skyColor(d);
        float mu = dot(d, SUN_DIR);
        #ifdef ENV
          if (d.y < 0.) c = mix(c, ${v3(o.ground)}, smoothstep(0., .15, -d.y));
        #else
          c += ${v3(o.sunColor)} * 40. * smoothstep(.99994, .99997, mu);        // the sun disc
          if (d.y > .004) {
            float t = 1. / d.y;
            vec2 p = d.xz * t * .32 + vec2(uTime * .0035, uTime * .0012);
            vec2 q = d.xz * t * .9 * vec2(1., 3.) + vec2(uTime * .002, 0.);       // high streaks
            float n = fbm5(p), cov = 1. - uCloud;
            float dens = smoothstep(cov, cov + .16, n) * (.6 + .4 * fbm5(p * 3.3 + 7.));
            float n2 = fbm5(p + SUN_DIR.xz * .05);
            float shade = smoothstep(cov, cov + .25, n2);
            float side = .5 + .5 * mu;
            vec3 lit = mix(${v3(o.cloudAway)}, ${v3(o.cloudSun)}, side * side);
            vec3 dark = ${v3(o.cloudShade)};
            vec3 cc = mix(lit, dark, shade * .7);
            cc += ${v3(o.sunColor)} * pow(max(mu, 0.), 10.) * 2. * (1. - dens);     // silver lining
            float fade = smoothstep(.004, .09, d.y) * (1. - .35 * smoothstep(.3, 1., d.y));
            c = mix(c, cc, clamp(dens * fade * 1.1, 0., 1.));
            float st = smoothstep(.62, .86, fbm5(q)) * smoothstep(.02, .1, d.y) * (1. - smoothstep(.2, .6, d.y)) * .5;
            c = mix(c, mix(${v3(o.cloudAway)}, ${v3(o.cloudSun)}, side) * 1.1, st);
          }
          ${o.stars ? `{ vec3 q = d * 340.; vec3 cell = floor(q); vec3 f = fract(q) - .5;
            float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            float st = step(.985, h) * smoothstep(.12, 0., length(f)) * smoothstep(.08, .35, d.y);
            st *= .6 + .4 * sin(uTime * (1.5 + h * 4.) + h * 60.);
            c += vec3(1., .95, .85) * st * ${o.stars.toFixed(2)}; }` : ""}
          if (d.y < 0.) c = mix(c, ${v3(o.horizonAway)} * .8, smoothstep(0., .1, -d.y));
        #endif
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), skyMat);
  sky.scale.setScalar(15000); sky.renderOrder = -10; sky.frustumCulled = false;
  sky.onBeforeRender = (r, s, cam) => { sky.position.setFromMatrixPosition(cam.matrixWorld); sky.updateMatrixWorld(); };

  // ---------- sun light and its soft glare
  const sunColor = new THREE.Color(...o.sunColor);
  const glareTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d");
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, "rgba(255,250,235,1)"); gr.addColorStop(.06, "rgba(255,235,190,.9)"); gr.addColorStop(.2, "rgba(255,190,120,.28)"); gr.addColorStop(.5, "rgba(255,150,80,.07)"); gr.addColorStop(1, "rgba(255,140,60,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const glare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glareTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: .9 }));
  glare.position.copy(sunDir).multiplyScalar(14000); glare.scale.setScalar(14000 * (o.glare ?? .32)); glare.renderOrder = -5;

  return { sky, skyMat, glare, sunDir, sunColor, SKY, cfg, hazeId };
}

/** a short-lived scene to render the image-based light (sky + ground glow) */
export function envFromSky(renderer, o) {
  const s = new THREE.Scene();
  const a = createAtmosphere({ ...o, env: true });
  s.add(a.sky); a.sky.onBeforeRender = () => {}; a.sky.position.set(0, 0, 0); a.sky.scale.setScalar(100);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0, .1, 1000);
  pm.dispose();
  return rt.texture;
}

// Several outdoor scenes each have their own haze. All of them are compiled into the fog chunk;
// every material of a scene picks its own with the HAZE_SCENE define (see tagHaze).
const hazes = [];
function installFog(SKY, f) {
  const key = SKY + JSON.stringify(f);
  let id = hazes.findIndex((h) => h.key === key);
  if (id >= 0) return id + 1;
  hazes.push({ key, SKY, f }); id = hazes.length;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = /* glsl */`
    #ifdef USE_FOG
      varying vec3 vFogWorld;
    #endif`;
  C.fog_vertex = /* glsl */`
    #ifdef USE_FOG
      vec4 fogW = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        fogW = instanceMatrix * fogW;
      #endif
      vFogWorld = (modelMatrix * fogW).xyz;
    #endif`;
  const branch = (h) => /* glsl */`
      ${h.SKY}
      vec3 applyHaze(vec3 col, vec3 P){
        vec3 v = P - cameraPosition; float dist = length(v); vec3 rd = v / max(dist, 1e-4);
        float a = ${h.f.density.toExponential(4)}, b = ${h.f.falloff.toExponential(4)};
        float k = abs(rd.y * b) < 1e-5 ? dist : (1. - exp(-dist * rd.y * b)) / (rd.y * b);
        float amount = 1. - exp(-a * exp(-(cameraPosition.y - ${h.f.base.toFixed(1)}) * b) * k);
        amount = clamp(amount * ${h.f.max.toFixed(3)}, 0., 1.);
        vec3 hz = skyColor(normalize(vec3(rd.x, .03 + .15 * max(rd.y, 0.), rd.z)));
        return mix(col, hz, amount);
      }`;
  C.fog_pars_fragment = `
    #ifdef USE_FOG
      varying vec3 vFogWorld;
      #ifndef HAZE_SCENE
        #define HAZE_SCENE 1
      #endif
      ${hazes.map((h, k) => `${k ? "#elif" : "#if"} HAZE_SCENE == ${k + 1}\n${branch(h)}`).join("\n")}
      #endif
    #endif`;
  C.fog_fragment = /* glsl */`
    #ifdef USE_FOG
      gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vFogWorld);
    #endif`;
  return id;
}

/** give every material of a scene its haze */
export function tagHaze(scene, id) {
  scene.traverse((o) => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; ms.forEach((m) => { if (m.isShaderMaterial) return; m.defines = { ...(m.defines || {}), HAZE_SCENE: id }; m.needsUpdate = true; }); });
}
