'use client';

import { Suspense, type ComponentType } from 'react';
import { QualityProbe } from '@/experience/quality/QualityProbe';
import { WorldEffects } from '@/experience/director/WorldEffects';
import { useUniverseStore } from '@/state/universeStore';
import type { SceneId } from '@/types/universe';
import { ThresholdScene } from '@/worlds/threshold/ThresholdScene';
import { NexusScene } from '@/worlds/nexus/NexusScene';
import { VoidScene } from '@/worlds/void/VoidScene';
import { GeometriaScene } from '@/worlds/geometria/GeometriaScene';
import { FractalScene } from '@/worlds/fractal-worlds/FractalScene';
import { HyperspaceScene } from '@/worlds/hyperspace/HyperspaceScene';
import { TemporalScene } from '@/worlds/temporal/TemporalScene';
import { BeyondScene } from '@/worlds/beyond/BeyondScene';

const SCENES: Record<SceneId, ComponentType> = {
  threshold: ThresholdScene,
  nexus: NexusScene,
  void: VoidScene,
  geometria: GeometriaScene,
  'fractal-worlds': FractalScene,
  hyperspace: HyperspaceScene,
  temporal: TemporalScene,
  beyond: BeyondScene,
};

export function SceneDirector() {
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const Scene = SCENES[displayedWorld];

  return (
    <>
      <fog attach="fog" args={['#050608', 28, 120]} />
      <Suspense fallback={null}>
        <Scene key={displayedWorld} />
      </Suspense>
      <WorldEffects />
      <QualityProbe />
    </>
  );
}
