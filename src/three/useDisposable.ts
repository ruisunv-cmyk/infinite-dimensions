'use client';

import { useEffect, useMemo, type DependencyList } from 'react';

/**
 * Creates a Three.js resource (material, geometry, texture) once and disposes it
 * when the component unmounts. Call sites pass a static dependency list —
 * normally `[]` — because the resource is built from constants.
 */
export function useDisposable<T extends { dispose: () => void }>(
  factory: () => T,
  deps: DependencyList,
): T {
  // eslint-disable-next-line react-hooks/use-memo, react-hooks/exhaustive-deps
  const resource = useMemo(factory, deps);
  useEffect(
    () => () => {
      resource.dispose();
    },
    [resource],
  );
  return resource;
}
