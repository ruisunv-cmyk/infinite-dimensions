'use client';

import { Bloom, EffectComposer, Noise, Vignette } from '@react-three/postprocessing';
import { useEffectiveQuality } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import { ThresholdPostEffects } from '@/worlds/threshold/ThresholdEffects';

export function WorldEffects() {
  const quality = useEffectiveQuality();
  const world = useUniverseStore((state) => state.displayedWorld);

  // Homepage has its own bespoke lensing, refraction and restrained-bloom pipeline.
  if (world === 'threshold') return <ThresholdPostEffects />;

  // Fractal Worlds and Hyperspace keep crisp raw stipple output (no bloom /
  // tone-mapping haze) on every tier so blue star clusters never wash out.
  if (world === 'fractal-worlds' || world === 'hyperspace') return null;

  if (quality === 'low') return null;

  const isLuminous = world === 'beyond' || world === 'nexus';
  const bloomIntensity =
    world === 'beyond'
      ? quality === 'high'
        ? 0.42
        : 0.3
      : quality === 'high'
        ? isLuminous
          ? 0.85
          : 0.62
        : isLuminous
          ? 0.55
          : 0.44;
  const bloomThreshold = world === 'beyond' ? 0.58 : 0.48;

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={bloomThreshold}
        luminanceSmoothing={0.28}
        mipmapBlur
        radius={0.72}
      />
      <Noise opacity={quality === 'high' ? 0.028 : 0.018} />
      <Vignette eskil={false} offset={0.22} darkness={0.72} />
    </EffectComposer>
  );
}
