'use client';

import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { damp } from '@/three/hooks';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import type { SceneId } from '@/types/universe';

/**
 * Per-world grade. Thresholds sit higher now that ToneMapping runs inside the
 * HDR composer, so bloom kisses light sources instead of washing whole shapes
 * out, and Beyond rolls off to gold instead of clipping to flat white.
 */
const PROFILES: Record<SceneId, { bloom: [number, number]; threshold: number; exposure: number }> = {
  threshold: { bloom: [0.62, 0.46], threshold: 0.55, exposure: 1.04 },
  nexus: { bloom: [0.58, 0.44], threshold: 0.56, exposure: 1.06 },
  void: { bloom: [0.46, 0.35], threshold: 0.6, exposure: 1.05 },
  geometria: { bloom: [0.52, 0.4], threshold: 0.56, exposure: 1.0 },
  'fractal-worlds': { bloom: [0.34, 0.25], threshold: 0.7, exposure: 1.06 },
  hyperspace: { bloom: [0.44, 0.32], threshold: 0.62, exposure: 1.04 },
  temporal: { bloom: [0.54, 0.4], threshold: 0.52, exposure: 1.06 },
  beyond: { bloom: [0.38, 0.28], threshold: 0.78, exposure: 0.9 },
};

export function WorldEffects() {
  const quality = useEffectiveQuality();
  const world = useUniverseStore((state) => state.displayedWorld);
  const { gl } = useThree();

  useEffect(() => {
    gl.toneMappingExposure = PROFILES[world].exposure;
  }, [gl, world]);

  useFrame((_, delta) => {
    const target = PROFILES[useUniverseStore.getState().displayedWorld].exposure;
    gl.toneMappingExposure = damp(gl.toneMappingExposure, target, 2, Math.min(delta, 0.05));
  });

  if (quality === 'low') return null;

  const profile = PROFILES[world];
  const bloomIntensity = quality === 'high' ? profile.bloom[0] : profile.bloom[1];

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={profile.threshold}
        luminanceSmoothing={0.22}
        mipmapBlur
        radius={0.76}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Noise opacity={quality === 'high' ? 0.022 : 0.014} />
      <Vignette eskil={false} offset={0.2} darkness={0.68} />
    </EffectComposer>
  );
}
