'use client';

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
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
import {
  MandelboxBackdrop,
  createMandelboxPatchMaterial,
  type MandelboxMotion,
} from '@/three/MandelboxBackdrop';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

/**
 * Geometria — an observatory of proportions.
 *
 * An armillary of engraved luminous rings hangs in a hall of light arches,
 * aimed at a sealed far door. Drag (or flick) to turn the three marked rings;
 * when all three marks meet the vertical seam, the far wall remembers it was
 * a door and slides open, flooding the engraved floor with light.
 */

const RING_SPECS = [
  { inner: 1.24, outer: 1.37, ticks: 60, speed: 1, tiltX: 0.11, tiltY: -0.05, color: '#a6ecd6', sat: '#f4e2b8' },
  { inner: 1.7, outer: 1.81, ticks: 48, speed: -1.25, tiltX: -0.14, tiltY: 0.09, color: '#f0d9a4', sat: '#d8f0e4' },
  { inner: 2.17, outer: 2.26, ticks: 36, speed: 1.75, tiltX: 0.08, tiltY: 0.13, color: '#dce9f4', sat: '#f2e6c8' },
];
const LIMB = { inner: 2.68, outer: 2.76, ticks: 72, color: '#7fd0b4', tiltX: 0.05, tiltY: -0.03 };
const SAT_ANGLES = [2.35, 4.55];
const T_GOAL = 1.8;
const ALIGN_TOLERANCE = 0.3;
const ARM_Y = 4.05;
const ARM_Z = 1.9;
const BAY_Z = [2.0, -1.75, -5.5, -9.25, -13.0, -16.75, -20.5, -24.25, -28.0];
const DOOR_Z = -31.4;
const SHAFTS: Array<[number, number, number]> = [
  [-3.1, -2.6, 0.14],
  [3.0, -8.4, -0.16],
  [-2.9, -14.2, 0.12],
  [3.2, -19.6, -0.14],
];

const FLOOR_VERTEX = /* glsl */ `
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
uniform float uTime;
uniform float uAlign;
uniform float uOpen;
${NOISE_2D}

float hair(float d, float w) {
  float t = d / w;
  return exp(-t * t);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 c = p - vec2(0.0, -4.5);
  float r = length(c);
  float a = atan(c.y, c.x);
  float heat = 0.36 + 0.5 * uAlign + 0.8 * uOpen;

  vec3 jade = vec3(0.42, 0.95, 0.76);
  vec3 gold = vec3(1.0, 0.86, 0.6);
  vec3 lineCol = mix(jade, gold, clamp(uOpen, 0.0, 1.0));

  float lines = 0.0;
  lines += hair(r - 3.3, 0.016) * 0.95;
  lines += hair(r - 4.1, 0.014) * 0.55;
  lines += hair(r - 5.7, 0.018) * 0.9;

  // Interlocking hexagons inscribed in the 4.1 circle.
  float seg = 1.04719755;
  float ca1 = mod(a + seg * 0.5, seg) - seg * 0.5;
  float hex1 = 4.1 * 0.8660254 / max(cos(ca1), 0.001);
  lines += hair(r - hex1, 0.015) * 0.6;
  float ca2 = mod(a, seg) - seg * 0.5;
  float hex2 = 4.1 * 0.8660254 / max(cos(ca2), 0.001);
  lines += hair(r - hex2, 0.015) * 0.6;

  // 12 radial spokes between the inner circle and the outer limb.
  float spokeA = 6.2831853 / 12.0;
  float spokeD = abs(fract(a / spokeA + 0.5) - 0.5) * spokeA * r;
  lines += hair(spokeD, 0.017) * smoothstep(3.28, 3.44, r) * (1.0 - smoothstep(5.56, 5.74, r)) * 0.55;

  // 72 engraved ticks along the outer band.
  float tickA = 6.2831853 / 72.0;
  float tickD = abs(fract(a / tickA + 0.5) - 0.5) * tickA * r;
  lines += hair(tickD, 0.014) * smoothstep(5.68, 5.76, r) * (1.0 - smoothstep(5.94, 6.04, r)) * 0.7;

  // Slow survey sweep.
  float sweep = mod(a - uTime * 0.16, 6.2831853);
  float arm = exp(-sweep * 2.2) * smoothstep(1.4, 3.4, r) * (1.0 - smoothstep(5.4, 5.9, r));
  lines += arm * (0.1 + 0.13 * uAlign);

  float grain = fbm(p * 0.21 + vec2(uTime * 0.005, 0.0));
  vec3 col = vec3(0.013, 0.017, 0.021) * (0.72 + 0.55 * grain);
  col += lineCol * lines * heat;

  // Pool of light beneath the armillary.
  vec2 armP = p - vec2(0.0, 1.6);
  col += mix(jade, gold, uOpen) * exp(-length(armP) * 0.46) * (0.07 + 0.09 * uAlign + 0.18 * uOpen);

  // Aisle of light spilling from the far door.
  float z = p.y;
  float aisle = exp(-abs(p.x) * 0.5) * smoothstep(-32.0, -24.0, z) * (1.0 - smoothstep(-3.0, 3.0, z));
  col += vec3(0.96, 0.9, 0.76) * aisle * (0.03 + 0.32 * uOpen);
  float doorPool = exp(-length(vec2(p.x * 0.42, z + 31.0)) * 0.26);
  col += vec3(0.95, 0.88, 0.74) * doorPool * (0.03 + 0.26 * uOpen);

  float fade = 1.0 - smoothstep(24.0, 50.0, abs(z + 8.0) + abs(p.x) * 0.3);
  gl_FragColor = vec4(col * fade, 1.0);
}
`;

const RING_VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RING_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vP;
uniform float uInner;
uniform float uOuter;
uniform float uTicks;
uniform float uGlow;
uniform float uMark;
uniform vec3 uColor;

const float PI = 3.14159265;

float hair(float d, float w) {
  float t = d / w;
  return exp(-t * t);
}

void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  float w = uOuter - uInner;
  float x = (r - uInner) / w;

  float edge = hair(x * w, 0.0055) + hair((1.0 - x) * w, 0.0055);
  float glass = smoothstep(0.0, 0.3, x) * (1.0 - smoothstep(0.7, 1.0, x)) * 0.1;

  // Engraved ticks across the outer part of the band.
  float cell = (a + PI) / (2.0 * PI) * uTicks;
  float boundary = smoothstep(0.42, 0.5, abs(fract(cell) - 0.5));
  float major = step(mod(floor(cell + 0.5), 6.0), 0.5);
  float tickBand = smoothstep(0.52, 0.74, x) * (1.0 - smoothstep(0.9, 1.0, x));
  float ticks = boundary * tickBand * 0.5;
  ticks += boundary * major * smoothstep(0.3, 0.44, x) * (1.0 - smoothstep(0.86, 0.96, x)) * 0.55;

  // Marker at local top with a short comet trail and flanking notches.
  float da = atan(sin(a - PI * 0.5), cos(a - PI * 0.5));
  float arc = da * r;
  float a1 = arc / 0.05;
  float a2 = arc / 0.3;
  float a3 = arc / 0.85;
  float a4 = (abs(arc) - 0.085) / 0.012;
  float bead = exp(-a1 * a1);
  float halo = exp(-a2 * a2) * 0.45;
  float trail = exp(-a3 * a3) * (1.0 - smoothstep(-0.9, 0.0, da)) * 0.45;
  float notch = exp(-a4 * a4);
  float mid = smoothstep(0.12, 0.42, x) * (1.0 - smoothstep(0.58, 0.88, x));
  float mark = (bead * 1.7 + halo + trail + notch * mid * 0.6) * uMark;

  float heat = 0.8 + 0.55 * uGlow;
  vec3 base = mix(uColor, vec3(1.0, 0.88, 0.64), clamp(uGlow * 0.65, 0.0, 0.9));
  vec3 hot = vec3(1.0, 0.96, 0.86);
  float body = edge * heat + glass * (0.6 + 0.9 * uGlow) + ticks * (0.62 + 0.65 * uGlow);
  float markGain = (0.8 + 0.35 * uGlow) * uMark;
  vec3 col = base * body + mix(base, hot, clamp(bead, 0.0, 1.0)) * mark * markGain;
  gl_FragColor = vec4(col, clamp(body + mark * markGain, 0.0, 1.0));
}
`;

const ARCH_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vP;
uniform float uLit;
uniform float uTime;
uniform float uSolved;
uniform float uHalfW;
uniform float uSpring;
uniform float uLift;

float archDist(vec2 p, float hw, float spring) {
  if (p.y <= spring) return abs(abs(p.x) - hw);
  return abs(length(vec2(p.x, p.y - spring)) - hw);
}

void main() {
  vec2 p = vP + vec2(0.0, uLift);
  float d1 = archDist(p, uHalfW, uSpring);
  float d2 = archDist(p, uHalfW - 0.34, uSpring);
  float t1 = d1 / 0.042;
  float t2 = d2 / 0.024;
  float l1 = exp(-t1 * t1);
  float l2 = exp(-t2 * t2);
  float halo = exp(-d1 * 2.0) * 0.2;

  vec2 apex = p - vec2(0.0, uSpring + uHalfW);
  float kd = abs(apex.x) + abs(apex.y);
  float kt = kd / 0.09;
  float key = exp(-kt * kt);

  float legs = 1.0 - smoothstep(0.0, uSpring, p.y);
  float strength = l1 * (0.5 + 0.4 * legs) + l2 * 0.4 + halo + key * 0.85;
  strength *= uLit;

  float shimmer = 0.86 + 0.14 * sin(p.y * 1.5 - uTime * 1.3 + p.x * 0.35);
  vec3 jade = vec3(0.42, 0.95, 0.76);
  vec3 gold = vec3(1.0, 0.86, 0.6);
  vec3 col = mix(jade, gold, clamp(uSolved * 0.8 + uLit * 0.18, 0.0, 1.0));
  gl_FragColor = vec4(col * strength * shimmer * 1.7, clamp(strength, 0.0, 1.0));
}
`;

const SEAM_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SEAM_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uStrength;
uniform float uTime;
void main() {
  vec2 p = vUv - 0.5;
  float ct = p.x / 0.045;
  float core = exp(-ct * ct);
  float halo = exp(-abs(p.x) * 5.0) * 0.3;
  float vertical = 1.0 - smoothstep(0.18, 0.5, abs(p.y));
  float shimmer = 0.86 + 0.14 * sin(p.y * 26.0 - uTime * 1.4);
  float a = (core + halo) * vertical * uStrength;
  vec3 col = mix(vec3(0.68, 0.86, 0.78), vec3(1.0, 0.93, 0.78), core);
  gl_FragColor = vec4(col * (1.15 + core * 0.9) * shimmer, clamp(a, 0.0, 1.0));
}
`;

const GLOW_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uStrength;
void main() {
  vec2 p = vUv - 0.5;
  float d = length(p) * 2.0;
  float g = max(0.0, 1.0 - d);
  g = g * g * g;
  float core = exp(-d * d * 30.0);
  float v = g * 0.55 + core;
  gl_FragColor = vec4(uColor * v * uStrength, v * uStrength);
}
`;

const PORTAL_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uOpen;
${NOISE_2D}
void main() {
  vec2 p = vUv - 0.5;
  float px = abs(p.x);
  float ct = px / 0.05;
  float core = exp(-ct * ct);
  float halo = exp(-px * 5.5) * 0.42;
  float vertical = 1.0 - smoothstep(0.4, 0.5, abs(p.y));
  float n = fbm(vec2(p.x * 12.0 + uTime * 0.05, p.y * 2.4 - uTime * 0.11));
  float rays = smoothstep(0.42, 0.9, n) * exp(-px * 3.0) * 0.5;
  vec3 col = mix(vec3(0.7, 0.9, 0.8), vec3(1.0, 0.96, 0.86), core);
  float a = clamp((core * 1.4 + halo + rays) * vertical * uOpen, 0.0, 1.0);
  gl_FragColor = vec4(col * (1.3 + 1.6 * core) * (0.3 + uOpen), a);
}
`;

const STRIP_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uOpen;
uniform float uTime;
void main() {
  vec2 p = vUv - 0.5;
  float ct = p.x / 0.03;
  float core = exp(-ct * ct);
  float halo = exp(-abs(p.x) * 4.0) * 0.28;
  float along = 1.0 - smoothstep(0.25, 0.5, abs(p.y));
  float flow = 0.85 + 0.15 * sin(vUv.y * 60.0 - uTime * 1.6);
  float a = clamp((core + halo) * along * flow * uOpen, 0.0, 1.0);
  gl_FragColor = vec4(vec3(0.98, 0.93, 0.8) * (1.0 + core * 1.2), a);
}
`;

const SHAFT_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uStrength;
uniform float uSeed;
${NOISE_2D}
void main() {
  vec2 p = vUv - 0.5;
  float horizontal = exp(-abs(p.x) * 6.5);
  float vertical = 1.0 - smoothstep(0.05, 0.5, abs(p.y + 0.08));
  float n = fbm(vec2(p.x * 4.0 + uTime * 0.03 + uSeed, p.y * 1.8 - uTime * 0.05));
  float dust = 0.55 + 0.45 * n;
  vec3 col = vec3(0.42, 0.92, 0.76) * (0.6 + 0.55 * n);
  float alpha = horizontal * vertical * dust * uStrength;
  gl_FragColor = vec4(col * 1.15, alpha);
}
`;

const DUST_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aSize;
uniform float uTime;
uniform float uPixelRatio;
varying float vSeed;
void main() {
  vSeed = aSeed;
  vec3 p = position;
  p.x += sin(uTime * 0.12 + aSeed * 37.0) * 0.35;
  p.y += sin(uTime * 0.09 + aSeed * 53.0) * 0.3;
  p.z += cos(uTime * 0.07 + aSeed * 19.0) * 0.4;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelRatio * (150.0 / max(1.0, -mv.z)), 1.0, 6.0);
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
uniform float uHeat;
uniform float uTime;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  vec3 blue = vec3(0.08, 0.22, 0.95);
  vec3 amethyst = vec3(0.34, 0.08, 0.9);
  vec3 warm = vec3(0.95, 0.88, 0.7);
  vec3 col = mix(blue, amethyst, smoothstep(0.25, 0.8, fract(vSeed * 9.7)));
  float heatMix = clamp(smoothstep(0.55, 1.0, vSeed) * 0.45 + uHeat * 0.45, 0.0, 0.85);
  col = mix(col, warm, heatMix);
  float twinkle = 0.62 + 0.38 * sin(uTime * 0.8 + vSeed * 41.0);
  gl_FragColor = vec4(col * (0.85 + 0.75 * uHeat), a * a * 0.72 * twinkle);
}
`;

function Colonnade() {
  const shaftRef = useRef<THREE.InstancedMesh>(null);
  const baseRef = useRef<THREE.InstancedMesh>(null);
  const capRef = useRef<THREE.InstancedMesh>(null);
  const stripRef = useRef<THREE.InstancedMesh>(null);
  const count = BAY_Z.length * 2;

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const apply = (
      mesh: THREE.InstancedMesh | null,
      x: number,
      y: number,
      z: number,
      sx: number,
      sy: number,
      sz: number,
      index: number,
    ) => {
      if (!mesh) return;
      dummy.position.set(x, y, z);
      dummy.scale.set(sx, sy, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    };
    BAY_Z.forEach((z, bay) => {
      [-1, 1].forEach((side, k) => {
        const index = bay * 2 + k;
        const x = side * 4.85;
        apply(shaftRef.current, x, 4.3, z, 0.46, 8.6, 0.46, index);
        apply(baseRef.current, x, 0.15, z, 0.82, 0.3, 0.82, index);
        apply(capRef.current, x, 8.62, z, 0.76, 0.26, 0.76, index);
        apply(stripRef.current, x - side * 0.25, 4.3, z, 0.028, 7.8, 0.06, index);
      });
    });
    [shaftRef, baseRef, capRef, stripRef].forEach((ref) => {
      if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
    });
  }, []);

  return (
    <group>
      <instancedMesh ref={shaftRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#0d1116" metalness={0.86} roughness={0.32} />
      </instancedMesh>
      <instancedMesh ref={baseRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#0a0d11" metalness={0.82} roughness={0.36} />
      </instancedMesh>
      <instancedMesh ref={capRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#12171d" metalness={0.88} roughness={0.28} />
      </instancedMesh>
      <instancedMesh ref={stripRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#8fe6cb" transparent opacity={0.55} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

export function GeometriaScene() {
  const quality = useEffectiveQuality();
  const dustCount = quality === 'high' ? 520 : quality === 'balanced' ? 360 : 180;
  const input = useWorldInput();
  const entrance = useEntrance(1.8);
  const report = useTelemetryReporter();
  const reducedMotion = usePrefersReducedMotion();
  const { camera } = useThree();
  const ringRefs = useRef<Array<THREE.Group | null>>([]);
  const limbRef = useRef<THREE.Group>(null);
  const nucleusLight = useRef<THREE.PointLight>(null);
  const doorLight = useRef<THREE.PointLight>(null);
  const doorLeft = useRef<THREE.Mesh>(null);
  const doorRight = useRef<THREE.Mesh>(null);

  const state = useRef({
    nx: 0,
    ny: 0,
    t: 0,
    vel: 0,
    walk: 0,
    alignTime: 0,
    solved: 0,
    heat: 0,
    pulse: 0,
    discovered: false,
    tension: -1,
  });

  const floorMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLOOR_VERTEX,
        fragmentShader: FLOOR_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uAlign: { value: 0 },
          uOpen: { value: 0 },
        },
      }),
    [],
  );

  const seamMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SEAM_VERTEX,
        fragmentShader: SEAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uStrength: { value: 0.22 },
        },
      }),
    [],
  );

  const glowMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SEAM_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color('#d6e8d8') },
          uStrength: { value: 0.45 },
        },
      }),
    [],
  );

  const portalMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SEAM_VERTEX,
        fragmentShader: PORTAL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpen: { value: 0 },
        },
      }),
    [],
  );

  const stripMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SEAM_VERTEX,
        fragmentShader: STRIP_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpen: { value: 0 },
        },
      }),
    [],
  );

  const shaftMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SEAM_VERTEX,
        fragmentShader: SHAFT_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uStrength: { value: 0.16 },
          uSeed: { value: 0 },
        },
      }),
    [],
  );

  const ringMaterials = useMemo(() => {
    const specs = [
      ...RING_SPECS.map((spec) => ({
        inner: spec.inner,
        outer: spec.outer,
        ticks: spec.ticks,
        color: spec.color,
        mark: 1,
      })),
      { inner: LIMB.inner, outer: LIMB.outer, ticks: LIMB.ticks, color: LIMB.color, mark: 0.5 },
    ];
    return specs.map(
      (spec) =>
        new THREE.ShaderMaterial({
          vertexShader: RING_VERTEX,
          fragmentShader: RING_FRAGMENT,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uInner: { value: spec.inner },
            uOuter: { value: spec.outer },
            uTicks: { value: spec.ticks },
            uGlow: { value: 0 },
            uMark: { value: spec.mark },
            uColor: { value: new THREE.Color(spec.color) },
          },
        }),
    );
  }, []);

  const archMaterials = useMemo(
    () =>
      BAY_Z.map(
        () =>
          new THREE.ShaderMaterial({
            vertexShader: RING_VERTEX,
            fragmentShader: ARCH_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            uniforms: {
              uLit: { value: 0.16 },
              uTime: { value: 0 },
              uSolved: { value: 0 },
              uHalfW: { value: 4.85 },
              uSpring: { value: 3.35 },
              uLift: { value: 4.9 },
            },
          }),
      ),
    [],
  );

  const dust = useMemo(() => {
    const random = seededRandom(2027);
    const positions = new Float32Array(dustCount * 3);
    const seeds = new Float32Array(dustCount);
    const sizes = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i += 1) {
      positions[i * 3] = (random() - 0.5) * 10.6;
      positions[i * 3 + 1] = 0.25 + random() * 8.8;
      positions[i * 3 + 2] = -29 + random() * 34;
      seeds[i] = random();
      sizes[i] = 1.0 + random() * 2.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1.4 },
        uHeat: { value: 0.3 },
      },
    });
    return { geo, mat };
  }, [dustCount]);

  useEffect(
    () => () => {
      ringMaterials.forEach((material) => material.dispose());
      archMaterials.forEach((material) => material.dispose());
      dust.geo.dispose();
      dust.mat.dispose();
    },
    [ringMaterials, archMaterials, dust],
  );

  // Beyond the sealed far slabs lies a window into the fractal star-cluster
  // lattice: aligning the rings slides the slabs open onto that universe.
  const doorMandel = useMemo(
    () =>
      createMandelboxPatchMaterial({
        circle: false,
        multi: true,
        fov: 1.25,
        steps: 30,
        scale: 2.65,
        exposure: 1.25,
      }),
    [],
  );
  useEffect(() => () => doorMandel.dispose(), [doorMandel]);

  const fractalMotion = useRef<MandelboxMotion>({
    camDist: 11.0,
    fov: 1.0,
    orbitX: 0.32,
    orbitY: 0.28,
    roll: 0.22,
    exposure: 1.05,
    centerClear: 0.18,
    centerRadius: 1.4,
    bottomFade: 0.96,
    vignette: 0.6,
  });

  const target = useMemo(() => new THREE.Vector3(), []);

  useWorldCommand('geometria', (command) => {
    const s = state.current;
    if (command === 'reset' && s.solved < 0.5) {
      s.t = 0;
      s.vel = 0;
      s.alignTime = 0;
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
    const rawTime = frameState.clock.elapsedTime;
    const time = reducedMotion.current ? rawTime * 0.25 : rawTime;
    const inp = input.current;
    const s = state.current;

    s.nx = damp(s.nx, inp.nx, 2.2, dt);
    s.ny = damp(s.ny, inp.ny, 2.2, dt);

    // Rings carry inertia: drag to turn them, release to let them coast.
    if (s.solved < 0.5) {
      if (inp.down) {
        const deltaT = inp.dx * 0.0062;
        s.t += deltaT;
        s.vel = clamp(damp(s.vel, deltaT / Math.max(dt, 0.001), 16, dt), -5.5, 5.5);
      } else {
        s.t += s.vel * dt;
        s.vel *= Math.exp(-dt * 1.4);
      }
      if (inp.keys.has('arrowleft') || inp.keys.has('a')) {
        s.t -= dt * 1.1;
        s.vel = 0;
      }
      if (inp.keys.has('arrowright') || inp.keys.has('d')) {
        s.t += dt * 1.1;
        s.vel = 0;
      }
    } else {
      s.vel = 0;
    }
    if (inp.tap > 0) s.pulse = 1;
    s.pulse = Math.max(0, s.pulse - dt * 2.2);

    s.walk = clamp(s.walk + inp.wheel * 0.0011, 0, 1);
    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;
    inp.tap = 0;

    const angles = RING_SPECS.map((spec) => spec.speed * (s.t - T_GOAL));
    let alignedCount = 0;
    angles.forEach((angle) => {
      const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (Math.abs(wrapped) < ALIGN_TOLERANCE) alignedCount += 1;
    });

    if (alignedCount === 3 && s.solved < 0.5) {
      s.alignTime += dt;
      if (s.alignTime > 0.65) {
        s.discovered = true;
        s.t = T_GOAL;
        s.vel = 0;
        unlockFragment('geometria');
      }
    } else if (s.solved < 0.5) {
      s.alignTime = 0;
    }

    s.solved = damp(s.solved, s.discovered ? 1 : 0, 1.8, dt);

    if (s.solved > 0.5) {
      s.t = damp(s.t, T_GOAL, 4, dt);
      s.vel = 0;
    }

    const align = alignedCount / 3;
    s.heat = damp(s.heat, Math.max(align, s.solved), 3.5, dt);
    const pulse = s.pulse * s.pulse;

    // Armillary: each ring spins in its own plane, then tilts toward the pointer.
    const tiltX = s.ny * 0.07;
    const tiltY = s.nx * 0.11;
    ringRefs.current.forEach((ring, index) => {
      if (!ring) return;
      const spec = RING_SPECS[index];
      if (!spec) return;
      const angle = spec.speed * (s.t - T_GOAL) + s.solved * 0.028 * Math.sin(time * 0.45 + index * 1.7);
      ring.rotation.set(spec.tiltX + tiltX, spec.tiltY + tiltY, angle);
    });
    if (limbRef.current) {
      limbRef.current.rotation.set(LIMB.tiltX + tiltX, LIMB.tiltY + tiltY, 0);
    }

    const glow = align * 0.65 + s.solved * 0.95 + pulse * 0.35;
    ringMaterials.forEach((material) => {
      material.uniforms.uGlow.value = glow;
    });

    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uAlign.value = s.heat;
    floorMaterial.uniforms.uOpen.value = s.solved;
    seamMaterial.uniforms.uTime.value = time;
    seamMaterial.uniforms.uStrength.value = 0.22 + align * 0.4 + s.solved * 0.62 + pulse * 0.4;
    glowMaterial.uniforms.uStrength.value = 0.45 + align * 0.3 + s.solved * 0.5 + pulse * 0.6;
    portalMaterial.uniforms.uTime.value = time;
    portalMaterial.uniforms.uOpen.value = s.solved;
    stripMaterial.uniforms.uTime.value = time;
    stripMaterial.uniforms.uOpen.value = s.solved;

    shaftMaterial.uniforms.uTime.value = time;
    shaftMaterial.uniforms.uStrength.value = 0.15 + align * 0.14 + s.solved * 0.24 + pulse * 0.1;

    archMaterials.forEach((material, i) => {
      const wave = clamp(s.solved * 1.8 - i * 0.085, 0, 1);
      const breathe = 0.05 * Math.sin(time * 0.8 - i * 0.55) * (0.35 + align);
      material.uniforms.uLit.value = 0.3 + align * (0.42 - i * 0.015) + wave * 1.1 + breathe;
      material.uniforms.uSolved.value = s.solved;
      material.uniforms.uTime.value = time;
    });

    dust.mat.uniforms.uTime.value = time;
    dust.mat.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();
    dust.mat.uniforms.uHeat.value = 0.3 + align * 0.4 + s.solved * 0.55;

    doorMandel.uniforms.uTime.value = time;
    doorMandel.uniforms.uSwirl.value = time * 0.08 + s.t * 0.4;
    doorMandel.uniforms.uOrbit.value.set(0.42 + Math.sin(time * 0.07) * 0.12, 0.2 + align * 0.15);
    doorMandel.uniforms.uCamDist.value = 11.5 - s.solved * 1.8;
    doorMandel.uniforms.uDepth.value = s.solved * 1.2 + align * 0.4;
    doorMandel.uniforms.uHeat.value = s.solved * 0.8;
    doorMandel.uniforms.uExposure.value = 1.35 + s.solved * 0.7;
    doorMandel.uniforms.uLinearOut.value = quality === 'low' ? 0 : 1;

    fractalMotion.current.orbitX = 0.32 + s.nx * 0.12 + time * 0.015;
    fractalMotion.current.exposure = 1.05 + align * 0.2 + s.solved * 0.3;

    if (nucleusLight.current) {
      nucleusLight.current.intensity = 14 + align * 14 + s.solved * 26 + pulse * 18;
    }
    if (doorLight.current) {
      doorLight.current.intensity = 18 + s.solved * 210;
    }
    if (doorLeft.current) doorLeft.current.position.x = -(5.0 + s.solved * 2.7);
    if (doorRight.current) doorRight.current.position.x = 5.0 + s.solved * 2.7;

    const e = easeOutCubic(entrance.current);
    const camZ = 12.0 - s.walk * 4.4 + (1 - e) * 4.8;
    camera.position.set(s.nx * 0.55 + (1 - e) * 0.2, 3.2 + s.ny * 0.26 + (1 - e) * 0.45, camZ);
    target.set(0, 3.7 - s.walk * 0.35, -4.2 - s.walk * 4.6);
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera) {
      const fov = 42 + s.walk * 2.2;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }

    report('Marks aligned', `${alignedCount} / 3`, alignedCount / 3);

    const targetTension = Math.max(alignedCount / 3, s.solved);
    if (Math.abs(targetTension - s.tension) > 0.08) {
      s.tension = targetTension;
      audioEngine.setTension(targetTension);
    }
  });

  return (
    <>
      <MandelboxBackdrop motion={fractalMotion} />
      <ambientLight intensity={0.4} color="#a7bdb4" />
      <directionalLight position={[-4, 12, 6]} intensity={1.1} color="#e2ece6" />
      <directionalLight position={[5, 5, 2]} intensity={0.32} color="#c9b58c" />
      <pointLight
        ref={nucleusLight}
        position={[0, ARM_Y, ARM_Z + 0.6]}
        intensity={14}
        distance={20}
        decay={2}
        color="#dff0e6"
      />
      <pointLight
        ref={doorLight}
        position={[0, 5.6, DOOR_Z + 1.6]}
        intensity={18}
        distance={48}
        decay={2}
        color="#f3ecd8"
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -11]}>
        <planeGeometry args={[44, 74]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      <Colonnade />

      {BAY_Z.map((z, i) => (
        <mesh key={z} position={[0, 4.9, z + 0.28]}>
          <planeGeometry args={[10.8, 9.8]} />
          <primitive object={archMaterials[i]} attach="material" />
        </mesh>
      ))}

      {SHAFTS.map(([x, z, tilt], i) => (
        <mesh key={i} position={[x, 4.8, z]} rotation={[0, 0, tilt]}>
          <planeGeometry args={[2.4, 9.2]} />
          <primitive object={shaftMaterial} attach="material" />
        </mesh>
      ))}

      {/* Far wall: two slabs that slide apart when the marks align. */}
      <mesh ref={doorLeft} position={[-5, 6.8, DOOR_Z]}>
        <boxGeometry args={[10, 15.4, 1.2]} />
        <meshStandardMaterial color="#080b0f" metalness={0.72} roughness={0.36} />
      </mesh>
      <mesh ref={doorRight} position={[5, 6.8, DOOR_Z]}>
        <boxGeometry args={[10, 15.4, 1.2]} />
        <meshStandardMaterial color="#080b0f" metalness={0.72} roughness={0.36} />
      </mesh>
      <mesh position={[0, 6.5, DOOR_Z - 0.75]}>
        <planeGeometry args={[6.6, 13.6]} />
        <primitive object={portalMaterial} attach="material" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, -14.6]}>
        <planeGeometry args={[1.4, 34]} />
        <primitive object={stripMaterial} attach="material" />
      </mesh>

      {/* The armillary: a fixed limb, three turning rings, and a still nucleus. */}
      <group position={[0, ARM_Y, ARM_Z]}>
        <mesh position={[0, 0, -0.04]}>
          <planeGeometry args={[0.6, 11.5]} />
          <primitive object={seamMaterial} attach="material" />
        </mesh>
        <mesh position={[0, 0, -0.12]}>
          <planeGeometry args={[2.6, 2.6]} />
          <primitive object={glowMaterial} attach="material" />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.07, 24, 24]} />
          <meshBasicMaterial color="#fff6e6" toneMapped={false} />
        </mesh>

        <group ref={limbRef} rotation={[LIMB.tiltX, LIMB.tiltY, 0]}>
          <mesh>
            <ringGeometry args={[LIMB.inner, LIMB.outer, 256, 1]} />
            <primitive object={ringMaterials[3]} attach="material" />
          </mesh>
        </group>

        {RING_SPECS.map((spec, index) => (
          <group
            key={spec.inner}
            ref={(node) => {
              ringRefs.current[index] = node;
            }}
          >
            <mesh>
              <ringGeometry args={[spec.inner, spec.outer, 256, 1]} />
              <primitive object={ringMaterials[index]} attach="material" />
            </mesh>
            {SAT_ANGLES.map((angle, k) => (
              <mesh
                key={k}
                position={[
                  Math.cos(angle) * (spec.inner + spec.outer) * 0.5,
                  Math.sin(angle) * (spec.inner + spec.outer) * 0.5,
                  0,
                ]}
              >
                <octahedronGeometry args={[0.03, 0]} />
                <meshBasicMaterial color={spec.sat} toneMapped={false} />
              </mesh>
            ))}
          </group>
        ))}
      </group>

      <mesh position={[0, 6.8, DOOR_Z - 1.6]} material={doorMandel}>
        <planeGeometry args={[30, 16]} />
      </mesh>

      <points geometry={dust.geo} material={dust.mat} frustumCulled={false} />
    </>
  );
}
