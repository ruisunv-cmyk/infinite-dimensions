'use client';

import { pathForScene } from '@/content/worlds';
import { useUniverseStore } from '@/state/universeStore';
import type { SceneId } from '@/types/universe';

/**
 * Next.js prefixes <Link> and router navigation with `basePath` automatically,
 * but history.pushState() is not touched by Next — so the static-host
 * sub-path (e.g. /infinite-dimensions on GitHub Pages) has to be applied here.
 * `usePathname()` already strips the base path, so scene matching is unaffected.
 */
const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '');

function withBasePath(path: string): string {
  if (!BASE_PATH) return path;
  return path === '/' ? `${BASE_PATH}/` : `${BASE_PATH}${path}`;
}

function pushPath(path: string, state: Record<string, unknown>): void {
  const target = withBasePath(path);
  if (window.location.pathname !== target) {
    window.history.pushState(state, '', target);
  }
}

export function navigateTo(target: SceneId): void {
  if (typeof window === 'undefined') return;
  const state = useUniverseStore.getState();
  state.requestNavigation(target);
  pushPath(pathForScene(target), { scene: target });
}

export function openArchive(): void {
  if (typeof window === 'undefined') return;
  const state = useUniverseStore.getState();
  if (state.transition) return;
  state.openArchive();
  pushPath('/archive', { archive: true });
}

export function closeArchive(): void {
  if (typeof window === 'undefined') return;
  const state = useUniverseStore.getState();
  const target = state.lastScene;
  state.closeArchive();
  pushPath(pathForScene(target), { scene: target });
}

export function setReadingMode(on: boolean): void {
  const state = useUniverseStore.getState();
  state.setReadingMode(on);
}
