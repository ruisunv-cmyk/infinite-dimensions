'use client';

import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useUniverseStore } from '@/state/universeStore';

export interface WorldInputState {
  nx: number;
  ny: number;
  dx: number;
  dy: number;
  wheel: number;
  down: boolean;
  moved: number;
  tap: number;
  keys: Set<string>;
  externalHold: boolean;
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const damp = (
  current: number,
  target: number,
  lambda: number,
  delta: number,
): number => current + (target - current) * (1 - Math.exp(-lambda * delta));

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

export const easeInOutCubic = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export const easeOutExpo = (t: number): number =>
  t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t, 0, 1));

export function useWorldInput(): MutableRefObject<WorldInputState> {
  const ref = useRef<WorldInputState>({
    nx: 0,
    ny: 0,
    dx: 0,
    dy: 0,
    wheel: 0,
    down: false,
    moved: 0,
    tap: 0,
    keys: new Set<string>(),
    externalHold: false,
  });

  useEffect(() => {
    const state = ref.current;
    let lastX = 0;
    let lastY = 0;

    const isCanvas = (target: EventTarget | null): boolean =>
      target instanceof HTMLCanvasElement;

    const isUiTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return Boolean(
        target.closest(
          'input, textarea, select, button, a, [contenteditable="true"], [role="dialog"]',
        ),
      );
    };

    const onMove = (event: PointerEvent) => {
      state.nx = (event.clientX / window.innerWidth) * 2 - 1;
      state.ny = -((event.clientY / window.innerHeight) * 2 - 1);
      if (state.down) {
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        state.dx += dx;
        state.dy += dy;
        state.moved += Math.hypot(dx, dy);
        lastX = event.clientX;
        lastY = event.clientY;
      }
    };

    const onDown = (event: PointerEvent) => {
      if (!isCanvas(event.target)) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      state.down = true;
      state.moved = 0;
      lastX = event.clientX;
      lastY = event.clientY;
    };

    const onUp = () => {
      if (!state.down) return;
      state.down = false;
      if (state.moved < 8) state.tap += 1;
    };

    const onWheel = (event: WheelEvent) => {
      if (!isCanvas(event.target)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : 1;
      state.wheel += clamp(event.deltaY * unit, -140, 140);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isUiTarget(event.target)) return;
      const universe = useUniverseStore.getState();
      if (
        universe.indexOpen ||
        universe.archiveOpen ||
        universe.epilogueOpen ||
        universe.finaleOpen ||
        universe.readingMode
      ) {
        return;
      }
      state.keys.add(event.key.toLowerCase());
    };

    const onKeyUp = (event: KeyboardEvent) => {
      state.keys.delete(event.key.toLowerCase());
    };

    const onBlur = () => {
      state.down = false;
      state.externalHold = false;
      state.keys.clear();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  return ref;
}

/**
 * Tracks the user's `prefers-reduced-motion` setting. Scenes use it to stop
 * ambient auto-rotation and drift while keeping every interaction available.
 */
export function usePrefersReducedMotion(): MutableRefObject<boolean> {
  const ref = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      ref.current = query.matches;
    };
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return ref;
}

export function useEntrance(duration = 1.7): MutableRefObject<number> {
  const progress = useRef(0);
  useFrame((_, delta) => {
    progress.current = Math.min(1, progress.current + Math.min(delta, 0.05) / duration);
  });
  return progress;
}

export function useTelemetryReporter(): (
  label: string,
  value: string,
  ratio?: number,
) => void {
  const last = useRef('');
  const setTelemetry = useUniverseStore((state) => state.setTelemetry);
  return (label, value, ratio) => {
    const key = `${label}|${value}|${ratio?.toFixed(3) ?? ''}`;
    if (last.current === key) return;
    last.current = key;
    setTelemetry({ label, value, ratio });
  };
}

export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
