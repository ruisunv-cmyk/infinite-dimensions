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
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

/**
 * The Void — an eclipse above a tide of dust.
 *
 * A chamfered obsidian stela floats over an engraved dark floor, circled by
 * an engraved eclipse ring and a slow gyroscope of fine companion orbits.
 * Dust wheels around it like a tide and leans toward your pointer. Hold to
 * flatten the ring into a horizon; hold long enough and a seam of silver
 * opens in the stone itself.
 */

const RING_INNER = 2.6;
const RING_OUTER = 2.7;
const RING_TICKS = 72;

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
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;
uniform vec3 uAccent;
${NOISE_2D}

float hair(float d, float w) {
  float t = d / w;
  return exp(-t * t);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 c = p - vec2(0.0, -1.6);
  float d = length(c);
  float a = atan(c.y, c.x);

  float lines = 0.0;
  lines += hair(d - 2.05, 0.014) * 0.85;
  lines += hair(d - 2.55, 0.01) * 0.45;
  lines += hair(d - 3.4, 0.012) * 0.5;

  float tickA = 6.2831853 / 36.0;
  float tickD = abs(fract(a / tickA + 0.5) - 0.5) * tickA * d;
  lines += hair(tickD, 0.012) * smoothstep(2.54, 2.62, d) * (1.0 - smoothstep(2.82, 2.92, d)) * 0.55;

  float sweep = mod(a - uTime * 0.12, 6.2831853);
  float arm = exp(-sweep * 2.4) * smoothstep(1.6, 2.4, d) * (1.0 - smoothstep(3.2, 3.6, d));
  lines += arm * 0.1;

  // Slow ripples emanating from the stela.
  float ripple = sin(d * 2.6 - uTime * 0.9) * exp(-d * 0.22);
  ripple = smoothstep(0.55, 1.0, ripple) * 0.35;

  float horizon = exp(-abs(p.y + 6.0) * 0.35) * exp(-abs(p.x) * 0.07);
  float n = fbm(p * 0.24 + vec2(uTime * 0.012, 0.0));

  vec3 col = vec3(0.008, 0.011, 0.017) * (0.7 + 0.6 * n);
  col += uAccent * lines * (0.16 + 0.2 * uCollapse + 0.3 * uSeam + 0.25 * uPulse);
  col += uAccent * ripple * (0.05 + 0.12 * uCollapse + 0.2 * uSeam + 0.3 * uPulse);
  col += uAccent * horizon * (0.22 + 0.3 * uCollapse + 0.25 * uSeam) * (0.65 + 0.35 * n);
  col += mix(uAccent, vec3(0.9, 0.94, 1.0), 0.5) * exp(-d * 0.32) * (0.06 + 0.1 * uCollapse + 0.22 * uSeam);

  // Seam light spilling forward across the floor from the stela.
  float spill = exp(-abs(c.x) * 0.9) * smoothstep(-1.75, -1.1, p.y) * exp(-max(0.0, p.y + 1.6) * 0.28);
  col += vec3(0.86, 0.92, 1.0) * spill * (uSeam * 0.45 + uPulse * 0.12);

  float fade = 1.0 - smoothstep(30.0, 62.0, length(p * vec2(0.45, 0.75)));
  gl_FragColor = vec4(col * fade, 1.0);
}
`;

const STELA_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vLocal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vLocal = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const STELA_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vLocal;
uniform float uTime;
uniform float uSeam;
uniform float uCollapse;
uniform float uPulse;
uniform vec3 uBase;
uniform vec3 uRim;
${NOISE_2D}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vPosW);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.6);

  vec3 col = uBase;
  col += uRim * fres * (1.0 + 0.45 * uCollapse + 0.4 * uSeam);
  col += vec3(0.016, 0.022, 0.034) * smoothstep(-2.7, 2.7, vLocal.y);

  // Faint mineral veins in the obsidian.
  float vein = fbm(vLocal.xy * vec2(2.6, 1.1) + vec2(0.0, uTime * 0.015));
  col += uRim * smoothstep(0.58, 0.78, vein) * 0.05 * (1.0 - fres);

  // A silver rift opens along the centre line of the front face.
  float front = smoothstep(0.16, 0.26, vLocal.z);
  float jag = (fbm(vec2(vLocal.y * 2.2 + 4.0, 1.7)) - 0.5) * 0.16;
  float w = 0.012 + 0.085 * uSeam + 0.01 * uCollapse;
  float rx = (vLocal.x - jag) / w;
  float vMask = 1.0 - smoothstep(1.9, 2.62, abs(vLocal.y));
  float rift = exp(-rx * rx) * front * vMask;

  // Hairline cracks that appear as the seam widens.
  float cx = (abs(vLocal.x - jag * 1.4) - 0.1 - 0.35 * uSeam) / 0.012;
  float crack = exp(-cx * cx) * smoothstep(0.25, 0.85, uSeam) * front * vMask;

  vec3 silver = vec3(0.55, 0.72, 0.92);
  vec3 hot = vec3(0.96, 0.98, 1.0);
  col += mix(silver, hot, rift) * rift * (0.22 + 3.0 * uSeam) * (1.0 + 0.2 * uPulse);
  col += vec3(0.7, 0.82, 1.0) * crack * 0.7;

  gl_FragColor = vec4(col, 1.0);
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
uniform float uTime;
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;
uniform vec3 uColor;

const float PI = 3.14159265;

float gauss(float d, float w) {
  float t = d / w;
  return exp(-t * t);
}

float hair(float d, float w) {
  float t = d / w;
  return exp(-t * t);
}

void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  float w = uOuter - uInner;
  float x = (r - uInner) / w;

  float heat = 0.7 + 0.5 * uCollapse + 0.35 * uSeam + 0.2 * uPulse;
  float edge = hair(x * w, 0.006) + hair((1.0 - x) * w, 0.006);
  float glass = smoothstep(0.0, 0.35, x) * (1.0 - smoothstep(0.65, 1.0, x)) * 0.1;

  float cell = (a + PI) / (2.0 * PI) * uTicks;
  float boundary = smoothstep(0.42, 0.5, abs(fract(cell) - 0.5));
  float ticks = boundary * smoothstep(0.5, 0.72, x) * (1.0 - smoothstep(0.9, 1.0, x)) * 0.5;

  // Two counter-orbiting beads, each with a comet trail.
  float ang1 = PI * 0.5 + uTime * 0.22;
  float ang2 = PI * 1.5 - uTime * 0.15;
  float da1 = atan(sin(a - ang1), cos(a - ang1));
  float da2 = atan(sin(a - ang2), cos(a - ang2));
  float d1 = da1 * r;
  float d2 = da2 * r;
  float b1 = gauss(d1, 0.055);
  float b2 = gauss(d2, 0.045) * 0.8;
  float h1 = gauss(d1, 0.35) * 0.4;
  float t1 = gauss(d1, 1.0) * (1.0 - smoothstep(-1.0, 0.0, da1)) * 0.4;
  float t2 = gauss(d2, 0.8) * (1.0 - smoothstep(-0.8, 0.0, da2)) * 0.35;
  float mark = (b1 * 1.6 + b2 * 1.3 + h1 + t1 + t2) * (0.8 + 0.35 * uCollapse + 0.25 * uSeam + 0.2 * uPulse);

  vec3 base = mix(uColor, vec3(1.0, 0.96, 0.9), clamp(uCollapse * 0.5 + uSeam * 0.25, 0.0, 0.9));
  vec3 hot = vec3(1.0, 0.98, 0.95);
  float body = edge * heat + glass * (0.6 + 0.6 * uCollapse) + ticks * (0.4 + 0.5 * uCollapse + 0.3 * uSeam);
  vec3 col = base * body + mix(base, hot, clamp(b1 + b2, 0.0, 1.0)) * mark;
  gl_FragColor = vec4(col, clamp(body + mark, 0.0, 1.0));
}
`;

const BACKDROP_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uStrength;
uniform float uTime;
uniform float uCollapse;
void main() {
  vec2 p = vUv - 0.5;
  float d = length(vec2(p.x * 1.25, p.y * 1.9));
  float g = max(0.0, 1.0 - d);
  g = g * g * g;
  float horizon = exp(-abs(p.y + 0.05) * 9.0) * (1.0 - smoothstep(0.2, 0.5, abs(p.x)));
  float breathe = 0.85 + 0.15 * sin(uTime * 0.5);
  float v = (g * 0.5 + horizon * 0.14 * (0.4 + uCollapse)) * uStrength * breathe;
  vec3 col = mix(vec3(0.3, 0.42, 0.6), vec3(0.66, 0.78, 0.94), g);
  gl_FragColor = vec4(col * v, v);
}
`;

const HORIZON_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uStrength;
uniform float uTime;
void main() {
  vec2 p = vUv - 0.5;
  float ct = p.y / 0.035;
  float core = exp(-ct * ct);
  float halo = exp(-abs(p.y) * 9.0) * 0.35;
  float ends = 1.0 - smoothstep(0.34, 0.5, abs(p.x));
  float shimmer = 0.9 + 0.1 * sin(p.x * 24.0 - uTime * 1.8);
  float v = (core + halo) * ends * shimmer * uStrength;
  vec3 col = mix(vec3(0.62, 0.78, 0.96), vec3(1.0, 0.98, 0.94), core);
  gl_FragColor = vec4(col * (1.0 + core * 0.8), clamp(v, 0.0, 1.0));
}
`;

const UV_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DUST_VERTEX = /* glsl */ `
attribute float aAngle;
attribute float aRadius;
attribute float aHeight;
attribute float aSeed;
attribute float aSize;
attribute float aKind;
uniform float uTime;
uniform float uPixelRatio;
uniform vec2 uPointer;
uniform float uGravity;
uniform float uCollapse;
uniform float uPulse;
varying float vSeed;
varying float vKind;
void main() {
  vSeed = aSeed;
  vKind = aKind;

  // Tidal disc: Keplerian shear, flattens and spins faster as it collapses.
  float speed = 0.14 + 0.2 / pow(aRadius, 0.8);
  float a = aAngle + uTime * speed * (1.0 + uCollapse * 2.4);
  float rad = aRadius * mix(1.0, 0.34, uCollapse) + uPulse * 0.5 * smoothstep(1.0, 6.0, aRadius);
  vec3 disc = vec3(
    cos(a) * rad,
    2.45 + aHeight * mix(1.0, 0.35, uCollapse) + sin(a * 2.0 + aSeed * 6.0) * 0.14,
    -1.2 + sin(a) * rad * 0.42
  );

  // Ambient motes hanging in the hall.
  vec3 mote = vec3(
    (aSeed - 0.5) * 17.0 + sin(uTime * 0.11 + aSeed * 31.0) * 0.4,
    0.3 + aHeight * 9.0 + sin(uTime * 0.08 + aSeed * 22.0) * 0.3,
    -11.0 + aRadius * 16.0
  );

  vec3 p = mix(disc, mote, aKind);
  p.y = mix(p.y, 1.35 + (aHeight - 0.5) * 0.35, uCollapse * (1.0 - aKind * 0.6));

  // The tide bends toward the pointer.
  vec2 d = p.xy - uPointer;
  float r2 = dot(d, d);
  p.xy -= d * (uGravity / (1.0 + r2 * 0.55));

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelRatio * (150.0 / max(2.0, -mv.z)), 1.0, 6.0);
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
varying float vKind;
uniform float uTime;
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  vec3 cool = vec3(0.42, 0.56, 0.72);
  vec3 warm = vec3(0.9, 0.93, 0.98);
  vec3 col = mix(cool, warm, smoothstep(0.3, 0.92, vSeed) * 0.75 + uCollapse * 0.2 + uSeam * 0.15);
  col = mix(col, vec3(0.55, 0.62, 0.8), vKind * 0.5);
  float twinkle = 0.62 + 0.38 * sin(uTime * 0.7 + vSeed * 44.0);
  float bright = 0.55 + 0.25 * uCollapse + 0.25 * uSeam + 0.5 * uPulse;
  gl_FragColor = vec4(col * bright, a * a * (0.55 + 0.25 * vKind) * twinkle);
}
`;

const STAR_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uPixelRatio;
varying float vSeed;
void main() {
  vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((0.9 + aSeed * 1.8) * uPixelRatio, 1.0, 3.2);
}
`;

const STAR_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
uniform float uTime;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  float twinkle = 0.55 + 0.45 * sin(uTime * 0.5 + vSeed * 60.0);
  vec3 col = mix(vec3(0.55, 0.68, 0.86), vec3(0.9, 0.93, 1.0), vSeed);
  gl_FragColor = vec4(col, a * a * 0.5 * twinkle);
}
`;

export function VoidScene() {
  const quality = useEffectiveQuality();
  const dustCount = quality === 'high' ? 5200 : quality === 'balanced' ? 3200 : 1500;
  const input = useWorldInput();
  const entrance = useEntrance(1.8);
  const report = useTelemetryReporter();
  const reducedMotion = usePrefersReducedMotion();
  const { camera } = useThree();
  const ringRef = useRef<THREE.Group>(null);
  const gyroRef = useRef<THREE.Group>(null);
  const stelaRef = useRef<THREE.Mesh>(null);
  const horizonRef = useRef<THREE.Mesh>(null);

  const state = useRef({
    nx: 0,
    ny: 0,
    collapse: 0,
    hold: 0,
    seam: 0,
    pulse: 0,
    discovered: false,
    driftX: 0,
    driftY: 0,
    zoom: 0,
    tension: -1,
  });

  const stelaGeometry = useMemo(() => {
    const hw = 0.86;
    const hh = 2.7;
    const c = 0.17;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + c, -hh);
    shape.lineTo(hw - c, -hh);
    shape.lineTo(hw, -hh + c);
    shape.lineTo(hw, hh - c);
    shape.lineTo(hw - c, hh);
    shape.lineTo(-hw + c, hh);
    shape.lineTo(-hw, hh - c);
    shape.lineTo(-hw, -hh + c);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.07,
      bevelSegments: 2,
      curveSegments: 1,
    });
    geo.translate(0, 0, -0.21);
    geo.computeVertexNormals();
    return geo;
  }, []);

  useEffect(() => () => stelaGeometry.dispose(), [stelaGeometry]);

  const stelaMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STELA_VERTEX,
        fragmentShader: STELA_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uSeam: { value: 0 },
          uCollapse: { value: 0 },
          uPulse: { value: 0 },
          uBase: { value: new THREE.Color('#090b10') },
          uRim: { value: new THREE.Color('#8ea9c2') },
        },
      }),
    [],
  );

  const floorMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLOOR_VERTEX,
        fragmentShader: FLOOR_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uCollapse: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
          uAccent: { value: new THREE.Color('#6c8ca6') },
        },
      }),
    [],
  );

  const ringMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX,
        fragmentShader: RING_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uInner: { value: RING_INNER },
          uOuter: { value: RING_OUTER },
          uTicks: { value: RING_TICKS },
          uTime: { value: 0 },
          uCollapse: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
          uColor: { value: new THREE.Color('#dbe6f2') },
        },
      }),
    [],
  );

  const horizonMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: HORIZON_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uStrength: { value: 0 },
          uTime: { value: 0 },
        },
      }),
    [],
  );

  const backdropMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: BACKDROP_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uStrength: { value: 0.3 },
          uTime: { value: 0 },
          uCollapse: { value: 0 },
        },
      }),
    [],
  );

  const dust = useMemo(() => {
    const random = seededRandom(313);
    const positions = new Float32Array(dustCount * 3);
    const angles = new Float32Array(dustCount);
    const radii = new Float32Array(dustCount);
    const heights = new Float32Array(dustCount);
    const seeds = new Float32Array(dustCount);
    const sizes = new Float32Array(dustCount);
    const kinds = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i += 1) {
      const mote = random() < 0.24;
      kinds[i] = mote ? 1 : 0;
      angles[i] = random() * Math.PI * 2;
      radii[i] = mote ? random() : 1.4 + Math.pow(random(), 0.85) * 6.2;
      heights[i] = mote ? random() : (random() - 0.5) * 0.7;
      seeds[i] = random();
      sizes[i] = 1.1 + random() * 3.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    geo.setAttribute('aHeight', new THREE.BufferAttribute(heights, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1.4 },
        uPointer: { value: new THREE.Vector2(0, 3) },
        uGravity: { value: 0.5 },
        uCollapse: { value: 0 },
        uSeam: { value: 0 },
        uPulse: { value: 0 },
      },
    });
    return { geo, mat };
  }, [dustCount]);

  const stars = useMemo(() => {
    const count = 260;
    const random = seededRandom(9091);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(random() * 2 - 1);
      const radius = 30 + random() * 18;
      positions[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
      positions[i * 3 + 1] = 5 + Math.cos(phi) * radius * 0.6;
      positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius - 10;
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
        uTime: { value: 0 },
        uPixelRatio: { value: 1.4 },
      },
    });
    return { geo, mat };
  }, []);

  useEffect(
    () => () => {
      dust.geo.dispose();
      dust.mat.dispose();
      stars.geo.dispose();
      stars.mat.dispose();
    },
    [dust, stars],
  );

  const target = useMemo(() => new THREE.Vector3(), []);

  useWorldCommand('void', (command) => {
    const s = state.current;
    if (command === 'hold-start') input.current.externalHold = true;
    if (command === 'hold-end') input.current.externalHold = false;
    if (command === 'reset') {
      s.driftX = 0;
      s.driftY = 0;
      s.zoom = 0;
      input.current.externalHold = false;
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

    if (inp.down) {
      s.driftX = clamp(s.driftX - inp.dx * 0.006, -2.1, 2.1);
      s.driftY = clamp(s.driftY + inp.dy * 0.004, -0.8, 1.2);
    }
    s.zoom = clamp(s.zoom + inp.wheel * 0.0009, 0, 1);
    if (inp.tap > 0) s.pulse = 1;
    s.pulse = Math.max(0, s.pulse - dt * 2.0);
    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;
    inp.tap = 0;

    const holding = inp.down || inp.externalHold || inp.keys.has(' ');
    const targetCollapse = holding ? 1 : 0;
    s.collapse = damp(s.collapse, targetCollapse, holding ? 2.4 : 1.5, dt);

    if (holding && s.collapse > 0.9) s.hold += dt;
    if (!holding) s.hold = 0;

    if (!s.discovered && s.hold > 1.85) {
      s.discovered = true;
      unlockFragment('void');
    }

    // The seam strains faintly under a hard hold, then opens fully once found.
    const seamTarget = s.discovered
      ? 1
      : clamp((s.collapse - 0.55) / 0.45, 0, 1) * 0.28;
    s.seam = damp(s.seam, seamTarget, 1.6, dt);
    const pulse = s.pulse * s.pulse;

    const e = easeOutCubic(entrance.current);
    const camX = s.nx * 0.55 + s.driftX + (1 - e) * 0.2;
    const camY = 2.2 + s.ny * 0.24 + s.driftY + (1 - e) * 0.5;
    const camZ = 9.8 - s.zoom * 2.0 + (1 - e) * 4.8;
    camera.position.set(camX, camY, camZ);
    target.set(0, 2.65 - s.collapse * 0.2, -1.3);
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera) {
      const fov = 42 + s.zoom * 2.0;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }

    if (stelaRef.current) {
      stelaRef.current.position.y = 2.72 + Math.sin(time * 0.42) * 0.045 - s.collapse * 0.05;
      stelaRef.current.rotation.y = s.nx * 0.12;
    }

    if (ringRef.current) {
      const c = s.collapse;
      ringRef.current.scale.set(1 + c * 1.85, 1 - c * 0.982, 1);
      ringRef.current.position.y = 2.85 - c * 1.5;
      ringRef.current.rotation.set(
        -s.ny * 0.05,
        s.nx * 0.07,
        time * 0.04 + c * 0.12,
      );
    }

    if (horizonRef.current) {
      horizonRef.current.position.y = 2.85 - s.collapse * 1.5;
      horizonRef.current.scale.x = 1 + s.collapse * 0.6;
    }
    horizonMaterial.uniforms.uTime.value = time;
    horizonMaterial.uniforms.uStrength.value =
      s.collapse * s.collapse * (0.85 + s.seam * 0.3) + pulse * 0.25 * s.collapse;

    if (gyroRef.current) {
      gyroRef.current.rotation.set(
        1.02 + time * 0.055,
        0.32 + time * 0.045,
        0.4 + Math.sin(time * 0.2) * 0.12,
      );
    }

    stelaMaterial.uniforms.uTime.value = time;
    stelaMaterial.uniforms.uSeam.value = s.seam;
    stelaMaterial.uniforms.uCollapse.value = s.collapse;
    stelaMaterial.uniforms.uPulse.value = pulse;

    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uCollapse.value = s.collapse;
    floorMaterial.uniforms.uSeam.value = s.seam;
    floorMaterial.uniforms.uPulse.value = pulse;

    ringMaterial.uniforms.uTime.value = time;
    ringMaterial.uniforms.uCollapse.value = s.collapse;
    ringMaterial.uniforms.uSeam.value = s.seam;
    ringMaterial.uniforms.uPulse.value = pulse;

    backdropMaterial.uniforms.uTime.value = time;
    backdropMaterial.uniforms.uCollapse.value = s.collapse;
    backdropMaterial.uniforms.uStrength.value = 0.28 + s.collapse * 0.22 + s.seam * 0.45 + pulse * 0.35;

    dust.mat.uniforms.uTime.value = time;
    dust.mat.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();
    dust.mat.uniforms.uPointer.value.set(s.nx * 5.4, 3.1 + s.ny * 3.6);
    dust.mat.uniforms.uCollapse.value = s.collapse;
    dust.mat.uniforms.uSeam.value = s.seam;
    dust.mat.uniforms.uPulse.value = pulse;

    stars.mat.uniforms.uTime.value = time;
    stars.mat.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();

    const rounded = Math.round(s.collapse * 20) * 5;
    report('Collapse', `${rounded}%`, s.collapse);

    if (Math.abs(s.collapse - s.tension) > 0.05) {
      s.tension = s.collapse;
      audioEngine.setTension(s.collapse);
    }
  });

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -16]}>
        <planeGeometry args={[160, 160]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      <mesh position={[0, 3.3, -5.6]}>
        <planeGeometry args={[18, 13]} />
        <primitive object={backdropMaterial} attach="material" />
      </mesh>

      <mesh ref={stelaRef} position={[0, 2.72, -1.6]} geometry={stelaGeometry}>
        <primitive object={stelaMaterial} attach="material" />
      </mesh>

      {/* Eclipse ring: engraved band that flattens into a horizon on hold. */}
      <group ref={ringRef} position={[0, 2.85, -0.55]}>
        <mesh>
          <ringGeometry args={[RING_INNER, RING_OUTER, 256, 1]} />
          <primitive object={ringMaterial} attach="material" />
        </mesh>
        <mesh>
          <torusGeometry args={[2.72, 0.085, 16, 220]} />
          <meshBasicMaterial
            color="#6c8ca6"
            transparent
            opacity={0.12}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh>
          <torusGeometry args={[2.665, 0.014, 8, 220]} />
          <meshBasicMaterial color="#dbe6f2" toneMapped={false} transparent opacity={0.55} />
        </mesh>
      </group>

      {/* Horizon line: the ring's edge-on remnant once it flattens. */}
      <mesh ref={horizonRef} position={[0, 2.85, -0.55]}>
        <planeGeometry args={[16, 1.1]} />
        <primitive object={horizonMaterial} attach="material" />
      </mesh>

      {/* Slow companion gyroscope of fine orbits. */}
      <group ref={gyroRef} position={[0, 2.8, -0.7]} rotation={[1.02, 0.32, 0.4]}>
        <mesh>
          <torusGeometry args={[3.2, 0.008, 8, 220]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.34} toneMapped={false} />
        </mesh>
        <mesh>
          <torusGeometry args={[3.46, 0.005, 8, 220]} />
          <meshBasicMaterial color="#8fa7bd" transparent opacity={0.3} toneMapped={false} />
        </mesh>
        <mesh position={[3.2, 0, 0]}>
          <octahedronGeometry args={[0.032, 0]} />
          <meshBasicMaterial color="#f0dfbc" toneMapped={false} />
        </mesh>
      </group>

      <points geometry={dust.geo} material={dust.mat} frustumCulled={false} />
      <points geometry={stars.geo} material={stars.mat} frustumCulled={false} />
    </>
  );
}
