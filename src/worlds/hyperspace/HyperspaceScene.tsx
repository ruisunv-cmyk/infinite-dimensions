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
  seededRandom,
  useEntrance,
  usePrefersReducedMotion,
  useTelemetryReporter,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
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

const PROJECT_SCALE = 1.48;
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
): number {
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
  out[1] = y1 * factor * PROJECT_SCALE + 0.45;
  out[2] = z1 * factor * PROJECT_SCALE;
  return w1;
}

export function HyperspaceScene() {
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
    const edgeColors = new Float32Array(poly.edges.length * 6);
    const facePositions = new Float32Array(poly.faceTris.length * 3);
    const pointPositions = new Float32Array(poly.vertices.length * 3);
    const pointColors = new Float32Array(poly.vertices.length * 3);
    const beamPositions = new Float32Array(poly.vertices.length * 6);

    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
    edgeGeo.setAttribute('color', new THREE.BufferAttribute(edgeColors, 3));
    const faceGeo = new THREE.BufferGeometry();
    faceGeo.setAttribute('position', new THREE.BufferAttribute(facePositions, 3));
    const pointGeo = new THREE.BufferGeometry();
    pointGeo.setAttribute('position', new THREE.BufferAttribute(pointPositions, 3));
    pointGeo.setAttribute('color', new THREE.BufferAttribute(pointColors, 3));
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.BufferAttribute(beamPositions, 3));

    return {
      edgeGeo,
      faceGeo,
      pointGeo,
      beamGeo,
      edgePositions,
      edgeColors,
      facePositions,
      pointPositions,
      pointColors,
      beamPositions,
    };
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

  const wPalette = useMemo(
    () => ({
      far: new THREE.Color('#a64dff'),
      mid: new THREE.Color('#3b6cff'),
      near: new THREE.Color('#4fd8ff'),
      hot: new THREE.Color('#f4e7cf'),
      c: new THREE.Color(),
    }),
    [],
  );

  const lineMaterial = useDisposable(
    () =>
      new THREE.LineBasicMaterial({
        color: '#ffffff',
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const beamMaterial = useDisposable(
    () =>
      new THREE.LineBasicMaterial({
        color: '#7e6bb3',
        transparent: true,
        opacity: 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const faceMaterial = useDisposable(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#7e6bb3',
        transparent: true,
        opacity: 0.07,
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
        color: '#ffffff',
        vertexColors: true,
        size: 0.095,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );

  const dustGeo = useMemo(() => {
    const random = seededRandom(404);
    const count = 520;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (random() - 0.5) * 26;
      positions[i * 3 + 1] = (random() - 0.5) * 16;
      positions[i * 3 + 2] = -10 + random() * 18;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);
  useEffect(() => () => dustGeo.dispose(), [dustGeo]);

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
    const wValues = poly.vertices.map((vertex, index) => {
      const w = project4(vertex, s.ax, s.ay, s.dist, projected[index]);
      const t = clamp((w + 1.45) / 2.9, 0, 1);
      if (t < 0.5) {
        wPalette.c.copy(wPalette.far).lerp(wPalette.mid, t * 2);
      } else {
        wPalette.c.copy(wPalette.mid).lerp(wPalette.near, (t - 0.5) * 2);
      }
      wPalette.c.multiplyScalar(0.78 + t * 0.4);
      const o3 = index * 3;
      buffers.pointColors[o3] = wPalette.c.r;
      buffers.pointColors[o3 + 1] = wPalette.c.g;
      buffers.pointColors[o3 + 2] = wPalette.c.b;
      return wPalette.c.clone();
    });

    poly.edges.forEach(([a, b], index) => {
      const o = index * 6;
      buffers.edgePositions[o] = projected[a][0];
      buffers.edgePositions[o + 1] = projected[a][1];
      buffers.edgePositions[o + 2] = projected[a][2];
      buffers.edgePositions[o + 3] = projected[b][0];
      buffers.edgePositions[o + 4] = projected[b][1];
      buffers.edgePositions[o + 5] = projected[b][2];
      const ca = wValues[a];
      const cb = wValues[b];
      buffers.edgeColors[o] = ca.r;
      buffers.edgeColors[o + 1] = ca.g;
      buffers.edgeColors[o + 2] = ca.b;
      buffers.edgeColors[o + 3] = cb.r;
      buffers.edgeColors[o + 4] = cb.g;
      buffers.edgeColors[o + 5] = cb.b;
    });
    buffers.edgeGeo.getAttribute('position').needsUpdate = true;
    buffers.edgeGeo.getAttribute('color').needsUpdate = true;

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
    buffers.pointGeo.getAttribute('color').needsUpdate = true;
    buffers.beamGeo.getAttribute('position').needsUpdate = true;

    lineMaterial.opacity = 0.76 + s.crystal * 0.14;
    faceMaterial.opacity = 0.05 + s.crystal * 0.14;
    pointMaterial.size = 0.095 + s.crystal * 0.04;

    if (coreRef.current) {
      coreRef.current.rotation.y = time * 0.25;
      coreRef.current.rotation.x = Math.sin(time * 0.2) * 0.4;
      const coreScale = 1 + s.crystal * 0.35;
      coreRef.current.scale.setScalar(coreScale);
    }

    const e = easeOutCubic(entrance.current);
    camera.position.set(s.nx * 0.45 + (1 - e) * 0.2, 0.65 + s.ny * 0.3 + (1 - e) * 0.5, 11.2 + (1 - e) * 4.6);
    camera.lookAt(0, 0.45, 0);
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

        <group ref={coreRef} position={[0, 0.45, 0]}>
          <mesh>
            <icosahedronGeometry args={[0.34, 1]} />
            <meshBasicMaterial color="#d9c9f2" wireframe transparent opacity={0.75} toneMapped={false} />
          </mesh>
          <mesh>
            <octahedronGeometry args={[0.2, 0]} />
            <meshBasicMaterial color="#f7e8c8" transparent opacity={0.9} toneMapped={false} />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.09, 20, 20]} />
            <meshBasicMaterial color="#fff8e8" toneMapped={false} />
          </mesh>
        </group>
      </group>

      <lineSegments geometry={latticeGeo} position={[0, 0, 0]}>
        <lineBasicMaterial
          color="#6c8ca6"
          transparent
          opacity={0.32}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>

      <points geometry={dustGeo}>
        <pointsMaterial
          color="#9b95c9"
          size={0.045}
          sizeAttenuation
          transparent
          opacity={0.55}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </points>
    </>
  );
}
