'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { audioEngine } from '@/audio/AudioEngine';
import { useWorldCommand } from '@/lib/commands';
import { unlockFragment } from '@/lib/discovery';
import { NOISE_2D } from '@/three/glsl';
import {
  clamp,
  damp,
  easeOutCubic,
  seededRandom,
  useEntrance,
  usePrefersReducedMotion,
  useTelemetryReporter,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { useUniverseStore } from '@/state/universeStore';

/**
 * Temporal — "The Chronoscope".
 * A luminous astrolabe of frozen moments: a glowing glass strata hourglass
 * around a still core, an engraved obsidian dial beneath, five echo veils
 * receding behind it, and drifting chrono-dust. Time travel (`t`) cools the
 * light toward mist-teal in the past and warms it to champagne-gold in the
 * future; at −07:13 the past echo turns solid and a golden seam opens.
 */

const ECHO_COUNT = 5;
const ECHO_ARC = 0.52;
const ECHO_RADIUS = 4.5;

type StrataSpec = {
  radius: number;
  y: number;
  speed: number;
  base: number;
  bead: number;
  tiltX: number;
  opacity: number;
};

const STRATA: StrataSpec[] = [
  { radius: 3.62, y: 0.42, speed: 0.2, base: 0.3, bead: 0.4, tiltX: 0.05, opacity: 0.74 },
  { radius: 2.86, y: 0.98, speed: -0.3, base: 1.6, bead: 2.1, tiltX: -0.07, opacity: 0.82 },
  { radius: 2.02, y: 1.58, speed: 0.44, base: 2.8, bead: 4.2, tiltX: 0.09, opacity: 0.92 },
  { radius: 1.24, y: 2.22, speed: -0.62, base: 0.9, bead: 1.2, tiltX: -0.05, opacity: 1.0 },
  { radius: 1.68, y: 2.92, speed: 0.56, base: 2.2, bead: 3.4, tiltX: 0.08, opacity: 0.92 },
  { radius: 2.48, y: 3.68, speed: -0.4, base: 4.0, bead: 5.1, tiltX: -0.09, opacity: 0.82 },
  { radius: 3.16, y: 4.48, speed: 0.3, base: 1.1, bead: 0.7, tiltX: 0.06, opacity: 0.76 },
  { radius: 3.74, y: 5.26, speed: -0.22, base: 3.1, bead: 2.6, tiltX: -0.04, opacity: 0.66 },
];

const UV_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WORLD_VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FLOOR_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
uniform vec3 uTint;
uniform float uWarp;
uniform float uFreeze;
uniform float uSeam;
${NOISE_2D}

float ringLine(float r, float target, float w) {
  return 1.0 - smoothstep(w, w * 2.4, abs(r - target));
}

float tickBar(float coord, float halfW) {
  float f = fract(coord);
  float d = min(f, 1.0 - f);
  return 1.0 - smoothstep(halfW, halfW * 2.2, d);
}

void main() {
  vec2 p = vWorld.xz;
  float r = length(p);
  float ang = atan(p.y, p.x);
  vec3 col = vec3(0.006, 0.008, 0.013);

  // Faint pool of tinted light around the dial centre.
  col += uTint * exp(-r * 0.24) * (0.05 + 0.03 * uFreeze);

  // Engraved astrolabe rings.
  float lines = 0.0;
  lines += ringLine(r, 1.55, 0.017) * 0.85;
  lines += ringLine(r, 2.85, 0.014) * 0.55;
  lines += ringLine(r, 4.15, 0.019) * 0.95;
  lines += ringLine(r, 5.45, 0.013) * 0.45;
  lines += ringLine(r, 6.8, 0.017) * 0.5;
  lines += ringLine(r, 8.2, 0.013) * 0.3;

  // Chronometer ticks: 60 minute marks, 12 hour marks, 36 inner marks.
  float aNorm = ang / 6.2831853 + 0.5;
  float outerTicks = tickBar(aNorm * 60.0, 0.05) * smoothstep(4.14, 4.22, r) * smoothstep(4.5, 4.42, r);
  float majorTicks = tickBar(aNorm * 12.0, 0.022) * smoothstep(3.94, 4.02, r) * smoothstep(4.62, 4.54, r);
  float innerTicks = tickBar(aNorm * 36.0, 0.1) * smoothstep(1.55, 1.62, r) * smoothstep(1.82, 1.74, r);
  lines += outerTicks * 0.42 + majorTicks * 0.62 + innerTicks * 0.3;

  // Slow sweeping time hand (stops when frozen because uWarp stops).
  float sweep = fract((ang - uWarp * 0.2) / 6.2831853);
  float hand = exp(-(1.0 - sweep) * 26.0) + smoothstep(0.992, 1.0, sweep) * 0.7;
  float handZone = smoothstep(1.4, 1.8, r) * smoothstep(8.0, 5.8, r);

  float grain = fbm(p * 0.5 + vec2(0.0, uWarp * 0.025));
  float fade = smoothstep(17.0, 5.0, r);
  float lineBoost = 1.0 + 0.22 * uFreeze;

  col += uTint * lines * lineBoost * 0.46 * fade;
  col += uTint * hand * handZone * 0.085 * fade;
  col += vec3(0.026, 0.032, 0.042) * grain * 0.22 * fade;
  col += vec3(1.0, 0.86, 0.6) * uSeam * exp(-r * 1.05) * 0.14;

  gl_FragColor = vec4(col, 1.0);
}
`;

const STRATA_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uTint;
uniform float uExtent;
uniform float uRadius;
uniform float uBead;
uniform float uSeed;
uniform float uWarp;
uniform float uOpacity;
uniform float uFreeze;

void main() {
  vec2 p = (vUv - 0.5) * 2.0 * uExtent;
  float r = length(p);
  float ang = atan(p.y, p.x);
  float dr = r - uRadius;

  // Razor hairline, soft glass band and fine inner secondary line.
  float hair = exp(-dr * dr * 2600.0);
  float band = exp(-dr * dr * 42.0) * 0.5 + exp(-dr * dr * 6.0) * 0.12;
  float innerLine = exp(-pow((dr + 0.085) * 95.0, 2.0)) * 0.32;

  // 24 fine dial ticks riding the outer edge.
  float aNorm = ang / 6.2831853 + 0.5;
  float tf = fract(aNorm * 24.0);
  float tickD = min(tf, 1.0 - tf);
  float ticks = (1.0 - smoothstep(0.045, 0.1, tickD))
    * smoothstep(0.02, 0.05, dr) * smoothstep(0.2, 0.14, dr);

  // Glowing bead pointer with a comet trail, fixed in ring-local space.
  float d = mod(ang - uBead + 3.14159265, 6.2831853) - 3.14159265;
  float trail = d < 0.0 ? exp(d * 3.0) : 0.0;
  float bead = exp(-d * d * 520.0);
  float beadHalo = exp(-d * d * 32.0) * 0.5;
  float beadMask = exp(-dr * dr * 900.0);
  float beadGlow = (bead * 2.0 + beadHalo + trail * 0.5) * beadMask;

  float shimmer = 0.74 + 0.26 * sin(ang * 3.0 + uWarp * 1.4 + uSeed * 6.283);
  float edgeFade = smoothstep(uExtent, uExtent * 0.84, r);

  vec3 col = uTint * (hair * 1.25 + band * 0.55 * shimmer + innerLine + ticks * 0.75) * shimmer;
  col += mix(uTint, vec3(1.0, 0.95, 0.86), 0.7) * beadGlow * 1.7;
  col *= uOpacity * edgeFade * (1.0 + 0.15 * uFreeze);

  gl_FragColor = vec4(col, 1.0);
}
`;

const BEAM_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uTint;
uniform vec3 uCore;
uniform float uWarp;
uniform float uFreeze;
uniform float uSeam;

void main() {
  float x = (vUv.x - 0.5) * 2.0;
  float y = vUv.y;
  float core = exp(-x * x * 340.0);
  float sheath = exp(-abs(x) * 7.0) * 0.26;
  float xFade = smoothstep(1.0, 0.8, abs(x));
  float env = smoothstep(0.0, 0.09, y) * smoothstep(1.0, 0.85, y);
  float pulse = 0.74 + 0.26 * sin(y * 24.0 - uWarp * 2.4);
  vec3 col = mix(uTint, uCore, 0.78) * (core * 1.55 + sheath) * pulse;
  col *= 1.0 + 0.18 * uFreeze + uSeam * 0.35;
  gl_FragColor = vec4(col * env * xFade, 1.0);
}
`;

const ORB_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uTint;
uniform vec3 uCore;
uniform float uWarp;
uniform float uFreeze;
uniform float uSeam;

void main() {
  vec2 q = (vUv - 0.5) * 2.0;
  float r = length(q);
  float windowMask = smoothstep(1.0, 0.72, r);
  float core = exp(-r * r * 42.0) * 1.05;
  float halo = exp(-r * 4.2) * 0.2;
  float lens = exp(-pow((r - 0.34) * 26.0, 2.0)) * 0.62;
  float lensSoft = exp(-pow((r - 0.34) * 8.0, 2.0)) * 0.12;
  float pulse = 0.86 + 0.14 * sin(uWarp * 1.7);
  vec3 col = mix(uTint, uCore, clamp(exp(-r * r * 24.0) * 1.15, 0.0, 1.0));
  float intensity = core + halo + (lens + lensSoft) * pulse * (0.8 + 0.25 * uFreeze);
  gl_FragColor = vec4(col * intensity * windowMask * (1.0 + 0.25 * uSeam), 1.0);
}
`;

const ECHO_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uTint;
uniform vec3 uWarm;
uniform float uActive;
uniform float uSeam;
uniform float uSeed;
uniform float uWarp;

void main() {
  vec2 p = (vUv - 0.5) * vec2(1.35, 5.1);
  // Slender arched portal silhouette (capsule SDF).
  vec2 c = vec2(p.x, p.y - clamp(p.y, -1.95, 1.95));
  float d = length(c) - 0.52;
  float outline = 1.0 - smoothstep(0.0, 0.028, abs(d));
  float inside = 1.0 - smoothstep(-0.025, 0.025, d);
  float vFade = smoothstep(2.55, 2.15, abs(p.y));
  // Soft vertical sheen and an inner filament instead of a flat filled slab.
  float sheen = inside * exp(-p.x * p.x * 5.5) * 0.22;
  float filament = inside * exp(-p.x * p.x * 260.0) * 0.35;
  float strata = smoothstep(0.72, 1.0, sin(p.y * 10.0 + uSeed * 5.0 - uWarp * 0.9) * 0.5 + 0.5) * inside * 0.1;

  vec3 base = mix(uTint, uWarm, 0.2 + 0.45 * uActive);
  float lit = 0.15 + 0.85 * uActive;
  vec3 col = base * (
    outline * (1.05 + 0.55 * uActive)
    + sheen * (0.5 + 0.8 * uActive)
    + filament * (0.35 + 0.65 * uActive)
    + strata * (0.6 + 0.6 * uActive)
  );
  col *= lit * vFade;

  // When the fragment is recovered, the past echo turns solid champagne-gold.
  col += uWarm * (outline * 1.9 + filament * 1.4 + sheen * 1.6 + strata * 1.2) * uSeam * vFade;

  gl_FragColor = vec4(col, 1.0);
}
`;

const SEAM_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uSeam;
uniform float uWarp;

void main() {
  float x = (vUv.x - 0.5) * 2.0;
  float y = vUv.y;
  float razor = exp(-x * x * 300.0);
  float halo = exp(-abs(x) * 9.0) * 0.32;
  float xFade = smoothstep(1.0, 0.75, abs(x));
  float env = smoothstep(0.0, 0.08, y) * smoothstep(1.0, 0.82, y);
  float flicker = 0.88 + 0.12 * sin(uWarp * 3.0);
  vec3 col = vec3(1.0, 0.9, 0.68) * (razor * 1.6 + halo) * env * xFade * flicker;
  gl_FragColor = vec4(col * uSeam, 1.0);
}
`;

const DUST_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aRadius;
attribute float aAngle;
attribute float aHeight;
uniform float uWarp;
uniform float uPixelRatio;
varying float vSeed;
varying float vFade;

void main() {
  vSeed = aSeed;
  float speed = 0.32 + aSeed * 0.55;
  float ang = aAngle + uWarp * speed + aHeight * 0.42;
  float rad = aRadius + sin(uWarp * 0.55 + aSeed * 14.0) * 0.22;
  float y = mod(aHeight + uWarp * (0.1 + aSeed * 0.16), 6.6);
  vec3 p = vec3(cos(ang) * rad, y, sin(ang) * rad);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((1.5 + aSeed * 2.8) * uPixelRatio * (13.0 / max(4.0, -mv.z)), 1.0, 5.8);
  float edge = smoothstep(0.0, 0.35, y) * smoothstep(6.6, 5.7, y);
  vFade = edge * (0.55 + 0.45 * sin(uWarp * 0.9 + aSeed * 40.0));
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
varying float vFade;
uniform vec3 uTint;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  vec3 col = mix(uTint, vec3(0.98, 0.95, 0.88), smoothstep(0.55, 1.0, vSeed) * 0.55);
  gl_FragColor = vec4(col * 1.2, a * a * 0.82 * vFade);
}
`;

const STAR_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uWarp;
uniform float uPixelRatio;
varying float vSeed;

void main() {
  vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((0.9 + aSeed * 1.8) * uPixelRatio * (42.0 / max(8.0, -mv.z)), 0.9, 3.0);
}
`;

const STAR_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
uniform float uWarp;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  vec3 col = mix(vec3(0.58, 0.72, 0.78), vec3(0.95, 0.93, 0.88), smoothstep(0.25, 0.9, vSeed));
  float twinkle = 0.55 + 0.45 * sin(uWarp * 0.5 + vSeed * 40.0);
  gl_FragColor = vec4(col, a * a * 0.5 * twinkle);
}
`;

function formatTime(t: number): string {
  const total = Math.round(t * 433);
  const sign = total < 0 ? '−' : total > 0 ? '+' : '';
  const abs = Math.abs(total);
  const minutes = Math.floor(abs / 60);
  const seconds = abs % 60;
  return `${sign}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function TemporalScene() {
  const input = useWorldInput();
  const reducedMotion = usePrefersReducedMotion();
  const entrance = useEntrance(1.9);
  const report = useTelemetryReporter();
  const { camera } = useThree();
  const ringRefs = useRef<Array<THREE.Group | null>>([]);

  const state = useRef({
    t: 0,
    targetT: 0,
    nx: 0,
    ny: 0,
    frozen: false,
    prevSpace: false,
    dwell: 0,
    discovered: false,
    seam: 0,
    freezeAmt: 0,
    tension: -1,
  });

  const floorMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: WORLD_VERTEX,
        fragmentShader: FLOOR_FRAGMENT,
        uniforms: {
          uTint: { value: new THREE.Color() },
          uWarp: { value: 0 },
          uFreeze: { value: 0 },
          uSeam: { value: 0 },
        },
      }),
    [],
  );

  const ringMaterials = useMemo(
    () =>
      STRATA.map(
        (ring, index) =>
          new THREE.ShaderMaterial({
            vertexShader: UV_VERTEX,
            fragmentShader: STRATA_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            uniforms: {
              uTint: { value: new THREE.Color() },
              uExtent: { value: ring.radius + 0.36 },
              uRadius: { value: ring.radius },
              uBead: { value: ring.bead },
              uSeed: { value: index + 1 },
              uWarp: { value: 0 },
              uOpacity: { value: ring.opacity },
              uFreeze: { value: 0 },
            },
          }),
      ),
    [],
  );

  const beamMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: BEAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTint: { value: new THREE.Color() },
          uCore: { value: new THREE.Color('#fff4e0') },
          uWarp: { value: 0 },
          uFreeze: { value: 0 },
          uSeam: { value: 0 },
        },
      }),
    [],
  );

  const orbMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: ORB_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTint: { value: new THREE.Color() },
          uCore: { value: new THREE.Color('#fff4e0') },
          uWarp: { value: 0 },
          uFreeze: { value: 0 },
          uSeam: { value: 0 },
        },
      }),
    [],
  );

  const seamMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: SEAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uSeam: { value: 0 },
          uWarp: { value: 0 },
        },
      }),
    [],
  );

  const echoMaterials = useMemo(
    () =>
      Array.from(
        { length: ECHO_COUNT },
        (_, index) =>
          new THREE.ShaderMaterial({
            vertexShader: UV_VERTEX,
            fragmentShader: ECHO_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            uniforms: {
              uTint: { value: new THREE.Color() },
              uWarm: { value: new THREE.Color('#ffedc8') },
              uActive: { value: 0 },
              uSeam: { value: 0 },
              uSeed: { value: index * 1.7 },
              uWarp: { value: 0 },
            },
          }),
      ),
    [],
  );

  const dust = useMemo(() => {
    const count = 900;
    const random = seededRandom(505);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const radii = new Float32Array(count);
    const angles = new Float32Array(count);
    const heights = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      seeds[i] = random();
      radii[i] = 1.05 + random() * 4.6;
      angles[i] = random() * Math.PI * 2;
      heights[i] = random() * 6.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    geo.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
    geo.setAttribute('aHeight', new THREE.BufferAttribute(heights, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uWarp: { value: 0 },
        uPixelRatio: { value: 1.4 },
        uTint: { value: new THREE.Color() },
      },
    });
    return { geo, mat };
  }, []);

  const stars = useMemo(() => {
    const count = 420;
    const random = seededRandom(5051);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(random() * 2 - 1);
      const radius = 26 + random() * 16;
      positions[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
      positions[i * 3 + 1] = 3 + Math.cos(phi) * radius * 0.72;
      positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius - 6;
      seeds[i] = random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uWarp: { value: 0 },
        uPixelRatio: { value: 1.4 },
      },
    });
    return { geo, mat };
  }, []);

  useEffect(
    () => () => {
      ringMaterials.forEach((material) => material.dispose());
      echoMaterials.forEach((material) => material.dispose());
      dust.geo.dispose();
      dust.mat.dispose();
      stars.geo.dispose();
      stars.mat.dispose();
    },
    [ringMaterials, echoMaterials, dust, stars],
  );

  const target = useMemo(() => new THREE.Vector3(), []);
  const cool = useMemo(() => new THREE.Color('#86bfc2'), []);
  const nowTint = useMemo(() => new THREE.Color('#d8cbb0'), []);
  const warm = useMemo(() => new THREE.Color('#edc484'), []);
  const tempColor = useMemo(() => new THREE.Color(), []);

  useWorldCommand('temporal', (command) => {
    const s = state.current;
    if (command === 'time-past') s.targetT = -1;
    if (command === 'time-now') s.targetT = 0;
    if (command === 'time-future') s.targetT = 1;
    if (command === 'freeze') s.frozen = !s.frozen;
    if (command === 'reset') {
      s.targetT = 0;
      s.frozen = false;
    }
  });

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      useUniverseStore.getState().markEntryStage('scene');
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useFrame((frameState, delta) => {
    const dt = Math.min(delta, 0.05);
    const time = frameState.clock.elapsedTime;
    const inp = input.current;
    const s = state.current;

    s.nx = damp(s.nx, inp.nx, 2.2, dt);
    s.ny = damp(s.ny, inp.ny, 2.2, dt);

    if (inp.down) s.targetT = clamp(s.targetT + inp.dx * 0.0042, -1, 1);
    s.targetT = clamp(s.targetT + inp.wheel * 0.0012, -1, 1);
    if (inp.keys.has('arrowleft') || inp.keys.has('a')) s.targetT = clamp(s.targetT - dt * 0.65, -1, 1);
    if (inp.keys.has('arrowright') || inp.keys.has('d')) s.targetT = clamp(s.targetT + dt * 0.65, -1, 1);

    if (inp.tap > 0) {
      s.frozen = !s.frozen;
      inp.tap = 0;
    }
    const space = inp.keys.has(' ');
    if (space && !s.prevSpace) s.frozen = !s.frozen;
    s.prevSpace = space;

    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;

    s.t = damp(s.t, s.targetT, 4.2, dt);
    s.freezeAmt = damp(s.freezeAmt, s.frozen ? 1 : 0, 6, dt);

    const nearPast = Math.abs(s.t + 1) < 0.045;
    if (nearPast && !s.discovered) {
      s.dwell += dt;
      if (s.dwell > 1.15) {
        s.discovered = true;
        unlockFragment('temporal');
      }
    } else if (!nearPast) {
      s.dwell = Math.max(0, s.dwell - dt * 2);
    }
    s.seam = damp(s.seam, s.discovered ? 1 : 0, 1.8, dt);

    const ambient = s.frozen || reducedMotion.current ? 0 : time * 0.06;
    const warp = s.t * 2.6 + ambient;

    // Colour temperature: past (cool mist) → now (soft ivory) → future (champagne gold).
    tempColor.copy(nowTint).lerp(s.t < 0 ? cool : warm, Math.abs(s.t));

    ringRefs.current.forEach((ring, index) => {
      if (!ring) return;
      const data = STRATA[index];
      ring.rotation.y = data.base + warp * data.speed;
      ring.position.y = data.y + Math.sin(s.t * 2.1 + index * 1.3) * 0.14;
    });

    ringMaterials.forEach((material) => {
      material.uniforms.uTint.value.copy(tempColor);
      material.uniforms.uWarp.value = warp;
      material.uniforms.uFreeze.value = s.freezeAmt;
    });

    const normalized = s.t * 0.5 + 0.5;
    const focusIndex = normalized * (ECHO_COUNT - 1);
    echoMaterials.forEach((material, index) => {
      const proximity = 1 - Math.min(1, Math.abs(focusIndex - index));
      material.uniforms.uActive.value = Math.pow(proximity, 2);
      material.uniforms.uSeam.value = index === 0 ? s.seam : 0;
      material.uniforms.uTint.value.copy(tempColor);
      material.uniforms.uWarp.value = warp;
    });

    floorMaterial.uniforms.uTint.value.copy(tempColor);
    floorMaterial.uniforms.uWarp.value = warp;
    floorMaterial.uniforms.uFreeze.value = s.freezeAmt;
    floorMaterial.uniforms.uSeam.value = s.seam;

    beamMaterial.uniforms.uTint.value.copy(tempColor);
    beamMaterial.uniforms.uWarp.value = warp;
    beamMaterial.uniforms.uFreeze.value = s.freezeAmt;
    beamMaterial.uniforms.uSeam.value = s.seam;

    orbMaterial.uniforms.uTint.value.copy(tempColor);
    orbMaterial.uniforms.uWarp.value = warp;
    orbMaterial.uniforms.uFreeze.value = s.freezeAmt;
    orbMaterial.uniforms.uSeam.value = s.seam;

    seamMaterial.uniforms.uSeam.value = s.seam;
    seamMaterial.uniforms.uWarp.value = warp;

    dust.mat.uniforms.uWarp.value = warp;
    dust.mat.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();
    dust.mat.uniforms.uTint.value.copy(tempColor);

    stars.mat.uniforms.uWarp.value = warp;
    stars.mat.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();

    const e = easeOutCubic(entrance.current);
    camera.position.set(s.nx * 0.55 + (1 - e) * 0.2, 3.15 + s.ny * 0.28 + (1 - e) * 0.6, 12.0 + (1 - e) * 4.8);
    target.set(0, 2.25, 0);
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - 42) > 0.01) {
      camera.fov = 42;
      camera.updateProjectionMatrix();
    }

    report('Temporal position', formatTime(s.t), normalized);

    const tension = Math.abs(s.t) * 0.6 + s.seam * 0.4;
    if (Math.abs(tension - s.tension) > 0.05) {
      s.tension = tension;
      audioEngine.setTension(tension);
    }
  });

  return (
    <>
      {/* Engraved obsidian astrolabe floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[64, 64]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      {/* Hourglass strata rings */}
      {STRATA.map((ring, index) => {
        const extent = ring.radius + 0.36;
        return (
          <group
            key={index}
            ref={(node) => {
              ringRefs.current[index] = node;
            }}
            position={[0, ring.y, 0]}
            rotation={[ring.tiltX, ring.base, 0]}
          >
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[extent * 2, extent * 2]} />
              <primitive object={ringMaterials[index]} attach="material" />
            </mesh>
          </group>
        );
      })}

      {/* Vertical time axis beam (crossed planes for depth) */}
      <mesh position={[0, 3.15, 0]}>
        <planeGeometry args={[1.3, 6.6]} />
        <primitive object={beamMaterial} attach="material" />
      </mesh>
      <mesh position={[0, 3.15, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[1.3, 6.6]} />
        <primitive object={beamMaterial} attach="material" />
      </mesh>

      {/* Still core: warm pearl with a thin lens halo at the pinch */}
      <mesh position={[0, 2.25, 0.05]}>
        <planeGeometry args={[3.6, 3.6]} />
        <primitive object={orbMaterial} attach="material" />
      </mesh>

      {/* Receding arc of temporal echo veils */}
      {echoMaterials.map((material, index) => {
        const a = -ECHO_ARC + (index / (ECHO_COUNT - 1)) * (ECHO_ARC * 2);
        const x = Math.sin(a) * ECHO_RADIUS;
        const z = -Math.cos(a) * ECHO_RADIUS;
        return (
          <mesh key={index} position={[x, 2.75, z]} rotation={[0, -a, 0]}>
            <planeGeometry args={[1.35, 5.1]} />
            <primitive object={material} attach="material" />
          </mesh>
        );
      })}

      {/* Golden seam — opens when the fragment at −07:13 is recovered */}
      <mesh position={[0, 3.15, 0.12]}>
        <planeGeometry args={[1.1, 6.6]} />
        <primitive object={seamMaterial} attach="material" />
      </mesh>

      {/* Chrono-dust drifting up the column + deep starfield */}
      <points geometry={dust.geo} material={dust.mat} frustumCulled={false} />
      <points geometry={stars.geo} material={stars.mat} frustumCulled={false} />
    </>
  );
}
