'use client';

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

/**
 * Fractal Worlds signature engine, shared across the universe.
 *
 * Runs the exact orbit-trap Mandelbox raymarch (box fold + sphere fold, scale
 * 2.65, 4 iterations, midnight / blue / amethyst / silver palette) from Fractal
 * Worlds into a low-res render target (NearestFilter upscaling), which keeps the
 * crisp low-DPR star-cluster stipple grain without touching global canvas DPR.
 *
 * Performance safeguards:
 * - Offscreen pass renders at 0.38-0.54x resolution on alternate frames only,
 *   while the hero geometry renders at full native frame rate.
 * - Bounding-sphere rejection skips 4-iteration DE work far from clusters.
 * - Normals/AO evaluate only the hit cluster (4-tap tetrahedral normal, 2 AO taps).
 */

const C1 = [5.4, 2.4, -2.5] as const;
const C2 = [-5.6, -1.8, -3.5] as const;

const CORE_GLSL = /* glsl */ `
uniform float uTime;
uniform float uScale;
uniform float uFold;
uniform float uMulti;

float gTrap = 0.0;
float gBoxId = 0.0;

mat2 mbRot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float mbBoxLocal(vec3 q) {
  vec3 z = q;
  float dr = 1.0;
  float trap = 1e10;
  for (int i = 0; i < 4; i++) {
    z = clamp(z, -1.0, 1.0) * 2.0 - z;
    float r2 = dot(z, z);
    if (r2 < 0.25) {
      z *= 4.0;
      dr *= 4.0;
    } else if (r2 < 1.0) {
      z /= r2;
      dr /= r2;
    }
    z = z * uScale + q;
    dr = dr * abs(uScale) + 1.0;
    trap = min(trap, length(z));
  }
  gTrap = trap;
  return length(z) / abs(dr);
}

float mbSphereDE(vec3 p, vec3 c) {
  float sd = length(p - c) - 5.5;
  if (sd > 2.0) return sd + 0.02;
  return mbBoxLocal(p - c);
}

float mbMandelbox(vec3 p) {
  if (uMulti < 0.5) {
    gBoxId = 0.0;
    return mbBoxLocal(p);
  }
  float d1 = length(p) - 5.5;
  float d2 = length(p - vec3(${C1.join(', ')})) - 5.5;
  float d3 = length(p - vec3(${C2.join(', ')})) - 5.5;

  // Nearest sphere gives a safe conservative lower bound when all are far.
  float minSphere = min(d1, min(d2, d3));
  if (minSphere > 2.0) {
    return minSphere + 0.02;
  }

  float f1 = mbSphereDE(p, vec3(0.0));
  float f2 = mbSphereDE(p, vec3(${C1.join(', ')}));
  float f3 = mbSphereDE(p, vec3(${C2.join(', ')}));
  float fmin = min(f1, min(f2, f3));
  return fmin;
}

vec3 mbNormalSingle(vec3 localP) {
  vec2 k = vec2(1.0, -1.0) * 0.0018;
  return normalize(
    k.xyy * mbBoxLocal(localP + k.xyy) +
    k.yyx * mbBoxLocal(localP + k.yyx) +
    k.yxy * mbBoxLocal(localP + k.yxy) +
    k.xxx * mbBoxLocal(localP + k.xxx)
  );
}

float mbAOField(vec3 p, vec3 n) {
  float d1 = mbMandelbox(p + n * 0.06);
  float d2 = mbMandelbox(p + n * 0.22);
  return clamp(0.35 + (d1 + d2) * 4.5, 0.0, 1.0);
}

vec3 mbBackground(vec2 uv) {
  vec3 deep = vec3(0.004, 0.006, 0.016);
  vec3 bg = mix(deep, vec3(0.01, 0.012, 0.034), smoothstep(-1.0, 1.0, uv.y));
  bg += vec3(0.12, 0.12, 0.34) * exp(-length(uv * vec2(0.8, 1.0)) * 1.7) * 0.24;
  return bg;
}

vec3 mbShadeSingle(vec3 localP, vec3 p, vec3 rd, float t, float trap, float fold, float heat) {
  vec3 n = mbNormalSingle(localP);
  float ao = mbAOField(p, n);
  vec3 v = -rd;
  vec3 keyDir = normalize(vec3(0.55, 0.76, 0.45));
  vec3 fillDir = normalize(vec3(-0.68, -0.22, 0.66));
  float dif = clamp(dot(n, keyDir), 0.0, 1.0);
  float back = clamp(dot(n, fillDir), 0.0, 1.0);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.8);
  float specKey = pow(clamp(dot(reflect(-keyDir, n), v), 0.0, 1.0), 30.0);
  float specFill = pow(clamp(dot(reflect(-fillDir, n), v), 0.0, 1.0), 28.0);
  float trapMix = smoothstep(0.2, 2.1, trap);

  vec3 midnight = vec3(0.004, 0.008, 0.028);
  vec3 blue = vec3(0.022, 0.095, 0.85);
  vec3 amethyst = vec3(0.28, 0.03, 0.78);
  vec3 silver = vec3(0.86, 0.92, 1.0);
  vec3 irid = mix(blue, amethyst, 0.5 + 0.5 * sin(trap * 5.0 + (1.0 - ndv) * 4.0 + fold * 2.0));

  vec3 base = mix(midnight, blue * 0.62, trapMix);
  base = mix(base, amethyst * 0.62, (1.0 - trapMix) * 0.7);
  base *= (0.22 + 0.95 * pow(dif, 1.15)) * (0.32 + 0.68 * ao);
  base += amethyst * back * 0.65 * ao;
  base += irid * (0.12 + fres * 1.15) * ao;
  base += silver * (specKey * 1.3 + specFill * 0.5) * (0.25 + 0.75 * ao);
  base += mix(blue, silver, 0.4) * pow(max(0.0, 1.0 - trap * 1.6), 4.0) * 0.55;
  base += silver * heat * (0.16 + 0.14 * sin(p.y * 14.0 + p.x * 8.0 - uTime * 2.4)) * (0.3 + fres);

  vec3 cell = floor(p * 42.0);
  float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float star = smoothstep(0.955, 0.992, h);
  base += mix(blue * 1.6, silver * 1.35, step(0.3, fract(h * 13.7))) * star * (0.35 + 0.65 * ao);

  float fog = 1.0 - exp(-max(0.0, t - 4.0) * 0.085);
  vec3 mist = vec3(0.008, 0.016, 0.075);
  return mix(base, mist, fog * 0.85);
}

// Shade a hit at world position p, using local coordinates of the owning box.
vec3 mbShadeHit(vec3 p, vec3 rd, float t, float fold, float heat) {
  vec3 localP = p;
  if (uMulti > 0.5) {
    float l1 = length(p);
    float l2 = length(p - vec3(${C1.join(', ')}));
    float l3 = length(p - vec3(${C2.join(', ')}));
    if (l2 < l1 && l2 <= l3) localP = p - vec3(${C1.join(', ')});
    else if (l3 < l1) localP = p - vec3(${C2.join(', ')});
  }
  // Re-evaluate exact trap once for accurate hue on the hit point.
  mbBoxLocal(localP);
  float trap = gTrap;
  return mbShadeSingle(localP, p, rd, t, trap, fold, heat);
}
`;

const BACKDROP_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BACKDROP_RT_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uAspect;
uniform vec2 uOrbit;
uniform float uRoll;
uniform float uDepth;
uniform float uCamDist;
uniform float uFov;
uniform float uHeat;
uniform float uSteps;
${CORE_GLSL}

void main() {
  vec2 uv = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  vec3 ro = vec3(0.0, 0.0, uCamDist - uDepth * 1.06);
  vec3 rd = normalize(vec3(uv * uFov, -2.05));

  ro.xz *= mbRot(uOrbit.x);
  rd.xz *= mbRot(uOrbit.x);
  ro.yz *= mbRot(uOrbit.y);
  rd.yz *= mbRot(uOrbit.y);
  ro.xy *= mbRot(uRoll);
  rd.xy *= mbRot(uRoll);

  float t = 0.02;
  bool hit = false;
  for (int i = 0; i < 48; i++) {
    if (float(i) >= uSteps) break;
    vec3 p = ro + rd * t;
    float d = mbMandelbox(p);
    if (d < 0.0018 * t + 0.0004) {
      hit = true;
      break;
    }
    t += d * 0.76;
    if (t > 22.0) break;
  }

  vec3 bg = mbBackground(uv);
  vec3 col = bg;
  if (hit) {
    col = mbShadeHit(ro + rd * t, rd, t, uFold, uHeat);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const BACKDROP_DISPLAY_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tMap;
uniform float uAspect;
uniform float uExposure;
uniform float uCenterClear;
uniform float uCenterRadius;
uniform float uBottomFade;
uniform float uVignette;
uniform vec2 uCenter;
uniform vec2 uCenterScale;
uniform float uLinearOut;

void main() {
  vec3 col = texture2D(tMap, vUv).rgb;
  vec2 uv = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  vec2 d = (uv - uCenter) * uCenterScale;

  float r = length(d);
  float clearMask = smoothstep(uCenterRadius * 0.55, uCenterRadius * 1.35, r);
  col *= mix(1.0, clearMask, uCenterClear);

  float bot = smoothstep(-1.15, -0.15, uv.y);
  col *= mix(1.0, 0.12 + 0.88 * bot, uBottomFade);

  float vig = 1.0 - smoothstep(0.35, 1.65, length(uv * vec2(0.58, 0.86)));
  col *= mix(1.0, mix(0.24, 1.0, vig), uVignette);
  col = max(col * uExposure, vec3(0.0));
  if (uLinearOut > 0.5) {
    col = pow(col, vec3(2.2));
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export interface MandelboxMotion {
  orbitX?: number;
  orbitY?: number;
  roll?: number;
  depth?: number;
  camDist?: number;
  fov?: number;
  fold?: number;
  scale?: number;
  heat?: number;
  exposure?: number;
  multi?: number;
  centerClear?: number;
  centerRadius?: number;
  centerX?: number;
  centerY?: number;
  centerScaleX?: number;
  centerScaleY?: number;
  bottomFade?: number;
  vignette?: number;
}

export interface MandelboxBackdropProps {
  motion?: RefObject<MandelboxMotion>;
  resolutionScale?: number;
  steps?: number;
  iterations?: number;
  base?: MandelboxMotion;
}

export function MandelboxBackdrop({
  motion,
  resolutionScale,
  steps,
  base,
}: MandelboxBackdropProps) {
  const quality = useEffectiveQuality();
  const resolvedSteps = steps ?? (quality === 'low' ? 18 : quality === 'balanced' ? 23 : 28);
  const world = useUniverseStore((state) => state.displayedWorld);
  const composerActive =
    world === 'threshold' ||
    (quality !== 'low' && world !== 'fractal-worlds' && world !== 'hyperspace');
  const { size, gl } = useThree();
  const scaleFactor =
    resolutionScale ??
    (quality === 'low' ? 0.36 : quality === 'balanced' ? 0.46 : 0.54);
  // Re-raymarch the slow-moving backdrop on alternate frames (every 3rd on low).
  const refreshStride = quality === 'low' ? 3 : 2;
  const frameCounter = useRef(0);

  const rig = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
      type: THREE.UnsignedByteType,
      colorSpace: THREE.NoColorSpace,
    });

    const rtMaterial = new THREE.ShaderMaterial({
      vertexShader: BACKDROP_VERTEX,
      fragmentShader: BACKDROP_RT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uAspect: { value: 1.6 },
        uOrbit: { value: new THREE.Vector2(0.35, 0.15) },
        uRoll: { value: 0.15 },
        uDepth: { value: 0 },
        uCamDist: { value: 14.4 },
        uFov: { value: 0.95 },
        uFold: { value: 0 },
        uScale: { value: 2.65 },
        uMulti: { value: 1 },
        uHeat: { value: 0 },
        uSteps: { value: resolvedSteps },
      },
    });

    const rtScene = new THREE.Scene();
    const rtCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const rtGeo = new THREE.PlaneGeometry(2, 2);
    const rtQuad = new THREE.Mesh(rtGeo, rtMaterial);
    rtQuad.frustumCulled = false;
    rtScene.add(rtQuad);

    const displayMaterial = new THREE.ShaderMaterial({
      vertexShader: BACKDROP_VERTEX,
      fragmentShader: BACKDROP_DISPLAY_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      transparent: false,
      toneMapped: false,
      uniforms: {
        tMap: { value: rt.texture },
        uAspect: { value: 1.6 },
        uExposure: { value: 1 },
        uCenterClear: { value: 0 },
        uCenterRadius: { value: 1.2 },
        uBottomFade: { value: 0 },
        uVignette: { value: 1 },
        uCenter: { value: new THREE.Vector2(0, 0) },
        uCenterScale: { value: new THREE.Vector2(1, 1) },
        uLinearOut: { value: 0 },
      },
    });

    return { rt, rtMaterial, rtScene, rtCam, rtGeo, displayMaterial };
  }, [resolvedSteps]);

  useEffect(() => {
    const w = Math.max(2, Math.round(size.width * scaleFactor));
    const h = Math.max(2, Math.round(size.height * scaleFactor));
    rig.rt.setSize(w, h);
    const aspect = size.width / Math.max(1, size.height);
    rig.rtMaterial.uniforms.uAspect.value = aspect;
    rig.displayMaterial.uniforms.uAspect.value = aspect;
    // Force an immediate RT refresh after resize.
    frameCounter.current = 0;
  }, [size.width, size.height, scaleFactor, rig]);

  useEffect(
    () => () => {
      rig.rt.dispose();
      rig.rtMaterial.dispose();
      rig.rtGeo.dispose();
      rig.displayMaterial.dispose();
    },
    [rig],
  );

  useFrame((state) => {
    frameCounter.current += 1;
    const shouldRaymarch =
      frameCounter.current <= 2 || frameCounter.current % refreshStride === 0;

    const m = motion?.current;
    const get = <K extends keyof MandelboxMotion>(
      key: K,
      fallback: NonNullable<MandelboxMotion[K]>,
    ) => {
      const fromMotion = m?.[key];
      if (typeof fromMotion === 'number') return fromMotion;
      const fromBase = base?.[key];
      if (typeof fromBase === 'number') return fromBase;
      return fallback;
    };

    const dU = rig.displayMaterial.uniforms;
    dU.uExposure.value = get('exposure', 1);
    dU.uCenterClear.value = get('centerClear', 0);
    dU.uCenterRadius.value = get('centerRadius', 1.2);
    dU.uBottomFade.value = get('bottomFade', 0);
    dU.uVignette.value = get('vignette', 1);
    dU.uCenter.value.set(get('centerX', 0), get('centerY', 0));
    dU.uCenterScale.value.set(get('centerScaleX', 1), get('centerScaleY', 1));
    dU.uLinearOut.value = composerActive ? 1 : 0;

    if (!shouldRaymarch) return;

    const t = state.clock.elapsedTime;
    const rtU = rig.rtMaterial.uniforms;
    rtU.uTime.value = t;
    rtU.uOrbit.value.set(get('orbitX', 0.35), get('orbitY', 0.15));
    rtU.uRoll.value = get('roll', 0.12) + t * 0.018;
    rtU.uDepth.value = get('depth', 0);
    rtU.uCamDist.value = get('camDist', 14.4);
    rtU.uFov.value = get('fov', 0.95);
    rtU.uFold.value = get('fold', 0);
    rtU.uScale.value = get('scale', 2.65);
    rtU.uMulti.value = get('multi', 1);
    rtU.uHeat.value = get('heat', 0);

    const prevTarget = gl.getRenderTarget();
    gl.setRenderTarget(rig.rt);
    gl.render(rig.rtScene, rig.rtCam);
    gl.setRenderTarget(prevTarget);
  }, -10);

  return (
    <mesh renderOrder={-10000} frustumCulled={false} material={rig.displayMaterial}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

export function createMandelboxPatchMaterial(options?: {
  circle?: boolean;
  additive?: boolean;
  multi?: boolean;
  fov?: number;
  steps?: number;
  scale?: number;
  exposure?: number;
  edgeGlow?: number;
}): THREE.ShaderMaterial {
  const circle = options?.circle ?? true;
  const additive = options?.additive ?? true;
  const frag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec2 uOrbit;
uniform float uDepth;
uniform float uCamDist;
uniform float uFov;
uniform float uHeat;
uniform float uSteps;
uniform float uExposure;
uniform float uAlpha;
uniform float uSwirl;
uniform float uLinearOut;
${CORE_GLSL}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float angle = atan(p.y, p.x) + uSwirl;
  vec2 uv = vec2(cos(angle), sin(angle)) * r;

  vec3 ro = vec3(0.0, 0.0, uCamDist - uDepth);
  vec3 rd = normalize(vec3(uv * uFov, -2.05));
  ro.xz *= mbRot(uOrbit.x);
  rd.xz *= mbRot(uOrbit.x);
  ro.yz *= mbRot(uOrbit.y);
  rd.yz *= mbRot(uOrbit.y);

  float t = 0.02;
  bool hit = false;
  for (int i = 0; i < 48; i++) {
    if (float(i) >= uSteps) break;
    vec3 q = ro + rd * t;
    float d = mbMandelbox(q);
    if (d < 0.002 * t + 0.0005) {
      hit = true;
      break;
    }
    t += d * 0.76;
    if (t > 22.0) break;
  }

  vec3 col = mbBackground(uv * 0.6);
  if (hit) {
    col = mbShadeHit(ro + rd * t, rd, t, uFold, uHeat);
  }
  col *= uExposure;
  float mask = ${circle ? '1.0 - smoothstep(0.86, 1.0, r)' : 'smoothstep(1.0, 0.35, r) * 0.85 + 0.15'};
  float rim = exp(-abs(r - 0.92) * 26.0) * 0.16;
  col += vec3(0.08, 0.14, 0.55) * rim;
  col = max(col, vec3(0.0));
  if (uLinearOut > 0.5) {
    col = pow(col, vec3(2.2));
  }
  gl_FragColor = vec4(col, uAlpha * mask);
}
`;
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: options?.scale ?? 2.65 },
      uFold: { value: 0 },
      uMulti: { value: options?.multi ? 1 : 0 },
      uOrbit: { value: new THREE.Vector2(0.42, 0.2) },
      uDepth: { value: 0 },
      uCamDist: { value: 10.5 },
      uFov: { value: options?.fov ?? 1.15 },
      uHeat: { value: 0 },
      uSteps: { value: options?.steps ?? 26 },
      uExposure: { value: options?.exposure ?? 1.1 },
      uAlpha: { value: 1 },
      uSwirl: { value: 0 },
      uLinearOut: { value: 0 },
    },
  });
}
