'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_2D } from '@/three/glsl';
import { damp, seededRandom, usePrefersReducedMotion } from '@/three/hooks';
import { useUniverseStore } from '@/state/universeStore';

const CORE_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vLocal = normalize(position);
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const CORE_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform float uPulse;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;
${NOISE_2D}

vec3 envLight(vec3 r) {
  vec3 base = vec3(0.008, 0.009, 0.012);
  float soft = smoothstep(0.9, 0.985, r.y) * smoothstep(0.35, 0.7, abs(r.x));
  base += vec3(1.0, 0.91, 0.76) * soft * 1.5;
  float band = exp(-pow((r.y - 0.12) * 34.0, 2.0));
  base += vec3(0.95, 0.78, 0.48) * band * 0.75;
  float cool = exp(-pow((r.x + 0.62) * 26.0, 2.0)) * smoothstep(-0.4, 0.6, r.y);
  base += vec3(0.62, 0.7, 0.82) * cool * 0.22;
  return base;
}

void main() {
  vec3 n = normalize(vNormalW);
  // Slow liquid-metal normal undulation.
  float flow = fbm(vLocal.xy * 3.0 + vec2(uTime * 0.13, -uTime * 0.1));
  vec3 ripple = vec3(
    sin(vLocal.y * 6.5 + uTime * 0.55 + flow * 6.0),
    cos(vLocal.z * 5.8 - uTime * 0.45 + flow * 5.0),
    sin(vLocal.x * 6.2 + uTime * 0.35)
  ) * 0.075 * (0.5 + flow);
  n = normalize(n + ripple);

  vec3 v = normalize(cameraPosition - vWorldPos);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.2);
  vec3 refl = envLight(reflect(-v, n));

  vec3 obsidian = vec3(0.006, 0.007, 0.011);
  vec3 col = obsidian + refl * (0.24 + 0.56 * uEnergy);
  col += vec3(0.92, 0.74, 0.42) * fres * (0.4 + 0.5 * uEnergy);

  // Razor-sharp photon ring hugging the dark limb (black-hole lens signature).
  // A click pulse briefly widens and ignites the ring.
  float photon = exp(-pow((ndv - 0.14) * (32.0 - 9.0 * uPulse), 2.0));
  float photonWide = exp(-pow((ndv - 0.14) * 9.0, 2.0));
  col += vec3(1.0, 0.86, 0.58) * (photon * (1.9 + 0.95 * uPulse) + photonWide * 0.16) * (0.85 + 0.45 * uEnergy);

  gl_FragColor = vec4(col, 1.0);
}
`;

const DISC_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DISC_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uEnergy;
varying vec2 vUv;
${NOISE_2D}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p) * 2.0;
  float angle = atan(p.y, p.x);

  // Differential swirl: inner dust shears faster than outer dust.
  float shear = angle + uTime * 0.07 / max(r * r, 0.09);
  float streakNoise = fbm(vec2(shear * 4.5, r * 16.0 - uTime * 0.05));
  float fine = pow(0.5 + 0.5 * sin(r * 190.0 + streakNoise * 16.0), 5.0);

  float innerRim = exp(-pow((r - 0.3) * 34.0, 2.0));
  float bodyEnv = smoothstep(0.285, 0.36, r) * smoothstep(1.62, 0.55, r);
  float outerVeil = exp(-pow((r - 0.58) * 5.2, 2.0)) * 0.18;

  vec3 hot = vec3(1.0, 0.9, 0.68);
  vec3 gold = vec3(0.86, 0.64, 0.32);
  vec3 ember = vec3(0.32, 0.2, 0.09);
  vec3 col = mix(hot, gold, smoothstep(0.28, 0.65, r));
  col = mix(col, ember, smoothstep(0.6, 1.4, r));

  float windowMask = smoothstep(1.95, 1.45, r);
  float gain = (innerRim * 1.25 + (fine * 0.55 + 0.18) * bodyEnv + outerVeil * windowMask) * (0.72 + 0.5 * uEnergy);
  gl_FragColor = vec4(col * gain * windowMask, 1.0);
}
`;

const HALO_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uEnergy;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float windowMask = smoothstep(1.0, 0.35, r);
  float glow = (exp(-r * r * 6.5) * 0.3 + exp(-r * 4.5) * 0.07) * windowMask;
  vec3 col = mix(vec3(0.75, 0.58, 0.3), vec3(1.0, 0.88, 0.66), exp(-r * 8.0));
  gl_FragColor = vec4(col * glow * (0.55 + 0.6 * uEnergy) * windowMask, 1.0);
}
`;

const WAVE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uPulse;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float prog = 1.0 - uPulse;
  float radius = 0.16 + prog * 0.78;
  float w = 0.045 + prog * 0.035;
  float ring = exp(-pow((r - radius) / w, 2.0));
  float ring2 = exp(-pow((r - radius * 0.72) / (w * 1.8), 2.0)) * 0.35;
  float flash = exp(-r * r * 26.0) * smoothstep(0.85, 0.15, prog);
  float fade = smoothstep(0.0, 0.16, uPulse) * smoothstep(1.0, 0.86, r);
  vec3 col = mix(vec3(1.0, 0.84, 0.55), vec3(1.0, 0.95, 0.82), exp(-prog * 2.2));
  float intensity = ring * 1.55 + ring2 + flash * 0.95;
  gl_FragColor = vec4(col * intensity * fade, 1.0);
}
`;

const DUST_VERTEX = /* glsl */ `
attribute float aAngle;
attribute float aRadius;
attribute float aIncl;
attribute float aSeed;
uniform float uTime;
uniform float uSpin;
uniform float uPixelRatio;
uniform float uBurst;
varying float vSeed;
void main() {
  vSeed = aSeed;
  float a = aAngle + uTime * uSpin * (0.62 / pow(aRadius, 1.15));
  float rad = aRadius + uBurst * (0.35 + aSeed * 0.65);
  vec3 p = vec3(cos(a) * rad, sin(a) * rad * sin(aIncl), sin(a) * rad * cos(aIncl));
  float node = uTime * 0.045;
  mat3 rotY = mat3(cos(node), 0.0, sin(node), 0.0, 1.0, 0.0, -sin(node), 0.0, cos(node));
  p = rotY * p;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPixelRatio * (1.2 + aSeed * 2.2) * (9.0 / max(2.0, -mv.z)), 0.8, 4.5);
}
`;

const DUST_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uEnergy;
varying float vSeed;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d);
  vec3 col = mix(vec3(0.95, 0.78, 0.46), vec3(0.88, 0.92, 1.0), smoothstep(0.65, 1.0, vSeed));
  gl_FragColor = vec4(col * (0.85 + 0.5 * uEnergy), a * a * 0.85);
}
`;

const RINGS = [
  { radius: 1.02, tube: 0.007, tilt: [0.95, 0.25, 0.4] as [number, number, number], rate: [0.16, 0.11, -0.07], color: '#e2c892', basic: true },
  { radius: 1.34, tube: 0.011, tilt: [-0.62, 0.85, 1.12] as [number, number, number], rate: [-0.09, 0.14, 0.06], color: '#c7a46b', basic: false },
  { radius: 1.7, tube: 0.005, tilt: [1.4, -0.45, 0.22] as [number, number, number], rate: [0.06, -0.11, 0.09], color: '#eadcc0', basic: true },
  { radius: 2.1, tube: 0.01, tilt: [0.28, -1.12, -0.72] as [number, number, number], rate: [-0.075, 0.055, 0.05], color: '#d2b176', basic: false },
  { radius: 2.52, tube: 0.0045, tilt: [1.85, 0.48, 0.88] as [number, number, number], rate: [0.05, 0.07, -0.045], color: '#f0dfbc', basic: true },
];

export function StillPointCore({ allFound }: { allFound: boolean }) {
  const reducedMotion = usePrefersReducedMotion();
  const openEpilogue = useUniverseStore((state) => state.openEpilogue);
  const [hovered, setHovered] = useState(false);
  const ringRefs = useRef<Array<THREE.Group | null>>([]);
  const beadRefs = useRef<Array<THREE.Mesh | null>>([]);
  const discRef = useRef<THREE.Group>(null);
  const coreRef = useRef<THREE.Mesh>(null);

  const energy = useRef(0.3);
  const timeRef = useRef(0);
  const pulseRef = useRef(0);
  const spinKick = useRef(0);

  const coreMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: CORE_VERTEX,
        fragmentShader: CORE_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0.3 },
          uPulse: { value: 0 },
        },
      }),
    [],
  );
  const discMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: DISC_VERTEX,
        fragmentShader: DISC_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uEnergy: { value: 0.3 },
        },
      }),
    [],
  );
  const haloMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: DISC_VERTEX,
        fragmentShader: HALO_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uEnergy: { value: 0.3 },
        },
      }),
    [],
  );

  const dust = useMemo(() => {
    const count = 340;
    const random = seededRandom(901);
    const positions = new Float32Array(count * 3);
    const angles = new Float32Array(count);
    const radii = new Float32Array(count);
    const incls = new Float32Array(count);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      angles[i] = random() * Math.PI * 2;
      radii[i] = 1.05 + Math.pow(random(), 0.8) * 2.55;
      incls[i] = (random() - 0.5) * 1.5;
      seeds[i] = random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    geo.setAttribute('aIncl', new THREE.BufferAttribute(incls, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uSpin: { value: 1 },
        uPixelRatio: { value: 1 },
        uEnergy: { value: 0.3 },
        uBurst: { value: 0 },
      },
    });
    return { geo, mat };
  }, []);

  const waveMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: DISC_VERTEX,
        fragmentShader: WAVE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uPulse: { value: 0 },
        },
      }),
    [],
  );

  useEffect(
    () => () => {
      coreMat.dispose();
      discMat.dispose();
      haloMat.dispose();
      waveMat.dispose();
      dust.geo.dispose();
      dust.mat.dispose();
    },
    [coreMat, discMat, haloMat, waveMat, dust],
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const target = allFound ? 1.4 : hovered ? 1.0 : 0.3;
    energy.current = damp(energy.current, target, 3, dt);
    pulseRef.current = Math.max(0, pulseRef.current - dt * 0.85);
    spinKick.current = Math.max(0, spinKick.current - dt * 1.15);
    const pulse = pulseRef.current;
    const energyNow = energy.current + pulse * 1.6;
    const timeScale = reducedMotion.current ? 0.25 : 1;
    timeRef.current += dt * timeScale * (0.85 + energy.current * 0.55 + spinKick.current * 2.6);
    const t = timeRef.current;

    coreMat.uniforms.uTime.value = t;
    coreMat.uniforms.uEnergy.value = energyNow;
    coreMat.uniforms.uPulse.value = pulse;
    discMat.uniforms.uTime.value = t;
    discMat.uniforms.uEnergy.value = energyNow;
    haloMat.uniforms.uEnergy.value = energyNow;
    waveMat.uniforms.uPulse.value = pulse;

    dust.mat.uniforms.uTime.value = t;
    dust.mat.uniforms.uSpin.value = reducedMotion.current ? 0.25 : 1.0;
    dust.mat.uniforms.uPixelRatio.value = state.gl.getPixelRatio();
    dust.mat.uniforms.uEnergy.value = energyNow;
    dust.mat.uniforms.uBurst.value = pulse * 0.85;

    if (coreRef.current) {
      coreRef.current.scale.setScalar(1 + pulse * 0.08);
    }

    RINGS.forEach((spec, i) => {
      const g = ringRefs.current[i];
      if (g) {
        g.rotation.x = spec.tilt[0] + t * spec.rate[0];
        g.rotation.y = spec.tilt[1] + t * spec.rate[1];
        g.rotation.z = spec.tilt[2] + t * spec.rate[2];
      }
      const bead = beadRefs.current[i];
      if (bead) {
        const a = t * (0.55 + i * 0.13) + i * 1.7;
        bead.position.set(Math.cos(a) * spec.radius, Math.sin(a) * spec.radius, 0);
      }
    });
    if (discRef.current) {
      discRef.current.rotation.z = t * 0.03;
    }
  });

  return (
    <group>
      <mesh position={[0, 0, -0.4]}>
        <planeGeometry args={[10, 10]} />
        <primitive object={haloMat} attach="material" />
      </mesh>

      <group ref={discRef} rotation={[0.34, 0, -0.12]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[8.4, 8.4]} />
          <primitive object={discMat} attach="material" />
        </mesh>
      </group>

      <mesh ref={coreRef}>
        <sphereGeometry args={[0.56, 72, 72]} />
        <primitive object={coreMat} attach="material" />
      </mesh>

      {/* Expanding shockwave ring emitted on click */}
      <mesh position={[0, 0, 0.02]}>
        <planeGeometry args={[5.6, 5.6]} />
        <primitive object={waveMat} attach="material" />
      </mesh>

      {RINGS.map((spec, i) => (
        <group
          key={i}
          ref={(el) => {
            ringRefs.current[i] = el;
          }}
        >
          <mesh>
            <torusGeometry args={[spec.radius, spec.tube, 8, 220]} />
            {spec.basic ? (
              <meshBasicMaterial color={spec.color} toneMapped={false} transparent opacity={0.66} />
            ) : (
              <meshStandardMaterial
                color={spec.color}
                metalness={1}
                roughness={0.22}
                emissive="#6e5732"
                emissiveIntensity={0.45}
              />
            )}
          </mesh>
          <mesh
            ref={(el) => {
              beadRefs.current[i] = el;
            }}
          >
            <octahedronGeometry args={[0.034, 0]} />
            <meshBasicMaterial color="#ffefc9" toneMapped={false} />
          </mesh>
        </group>
      ))}

      <points geometry={dust.geo} material={dust.mat} frustumCulled={false} />

      {/* Invisible interaction volume: hover energizes, click opens The Between once unlocked. */}
      <mesh
        onPointerOver={(event) => {
          event.stopPropagation();
          setHovered(true);
          if (useUniverseStore.getState().hoveredWorld) {
            useUniverseStore.getState().setHoveredWorld(null);
          }
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = '';
        }}
        onClick={(event) => {
          event.stopPropagation();
          // Every click emits a visible shockwave; the core flares, the rings
          // kick forward and the dust bursts outward.
          pulseRef.current = 1;
          spinKick.current = 1;
          if (!allFound) return;
          document.body.style.cursor = '';
          useUniverseStore.getState().setHoveredWorld(null);
          openEpilogue();
        }}
      >
        <sphereGeometry args={[2.35, 24, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}
