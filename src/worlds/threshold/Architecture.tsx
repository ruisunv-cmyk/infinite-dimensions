import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { lerp, seededRandom } from '@/three/hooks';
import {
  CORE_POS,
  type ThresholdSharedUniforms,
} from './thresholdController';
import {
  createFoldedFrameGeometry,
  createEccentricOrbitCurve,
  createMegalithGeometry,
  irregularPolygon,
} from './geometry';
import {
  createArchitecturalMaterial,
  createLightStripMaterial,
} from './thresholdMaterials';

const LINE_GLOW_VERTEX = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LINE_GLOW_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uIntro;
uniform float uLight;
uniform float uPassage;
uniform float uRevealOrder;
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  float start = uRevealOrder * 0.2;
  float reveal = smoothstep(start, start + 0.38, uIntro);
  float a = uOpacity * reveal * (0.25 + 0.75 * uLight + 0.9 * uPassage);
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

function createLineGlowMaterial(
  shared: ThresholdSharedUniforms,
  color: string,
  opacity: number,
  revealOrder: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: LINE_GLOW_VERTEX,
    fragmentShader: LINE_GLOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntro: shared.uIntro,
      uLight: shared.uLight,
      uPassage: shared.uPassage,
      uRevealOrder: { value: revealOrder },
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: opacity },
    },
  });
}

const PLANE_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uApproach;
uniform float uPassage;
varying vec2 vUv;
varying float vViewZ;
void main() {
  vUv = uv;
  vec3 p = position;
  float bend = sin(p.x * 0.25 + uTime * 0.16) * cos(p.y * 0.22 - uTime * 0.11);
  p.z += bend * (0.45 + uApproach * 0.8 + uPassage * 2.2);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const PLANE_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uIntro;
uniform float uApproach;
uniform float uPassage;
uniform float uSeed;
uniform vec3 uColor;
varying vec2 vUv;
varying float vViewZ;
void main() {
  vec2 focus = vec2(0.5 + 0.17 * sin(uSeed * 2.3), 0.5 + 0.15 * cos(uSeed * 1.7));
  vec2 p = (vUv - focus) * vec2(1.65, 1.0);
  float r = length(p);
  float angle = atan(p.y, p.x);
  float spiral = sin(r * 52.0 - angle * 3.0 - uTime * 0.35 + uSeed * 6.0);
  float contour = pow(max(0.0, spiral), 26.0);
  float threads = pow(max(0.0, cos(vUv.x * 95.0 + sin(vUv.y * 9.0 + uTime * 0.12) * 2.4)), 48.0) * 0.35;
  float sweep = exp(-abs(vUv.y - fract(uTime * 0.045 + uSeed * 0.2)) * 40.0) * 0.6;
  float mask = smoothstep(0.5, 0.16, abs(vUv.x - 0.5)) * smoothstep(0.5, 0.18, abs(vUv.y - 0.5));
  float reveal = smoothstep(0.45 + uSeed * 0.06, 0.95, uIntro);
  float nearFade = smoothstep(1.5, 7.5, vViewZ);
  float alpha = (contour + threads * 0.5 + sweep * 0.5) * mask * reveal * nearFade * (0.035 + 0.1 * uApproach + 0.08 * uPassage);
  gl_FragColor = vec4(uColor * alpha, 1.0);
}
`;

const SEED_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorldPos;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SEED_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uLight;
uniform float uPassage;
uniform float uApproach;
varying vec3 vNormalW;
varying vec3 vWorldPos;
void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vWorldPos);
  float ndv = max(dot(n, v), 0.0);
  float rim = pow(1.0 - ndv, 5.0);
  float hair = exp(-abs(ndv - 0.17) * 46.0);
  vec3 gold = vec3(0.86, 0.7, 0.42);
  vec3 ivory = vec3(0.98, 0.94, 0.86);
  vec3 col = vec3(0.003, 0.0035, 0.005);
  float gain = 0.25 + 0.75 * uLight + 1.8 * uPassage + uApproach * 0.35;
  col += gold * rim * 1.25 * gain;
  col += ivory * hair * 0.75 * gain;
  gl_FragColor = vec4(col, 1.0);
}
`;

interface FrameSpec {
  sides: number;
  radius: number;
  stretchX: number;
  stretchY: number;
  seed: number;
  innerScale: number[];
  innerOffset: [number, number];
  depth: number;
  position: [number, number, number];
  rotation: [number, number, number];
  base: string;
  edge: string;
  revealOrder: number;
  speed: number;
}

const FRAMES: FrameSpec[] = [
  {
    sides: 7,
    radius: 6.4,
    stretchX: 1.06,
    stretchY: 1.2,
    seed: 31,
    innerScale: [0.83, 0.8, 0.85, 0.79, 0.84, 0.81, 0.86],
    innerOffset: [0.26, -0.18],
    depth: 0.42,
    position: [CORE_POS.x - 0.2, CORE_POS.y + 0.1, CORE_POS.z + 1.1],
    rotation: [-0.05, 0.2, 0.24],
    base: '#0e1117',
    edge: '#d8bd86',
    revealOrder: 1.1,
    speed: 0.018,
  },
  {
    sides: 6,
    radius: 9.8,
    stretchX: 1.22,
    stretchY: 0.94,
    seed: 47,
    innerScale: [0.85, 0.81, 0.86, 0.84, 0.8, 0.85],
    innerOffset: [-0.35, 0.22],
    depth: 0.64,
    position: [CORE_POS.x + 1.1, CORE_POS.y - 0.45, CORE_POS.z - 1.6],
    rotation: [0.24, -0.3, -0.34],
    base: '#171b22',
    edge: '#cfd4dc',
    revealOrder: 1.5,
    speed: -0.012,
  },
  {
    sides: 8,
    radius: 14.4,
    stretchX: 1.12,
    stretchY: 1.04,
    seed: 83,
    innerScale: [0.88, 0.85, 0.89, 0.84, 0.87, 0.86, 0.88, 0.85],
    innerOffset: [0.45, 0.3],
    depth: 0.85,
    position: [CORE_POS.x - 1.6, CORE_POS.y + 1.1, CORE_POS.z - 4.4],
    rotation: [-0.2, 0.36, 0.16],
    base: '#12151b',
    edge: '#c9ad78',
    revealOrder: 2.5,
    speed: 0.0075,
  },
  {
    sides: 5,
    radius: 22.5,
    stretchX: 1.26,
    stretchY: 1.02,
    seed: 109,
    innerScale: [0.9, 0.88, 0.91, 0.87, 0.9],
    innerOffset: [-0.6, -0.3],
    depth: 1.3,
    position: [CORE_POS.x + 2.1, CORE_POS.y + 0.5, CORE_POS.z - 8.6],
    rotation: [0.16, -0.44, 0.46],
    base: '#0c0e13',
    edge: '#c4b593',
    revealOrder: 3,
    speed: -0.0045,
  },
];

const ORBITS = [
  { radius: 5.0, ecc: 0.13, harm: 0.045, phase: 0.4, rot: [0.95, 0.22, 0.4] as [number, number, number], tube: 0.018, sides: 5, speed: 0.032, beacons: 7, color: '#d8bd86' },
  { radius: 7.6, ecc: 0.17, harm: 0.03, phase: 2.1, rot: [-0.55, 0.65, -0.35] as [number, number, number], tube: 0.048, sides: 4, speed: -0.021, beacons: 5, color: '#cfd4dc' },
  { radius: 11.2, ecc: 0.12, harm: 0.055, phase: 4.2, rot: [1.28, -0.32, 0.85] as [number, number, number], tube: 0.016, sides: 5, speed: 0.013, beacons: 6, color: '#bfc6cf' },
  { radius: 15.6, ecc: 0.2, harm: 0.03, phase: 1.1, rot: [0.42, 1.05, -0.62] as [number, number, number], tube: 0.055, sides: 4, speed: -0.008, beacons: 5, color: '#c9ad78' },
  { radius: 20.5, ecc: 0.15, harm: 0.04, phase: 5.0, rot: [-1.1, 0.48, 1.2] as [number, number, number], tube: 0.018, sides: 5, speed: 0.0055, beacons: 5, color: '#9aa4b0' },
];

export function MonumentalArchitecture({
  shared,
  quality,
}: {
  shared: ThresholdSharedUniforms;
  quality: string;
}) {
  const frameRefs = useRef<Array<THREE.Group | null>>([]);
  const orbitRefs = useRef<Array<THREE.Group | null>>([]);
  const beaconRefs = useRef<Array<THREE.Mesh | null>>([]);
  const coreGroupRef = useRef<THREE.Group>(null);
  const crystalRef = useRef<THREE.Mesh>(null);
  const latticeRef = useRef<THREE.LineSegments>(null);
  const filamentGroupRef = useRef<THREE.Group>(null);
  const planeRefs = useRef<Array<THREE.Mesh | null>>([]);
  const bgArcRefs = useRef<Array<THREE.Mesh | null>>([]);

  const frames = useMemo(
    () =>
      FRAMES.map((spec, index) => {
        const outer = irregularPolygon(spec.sides, spec.radius, spec.seed, spec.stretchX, spec.stretchY);
        const geo = createFoldedFrameGeometry(outer, spec.innerScale, spec.innerOffset, spec.depth);
        const material = createArchitecturalMaterial(shared, {
          base: spec.base,
          edge: spec.edge,
          roughness: 0.26 + index * 0.04,
          metalness: 0.92,
          revealOrder: spec.revealOrder,
          ripple: 0.7,
        });

        // Inner edge gold/silver inlay bars following the irregular inner hole.
        const inlayMat = createLightStripMaterial(shared, {
          color: spec.edge,
          intensity: index === 0 ? 2.1 : 1.35,
          revealOrder: spec.revealOrder,
          seed: index,
        });
        const unitBox = new THREE.BoxGeometry(1, 1, 1);
        const innerPts = outer.map(([x, y], i) => {
          const s = spec.innerScale[i % spec.innerScale.length];
          return new THREE.Vector2(x * s + spec.innerOffset[0], y * s + spec.innerOffset[1]);
        });
        const inlays: Array<{ position: [number, number, number]; length: number; angle: number }> = [];
        innerPts.forEach((p, i) => {
          const next = innerPts[(i + 1) % innerPts.length];
          const dx = next.x - p.x;
          const dy = next.y - p.y;
          const length = Math.hypot(dx, dy);
          inlays.push({
            position: [(p.x + next.x) / 2, (p.y + next.y) / 2, spec.depth / 2 + 0.015],
            length,
            angle: Math.atan2(dy, dx),
          });
        });
        return { spec, geo, material, inlayMat, unitBox, inlays };
      }),
    [shared],
  );

  const orbits = useMemo(
    () =>
      ORBITS.map((o, index) => {
        const curve = createEccentricOrbitCurve(o.radius, o.ecc, o.harm, o.phase, 200);
        const geo = new THREE.TubeGeometry(curve, quality === 'low' ? 120 : 200, o.tube, o.sides, true);
        const material = createArchitecturalMaterial(shared, {
          base: '#2a2824',
          edge: o.color,
          roughness: 0.2,
          metalness: 0.95,
          revealOrder: 1.3 + index * 0.18,
          glow: 1.25,
          ripple: 0.25,
        });
        return { ...o, curve, geo, material, index };
      }),
    [shared, quality],
  );

  const megaliths = useMemo(() => {
    const random = seededRandom(441);
    const specs: Array<{
      position: [number, number, number];
      rotation: [number, number, number];
      scale: [number, number, number];
      revealOrder: number;
      hasStrip: boolean;
    }> = [];
    // Heavy asymmetric cluster on the left.
    for (let i = 0; i < 7; i += 1) {
      const t = i / 6;
      specs.push({
        position: [lerp(-17.5, -5.8, t) + (random() - 0.5) * 1.2, lerp(-1.5, 4.8, t) + random() * 2.5, lerp(-13, -3.5, random())],
        rotation: [0.08 + random() * 0.14, 0.35 + random() * 0.3, 0.22 + random() * 0.22],
        scale: [1.3 + random() * 1.8, 12 + random() * 15, 1.4 + random() * 2],
        revealOrder: 0.75 + i * 0.12,
        hasStrip: i % 2 === 0,
      });
    }
    // Sparse tall counter-colonnade on the right, further back.
    for (let i = 0; i < 4; i += 1) {
      specs.push({
        position: [10.5 + i * 3.6 + random() * 1.5, 2 + random() * 4, -11 - i * 2.8],
        rotation: [-0.06, -0.42 - random() * 0.2, -0.16 - random() * 0.14],
        scale: [0.9 + random() * 1.1, 14 + random() * 14, 1.2 + random()],
        revealOrder: 1.1 + i * 0.14,
        hasStrip: i < 3,
      });
    }
    // Cantilevered broken lintel sweeping overhead-left.
    specs.push({
      position: [-7.5, 11.2, -6.8],
      rotation: [0.15, 0.3, -0.52],
      scale: [2.4, 15, 2.1],
      revealOrder: 1.35,
      hasStrip: true,
    });

    return specs.map((s, i) => {
      const geo = createMegalithGeometry(1, 1, 1, 500 + i * 17);
      const material = createArchitecturalMaterial(shared, {
        base: i % 3 === 0 ? '#0b0d11' : '#14171d',
        edge: i % 4 === 0 ? '#cfd4dc' : '#d0b47e',
        roughness: 0.3,
        metalness: 0.88,
        revealOrder: s.revealOrder,
        ripple: 0.8,
      });
      const stripMat = createLightStripMaterial(shared, {
        color: '#d8bd86',
        intensity: 1.45,
        revealOrder: s.revealOrder,
        seed: i * 0.7,
      });
      const stripGeo = new THREE.BoxGeometry(0.018, 0.92, 0.018);
      return { ...s, geo, material, stripMat, stripGeo };
    });
  }, [shared]);

  const coreParts = useMemo(() => {
    const crystalGeo = new THREE.IcosahedronGeometry(1.78, 1);
    const crystalMat = createArchitecturalMaterial(shared, {
      base: '#171b22',
      edge: '#e5cfa2',
      roughness: 0.12,
      metalness: 0.75,
      revealOrder: 0.9,
      glow: 1.6,
      ripple: 1.4,
      side: THREE.DoubleSide,
    });
    crystalMat.transparent = true;
    crystalMat.depthWrite = false;
    crystalMat.blending = THREE.AdditiveBlending;
    crystalMat.uniforms.uGlow.value = 0.42;

    const sourceIco = new THREE.IcosahedronGeometry(2.15, 1);
    const latticeGeo = new THREE.EdgesGeometry(sourceIco);
    sourceIco.dispose();
    const latticeMat = createLineGlowMaterial(shared, '#e2c893', 0.95, 0.85);

    const seedGeo = new THREE.SphereGeometry(0.74, 40, 28);
    const seedMat = new THREE.ShaderMaterial({
      vertexShader: SEED_VERTEX,
      fragmentShader: SEED_FRAGMENT,
      uniforms: {
        uTime: shared.uTime,
        uLight: shared.uLight,
        uPassage: shared.uPassage,
        uApproach: shared.uApproach,
      },
    });

    // Asymmetrical cluster of tapered light filaments radiating from the seed.
    const random = seededRandom(771);
    const filamentGeo = new THREE.CylinderGeometry(0.004, 0.022, 1, 4, 1, true);
    filamentGeo.translate(0, 0.5, 0);
    const filamentMat = createLightStripMaterial(shared, {
      color: '#f0dcb4',
      intensity: 1.05,
      revealOrder: 0.85,
      fadeAlong: true,
    });
    const filaments = Array.from({ length: 30 }, (_, i) => {
      const theta = random() * Math.PI * 2;
      const phi = Math.acos(2 * random() - 1);
      const length = 1.8 + Math.pow(random(), 1.8) * 4.8 + (i % 5 === 0 ? 2.0 : 0);
      return {
        quaternion: new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(
            Math.sin(phi) * Math.cos(theta),
            Math.cos(phi),
            Math.sin(phi) * Math.sin(theta),
          ).normalize(),
        ),
        length,
        phase: random() * Math.PI * 2,
      };
    });

    // Layered dimensional contour planes slicing through the core.
    const planes = [
      { size: [16, 11] as [number, number], pos: [0.4, 0.2, 0.5] as [number, number, number], rot: [0.28, 0.42, 0.15] as [number, number, number] },
      { size: [21, 13] as [number, number], pos: [-0.8, 0.8, -1.6] as [number, number, number], rot: [-0.36, -0.35, -0.22] as [number, number, number] },
      { size: [13, 18] as [number, number], pos: [1.2, -0.4, -0.8] as [number, number, number], rot: [0.62, -0.5, 0.48] as [number, number, number] },
      { size: [28, 18] as [number, number], pos: [-1.8, 1.4, -4.2] as [number, number, number], rot: [-0.22, 0.62, 0.3] as [number, number, number] },
      { size: [11, 9] as [number, number], pos: [0.6, -0.6, 1.5] as [number, number, number], rot: [-0.55, 0.2, -0.42] as [number, number, number] },
    ].map((p, i) => {
      const geo = new THREE.PlaneGeometry(p.size[0], p.size[1], 24, 16);
      const mat = new THREE.ShaderMaterial({
        vertexShader: PLANE_VERTEX,
        fragmentShader: PLANE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: shared.uTime,
          uIntro: shared.uIntro,
          uApproach: shared.uApproach,
          uPassage: shared.uPassage,
          uSeed: { value: i + 1 },
          uColor: { value: new THREE.Color(i % 2 === 0 ? '#d8c092' : '#cfd6df') },
        },
      });
      return { ...p, geo, mat };
    });

    return { crystalGeo, crystalMat, latticeGeo, latticeMat, seedGeo, seedMat, filamentGeo, filamentMat, filaments, planes };
  }, [shared]);

  const background = useMemo(() => {
    const random = seededRandom(2026);
    const monoliths = Array.from({ length: 12 }, (_, i) => ({
      position: [(random() - 0.5) * 105, -8 + random() * 30, -42 - random() * 40] as [number, number, number],
      rotation: [(random() - 0.5) * 0.2, (random() - 0.5) * 0.9, (random() - 0.5) * 0.28] as [number, number, number],
      scale: [4 + random() * 10, 32 + random() * 55, 5 + random() * 9] as [number, number, number],
      geo: createMegalithGeometry(1, 1, 1, 900 + i * 31),
      material: createArchitecturalMaterial(shared, {
        base: '#07090d',
        edge: '#8f8470',
        roughness: 0.4,
        metalness: 0.85,
        revealOrder: i * 0.04,
        glow: 0.65,
        ripple: 0,
      }),
    }));
    const arcs = [
      { radius: 30, tube: 0.05, arc: 4.4, pos: [-12, 4, -34] as [number, number, number], rot: [0.5, 0.35, 0.8] as [number, number, number], speed: 0.011, color: '#c9ad78' },
      { radius: 46, tube: 0.07, arc: 3.6, pos: [16, -4, -56] as [number, number, number], rot: [-0.35, -0.5, -0.4] as [number, number, number], speed: -0.007, color: '#b9c2cc' },
      { radius: 66, tube: 0.09, arc: 5.1, pos: [0, 12, -78] as [number, number, number], rot: [0.8, -0.2, 1.9] as [number, number, number], speed: 0.004, color: '#9d8d6d' },
    ].map((a, i) => ({
      ...a,
      geo: new THREE.TorusGeometry(a.radius, a.tube, 4, 180, a.arc),
      mat: createLightStripMaterial(shared, { color: a.color, intensity: 0.85, revealOrder: 0.1, seed: i + 9 }),
    }));
    return { monoliths, arcs };
  }, [shared]);

  const cleanups = useMemo(() => {
    const items: Array<{ dispose: () => void }> = [];
    frames.forEach((f) => items.push(f.geo, f.material, f.inlayMat, f.unitBox));
    orbits.forEach((o) => items.push(o.geo, o.material));
    megaliths.forEach((m) => items.push(m.geo, m.material, m.stripMat, m.stripGeo));
    items.push(
      coreParts.crystalGeo,
      coreParts.crystalMat,
      coreParts.latticeGeo,
      coreParts.latticeMat,
      coreParts.seedGeo,
      coreParts.seedMat,
      coreParts.filamentGeo,
      coreParts.filamentMat,
    );
    coreParts.planes.forEach((p) => items.push(p.geo, p.mat));
    background.monoliths.forEach((m) => items.push(m.geo, m.material));
    background.arcs.forEach((a) => items.push(a.geo, a.mat));
    return items;
  }, [frames, orbits, megaliths, coreParts, background]);

  useEffect(() => {
    return () => cleanups.forEach((item) => item.dispose());
  }, [cleanups]);

  const tmpVec = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const t = shared.uTime.value;
    const passage = shared.uPassage.value;
    const approach = shared.uApproach.value;

    frames.forEach((f, i) => {
      const group = frameRefs.current[i];
      if (!group) return;
      // Non-uniform orbital drift, plus aperture blades fanning open during passage.
      group.rotation.z = f.spec.rotation[2] + t * f.spec.speed + passage * (i % 2 === 0 ? 0.55 : -0.48);
      group.rotation.x = f.spec.rotation[0] + Math.sin(t * 0.11 + i * 1.7) * 0.06 + passage * (i - 1.5) * 0.22;
      group.rotation.y = f.spec.rotation[1] + Math.cos(t * 0.09 + i * 2.1) * 0.05 + passage * (i % 2 === 0 ? -0.4 : 0.36);
      const expand = 1 + passage * (0.22 + i * 0.16) + approach * (i * 0.025);
      group.scale.setScalar(expand);
      group.position.z = f.spec.position[2] + passage * (i - 1.2) * 3.4;
    });

    orbits.forEach((o, i) => {
      const group = orbitRefs.current[i];
      if (!group) return;
      group.rotation.y = o.rot[1] + t * o.speed + passage * (i % 2 === 0 ? 0.8 : -0.7);
      group.rotation.z = o.rot[2] + Math.sin(t * 0.07 + i) * 0.08;
      // Orbits flatten toward a shared ecliptic during passage (gravitational pull).
      group.rotation.x = lerp(o.rot[0], Math.PI * 0.42, passage * 0.75);

      for (let b = 0; b < o.beacons; b += 1) {
        const mesh = beaconRefs.current[i * 10 + b];
        if (!mesh) continue;
        const u = ((t * (0.02 + i * 0.006) * (i % 2 === 0 ? 1 : -1) + b / o.beacons + i * 0.13) % 1 + 1) % 1;
        o.curve.getPointAt(u, tmpVec);
        mesh.position.copy(tmpVec);
        mesh.rotation.y = t * 1.4 + b;
        mesh.rotation.x = t * 0.9 + b * 0.5;
        const s = (0.8 + 0.4 * Math.sin(t * 2 + b * 2)) * (1 + passage * 1.4);
        mesh.scale.setScalar(s);
      }
    });

    if (coreGroupRef.current) {
      coreGroupRef.current.rotation.y = t * 0.07 + passage * 2.2;
      coreGroupRef.current.rotation.x = Math.sin(t * 0.13) * 0.12 + passage * 0.4;
    }
    if (crystalRef.current) {
      crystalRef.current.rotation.z = -t * 0.11;
      crystalRef.current.scale.setScalar(1 + Math.sin(t * 0.7) * 0.035 + passage * 0.5);
    }
    if (latticeRef.current) {
      latticeRef.current.rotation.y = t * 0.16;
      latticeRef.current.rotation.z = t * 0.09;
    }
    if (filamentGroupRef.current) {
      filamentGroupRef.current.rotation.z = t * 0.05;
    }
    coreParts.filaments.forEach((f, i) => {
      const holder = filamentGroupRef.current?.children[i];
      if (!holder) return;
      const pulse = 0.85 + 0.22 * Math.sin(t * 0.6 + f.phase);
      holder.scale.set(1 + passage, f.length * pulse * (1 + passage * 1.3 + shared.uApproach.value * 0.25), 1 + passage);
    });

    planeRefs.current.forEach((mesh, i) => {
      if (!mesh) return;
      const p = coreParts.planes[i];
      mesh.rotation.z = p.rot[2] + t * (i % 2 === 0 ? 0.012 : -0.009) + passage * (i - 2) * 0.22;
      mesh.position.z = p.pos[2] + passage * (i - 2) * 1.8;
    });

    bgArcRefs.current.forEach((mesh, i) => {
      if (!mesh) return;
      const a = background.arcs[i];
      mesh.rotation.z = a.rot[2] + t * a.speed;
    });
  });

  return (
    <>
      {/* Distant architectural silhouettes and vast broken rings fading into darkness */}
      <group>
        {background.monoliths.map((m, i) => (
          <mesh key={i} geometry={m.geo} material={m.material} position={m.position} rotation={m.rotation} scale={m.scale} />
        ))}
        {background.arcs.map((a, i) => (
          <mesh
            key={i}
            geometry={a.geo}
            material={a.mat}
            position={a.pos}
            rotation={a.rot}
            ref={(el) => {
              bgArcRefs.current[i] = el;
            }}
          />
        ))}
      </group>

      {/* Megalithic colonnade */}
      <group>
        {megaliths.map((m, i) => (
          <group key={i} position={m.position} rotation={m.rotation} scale={m.scale}>
            <mesh geometry={m.geo} material={m.material} />
            {m.hasStrip && (
              <mesh
                geometry={m.stripGeo}
                material={m.stripMat}
                position={[-0.505, 0, 0.5]}
              />
            )}
          </group>
        ))}
      </group>

      {/* Monumental asymmetrical folded frames */}
      {frames.map((f, index) => (
        <group
          key={index}
          position={f.spec.position}
          rotation={f.spec.rotation}
          ref={(el) => {
            frameRefs.current[index] = el;
          }}
        >
          <mesh geometry={f.geo} material={f.material} />
          {f.inlays.map((bar, bi) => (
            <mesh
              key={bi}
              geometry={f.unitBox}
              material={f.inlayMat}
              position={bar.position}
              rotation={[0, 0, bar.angle]}
              scale={[bar.length, 0.022, 0.02]}
            />
          ))}
        </group>
      ))}

      {/* Eccentric orbital bands + travelling beacons */}
      {orbits.map((o, oi) => (
        <group
          key={oi}
          position={[CORE_POS.x, CORE_POS.y, CORE_POS.z]}
          rotation={o.rot}
          ref={(el) => {
            orbitRefs.current[oi] = el;
          }}
        >
          <mesh geometry={o.geo} material={o.material} />
          {Array.from({ length: o.beacons }, (_, bi) => (
            <mesh
              key={bi}
              ref={(el) => {
                beaconRefs.current[oi * 10 + bi] = el;
              }}
            >
              <octahedronGeometry args={[0.12, 0]} />
              <primitive object={coreParts.filamentMat} attach="material" />
            </mesh>
          ))}
        </group>
      ))}

      {/* Central fractured singularity core + layered dimensional planes */}
      <group position={[CORE_POS.x, CORE_POS.y, CORE_POS.z]}>
        <group ref={coreGroupRef}>
          <mesh geometry={coreParts.seedGeo} material={coreParts.seedMat} />
          <mesh ref={crystalRef} geometry={coreParts.crystalGeo} material={coreParts.crystalMat} />
          <lineSegments ref={latticeRef} geometry={coreParts.latticeGeo} material={coreParts.latticeMat} />
          <group ref={filamentGroupRef}>
            {coreParts.filaments.map((f, i) => (
              <mesh
                key={i}
                geometry={coreParts.filamentGeo}
                material={coreParts.filamentMat}
                quaternion={f.quaternion}
              />
            ))}
          </group>
        </group>
        {coreParts.planes.map((p, i) => (
          <mesh
            key={i}
            geometry={p.geo}
            material={p.mat}
            position={p.pos}
            rotation={p.rot}
            ref={(el) => {
              planeRefs.current[i] = el;
            }}
          />
        ))}
      </group>
    </>
  );
}
