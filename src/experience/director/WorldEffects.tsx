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

  // Fractal Worlds keeps crisp raw stipple output (no bloom / tone-mapping haze)
  // on every tier so its blue star-cluster lattice never washes into violet.
  if (world === 'fractal-worlds') return null;

  if (quality === 'low') return null;

  const isLuminous = world === 'beyond' || world === 'nexus';
  const bloomIntensity =
    quality === 'high' ? (isLuminous ? 0.95 : 0.72) : isLuminous ? 0.6 : 0.48;

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={0.42}
        luminanceSmoothing={0.28}
        mipmapBlur
        radius={0.72}
      />
      <Noise opacity={quality === 'high' ? 0.028 : 0.018} />
      <Vignette eskil={false} offset={0.22} darkness={0.72} />
    </EffectComposer>
  );
}
