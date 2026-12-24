'use client';

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping, wrapEffect } from '@react-three/postprocessing';
import { BlendFunction, Effect, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { damp } from '@/three/hooks';
import { useEffectiveQuality } from '@/state/settingsStore';
import { thresholdController } from './thresholdController';

const DISTORTION_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uAspect;
uniform vec2 uLensPos;
uniform vec2 uCorePos;
uniform float uLensStrength;
uniform float uCoreStrength;
uniform float uPassage;
uniform float uRippleBoost;
uniform vec4 uRipples[5];

vec2 applyField(vec2 uv) {
  // Gravitational lensing around the monumental structure (light bending near mass).
  vec2 dCore = uv - uCorePos;
  vec2 dCoreA = vec2(dCore.x * uAspect, dCore.y);
  float r2 = dot(dCoreA, dCoreA);
  float pull = min(uCoreStrength / (r2 + 0.022), 3.2);
  vec2 dirCore = normalize(dCore + vec2(1e-5));
  uv += dCore * pull * 0.018;

  // Gentle vortex curl near core.
  float curl = exp(-r2 * 14.0) * uCoreStrength * 0.06;
  mat2 rotM = mat2(cos(curl), -sin(curl), sin(curl), cos(curl));
  dCore = rotM * dCore;
  uv = mix(uv, uCorePos + dCore, exp(-r2 * 14.0) * 0.5);

  // Localized optical lens bubble following the pointer.
  vec2 dL = (uv - uLensPos) * vec2(uAspect, 1.0);
  float rl = length(dL);
  float bubble = exp(-rl * rl * 32.0) * uLensStrength;
  uv += normalize(dL + vec2(1e-5)) * vec2(1.0 / uAspect, 1.0) * bubble * (0.11 - rl) * 0.42;

  // Expanding click shockwaves: ring refraction displacement.
  for (int i = 0; i < 5; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.001) {
      float radius = rp.z * 0.95;
      vec2 dr = (uv - rp.xy) * vec2(uAspect, 1.0);
      float dist = length(dr);
      float band = exp(-pow((dist - radius) * 18.0, 2.0));
      float decay = exp(-rp.z * 1.85) * rp.w;
      uv += (dr / max(dist, 1e-4)) * vec2(1.0 / uAspect, 1.0) * band * decay * 0.036;
    }
  }

  // Passage: vortex acceleration and pull into the aperture center.
  if (uPassage > 0.001) {
    vec2 dp = uv - uCorePos;
    float rp = length(dp);
    float ang = uPassage * uPassage * 1.35 * exp(-rp * 2.4);
    mat2 twist = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    dp = twist * dp;
    uv = uCorePos + dp * (1.0 - uPassage * 0.36);
  }

  return uv;
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 fieldUv = applyField(uv);
  float borderMask = smoothstep(0.0, 0.065, uv.x) * smoothstep(1.0, 0.935, uv.x)
                   * smoothstep(0.0, 0.065, uv.y) * smoothstep(1.0, 0.935, uv.y);
  vec2 warped = clamp(mix(uv, fieldUv, borderMask), vec2(0.002), vec2(0.998));
  vec2 radialDir = normalize(uv - vec2(0.5) + vec2(1e-5));
  float ca = 0.0007 + uRippleBoost * 0.0018 + uPassage * uPassage * 0.0065 + uLensStrength * 0.0006;

  float r = texture2D(inputBuffer, clamp(warped + radialDir * ca, vec2(0.001), vec2(0.999))).r;
  float g = texture2D(inputBuffer, warped).g;
  float b = texture2D(inputBuffer, clamp(warped - radialDir * ca, vec2(0.001), vec2(0.999))).b;
  vec3 col = vec3(r, g, b);

  // Warm ivory/champagne radiance wash ONLY at the final boundary crossing.
  if (uPassage > 0.001) {
    float distCore = length((uv - uCorePos) * vec2(uAspect, 1.0));
    float wash = pow(clamp(uPassage, 0.0, 1.2), 7.0) * exp(-distCore * 3.2) * 0.82;
    col += vec3(1.0, 0.92, 0.76) * wash;
  }

  // Subtle installation-grade vignette and fine film grain (pre-tonemapping).
  float vig = smoothstep(1.42, 0.28, length((uv - 0.5) * vec2(uAspect * 0.82, 1.0)));
  col *= mix(0.34, 1.0, vig);

  float grain = fract(sin(dot(uv * vec2(1440.0, 900.0) + fract(uTime) * 91.0, vec2(12.9898, 78.233))) * 43758.5453);
  col += (grain - 0.5) * 0.0045;

  outputColor = vec4(max(col, vec3(0.0)), inputColor.a);
}
`;

class DimensionalDistortionEffect extends Effect {
  constructor(options?: { blendFunction?: BlendFunction }) {
    super('DimensionalDistortionEffect', DISTORTION_FRAGMENT, {
      blendFunction: options?.blendFunction ?? BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['uTime', new THREE.Uniform(0)],
        ['uAspect', new THREE.Uniform(1.6)],
        ['uLensPos', new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
        ['uCorePos', new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
        ['uLensStrength', new THREE.Uniform(0.5)],
        ['uCoreStrength', new THREE.Uniform(0.5)],
        ['uPassage', new THREE.Uniform(0)],
        ['uRippleBoost', new THREE.Uniform(0)],
        [
          'uRipples',
          new THREE.Uniform(Array.from({ length: 5 }, () => new THREE.Vector4(0.5, 0.5, 99, 0))),
        ],
      ]),
    });
  }
}

const WrappedDistortion = wrapEffect(DimensionalDistortionEffect);

export function ThresholdPostEffects() {
  const quality = useEffectiveQuality();
  const effectRef = useRef<DimensionalDistortionEffect | null>(null);
  const lensSmooth = useRef({ x: 0.5, y: 0.5 });
  const rippleSlots = useRef(
    Array.from({ length: 5 }, () => ({ x: 0.5, y: 0.5, born: -100, strength: 0 })),
  );
  const rippleCursor = useRef(0);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof HTMLCanvasElement)) return;
      const u = event.clientX / Math.max(1, window.innerWidth);
      const v = 1 - event.clientY / Math.max(1, window.innerHeight);
      const slot = rippleSlots.current[rippleCursor.current % rippleSlots.current.length];
      rippleCursor.current += 1;
      slot.x = u;
      slot.y = v;
      slot.born = performance.now() / 1000;
      slot.strength = 1.0;
      thresholdController.lensStrength = 1.35;
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useFrame((state, delta) => {
    const effect = effectRef.current;
    if (!effect) return;
    const dt = Math.min(delta, 0.05);
    const now = performance.now() / 1000;
    const c = thresholdController;

    lensSmooth.current.x = damp(lensSmooth.current.x, c.lensUV.x, 7, dt);
    lensSmooth.current.y = damp(lensSmooth.current.y, c.lensUV.y, 7, dt);
    c.lensStrength = damp(c.lensStrength, 0.55 + c.approach * 0.35, 2.4, dt);

    const uLensPos = effect.uniforms.get('uLensPos')?.value as THREE.Vector2;
    const uCorePos = effect.uniforms.get('uCorePos')?.value as THREE.Vector2;
    uLensPos.set(lensSmooth.current.x, lensSmooth.current.y);
    uCorePos.set(c.coreUV.x, c.coreUV.y);

    effect.uniforms.get('uTime')!.value = state.clock.elapsedTime;
    effect.uniforms.get('uAspect')!.value = state.size.width / Math.max(1, state.size.height);
    effect.uniforms.get('uLensStrength')!.value = c.lensStrength;
    effect.uniforms.get('uCoreStrength')!.value = c.coreStrength + c.approach * 0.22;
    effect.uniforms.get('uPassage')!.value = c.passageActive
      ? Math.min(1.15, c.passageElapsed / Math.max(0.6, c.passageDurationNavigate))
      : 0;

    let rippleSum = 0;
    const vecArr = effect.uniforms.get('uRipples')?.value as THREE.Vector4[];
    rippleSlots.current.forEach((slot, i) => {
      const age = now - slot.born;
      if (age >= 0 && age < 3.2) {
        vecArr[i].set(slot.x, slot.y, age, slot.strength);
        rippleSum += Math.exp(-age * 1.8) * slot.strength;
      } else {
        vecArr[i].set(0.5, 0.5, 99, 0);
      }
    });
    effect.uniforms.get('uRippleBoost')!.value = Math.min(1, rippleSum);
  });

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {quality !== 'low' && (
        <Bloom
          intensity={0.42}
          luminanceThreshold={0.85}
          luminanceSmoothing={0.24}
          mipmapBlur
          radius={0.68}
        />
      )}
      <WrappedDistortion ref={effectRef} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
