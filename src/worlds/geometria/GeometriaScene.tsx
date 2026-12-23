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
  useEntrance,
  useTelemetryReporter,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { useUniverseStore } from '@/state/universeStore';

const RING_RADII = [1.7, 2.35, 3.0];
const RING_SPEEDS = [1, -1.25, 1.75];
const T_GOAL = 1.8;
const ALIGN_TOLERANCE = 0.3;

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
uniform float uOpen;
${NOISE_2D}
void main() {
  vec2 p = vWorld.xz;
  vec2 tile = vec2(2.4, 3.0);
  vec2 q = abs(fract(p / tile + 0.5) - 0.5);
  float line = 1.0 - smoothstep(0.0, 0.012, min(q.x, q.y));
  float n = fbm(p * 0.32 + vec2(uTime * 0.008, 0.0));
  vec3 base = vec3(0.017, 0.021, 0.024);
  vec3 col = base * (0.8 + 0.45 * n);
  col += vec3(0.32, 0.42, 0.38) * line * 0.16 * smoothstep(-2.0, -24.0, p.y);
  float farGlow = exp(-length(vec2(p.x, (p.y + 29.0) * 0.28)) * 0.2);
  col += vec3(0.42, 0.55, 0.48) * farGlow * (0.1 + uOpen * 0.38);
  col += vec3(0.05, 0.07, 0.065) * exp(-abs(p.x) * 0.35) * exp(-abs(p.y + 8.0) * 0.05) * 0.5;
  float fade = smoothstep(48.0, 12.0, abs(p.y + 12.0) + abs(p.x) * 0.3);
  gl_FragColor = vec4(col * fade, 1.0);
}
`;

const APERTURE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const APERTURE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uOpen;
uniform float uSpread;
uniform float uIntensity;
uniform vec3 uColorA;
uniform vec3 uColorB;
${NOISE_2D}
void main() {
  vec2 p = vUv - 0.5;
  float core = exp(-abs(p.x) * uSpread);
  float halo = exp(-abs(p.x) * uSpread * 0.2) * 0.45;
  float vertical = smoothstep(0.5, 0.07, abs(p.y));
  float n = fbm(vec2(p.x * 6.0 + uTime * 0.04, p.y * 4.0 - uTime * 0.05));
  float streak = smoothstep(0.35, 0.85, n) * exp(-abs(p.x) * uSpread * 0.55) * 0.35;
  vec3 col = mix(uColorA, uColorB, core) * (core * 1.4 + halo * 0.65 + streak);
  float alpha = clamp((core + halo * 0.55 + streak) * vertical * uOpen, 0.0, 1.0);
  gl_FragColor = vec4(col * uIntensity, alpha);
}
`;

const SHAFT_VERTEX = APERTURE_VERTEX;

const SHAFT_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uStrength;
${NOISE_2D}
void main() {
  vec2 p = vUv - 0.5;
  float horizontal = exp(-abs(p.x) * 5.0);
  float vertical = smoothstep(0.5, 0.02, abs(p.y + 0.12));
  float n = fbm(vec2(p.x * 5.0 + uTime * 0.03, p.y * 2.0 - uTime * 0.04));
  float dust = 0.65 + 0.35 * n;
  vec3 col = vec3(0.62, 0.78, 0.7) * (0.55 + 0.45 * n);
  float alpha = horizontal * vertical * dust * uStrength;
  gl_FragColor = vec4(col * 1.15, alpha);
}
`;

const MARK_GLOW_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MARK_GLOW_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uStrength;
void main() {
  vec2 p = vUv - 0.5;
  float d = length(p) * 2.0;
  float halo = pow(max(0.0, 1.0 - d), 3.0);
  float core = exp(-d * 16.0);
  float alpha = clamp(halo * 0.85 + core, 0.0, 1.0) * uStrength;
  gl_FragColor = vec4(uColor * (halo * 1.2 + core * 1.8), alpha);
}
`;

function makeRingTicks(radius: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const total = 72;
  for (let i = 0; i < total; i += 1) {
    const a = (i / total) * Math.PI * 2;
    const len = i % 6 === 0 ? 0.14 : 0.065;
    const r0 = radius - 0.035 - len;
    const r1 = radius - 0.035;
    positions.push(Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return geo;
}

function Colonnade() {
  const shaftRef = useRef<THREE.InstancedMesh>(null);
  const baseRef = useRef<THREE.InstancedMesh>(null);
  const capitalRef = useRef<THREE.InstancedMesh>(null);
  const stripRef = useRef<THREE.InstancedMesh>(null);

  const columns = useMemo(() => {
    const list: Array<[number, number]> = [];
    for (let z = 3; z >= -27; z -= 3) {
      list.push([-4.6, z], [4.6, z]);
    }
    return list;
  }, []);

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D();
    const apply = (
      mesh: THREE.InstancedMesh | null,
      position: (x: number, z: number) => [number, number, number],
      scale: [number, number, number],
    ) => {
      if (!mesh) return;
      columns.forEach(([x, z], index) => {
        dummy.position.set(...position(x, z));
        dummy.scale.set(...scale);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };

    apply(shaftRef.current, (x, z) => [x, 4.3, z], [0.62, 8.0, 0.62]);
    apply(baseRef.current, (x, z) => [x, 0.16, z], [1.0, 0.32, 1.0]);
    apply(capitalRef.current, (x, z) => [x, 8.44, z], [1.02, 0.3, 1.02]);
    apply(
      stripRef.current,
      (x, z) => [x + (x < 0 ? 0.32 : -0.32), 4.3, z],
      [0.025, 7.5, 0.05],
    );
  }, [columns]);

  const count = columns.length;

  return (
    <group>
      <instancedMesh ref={shaftRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#101419" metalness={0.82} roughness={0.3} />
      </instancedMesh>
      <instancedMesh ref={baseRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#0c0f13" metalness={0.82} roughness={0.34} />
      </instancedMesh>
      <instancedMesh ref={capitalRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#151a1f" metalness={0.86} roughness={0.28} />
      </instancedMesh>
      <instancedMesh ref={stripRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#a9c6b6" transparent opacity={0.5} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

export function GeometriaScene() {
  const input = useWorldInput();
  const entrance = useEntrance(1.8);
  const report = useTelemetryReporter();
  const { camera } = useThree();
  const ringRefs = useRef<Array<THREE.Group | null>>([]);
  const apertureLight = useRef<THREE.PointLight>(null);

  const state = useRef({
    nx: 0,
    ny: 0,
    t: 0,
    walk: 0,
    alignTime: 0,
    solved: 0,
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
          uOpen: { value: 0 },
        },
      }),
    [],
  );

  const apertureInner = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: APERTURE_VERTEX,
        fragmentShader: APERTURE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpen: { value: 0 },
          uSpread: { value: 5.0 },
          uIntensity: { value: 1.9 },
          uColorA: { value: new THREE.Color('#a9c6b6') },
          uColorB: { value: new THREE.Color('#f3f0e2') },
        },
      }),
    [],
  );

  const apertureHalo = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: APERTURE_VERTEX,
        fragmentShader: APERTURE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpen: { value: 0 },
          uSpread: { value: 2.2 },
          uIntensity: { value: 0.6 },
          uColorA: { value: new THREE.Color('#7fa695') },
          uColorB: { value: new THREE.Color('#c9b58c') },
        },
      }),
    [],
  );

  const seamMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: APERTURE_VERTEX,
        fragmentShader: APERTURE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uOpen: { value: 0.3 },
          uSpread: { value: 6.5 },
          uIntensity: { value: 1.2 },
          uColorA: { value: new THREE.Color('#a9c6b6') },
          uColorB: { value: new THREE.Color('#f2ebd9') },
        },
      }),
    [],
  );

  const shaftMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SHAFT_VERTEX,
        fragmentShader: SHAFT_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uStrength: { value: 0.26 },
        },
      }),
    [],
  );

  const ringMaterial = useDisposable(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d6dadf',
        metalness: 1,
        roughness: 0.22,
        emissive: '#6c8378',
        emissiveIntensity: 0.45,
      }),
    [],
  );

  const markGlowMaterials = useMemo(
    () =>
      RING_RADII.map(
        () =>
          new THREE.ShaderMaterial({
            vertexShader: MARK_GLOW_VERTEX,
            fragmentShader: MARK_GLOW_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: {
              uColor: { value: new THREE.Color('#e6c88c') },
              uStrength: { value: 0.4 },
            },
          }),
      ),
    [],
  );

  useEffect(
    () => () => {
      markGlowMaterials.forEach((m) => m.dispose());
    },
    [markGlowMaterials],
  );

  const tickGeometries = useMemo(() => RING_RADII.map((r) => makeRingTicks(r)), []);
  useEffect(() => () => tickGeometries.forEach((g) => g.dispose()), [tickGeometries]);

  const target = useMemo(() => new THREE.Vector3(), []);

  useWorldCommand('geometria', (command) => {
    if (command === 'reset' && state.current.solved < 0.5) {
      state.current.t = 0;
      state.current.alignTime = 0;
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

    if (s.solved < 0.5) {
      if (inp.down) s.t += inp.dx * 0.0062;
      if (inp.keys.has('arrowleft') || inp.keys.has('a')) s.t -= dt * 1.1;
      if (inp.keys.has('arrowright') || inp.keys.has('d')) s.t += dt * 1.1;
    }
    s.walk = clamp(s.walk + inp.wheel * 0.0011, 0, 1);
    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;
    inp.tap = 0;

    const angles = RING_SPEEDS.map((speed) => speed * (s.t - T_GOAL));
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
        unlockFragment('geometria');
      }
    } else if (s.solved < 0.5) {
      s.alignTime = 0;
    }

    s.solved = damp(s.solved, s.discovered ? 1 : 0, 1.8, dt);

    if (s.solved > 0.5) {
      s.t = damp(s.t, T_GOAL, 4, dt);
    }

    ringRefs.current.forEach((ring, index) => {
      if (!ring) return;
      ring.rotation.z = RING_SPEEDS[index] * (s.t - T_GOAL) + s.solved * 0.04 * Math.sin(time * 0.5 + index);
      const angle = angles[index];
      const wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
      const proximity = clamp(1 - Math.abs(wrapped) / 1.35, 0, 1);
      markGlowMaterials[index].uniforms.uStrength.value =
        0.34 + proximity * 0.9 + s.solved * 0.55 + 0.06 * Math.sin(time * 1.4 + index * 2);
    });

    ringMaterial.emissiveIntensity = 0.35 + (alignedCount / 3) * 0.3 + s.solved * 1.5;
    shaftMaterial.uniforms.uTime.value = time;
    shaftMaterial.uniforms.uStrength.value = 0.22 + (alignedCount / 3) * 0.1 + s.solved * 0.42;
    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uOpen.value = s.solved;
    apertureInner.uniforms.uTime.value = time;
    apertureInner.uniforms.uOpen.value = s.solved;
    apertureHalo.uniforms.uTime.value = time;
    apertureHalo.uniforms.uOpen.value = s.solved;
    seamMaterial.uniforms.uTime.value = time;
    seamMaterial.uniforms.uOpen.value = 0.3 + (alignedCount / 3) * 0.28 + s.solved * 0.55;
    if (apertureLight.current) {
      apertureLight.current.intensity = 20 + s.solved * 180;
    }

    const e = easeOutCubic(entrance.current);
    const camZ = 11.4 - s.walk * 4.2 + (1 - e) * 4.6;
    camera.position.set(s.nx * 0.5 + (1 - e) * 0.2, 2.9 + s.ny * 0.25 + (1 - e) * 0.4, camZ);
    target.set(0, 3.9 - s.walk * 0.4, -4.0 - s.walk * 4.4);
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

  const shafts: Array<[number, number, number, number]> = [
    [-2.8, 4.6, -3.5, 0.2],
    [2.4, 4.8, -7.5, -0.17],
    [-2.2, 4.6, -12.5, 0.14],
    [2.9, 4.7, -17.5, -0.2],
  ];

  return (
    <>
      <ambientLight intensity={0.42} color="#a7bdb4" />
      <directionalLight position={[-4, 12, 6]} intensity={1.15} color="#e2ece6" />
      <directionalLight position={[5, 5, 2]} intensity={0.35} color="#c9b58c" />
      <pointLight
        ref={apertureLight}
        position={[0, 4.2, -27]}
        intensity={20}
        distance={34}
        decay={2}
        color="#e6f0e6"
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -12]}>
        <planeGeometry args={[34, 64]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      <mesh position={[0, 5.5, -30.5]}>
        <boxGeometry args={[24, 15, 1.2]} />
        <meshStandardMaterial color="#07090c" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 4.1, -29.7]}>
        <planeGeometry args={[4.8, 12]} />
        <primitive object={apertureHalo} attach="material" />
      </mesh>
      <mesh position={[0, 4.1, -29.6]}>
        <planeGeometry args={[0.5, 8.6]} />
        <primitive object={apertureInner} attach="material" />
      </mesh>

      <Colonnade />

      {[3, -3, -9, -15, -21, -27].map((z) => (
        <group key={z}>
          <mesh position={[0, 8.85, z]}>
            <boxGeometry args={[11.4, 0.46, 0.95]} />
            <meshStandardMaterial color="#0e1116" metalness={0.84} roughness={0.3} />
          </mesh>
          <mesh position={[0, 8.6, z + 0.4]}>
            <boxGeometry args={[9.2, 0.025, 0.06]} />
            <meshBasicMaterial color="#a9c6b6" transparent opacity={0.4} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {shafts.map(([x, y, z, tilt], index) => (
        <mesh key={index} position={[x, y, z]} rotation={[0, 0, tilt]}>
          <planeGeometry args={[1.5, 10.5]} />
          <primitive object={shaftMaterial} attach="material" />
        </mesh>
      ))}

      <group position={[0, 4.05, 2.3]}>
        {RING_RADII.map((radius, index) => (
          <group
            key={radius}
            ref={(node) => {
              ringRefs.current[index] = node;
            }}
          >
            <mesh>
              <torusGeometry args={[radius, 0.03 - index * 0.004, 16, 220]} />
              <primitive object={ringMaterial} attach="material" />
            </mesh>
            <lineSegments geometry={tickGeometries[index]}>
              <lineBasicMaterial color="#c7d6cc" transparent opacity={0.32} depthWrite={false} />
            </lineSegments>
            <group position={[0, radius, 0]}>
              <mesh position={[0, 0, 0.02]}>
                <octahedronGeometry args={[0.12, 0]} />
                <meshBasicMaterial color="#fff3d4" toneMapped={false} />
              </mesh>
              <mesh scale={[1, 2.4, 1]} position={[0, 0, 0.01]}>
                <boxGeometry args={[0.048, 0.1, 0.048]} />
                <meshBasicMaterial color="#e8c987" toneMapped={false} />
              </mesh>
              <mesh>
                <planeGeometry args={[1.35, 1.35]} />
                <primitive object={markGlowMaterials[index]} attach="material" />
              </mesh>
            </group>
            <mesh position={[0, -radius, 0]}>
              <boxGeometry args={[0.035, 0.14, 0.035]} />
              <meshBasicMaterial color="#a9c6b6" transparent opacity={0.45} toneMapped={false} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 2.6, -0.2]}>
          <planeGeometry args={[0.12, 10]} />
          <primitive object={seamMaterial} attach="material" />
        </mesh>
      </group>
    </>
  );
}
