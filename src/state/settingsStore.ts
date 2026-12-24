'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { QualityMode, QualityTier } from '@/types/universe';

export function detectInitialTier(): QualityTier {
  if (typeof window === 'undefined') return 'balanced';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 8;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  if (coarse) return memory >= 6 && cores >= 6 ? 'balanced' : 'low';
  if (memory >= 8 && cores >= 8) return 'high';
  if (memory >= 4) return 'balanced';
  return 'low';
}

interface SettingsState {
  qualityMode: QualityMode;
  detectedTier: QualityTier;
  soundEnabled: boolean;
  volume: number;
  setQualityMode: (mode: QualityMode) => void;
  setDetectedTier: (tier: QualityTier) => void;
  setSoundEnabled: (enabled: boolean) => void;
  setVolume: (volume: number) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      qualityMode: 'auto',
      detectedTier: 'balanced',
      soundEnabled: false,
      volume: 0.55,
      setQualityMode: (qualityMode) => set({ qualityMode }),
      setDetectedTier: (detectedTier) => set({ detectedTier }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
    }),
    {
      name: 'infinite-dimensions-settings',
      version: 2,
      migrate: (persistedState) => {
        const prev = (persistedState ?? {}) as Partial<
          Pick<SettingsState, 'qualityMode' | 'soundEnabled' | 'volume'>
        >;
        return {
          qualityMode: prev.qualityMode ?? 'auto',
          // The previous version stored the procedural sound toggle. Start
          // the new music player muted so playback always follows a user click.
          soundEnabled: false,
          volume: typeof prev.volume === 'number' ? prev.volume : 0.55,
        };
      },
      partialize: (state) => ({
        qualityMode: state.qualityMode,
        soundEnabled: state.soundEnabled,
        volume: state.volume,
      }),
    },
  ),
);

export function useEffectiveQuality(): QualityTier {
  return useSettingsStore((state) =>
    state.qualityMode === 'auto' ? state.detectedTier : state.qualityMode,
  );
}

export function tierAmount(tier: QualityTier): number {
  if (tier === 'high') return 1;
  if (tier === 'balanced') return 0.65;
  return 0.35;
}
