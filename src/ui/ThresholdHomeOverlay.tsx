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
  const crossHintRef = useRef<HTMLSpanElement>(null);
  const passingRef = useRef(false);

  // Discreet interaction prompt disappears after the user's first canvas gesture.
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
      if (crossHintRef.current) {
        const show = a > 0.84 && !passingRef.current ? 1 : 0;
        crossHintRef.current.style.opacity = String(show);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Lock title timing to the 3D scene's first rendered frame, not DOM hydration.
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
    const id = window.setTimeout(() => setRevealed(true), reduce ? 1200 : 4600);
    return () => window.clearTimeout(id);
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
      <div className="th-title-block">
        <motion.div
          className="th-kicker-row"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: sceneReady ? 1 : 0, y: sceneReady ? 0 : 10 }}
          transition={{ delay: d(1.7), duration: reduce ? 0.4 : 1.1, ease: EASE }}
        >
          <span className="th-scene-id mono">Threshold · 00</span>
          <span className="th-kicker-rule" aria-hidden="true" />
          <span className="th-subtitle mono">BEYOND THE KNOWN REALITY</span>
        </motion.div>

        <h1 className="th-title">
          <span className="th-mask">
            <motion.span
              className="th-line-a"
              initial={{ y: reduce ? '0%' : '112%', opacity: 0 }}
              animate={{ y: sceneReady ? '0%' : reduce ? '0%' : '112%', opacity: sceneReady ? 1 : 0 }}
              transition={{ delay: d(2.0), duration: reduce ? 0.5 : 1.35, ease: EASE }}
            >
              INFINITE
            </motion.span>
          </span>
          <span className="th-mask th-mask-second">
            <motion.em
              className="th-line-b"
              initial={{ y: reduce ? '0%' : '112%', opacity: 0 }}
              animate={{ y: sceneReady ? '0%' : reduce ? '0%' : '112%', opacity: sceneReady ? 1 : 0 }}
              transition={{ delay: d(2.25), duration: reduce ? 0.5 : 1.4, ease: EASE }}
            >
              DIMENSIONS
            </motion.em>
          </span>
        </h1>
      </div>

      <motion.div
        className="th-cta-anchor"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: sceneReady && !passing ? 1 : 0, y: passing ? 14 : 0 }}
        transition={
          passing
            ? { duration: 0.75, ease: EASE }
            : revealed
              ? { duration: 0.65, ease: EASE }
              : { delay: d(3.05), duration: reduce ? 0.4 : 1.15, ease: EASE }
        }
      >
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
        Drag to turn · Click to bend space · Scroll to approach
      </p>

      <div className="th-approach" aria-hidden="true">
        <span className="th-approach-label mono">Approach</span>
        <div className="th-approach-track">
          <div ref={railFillRef} className="th-approach-fill" />
        </div>
        <span ref={crossHintRef} className="th-cross-hint mono">Cross →</span>
      </div>
    </div>
  );
}
