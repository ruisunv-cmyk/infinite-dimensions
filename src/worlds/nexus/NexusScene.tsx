'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Html } from '@react-three/drei';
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
import { useAllFragmentsFound, useDiscoveryStore } from '@/state/discoveryStore';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import { navigateTo } from '@/lib/navigation';
import type { WorldMeta } from '@/types/universe';

const GATE_RADIUS = 7.4;
const GATE_Y = 3.72;
// Suppress accidental hover from a cursor resting where the entry button was.
let hoverReadyAt = 0;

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
  float edgeX = smoothstep(0.5, 0.42, abs(p.x));
  float edgeY = smoothstep(0.5, 0.43, abs(p.y));
  float seam = exp(-abs(p.x) * 20.0) * smoothstep(0.5, 0.08, abs(p.y));
  float horizon = exp(-abs(p.y + 0.06) * 26.0) * smoothstep(0.5, 0.2, abs(p.x));
  vec3 col = mix(uAccent, uSecondary, smoothstep(0.15, 0.85, n));
  col = mix(col, uCore, smoothstep(0.52, 0.96, n2) * 0.55 + bands * 0.1);
  col += uCore * seam * 0.55 + uAccent * horizon * 0.4;
  vec3 glass = vec3(0.01, 0.014, 0.024) + mix(uAccent, uSecondary, smoothstep(0.25, 0.8, n)) * (0.16 + veil * 0.42 + bands * 0.12);
  glass += uCore * (seam * 0.7 + horizon * 0.32) * (0.7 + uHover * 0.9);
  glass *= 0.78 + uHover * 0.95 + uFound * 0.2;
  float alpha = (0.9 + veil * 0.1) * edgeX * edgeY;
  gl_FragColor = vec4(glass, clamp(alpha, 0.0, 0.97));
}
`;

const SPOKE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uStrength;
void main() {
  float along = sin(vUv.x * 3.14159);
  float across = exp(-abs(vUv.y - 0.5) * 12.0);
  float core = exp(-abs(vUv.y - 0.5) * 34.0);
  float a = (across * 0.45 + core * 0.8) * along * uStrength;
  gl_FragColor = vec4(uColor * (1.0 + core * 0.8), a);
}
`;

const GLOW_VERTEX = GATE_VERTEX;

const GLOW_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uStrength;
void main() {
  vec2 p = vUv - 0.5;
  float d = length(p) * 2.0;
  float glow = pow(max(0.0, 1.0 - d), 3.2);
  float ring = exp(-abs(d - 0.34) * 28.0) * 0.6;
  vec3 col = uColor * (glow * 1.4 + ring);
  gl_FragColor = vec4(col * uStrength, clamp(glow * 0.8 + ring, 0.0, 1.0) * uStrength);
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
  gl_PointSize = clamp(aSize * uPixelRatio * (150.0 / -mv.z), 1.5, 9.0);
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
  float a = pow(smoothstep(0.5, 0.0, d), 2.6);
  vec3 col = mix(vec3(0.42, 0.55, 0.68), vec3(0.93, 0.92, 0.89), smoothstep(0.2, 0.9, vSeed));
  float twinkle = 0.6 + 0.4 * sin(uTime * 0.7 + vSeed * 40.0);
  gl_FragColor = vec4(col, a * 0.36 * twinkle);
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
  const labelRef = useRef<HTMLDivElement>(null);
  const labelOpacity = useRef(0);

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

  const spokeMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GATE_VERTEX,
        fragmentShader: SPOKE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(meta.accent) },
          uStrength: { value: 0.14 },
        },
      }),
    [meta.accent],
  );

  const poolMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(meta.accent) },
          uStrength: { value: 0.24 },
        },
      }),
    [meta.accent],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    material.uniforms.uTime.value = state.clock.elapsedTime;
    material.uniforms.uHover.value = damp(
      material.uniforms.uHover.value,
      active ? 1 : 0,
      5,
      dt,
    );
    material.uniforms.uFound.value = damp(
      material.uniforms.uFound.value,
      found ? 1 : 0,
      2,
      dt,
    );
    spokeMaterial.uniforms.uStrength.value = damp(
      spokeMaterial.uniforms.uStrength.value,
      active ? 0.85 : 0.16,
      5,
      dt,
    );
    poolMaterial.uniforms.uStrength.value = damp(
      poolMaterial.uniforms.uStrength.value,
      active ? 0.95 : 0.34,
      5,
      dt,
    );
    // Only label gates on the near side of the ring so labels never collide.
    const camX = state.camera.position.x;
    const camZ = state.camera.position.z;
    const camLen = Math.max(0.001, Math.hypot(camX, camZ));
    const align = (Math.cos(angle) * camX + Math.sin(angle) * camZ) / camLen;
    const targetOpacity = clamp((align - 0.12) / 0.5, 0, 1);
    labelOpacity.current = damp(labelOpacity.current, targetOpacity, 8, dt);
    if (labelRef.current) {
      labelRef.current.style.opacity = labelOpacity.current.toFixed(3);
    }
  });

  const spokeLength = Math.hypot(x, z);
  const spokeMidX = x * 0.5;
  const spokeMidZ = z * 0.5;
  const spokeYaw = Math.atan2(-z, x);

  return (
    <>
      <mesh
        position={[spokeMidX, 0.04, spokeMidZ]}
        rotation={[-Math.PI / 2, 0, spokeYaw]}
      >
        <planeGeometry args={[spokeLength, 0.9]} />
        <primitive object={spokeMaterial} attach="material" />
      </mesh>
      <mesh position={[x, 0.035, z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[7.2, 7.2]} />
        <primitive object={poolMaterial} attach="material" />
      </mesh>

    <group position={[x, GATE_Y, z]} rotation={[0, rotationY, 0]} scale={1.1}>
      <mesh position={[-1.52, 0, 0]}>
        <boxGeometry args={[0.34, 6.8, 0.62]} />
        <meshStandardMaterial color="#0c0f14" metalness={0.88} roughness={0.26} />
      </mesh>
      <mesh position={[1.52, 0, 0]}>
        <boxGeometry args={[0.34, 6.8, 0.62]} />
        <meshStandardMaterial color="#0c0f14" metalness={0.88} roughness={0.26} />
      </mesh>
      <mesh position={[0, 3.22, 0]}>
        <boxGeometry args={[3.5, 0.36, 0.66]} />
        <meshStandardMaterial color="#0c0f14" metalness={0.88} roughness={0.26} />
      </mesh>
      <mesh position={[0, -3.25, 0]}>
        <boxGeometry args={[3.9, 0.2, 0.86]} />
        <meshStandardMaterial color="#090b0f" metalness={0.8} roughness={0.32} />
      </mesh>

      <mesh position={[-1.33, 0, 0.33]}>
        <boxGeometry args={[0.03, 6.2, 0.03]} />
        <meshBasicMaterial color={meta.accent} transparent opacity={active ? 1 : 0.62} toneMapped={false} />
      </mesh>
      <mesh position={[1.33, 0, 0.33]}>
        <boxGeometry args={[0.03, 6.2, 0.03]} />
        <meshBasicMaterial color={meta.accent} transparent opacity={active ? 1 : 0.62} toneMapped={false} />
      </mesh>
      <mesh position={[0, 3.02, 0.34]}>
        <boxGeometry args={[2.7, 0.022, 0.03]} />
        <meshBasicMaterial color={meta.core} transparent opacity={active ? 1 : 0.52} toneMapped={false} />
      </mesh>

      <mesh position={[0, 0, 0.02]}>
        <planeGeometry args={[2.5, 5.9]} />
        <primitive object={material} attach="material" />
      </mesh>

      <Html
        position={[0, 2.55, 0.12]}
        center
        distanceFactor={10.5}
        zIndexRange={[15, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div ref={labelRef} className={`gate-label${active ? ' is-active' : ''}`}>
          <span className="gate-label-num">{meta.numeral}</span>
          <span className="gate-label-name">{meta.name}</span>
        </div>
      </Html>

      <mesh
        position={[0, 0, 0.42]}
        onPointerOver={(event) => {
          if (performance.now() < hoverReadyAt) return;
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
        <planeGeometry args={[3.1, 6.5]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
    </>
  );
}

function RadialLines() {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    for (let i = 0; i < 24; i += 1) {
      const angle = (i / 24) * Math.PI * 2;
      const inner = i % 2 === 0 ? 8.2 : 9.6;
      positions.push(
        Math.cos(angle) * inner,
        0.03,
        Math.sin(angle) * inner,
        Math.cos(angle) * 12.4,
        0.03,
        Math.sin(angle) * 12.4,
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
  const openEpilogue = useUniverseStore((state) => state.openEpilogue);
  const allFound = useAllFragmentsFound();
  const found = useDiscoveryStore((state) => state.found);
  const [centerHover, setCenterHover] = useState(false);

  const orbit = useRef({ az: 0.28, el: 0.24, radius: 15.2, nx: 0, ny: 0 });
  const lookAt = useMemo(() => new THREE.Vector3(0, 2.75, 0), []);
  const glowMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color('#e8d7b4') },
          uStrength: { value: 0.2 },
        },
      }),
    [],
  );

  useEffect(() => {
    hoverReadyAt = performance.now() + 1800;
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

    if (!inp.down && !hoveredWorld && !centerHover && !reducedMotion.current) {
      o.az += dt * 0.026;
    }

    o.nx = damp(o.nx, inp.nx, 2, dt);
    o.ny = damp(o.ny, inp.ny, 2, dt);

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

    glowMaterial.uniforms.uStrength.value = damp(
      glowMaterial.uniforms.uStrength.value,
      allFound ? 1.0 : centerHover ? 0.55 : 0.2,
      2.5,
      dt,
    );
  });

  const starCount = quality === 'high' ? 1300 : quality === 'balanced' ? 800 : 420;

  return (
    <>
      <ambientLight intensity={0.55} color="#9aabc0" />
      <directionalLight position={[6, 12, 8]} intensity={1.2} color="#e3e9f1" />
      <pointLight position={[0, 4.2, 0]} intensity={45} distance={26} decay={2} color="#e8d7b4" />

      <mesh position={[0, -0.22, 0]}>
        <cylinderGeometry args={[13.8, 14.2, 0.44, 96]} />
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

      <group position={[0, 2.95, 0]}>
        <mesh position={[0, 0, -0.15]}>
          <planeGeometry args={[8.4, 8.4]} />
          <primitive object={glowMaterial} attach="material" />
        </mesh>
        <mesh rotation={[0, 0, 0]}>
          <torusGeometry args={[1.55, 0.042, 16, 200]} />
          <meshStandardMaterial
            color="#dfe1e2"
            metalness={1}
            roughness={0.18}
            emissive="#a68d60"
            emissiveIntensity={allFound ? 1.5 : 0.7}
          />
        </mesh>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[1.08, 0.016, 10, 160]} />
          <meshBasicMaterial
            color={allFound ? '#f4ead6' : '#9fb2c9'}
            transparent
            opacity={allFound ? 0.95 : 0.55}
            toneMapped={false}
          />
        </mesh>
        <mesh rotation={[Math.PI / 2.6, 0.4, 0]}>
          <torusGeometry args={[1.95, 0.009, 8, 180]} />
          <meshBasicMaterial color="#8ca2b8" transparent opacity={0.28} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[allFound ? 0.46 : 0.34, 32, 32]} />
          <meshStandardMaterial
            color="#e8d7b4"
            emissive="#c9b58c"
            emissiveIntensity={allFound ? 2.0 : 0.85}
            roughness={0.25}
            metalness={0.3}
          />
        </mesh>
        {allFound && (
          <mesh
            position={[0, 0, 0.6]}
            onPointerOver={(event) => {
              event.stopPropagation();
              setCenterHover(true);
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              setCenterHover(false);
              document.body.style.cursor = '';
            }}
            onClick={(event) => {
              event.stopPropagation();
              document.body.style.cursor = '';
              setHoveredWorld(null);
              openEpilogue();
            }}
          >
            <circleGeometry args={[1.6, 48]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
      </group>

      <StarField count={starCount} />
    </>
  );
}
