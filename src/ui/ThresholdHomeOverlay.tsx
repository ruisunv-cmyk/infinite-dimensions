'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useUniverseStore } from '@/state/universeStore';
import {
  startThresholdPassage,
  thresholdController,
} from '@/worlds/threshold/thresholdController';

const EASE = [0.16, 1, 0.3, 1] as const;

export function ThresholdHomeOverlay() {
  const reduce = useReducedMotion();
  const [interacted, setInteracted] = useState(false);
  const [passing, setPassing] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const railFillRef = useRef<HTMLDivElement>(null);
  const passingRef = useRef(false);

  // Discreet interaction hint disappears on first gesture or after a quiet pause.
  useEffect(() => {
    const onGesture = (event: Event) => {
      if (event.target instanceof HTMLCanvasElement || event.type === 'wheel') {
        setInteracted(true);
      }
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('wheel', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('wheel', onGesture);
    };
  }, []);

  // Approach rail driven directly from the render loop — zero React re-renders.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const a = thresholdController.approach;
      if (railFillRef.current) {
        railFillRef.current.style.transform = `scaleY(${Math.max(0.02, a)})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Lock reveal timing to the 3D scene's first rendered frame, not DOM hydration.
  useEffect(() => {
    if (thresholdController.introStartPerf > 0) {
      const id = window.setTimeout(() => setSceneReady(true), 0);
      return () => window.clearTimeout(id);
    }
    const id = window.setInterval(() => {
      if (thresholdController.introStartPerf > 0) {
        setSceneReady(true);
        window.clearInterval(id);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, []);

  // Once the initial reveal has played, later recovery transitions run without delay.
  useEffect(() => {
    if (!sceneReady) return;
    const revealedId = window.setTimeout(() => setRevealed(true), reduce ? 1200 : 4200);
    const hintId = window.setTimeout(() => setInteracted(true), reduce ? 4500 : 7500);
    return () => {
      window.clearTimeout(revealedId);
      window.clearTimeout(hintId);
    };
  }, [reduce, sceneReady]);

  // Recover the button if a passage is aborted with Escape before navigation.
  useEffect(() => {
    if (!passing) return;
    const id = window.setInterval(() => {
      const transition = useUniverseStore.getState().transition;
      if (!thresholdController.passageActive && !transition) {
        passingRef.current = false;
        setPassing(false);
      }
    }, 450);
    return () => window.clearInterval(id);
  }, [passing]);

  const handleEnterNexus = () => {
    if (passingRef.current) return;
    if (startThresholdPassage(Boolean(reduce))) {
      passingRef.current = true;
      setPassing(true);
    }
  };

  const d = (seconds: number) => (reduce ? 0.05 : seconds);

  return (
    <div className={`th-home${passing ? ' is-passing' : ''}`}>
      <h1 className="sr-only">INFINITE DIMENSIONS</h1>

      <motion.div
        className="th-cta-anchor"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: sceneReady && !passing ? 1 : 0, y: passing ? 14 : 0 }}
        transition={
          passing
            ? { duration: 0.75, ease: EASE }
            : revealed
              ? { duration: 0.65, ease: EASE }
              : { delay: d(2.5), duration: reduce ? 0.4 : 1.15, ease: EASE }
        }
      >
        <span className="th-subtitle mono">BEYOND THE KNOWN REALITY</span>
        <button
          type="button"
          className={`threshold-enter${passing ? ' is-passing' : ''}`}
          onClick={handleEnterNexus}
          aria-label="Enter the Nexus"
        >
          <span className="threshold-enter-label">ENTER THE NEXUS</span>
          <span className="threshold-enter-line" aria-hidden="true" />
          <span className="threshold-enter-arrow" aria-hidden="true">→</span>
        </button>
      </motion.div>

      <p className={`th-prompt mono${interacted || passing ? ' is-hidden' : ''}`} aria-hidden={interacted || passing}>
        Drag · Click · Scroll
      </p>

      <div className="th-approach" aria-hidden="true">
        <div className="th-approach-track">
          <div ref={railFillRef} className="th-approach-fill" />
        </div>
      </div>
    </div>
  );
}
