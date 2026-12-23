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
  useTelemetryReporter,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

const RIM_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const RIM_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vNormalW;
varying vec3 vPosW;
uniform vec3 uBase;
uniform vec3 uRim;
void main() {
  vec3 viewDir = normalize(cameraPosition - vPosW);
  float fres = pow(1.0 - clamp(dot(normalize(vNormalW), viewDir), 0.0, 1.0), 2.4);
  vec3 col = uBase;
  col += uRim * fres * 1.25;
  col += vec3(0.018, 0.024, 0.034) * smoothstep(-2.2, 3.2, vPosW.y);
  gl_FragColor = vec4(col, 1.0);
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
uniform float uCollapse;
uniform vec3 uAccent;
${NOISE_2D}
void main() {
  vec2 p = vWorld.xz;
  float d = length(p);
  float glow = exp(-d * 0.105);
  float horizon = exp(-abs(p.y + 1.5) * 0.55) * exp(-abs(p.x) * 0.085);
  float n = fbm(p * 0.24 + vec2(uTime * 0.012, 0.0));
  vec3 col = vec3(0.008, 0.011, 0.017);
  col += uAccent * glow * 0.11;
  col += uAccent * horizon * (0.26 + uCollapse * 0.34) * (0.65 + 0.35 * n);
  col += vec3(0.02, 0.026, 0.038) * n * 0.24;
  col *= smoothstep(78.0, 9.0, d);
  gl_FragColor = vec4(col, 1.0);
}
`;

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
uniform float uOpen;
void main() {
  vec2 p = vUv - 0.5;
  float core = exp(-abs(p.x) * 24.0);
  float halo = exp(-abs(p.x) * 4.2) * 0.35;
  float vertical = smoothstep(0.5, 0.07, abs(p.y));
  float flick = 0.9 + 0.1 * sin(uTime * 1.7 + p.y * 9.0);
  vec3 col = mix(vec3(0.52, 0.66, 0.8), vec3(0.96, 0.95, 0.92), core);
  col *= 1.0 + core * 1.6;
  float alpha = clamp((core + halo) * vertical * uOpen * 1.25, 0.0, 1.0);
  gl_FragColor = vec4(col * (1.4 + uOpen * 0.6) * flick, alpha);
}
`;

const GLOW_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uColor;
uniform float uStrength;
void main() {
  vec2 p = vUv - 0.5;
  float d = length(p) * 2.0;
  float glow = pow(max(0.0, 1.0 - d), 3.0);
  gl_FragColor = vec4(uColor * glow * uStrength, glow * uStrength);
}
`;

const DUST_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aSize;
uniform float uTime;
uniform float uPixelRatio;
uniform vec2 uPointer;
uniform float uGravity;
uniform float uCollapse;
varying float vSeed;
void main() {
  vSeed = aSeed;
  vec3 p = position;
  p.x += sin(uTime * 0.1 + aSeed * 31.0) * 0.32;
  p.y += sin(uTime * 0.085 + aSeed * 22.0) * 0.24;
  vec2 diff = p.xy - uPointer;
  float r = length(diff);
  float pull = uGravity / (1.0 + r * r * 0.5);
  p.xy -= normalize(diff + 0.0001) * pull;
  p.y = mix(p.y, 1.35 + (p.y - 1.35) * 0.1, uCollapse);
  p.x += (p.x) * 0.06 * uCollapse;
  p.x += sin(uTime * 1.1 + p.y * 2.2 + aSeed * 6.0) * 0.22 * uCollapse;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixelRatio * (175.0 / -mv.z), 1.0, 7.0);
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vSeed;
uniform float uTime;
uniform float uCollapse;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  vec3 cool = vec3(0.42, 0.55, 0.68);
  vec3 warm = vec3(0.88, 0.9, 0.93);
  vec3 col = mix(cool, warm, smoothstep(0.35, 0.92, vSeed));
  col = mix(col, warm, uCollapse * 0.4);
  float twinkle = 0.6 + 0.4 * sin(uTime * 0.7 + vSeed * 44.0);
  gl_FragColor = vec4(col, a * a * 0.74 * twinkle);
}
`;

export function VoidScene() {
  const quality = useEffectiveQuality();
  const dustCount = quality === 'high' ? 6000 : quality === 'balanced' ? 3600 : 1600;
  const input = useWorldInput();
  const entrance = useEntrance(1.8);
  const report = useTelemetryReporter();
  const { camera } = useThree();
  const ringRef = useRef<THREE.Group>(null);
  const seamLight = useRef<THREE.PointLight>(null);

  const state = useRef({
    nx: 0,
    ny: 0,
    collapse: 0,
    hold: 0,
    seam: 0,
    discovered: false,
    driftX: 0,
    driftY: 0,
    zoom: 0,
    tension: -1,
  });

  const rimMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: RIM_VERTEX,
        fragmentShader: RIM_FRAGMENT,
        uniforms: {
          uBase: { value: new THREE.Color('#0a0c11') },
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
          uAccent: { value: new THREE.Color('#6c8ca6') },
        },
      }),
    [],
  );

  const seamMaterial = useDisposable(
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
          uOpen: { value: 0 },
        },
      }),
    [],
  );

  const glowMaterial = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SEAM_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color('#5d7893') },
          uStrength: { value: 0.35 },
        },
      }),
    [],
  );

  const dustGeometry = useMemo(() => {
    const random = seededRandom(313);
    const positions = new Float32Array(dustCount * 3);
    const seeds = new Float32Array(dustCount);
    const sizes = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i += 1) {
      positions[i * 3] = (random() - 0.5) * 24;
      positions[i * 3 + 1] = 0.1 + random() * 10.5;
      positions[i * 3 + 2] = -10 + random() * 16;
      seeds[i] = random();
      sizes[i] = 1.1 + random() * 3.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    return geo;
  }, [dustCount]);

  useEffect(() => () => dustGeometry.dispose(), [dustGeometry]);

  const dustMaterial = useDisposable(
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
          uPointer: { value: new THREE.Vector2(0, 3) },
          uGravity: { value: 0.32 },
          uCollapse: { value: 0 },
        },
      }),
    [],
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
    const time = frameState.clock.elapsedTime;
    const inp = input.current;
    const s = state.current;

    s.nx = damp(s.nx, inp.nx, 2.2, dt);
    s.ny = damp(s.ny, inp.ny, 2.2, dt);

    if (inp.down) {
      s.driftX = clamp(s.driftX - inp.dx * 0.006, -2.1, 2.1);
      s.driftY = clamp(s.driftY + inp.dy * 0.004, -0.8, 1.2);
    }
    s.zoom = clamp(s.zoom + inp.wheel * 0.0009, 0, 1);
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
    s.seam = damp(s.seam, s.discovered ? 1 : 0, 1.6, dt);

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

    if (ringRef.current) {
      const c = s.collapse;
      ringRef.current.scale.set(1 + c * 1.45, 1 - c * 0.982, 1);
      ringRef.current.position.y = 2.85 - c * 1.5;
      ringRef.current.rotation.z = time * 0.04 + c * 0.12;
    }

    seamMaterial.uniforms.uTime.value = time;
    seamMaterial.uniforms.uOpen.value = s.seam;
    floorMaterial.uniforms.uTime.value = time;
    floorMaterial.uniforms.uCollapse.value = s.collapse;
    glowMaterial.uniforms.uStrength.value = 0.28 + s.collapse * 0.2 + s.seam * 0.35;
    if (seamLight.current) {
      seamLight.current.intensity = 25 + s.seam * 160;
    }

    dustMaterial.uniforms.uTime.value = time;
    dustMaterial.uniforms.uPixelRatio.value = frameState.gl.getPixelRatio();
    dustMaterial.uniforms.uPointer.value.set(s.nx * 5.4, 3.1 + s.ny * 3.6);
    dustMaterial.uniforms.uCollapse.value = s.collapse;

    const rounded = Math.round(s.collapse * 20) * 5;
    report('Collapse', `${rounded}%`, s.collapse);

    if (Math.abs(s.collapse - s.tension) > 0.05) {
      s.tension = s.collapse;
      audioEngine.setTension(s.collapse);
    }
  });

  return (
    <>
      <ambientLight intensity={0.32} color="#93a8c2" />
      <directionalLight position={[4, 9, 6]} intensity={0.9} color="#cfdaea" />
      <pointLight
        ref={seamLight}
        position={[0, 2.7, -0.8]}
        intensity={25}
        distance={16}
        decay={2}
        color="#cfe0f2"
      />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -16]}>
        <planeGeometry args={[160, 160]} />
        <primitive object={floorMaterial} attach="material" />
      </mesh>

      <mesh position={[0, 3.2, -5.2]}>
        <planeGeometry args={[16, 12]} />
        <primitive object={glowMaterial} attach="material" />
      </mesh>

      <mesh position={[0, 2.7, -1.6]}>
        <boxGeometry args={[1.7, 5.4, 0.9]} />
        <primitive object={rimMaterial} attach="material" />
      </mesh>
      <mesh position={[-0.85, 2.7, -1.13]}>
        <boxGeometry args={[0.02, 5.3, 0.03]} />
        <meshBasicMaterial color="#b9c9da" transparent opacity={0.75} toneMapped={false} />
      </mesh>
      <mesh position={[0.85, 2.7, -1.13]}>
        <boxGeometry args={[0.02, 5.3, 0.03]} />
        <meshBasicMaterial color="#b9c9da" transparent opacity={0.75} toneMapped={false} />
      </mesh>
      <mesh position={[0, 5.36, -1.13]}>
        <boxGeometry args={[1.72, 0.02, 0.03]} />
        <meshBasicMaterial color="#b9c9da" transparent opacity={0.55} toneMapped={false} />
      </mesh>
      <mesh position={[0, 2.75, -1.11]}>
        <planeGeometry args={[0.22, 4.9]} />
        <primitive object={seamMaterial} attach="material" />
      </mesh>

      <group ref={ringRef} position={[0, 2.85, -0.55]}>
        <mesh>
          <torusGeometry args={[2.65, 0.032, 18, 240]} />
          <meshBasicMaterial color="#dbe6f2" toneMapped={false} />
        </mesh>
        <mesh>
          <torusGeometry args={[2.72, 0.09, 16, 220]} />
          <meshBasicMaterial
            color="#6c8ca6"
            transparent
            opacity={0.12}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh rotation={[0, 0, 0.9]}>
          <torusGeometry args={[3.05, 0.009, 10, 220]} />
          <meshBasicMaterial color="#c9b58c" transparent opacity={0.32} toneMapped={false} />
        </mesh>
      </group>

      <points geometry={dustGeometry} frustumCulled={false}>
        <primitive object={dustMaterial} attach="material" />
      </points>
    </>
  );
}
