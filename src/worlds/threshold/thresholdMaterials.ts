import * as THREE from 'three';
import type { ThresholdSharedUniforms } from './thresholdController';

const METAL_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uPassage;
uniform float uShock;
uniform float uRipple;
uniform vec3 uShockOrigin;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vLocal;

void main() {
  vec3 p = position;
  vec4 worldBase = modelMatrix * vec4(p, 1.0);
  float dCenter = length(worldBase.xyz - uShockOrigin);
  float shockWave = sin(dCenter * 1.7 - uTime * 9.0) * exp(-dCenter * 0.08) * uShock * uRipple;
  p += normal * (shockWave * 0.16 + uPassage * uRipple * 0.07 * sin(p.x * 3.0 + p.y * 2.0 - uTime * 4.0));

  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorldPos = world.xyz;
  vLocal = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const STUDIO_ENV_GLSL = /* glsl */ `
vec3 studioEnv(vec3 r) {
  float up = clamp(r.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 env = mix(vec3(0.004, 0.005, 0.007), vec3(0.026, 0.024, 0.021), pow(up, 2.2));
  // Narrow overhead warm softbox strip
  float softbox = smoothstep(0.9, 0.985, r.y) * smoothstep(0.08, 0.42, abs(r.x));
  env += vec3(1.0, 0.93, 0.82) * softbox * 1.25;
  // Crisp champagne horizon hairline band (narrow so slabs stay obsidian, not tan)
  float band = exp(-pow((r.y - 0.18) * 34.0, 2.0));
  env += vec3(0.92, 0.74, 0.45) * band * 0.36;
  // Restrained cool counter-strip for metallic depth
  float cool = exp(-pow((r.x + 0.68) * 18.0, 2.0)) * smoothstep(-0.3, 0.55, r.y);
  env += vec3(0.55, 0.63, 0.72) * cool * 0.18;
  // Vertical architectural light seam reflection
  float seam = exp(-pow((r.x - 0.42) * 42.0, 2.0)) * smoothstep(0.9, 0.1, abs(r.y));
  env += vec3(0.95, 0.86, 0.68) * seam * 0.28;
  return env;
}
`;

const METAL_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uIntro;
uniform float uLight;
uniform float uApproach;
uniform float uPassage;
uniform float uRoughness;
uniform float uMetal;
uniform float uRevealOrder;
uniform float uGlow;
uniform vec3 uBase;
uniform vec3 uEdge;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vLocal;

${STUDIO_ENV_GLSL}

float blinnSpec(vec3 n, vec3 v, vec3 l, float shininess) {
  vec3 h = normalize(v + l);
  return pow(max(dot(n, h), 0.0), shininess);
}

void main() {
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  vec3 viewVec = cameraPosition - vWorldPos;
  float viewDist = length(viewVec);
  vec3 v = viewVec / max(viewDist, 0.001);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = pow(1.0 - ndv, 3.4);

  // Reveal envelope staggered by layer order, with approach unwrapping outer layers.
  float start = uRevealOrder * 0.2;
  float introR = smoothstep(start, start + 0.38, uIntro);
  float approachR = smoothstep(0.08, 0.8, uApproach) * 0.95 * step(2.4, uRevealOrder);
  float reveal = clamp(max(introR, approachR * step(0.4, introR) + introR * 0.6), 0.0, 1.0);

  vec3 r = reflect(-v, n);
  vec3 env = studioEnv(r);
  float shininess = mix(190.0, 26.0, uRoughness);
  vec3 lKey = normalize(vec3(0.42, 0.8, 0.46));
  vec3 lRim = normalize(vec3(-0.78, 0.36, -0.52));
  vec3 lUnder = normalize(vec3(0.1, -0.85, 0.35));

  float specKey = blinnSpec(n, v, lKey, shininess);
  float specRim = blinnSpec(n, v, lRim, shininess * 0.65);
  float specUnder = blinnSpec(n, v, lUnder, 34.0);
  float dif = max(dot(n, lKey), 0.0) * 0.55 + max(dot(n, lRim), 0.0) * 0.3 + 0.12;

  float lightGain = 0.05 + 0.95 * uLight + 0.12 * uPassage;
  vec3 diffusePart = uBase * dif * (1.0 - uMetal * 0.8);
  vec3 specColor = mix(vec3(0.75, 0.72, 0.66), uEdge, 0.62);
  vec3 col = diffusePart * lightGain + env * uMetal * (0.14 + 0.86 * lightGain) * (0.25 + uMetal * 0.5);
  col += specColor * (specKey * 0.85 + specRim * 0.65 + specUnder * 0.12) * (0.12 + 0.88 * uLight);
  col += uEdge * fresnel * (0.07 + 0.3 * uLight + 0.12 * uPassage);

  // Ignition frontier sweeping through emerging surfaces.
  float frontier = exp(-pow((introR - 0.42) * 7.5, 2.0)) * (1.0 - step(0.999, introR));
  col += uEdge * frontier * 0.35 * uGlow;

  // Fine graphite grain so surfaces read as machined matter, not plastic.
  float grain = fract(sin(dot(floor(vWorldPos * 48.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  col *= 0.94 + grain * 0.12;
  col *= uGlow * (0.03 + 0.97 * reveal);

  // Fade deep background structures into obsidian space.
  float fogF = smoothstep(24.0, 108.0, viewDist);
  vec3 spaceCol = vec3(0.0018, 0.0022, 0.0032);
  col = mix(col, spaceCol, fogF);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createArchitecturalMaterial(
  shared: ThresholdSharedUniforms,
  options: {
    base?: string;
    edge?: string;
    roughness?: number;
    metalness?: number;
    revealOrder?: number;
    glow?: number;
    ripple?: number;
    side?: THREE.Side;
  } = {},
): THREE.ShaderMaterial {
  const {
    base = '#15181e',
    edge = '#d2b887',
    roughness = 0.28,
    metalness = 0.9,
    revealOrder = 1,
    glow = 1,
    ripple = 0.5,
    side = THREE.FrontSide,
  } = options;
  return new THREE.ShaderMaterial({
    vertexShader: METAL_VERTEX,
    fragmentShader: METAL_FRAGMENT,
    side,
    uniforms: {
      uTime: shared.uTime,
      uIntro: shared.uIntro,
      uLight: shared.uLight,
      uApproach: shared.uApproach,
      uPassage: shared.uPassage,
      uShock: shared.uShock,
      uShockOrigin: shared.uShockOrigin,
      uRipple: { value: ripple },
      uRoughness: { value: roughness },
      uMetal: { value: metalness },
      uRevealOrder: { value: revealOrder },
      uGlow: { value: glow },
      uBase: { value: new THREE.Color(base) },
      uEdge: { value: new THREE.Color(edge) },
    },
  });
}

const STRIP_VERTEX = /* glsl */ `
varying vec3 vLocal;
void main() {
  vLocal = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const STRIP_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uIntro;
uniform float uLight;
uniform float uApproach;
uniform float uPassage;
uniform float uRevealOrder;
uniform float uIntensity;
uniform float uSeed;
uniform float uFadeAlong;
uniform vec3 uColor;
varying vec3 vLocal;
void main() {
  float start = uRevealOrder * 0.2;
  float reveal = smoothstep(start, start + 0.38, uIntro);
  float breathe = 0.86 + 0.14 * sin(uTime * 0.9 + uSeed * 5.0);
  float axial = mix(1.0, pow(clamp(1.0 - vLocal.y, 0.0, 1.0), 1.7), uFadeAlong);
  float gain = uIntensity * (0.03 + 0.97 * reveal) * (0.38 + 0.62 * uLight + 0.45 * uApproach + 0.5 * uPassage) * breathe * axial;
  gl_FragColor = vec4(uColor * gain, 1.0);
}
`;

export function createLightStripMaterial(
  shared: ThresholdSharedUniforms,
  options: { color?: string; intensity?: number; revealOrder?: number; seed?: number; fadeAlong?: boolean } = {},
): THREE.ShaderMaterial {
  const { color = '#d9be86', intensity = 1.3, revealOrder = 1, seed = 0, fadeAlong = false } = options;
  return new THREE.ShaderMaterial({
    vertexShader: STRIP_VERTEX,
    fragmentShader: STRIP_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: shared.uTime,
      uIntro: shared.uIntro,
      uLight: shared.uLight,
      uApproach: shared.uApproach,
      uPassage: shared.uPassage,
      uRevealOrder: { value: revealOrder },
      uIntensity: { value: intensity },
      uSeed: { value: seed },
      uFadeAlong: { value: fadeAlong ? 1 : 0 },
      uColor: { value: new THREE.Color(color) },
    },
  });
}

/** Collect geometries/materials created in a component and dispose once on unmount. */
export function disposeList<T extends { dispose: () => void }>(items: T[]): () => void {
  return () => {
    items.forEach((item) => item.dispose());
  };
}
