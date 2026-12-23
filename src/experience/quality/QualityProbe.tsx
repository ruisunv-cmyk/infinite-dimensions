'use client';

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { detectInitialTier, useSettingsStore } from '@/state/settingsStore';

export function QualityProbe() {
  const qualityMode = useSettingsStore((state) => state.qualityMode);
  const setDetectedTier = useSettingsStore((state) => state.setDetectedTier);
  const windowRef = useRef({ time: 0, frames: 0, warmup: 2.5 });

  useEffect(() => {
    setDetectedTier(detectInitialTier());
  }, [setDetectedTier]);

  useFrame((_, delta) => {
    if (qualityMode !== 'auto') return;
    const sample = windowRef.current;
    if (sample.warmup > 0) {
      sample.warmup -= delta;
      return;
    }
    sample.time += delta;
    sample.frames += 1;
    if (sample.time < 2.4) return;

    const fps = sample.frames / sample.time;
    const current = useSettingsStore.getState().detectedTier;
    let next = current;
    if (fps < 26) next = 'low';
    else if (fps < 46 && current === 'high') next = 'balanced';
    if (next !== current) setDetectedTier(next);

    sample.time = 0;
    sample.frames = 0;
  });

  return null;
}
