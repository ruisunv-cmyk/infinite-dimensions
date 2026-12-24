import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createRibbonGeometry } from './geometry';
import type { ThresholdSharedUniforms } from './thresholdController';
import { STUDIO_ENV_GLSL } from './thresholdMaterials';

const MEMBRANE_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uOrganic;
uniform float uPassage;
uniform float uApproach;
uniform float uShock;
uniform vec3 uShockOrigin;
uniform vec3 uPointer;
uniform float uPointerEnergy;
uniform float uPhase;
uniform float uAmp;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormalW;

// Smooth liquid vs geometric pleat blend: morphs slowly over ~28s cycles.
float surfaceHeight(vec2 xy, float t) {
  float open = smoothstep(0.0, 1.0, uOrganic);
  float morph = 0.5 + 0.5 * sin(t * 0.12 + uPhase);
  float tri = (abs(fract(xy.x * 0.14 + t * 0.018 + uPhase) - 0.5) - 0.25) * 4.0;
  float wave = sin(xy.x * 0.42 - t * 0.34 + uPhase) * 0.6 + sin(xy.x * 0.23 + xy.y * 0.9 + t * 0.21) * 0.8;
  float crossWave = sin(xy.y * 1.4 + xy.x * 0.3 - t * 0.27 + uPhase) * 0.35;
  return (mix(wave, tri * 0.75, morph * 0.55) + crossWave) * uAmp * (0.45 + 0.55 * open);
}

void main() {
  vUv = uv;
  vec3 p = position;
  float open = smoothstep(0.0, 1.0, uOrganic);

  // Closed spiral-like state at t=0 blooms outward into an open flowing sheet.
  float curl = (1.0 - open) * 3.2;
  float along = uv.x - 0.5;
  p.x *= mix(0.55, 1.0, open);
  p.y += sin(along * 5.0 + uPhase) * curl * 0.9;
  p.z += cos(along * 5.0 + uPhase) * curl;

  float t = uTime;
  float z0 = surfaceHeight(p.xy, t);
  float eps = 0.12;
  float zx = surfaceHeight(p.xy + vec2(eps, 0.0), t) - z0;
  float zy = surfaceHeight(p.xy + vec2(0.0, eps), t) - z0;
  p.z += z0 * (0.7 + uApproach * 0.6 + uPassage * 1.8);

  vec4 world = modelMatrix * vec4(p, 1.0);

  vec3 localN = normalize(vec3(-zx / eps, -zy / eps, 1.0));
  vec3 worldN = normalize(mat3(modelMatrix) * localN);

  // Pointer proximity lifts a travelling swell in the membrane.
  float dP = distance(world.xyz, uPointer);
  float swell = exp(-dP * dP * 0.075) * uPointerEnergy;
  world.xyz += worldN * swell * 1.2;

  // Click shockwave ripple and passage outward unfurl.
  float dShock = distance(world.xyz, uShockOrigin);
  float shockRing = sin(dShock * 2.2 - t * 10.0) * exp(-dShock * 0.1) * uShock;
  world.z += shockRing * 0.85 + uPassage * sin(along * 3.14159) * 2.6;
  world.xy += normalize(world.xy - vec2(0.6, 2.1) + vec2(0.001)) * uPassage * 3.2;

  vNormalW = worldN;
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const MEMBRANE_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uOrganic;
uniform float uLight;
uniform float uPassage;
uniform float uApproach;
uniform float uPhase;
uniform float uOpacity;
uniform vec3 uTintA;
uniform vec3 uTintB;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vNormalW;

void main() {
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  vec3 viewVec = cameraPosition - vWorldPos;
  vec3 v = normalize(viewVec);
  float ndv = abs(dot(n, v));
  float fres = pow(1.0 - ndv, 2.2);

  vec3 lKey = normalize(vec3(0.42, 0.8, 0.46));
  vec3 lBack = normalize(vec3(-0.55, 0.45, -0.7));
  float spec1 = pow(max(dot(reflect(-lKey, n), v), 0.0), 42.0);
  float spec2 = pow(max(dot(reflect(-lBack, n), v), 0.0), 22.0);

  // Restrained thin-film interference in warm pearl / champagne / smoke-silver hues.
  float film = fres * 1.4 + vUv.x * 2.2 + sin(vUv.y * 12.0 + uTime * 0.2 + uPhase) * 0.25 + uPhase;
  vec3 irid = uTintA + uTintB * cos(6.28318 * (film + vec3(0.0, 0.09, 0.18)));
  irid = mix(irid, vec3(0.85, 0.86, 0.88), 0.3);

  // Fine silk striations flowing across the sheet.
  float threads = 0.5 + 0.5 * sin(vUv.y * 210.0 + sin(vUv.x * 14.0 - uTime * 0.3) * 2.5);
  float flow = 0.5 + 0.5 * sin(vUv.x * 19.0 - uTime * 0.42 + sin(vUv.y * 7.0) * 2.0);

  float edgeMask = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x)
                 * smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
  float reveal = smoothstep(0.0, 1.0, uOrganic);

  vec3 col = mix(uTintA * 0.12, irid * 0.42, 0.35 + 0.65 * fres);
  col *= 0.2 + 0.8 * uLight + uPassage * 0.25;
  col += uTintB * (spec1 * 1.85 + spec2 * 0.45) * (0.2 + 0.8 * uLight + uPassage * 0.4);
  col += irid * threads * flow * 0.035;

  float alpha = (0.008 + pow(fres, 1.6) * 0.16 + spec1 * 0.3 + spec2 * 0.06 + threads * flow * 0.016)
              * edgeMask * reveal * uOpacity * (0.85 + uApproach * 0.25);
  alpha *= 1.0 - uPassage * 0.35;

  float distFade = smoothstep(2.0, 9.0, length(viewVec));
  alpha *= distFade;

  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
}
`;

const FLUID_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uOrganic;
uniform float uPassage;
uniform float uShock;
varying vec3 vWorldPos;
varying vec3 vLocalP;
varying vec3 vNormalW;

vec3 deform(vec3 p, float t) {
  float morph = 0.5 + 0.5 * sin(t * 0.14);
  // Geometric faceted twist vs liquid organic lobe displacement.
  float facet = floor(p.y * 2.4 + sin(p.x * 1.7) * 0.8) * 0.09;
  float liquid = sin(p.x * 2.1 + t * 0.37) * sin(p.y * 1.9 - t * 0.29) * sin(p.z * 2.3 + t * 0.23);
  float amp = 0.32 + uPassage * 0.45 + uShock * 0.2;
  float twist = p.y * (0.35 + 0.25 * sin(t * 0.1));
  float c = cos(twist);
  float s = sin(twist);
  p.xz = mat2(c, -s, s, c) * p.xz;
  return p + normal * (mix(facet, liquid * amp, 0.35 + 0.65 * morph) * uOrganic);
}

void main() {
  vec3 p = deform(position, uTime);
  vLocalP = position;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorldPos = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FLUID_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uIntro;
uniform float uOrganic;
uniform float uLight;
uniform float uPassage;
uniform vec3 uBase;
uniform vec3 uEdge;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying vec3 vLocalP;
${STUDIO_ENV_GLSL}
void main() {
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWorldPos);
  float ndv = max(dot(n, v), 0.0);
  float fres = pow(1.0 - ndv, 3.0);
  vec3 r = reflect(-v, n);
  float spec = pow(max(dot(reflect(normalize(vec3(0.42, 0.8, 0.46)), n), v), 0.0), 110.0);
  float spec2 = pow(max(dot(reflect(normalize(vec3(-0.78, 0.36, -0.52)), n), v), 0.0), 60.0);
  float reveal = smoothstep(0.2, 1.0, uOrganic);
  vec3 col = mix(uBase, studioEnv(r), 0.72) * (0.06 + 0.94 * uLight + uPassage * 0.8);
  col += uEdge * (fres * 0.85 + spec * 1.9 + spec2 * 0.8) * (0.2 + 0.8 * uLight + uPassage);
  col *= 0.04 + 0.96 * reveal;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function OrganicMatter({
  shared,
  quality,
}: {
  shared: ThresholdSharedUniforms;
  quality: string;
}) {
  const groupRefs = useRef<Array<THREE.Group | null>>([]);
  const fluidRefs = useRef<Array<THREE.Mesh | null>>([]);

  const membranes = useMemo(() => {
    const detail = quality === 'low' ? 44 : quality === 'balanced' ? 68 : 96;
    const specs = [
      {
        pos: [-2.4, -1.8, -2.4] as [number, number, number],
        rot: [0.38, -0.34, 0.46] as [number, number, number],
        length: 27,
        width: 7.2,
        arch: 4.4,
        twist: 3.8,
        seed: 11,
        phase: 0.3,
        amp: 1.25,
        opacity: 0.95,
        tintA: '#c8b28c',
        tintB: '#e6d8b8',
      },
      {
        pos: [7.6, 2.4, -7.2] as [number, number, number],
        rot: [-0.42, 0.62, -0.58] as [number, number, number],
        length: 25,
        width: 6.4,
        arch: -3.6,
        twist: -4.4,
        seed: 27,
        phase: 2.2,
        amp: 1.1,
        opacity: 0.85,
        tintA: '#aeb6bd',
        tintB: '#d9c59c',
      },
      {
        pos: [-5.8, -1.4, 3.2] as [number, number, number],
        rot: [0.22, 0.58, 0.72] as [number, number, number],
        length: 15,
        width: 3.8,
        arch: 2.2,
        twist: 2.6,
        seed: 43,
        phase: 4.1,
        amp: 0.9,
        opacity: 0.62,
        tintA: '#b8a888',
        tintB: '#eee5d2',
      },
      {
        pos: [8.2, -2.8, -2.2] as [number, number, number],
        rot: [-0.5, -0.62, -0.28] as [number, number, number],
        length: 17,
        width: 4.4,
        arch: 2.8,
        twist: -3.1,
        seed: 59,
        phase: 5.3,
        amp: 1.05,
        opacity: 0.78,
        tintA: '#c2b193',
        tintB: '#cfd6dd',
      },
    ];

    return specs.map((s, i) => {
      const geo = createRibbonGeometry(s.length, s.width, s.arch, s.twist, detail, Math.round(detail * 0.45), s.seed);
      const mat = new THREE.ShaderMaterial({
        vertexShader: MEMBRANE_VERTEX,
        fragmentShader: MEMBRANE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: shared.uTime,
          uOrganic: shared.uOrganic,
          uLight: shared.uLight,
          uPassage: shared.uPassage,
          uApproach: shared.uApproach,
          uShock: shared.uShock,
          uShockOrigin: shared.uShockOrigin,
          uPointer: shared.uPointer,
          uPointerEnergy: shared.uPointerEnergy,
          uPhase: { value: s.phase },
          uAmp: { value: s.amp },
          uOpacity: { value: s.opacity },
          uTintA: { value: new THREE.Color(s.tintA) },
          uTintB: { value: new THREE.Color(s.tintB) },
        },
      });
      return { ...s, geo, mat, index: i };
    });
  }, [shared, quality]);

  const fluids = useMemo(() => {
    const detailHigh = quality === 'low' ? 96 : 170;
    const specs = [
      { pos: [-4.4, -0.6, -4.6] as [number, number, number], rot: [0.4, 0.2, -0.35] as [number, number, number], scale: 1.05, base: '#1c1a17', edge: '#d9be86', knot: true },
      { pos: [8.2, 6.8, -9.4] as [number, number, number], rot: [-0.3, 0.5, 0.45] as [number, number, number], scale: 0.95, base: '#16181d', edge: '#d4d8de', knot: false },
    ];
    return specs.map((s, i) => {
      const geo = s.knot
        ? new THREE.TorusKnotGeometry(1.3, 0.32, detailHigh, quality === 'low' ? 16 : 24, 2, 3)
        : new THREE.TorusGeometry(1.65, 0.34, quality === 'low' ? 20 : 32, detailHigh);
      const mat = new THREE.ShaderMaterial({
        vertexShader: FLUID_VERTEX,
        fragmentShader: FLUID_FRAGMENT,
        uniforms: {
          uTime: shared.uTime,
          uIntro: shared.uIntro,
          uOrganic: shared.uOrganic,
          uLight: shared.uLight,
          uPassage: shared.uPassage,
          uShock: shared.uShock,
          uBase: { value: new THREE.Color(s.base) },
          uEdge: { value: new THREE.Color(s.edge) },
        },
      });
      return { ...s, geo, mat, index: i };
    });
  }, [shared, quality]);

  useEffect(() => {
    return () => {
      membranes.forEach((m) => {
        m.geo.dispose();
        m.mat.dispose();
      });
      fluids.forEach((f) => {
        f.geo.dispose();
        f.mat.dispose();
      });
    };
  }, [membranes, fluids]);

  useFrame(() => {
    const t = shared.uTime.value;
    const passage = shared.uPassage.value;
    membranes.forEach((m, i) => {
      const group = groupRefs.current[i];
      if (!group) return;
      group.position.y = m.pos[1] + Math.sin(t * 0.13 + m.phase) * 0.55 + passage * (i % 2 === 0 ? 1.6 : -1.8);
      group.rotation.z = m.rot[2] + Math.sin(t * 0.07 + m.phase) * 0.08 + passage * (i % 2 === 0 ? 0.4 : -0.35);
      group.rotation.x = m.rot[0] + Math.cos(t * 0.09 + m.phase) * 0.06;
    });
    fluids.forEach((f, i) => {
      const mesh = fluidRefs.current[i];
      if (!mesh) return;
      mesh.rotation.y = f.rot[1] + t * (i === 0 ? 0.085 : -0.06) + passage * 2.4;
      mesh.rotation.z = f.rot[2] + Math.sin(t * 0.12 + i) * 0.15;
      const s = f.scale * (1 + passage * 0.8);
      mesh.scale.setScalar(s);
    });
  });

  return (
    <>
      {membranes.map((m, i) => (
        <group
          key={i}
          position={m.pos}
          rotation={m.rot}
          ref={(el) => {
            groupRefs.current[i] = el;
          }}
        >
          <mesh geometry={m.geo} material={m.mat} />
        </group>
      ))}
      {fluids.map((f, i) => (
        <mesh
          key={i}
          geometry={f.geo}
          material={f.mat}
          position={f.pos}
          rotation={f.rot}
          scale={f.scale}
          ref={(el) => {
            fluidRefs.current[i] = el;
          }}
        />
      ))}
    </>
  );
}
