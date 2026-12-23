'use client';

import { pathForScene } from '@/content/worlds';
import { useUniverseStore } from '@/state/universeStore';
import type { SceneId } from '@/types/universe';

export function navigateTo(target: SceneId): void {
  if (typeof window === 'undefined') return;
  const state = useUniverseStore.getState();
  state.requestNavigation(target);
  const path = pathForScene(target);
  if (window.location.pathname !== path) {
    window.history.pushState({ scene: target }, '', path);
  }
}

export function openArchive(): void {
  if (typeof window === 'undefined') return;
  const state = useUniverseStore.getState();
  if (state.transition) return;
  state.openArchive();
  if (window.location.pathname !== '/archive') {
    window.history.pushState({ archive: true }, '', '/archive');
  }
}

export function closeArchive(): void {
  if (typeof window === 'undefined') return;
  const state = useUniverseStore.getState();
  const target = state.lastScene;
  state.closeArchive();
  const path = pathForScene(target);
  if (window.location.pathname !== path) {
    window.history.pushState({ scene: target }, '', path);
  }
}

export function setReadingMode(on: boolean): void {
  const state = useUniverseStore.getState();
  state.setReadingMode(on);
}
