'use client';

import { audioEngine } from '@/audio/AudioEngine';
import { FRAGMENT_BY_WORLD, FRAGMENTS } from '@/content/fragments';
import { useDiscoveryStore } from '@/state/discoveryStore';
import { useUniverseStore } from '@/state/universeStore';
import type { WorldId } from '@/types/universe';

export function unlockFragment(world: WorldId): boolean {
  const fragment = FRAGMENT_BY_WORLD[world];
  if (!fragment) return false;
  const added = useDiscoveryStore.getState().addFragment(fragment.id);
  if (!added) return false;

  useUniverseStore.getState().showToast({
    id: fragment.id,
    title: fragment.title,
    index: fragment.index,
  });

  const all = useDiscoveryStore.getState().found.length >= FRAGMENTS.length;
  audioEngine.ping(392 + fragment.index * 46, 0.08, 2.6);
  if (all) {
    window.setTimeout(() => audioEngine.ping(784, 0.05, 3.2), 420);
  }
  return true;
}
