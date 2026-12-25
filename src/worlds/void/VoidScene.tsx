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
import { MandelboxBackdrop, type MandelboxMotion } from '@/three/MandelboxBackdrop';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

/**
 * The Void — a black sun behind a split crystal.
 *
 * A sculpted obsidian gate hangs over a mirror-dark tide, and inside it sits
 * nothing at all: a hole cut out of the star field, rimmed by a thin corona
 * with bent starlight arcing around it. A faceted obelisk of black glass
 * rises from the water in front of the absence, held together by a hairline
 * seam of silver. Dust wheels around the gate like a slow tide and leans
 * toward your pointer.
 *
 * Hold to collapse the gate into a horizon: the ring flattens, the dust pours
 * inward, the halves of the monolith part. Hold long enough and the seam
 * opens for good.
 */

const GATE_Y = 3.35;
const GATE_Z = -0.55;
const GATE_RADIUS = 2.6;
const GATE_TUBE = 0.16;
const VOID_RADIUS = 2.47;
const MONO_Y = 2.65;
const MONO_Z = 0.35;
const HORIZON_DROP = 1.85;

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
uniform vec3 uIce;
${NOISE_2D}

float hair(float d, float w) {
  float t = d / w;
  return exp(-t * t);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 c = p - vec2(0.0, -0.55);
  float d = length(c);
  float a = atan(c.y, c.x);

  // Slow water shimmer that breaks every reflection into bands.
  float n1 = fbm(p * 0.32 + vec2(uTime * 0.025, -uTime * 0.018));
  float n2 = fbm(p * 0.85 + vec2(-uTime * 0.045, uTime * 0.03));
  float ripple = (n1 - 0.5) * 0.34 + (n2 - 0.5) * 0.1;

  // Engraved diagram on the water: rings, ticks, spokes, a slow sweep hand.
  float lines = 0.0;
  lines += hair(d - 1.5, 0.011) * 0.55;
  lines += hair(d - 2.62, 0.013) * 0.95;
  lines += hair(d - 3.3, 0.01) * 0.45;
  lines += hair(d - 4.55, 0.013) * 0.65;
  lines += hair(d - 6.3, 0.015) * 0.34;

  float tickA = 6.2831853 / 72.0;
  float tickD = abs(fract(a / tickA + 0.5) - 0.5) * tickA * d;
  lines += hair(tickD, 0.011) * smoothstep(4.56, 4.64, d) * (1.0 - smoothstep(4.88, 4.98, d)) * 0.68;

  float majorA = 6.2831853 / 12.0;
  float majorD = abs(fract(a / majorA + 0.5) - 0.5) * majorA * d;
  lines += hair(majorD, 0.013) * smoothstep(4.56, 4.64, d) * (1.0 - smoothstep(5.2, 5.36, d)) * 0.55;

  float spokeA = 6.2831853 / 24.0;
  float spokeD = abs(fract(a / spokeA + 0.5) - 0.5) * spokeA * d;
  lines += hair(spokeD, 0.014) * smoothstep(2.7, 2.84, d) * (1.0 - smoothstep(3.14, 3.28, d)) * 0.55;

  float sweep = mod(a - uTime * 0.13, 6.2831853);
  lines += exp(-sweep * 2.0) * smoothstep(1.4, 2.2, d) * (1.0 - smoothstep(3.2, 4.4, d)) * 0.18;

  // Corona reflected on the water, squeezed into an ellipse and broken by bands.
  float rr = length(vec2(c.x, c.y * 2.3 + ripple * 0.6));
  float refl = hair(rr - 2.62, 0.055) * 0.66 + exp(-abs(rr - 2.62) * 1.1) * 0.13;
  refl *= 0.72 + 0.28 * sin(c.y * 5.5 - uTime * 1.5 + n2 * 5.0);

  // Long shimmering column under the gate.
  float sheen = exp(-abs(c.x + ripple * 0.9) * 1.15) * smoothstep(0.4, 2.2, c.y) * exp(-max(0.0, c.y - 2.2) * 0.2);
  sheen *= 0.55 + 0.45 * sin(c.y * 2.6 - uTime * 1.1 + n1 * 4.0);

  float horizon = exp(-abs(p.y + 0.55) * 0.42) * exp(-abs(p.x) * 0.075);
  float wave = sin(d * 2.4 - uTime * 1.05) * exp(-d * 0.2);
  wave = smoothstep(0.55, 1.0, wave) * 0.35;

  // Seam light spilling forward from the foot of the monolith.
  float sy = p.y - 0.35;
  float spill = exp(-abs(p.x) * 0.8) * exp(-abs(sy) * 0.42) * (1.0 - smoothstep(0.2, 1.1, -sy));
  // The seam mirrored as a long shimmering streak on the water in front of it.
  float streak = exp(-abs(p.x + ripple * 0.55) * 2.4) * smoothstep(0.3, 0.9, sy) * exp(-max(0.0, sy - 0.3) * 0.62);
  streak *= 0.55 + 0.45 * sin(sy * 3.4 - uTime * 1.3 + n1 * 5.0);

  vec3 col = vec3(0.006, 0.010, 0.018) * (0.65 + 0.7 * n1);
  col += uAccent * exp(-d * 0.24) * (0.05 + 0.08 * uCollapse + 0.16 * uSeam);
  vec3 lineCol = mix(uAccent, uIce, clamp(uCollapse * 0.6 + uSeam * 0.5, 0.0, 1.0));
  col += lineCol * lines * (0.38 + 0.26 * uCollapse + 0.34 * uSeam + 0.3 * uPulse);
  col += uIce * refl * (0.34 + 0.38 * uCollapse + 0.3 * uSeam + 0.5 * uPulse);
  col += mix(uAccent, uIce, 0.6) * sheen * (0.1 + 0.18 * uCollapse + 0.28 * uSeam);
  col += uAccent * wave * (0.05 + 0.12 * uCollapse + 0.18 * uSeam + 0.35 * uPulse);
  col += uIce * horizon * (0.16 + 0.4 * uCollapse + 0.22 * uSeam) * (0.6 + 0.4 * n1);
  col += vec3(0.9, 0.95, 1.0) * spill * (uSeam * 0.5 + uPulse * 0.1);
  col += vec3(0.8, 0.88, 1.0) * streak * (0.09 + 0.5 * uSeam + 0.22 * uPulse);
  col += uAccent * exp(-abs(p.y + 2.4) * 0.5) * 0.045 * (0.4 + 0.6 * n1);

  float fade = 1.0 - smoothstep(26.0, 58.0, length(p * vec2(0.42, 0.7)));
  gl_FragColor = vec4(col * fade, 1.0);
}
`;

const STONE_VERTEX = /* glsl */ `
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

const STONE_FRAGMENT = /* glsl */ `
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
uniform vec3 uIce;
${NOISE_2D}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vPosW);
  if (dot(n, v) < 0.0) n = -n;
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);

  // Cool key light from the upper left gives each facet its own tone.
  vec3 keyDir = normalize(vec3(-0.5, 0.65, 0.62));
  float key = pow(clamp(dot(n, keyDir), 0.0, 1.0), 3.0);
  vec3 refl = reflect(-keyDir, n);
  float spec = pow(clamp(dot(refl, v), 0.0, 1.0), 26.0);

  vec3 col = uBase;
  vec3 fillDir = normalize(vec3(0.55, 0.25, 0.8));
  float fill = pow(clamp(dot(n, fillDir), 0.0, 1.0), 2.0);
  col += uRim * (0.025 * key + 0.06 * fill + 0.8 * fres + 0.9 * spec) * (0.85 + 0.3 * uCollapse + 0.4 * uSeam);
  col += uRim * 0.045 * smoothstep(-2.6, 2.4, vLocal.y) * (0.35 + 0.65 * key);

  // Faint mineral veining and polished grain in the black glass.
  float vein = fbm(vLocal.xy * vec2(3.4, 0.85) + vec2(0.0, uTime * 0.012));
  float veinLine = smoothstep(0.58, 0.72, vein) * (1.0 - smoothstep(0.74, 0.86, vein));
  col += uRim * veinLine * 0.08 * (0.4 + 0.6 * key);
  float grain = fbm(vec2(vLocal.x * 30.0, vLocal.y * 0.7 + uTime * 0.01));
  col += uRim * (grain - 0.5) * 0.04;

  // The cut faces lining the central seam catch the light held inside.
  float inner = smoothstep(0.94, 0.998, abs(n.x)) * (1.0 - smoothstep(0.02, 0.12, abs(vLocal.x)));
  col += mix(uIce, vec3(1.0, 0.99, 0.97), 0.45) * inner * (0.2 + 0.8 * uSeam + 0.4 * uPulse + 0.15 * uCollapse);
  // Light leaking onto the front facet beside the seam.
  float front = smoothstep(0.3, 0.75, n.z);
  float leak = exp(-abs(vLocal.x) * (26.0 - 15.0 * uSeam)) * front;
  col += uIce * leak * (0.2 + 0.3 * uSeam + 0.14 * uPulse);

  gl_FragColor = vec4(col, 1.0);
}
`;

const GATE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const GATE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;
uniform vec3 uBase;
uniform vec3 uRim;
uniform vec3 uIce;

float hair(float d, float w) {
  float t = d / w;
  return exp(-t * t);
}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vPosW);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.2);
  vec3 keyDir = normalize(vec3(-0.45, 0.72, 0.55));
  float key = pow(clamp(dot(n, keyDir), 0.0, 1.0), 2.4);

  // uv.x runs around the band, uv.y around the tube.
  float u = vUv.x;
  float vv = vUv.y;
  float ringV = abs(fract(vv + 0.5) - 0.5); // 0 outer equator, 0.5 inner equator
  float crown = 1.0 - smoothstep(0.1, 0.2, ringV);
  float inner = 1.0 - smoothstep(0.04, 0.15, 0.5 - ringV);
  float fd = abs(fract(vv * 2.0) - 0.5) * 0.5; // 0 on the front and back faces
  float groove = hair(fd - 0.03, 0.012);
  float inlay = hair(fd - 0.082, 0.008);

  float tick = smoothstep(0.4, 0.5, abs(fract(u * 72.0) - 0.5));
  float major = smoothstep(0.42, 0.5, abs(fract(u * 12.0) - 0.5));
  float engrave = tick * crown * 0.6 + major * crown * 0.4;

  float lift = 0.85 + 0.4 * uCollapse + 0.5 * uSeam;
  vec3 col = uBase;
  col += uRim * (0.42 * key + 1.15 * fres) * lift;
  col += uIce * groove * (0.5 + 0.3 * uCollapse + 0.45 * uSeam);
  col += vec3(0.96, 0.82, 0.58) * inlay * (0.34 + 0.25 * uCollapse + 0.35 * uSeam) * lift;
  col += uIce * engrave * (0.62 + 0.35 * uCollapse + 0.4 * uSeam);
  col += uIce * inner * (0.22 + 0.45 * uCollapse + 0.55 * uSeam + 0.35 * uPulse);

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

const VOID_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vP;
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;
void main() {
  float r = length(vP) / 2.47;
  float rim = smoothstep(0.45, 1.0, r);
  float rim2 = rim * rim;
  vec3 col = mix(vec3(0.0, 0.0, 0.0), vec3(0.015, 0.024, 0.045), rim2);
  col += vec3(0.22, 0.35, 0.56) * rim2 * rim * (0.05 + 0.12 * uCollapse + 0.2 * uSeam + 0.18 * uPulse);
  gl_FragColor = vec4(col, 1.0);
}
`;

const CORONA_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vP;
uniform float uTime;
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;
void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  float coreT = (r - 2.42) / 0.028;
  float core = exp(-coreT * coreT);
  float innerT = (r - 2.35) / 0.012;
  float innerRing = exp(-innerT * innerT) * 0.42;
  float halo = exp(-max(0.0, 2.42 - r) * 8.0) * 0.26;
  float shimmer = 0.84 + 0.16 * sin(a * 8.0 + uTime * 1.3) * sin(a * 5.0 - uTime * 0.8 + 1.3);
  float heat = 0.82 + 0.35 * uCollapse + 0.4 * uSeam + 0.5 * uPulse;
  vec3 cool = vec3(0.44, 0.64, 0.96);
  vec3 hot = vec3(0.95, 0.98, 1.0);
  vec3 col = mix(cool, hot, clamp(core, 0.0, 1.0));
  float v = (core * 1.25 + innerRing + halo * 0.5) * shimmer * heat;
  gl_FragColor = vec4(col * v, clamp(v, 0.0, 1.0));
}
`;

const LENS_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vP;
uniform float uTime;
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;

float arc(float a, float r, float center, float halfLen, float rad, float thick) {
  float da = atan(sin(a - center), cos(a - center));
  float x = da / halfLen;
  float x2 = x * x;
  float mask = exp(-x2 * x2 * 2.4);
  float dr = (r - rad) / thick;
  return exp(-dr * dr) * mask;
}

void main() {
  float r = length(vP);
  float a = atan(vP.y, vP.x);
  float spin = uTime * (1.0 + 1.8 * uCollapse);
  float l1 = arc(a, r, spin * 0.2 + 2.25, 0.85, 2.93, 0.028);
  float l2 = arc(a, r, -spin * 0.14 + 5.5, 0.62, 3.17, 0.021);
  float l3 = arc(a, r, spin * 0.1 + 0.45, 0.44, 3.45, 0.015);
  float lines = l1 + l2 * 0.72 + l3 * 0.5;
  float grain = 0.74 + 0.26 * sin(a * 17.0 + r * 5.0 - uTime * 1.8);
  float veil = exp(-max(0.0, r - 2.78) * 2.2) * 0.12;
  float heat = 0.72 + 0.35 * uCollapse + 0.3 * uSeam + 0.5 * uPulse;
  vec3 col = mix(vec3(0.44, 0.62, 0.94), vec3(0.93, 0.97, 1.0), clamp(lines, 0.0, 1.0));
  float v = (lines * grain + veil) * heat;
  gl_FragColor = vec4(col * v, clamp(v, 0.0, 1.0));
}
`;

const HORIZON_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uStrength;
uniform float uTime;
void main() {
  vec2 p = vUv - 0.5;
  float ct = p.y / 0.026;
  float core = exp(-ct * ct);
  float halo = exp(-abs(p.y) * 9.0) * 0.28;
  float ends = 1.0 - smoothstep(0.26, 0.5, abs(p.x));
  float shimmer = 0.88 + 0.12 * sin(p.x * 26.0 - uTime * 1.8);
  float v = (core + halo) * ends * shimmer * uStrength;
  vec3 col = mix(vec3(0.58, 0.75, 0.98), vec3(1.0, 0.985, 0.95), core);
  gl_FragColor = vec4(col * (1.0 + core * 0.7), clamp(v, 0.0, 1.0));
}
`;

const UV_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SEAM_CORE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uSeam;
uniform float uPulse;
uniform float uCollapse;
void main() {
  vec2 p = vUv - 0.5;
  float x = p.x / 0.1;
  float xm = exp(-x * x);
  float flick = 0.86 + 0.14 * sin(vUv.y * 26.0 + uTime * 2.2) * sin(vUv.y * 9.0 - uTime * 1.3);
  float ends = 1.0 - smoothstep(0.42, 0.5, abs(p.y));
  float v = (0.85 + 0.95 * uSeam + 0.38 * uPulse + 0.16 * uCollapse) * flick * ends * xm;
  vec3 col = mix(vec3(0.66, 0.82, 1.0), vec3(1.0, 0.99, 0.96), 0.55 + 0.35 * uSeam);
  gl_FragColor = vec4(col * v, clamp(v, 0.0, 1.0));
}
`;

const SEAM_VEIL_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uSeam;
uniform float uPulse;
void main() {
  vec2 p = vUv - 0.5;
  float w = 0.012 + 0.022 * uSeam + 0.01 * uPulse;
  float x = p.x / w;
  float glow = exp(-x * x);
  float soft = exp(-abs(p.x) * 9.0) * 0.28;
  float ends = 1.0 - smoothstep(0.36, 0.5, abs(p.y));
  float breathe = 0.84 + 0.16 * sin(p.y * 16.0 - uTime * 1.6);
  float v = (glow * 0.9 + soft) * ends * breathe * (0.1 + 0.22 * uSeam + 0.12 * uPulse);
  vec3 col = mix(vec3(0.62, 0.8, 1.0), vec3(1.0, 0.99, 0.97), glow);
  gl_FragColor = vec4(col * v, clamp(v, 0.0, 1.0));
}
`;

const NEBULA_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uStrength;
${NOISE_2D}
void main() {
  vec2 p = vUv - 0.5;
  float d = length(vec2(p.x * 1.1, p.y * 1.7));
  float fall = max(0.0, 1.0 - d);
  fall = fall * fall * fall;
  float n = fbm(vec2(p.x * 3.0 + uTime * 0.01, p.y * 2.2 - uTime * 0.008) + 3.7);
  float n2 = fbm(p * 6.5 + vec2(1.9, -uTime * 0.012));
  float cloud = smoothstep(0.32, 0.78, n) * (0.55 + 0.45 * n2);
  float band = exp(-abs(p.y - p.x * 0.22 + 0.02) * 7.0) * 0.5;
  vec3 col = mix(vec3(0.06, 0.1, 0.2), vec3(0.22, 0.34, 0.55), cloud + band * 0.4);
  float v = (cloud * 0.75 + band * 0.35) * fall * uStrength;
  gl_FragColor = vec4(col * v, clamp(v, 0.0, 1.0));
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
varying float vProx;

const float GATE_Y = 3.35;
const float GATE_Z = -0.55;

void main() {
  vSeed = aSeed;
  vKind = aKind;

  // Vortex: Keplerian shear, spiralling inward and flattening on collapse.
  float speed = 0.42 / pow(max(aRadius, 1.0), 0.95);
  float a = aAngle + uTime * speed * (1.0 + 3.0 * uCollapse);
  float rad = aRadius * mix(1.0, 0.16, uCollapse) + uPulse * 0.45 * smoothstep(2.8, 6.4, aRadius);
  float h = aHeight * (0.22 + 0.5 * (aRadius - 2.9) / 3.4) * mix(1.0, 0.03, uCollapse);
  float gy = GATE_Y - uCollapse * 1.85;
  vec3 vortex = vec3(
    cos(a) * rad,
    gy + h + sin(a) * rad * 0.1 * (1.0 - uCollapse) + sin(a * 2.0 + aSeed * 6.0) * 0.06 * (1.0 - uCollapse),
    GATE_Z + sin(a) * rad * 0.62
  );

  // Ambient motes adrift in the hall.
  vec3 mote = vec3(
    (aSeed - 0.5) * 22.0 + sin(uTime * 0.1 + aSeed * 31.0) * 0.5,
    0.4 + aHeight * 9.5 + sin(uTime * 0.07 + aSeed * 22.0) * 0.35,
    -13.0 + aRadius * 17.0
  );

  vec3 p = mix(vortex, mote, aKind);

  // The tide bends toward the pointer and swirls around it.
  vec2 d = p.xy - uPointer;
  float r2 = dot(d, d);
  float pull = uGravity * (1.0 - 0.8 * uCollapse) / (1.0 + r2 * 0.6);
  p.xy -= d * pull;
  p.xy += vec2(-d.y, d.x) * pull * 0.45;

  vProx = exp(-r2 * 0.12);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelRatio * (125.0 / max(2.0, -mv.z)), 1.0, 3.8);
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
varying float vKind;
varying float vProx;
uniform float uTime;
uniform float uCollapse;
uniform float uSeam;
uniform float uPulse;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  vec3 blue = vec3(0.06, 0.2, 0.95);
  vec3 amethyst = vec3(0.34, 0.06, 0.95);
  vec3 silver = vec3(0.86, 0.93, 1.0);
  float band = smoothstep(0.2, 0.85, 0.5 + 0.5 * sin(vSeed * 31.0 + uCollapse * 2.0));
  vec3 col = mix(blue, amethyst, band);
  float spark = step(0.86, vSeed + uSeam * 0.1 + uCollapse * 0.08);
  col = mix(col, silver, spark * 0.88);
  col = mix(col, vec3(0.08, 0.16, 0.7), vKind * 0.45 * (1.0 - spark));
  float twinkle = 0.7 + 0.3 * sin(uTime * 0.7 + vSeed * 44.0);
  float bright = (0.85 + 0.4 * uCollapse + 0.35 * uSeam + 0.6 * uPulse + 0.6 * vProx) * (1.0 + spark * 1.2);
  gl_FragColor = vec4(col * bright, a * a * (0.62 + 0.25 * vKind) * twinkle);
}
`;

const STAR_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aKind;
uniform float uPixelRatio;
varying float vSeed;
varying float vKind;
void main() {
  vSeed = aSeed;
  vKind = aKind;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float base = mix(0.7 + aSeed * 1.3, 0.55 + aSeed * 0.85, aKind);
  gl_PointSize = clamp(base * uPixelRatio, 1.0, 2.6);
}
`;

const STAR_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
varying float vKind;
uniform float uTime;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  float twinkle = 0.6 + 0.4 * sin(uTime * 0.55 + vSeed * 60.0);
  vec3 blue = vec3(0.06, 0.22, 0.95);
  vec3 amethyst = vec3(0.32, 0.07, 0.9);
  vec3 silver = vec3(0.86, 0.93, 1.0);
  vec3 col = mix(blue, amethyst, smoothstep(0.2, 0.8, fract(vSeed * 7.3)));
  float spark = step(0.8, vSeed);
  col = mix(col, silver, spark * 0.85);
  float bright = mix(0.58, 0.42, vKind) * (1.0 + spark * 0.7);
  gl_FragColor = vec4(col, a * a * bright * twinkle);
}
`;

const BAND_TILT_X = 0.62;
const BAND_TILT_Z = -0.52;

/**
 * One half of the monolith: a tapered triangular prism whose cut face lies on
 * x = 0, so the two halves meet at a single sharp front edge and part along a
 * straight vertical seam.
 */
function buildHalfPrism(side: 1 | -1) {
  const bottomY = -2.6;
  const topY = 2.6;
  const bottom: Array<[number, number]> = [
    [0, 0.34],
    [0.38, -0.15],
    [0, -0.15],
  ];
  const top: Array<[number, number]> = [
    [0, 0.2],
    [0.22, -0.09],
    [0, -0.09],
  ];

  const positions: number[] = [];
  const normals: number[] = [];

  const pushTri = (a: number[], b: number[], c: number[]) => {
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const ac = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = ab.cross(ac).normalize();
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i += 1) normals.push(n.x, n.y, n.z);
  };

  for (let i = 0; i < 3; i += 1) {
    const j = (i + 1) % 3;
    const a0 = [bottom[i][0] * side, bottomY, bottom[i][1]];
    const b0 = [bottom[j][0] * side, bottomY, bottom[j][1]];
    const a1 = [top[i][0] * side, topY, top[i][1]];
    const b1 = [top[j][0] * side, topY, top[j][1]];
    pushTri(a0, b0, b1);
    pushTri(a0, b1, a1);
  }

  // End caps.
  pushTri(
    [top[0][0] * side, topY, top[0][1]],
    [top[1][0] * side, topY, top[1][1]],
    [top[2][0] * side, topY, top[2][1]],
  );
  pushTri(
    [bottom[0][0] * side, bottomY, bottom[0][1]],
    [bottom[2][0] * side, bottomY, bottom[2][1]],
    [bottom[1][0] * side, bottomY, bottom[1][1]],
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

export function VoidScene() {
  const quality = useEffectiveQuality();
  const vortexCount = quality === 'high' ? 2600 : quality === 'balanced' ? 1700 : 900;
  const moteCount = quality === 'high' ? 380 : quality === 'balanced' ? 240 : 120;
  const starFieldCount = quality === 'high' ? 440 : quality === 'balanced' ? 320 : 200;
  const starBandCount = quality === 'high' ? 1400 : quality === 'balanced' ? 900 : 520;
  const dustCount = vortexCount + moteCount;

  const input = useWorldInput();
  const entrance = useEntrance(1.8);
  const report = useTelemetryReporter();
  const reducedMotion = usePrefersReducedMotion();
  const { camera } = useThree();

  const gateRef = useRef<THREE.Group>(null);
  const monolithRef = useRef<THREE.Group>(null);
  const leftRef = useRef<THREE.Mesh>(null);
  const rightRef = useRef<THREE.Mesh>(null);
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

  // halves[0] is the left half (seam on its +x edge), halves[1] the right.
  const halves = useMemo(() => [buildHalfPrism(-1), buildHalfPrism(1)] as const, []);

  useEffect(
    () => () => {
      halves[0].dispose();
      halves[1].dispose();
    },
    [halves],
  );

  const stoneMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STONE_VERTEX,
        fragmentShader: STONE_FRAGMENT,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uSeam: { value: 0 },
          uCollapse: { value: 0 },
          uPulse: { value: 0 },
          uBase: { value: new THREE.Color('#04060a') },
          uRim: { value: new THREE.Color('#a9c6e6') },
          uIce: { value: new THREE.Color('#dbe8f8') },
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
          uIce: { value: new THREE.Color('#cfe0f4') },
        },
      }),
    [],
  );

  const gateMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GATE_VERTEX,
        fragmentShader: GATE_FRAGMENT,
        uniforms: {
          uCollapse: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
          uBase: { value: new THREE.Color('#0b111b') },
          uRim: { value: new THREE.Color('#9cb8d8') },
          uIce: { value: new THREE.Color('#dbe8f8') },
        },
      }),
    [],
  );

  const voidMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX,
        fragmentShader: VOID_FRAGMENT,
        uniforms: {
          uCollapse: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
        },
      }),
    [],
  );

  const coronaMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX,
        fragmentShader: CORONA_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uCollapse: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
        },
      }),
    [],
  );

  const lensMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RING_VERTEX,
        fragmentShader: LENS_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uCollapse: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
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

  const seamCoreMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: SEAM_CORE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
          uCollapse: { value: 0 },
        },
      }),
    [],
  );

  const seamVeilMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: SEAM_VEIL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uSeam: { value: 0 },
          uPulse: { value: 0 },
        },
      }),
    [],
  );

  const nebulaMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERTEX,
        fragmentShader: NEBULA_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uStrength: { value: 0.5 },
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
      const mote = i >= vortexCount;
      kinds[i] = mote ? 1 : 0;
      angles[i] = random() * Math.PI * 2;
      radii[i] = mote ? random() : 2.95 + Math.pow(random(), 1.5) * 3.3;
      heights[i] = mote ? random() : (random() - 0.5) * 1.2;
      seeds[i] = random();
      sizes[i] = mote ? 0.8 + random() * 1.6 : 0.8 + random() * 2.0;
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
        uPointer: { value: new THREE.Vector2(0, 3.4) },
        uGravity: { value: 0.55 },
        uCollapse: { value: 0 },
        uSeam: { value: 0 },
        uPulse: { value: 0 },
      },
    });
    return { geo, mat };
  }, [dustCount, vortexCount]);

  const stars = useMemo(() => {
    const count = starFieldCount + starBandCount;
    const random = seededRandom(9091);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const kinds = new Float32Array(count);

    // Field stars scattered around the hall, mostly behind the gate.
    let i = 0;
    while (i < starFieldCount) {
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(random() * 2 - 1);
      const radius = 30 + random() * 18;
      const x = Math.sin(phi) * Math.cos(theta) * radius;
      const y = 6 + Math.cos(phi) * radius * 0.62;
      const z = Math.sin(phi) * Math.sin(theta) * radius - 8;
      if (z > -6) continue;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      seeds[i] = random();
      kinds[i] = 0;
      i += 1;
    }

    // A dense diagonal river of faint stars running behind the void.
    let b = 0;
    while (b < starBandCount) {
      const u = random() * Math.PI * 2;
      const g = (random() + random() + random() - 1.5) / 1.5;
      const lat = g * 0.085;
      const bx = Math.cos(lat) * Math.cos(u);
      const by = Math.sin(lat);
      const bz = Math.cos(lat) * Math.sin(u);
      const y1 = by * Math.cos(BAND_TILT_X) - bz * Math.sin(BAND_TILT_X);
      const z1 = by * Math.sin(BAND_TILT_X) + bz * Math.cos(BAND_TILT_X);
      const x2 = bx * Math.cos(BAND_TILT_Z) - y1 * Math.sin(BAND_TILT_Z);
      const y2 = bx * Math.sin(BAND_TILT_Z) + y1 * Math.cos(BAND_TILT_Z);
      const radius = 34 + random() * 14;
      const px = x2 * radius;
      const py = 6.5 + y2 * radius;
      const pz = z1 * radius - 8;
      if (pz > -8) continue;
      const idx = starFieldCount + b;
      positions[idx * 3] = px;
      positions[idx * 3 + 1] = py;
      positions[idx * 3 + 2] = pz;
      seeds[idx] = random();
      kinds[idx] = 1;
      b += 1;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));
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
  }, [starFieldCount, starBandCount]);

  useEffect(
    () => () => {
      dust.geo.dispose();
      dust.mat.dispose();
      stars.geo.dispose();
      stars.mat.dispose();
    },
    [dust, stars],
  );

  // Raymarched Mandelbox star-cluster lattice in the deep sky behind the black sun.
  const fractalMotion = useRef<MandelboxMotion>({
    camDist: 11.5,
    fov: 1.05,
    orbitX: 0.55,
    orbitY: 0.12,
    roll: -0.18,
    exposure: 0.95,
    centerClear: 0.48,
    centerRadius: 0.95,
    centerY: 0.14,
    centerScaleX: 0.95,
    centerScaleY: 1.15,
    bottomFade: 0.96,
    vignette: 0.65,
  });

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

    s.nx = damp(s.nx, inp.nx, 2.4, dt);
    s.ny = damp(s.ny, inp.ny, 2.4, dt);

    if (inp.down) {
      s.driftX = clamp(s.driftX - inp.dx * 0.006, -2.0, 2.0);
      s.driftY = clamp(s.driftY + inp.dy * 0.004, -0.8, 1.2);
    }
    s.zoom = clamp(s.zoom + inp.wheel * 0.0009, 0, 1);
    if (inp.tap > 0) s.pulse = 1;
    s.pulse = Math.max(0, s.pulse - dt * 2.2);
    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;
    inp.tap = 0;

    const holding = inp.down || inp.externalHold || inp.keys.has(' ');
    s.collapse = damp(s.collapse, holding ? 1 : 0, holding ? 2.6 : 1.6, dt);

    if (holding && s.collapse > 0.9) s.hold += dt;
    if (!holding) s.hold = 0;

    if (!s.discovered && s.hold > 1.85) {
      s.discovered = true;
      unlockFragment('void');
    }

    // The seam strains under a hard hold, then opens for good once found.
    const seamTarget = s.discovered
      ? 1
      : clamp((s.collapse - 0.55) / 0.45, 0, 1) * 0.3;
    s.seam = damp(s.seam, seamTarget, 1.8, dt);
    const pulse = s.pulse * s.pulse;
    const c = s.collapse;

    const e = easeOutCubic(entrance.current);
    camera.position.set(
      s.nx * 0.6 + s.driftX + (1 - e) * 0.25,
      2.75 + s.ny * 0.26 + s.driftY + (1 - e) * 0.7,
      11.9 - s.zoom * 2.4 + (1 - e) * 5.2,
    );
    target.set(0, 3.0 - c * 0.55, -0.7);
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera) {
      const fov = 40 + s.zoom * 1.6;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }

    if (gateRef.current) {
      gateRef.current.position.y = GATE_Y - c * HORIZON_DROP;
      gateRef.current.scale.set(1 + c * 0.35, 1 - c * 0.984, 1);
      // Square up to the camera as it collapses so it flattens into a true horizon.
      const face = (1 - c) * (1 - c);
      gateRef.current.rotation.set(
        (-s.ny * 0.09 + 0.035) * face,
        (0.2 + s.nx * 0.16 + Math.sin(time * 0.19) * 0.03) * face,
        0,
      );
    }

    if (horizonRef.current) {
      horizonRef.current.position.y = GATE_Y - c * HORIZON_DROP;
    }
    horizonMaterial.uniforms.uTime.value = time;
    horizonMaterial.uniforms.uStrength.value =
      c * c * (0.9 + s.seam * 0.3) + pulse * 0.25 * c;

    if (monolithRef.current) {
      monolithRef.current.position.y = MONO_Y + Math.sin(time * 0.42) * 0.045 - c * 0.06;
      monolithRef.current.rotation.y = s.nx * 0.16;
    }
    const gap = 0.013 + s.seam * 0.024 + pulse * 0.007;
    if (leftRef.current) leftRef.current.position.x = -gap;
    if (rightRef.current) rightRef.current.position.x = gap;

    stoneMaterial.uniforms.uTime.value = time;
    stoneMaterial.uniforms.uSeam.value = s.seam;
    stoneMaterial.uniforms.uCollapse.value = c;
    stoneMaterial.uniforms.uPulse.value = pulse;

    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uCollapse.value = c;
    floorMaterial.uniforms.uSeam.value = s.seam;
    floorMaterial.uniforms.uPulse.value = pulse;

    gateMaterial.uniforms.uCollapse.value = c;
    gateMaterial.uniforms.uSeam.value = s.seam;
    gateMaterial.uniforms.uPulse.value = pulse;

    voidMaterial.uniforms.uCollapse.value = c;
    voidMaterial.uniforms.uSeam.value = s.seam;
    voidMaterial.uniforms.uPulse.value = pulse;

    coronaMaterial.uniforms.uTime.value = time;
    coronaMaterial.uniforms.uCollapse.value = c;
    coronaMaterial.uniforms.uSeam.value = s.seam;
    coronaMaterial.uniforms.uPulse.value = pulse;

    lensMaterial.uniforms.uTime.value = time;
    lensMaterial.uniforms.uCollapse.value = c;
    lensMaterial.uniforms.uSeam.value = s.seam;
    lensMaterial.uniforms.uPulse.value = pulse;

    seamCoreMaterial.uniforms.uTime.value = time;
    seamCoreMaterial.uniforms.uSeam.value = s.seam;
    seamCoreMaterial.uniforms.uPulse.value = pulse;
    seamCoreMaterial.uniforms.uCollapse.value = c;

    seamVeilMaterial.uniforms.uTime.value = time;
    seamVeilMaterial.uniforms.uSeam.value = s.seam;
    seamVeilMaterial.uniforms.uPulse.value = pulse;

    nebulaMaterial.uniforms.uTime.value = time;
    nebulaMaterial.uniforms.uStrength.value = 0.42 + c * 0.12 + s.seam * 0.16 + pulse * 0.2;

    dust.mat.uniforms.uTime.value = time;
    dust.mat.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();
    dust.mat.uniforms.uPointer.value.set(s.nx * 4.8, 3.4 + s.ny * 3.4);
    dust.mat.uniforms.uCollapse.value = c;
    dust.mat.uniforms.uSeam.value = s.seam;
    dust.mat.uniforms.uPulse.value = pulse;

    stars.mat.uniforms.uTime.value = time;
    stars.mat.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();

    fractalMotion.current.orbitX = 0.55 + s.nx * 0.22 + time * 0.02 + s.driftX * 0.12;
    fractalMotion.current.orbitY = 0.12 + s.ny * 0.1 + s.driftY * 0.1;
    fractalMotion.current.heat = s.seam * 0.55 + pulse * 0.5;
    fractalMotion.current.exposure = 0.95 + c * 0.4 + s.seam * 0.15;
    fractalMotion.current.depth = c * 1.6 + s.zoom * 0.6;

    const rounded = Math.round(c * 20) * 5;
    report('Collapse', `${rounded}%`, c);

    if (Math.abs(c - s.tension) > 0.05) {
      s.tension = c;
      audioEngine.setTension(c);
    }
  });

  return (
    <>
      {/* Mirror tide */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -16]}>
        <planeGeometry args={[160, 160]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      {/* Deep nebula haze */}
      <mesh position={[0, 6.2, -26]}>
        <planeGeometry args={[84, 48]} />
        <primitive object={nebulaMaterial} attach="material" />
      </mesh>

      <MandelboxBackdrop motion={fractalMotion} />

      <points geometry={stars.geo} material={stars.mat} frustumCulled={false} />

      {/* Blue-amethyst raymarched star-cluster lattice behind the black sun */}

      {/* The Eclipse Gate */}
      <group ref={gateRef} position={[0, GATE_Y, GATE_Z]}>
        {/* The absence: a hole cut out of the sky */}
        <mesh>
          <circleGeometry args={[VOID_RADIUS, 128]} />
          <primitive object={voidMaterial} attach="material" />
        </mesh>
        {/* Corona */}
        <mesh position={[0, 0, 0.06]}>
          <ringGeometry args={[2.0, 2.62, 180, 1]} />
          <primitive object={coronaMaterial} attach="material" />
        </mesh>
        {/* Lensed starlight */}
        <mesh position={[0, 0, 0.02]}>
          <ringGeometry args={[2.78, 4.0, 220, 1]} />
          <primitive object={lensMaterial} attach="material" />
        </mesh>
        {/* Sculpted obsidian gate */}
        <mesh>
          <torusGeometry args={[GATE_RADIUS, GATE_TUBE, 20, 256]} />
          <primitive object={gateMaterial} attach="material" />
        </mesh>
        {/* Crisp rims */}
        <mesh>
          <torusGeometry args={[GATE_RADIUS - GATE_TUBE + 0.008, 0.008, 8, 220]} />
          <meshBasicMaterial color="#dbe8fa" toneMapped={false} transparent opacity={0.55} />
        </mesh>
        <mesh>
          <torusGeometry args={[GATE_RADIUS + GATE_TUBE - 0.006, 0.006, 8, 220]} />
          <meshBasicMaterial color="#9fb8d8" toneMapped={false} transparent opacity={0.4} />
        </mesh>
      </group>

      {/* Horizon line: the gate's edge-on remnant once it collapses. */}
      <mesh ref={horizonRef} position={[0, GATE_Y, GATE_Z + 0.45]}>
        <planeGeometry args={[12, 1.2]} />
        <primitive object={horizonMaterial} attach="material" />
      </mesh>

      {/* The monolith: two mirrored halves of faceted black glass */}
      <group ref={monolithRef} position={[0, MONO_Y, MONO_Z]}>
        <mesh ref={leftRef} geometry={halves[0]}>
          <primitive object={stoneMaterial} attach="material" />
        </mesh>
        <mesh ref={rightRef} geometry={halves[1]}>
          <primitive object={stoneMaterial} attach="material" />
        </mesh>
        {/* The light held between the halves */}
        <mesh position={[0, 0, -0.14]}>
          <planeGeometry args={[0.55, 5.0]} />
          <primitive object={seamCoreMaterial} attach="material" />
        </mesh>
        {/* Bloom veil over the seam */}
        <mesh position={[0, 0, 0.36]}>
          <planeGeometry args={[1.4, 5.5]} />
          <primitive object={seamVeilMaterial} attach="material" />
        </mesh>
      </group>

      <points geometry={dust.geo} material={dust.mat} frustumCulled={false} />
    </>
  );
}
