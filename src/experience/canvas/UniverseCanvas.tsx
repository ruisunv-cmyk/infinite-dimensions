'use client';

import { useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { SceneDirector } from '@/experience/director/SceneDirector';
import { useUniverseStore } from '@/state/universeStore';

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(context);
  } catch {
    return false;
  }
}

export function UniverseCanvas() {
  // This module is loaded with `ssr: false`, so the probe always runs in a browser.
  const [supported] = useState<boolean>(() => supportsWebGL());

  useEffect(() => {
    const universe = useUniverseStore.getState();
    universe.setWebglAvailable(supported);
    if (!supported) universe.markEntryStage('canvas');
  }, [supported]);

  if (supported !== true) return null;

  return (
    <Canvas
      className="universe-canvas"
      dpr={[1, 1.75]}
      gl={{
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
        depth: true,
        preserveDrawingBuffer: false,
      }}
      camera={{ fov: 42, near: 0.1, far: 240, position: [0, 1.6, 10] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.08;
        gl.outputColorSpace = THREE.SRGBColorSpace;
        gl.shadowMap.enabled = false;
        const universe = useUniverseStore.getState();
        universe.markEntryStage('canvas');
        gl.domElement.addEventListener('webglcontextlost', (event) => {
          event.preventDefault();
          useUniverseStore.getState().setWebglAvailable(false);
        });
        gl.domElement.addEventListener('webglcontextrestored', () => {
          useUniverseStore.getState().setWebglAvailable(true);
        });
      }}
    >
      <SceneDirector />
    </Canvas>
  );
}
