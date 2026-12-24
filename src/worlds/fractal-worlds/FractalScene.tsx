'use client';

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { audioEngine } from '@/audio/AudioEngine';
import { useWorldCommand } from '@/lib/commands';
import { unlockFragment } from '@/lib/discovery';
import {
  clamp,
  damp,
  lerp,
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
  vec2 e = vec2(0.0014, 0.0);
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
  return clamp(1.0 - 1.8 * occ, 0.0, 1.0);
}

vec3 thinFilm(float phase) {
  return 0.5 + 0.5 * cos(6.28318 * (vec3(0.58, 0.72, 0.92) + phase));
}

void main() {
  vec2 uv = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  // Start far enough back to read the whole sculpture, then descend toward and
  // into the fold while the fold rule reshapes the box scale.
  vec3 ro = vec3(0.0, 0.0, 14.4 - uDepth * 1.06);
  vec3 rd = normalize(vec3(uv * 0.95, -2.05));

  ro.xz *= rot(uOrbit.x);
  rd.xz *= rot(uOrbit.x);
  ro.yz *= rot(uOrbit.y);
  rd.yz *= rot(uOrbit.y);
  ro.xy *= rot(uOrbit.x * 0.35 + uFold * 0.25);
  rd.xy *= rot(uOrbit.x * 0.35 + uFold * 0.25);

  float t = 0.02;
  bool hit = false;
  float trap = 1.0;
  for (int i = 0; i < 72; i++) {
    if (float(i) >= uSteps) break;
    vec3 p = ro + rd * t;
    float d = mandelbox(p);
    if (d < 0.0018 * t + 0.0004) {
      hit = true;
      trap = gTrap;
      break;
    }
    t += d * 0.72;
    if (t > 18.0) break;
  }

  vec3 deep = vec3(0.006, 0.009, 0.02);
  vec3 bg = mix(deep, vec3(0.016, 0.016, 0.044), smoothstep(-1.0, 1.0, uv.y));
  bg += vec3(0.12, 0.12, 0.34) * exp(-length(uv * vec2(0.8, 1.0)) * 1.7) * 0.24;

  vec3 col = bg;
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcNormal(p);
    float ao = calcAO(p, n);
    vec3 v = -rd;
    vec3 keyDir = normalize(vec3(0.55, 0.76, 0.45));
    vec3 fillDir = normalize(vec3(-0.68, -0.22, 0.66));
    float dif = clamp(dot(n, keyDir), 0.0, 1.0);
    float back = clamp(dot(n, fillDir), 0.0, 1.0);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 3.8);
    float specKey = pow(clamp(dot(reflect(-keyDir, n), v), 0.0, 1.0), 56.0);
    float specFill = pow(clamp(dot(reflect(-fillDir, n), v), 0.0, 1.0), 28.0);
    float trapMix = smoothstep(0.2, 2.1, trap);

    vec3 midnight = vec3(0.004, 0.008, 0.028);
    vec3 blue = vec3(0.016, 0.065, 0.62);
    vec3 amethyst = vec3(0.18, 0.022, 0.58);
    vec3 silver = vec3(0.86, 0.92, 1.0);
    vec3 irid = mix(blue, amethyst, 0.5 + 0.5 * sin(trap * 5.0 + (1.0 - ndv) * 4.0 + uFold * 2.0));

    vec3 base = mix(midnight, blue * 0.46, trapMix);
    base = mix(base, amethyst * 0.46, (1.0 - trapMix) * 0.65);
    base *= (0.1 + 0.9 * pow(dif, 1.2)) * (0.25 + 0.75 * ao);
    base += amethyst * back * 0.52 * ao;
    base += irid * fres * 0.9;
    base += silver * (specKey * 1.6 + specFill * 0.5) * (0.25 + 0.75 * ao);
    base += mix(blue, silver, 0.4) * pow(max(0.0, 1.0 - trap * 1.6), 4.0) * 0.45;
    base += silver * uCrystallize * (0.16 + 0.14 * sin(p.y * 14.0 + p.x * 8.0 - uTime * 2.4)) * (0.3 + fres);

    float fog = 1.0 - exp(-max(0.0, t - 4.5) * 0.11);
    col = mix(base, bg + blue * 0.035, fog * 0.72);
  }

  col += vec3(0.1, 0.09, 0.22) * uCrystallize * 0.14 * (1.0 - smoothstep(0.0, 1.4, length(uv)));
  // Vignette the frame edges so typography sits on quiet ground.
  float vig = smoothstep(1.45, 0.35, length(uv * vec2(0.58, 0.86)));
  col *= mix(0.22, 1.0, vig);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function FractalScene() {
  const quality = useEffectiveQuality();
  const input = useWorldInput();
  const reducedMotion = usePrefersReducedMotion();
  const report = useTelemetryReporter();
  const { gl, setDpr, camera } = useThree();

  const orbit = useRef({ x: 0.35, y: 0.15, targetX: 0.35, targetY: 0.15 });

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

  const steps = quality === 'high' ? 64 : quality === 'balanced' ? 44 : 26;
  const iterations = quality === 'high' ? 8 : quality === 'balanced' ? 6 : 4;
  const dpr = quality === 'high' ? 1.15 : quality === 'balanced' ? 0.85 : 0.55;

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
    setDpr(dpr);
    return () => {
      setDpr(previous);
    };
  }, [dpr, gl, setDpr]);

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

    material.uniforms.uTime.value = time;
    material.uniforms.uAspect.value = frameState.size.width / Math.max(1, frameState.size.height);
    material.uniforms.uOrbit.value.set(orbit.current.x, orbit.current.y);
    material.uniforms.uDepth.value = s.depth;
    material.uniforms.uFold.value = s.fold;
    material.uniforms.uCrystallize.value = s.crystal;
    material.uniforms.uScale.value = lerp(2.4, 2.95, s.fold);

    camera.position.set(0, 0, 10);

    const depthLabel = s.depth.toFixed(1).padStart(4, '0');
    report('Descent depth', `${depthLabel} / 8.0`, s.depth / 8);

    const tension = Math.max(s.depth / 8, s.crystal);
    if (Math.abs(tension - s.tension) > 0.05) {
      s.tension = tension;
      audioEngine.setTension(tension);
    }
  });

  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}
