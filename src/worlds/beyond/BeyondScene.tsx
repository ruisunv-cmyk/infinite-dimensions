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
  lerp,
  seededRandom,
  useEntrance,
  useTelemetryReporter,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

const PORTAL = { x: 0, y: 4.4, z: -5.3 };
const SHARD_COUNT = 44;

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
uniform float uAscend;
uniform vec3 uWarm;
uniform vec3 uCool;
uniform vec3 uCore;
${NOISE_2D}
void main() {
  vec2 p = vWorld.xz;
  vec2 d = vec2(p.x * 0.62, (p.y + 5.6) * 0.34);
  float dist = length(d);
  float glow = exp(-dist * 0.42);
  float n = fbm(p * 0.28 + vec2(uTime * 0.012, 0.0));
  float ripple = 0.5 + 0.5 * sin(dist * 5.2 - uTime * 0.7 + n * 2.2);
  vec3 col = vec3(0.014, 0.017, 0.024);
  col += uWarm * glow * (0.4 + uAscend * 0.35);
  col += uCore * glow * glow * 0.24;
  col += uCool * glow * ripple * 0.14;
  float streak = exp(-abs(p.x) * 0.48) * exp(-abs(p.y + 1.8) * 0.07);
  col += uWarm * streak * 0.16;
  col += vec3(0.03, 0.036, 0.048) * n * 0.3;
  col *= smoothstep(68.0, 7.0, length(p));
  gl_FragColor = vec4(col, 1.0);
}
`;

const PORTAL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const PORTAL_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uAscend;
uniform vec3 uCore;
uniform vec3 uWarm;
uniform vec3 uJade;
uniform vec3 uAmethyst;
${NOISE_2D}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float n = fbm(vec2(a * 2.0 + r * 3.0 - uTime * 0.12, r * 6.0 + uTime * 0.08));

  // Dark pupil opens slightly as you ascend; structured iris surrounds it.
  float pupilR = 0.36 + uAscend * 0.12;
  float inPupil = smoothstep(pupilR + 0.03, pupilR - 0.02, r);
  float irisZone = smoothstep(pupilR - 0.01, pupilR + 0.05, r) * smoothstep(0.97, 0.84, r);

  // Crisp aperture rim at the pupil boundary (main bloom source).
  float innerRim = exp(-abs(r - pupilR) * 65.0);
  float innerRimSoft = exp(-abs(r - pupilR) * 22.0) * 0.3;

  // Fine radial iris filaments and hairline rings.
  float filaments = pow(0.5 + 0.5 * sin(a * 64.0 + n * 4.0 + uTime * 0.18), 7.0);
  float filaments2 = pow(0.5 + 0.5 * sin(a * 28.0 - n * 3.0 - uTime * 0.12), 4.0);
  float ring1 = exp(-abs(r - 0.72) * 90.0);
  float ring2 = exp(-abs(r - 0.86) * 110.0);
  float outerCorona = exp(-abs(r - 0.95) * 30.0) * smoothstep(1.0, 0.95, r);

  vec3 irisBase = mix(uJade * 0.55, uWarm * 0.72, smoothstep(0.3, 0.8, n));
  vec3 col = vec3(0.004, 0.006, 0.012) + uAmethyst * 0.03 * (1.0 - r);
  col += irisBase * irisZone * (0.22 + filaments * 0.42 + filaments2 * 0.24);
  col += mix(uWarm, uCore, 0.6) * (innerRim * 1.25 + innerRimSoft);
  col += uCore * ring1 * 0.38 + uJade * ring2 * 0.32;
  col += mix(uWarm, uCore, 0.5) * outerCorona * 0.55;
  col += uWarm * exp(-r * 6.0) * 0.12;

  float alpha = smoothstep(1.0, 0.96, r) * mix(0.92, 0.86, inPupil);
  gl_FragColor = vec4(col * (0.82 + uAscend * 0.28), alpha);
}
`;

const HALO_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uStrength;
uniform vec3 uCore;
uniform vec3 uWarm;
uniform vec3 uJade;
${NOISE_2D}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float rays = fbm(vec2(a * 2.2 + 3.0, r * 2.4 - uTime * 0.08));
  float falloff = exp(-r * 1.7);
  float glow = pow(max(0.0, 1.0 - r), 2.6);
  float streak = smoothstep(0.46, 0.86, rays) * falloff;
  vec3 col = mix(uJade, uWarm, 0.65) * streak * 0.45 + uCore * glow * 0.22;
  float alpha = clamp(glow * 0.22 + streak * 0.38, 0.0, 1.0) * uStrength;
  gl_FragColor = vec4(col * 0.85, alpha);
}
`;

const SHARD_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vLocal;
void main() {
  vLocal = position;
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SHARD_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vLocal;
uniform float uAscend;
uniform float uTime;
uniform vec3 uCore;
uniform vec3 uWarm;
uniform vec3 uJade;
void main() {
  // Crisp per-facet normal for cut-crystal planes.
  vec3 n = normalize(cross(dFdx(vPosW), dFdy(vPosW)));
  if (dot(n, vNormalW) < 0.0) n = -n;
  vec3 v = normalize(cameraPosition - vPosW);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.4);

  vec3 l1 = normalize(vec3(0.45, 0.85, 0.4));
  vec3 l2 = normalize(vec3(-0.6, 0.3, 0.7));
  float dif1 = clamp(dot(n, l1), 0.0, 1.0);
  float spec1 = pow(clamp(dot(reflect(-l1, n), v), 0.0, 1.0), 36.0);
  float spec2 = pow(clamp(dot(reflect(-l2, n), v), 0.0, 1.0), 20.0);

  // Chromatic dispersion on facet rims.
  vec3 dispersion = vec3(
    pow(1.0 - ndv, 2.0),
    pow(1.0 - ndv, 2.6),
    pow(1.0 - ndv, 3.4)
  );
  float pulse = 0.5 + 0.5 * sin(uTime * 1.1 + vPosW.y * 1.6 + vPosW.x);
  float spine = exp(-abs(vLocal.x) * 7.0) * exp(-abs(vLocal.z) * 7.0) * smoothstep(1.0, 0.1, abs(vLocal.y));

  vec3 glass = mix(vec3(0.012, 0.028, 0.04), uJade * 0.32, dif1 * 0.75 + uAscend * 0.2);
  vec3 col = glass * (0.45 + dif1 * 0.9);
  col += mix(uJade, uWarm, 0.32) * dispersion * (1.05 + uAscend * 0.6);
  col += uCore * (spec1 * 1.2 + spec2 * 0.45);
  col += mix(uJade, uWarm, 0.45 + 0.3 * pulse) * spine * (0.85 + uAscend * 1.1 + pulse * 0.3);
  gl_FragColor = vec4(col, 1.0);
}
`;

const DUST_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aSize;
uniform float uTime;
uniform float uPixelRatio;
uniform float uAscend;
varying float vSeed;
void main() {
  vSeed = aSeed;
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.14 + uAscend * 0.55) + 2.0, 12.0) - 2.0;
  p.x += sin(uTime * 0.14 + aSeed * 24.0) * 0.4;
  p.z += cos(uTime * 0.11 + aSeed * 17.0) * 0.35;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelRatio * (185.0 / -mv.z), 1.5, 10.0);
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
uniform float uTime;
uniform vec3 uCore;
uniform vec3 uWarm;
uniform vec3 uJade;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = pow(smoothstep(0.5, 0.0, d), 2.6);
  vec3 col = mix(uJade, uWarm, smoothstep(0.15, 0.7, vSeed));
  col = mix(col, uCore, smoothstep(0.65, 0.98, vSeed) * 0.8);
  float twinkle = 0.55 + 0.45 * sin(uTime * 0.8 + vSeed * 46.0);
  gl_FragColor = vec4(col, a * 0.34 * twinkle);
}
`;

interface ShardSeed {
  orbitRadius: number;
  orbitAngle: number;
  orbitHeight: number;
  orbitSpeed: number;
  phase: number;
  size: [number, number, number];
  spin: [number, number, number];
  target: [number, number, number];
  delay: number;
}

function buildShardSeeds(): ShardSeed[] {
  const random = seededRandom(606);
  const seeds: ShardSeed[] = [];
  for (let i = 0; i < SHARD_COUNT; i += 1) {
    const bridge = i < 24;
    const side = i % 2 === 0 ? -1 : 1;
    const step = Math.floor(i / 2) / 11;
    const target: [number, number, number] = bridge
      ? [
          side * (0.82 + (random() - 0.5) * 0.32),
          0.55 + step * 3.3 + (random() - 0.5) * 0.18,
          6.2 - step * 9.9 + (random() - 0.5) * 0.5,
        ]
      : [
          Math.cos((i - 24) * 0.36 + 0.2) * (2.85 + random() * 0.8),
          PORTAL.y + Math.sin((i - 24) * 0.36 + 0.2) * (2.85 + random() * 0.8),
          -4.8 + (random() - 0.5) * 0.7,
        ];
    seeds.push({
      orbitRadius: 1.7 + random() * 4.2,
      orbitAngle: random() * Math.PI * 2,
      orbitHeight: 1.1 + random() * 6.2,
      orbitSpeed: 0.12 + random() * 0.24,
      phase: random() * 6.28,
      size: [
        bridge ? 0.1 + random() * 0.14 : 0.1 + random() * 0.2,
        bridge ? 0.42 + random() * 0.55 : 0.2 + random() * 0.36,
        bridge ? 0.1 + random() * 0.14 : 0.1 + random() * 0.16,
      ],
      spin: [random() * 1.2, random() * 1.4, random() * 1.0],
      target,
      delay: random() * 0.16,
    });
  }
  return seeds;
}

function DustField({ count }: { count: number }) {
  const geometry = useMemo(() => {
    const random = seededRandom(909);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (random() - 0.5) * 20;
      positions[i * 3 + 1] = random() * 12 - 2;
      positions[i * 3 + 2] = -9 + random() * 18;
      seeds[i] = random();
      sizes[i] = 1.1 + random() * 3.2;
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
        vertexShader: DUST_VERTEX,
        fragmentShader: DUST_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: 1.4 },
          uAscend: { value: 0 },
          uCore: { value: new THREE.Color('#f6f0e4') },
          uWarm: { value: new THREE.Color('#c9b58c') },
          uJade: { value: new THREE.Color('#a9c6b6') },
        },
      }),
    [],
  );

  useFrame((state, delta) => {
    material.uniforms.uTime.value += delta;
    material.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <primitive object={material} attach="material" />
    </points>
  );
}

export function BeyondScene() {
  const quality = useEffectiveQuality();
  const input = useWorldInput();
  const entrance = useEntrance(2.1);
  const report = useTelemetryReporter();
  const { camera } = useThree();
  const shardRef = useRef<THREE.InstancedMesh>(null);
  const ringRef = useRef<THREE.Group>(null);
  const portalLight = useRef<THREE.PointLight>(null);
  const setFinaleOpen = useUniverseStore((state) => state.setFinaleOpen);

  const state = useRef({
    nx: 0,
    ny: 0,
    ascend: 0,
    cross: 0,
    crossed: false,
    seam: 0,
    tension: -1,
  });

  const floorMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLOOR_VERTEX,
        fragmentShader: FLOOR_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uAscend: { value: 0 },
          uWarm: { value: new THREE.Color('#c9b58c') },
          uCool: { value: new THREE.Color('#7fa695') },
          uCore: { value: new THREE.Color('#f6f0e4') },
        },
      }),
    [],
  );

  const portalMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PORTAL_VERTEX,
        fragmentShader: PORTAL_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uAscend: { value: 0 },
          uCore: { value: new THREE.Color('#f7f2e8') },
          uWarm: { value: new THREE.Color('#d4bd90') },
          uJade: { value: new THREE.Color('#a9c6b6') },
          uAmethyst: { value: new THREE.Color('#8b79bd') },
        },
      }),
    [],
  );

  const haloMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PORTAL_VERTEX,
        fragmentShader: HALO_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uStrength: { value: 0.5 },
          uCore: { value: new THREE.Color('#f7f2e8') },
          uWarm: { value: new THREE.Color('#d4bd90') },
          uJade: { value: new THREE.Color('#a9c6b6') },
        },
      }),
    [],
  );

  const shardMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SHARD_VERTEX,
        fragmentShader: SHARD_FRAGMENT,
        uniforms: {
          uAscend: { value: 0 },
          uTime: { value: 0 },
          uCore: { value: new THREE.Color('#f7f2e8') },
          uWarm: { value: new THREE.Color('#c9b58c') },
          uJade: { value: new THREE.Color('#46e0b8') },
        },
      }),
    [],
  );

  const ringMaterial = useDisposable(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d9d6cf',
        metalness: 1,
        roughness: 0.22,
        emissive: '#b69d6f',
        emissiveIntensity: 0.5,
      }),
    [],
  );

  const shards = useMemo(() => buildShardSeeds(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const target = useMemo(() => new THREE.Vector3(), []);

  useWorldCommand('beyond', (command) => {
    if (command === 'hold-start') input.current.externalHold = true;
    if (command === 'hold-end') input.current.externalHold = false;
    if (command === 'reset') {
      input.current.externalHold = false;
      state.current.ascend = 0;
      state.current.cross = 0;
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

    const holding = inp.down || inp.externalHold || inp.keys.has(' ');
    if (!s.crossed) {
      if (inp.down && inp.dy < 0) s.ascend += -inp.dy * 0.0022;
      s.ascend += inp.wheel * 0.00085;
      if (holding) s.ascend += dt * 0.26;
      if (inp.keys.has('arrowup') || inp.keys.has('w')) s.ascend += dt * 0.36;
      if (inp.keys.has('arrowdown') || inp.keys.has('s')) s.ascend -= dt * 0.4;
      s.ascend = clamp(s.ascend, 0, 1);
    } else {
      s.ascend = damp(s.ascend, 1, 3, dt);
    }
    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;
    inp.tap = 0;

    if (s.ascend > 0.982 && !s.crossed) {
      s.cross += dt;
      if (s.cross > 0.55) {
        s.crossed = true;
        unlockFragment('beyond');
        setFinaleOpen(true);
      }
    } else if (!s.crossed) {
      s.cross = 0;
    }

    s.seam = damp(s.seam, s.crossed ? 1 : s.ascend, 2.2, dt);

    const mesh = shardRef.current;
    if (mesh) {
      shards.forEach((seed, index) => {
        const assemble = clamp((s.ascend - seed.delay) / (1 - seed.delay), 0, 1);
        const ease = assemble * assemble * (3 - 2 * assemble);
        const angle = seed.orbitAngle + time * seed.orbitSpeed;
        const orbitX = Math.cos(angle) * seed.orbitRadius;
        const orbitY = seed.orbitHeight + Math.sin(time * 0.5 + seed.phase) * 0.45;
        const orbitZ = Math.sin(angle) * seed.orbitRadius * 0.8 - 1.5;
        dummy.position.set(
          lerp(orbitX, seed.target[0], ease),
          lerp(orbitY, seed.target[1], ease),
          lerp(orbitZ, seed.target[2], ease),
        );
        dummy.rotation.set(
          seed.spin[0] * time * 0.28 + ease * 1.4,
          seed.spin[1] * time * 0.28 + ease * 0.7,
          seed.spin[2] * time * 0.28,
        );
        const grow = 1 + ease * 0.25;
        dummy.scale.set(seed.size[0] * grow, seed.size[1] * grow, seed.size[2] * grow);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }

    if (ringRef.current) {
      ringRef.current.rotation.z = time * 0.05 + s.ascend * 0.35;
    }

    portalMaterial.uniforms.uTime.value = time;
    portalMaterial.uniforms.uAscend.value = s.ascend;
    haloMaterial.uniforms.uTime.value = time;
    haloMaterial.uniforms.uStrength.value = 0.28 + s.ascend * 0.28;
    shardMaterial.uniforms.uAscend.value = s.ascend;
    shardMaterial.uniforms.uTime.value = time;
    ringMaterial.emissiveIntensity = 0.32 + s.ascend * 0.62;
    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uAscend.value = s.ascend;
    if (portalLight.current) {
      portalLight.current.intensity = 55 + s.ascend * 115;
    }

    const e = easeOutCubic(entrance.current);
    const parallax = 1 - s.ascend * 0.45;
    camera.position.set(
      s.nx * 0.5 * parallax + (1 - e) * 0.2,
      1.7 + s.ascend * 2.35 + s.ny * 0.26 * parallax + (1 - e) * 0.5,
      11.8 - s.ascend * 9.7 + (1 - e) * 4.8,
    );
    target.set(0, 4.4 + (1 - s.ascend) * 0.1, -5.6);
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera) {
      const fov = 42 + s.ascend * 5.5;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }

    report('Ascent', `${Math.round(s.ascend * 100)}%`, s.ascend);

    if (Math.abs(s.ascend - s.tension) > 0.05) {
      s.tension = s.ascend;
      audioEngine.setTension(s.ascend);
    }
  });

  const dustCount = quality === 'high' ? 2800 : quality === 'balanced' ? 1600 : 700;

  return (
    <>
      <ambientLight intensity={0.5} color="#d8d2c4" />
      <directionalLight position={[6, 12, 8]} intensity={1.2} color="#f2ebdf" />
      <pointLight
        ref={portalLight}
        position={[0, 4.4, -4.2]}
        intensity={70}
        distance={40}
        decay={2}
        color="#f3e6cf"
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -12]}>
        <planeGeometry args={[150, 150]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      <group position={[0, 0, -6.2]}>
        <mesh position={[-7.3, 7, 0]}>
          <boxGeometry args={[9.4, 14, 1.4]} />
          <meshStandardMaterial color="#0b0d12" metalness={0.72} roughness={0.34} />
        </mesh>
        <mesh position={[7.3, 7, 0]}>
          <boxGeometry args={[9.4, 14, 1.4]} />
          <meshStandardMaterial color="#0b0d12" metalness={0.72} roughness={0.34} />
        </mesh>
        <mesh position={[0, 10.4, 0]}>
          <boxGeometry args={[5.2, 7.2, 1.4]} />
          <meshStandardMaterial color="#0b0d12" metalness={0.72} roughness={0.34} />
        </mesh>
        <mesh position={[0, 1.0, 0]}>
          <boxGeometry args={[5.2, 2.0, 1.4]} />
          <meshStandardMaterial color="#090b0f" metalness={0.72} roughness={0.36} />
        </mesh>

        <mesh position={[-2.72, 4.4, 0.72]}>
          <boxGeometry args={[0.035, 4.9, 0.04]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.55} toneMapped={false} />
        </mesh>
        <mesh position={[2.72, 4.4, 0.72]}>
          <boxGeometry args={[0.035, 4.9, 0.04]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.55} toneMapped={false} />
        </mesh>
        <mesh position={[0, 6.82, 0.72]}>
          <boxGeometry args={[5.5, 0.035, 0.04]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.45} toneMapped={false} />
        </mesh>
        <mesh position={[-5.2, 7, 0.72]}>
          <boxGeometry args={[0.03, 12.5, 0.04]} />
          <meshBasicMaterial color="#a6aab3" transparent opacity={0.3} toneMapped={false} />
        </mesh>
        <mesh position={[5.2, 7, 0.72]}>
          <boxGeometry args={[0.03, 12.5, 0.04]} />
          <meshBasicMaterial color="#a6aab3" transparent opacity={0.3} toneMapped={false} />
        </mesh>
      </group>

      <mesh position={[PORTAL.x, PORTAL.y, -5.42]}>
        <planeGeometry args={[17, 15]} />
        <primitive object={haloMaterial} attach="material" />
      </mesh>

      <mesh position={[PORTAL.x, PORTAL.y, PORTAL.z]}>
        <circleGeometry args={[2.22, 96]} />
        <primitive object={portalMaterial} attach="material" />
      </mesh>

      <group ref={ringRef} position={[PORTAL.x, PORTAL.y, PORTAL.z + 0.08]}>
        <mesh>
          <torusGeometry args={[2.26, 0.075, 20, 200]} />
          <primitive object={ringMaterial} attach="material" />
        </mesh>
        <mesh>
          <torusGeometry args={[2.58, 0.02, 12, 200]} />
          <meshBasicMaterial color="#f2e7d2" transparent opacity={0.45} toneMapped={false} />
        </mesh>
        <mesh rotation={[0, 0, 0.7]}>
          <torusGeometry args={[2.95, 0.01, 10, 200]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.3} toneMapped={false} />
        </mesh>
      </group>

      <instancedMesh ref={shardRef} args={[undefined, undefined, SHARD_COUNT]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <primitive object={shardMaterial} attach="material" />
      </instancedMesh>

      <DustField count={dustCount} />
    </>
  );
}
