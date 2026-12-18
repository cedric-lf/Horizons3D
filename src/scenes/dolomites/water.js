import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { macroNoise } from "../../core/textures.js";
import { H, LAKE, WATER } from "./layout.js";

/** the emerald lake: a true mirror of the mountains, rippled by the wind, glinting in the low sun */
export function lake(env, atm) {
  const a = LAKE.a * 1.45, b = LAKE.b * 1.6;
  const geo = new THREE.PlaneGeometry(a * 2, b * 2, 64, 32);
  const rot = Math.atan2(LAKE.tz, LAKE.tx);
  // per-vertex water depth, for colour and transparency near the shore
  const p = geo.attributes.position, depth = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = -p.getY(i);   // plane is rotated onto the ground below
    const x = LAKE.c[0] + u * Math.cos(rot) - v * Math.sin(rot), z = LAKE.c[1] + u * Math.sin(rot) + v * Math.cos(rot);
    depth[i] = WATER - H(x, z, false);
  }
  geo.setAttribute("aDepth", new THREE.BufferAttribute(depth, 1));
  const size = env.mobile ? 512 : 1024;
  const shader = {
    name: "Lake",
    uniforms: {
      color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
      uTime: env.time, tMac: { value: macroNoise() }, uSun: { value: atm.sunDir }, uSunCol: { value: atm.sunColor }, uRefl: { value: 1 },
    },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix; attribute float aDepth;
      varying vec4 vUv; varying vec3 vW; varying float vDepth;
      void main(){ vUv = textureMatrix * vec4(position, 1.); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vDepth = aDepth; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 color; uniform sampler2D tDiffuse, tMac; uniform float uTime, uRefl; uniform vec3 uSun, uSunCol;
      varying vec4 vUv; varying vec3 vW; varying float vDepth;
      ${atm.SKY}
      float hgt(vec2 p){
        return texture2D(tMac, p * .045 + uTime * vec2(.006, .0025)).r * .6 + texture2D(tMac, p * .13 - uTime * vec2(.004, .009)).g * .3 + texture2D(tMac, p * .41 + uTime * vec2(.011, -.006)).b * .1;
      }
      void main(){
        vec2 p = vW.xz; float e = .12;
        float h0 = hgt(p); vec2 gr = vec2(hgt(p + vec2(e, 0.)) - h0, hgt(p + vec2(0., e)) - h0) / e;
        vec3 V = normalize(cameraPosition - vW), N = normalize(vec3(-gr.x * .35, 1., -gr.y * .35));
        float fres = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
        vec4 uvp = vUv; uvp.xy += N.xz * .06 * vUv.w;
        vec3 refl = uRefl > .5 ? texture2DProj(tDiffuse, uvp).rgb : skyColor(reflect(-V, N));
        vec3 body = mix(vec3(.025, .15, .12), vec3(.003, .04, .045), smoothstep(.2, 2.6, vDepth));
        vec3 col = mix(body, refl, fres);
        vec3 Hh = normalize(uSun + V); col += uSunCol * pow(max(dot(N, Hh), 0.), 700.) * 30.;
        float alpha = max(mix(.3, 1., smoothstep(0., 1.4, vDepth)), fres);
        alpha *= smoothstep(-.02, .06, vDepth);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  const water = new Reflector(geo, { textureWidth: size, textureHeight: size, clipBias: .003, shader, multisample: 0 });
  water.rotation.set(-Math.PI / 2, 0, -rot); water.position.set(LAKE.c[0], WATER, LAKE.c[1]);
  water.material.transparent = true; water.material.depthWrite = false; water.renderOrder = 5;
  // the reflection ignores grass, flowers, small stones and the interface (layer 1)
  const getCam = water.getReflectionCamera.bind(water);
  water.getReflectionCamera = (cam) => { const c = getCam(cam); c.layers.set(0); return c; };
  const update = water.onBeforeRender;
  return {
    object: water,
    setLive(on) { water.onBeforeRender = on ? update : () => {}; water.material.uniforms.uRefl.value = on ? 1 : 0; },
  };
}
