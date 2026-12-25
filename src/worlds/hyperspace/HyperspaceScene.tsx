'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { audioEngine } from '@/audio/AudioEngine';
import { useWorldCommand } from '@/lib/commands';
import { unlockFragment } from '@/lib/discovery';
import {
  clamp,
  damp,
  easeOutCubic,
  useEntrance,
  usePrefersReducedMotion,
  useTelemetryReporter,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { MandelboxBackdrop, type MandelboxMotion } from '@/three/MandelboxBackdrop';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

interface Polytope {
  name: string;
  vertices: number[][];
  edges: Array<[number, number]>;
  faceTris: number[];
}

function buildPolytope(
  name: string,
  vertices: number[][],
  isEdge: (a: number[], b: number[]) => boolean,
  faceMode: 'squares' | 'triangles',
): Polytope {
  const n = vertices.length;
  const edges: Array<[number, number]> = [];
  const adj = Array.from({ length: n }, () => new Set<number>());
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (isEdge(vertices[i], vertices[j])) {
        edges.push([i, j]);
        adj[i].add(j);
        adj[j].add(i);
      }
    }
  }
  const faceTris: number[] = [];
  const isClique = (indices: number[]) => {
    for (let a = 0; a < indices.length; a += 1) {
      for (let b = a + 1; b < indices.length; b += 1) {
        if (!adj[indices[a]].has(indices[b])) return false;
      }
    }
    return true;
  };
  if (faceMode === 'squares') {
    for (let a = 0; a < n; a += 1) {
      for (let b = a + 1; b < n; b += 1) {
        for (let c = b + 1; c < n; c += 1) {
          for (let d = c + 1; d < n; d += 1) {
            if (isClique([a, b, c, d])) faceTris.push(a, b, c, a, c, d);
          }
        }
      }
    }
  } else {
    for (let a = 0; a < n; a += 1) {
      for (let b = a + 1; b < n; b += 1) {
        for (let c = b + 1; c < n; c += 1) {
          if (isClique([a, b, c])) faceTris.push(a, b, c);
        }
      }
    }
  }
  return { name, vertices, edges, faceTris };
}

const dot4 = (a: number[], b: number[]) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

function buildTesseract(): Polytope {
  const vertices: number[][] = [];
  for (let mask = 0; mask < 16; mask += 1) {
    vertices.push([
      mask & 1 ? 1 : -1,
      mask & 2 ? 1 : -1,
      mask & 4 ? 1 : -1,
      mask & 8 ? 1 : -1,
    ]);
  }
  return buildPolytope('Tesseract', vertices, (a, b) => dot4(a, b) === 2, 'squares');
}

function buildSixteenCell(): Polytope {
  const vertices: number[][] = [];
  for (let axis = 0; axis < 4; axis += 1) {
    for (const sign of [-1, 1]) {
      const v = [0, 0, 0, 0];
      v[axis] = sign;
      vertices.push(v);
    }
  }
  return buildPolytope('16-cell', vertices, (a, b) => Math.abs(dot4(a, b)) < 0.01, 'triangles');
}

function buildTwentyFourCell(): Polytope {
  const vertices: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    for (let j = i + 1; j < 4; j += 1) {
      for (const si of [-1, 1]) {
        for (const sj of [-1, 1]) {
          const v = [0, 0, 0, 0];
          v[i] = si;
          v[j] = sj;
          vertices.push(v);
        }
      }
    }
  }
  return buildPolytope('24-cell', vertices, (a, b) => Math.abs(dot4(a, b) - 1) < 0.01, 'triangles');
}

const POLYTOPES: Polytope[] = [buildTesseract(), buildSixteenCell(), buildTwentyFourCell()];
export const POLYTOPE_NAMES = POLYTOPES.map((poly) => poly.name);

const PROJECT_SCALE = 1.75;
const FLOOR_Y = -3.35;

function createLatticeGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const radii = [1.9, 3.5, 5.2, 6.8];
  radii.forEach((radius, ringIndex) => {
    const segments = 96;
    for (let i = 0; i < segments; i += 1) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      positions.push(
        Math.cos(a0) * radius,
        FLOOR_Y,
        Math.sin(a0) * radius,
        Math.cos(a1) * radius,
        FLOOR_Y,
        Math.sin(a1) * radius,
      );
    }
    if (ringIndex === 1) {
      for (let i = 0; i < 24; i += 1) {
        const angle = (i / 24) * Math.PI * 2;
        positions.push(
          Math.cos(angle) * 0.7,
          FLOOR_Y,
          Math.sin(angle) * 0.7,
          Math.cos(angle) * 6.8,
          FLOOR_Y,
          Math.sin(angle) * 6.8,
        );
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

function project4(
  v: number[],
  ax: number,
  ay: number,
  distance: number,
  out: [number, number, number],
): void {
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const x1 = v[0] * cx - v[3] * sx;
  const w1 = v[0] * sx + v[3] * cx;
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const y1 = v[1] * cy - v[2] * sy;
  const z1 = v[1] * sy + v[2] * cy;
  const factor = distance / Math.max(0.35, distance - w1 * 0.92);
  out[0] = x1 * factor * PROJECT_SCALE;
  out[1] = y1 * factor * PROJECT_SCALE + 0.55;
  out[2] = z1 * factor * PROJECT_SCALE;
}

const POLY_STIPPLE_VERTEX = /* glsl */ `
attribute vec4 aPos4;
attribute float aTrap;
attribute float aSeed;
attribute float aKind;
uniform float uAx;
uniform float uAy;
uniform float uDist;
uniform float uTime;
uniform float uPixelRatio;
uniform float uCrystal;
uniform float uMorph;
varying float vTrap;
varying float vSeed;
varying float vKind;
void main() {
  vSeed = aSeed;
  vKind = aKind;
  vTrap = aTrap + (aPos4.w * 0.35) + uMorph * 0.8;

  float cx = cos(uAx);
  float sx = sin(uAx);
  float x1 = aPos4.x * cx - aPos4.w * sx;
  float w1 = aPos4.x * sx + aPos4.w * cx;
  float cy = cos(uAy);
  float sy = sin(uAy);
  float y1 = aPos4.y * cy - aPos4.z * sy;
  float z1 = aPos4.y * sy + aPos4.z * cy;
  float factor = uDist / max(0.35, uDist - w1 * 0.92);
  vec3 p = vec3(x1, y1, z1) * factor * 1.75 + vec3(0.0, 0.55, 0.0);

  // Unfolding into higher dimensions gently shears the star lattice.
  float ang = uMorph * 0.9 * (0.4 + p.y * 0.08);
  float ca = cos(ang);
  float sa = sin(ang);
  p.xz = mat2(ca, -sa, sa, ca) * p.xz;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float isVertex = step(0.5, aKind) * (1.0 - step(1.5, aKind));
  float isFace = step(1.5, aKind);
  float sparkBoost = step(0.88, aSeed) * 0.45;
  float sz = (1.05 + fract(aSeed * 23.1) * 0.95) * (1.0 + isVertex * 0.35 + sparkBoost + uCrystal * 0.3);
  sz *= mix(1.0, 0.78, isFace);
  gl_PointSize = clamp(sz * uPixelRatio * (17.0 / max(2.0, -mv.z)), 1.0, 4.6);
}
`;

const POLY_STIPPLE_FRAGMENT = /* glsl */ `
precision highp float;
varying float vTrap;
varying float vSeed;
varying float vKind;
uniform float uTime;
uniform float uCrystal;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float core = 1.0 - smoothstep(0.08, 0.5, d);

  vec3 blue = vec3(0.06, 0.3, 1.0);
  vec3 periwinkle = vec3(0.24, 0.36, 1.0);
  vec3 amethyst = vec3(0.42, 0.07, 1.0);
  vec3 silver = vec3(0.88, 0.94, 1.0);

  float band = 0.5 + 0.5 * sin(vTrap * 4.2 + vSeed * 2.4);
  vec3 body = mix(blue, periwinkle, smoothstep(0.0, 0.45, band));
  body = mix(body, amethyst, smoothstep(0.5, 0.95, band));
  float isFace = step(1.5, vKind);
  body *= mix(1.0, 0.55, isFace);

  float spark = step(0.88, vSeed + uCrystal * 0.04);
  vec3 col = mix(body * 1.35, silver * 1.9, spark);

  float tw = 0.78 + 0.22 * sin(uTime * (0.9 + vSeed) + vSeed * 47.0);
  float alphaScale = mix(0.95, 0.2, isFace);
  float a = core * tw * alphaScale * (0.82 + 0.18 * spark);
  gl_FragColor = vec4(col, a);
}
`;

function createPolytopeStippleGeometry(poly: Polytope, targetTotal: number): THREE.BufferGeometry {
  const faceCount = Math.floor(poly.faceTris.length / 3);
  const hasFaces = faceCount > 0;
  // Polytopes without 4-cliques (e.g. tesseract) have no 2D faces; fold that
  // share into the edge strands. Avoid 0 * Infinity = NaN buffer lengths.
  const edgeTotal = Math.floor(targetTotal * (hasFaces ? 0.74 : 0.84));
  const faceTotal = hasFaces ? Math.floor(targetTotal * 0.12) : 0;
  const vertexTotal = Math.floor(targetTotal * (hasFaces ? 0.14 : 0.16));
  const perEdge = Math.max(40, Math.floor(edgeTotal / poly.edges.length));
  const perVertex = Math.max(40, Math.floor(vertexTotal / poly.vertices.length));
  const perFace = hasFaces ? Math.max(20, Math.floor(faceTotal / faceCount)) : 0;
  const count =
    poly.edges.length * perEdge + poly.vertices.length * perVertex + faceCount * perFace;

  const pos3 = new Float32Array(count * 3);
  const pos4 = new Float32Array(count * 4);
  const traps = new Float32Array(count);
  const seeds = new Float32Array(count);
  const kinds = new Float32Array(count);

  let s = 7331 + poly.vertices.length * 97 + poly.edges.length;
  const random = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  let i = 0;
  const push = (vx: number, vy: number, vz: number, vw: number, kind: number) => {
    pos4[i * 4] = vx;
    pos4[i * 4 + 1] = vy;
    pos4[i * 4 + 2] = vz;
    pos4[i * 4 + 3] = vw;
    pos3[i * 3] = vx * 1.75;
    pos3[i * 3 + 1] = vy * 1.75 + 0.55;
    pos3[i * 3 + 2] = vz * 1.75;
    traps[i] = 0.9 + Math.hypot(vx, vz) * 0.75 + Math.abs(vw) * 0.65 + (kind === 1 ? 0.35 : 0);
    seeds[i] = random();
    kinds[i] = kind;
    i += 1;
  };

  poly.edges.forEach(([a, b]) => {
    const va = poly.vertices[a];
    const vb = poly.vertices[b];
    for (let k = 0; k < perEdge; k += 1) {
      const t = (k + random()) / perEdge;
      const jx = (random() - 0.5) * 0.016;
      const jy = (random() - 0.5) * 0.016;
      const jz = (random() - 0.5) * 0.016;
      const jw = (random() - 0.5) * 0.016;
      push(
        va[0] + (vb[0] - va[0]) * t + jx,
        va[1] + (vb[1] - va[1]) * t + jy,
        va[2] + (vb[2] - va[2]) * t + jz,
        va[3] + (vb[3] - va[3]) * t + jw,
        0,
      );
    }
  });

  for (let f = 0; f < poly.faceTris.length; f += 3) {
    const va = poly.vertices[poly.faceTris[f]];
    const vb = poly.vertices[poly.faceTris[f + 1]];
    const vc = poly.vertices[poly.faceTris[f + 2]];
    for (let k = 0; k < perFace; k += 1) {
      let u = random();
      let v = random();
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      const w = 1 - u - v;
      push(
        va[0] * w + vb[0] * u + vc[0] * v,
        va[1] * w + vb[1] * u + vc[1] * v,
        va[2] * w + vb[2] * u + vc[2] * v,
        va[3] * w + vb[3] * u + vc[3] * v,
        2,
      );
    }
  }

  poly.vertices.forEach((v) => {
    for (let k = 0; k < perVertex; k += 1) {
      // Star-cluster knot at each 4D vertex.
      const r = Math.pow(random(), 1.8) * 0.16;
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(random() * 2 - 1);
      push(
        v[0] + Math.sin(phi) * Math.cos(theta) * r,
        v[1] + Math.cos(phi) * r,
        v[2] + Math.sin(phi) * Math.sin(theta) * r,
        v[3] + (random() - 0.5) * r * 1.6,
        1,
      );
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos3, 3));
  geo.setAttribute('aPos4', new THREE.BufferAttribute(pos4, 4));
  geo.setAttribute('aTrap', new THREE.BufferAttribute(traps, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));
  return geo;
}

export function HyperspaceScene() {
  const quality = useEffectiveQuality();
  const input = useWorldInput();
  const reducedMotion = usePrefersReducedMotion();
  const entrance = useEntrance(1.9);
  const report = useTelemetryReporter();
  const { camera } = useThree();
  const [shapeIndex, setShapeIndex] = useState(0);
  const shapeRef = useRef(0);
  const lineRef = useRef<THREE.LineSegments>(null);
  const beamRef = useRef<THREE.LineSegments>(null);
  const pointsRef = useRef<THREE.Points>(null);
  const facesRef = useRef<THREE.Mesh>(null);
  const coreRef = useRef<THREE.Group>(null);

  const state = useRef({
    ax: 0.35,
    ay: 0.18,
    targetAx: 0.35,
    targetAy: 0.18,
    dist: 4.4,
    targetDist: 4.4,
    hold: 0,
    discovered: false,
    crystal: 0,
    nx: 0,
    ny: 0,
    tension: -1,
  });

  const poly = POLYTOPES[shapeIndex];
  const buffers = useMemo(() => {
    const edgePositions = new Float32Array(poly.edges.length * 6);
    const facePositions = new Float32Array(poly.faceTris.length * 3);
    const pointPositions = new Float32Array(poly.vertices.length * 3);
    const beamPositions = new Float32Array(poly.vertices.length * 6);

    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
    const faceGeo = new THREE.BufferGeometry();
    faceGeo.setAttribute('position', new THREE.BufferAttribute(facePositions, 3));
    const pointGeo = new THREE.BufferGeometry();
    pointGeo.setAttribute('position', new THREE.BufferAttribute(pointPositions, 3));
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(beamPositions, 3));

    return { edgeGeo, faceGeo, pointGeo, beamGeo, edgePositions, facePositions, pointPositions, beamPositions };
  }, [poly]);

  useEffect(
    () => () => {
      buffers.edgeGeo.dispose();
      buffers.faceGeo.dispose();
      buffers.pointGeo.dispose();
      buffers.beamGeo.dispose();
    },
    [buffers],
  );

  const latticeGeo = useMemo(() => createLatticeGeometry(), []);
  useEffect(() => () => latticeGeo.dispose(), [latticeGeo]);

  const lineMaterial = useDisposable(
    () =>
      new THREE.LineBasicMaterial({
        color: '#6c8cff',
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const beamMaterial = useDisposable(
    () =>
      new THREE.LineBasicMaterial({
        color: '#3b52b8',
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const faceMaterial = useDisposable(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#2236a8',
        transparent: true,
        opacity: 0.025,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const pointMaterial = useDisposable(
    () =>
      new THREE.PointsMaterial({
        color: '#bcd0ff',
        size: 0.035,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );

  const stippleCount = quality === 'high' ? 64000 : quality === 'balanced' ? 40000 : 18000;
  const polyStipple = useMemo(() => {
    const geo = createPolytopeStippleGeometry(poly, stippleCount);
    const mat = new THREE.ShaderMaterial({
      vertexShader: POLY_STIPPLE_VERTEX,
      fragmentShader: POLY_STIPPLE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uAx: { value: 0.35 },
        uAy: { value: 0.18 },
        uDist: { value: 4.4 },
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uCrystal: { value: 0 },
        uMorph: { value: 0 },
      },
    });
    return { geo, mat };
  }, [poly, stippleCount]);
  useEffect(
    () => () => {
      polyStipple.geo.dispose();
      polyStipple.mat.dispose();
    },
    [polyStipple],
  );

  // Real-time raymarched Mandelbox space surrounding the 4D polytope: dragging
  // and changing projection distance folds the fractal lattice itself.
  const fractalMotion = useRef<MandelboxMotion>({
    camDist: 10.5,
    fov: 1.1,
    orbitX: 0.35,
    orbitY: 0.2,
    roll: 0.25,
    exposure: 1.3,
    centerClear: 0.5,
    centerRadius: 1.05,
    centerScaleX: 0.82,
    centerScaleY: 1.0,
    bottomFade: 0.8,
    vignette: 0.55,
  });

  useWorldCommand('hyperspace', (command, payload) => {
    const s = state.current;
    if (command === 'set-shape' && typeof payload === 'number' && payload >= 0 && payload < POLYTOPES.length) {
      shapeRef.current = payload;
      setShapeIndex(payload);
    }
    if (command === 'cycle-shape') {
      const next = (shapeRef.current + 1) % POLYTOPES.length;
      shapeRef.current = next;
      setShapeIndex(next);
    }
    if (command === 'project-in') s.targetDist = clamp(s.targetDist - 1.5, 2.2, 12);
    if (command === 'project-out') s.targetDist = clamp(s.targetDist + 1.5, 2.2, 12);
    if (command === 'hold-start') input.current.externalHold = true;
    if (command === 'hold-end') input.current.externalHold = false;
    if (command === 'reset') {
      s.targetAx = 0.35;
      s.targetAy = 0.18;
      s.targetDist = 4.4;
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

    if (inp.down) {
      s.targetAx += inp.dx * 0.0064;
      s.targetAy = clamp(s.targetAy + inp.dy * 0.0052, -2.4, 2.4);
    }
    s.targetDist = clamp(s.targetDist + inp.wheel * 0.011, 2.2, 12);
    if (inp.keys.has('arrowleft') || inp.keys.has('a')) s.targetAx -= dt * 0.85;
    if (inp.keys.has('arrowright') || inp.keys.has('d')) s.targetAx += dt * 0.85;
    if (inp.keys.has('arrowup') || inp.keys.has('w')) s.targetAy = clamp(s.targetAy + dt * 0.6, -2.4, 2.4);
    if (inp.keys.has('arrowdown') || inp.keys.has('s')) s.targetAy = clamp(s.targetAy - dt * 0.6, -2.4, 2.4);
    if (inp.keys.has('[')) s.targetDist = clamp(s.targetDist - dt * 3.2, 2.2, 12);
    if (inp.keys.has(']')) s.targetDist = clamp(s.targetDist + dt * 3.2, 2.2, 12);

    if (inp.tap > 0) {
      const next = (shapeRef.current + 1) % POLYTOPES.length;
      shapeRef.current = next;
      setShapeIndex(next);
      inp.tap = 0;
    }
    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;

    if (!inp.down && !reducedMotion.current) s.targetAx += dt * 0.07;
    s.ax = damp(s.ax, s.targetAx, 3.4, dt);
    s.ay = damp(s.ay, s.targetAy, 3.4, dt);
    s.dist = damp(s.dist, s.targetDist, 2.8, dt);
    s.nx = damp(s.nx, inp.nx, 2.2, dt);
    s.ny = damp(s.ny, inp.ny, 2.2, dt);

    const holding = inp.down || inp.externalHold || inp.keys.has(' ');
    if (holding && s.dist >= 11.1 && !s.discovered) {
      s.hold += dt;
      if (s.hold > 1.15) {
        s.discovered = true;
        unlockFragment('hyperspace');
      }
    } else if (!holding || s.dist < 11.1) {
      s.hold = Math.max(0, s.hold - dt * 1.6);
    }
    const crystalTarget = s.discovered
      ? 1
      : holding && s.dist >= 11.1
        ? Math.min(1, s.hold / 1.15) * 0.75
        : 0;
    s.crystal = damp(s.crystal, crystalTarget, 3, dt);

    const projected: Array<[number, number, number]> = poly.vertices.map(() => [0, 0, 0]);
    poly.vertices.forEach((vertex, index) => {
      project4(vertex, s.ax, s.ay, s.dist, projected[index]);
    });

    poly.edges.forEach(([a, b], index) => {
      const o = index * 6;
      buffers.edgePositions[o] = projected[a][0];
      buffers.edgePositions[o + 1] = projected[a][1];
      buffers.edgePositions[o + 2] = projected[a][2];
      buffers.edgePositions[o + 3] = projected[b][0];
      buffers.edgePositions[o + 4] = projected[b][1];
      buffers.edgePositions[o + 5] = projected[b][2];
    });
    buffers.edgeGeo.getAttribute('position').needsUpdate = true;

    poly.faceTris.forEach((vertexIndex, index) => {
      const p = projected[vertexIndex];
      buffers.facePositions[index * 3] = p[0];
      buffers.facePositions[index * 3 + 1] = p[1];
      buffers.facePositions[index * 3 + 2] = p[2];
    });
    buffers.faceGeo.getAttribute('position').needsUpdate = true;

    poly.vertices.forEach((_, index) => {
      const p = projected[index];
      buffers.pointPositions[index * 3] = p[0];
      buffers.pointPositions[index * 3 + 1] = p[1];
      buffers.pointPositions[index * 3 + 2] = p[2];
      const o = index * 6;
      buffers.beamPositions[o] = p[0];
      buffers.beamPositions[o + 1] = p[1];
      buffers.beamPositions[o + 2] = p[2];
      buffers.beamPositions[o + 3] = p[0] * 0.55;
      buffers.beamPositions[o + 4] = FLOOR_Y;
      buffers.beamPositions[o + 5] = p[2] * 0.55;
    });
    buffers.pointGeo.getAttribute('position').needsUpdate = true;
    buffers.beamGeo.getAttribute('position').needsUpdate = true;

    lineMaterial.opacity = 0.28 + s.crystal * 0.26;
    faceMaterial.opacity = 0.035 + s.crystal * 0.06;
    pointMaterial.size = 0.05 + s.crystal * 0.03;

    const morph = clamp((s.dist - 5.2) / 7.2, 0, 1) * 0.65 + s.crystal * 0.35;
    const polyU = polyStipple.mat.uniforms;
    polyU.uAx.value = s.ax;
    polyU.uAy.value = s.ay;
    polyU.uDist.value = s.dist;
    polyU.uTime.value = time;
    polyU.uPixelRatio.value = Math.min(frameState.gl.getPixelRatio(), 1.5);
    polyU.uCrystal.value = s.crystal;
    polyU.uMorph.value = morph;

    fractalMotion.current.orbitX = 0.35 + s.ax * 0.45 + s.nx * 0.12;
    fractalMotion.current.orbitY = 0.2 + s.ay * 0.35;
    fractalMotion.current.roll = 0.25 + s.ax * 0.08;
    fractalMotion.current.depth = clamp((s.dist - 4.4) / 7.6, 0, 1) * 3.4 + s.crystal * 1.5;
    fractalMotion.current.fold = s.crystal * 0.5 + morph * 0.3;
    fractalMotion.current.heat = s.crystal * 0.9;
    fractalMotion.current.exposure = 1.3 + clamp((s.dist - 4.4) / 7.6, 0, 1) * 0.3 + s.crystal * 0.35;
    fractalMotion.current.centerClear = 0.5 - s.crystal * 0.15;

    if (coreRef.current) {
      coreRef.current.rotation.y = time * 0.25;
      coreRef.current.rotation.x = Math.sin(time * 0.2) * 0.4;
      const coreScale = 1 + s.crystal * 0.35;
      coreRef.current.scale.setScalar(coreScale);
    }

    const e = easeOutCubic(entrance.current);
    const aspect = frameState.size.width / Math.max(1, frameState.size.height);
    const portraitPull = aspect < 1 ? Math.min(1.9, 0.72 / Math.max(aspect, 0.35)) : 1;
    camera.position.set(
      s.nx * 0.45 + (1 - e) * 0.2,
      0.7 + s.ny * 0.3 + (1 - e) * 0.5,
      10.4 * portraitPull + (1 - e) * 4.6,
    );
    camera.lookAt(0, 0.55, 0);
    if (camera instanceof THREE.PerspectiveCamera) {
      const fov = 42;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }

    report('Projection distance', `${s.dist.toFixed(1)} / 12.0`, (s.dist - 2.2) / 9.8);

    const tension = Math.max((s.dist - 2.2) / 9.8, s.crystal);
    if (Math.abs(tension - s.tension) > 0.05) {
      s.tension = tension;
      audioEngine.setTension(tension);
    }
  });

  return (
    <>
      <ambientLight intensity={0.6} color="#a9a4c8" />
      <directionalLight position={[4, 8, 7]} intensity={1.2} color="#e8e3f7" />
      <pointLight position={[0, 1, 2]} intensity={35} distance={20} decay={2} color="#b7a5ec" />

      <group position={[0, 0, 0]}>
        <lineSegments ref={beamRef} geometry={buffers.beamGeo} frustumCulled={false}>
          <primitive object={beamMaterial} attach="material" />
        </lineSegments>

        <mesh ref={facesRef} geometry={buffers.faceGeo} frustumCulled={false}>
          <primitive object={faceMaterial} attach="material" />
        </mesh>

        <lineSegments ref={lineRef} geometry={buffers.edgeGeo} frustumCulled={false}>
          <primitive object={lineMaterial} attach="material" />
        </lineSegments>

        <points ref={pointsRef} geometry={buffers.pointGeo} frustumCulled={false}>
          <primitive object={pointMaterial} attach="material" />
        </points>

        <points geometry={polyStipple.geo} material={polyStipple.mat} frustumCulled={false} />

        <group ref={coreRef} position={[0, 0.55, 0]}>
          <mesh>
            <icosahedronGeometry args={[0.28, 1]} />
            <meshBasicMaterial color="#8ea8ff" wireframe toneMapped={false} />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.08, 20, 20]} />
            <meshBasicMaterial color="#e6eeff" toneMapped={false} />
          </mesh>
        </group>
      </group>

      <lineSegments geometry={latticeGeo} position={[0, 0, 0]}>
        <lineBasicMaterial
          color="#3558c8"
          transparent
          opacity={0.24}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>

      <MandelboxBackdrop motion={fractalMotion} />
    </>
  );
}
