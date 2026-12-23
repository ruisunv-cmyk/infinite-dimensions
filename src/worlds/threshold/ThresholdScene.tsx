'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_2D } from '@/three/glsl';
import {
  clamp,
  damp,
  easeOutCubic,
  lerp,
  seededRandom,
  useEntrance,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

const SEAM_X = 1.9;
const RING_Y = 3.35;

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
uniform float uTime;
uniform float uApproach;
uniform float uSpread;
uniform float uIntensity;
uniform vec3 uAccent;
uniform vec3 uCore;
${NOISE_2D}
void main() {
  vec2 p = vUv - 0.5;
  float core = exp(-abs(p.x) * uSpread);
  float halo = exp(-abs(p.x) * uSpread * 0.2) * 0.55;
  float vertical = smoothstep(0.5, 0.06, abs(p.y));
  float breathe = 0.84 + 0.16 * sin(uTime * 0.42);
  float n = fbm(vec2(p.x * 7.0 + uTime * 0.05, p.y * 3.5 - uTime * 0.07));
  float streak = smoothstep(0.3, 0.85, n) * exp(-abs(p.x) * uSpread * 0.55) * 0.42;
  vec3 col = uAccent * halo * 0.75 + uCore * (core * 1.15 + streak);
  float alpha = clamp((core * 0.9 + halo * 0.5 + streak) * vertical * breathe, 0.0, 1.0);
  alpha *= 0.82 + uApproach * 0.18;
  gl_FragColor = vec4(col * uIntensity * (1.0 + uApproach * 0.55), alpha);
}
`;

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
uniform float uApproach;
uniform vec3 uAccent;
uniform vec3 uCore;
${NOISE_2D}
void main() {
  vec2 p = vWorld.xz;
  float dx = p.x - 1.9;
  float dz = p.y + 8.5;
  float lineGlow = exp(-abs(dx) * 0.42) * exp(-abs(dz) * 0.1);
  float pool = exp(-length(vec2(dx * 0.7, (p.y + 2.0) * 0.3)) * 0.17);
  float n = fbm(p * 0.35 + vec2(uTime * 0.015, 0.0));
  vec3 col = vec3(0.011, 0.014, 0.021);
  col += uAccent * lineGlow * 0.52 * (0.8 + 0.2 * n);
  col += uCore * lineGlow * 0.14;
  col += vec3(0.025, 0.034, 0.05) * pool * (0.7 + 0.3 * n);
  col += vec3(0.02, 0.026, 0.036) * smoothstep(0.55, 0.95, n) * 0.35;
  float dist = length(p);
  float fade = smoothstep(95.0, 12.0, dist);
  col *= fade;
  col *= 0.9 + uApproach * 0.35;
  gl_FragColor = vec4(col, 1.0);
}
`;

const DUST_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aSize;
uniform float uTime;
uniform float uPixelRatio;
uniform float uApproach;
varying float vSeed;
varying float vFade;
void main() {
  vSeed = aSeed;
  vec3 p = position;
  p.x += sin(uTime * 0.1 + aSeed * 21.0) * 0.6;
  p.z += cos(uTime * 0.08 + aSeed * 15.0) * 0.45;
  p.y = mod(p.y + uTime * 0.09 + 5.0, 14.0) - 5.0;
  p.x += (p.x - 1.9) * 0.035 * uApproach;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelRatio * (210.0 / -mv.z), 2.0, 16.0);
  // Fade motes that drift close to the lens or into far haze; keeps text zones clean.
  vFade = smoothstep(2.6, 7.0, -mv.z) * smoothstep(36.0, 14.0, -mv.z);
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
varying float vFade;
uniform float uTime;
uniform vec3 uAccent;
uniform vec3 uCore;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = pow(smoothstep(0.5, 0.0, d), 2.4);
  vec3 col = mix(uAccent, uCore, smoothstep(0.35, 0.92, vSeed));
  float twinkle = 0.72 + 0.28 * sin(uTime * 0.55 + vSeed * 48.0);
  gl_FragColor = vec4(col * 0.85, a * 0.15 * twinkle * vFade);
}
`;

function DustField({ count }: { count: number }) {
  const geometry = useMemo(() => {
    const random = seededRandom(1907);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      // Clustered near the light column like motes caught in a beam, sparse at edges.
      const spread = (random() + random() + random() - 1.5) * 6.2;
      positions[i * 3] = 1.9 + spread;
      positions[i * 3 + 1] = random() * 11 - 3;
      positions[i * 3 + 2] = -11 + random() * 12;
      seeds[i] = random();
      sizes[i] = 1.4 + random() * 3.8;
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
          uApproach: { value: 0 },
          uAccent: { value: new THREE.Color('#8ea9c2') },
          uCore: { value: new THREE.Color('#efe9dc') },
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

function FloatingSlabs() {
  const group = useRef<THREE.Group>(null);
  const slabs = useMemo(() => {
    const random = seededRandom(77);
    return Array.from({ length: 8 }, (_, index) => ({
      position: [
        (random() - 0.5) * 14 + 1.9,
        1.2 + random() * 7.5,
        -7.5 + random() * 6,
      ] as [number, number, number],
      scale: [0.35 + random() * 0.7, 0.08 + random() * 0.14, 0.35 + random() * 0.6] as [
        number,
        number,
        number,
      ],
      rotation: [random() * 0.8 - 0.4, random() * Math.PI, random() * 0.5 - 0.25] as [
        number,
        number,
        number,
      ],
      phase: index * 0.9 + random() * 2,
      speed: 0.12 + random() * 0.12,
    }));
  }, []);

  useFrame((state) => {
    if (!group.current) return;
    const t = state.clock.elapsedTime;
    group.current.children.forEach((child, index) => {
      const data = slabs[index];
      child.position.y = data.position[1] + Math.sin(t * data.speed + data.phase) * 0.35;
      child.rotation.y = data.rotation[1] + t * 0.04 * (index % 2 === 0 ? 1 : -1);
    });
  });

  return (
    <group ref={group}>
      {slabs.map((slab, index) => (
        <mesh
          key={index}
          position={slab.position}
          rotation={slab.rotation}
          scale={slab.scale}
        >
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial
            color={index % 3 === 0 ? '#8e8a80' : '#161a21'}
            metalness={0.92}
            roughness={0.24}
            emissive={index % 3 === 0 ? '#3a3326' : '#000000'}
            emissiveIntensity={0.55}
          />
        </mesh>
      ))}
    </group>
  );
}

export function ThresholdScene() {
  const quality = useEffectiveQuality();
  const input = useWorldInput();
  const entrance = useEntrance(2.1);
  const { camera } = useThree();

  const smooth = useRef({ nx: 0, ny: 0, approach: 0 });
  const target = useMemo(() => new THREE.Vector3(), []);

  const seamOuter = useDisposable(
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
          uApproach: { value: 0 },
          uSpread: { value: 2.6 },
          uIntensity: { value: 0.52 },
          uAccent: { value: new THREE.Color('#6c8ca6') },
          uCore: { value: new THREE.Color('#c9b58c') },
        },
      }),
    [],
  );

  const seamInner = useDisposable(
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
          uApproach: { value: 0 },
          uSpread: { value: 7.0 },
          uIntensity: { value: 1.55 },
          uAccent: { value: new THREE.Color('#c9b58c') },
          uCore: { value: new THREE.Color('#f4efe4') },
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
          uApproach: { value: 0 },
          uAccent: { value: new THREE.Color('#6c8ca6') },
          uCore: { value: new THREE.Color('#d9c7a4') },
        },
      }),
    [],
  );

  const dustCount = quality === 'high' ? 1050 : quality === 'balanced' ? 680 : 340;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      useUniverseStore.getState().markEntryStage('scene');
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const time = state.clock.elapsedTime;
    const inp = input.current;
    const s = smooth.current;

    const approachInput = inp.wheel * 0.00085 - inp.dy * 0.0022;
    s.approach = clamp(s.approach + approachInput, 0, 1);
    if (inp.keys.has('arrowup') || inp.keys.has('w')) s.approach = clamp(s.approach + dt * 0.45, 0, 1);
    if (inp.keys.has('arrowdown') || inp.keys.has('s')) s.approach = clamp(s.approach - dt * 0.45, 0, 1);
    inp.wheel = 0;
    inp.dx = 0;
    inp.dy = 0;
    inp.tap = 0;

    s.nx = damp(s.nx, inp.nx, 2.2, dt);
    s.ny = damp(s.ny, inp.ny, 2.2, dt);

    const e = easeOutCubic(entrance.current);
    const z = lerp(11.2 - s.approach * 4.2 + 4.8, 11.2 - s.approach * 4.2, e);
    const x = s.nx * 0.5 + (1 - e) * 0.3;
    const y = 1.55 + s.ny * 0.26 + (1 - e) * 0.5;
    camera.position.set(x, y, z);
    target.set(0.8 + s.nx * 0.16, 1.95 + s.ny * 0.08, -7.6);
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera) {
      const fov = 42 + s.approach * 2.5;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }

    seamOuter.uniforms.uTime.value = time;
    seamOuter.uniforms.uApproach.value = s.approach;
    seamInner.uniforms.uTime.value = time;
    seamInner.uniforms.uApproach.value = s.approach;
    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uApproach.value = s.approach;
  });

  return (
    <>
      <ambientLight intensity={0.5} color="#9fb2c9" />
      <directionalLight position={[5, 9, 6]} intensity={1.4} color="#dfe7f2" />
      <pointLight
        position={[SEAM_X, RING_Y, -4.8]}
        intensity={95}
        distance={32}
        decay={2}
        color="#d5c6aa"
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.8, -14]}>
        <planeGeometry args={[150, 150]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      <group position={[SEAM_X, 0, 0]}>
        <mesh position={[-5.25, 5, -9.4]}>
          <boxGeometry args={[1.7, 19, 2.6]} />
          <meshStandardMaterial color="#0b0d12" metalness={0.75} roughness={0.3} />
        </mesh>
        <mesh position={[5.25, 5, -9.4]}>
          <boxGeometry args={[1.7, 19, 2.6]} />
          <meshStandardMaterial color="#0b0d12" metalness={0.75} roughness={0.3} />
        </mesh>
        <mesh position={[-4.38, 5, -8.08]}>
          <boxGeometry args={[0.028, 17.4, 0.04]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.5} toneMapped={false} />
        </mesh>
        <mesh position={[4.38, 5, -8.08]}>
          <boxGeometry args={[0.028, 17.4, 0.04]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.5} toneMapped={false} />
        </mesh>

        <mesh position={[0, 3.4, -8.6]}>
          <planeGeometry args={[5.4, 21]} />
          <primitive object={seamOuter} attach="material" />
        </mesh>
        <mesh position={[0, 3.4, -8.52]}>
          <planeGeometry args={[0.34, 20]} />
          <primitive object={seamInner} attach="material" />
        </mesh>

        <group position={[0, RING_Y, -7.2]} rotation={[0.04, -0.08, 0]}>
          <mesh>
            <torusGeometry args={[2.55, 0.032, 16, 220]} />
            <meshStandardMaterial
              color="#d7dbe0"
              metalness={1}
              roughness={0.22}
              emissive="#8c7b5e"
              emissiveIntensity={0.45}
            />
          </mesh>
          <mesh rotation={[0.25, 0.2, 0]}>
            <torusGeometry args={[3.12, 0.012, 12, 220]} />
            <meshBasicMaterial
              color="#c9b58c"
              transparent
              opacity={0.42}
              toneMapped={false}
            />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <torusGeometry args={[2.95, 0.006, 8, 200]} />
            <meshBasicMaterial
              color="#aebdd0"
              transparent
              opacity={0.3}
              toneMapped={false}
            />
          </mesh>
        </group>
      </group>

      <FloatingSlabs />
      <DustField count={dustCount} />
    </>
  );
}
