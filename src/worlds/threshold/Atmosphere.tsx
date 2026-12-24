import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { seededRandom } from '@/three/hooks';
import { CORE_POS, type ThresholdSharedUniforms } from './thresholdController';
import { createMegalithGeometry } from './geometry';
import {
  createArchitecturalMaterial,
  createLightStripMaterial,
} from './thresholdMaterials';

const PARTICLE_VERTEX = /* glsl */ `
attribute float aSeed;
attribute float aSize;
uniform float uTime;
uniform float uPixelRatio;
uniform float uIntro;
uniform float uLight;
uniform float uApproach;
uniform float uPassage;
uniform vec3 uPointer;
uniform float uPointerEnergy;
uniform vec3 uShockOrigin;
uniform float uShock;
varying float vSeed;
varying float vAlpha;

void main() {
  vSeed = aSeed;
  vec3 p = position;
  // Slow gravitational drift along lazy, individual paths.
  p.x += sin(uTime * 0.06 + aSeed * 31.0) * 1.3;
  p.y += cos(uTime * 0.05 + aSeed * 23.0) * 1.0 + uTime * 0.045;
  p.y = mod(p.y + 14.0, 30.0) - 12.0;
  p.z += cos(uTime * 0.045 + aSeed * 19.0) * 1.1;

  // Cursor attraction / repulsion: gentle pull on hover, stronger when pointer is energetic.
  vec3 toPointer = uPointer - p;
  float dP = length(toPointer);
  float influence = exp(-dP * dP * 0.045);
  p += normalize(toPointer + vec3(0.001)) * influence * (uPointerEnergy * 1.5 - 0.35);

  // Click radial reaction.
  vec3 fromShock = p - uShockOrigin;
  float dS = length(fromShock);
  float wave = exp(-pow((dS - uShock * 24.0) * 0.28, 2.0)) * uShock;
  p += normalize(fromShock + vec3(0.001)) * wave * 3.2;

  // Scroll approach draws nearby dust inward toward the structure.
  p.xy = mix(p.xy, vec2(0.6, 2.1), uApproach * 0.12);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = aSize * uPixelRatio * (155.0 / max(-mv.z, 0.8));
  gl_PointSize = clamp(size, 1.0, 11.0);
  float depthFade = smoothstep(1.5, 8.0, -mv.z) * smoothstep(95.0, 35.0, -mv.z);
  float appear = smoothstep(aSeed * 0.45, aSeed * 0.45 + 0.4, uIntro);
  vAlpha = depthFade * appear * (0.25 + 0.75 * uLight);
}
`;

const PARTICLE_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uWarm;
uniform vec3 uSilver;
uniform float uPassage;
varying float vSeed;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float core = pow(smoothstep(0.5, 0.0, d), 2.6);
  vec3 col = mix(uWarm, uSilver, smoothstep(0.35, 0.85, vSeed));
  gl_FragColor = vec4(col * (0.55 + uPassage * 0.8), core * vAlpha * 0.5);
}
`;

const STAR_VERTEX = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uIntro;
uniform float uPixelRatio;
varying float vAlpha;
varying float vSeed;
void main() {
  vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPixelRatio * (1.2 + aSeed * 2.2), 1.0, 4.5);
  float twinkle = 0.55 + 0.45 * sin(uTime * 0.4 + aSeed * 60.0);
  vAlpha = smoothstep(0.02, 0.45, uIntro) * twinkle;
}
`;

const STAR_FRAGMENT = /* glsl */ `
precision highp float;
varying float vAlpha;
varying float vSeed;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = pow(smoothstep(0.5, 0.0, d), 2.0);
  vec3 col = mix(vec3(0.62, 0.66, 0.72), vec3(0.98, 0.92, 0.8), vSeed);
  gl_FragColor = vec4(col, a * vAlpha * 0.32);
}
`;

const BEAM_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vViewZ;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const BEAM_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uLight;
uniform float uPassage;
uniform float uSeed;
uniform float uIntensity;
uniform vec3 uColor;
varying vec2 vUv;
varying float vViewZ;
void main() {
  float x = abs(vUv.x * 2.0 - 1.0);
  float beam = pow(max(0.0, 1.0 - x), 3.2);
  float lengthFade = smoothstep(0.0, 0.18, vUv.y) * pow(1.0 - vUv.y, 1.6);
  float streaks = 0.65 + 0.35 * sin(vUv.x * 26.0 + uSeed * 10.0 + uTime * 0.14) * sin(vUv.x * 11.0 - uTime * 0.09);
  float nearFade = smoothstep(2.0, 9.0, vViewZ);
  float a = beam * lengthFade * streaks * uIntensity * (0.12 + 0.88 * uLight) * (1.0 - 0.45 * uPassage) * nearFade;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

const HALO_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HALO_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uLight;
uniform float uPassage;
uniform float uApproach;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  p.x *= 1.08;
  float r = length(p);
  // Off-center atmospheric scatter — soft warm scattering behind dark matter.
  float scatter = exp(-r * r * 15.0) * 0.6 + exp(-r * 5.5) * 0.1;
  float breathe = 0.88 + 0.12 * sin(uTime * 0.31);
  vec3 col = mix(vec3(0.52, 0.42, 0.26), vec3(0.95, 0.86, 0.68), exp(-r * 6.0));
  float a = scatter * breathe * (0.03 + 0.97 * uLight) * (0.085 + uApproach * 0.04 + uPassage * 0.28);
  gl_FragColor = vec4(col * a, 1.0);
}
`;

export function Atmosphere({
  shared,
  quality,
}: {
  shared: ThresholdSharedUniforms;
  quality: string;
}) {
  const fgGroupRef = useRef<THREE.Group>(null);
  const fragRefs = useRef<Array<THREE.Mesh | null>>([]);

  // Foreground architectural blades partially entering the viewport edges.
  const foregroundForms = useMemo(() => {
    const specs = [
      { pos: [-11.8, 6.8, 4.6] as [number, number, number], rot: [0.22, 0.55, 0.62] as [number, number, number], scale: [2.8, 18, 2.2] as [number, number, number], seed: 71, edge: '#d6bc8c' },
      { pos: [12.6, -4.2, 5.2] as [number, number, number], rot: [-0.3, -0.62, -0.48] as [number, number, number], scale: [3.4, 17, 2.6] as [number, number, number], seed: 79, edge: '#cfd5dd' },
      { pos: [14.5, 9.6, 1.8] as [number, number, number], rot: [0.45, -0.35, -0.92] as [number, number, number], scale: [2.2, 13, 1.8] as [number, number, number], seed: 91, edge: '#c9ad78' },
    ];
    return specs.map((s, i) => ({
      ...s,
      geo: createMegalithGeometry(1, 1, 1, s.seed),
      mat: createArchitecturalMaterial(shared, {
        base: '#080a0e',
        edge: s.edge,
        roughness: 0.22,
        metalness: 0.94,
        revealOrder: 1.2 + i * 0.2,
        glow: 1.1,
        ripple: 0.5,
      }),
      stripGeo: new THREE.BoxGeometry(0.025, 0.86, 0.025),
      stripMat: createLightStripMaterial(shared, { color: s.edge, intensity: 1.2, revealOrder: 1.2 + i * 0.2 }),
    }));
  }, [shared]);

  // Floating non-cube fragments: fractured prisms, wedges and octahedral shards.
  const fragments = useMemo(() => {
    const random = seededRandom(640);
    const baseGeos = [
      new THREE.TetrahedronGeometry(1, 0),
      new THREE.OctahedronGeometry(1, 0),
      new THREE.IcosahedronGeometry(1, 0),
    ];
    const count = quality === 'low' ? 16 : quality === 'balanced' ? 22 : 28;
    const mats = [
      createArchitecturalMaterial(shared, { base: '#12151b', edge: '#d8bd86', roughness: 0.24, revealOrder: 1.6, ripple: 1.2 }),
      createArchitecturalMaterial(shared, { base: '#1d2026', edge: '#cfd6df', roughness: 0.2, revealOrder: 1.7, ripple: 1.2 }),
      createArchitecturalMaterial(shared, { base: '#17140f', edge: '#e2c893', roughness: 0.18, metalness: 1, revealOrder: 1.8, glow: 1.3, ripple: 1.2 }),
    ];
    const items = Array.from({ length: count }, (_, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const dist = 4.5 + random() * 11;
      const angle = random() * Math.PI - Math.PI * 0.1;
      const home = new THREE.Vector3(
        side * (Math.abs(Math.cos(angle)) * dist + 2.5) + (random() - 0.5) * 4,
        (random() - 0.42) * 11,
        -13 + random() * 18,
      );
      return {
        geo: baseGeos[i % 3],
        mat: mats[i % 3],
        home,
        scale: new THREE.Vector3(0.22 + random() * 0.65, 0.35 + random() * 1.1, 0.18 + random() * 0.4),
        rotSpeed: new THREE.Vector3((random() - 0.5) * 0.24, (random() - 0.5) * 0.3, (random() - 0.5) * 0.18),
        phase: random() * Math.PI * 2,
        revealOrder: 1.5,
      };
    });
    return { items, baseGeos, mats };
  }, [shared, quality]);

  // Volumetric light beams radiating from behind the structure.
  const beams = useMemo(() => {
    const specs = [
      { pos: [CORE_POS.x, CORE_POS.y, CORE_POS.z - 2.5] as [number, number, number], rot: [0, 0.2, 2.15] as [number, number, number], scale: [7, 38, 1] as [number, number, number], color: '#e3c992', intensity: 0.085 },
      { pos: [CORE_POS.x, CORE_POS.y, CORE_POS.z - 2.2] as [number, number, number], rot: [0.1, -0.3, -1.85] as [number, number, number], scale: [6, 34, 1] as [number, number, number], color: '#cfd8e2', intensity: 0.06 },
      { pos: [CORE_POS.x, CORE_POS.y, CORE_POS.z - 1.8] as [number, number, number], rot: [0, 0.5, 1.05] as [number, number, number], scale: [4.5, 28, 1] as [number, number, number], color: '#e9d6ae', intensity: 0.055 },
      { pos: [CORE_POS.x, CORE_POS.y, CORE_POS.z - 3.2] as [number, number, number], rot: [0.2, -0.4, -0.75] as [number, number, number], scale: [5.5, 30, 1] as [number, number, number], color: '#d9be86', intensity: 0.06 },
    ];
    return specs.map((s, i) => {
      // Crossed planes per beam for volumetric feel from multiple angles.
      const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
      geo.translate(0, 0.5, 0);
      const mat = new THREE.ShaderMaterial({
        vertexShader: BEAM_VERTEX,
        fragmentShader: BEAM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: shared.uTime,
          uLight: shared.uLight,
          uPassage: shared.uPassage,
          uSeed: { value: i * 1.7 },
          uIntensity: { value: s.intensity },
          uColor: { value: new THREE.Color(s.color) },
        },
      });
      return { ...s, geo, mat };
    });
  }, [shared]);

  const halo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(32, 32);
    const mat = new THREE.ShaderMaterial({
      vertexShader: HALO_VERTEX,
      fragmentShader: HALO_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: shared.uTime,
        uLight: shared.uLight,
        uPassage: shared.uPassage,
        uApproach: shared.uApproach,
      },
    });
    return { geo, mat };
  }, [shared]);

  const particles = useMemo(() => {
    const random = seededRandom(1234);
    const dustCount = quality === 'low' ? 550 : quality === 'balanced' ? 1000 : 1500;
    const pos = new Float32Array(dustCount * 3);
    const seeds = new Float32Array(dustCount);
    const sizes = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i += 1) {
      pos[i * 3] = (random() - 0.5) * 34 + 0.6;
      pos[i * 3 + 1] = random() * 28 - 12;
      pos[i * 3 + 2] = -26 + random() * 32;
      seeds[i] = random();
      sizes[i] = 0.8 + Math.pow(random(), 2) * 3.2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: shared.uTime,
        uPixelRatio: shared.uPixelRatio,
        uIntro: shared.uIntro,
        uLight: shared.uLight,
        uApproach: shared.uApproach,
        uPassage: shared.uPassage,
        uPointer: shared.uPointer,
        uPointerEnergy: shared.uPointerEnergy,
        uShockOrigin: shared.uShockOrigin,
        uShock: shared.uShock,
        uWarm: { value: new THREE.Color('#e2c894') },
        uSilver: { value: new THREE.Color('#e9ecf0') },
      },
    });

    const starCount = quality === 'low' ? 320 : 650;
    const sPos = new Float32Array(starCount * 3);
    const sSeed = new Float32Array(starCount);
    for (let i = 0; i < starCount; i += 1) {
      sPos[i * 3] = (random() - 0.5) * 180;
      sPos[i * 3 + 1] = (random() - 0.5) * 110 + 10;
      sPos[i * 3 + 2] = -45 - random() * 65;
      sSeed[i] = random();
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    starGeo.setAttribute('aSeed', new THREE.BufferAttribute(sSeed, 1));
    const starMat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: shared.uTime,
        uIntro: shared.uIntro,
        uPixelRatio: shared.uPixelRatio,
      },
    });

    return { geo, mat, starGeo, starMat };
  }, [shared, quality]);

  useEffect(() => {
    return () => {
      foregroundForms.forEach((f) => {
        f.geo.dispose();
        f.mat.dispose();
        f.stripGeo.dispose();
        f.stripMat.dispose();
      });
      fragments.baseGeos.forEach((g) => g.dispose());
      fragments.mats.forEach((m) => m.dispose());
      beams.forEach((b) => {
        b.geo.dispose();
        b.mat.dispose();
      });
      halo.geo.dispose();
      halo.mat.dispose();
      particles.geo.dispose();
      particles.mat.dispose();
      particles.starGeo.dispose();
      particles.starMat.dispose();
    };
  }, [foregroundForms, fragments, beams, halo, particles]);

  useFrame(() => {
    const t = shared.uTime.value;
    const passage = shared.uPassage.value;
    const pointer = shared.uPointer.value;

    // Foreground parallax: group shifts subtly against pointer world position.
    if (fgGroupRef.current) {
      fgGroupRef.current.position.x = -pointer.x * 0.06;
      fgGroupRef.current.position.y = -pointer.y * 0.04;
      fgGroupRef.current.rotation.z = Math.sin(t * 0.05) * 0.012 + passage * 0.22;
    }

    fragments.items.forEach((f, i) => {
      const mesh = fragRefs.current[i];
      if (!mesh) return;
      const driftX = Math.sin(t * 0.09 + f.phase) * 0.65;
      const driftY = Math.cos(t * 0.075 + f.phase * 1.4) * 0.55;
      // Shockwave pushes fragments radially away from click origin.
      const dx = f.home.x - pointer.x;
      const dy = f.home.y - pointer.y;
      const dist = Math.hypot(dx, dy) + 0.001;
      const push = shared.uShock.value * 1.4 / (1 + dist * 0.12);
      mesh.position.set(
        f.home.x + driftX + (dx / dist) * push + passage * (dx / dist) * 14,
        f.home.y + driftY + (dy / dist) * push,
        f.home.z + passage * 10 + Math.sin(t * 0.06 + f.phase) * 0.4,
      );
      mesh.rotation.set(
        f.rotSpeed.x * t + f.phase,
        f.rotSpeed.y * t + f.phase * 0.5,
        f.rotSpeed.z * t,
      );
      const appear = Math.max(0, Math.min(1, (shared.uIntro.value - 0.42) * 2.6));
      const s = 0.25 + 0.75 * appear;
      mesh.scale.set(f.scale.x * s, f.scale.y * s, f.scale.z * s);
    });
  });

  return (
    <>
      {/* Atmospheric warm scattering behind the structure */}
      <mesh
        geometry={halo.geo}
        material={halo.mat}
        position={[CORE_POS.x - 0.4, CORE_POS.y + 0.3, CORE_POS.z - 5.5]}
      />

      {/* Volumetric beams (crossed pairs) */}
      {beams.map((b, i) => (
        <group key={i} position={b.pos}>
          <mesh geometry={b.geo} material={b.mat} rotation={[b.rot[0], b.rot[1], b.rot[2]]} scale={b.scale} />
          <mesh geometry={b.geo} material={b.mat} rotation={[b.rot[0], b.rot[1] + 1.1, b.rot[2]]} scale={b.scale} />
        </group>
      ))}

      {/* Foreground architectural forms partially entering the frame */}
      <group ref={fgGroupRef}>
        {foregroundForms.map((f, i) => (
          <group key={i} position={f.pos} rotation={f.rot} scale={f.scale}>
            <mesh geometry={f.geo} material={f.mat} />
            <mesh geometry={f.stripGeo} material={f.stripMat} position={[0.51, 0, 0.5]} />
          </group>
        ))}
        {fragments.items.map((f, i) => (
          <mesh
            key={i}
            geometry={f.geo}
            material={f.mat}
            position={f.home}
            ref={(el) => {
              fragRefs.current[i] = el;
            }}
          />
        ))}
      </group>

      <points geometry={particles.geo} material={particles.mat} frustumCulled={false} />
      <points geometry={particles.starGeo} material={particles.starMat} frustumCulled={false} />
    </>
  );
}
