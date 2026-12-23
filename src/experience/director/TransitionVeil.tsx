'use client';

import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { audioEngine } from '@/audio/AudioEngine';
import { useUniverseStore } from '@/state/universeStore';

// Keep the veil on wall-clock time even when a frame takes longer than GSAP's
// lag-smoothing threshold, so slow devices never stall mid-transition.
gsap.ticker.lagSmoothing(0);

export function TransitionVeil() {
  const transition = useUniverseStore((state) => state.transition);
  const rootRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const seamRef = useRef<HTMLDivElement>(null);
  const transitionId = transition?.id;

  useEffect(() => {
    const current = useUniverseStore.getState().transition;
    if (!current || current.phase !== 'exiting') return;
    if (!rootRef.current || !veilRef.current || !seamRef.current) return;

    audioEngine.transition();

    const ctx = gsap.context(() => {
      gsap.set(veilRef.current, { opacity: 0 });
      gsap.set(seamRef.current, { opacity: 0, scaleY: 0, scaleX: 1 });
      const tl = gsap.timeline();
      tl.to(veilRef.current, { opacity: 1, duration: 0.52, ease: 'power2.inOut' }, 0)
        .to(seamRef.current, { opacity: 1, scaleY: 1, duration: 0.42, ease: 'power3.out' }, 0.06)
        .call(
          () => {
            useUniverseStore.getState().swapWorld();
          },
          undefined,
          0.66,
        )
        .to(
          seamRef.current,
          { scaleX: 420, opacity: 0, duration: 0.44, ease: 'power2.in' },
          0.7,
        )
        .to(veilRef.current, { opacity: 0, duration: 0.6, ease: 'power2.inOut' }, 0.78)
        .call(
          () => {
            useUniverseStore.getState().finishTransition();
          },
          undefined,
          1.42,
        );
    }, rootRef);

    return () => ctx.revert();
  }, [transitionId]);

  return (
    <div
      ref={rootRef}
      className={`transition-veil${transition ? ' is-active' : ''}`}
      aria-hidden="true"
    >
      <div ref={veilRef} className="transition-veil-fill" />
      <div ref={seamRef} className="transition-seam" />
    </div>
  );
}
