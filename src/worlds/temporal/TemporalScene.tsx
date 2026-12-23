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
import { useUniverseStore } from '@/state/universeStore';

const RINGS = [
  { radius: 4.4, y: 0.55, tube: 0.062, arc: Math.PI * 1.56, speed: 0.42, base: 0.2 },
  { radius: 3.6, y: 1.3, tube: 0.056, arc: Math.PI * 1.36, speed: -0.58, base: 1.4 },
  { radius: 2.85, y: 2.05, tube: 0.05, arc: Math.PI * 1.72, speed: 0.76, base: 2.6 },
  { radius: 2.1, y: 2.8, tube: 0.046, arc: Math.PI * 1.28, speed: -0.94, base: 0.8 },
  { radius: 1.4, y: 3.5, tube: 0.04, arc: Math.PI * 1.5, speed: 1.18, base: 2.0 },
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
uniform float uT;
${NOISE_2D}
void main() {
  vec2 p = vWorld.xz;
  float d = length(p);
  float glow = exp(-d * 0.2);
  float n = fbm(p * 0.32 + vec2(uTime * 0.01, 0.0));
  vec3 cool = vec3(0.42, 0.56, 0.58);
  vec3 warm = vec3(0.74, 0.62, 0.42);
  vec3 tint = mix(cool, warm, uT * 0.5 + 0.5);
  float ripple = 0.5 + 0.5 * sin(d * 3.8 - uTime * 0.5);
  vec3 col = vec3(0.014, 0.017, 0.022);
  col += tint * glow * (0.14 + 0.05 * ripple);
  col += vec3(0.04, 0.048, 0.06) * n * 0.35;
  col *= smoothstep(34.0, 5.0, d);
  gl_FragColor = vec4(col, 1.0);
}
`;

const TRAIL_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aRadius;
attribute float aAngle;
attribute float aHeight;
uniform float uTime;
uniform float uOffset;
uniform float uPixelRatio;
varying float vFade;
varying float vSeed;
void main() {
  vSeed = aSeed;
  float angle = aAngle + uTime * (0.55 + aSeed * 0.8) + uOffset;
  float radius = aRadius + sin(uTime * 0.65 + aSeed * 12.0) * 0.24;
  float y = aHeight + sin(angle * 2.0 + aSeed * 8.0) * 0.38;
  vec3 p = vec3(cos(angle) * radius, y, sin(angle) * radius);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((1.1 + aSeed * 2.6) * uPixelRatio * (165.0 / -mv.z), 1.0, 6.0);
  vFade = clamp(1.0 - abs(uOffset) * 5.2, 0.25, 1.0);
}
`;

const TRAIL_FRAGMENT = /* glsl */ `
precision highp float;
varying float vFade;
varying float vSeed;
uniform float uTime;
uniform float uT;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  vec3 cool = vec3(0.5, 0.68, 0.66);
  vec3 warm = vec3(0.86, 0.76, 0.58);
  vec3 col = mix(cool, warm, uT * 0.5 + 0.5);
  col = mix(col, vec3(0.93, 0.92, 0.89), smoothstep(0.55, 0.95, vSeed) * 0.6);
  float twinkle = 0.7 + 0.3 * sin(uTime * 0.9 + vSeed * 40.0);
  gl_FragColor = vec4(col, a * a * 0.75 * vFade * twinkle);
}
`;

const ECHO_COUNT = 5;
const TRAIL_OFFSETS = [-0.11, 0, 0.11];

function formatTime(t: number): string {
  const total = Math.round(t * 433);
  const sign = total < 0 ? '−' : total > 0 ? '+' : '';
  const abs = Math.abs(total);
  const minutes = Math.floor(abs / 60);
  const seconds = abs % 60;
  return `${sign}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function TemporalScene() {
  const input = useWorldInput();
  const reducedMotion = usePrefersReducedMotion();
  const entrance = useEntrance(1.9);
  const report = useTelemetryReporter();
  const { camera } = useThree();
  const ringRefs = useRef<Array<THREE.Group | null>>([]);
  const echoMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const seamMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const coreLight = useRef<THREE.PointLight>(null);

  const state = useRef({
    t: 0,
    targetT: 0,
    nx: 0,
    ny: 0,
    frozen: false,
    prevSpace: false,
    dwell: 0,
    discovered: false,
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
          uT: { value: 0 },
        },
      }),
    [],
  );

  const ringMaterial = useDisposable(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#1a1e24',
        metalness: 0.9,
        roughness: 0.28,
        emissive: '#5f6a6e',
        emissiveIntensity: 0.4,
      }),
    [],
  );

  const beadMaterial = useDisposable(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#c9b58c',
        toneMapped: false,
      }),
    [],
  );

  const trailGeometry = useMemo(() => {
    const count = 620;
    const random = seededRandom(505);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const radii = new Float32Array(count);
    const angles = new Float32Array(count);
    const heights = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      seeds[i] = random();
      radii[i] = 1.2 + random() * 4.8;
      angles[i] = random() * Math.PI * 2;
      heights[i] = 0.2 + random() * 5.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    geo.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
    geo.setAttribute('aHeight', new THREE.BufferAttribute(heights, 1));
    return geo;
  }, []);

  useEffect(() => () => trailGeometry.dispose(), [trailGeometry]);

  const trailMaterials = useMemo(
    () =>
      TRAIL_OFFSETS.map(
        (offset) =>
          new THREE.ShaderMaterial({
            vertexShader: TRAIL_VERTEX,
            fragmentShader: TRAIL_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: {
              uTime: { value: 0 },
              uOffset: { value: offset },
              uPixelRatio: { value: 1.4 },
              uT: { value: 0 },
            },
          }),
      ),
    [],
  );

  useEffect(
    () => () => {
      trailMaterials.forEach((material) => material.dispose());
    },
    [trailMaterials],
  );

  const target = useMemo(() => new THREE.Vector3(), []);
  const cool = useMemo(() => new THREE.Color('#6c94a6'), []);
  const warm = useMemo(() => new THREE.Color('#d8bc8a'), []);
  const tempColor = useMemo(() => new THREE.Color(), []);
  const echoWarm = useMemo(() => new THREE.Color('#f4ead6'), []);

  useWorldCommand('temporal', (command) => {
    const s = state.current;
    if (command === 'time-past') s.targetT = -1;
    if (command === 'time-now') s.targetT = 0;
    if (command === 'time-future') s.targetT = 1;
    if (command === 'freeze') s.frozen = !s.frozen;
    if (command === 'reset') {
      s.targetT = 0;
      s.frozen = false;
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

    if (inp.down) s.targetT = clamp(s.targetT + inp.dx * 0.0042, -1, 1);
    s.targetT = clamp(s.targetT + inp.wheel * 0.0012, -1, 1);
    if (inp.keys.has('arrowleft') || inp.keys.has('a')) s.targetT = clamp(s.targetT - dt * 0.65, -1, 1);
    if (inp.keys.has('arrowright') || inp.keys.has('d')) s.targetT = clamp(s.targetT + dt * 0.65, -1, 1);

    if (inp.tap > 0) {
      s.frozen = !s.frozen;
      inp.tap = 0;
    }
    const space = inp.keys.has(' ');
    if (space && !s.prevSpace) s.frozen = !s.frozen;
    s.prevSpace = space;

    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;

    s.t = damp(s.t, s.targetT, 4.2, dt);

    const nearPast = Math.abs(s.t + 1) < 0.045;
    if (nearPast && !s.discovered) {
      s.dwell += dt;
      if (s.dwell > 1.15) {
        s.discovered = true;
        unlockFragment('temporal');
      }
    } else if (!nearPast) {
      s.dwell = Math.max(0, s.dwell - dt * 2);
    }
    s.seam = damp(s.seam, s.discovered ? 1 : 0, 1.8, dt);

    const ambient = s.frozen || reducedMotion.current ? 0 : time * 0.06;
    const warp = s.t * 2.6 + ambient;

    ringRefs.current.forEach((ring, index) => {
      if (!ring) return;
      const data = RINGS[index];
      ring.rotation.y = data.base + warp * data.speed;
      ring.position.y = data.y + Math.sin(s.t * 2.1 + index * 1.3) * 0.16;
    });

    const normalized = s.t * 0.5 + 0.5;
    tempColor.copy(cool).lerp(warm, normalized);
    beadMaterial.color.copy(tempColor);
    ringMaterial.emissive.copy(tempColor).multiplyScalar(0.45);
    ringMaterial.emissiveIntensity = 0.35 + normalized * 0.4;

    const focusIndex = normalized * (ECHO_COUNT - 1);
    echoMatRefs.current.forEach((material, index) => {
      if (!material) return;
      const proximity = 1 - Math.min(1, Math.abs(focusIndex - index));
      const discoveredBoost = index === 0 ? s.seam : 0;
      material.opacity = 0.06 + Math.pow(proximity, 2) * 0.5 + discoveredBoost * 0.4;
      material.color.copy(tempColor).lerp(echoWarm, discoveredBoost * 0.7);
    });

    if (seamMatRef.current) {
      seamMatRef.current.opacity = s.seam * 0.9;
    }
    if (coreLight.current) {
      coreLight.current.color.copy(tempColor);
      coreLight.current.intensity = 40 + s.seam * 120 + normalized * 20;
    }

    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uT.value = s.t;
    trailMaterials.forEach((material) => {
      material.uniforms.uTime.value = warp;
      material.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();
      material.uniforms.uT.value = s.t;
    });

    const e = easeOutCubic(entrance.current);
    camera.position.set(s.nx * 0.55 + (1 - e) * 0.2, 3.15 + s.ny * 0.28 + (1 - e) * 0.6, 12.0 + (1 - e) * 4.8);
    target.set(0, 2.25, 0);
    camera.lookAt(target);
    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - 42) > 0.01) {
      camera.fov = 42;
      camera.updateProjectionMatrix();
    }

    report('Temporal position', formatTime(s.t), normalized);

    const tension = Math.abs(s.t) * 0.6 + s.seam * 0.4;
    if (Math.abs(tension - s.tension) > 0.05) {
      s.tension = tension;
      audioEngine.setTension(tension);
    }
  });

  return (
    <>
      <ambientLight intensity={0.45} color="#b8c6c4" />
      <directionalLight position={[5, 10, 6]} intensity={1.0} color="#ece6da" />
      <pointLight ref={coreLight} position={[0, 2.3, 0]} intensity={45} distance={22} decay={2} color="#d8bc8a" />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[70, 70]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      {RINGS.map((ring, index) => (
        <group
          key={index}
          ref={(node) => {
            ringRefs.current[index] = node;
          }}
          position={[0, ring.y, 0]}
        >
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[ring.radius, ring.tube, 14, 150, ring.arc]} />
            <primitive object={ringMaterial} attach="material" />
          </mesh>
          <mesh
            position={[
              Math.cos(ring.arc) * ring.radius,
              0,
              Math.sin(ring.arc) * ring.radius,
            ]}
          >
            <sphereGeometry args={[0.075, 16, 16]} />
            <primitive object={beadMaterial} attach="material" />
          </mesh>
          <mesh
            position={[
              Math.cos(0) * ring.radius,
              0,
              Math.sin(0) * ring.radius,
            ]}
          >
            <sphereGeometry args={[0.04, 12, 12]} />
            <primitive object={beadMaterial} attach="material" />
          </mesh>
        </group>
      ))}

      <group position={[0, 2.2, 0]}>
        {Array.from({ length: ECHO_COUNT }, (_, index) => {
          const angle = (index / ECHO_COUNT) * Math.PI * 2;
          return (
            <mesh
              key={index}
              position={[Math.cos(angle) * 0.52, 0, Math.sin(angle) * 0.52]}
              rotation={[0, angle, 0]}
            >
              <boxGeometry args={[0.22, 3.5, 0.22]} />
              <meshBasicMaterial
                ref={(material) => {
                  echoMatRefs.current[index] = material;
                }}
                color="#8fb0c2"
                transparent
                opacity={0.1}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          );
        })}
        <mesh position={[0, 0.1, 0.55]}>
          <planeGeometry args={[0.16, 4.2]} />
          <meshBasicMaterial
            ref={seamMatRef}
            color="#f4ead6"
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>

      {trailMaterials.map((material, index) => (
        <points key={index} geometry={trailGeometry} frustumCulled={false}>
          <primitive object={material} attach="material" />
        </points>
      ))}
    </>
  );
}
