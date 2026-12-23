'use client';

import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { audioEngine } from '@/audio/AudioEngine';
import { useWorldCommand } from '@/lib/commands';
import { unlockFragment } from '@/lib/discovery';
import {
  clamp,
  damp,
  easeOutCubic,
  lerp,
  seededRandom,
  useEntrance,
  usePrefersReducedMotion,
  useTelemetryReporter,
  useWorldInput,
} from '@/three/hooks';
import { useDisposable } from '@/three/useDisposable';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';

const FRACTAL_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRACTAL_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uAspect;
uniform vec2 uOrbit;
uniform float uDepth;
uniform float uFold;
uniform float uCrystallize;
uniform float uSteps;
uniform float uIter;
uniform float uScale;

float gTrap = 0.0;

mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float mandelbox(vec3 p) {
  vec3 z = p;
  float dr = 1.0;
  float trap = 1e10;
  float scale = uScale;
  for (int i = 0; i < 12; i++) {
    if (float(i) >= uIter) break;
    z = clamp(z, -1.0, 1.0) * 2.0 - z;
    float r2 = dot(z, z);
    if (r2 < 0.25) {
      z *= 4.0;
      dr *= 4.0;
    } else if (r2 < 1.0) {
      z /= r2;
      dr /= r2;
    }
    z = z * scale + p;
    dr = dr * abs(scale) + 1.0;
    trap = min(trap, length(z));
  }
  gTrap = trap;
  return length(z) / abs(dr);
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.0016, 0.0);
  return normalize(vec3(
    mandelbox(p + e.xyy) - mandelbox(p - e.xyy),
    mandelbox(p + e.yxy) - mandelbox(p - e.yxy),
    mandelbox(p + e.yyx) - mandelbox(p - e.yyx)
  ));
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 3; i++) {
    float h = 0.03 + 0.09 * float(i);
    float d = mandelbox(p + n * h);
    occ += (h - d) * sca;
    sca *= 0.7;
  }
  return clamp(1.0 - 1.6 * occ, 0.0, 1.0);
}

void main() {
  vec2 uv = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  // The camera drifts inside the fold's outer cavity; scrolling descends toward
  // and then into the structure while the fold rule reshapes it.
  vec3 ro = vec3(0.0, 0.0, 4.6 - uDepth * 0.24);
  vec3 rd = normalize(vec3(uv, -1.65));

  ro.xz *= rot(uOrbit.x);
  rd.xz *= rot(uOrbit.x);
  ro.yz *= rot(uOrbit.y);
  rd.yz *= rot(uOrbit.y);
  ro.xy *= rot(uOrbit.x * 0.35);
  rd.xy *= rot(uOrbit.x * 0.35);

  float t = 0.02;
  bool hit = false;
  float trap = 1.0;
  for (int i = 0; i < 72; i++) {
    if (float(i) >= uSteps) break;
    vec3 p = ro + rd * t;
    float d = mandelbox(p);
    if (d < 0.0012 * t + 0.0002) {
      hit = true;
      trap = gTrap;
      break;
    }
    t += d * 0.82;
    if (t > 16.0) break;
  }

  vec3 deep = vec3(0.008, 0.011, 0.02);
  vec3 bg = mix(deep, vec3(0.02, 0.017, 0.044), smoothstep(-1.0, 1.0, uv.y));
  bg += vec3(0.09, 0.12, 0.24) * exp(-length(uv * vec2(0.7, 1.0)) * 1.7) * 0.16;

  vec3 col = bg;
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    float ao = calcAO(p, n);
    float dif = clamp(dot(n, normalize(vec3(0.5, 0.82, 0.42))), 0.0, 1.0);
    float back = clamp(dot(n, normalize(vec3(-0.6, -0.2, 0.7))), 0.0, 1.0);
    float rim = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 2.8);
    float trapMix = smoothstep(0.35, 2.0, trap);

    vec3 blue = vec3(0.27, 0.42, 0.6);
    vec3 amethyst = vec3(0.41, 0.31, 0.64);
    vec3 silver = vec3(0.78, 0.82, 0.9);
    vec3 base = mix(deep, blue, 0.22 + 0.4 * trapMix);
    base = mix(base, amethyst, smoothstep(0.25, 0.9, 1.0 - trapMix) * 0.7);
    base *= 0.16 + 0.66 * dif;
    base += blue * back * 0.16;
    base += blue * ao * 0.08;
    base += silver * rim * (0.3 + 0.16 * uCrystallize);
    base += silver * uCrystallize * 0.1 * (0.5 + 0.5 * sin(p.y * 9.0 + uTime * 1.2));

    float fog = 1.0 - exp(-t * 0.19);
    col = mix(base, bg, fog * 0.78);
  }

  col += vec3(0.08, 0.1, 0.19) * uCrystallize * 0.12 * (1.0 - smoothstep(0.0, 1.4, length(uv)));
  // Deepen the frame edges so the overlay typography always sits on quiet ground.
  float vig = smoothstep(1.3, 0.3, length(uv * vec2(0.6, 0.88)));
  col *= mix(0.2, 1.0, vig);
  gl_FragColor = vec4(col, 1.0);
}
`;

const LATTICE_VERTEX = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vPosW = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const LATTICE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vNormalW;
varying vec3 vPosW;
uniform vec3 uBlue;
uniform vec3 uAmethyst;
uniform vec3 uCore;
uniform float uTime;
uniform float uCrystal;
void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vPosW);
  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2);
  float light = 0.35 + 0.65 * clamp(dot(n, normalize(vec3(0.45, 0.8, 0.5))), 0.0, 1.0);
  float band = 0.5 + 0.5 * sin(vPosW.y * 2.4 + uTime * 0.6 + vPosW.x * 1.3);
  vec3 col = mix(uBlue, uAmethyst, band * 0.75);
  col *= 0.35 + light * 0.8;
  col += uCore * fres * (0.65 + uCrystal * 0.8);
  col += uCore * uCrystal * 0.22;
  gl_FragColor = vec4(col, 1.0);
}
`;

function CrystalLattice({
  orbitRef,
  depthRef,
  foldRef,
  crystallizeRef,
  timeRef,
}: {
  orbitRef: MutableRefObject<{ x: number; y: number }>;
  depthRef: MutableRefObject<number>;
  foldRef: MutableRefObject<number>;
  crystallizeRef: MutableRefObject<number>;
  timeRef: MutableRefObject<number>;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const groupRef = useRef<THREE.Group>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const base = useMemo(() => {
    const random = seededRandom(808);
    const items: Array<{ pos: THREE.Vector3; scale: number; rot: THREE.Euler; phase: number }> = [];
    items.push({
      pos: new THREE.Vector3(0, 0, 0),
      scale: 0.95,
      rot: new THREE.Euler(0.3, 0.5, 0.2),
      phase: 0,
    });
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      items.push({
        pos: new THREE.Vector3(Math.cos(angle) * 2.3, Math.sin(angle * 1.5) * 0.6, Math.sin(angle) * 2.3),
        scale: 0.5 + random() * 0.16,
        rot: new THREE.Euler(random() * 3, random() * 3, random() * 3),
        phase: random() * 6,
      });
    }
    for (let i = 0; i < 24; i += 1) {
      const angle = (i / 24) * Math.PI * 2 * 3;
      const radius = 3.6 + random() * 1.1;
      items.push({
        pos: new THREE.Vector3(
          Math.cos(angle) * radius,
          (random() - 0.5) * 3.8,
          Math.sin(angle) * radius,
        ),
        scale: 0.16 + random() * 0.22,
        rot: new THREE.Euler(random() * 3, random() * 3, random() * 3),
        phase: random() * 6,
      });
    }
    return items;
  }, []);

  const material = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: LATTICE_VERTEX,
        fragmentShader: LATTICE_FRAGMENT,
        uniforms: {
          uBlue: { value: new THREE.Color('#5f84ad') },
          uAmethyst: { value: new THREE.Color('#8069bf') },
          uCore: { value: new THREE.Color('#e4e2f4') },
          uTime: { value: 0 },
          uCrystal: { value: 0 },
        },
      }),
    [],
  );

  useFrame(() => {
    const group = groupRef.current;
    const mesh = meshRef.current;
    if (!group || !mesh) return;
    const orbit = orbitRef.current;
    const depth = depthRef.current;
    const fold = foldRef.current;
    const time = timeRef.current;
    group.rotation.y = orbit.x + fold * 0.65;
    group.rotation.x = orbit.y + fold * 0.28;
    const scale = 1 + depth * 0.045 + fold * 0.06;
    group.scale.setScalar(scale);
    base.forEach((item, index) => {
      dummy.position.copy(item.pos);
      dummy.position.y += Math.sin(time * 0.5 + item.phase) * 0.18;
      dummy.rotation.set(item.rot.x + time * 0.06, item.rot.y + time * 0.08, item.rot.z);
      dummy.scale.setScalar(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    material.uniforms.uTime.value = time;
    material.uniforms.uCrystal.value = crystallizeRef.current;
  });

  return (
    <group ref={groupRef}>
      <instancedMesh ref={meshRef} args={[undefined, undefined, base.length]} frustumCulled={false}>
        <octahedronGeometry args={[1, 0]} />
        <primitive object={material} attach="material" />
      </instancedMesh>
    </group>
  );
}

export function FractalScene() {
  const quality = useEffectiveQuality();
  const input = useWorldInput();
  const reducedMotion = usePrefersReducedMotion();
  const entrance = useEntrance(1.9);
  const report = useTelemetryReporter();
  const { camera, gl, setDpr } = useThree();

  const orbit = useRef({ x: 0.35, y: 0.15, targetX: 0.35, targetY: 0.15 });
  const depthRef = useRef(0);
  const foldRef = useRef(0);
  const crystallizeRef = useRef(0);
  const timeRef = useRef(0);

  const state = useRef({
    depth: 0,
    foldTarget: 0,
    fold: 0,
    hold: 0,
    discovered: false,
    crystal: 0,
    prevSpace: false,
    tension: -1,
  });

  const isRaymarch = quality !== 'low';
  const steps = quality === 'high' ? 58 : 38;
  const iterations = quality === 'high' ? 7 : 5;

  const material = useDisposable(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FRACTAL_VERTEX,
        fragmentShader: FRACTAL_FRAGMENT,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uAspect: { value: 1.6 },
          uOrbit: { value: new THREE.Vector2(0.35, 0.15) },
          uDepth: { value: 0 },
          uFold: { value: 0 },
          uCrystallize: { value: 0 },
          uSteps: { value: steps },
          uIter: { value: iterations },
          uScale: { value: 2.65 },
        },
      }),
    [steps, iterations],
  );

  useEffect(() => {
    const previous = gl.getPixelRatio();
    if (isRaymarch) setDpr(quality === 'high' ? 1.1 : 0.8);
    else setDpr(1);
    return () => {
      setDpr(previous);
    };
  }, [gl, isRaymarch, quality, setDpr]);

  useWorldCommand('fractal-worlds', (command) => {
    const s = state.current;
    if (command === 'fold') s.foldTarget = s.foldTarget > 0.5 ? 0 : 1;
    if (command === 'hold-start') input.current.externalHold = true;
    if (command === 'hold-end') input.current.externalHold = false;
    if (command === 'reset') {
      s.depth = 0;
      s.foldTarget = 0;
      orbit.current.targetX = 0.35;
      orbit.current.targetY = 0.15;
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

    if (inp.down) {
      orbit.current.targetX += inp.dx * 0.0062;
      orbit.current.targetY = clamp(orbit.current.targetY + inp.dy * 0.0042, -1.25, 1.25);
    }
    s.depth = clamp(s.depth + inp.wheel * 0.0072, 0, 8);
    if (inp.keys.has('arrowup') || inp.keys.has('w')) s.depth = clamp(s.depth + dt * 1.9, 0, 8);
    if (inp.keys.has('arrowdown') || inp.keys.has('s')) s.depth = clamp(s.depth - dt * 1.9, 0, 8);

    if (inp.tap > 0) {
      s.foldTarget = s.foldTarget > 0.5 ? 0 : 1;
      inp.tap = 0;
    }
    const space = inp.keys.has(' ');
    if (space && !s.prevSpace) s.foldTarget = s.foldTarget > 0.5 ? 0 : 1;
    s.prevSpace = space;

    inp.dx = 0;
    inp.dy = 0;
    inp.wheel = 0;

    if (!inp.down && !reducedMotion.current) orbit.current.targetX += dt * 0.045;
    orbit.current.x = damp(orbit.current.x, orbit.current.targetX, 3.2, dt);
    orbit.current.y = damp(orbit.current.y, orbit.current.targetY, 3.2, dt);

    s.fold = damp(s.fold, s.foldTarget, 2.4, dt);

    const holding = inp.down || inp.externalHold || space;
    if (holding && s.depth >= 6.85 && !s.discovered) {
      s.hold += dt;
      if (s.hold > 1.15) {
        s.discovered = true;
        unlockFragment('fractal-worlds');
      }
    } else if (!holding || s.depth < 6.85) {
      s.hold = Math.max(0, s.hold - dt * 1.6);
    }

    const crystalTarget = s.discovered
      ? 1
      : holding && s.depth >= 6.85
        ? Math.min(1, s.hold / 1.15) * 0.75
        : 0;
    s.crystal = damp(s.crystal, crystalTarget, 3, dt);

    depthRef.current = s.depth;
    foldRef.current = s.fold;
    crystallizeRef.current = s.crystal;
    timeRef.current = time;

    if (isRaymarch) {
      material.uniforms.uTime.value = time;
      material.uniforms.uAspect.value = frameState.size.width / Math.max(1, frameState.size.height);
      material.uniforms.uOrbit.value.set(orbit.current.x, orbit.current.y);
      material.uniforms.uDepth.value = s.depth;
      material.uniforms.uFold.value = s.fold;
      material.uniforms.uCrystallize.value = s.crystal;
      material.uniforms.uScale.value = lerp(2.62, 3.12, s.fold);
    } else {
      const e = easeOutCubic(entrance.current);
      camera.position.set(
        orbit.current.x * 0.4,
        0.2 + orbit.current.y * 0.3,
        11.6 - s.depth * 0.55 + (1 - e) * 4.0,
      );
      camera.lookAt(0, 0, 0);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = 42 + s.fold * 4;
        camera.updateProjectionMatrix();
      }
    }

    const depthLabel = s.depth.toFixed(1).padStart(4, '0');
    report('Descent depth', `${depthLabel} / 8.0`, s.depth / 8);

    const tension = Math.max(s.depth / 8, s.crystal);
    if (Math.abs(tension - s.tension) > 0.05) {
      s.tension = tension;
      audioEngine.setTension(tension);
    }
  });

  return (
    <>
      {isRaymarch ? (
        <mesh frustumCulled={false} renderOrder={-10}>
          <planeGeometry args={[2, 2]} />
          <primitive object={material} attach="material" />
        </mesh>
      ) : (
        <>
          <ambientLight intensity={0.55} color="#9a9ec9" />
          <directionalLight position={[4, 7, 8]} intensity={1.5} color="#e2e2f5" />
          <pointLight position={[-4, -2, 4]} intensity={30} color="#7e6bb3" distance={24} decay={2} />
          <CrystalLattice
            orbitRef={orbit}
            depthRef={depthRef}
            foldRef={foldRef}
            crystallizeRef={crystallizeRef}
            timeRef={timeRef}
          />
        </>
      )}
    </>
  );
}
