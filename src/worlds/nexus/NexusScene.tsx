'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { WORLD_LIST } from '@/content/worlds';
import { NOISE_2D } from '@/three/glsl';
import {
  clamp,
  damp,
  easeOutCubic,
  seededRandom,
  useEntrance,
  usePrefersReducedMotion,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { MandelboxBackdrop, type MandelboxMotion } from '@/three/MandelboxBackdrop';
import { useAllFragmentsFound, useDiscoveryStore } from '@/state/discoveryStore';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import { navigateTo } from '@/lib/navigation';
import type { WorldMeta } from '@/types/universe';
import { StillPointCore } from '@/worlds/nexus/StillPointCore';

const GATE_RADIUS = 7.0;
const GATE_Y = 3.3;

const GATE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const GATE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uSeed;
uniform float uHover;
uniform float uFound;
uniform vec3 uAccent;
uniform vec3 uSecondary;
uniform vec3 uCore;
${NOISE_2D}
void main() {
  vec2 p = vUv - 0.5;
  float t = uTime * 0.16 + uSeed * 10.0;
  float n = fbm(p * 3.1 + vec2(t, -t * 0.7));
  float n2 = fbm(p * 6.2 - vec2(t * 1.2, t * 0.8) + n * 1.6);
  float bands = 0.5 + 0.5 * sin((p.y + n * 0.26) * 24.0 + uTime * 0.3 + uSeed * 6.0);
  float radial = length(p * vec2(1.0, 0.58));
  float veil = smoothstep(0.43, 0.04, radial + (n - 0.5) * 0.16);
  float edgeX = smoothstep(0.5, 0.24, abs(p.x));
  float edgeY = smoothstep(0.5, 0.26, abs(p.y));
  float seam = exp(-abs(p.x) * 20.0) * smoothstep(0.5, 0.08, abs(p.y));
  float horizon = exp(-abs(p.y + 0.06) * 26.0) * smoothstep(0.5, 0.2, abs(p.x));
  vec3 col = mix(uAccent, uSecondary, smoothstep(0.15, 0.85, n));
  col = mix(col, uCore, smoothstep(0.52, 0.96, n2) * 0.55 + bands * 0.1);
  col += uCore * seam * 0.55 + uAccent * horizon * 0.4;
  float alpha = (0.03 + veil * 0.56 + bands * 0.06 * veil) * edgeX * edgeY;
  alpha *= 0.62 + uHover * 0.38;
  col *= 0.8 + uHover * 1.05 + uFound * 0.2;
  gl_FragColor = vec4(col, alpha);
}
`;

const STAR_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aSize;
uniform float uTime;
uniform float uPixelRatio;
varying float vSeed;
void main() {
  vSeed = aSeed;
  vec3 p = position;
  p.y += sin(uTime * 0.22 + aSeed * 24.0) * 0.28;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelRatio * (150.0 / -mv.z), 1.0, 5.5);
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
  float a = smoothstep(0.5, 0.0, d);
  vec3 col = mix(vec3(0.42, 0.55, 0.68), vec3(0.93, 0.92, 0.89), smoothstep(0.2, 0.9, vSeed));
  float twinkle = 0.55 + 0.45 * sin(uTime * 0.7 + vSeed * 40.0);
  gl_FragColor = vec4(col, a * a * 0.8 * twinkle);
}
`;

function StarField({ count }: { count: number }) {
  const group = useRef<THREE.Group>(null);
  const geometry = useMemo(() => {
    const random = seededRandom(42);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2;
      const radius = 5 + random() * 12;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = 0.4 + random() * 9;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      seeds[i] = random();
      sizes[i] = 1 + random() * 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    return geo;
  }, [count]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  const material = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERTEX,
        fragmentShader: STAR_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: 1.4 },
        },
      }),
    [],
  );

  useFrame((state, delta) => {
    material.uniforms.uTime.value += delta;
    material.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
    if (group.current) group.current.rotation.y += delta * 0.012;
  });

  return (
    <group ref={group}>
      <points geometry={geometry} frustumCulled={false}>
        <primitive object={material} attach="material" />
      </points>
    </group>
  );
}

function Gate({
  meta,
  index,
  active,
  found,
}: {
  meta: WorldMeta;
  index: number;
  active: boolean;
  found: boolean;
}) {
  const angle = -Math.PI / 2 + (index * Math.PI * 2) / WORLD_LIST.length;
  const x = Math.cos(angle) * GATE_RADIUS;
  const z = Math.sin(angle) * GATE_RADIUS;
  const rotationY = Math.atan2(-x, -z);
  const setHoveredWorld = useUniverseStore((state) => state.setHoveredWorld);

  const material = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GATE_VERTEX,
        fragmentShader: GATE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: index + 1 },
          uHover: { value: 0 },
          uFound: { value: found ? 1 : 0 },
          uAccent: { value: new THREE.Color(meta.accent) },
          uSecondary: { value: new THREE.Color(meta.accent2) },
          uCore: { value: new THREE.Color(meta.core) },
        },
      }),
    [index, meta.accent, meta.accent2, meta.core],
  );

  useFrame((state, delta) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
    material.uniforms.uHover.value = damp(
      material.uniforms.uHover.value,
      active ? 1 : 0,
      5,
      Math.min(delta, 0.05),
    );
    material.uniforms.uFound.value = damp(
      material.uniforms.uFound.value,
      found ? 1 : 0,
      2,
      Math.min(delta, 0.05),
    );
  });

  return (
    <group position={[x, GATE_Y, z]} rotation={[0, rotationY, 0]}>
      <mesh position={[-1.52, 0, 0]}>
        <boxGeometry args={[0.34, 6.4, 0.62]} />
        <meshStandardMaterial color="#0c0f14" metalness={0.88} roughness={0.26} />
      </mesh>
      <mesh position={[1.52, 0, 0]}>
        <boxGeometry args={[0.34, 6.4, 0.62]} />
        <meshStandardMaterial color="#0c0f14" metalness={0.88} roughness={0.26} />
      </mesh>
      <mesh position={[0, 3.02, 0]}>
        <boxGeometry args={[3.5, 0.36, 0.66]} />
        <meshStandardMaterial color="#0c0f14" metalness={0.88} roughness={0.26} />
      </mesh>
      <mesh position={[0, -3.02, 0]}>
        <boxGeometry args={[3.7, 0.2, 0.82]} />
        <meshStandardMaterial color="#090b0f" metalness={0.8} roughness={0.32} />
      </mesh>

      <mesh position={[-1.33, 0, 0.33]}>
        <boxGeometry args={[0.028, 5.8, 0.03]} />
        <meshBasicMaterial color={meta.accent} transparent opacity={active ? 0.95 : 0.5} toneMapped={false} />
      </mesh>
      <mesh position={[1.33, 0, 0.33]}>
        <boxGeometry args={[0.028, 5.8, 0.03]} />
        <meshBasicMaterial color={meta.accent} transparent opacity={active ? 0.95 : 0.5} toneMapped={false} />
      </mesh>
      <mesh position={[0, 2.82, 0.34]}>
        <boxGeometry args={[2.7, 0.02, 0.03]} />
        <meshBasicMaterial color={meta.core} transparent opacity={active ? 0.95 : 0.42} toneMapped={false} />
      </mesh>

      <mesh position={[0, 0, 0.02]}>
        <planeGeometry args={[2.5, 5.6]} />
        <primitive object={material} attach="material" />
      </mesh>

      <mesh
        position={[0, 0, 0.42]}
        onPointerOver={(event) => {
          event.stopPropagation();
          setHoveredWorld(meta.id);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(event) => {
          event.stopPropagation();
          if (useUniverseStore.getState().hoveredWorld === meta.id) {
            setHoveredWorld(null);
          }
          document.body.style.cursor = '';
        }}
        onClick={(event) => {
          event.stopPropagation();
          document.body.style.cursor = '';
          navigateTo(meta.id);
        }}
      >
        <planeGeometry args={[3.1, 6.3]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function RadialLines() {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    for (let i = 0; i < 24; i += 1) {
      const angle = (i / 24) * Math.PI * 2;
      const inner = i % 2 === 0 ? 7.6 : 9.2;
      positions.push(
        Math.cos(angle) * inner,
        0.03,
        Math.sin(angle) * inner,
        Math.cos(angle) * 12,
        0.03,
        Math.sin(angle) * 12,
      );
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#334355" transparent opacity={0.45} />
    </lineSegments>
  );
}

export function NexusScene() {
  const quality = useEffectiveQuality();
  const input = useWorldInput();
  const reducedMotion = usePrefersReducedMotion();
  const entrance = useEntrance(2.0);
  const { camera } = useThree();
  const hoveredWorld = useUniverseStore((state) => state.hoveredWorld);
  const setHoveredWorld = useUniverseStore((state) => state.setHoveredWorld);
  const allFound = useAllFragmentsFound();
  const found = useDiscoveryStore((state) => state.found);

  // Fractal Worlds raymarched star-cluster lattice behind the Still Point core.
  const fractalMotion = useRef<MandelboxMotion>({
    camDist: 11.2,
    fov: 1.12,
    orbitX: 0.42,
    orbitY: 0.22,
    roll: 0.35,
    exposure: 1.25,
    centerClear: 0.32,
    centerRadius: 1.15,
    centerScaleX: 0.85,
    centerScaleY: 1.05,
    bottomFade: 0.8,
    vignette: 0.6,
  });

  // Start in the open aisle halfway between two gates so no near gate frame crops the core.
  const orbit = useRef({ az: Math.PI / 6, el: 0.27, radius: 15.2, nx: 0, ny: 0 });
  const lookAt = useMemo(() => new THREE.Vector3(0, 2.75, 0), []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      useUniverseStore.getState().markEntryStage('scene');
    });
    return () => {
      cancelAnimationFrame(frame);
      setHoveredWorld(null);
      document.body.style.cursor = '';
    };
  }, [setHoveredWorld]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const inp = input.current;
    const o = orbit.current;

    if (inp.down) {
      o.az -= inp.dx * 0.0042;
      o.el = clamp(o.el + inp.dy * 0.0026, 0.08, 0.64);
    }
    if (inp.keys.has('arrowleft') || inp.keys.has('a')) o.az -= dt * 0.75;
    if (inp.keys.has('arrowright') || inp.keys.has('d')) o.az += dt * 0.75;
    if (inp.keys.has('arrowup') || inp.keys.has('w')) o.el = clamp(o.el + dt * 0.35, 0.08, 0.64);
    if (inp.keys.has('arrowdown') || inp.keys.has('s')) o.el = clamp(o.el - dt * 0.35, 0.08, 0.64);
    // Scrolling down moves toward the gates; scrolling up pulls back.
    o.radius = clamp(o.radius - inp.wheel * 0.008, 9.2, 18.5);
    if (inp.keys.has('+') || inp.keys.has('=')) o.radius = clamp(o.radius - dt * 4, 9.2, 18.5);
    if (inp.keys.has('-')) o.radius = clamp(o.radius + dt * 4, 9.2, 18.5);

    inp.wheel = 0;
    inp.dx = 0;
    inp.dy = 0;
    inp.tap = 0;

    if (!inp.down && !hoveredWorld && !reducedMotion.current) {
      o.az += dt * 0.026;
    }

    o.nx = damp(o.nx, inp.nx, 2, dt);
    o.ny = damp(o.ny, inp.ny, 2, dt);

    fractalMotion.current.orbitX = 0.42 + state.clock.elapsedTime * 0.035 - o.az * 0.35;
    fractalMotion.current.orbitY = 0.22 + o.el * 0.25;

    const e = easeOutCubic(entrance.current);
    const radius = o.radius + (1 - e) * 7.5;
    const az = o.az + (1 - e) * 0.25;
    const el = o.el + (1 - e) * 0.06;
    const cosEl = Math.cos(el);
    camera.position.set(
      Math.sin(az) * cosEl * radius + o.nx * 0.25,
      2.75 + Math.sin(el) * radius + o.ny * 0.2,
      Math.cos(az) * cosEl * radius,
    );
    camera.lookAt(lookAt);
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - 42) > 0.01) {
      camera.fov = 42;
      camera.updateProjectionMatrix();
    }
  });

  const starCount = quality === 'high' ? 1300 : quality === 'balanced' ? 800 : 420;

  return (
    <>
      <ambientLight intensity={0.55} color="#9aabc0" />
      <directionalLight position={[6, 12, 8]} intensity={1.2} color="#e3e9f1" />
      <pointLight position={[0, 4.2, 0]} intensity={45} distance={26} decay={2} color="#e8d7b4" />

      <mesh position={[0, -0.22, 0]}>
        <cylinderGeometry args={[13.2, 13.6, 0.44, 96]} />
        <meshStandardMaterial color="#0a0c11" metalness={0.86} roughness={0.3} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <torusGeometry args={[GATE_RADIUS, 0.028, 12, 200]} />
        <meshBasicMaterial color="#6c8ca6" transparent opacity={0.45} toneMapped={false} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
        <torusGeometry args={[9.4, 0.02, 12, 200]} />
        <meshBasicMaterial color="#c9b58c" transparent opacity={0.28} toneMapped={false} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <torusGeometry args={[11.7, 0.018, 12, 200]} />
        <meshBasicMaterial color="#a6aab3" transparent opacity={0.18} toneMapped={false} />
      </mesh>
      <RadialLines />

      {WORLD_LIST.map((meta, index) => (
        <Gate
          key={meta.id}
          meta={meta}
          index={index}
          active={hoveredWorld === meta.id}
          found={found.includes(meta.id)}
        />
      ))}

      <group position={[0, 2.75, 0]}>
        <StillPointCore allFound={allFound} />
      </group>

      <MandelboxBackdrop motion={fractalMotion} />

      <StarField count={starCount} />
    </>
  );
}
