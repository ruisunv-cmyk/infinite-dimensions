'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { FRAGMENTS } from '@/content/fragments';

const VALID_IDS = new Set(FRAGMENTS.map((fragment) => fragment.id));

interface DiscoveryState {
  found: string[];
  addFragment: (id: string) => boolean;
  reset: () => void;
}

export const useDiscoveryStore = create<DiscoveryState>()(
  persist(
    (set, get) => ({
      found: [],
      addFragment: (id) => {
        if (!VALID_IDS.has(id)) return false;
        const current = get().found;
        if (current.includes(id)) return false;
        set({ found: [...current, id] });
        return true;
      },
      reset: () => set({ found: [] }),
    }),
    {
      name: 'infinite-dimensions-discovery',
      version: 1,
      partialize: (state) => ({ found: state.found }),
      merge: (persisted, current) => {
        const raw = (persisted as { found?: unknown } | undefined)?.found;
        const found = Array.isArray(raw)
          ? raw.filter((id): id is string => typeof id === 'string' && VALID_IDS.has(id))
          : [];
        return { ...current, found: Array.from(new Set(found)) };
      },
    },
  ),
);

export function useAllFragmentsFound(): boolean {
  return useDiscoveryStore((state) => state.found.length >= FRAGMENTS.length);
}
