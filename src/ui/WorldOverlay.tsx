'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { WORLDS, WORLD_LIST } from '@/content/worlds';
import { navigateTo } from '@/lib/navigation';
import { useDiscoveryStore } from '@/state/discoveryStore';
import { useUniverseStore } from '@/state/universeStore';
import { WorldActions } from '@/ui/WorldActions';
import type { WorldId } from '@/types/universe';

const EASE = [0.16, 1, 0.3, 1] as const;
const INTRO_MS = 3200;

/** One short teaching line that disappears the moment the visitor acts. */
const WORLD_PROMPT: Record<WorldId, string> = {
  void: 'Hold the ring to collapse it',
  geometria: 'Drag to align the gold marks with the seam',
  'fractal-worlds': 'Scroll to descend · Drag to orbit',
  hyperspace: 'Scroll to open the projection · Drag to turn',
  temporal: 'Drag to travel through time',
  beyond: 'Scroll upward or hold to ascend',
};

function useIntroDone(ms = INTRO_MS): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setDone(true), ms);
    return () => window.clearTimeout(timer);
  }, [ms]);
  return done;
}

/**
 * Flips once when the visitor meaningfully uses the current scene.
 * The component is keyed by scene, so state resets naturally between worlds.
 */
function useSceneInteraction(onAnyCommand: boolean, hideOnPointerDown: boolean): boolean {
  const [interacted, setInteracted] = useState(false);

  useEffect(() => {
    const hit = () => setInteracted(true);
    const onPointerDown = (event: PointerEvent) => {
      if (!hideOnPointerDown) return;
      if (event.target instanceof HTMLCanvasElement) hit();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.buttons !== 1) return;
      if (event.target instanceof Element && event.target.closest('button, a, [role="dialog"]')) return;
      hit();
    };
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof HTMLCanvasElement) hit();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', ' '].includes(key)) {
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'BUTTON')) return;
        hit();
      }
    };
    const onCommand = (event: Event) => {
      if (!onAnyCommand) return;
      const detail = (event as CustomEvent<{ world?: string }>).detail;
      if (detail?.world) hit();
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    if (onAnyCommand) window.addEventListener('id:command', onCommand);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      if (onAnyCommand) window.removeEventListener('id:command', onCommand);
    };
  }, [hideOnPointerDown, onAnyCommand]);

  return interacted;
}

/** `I` toggles the info card, Escape closes it before reaching other overlays. */
function useInfoKey(toggle: () => void, close: () => void, open: boolean): void {
  const handlers = useRef({ toggle, close, open });

  useEffect(() => {
    handlers.current = { toggle, close, open };
  }, [toggle, close, open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (event.key.toLowerCase() === 'i') {
        event.preventDefault();
        handlers.current.toggle();
      } else if (event.key === 'Escape' && handlers.current.open) {
        event.stopImmediatePropagation();
        handlers.current.close();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, []);
}

function InfoButton({
  open,
  onClick,
  label = 'Info',
}: {
  open: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className={`act-btn act-info${open ? ' is-active' : ''}`}
      onClick={onClick}
      aria-expanded={open}
      title="Show world notes and controls (I)"
    >
      {open ? 'Close' : label}
    </button>
  );
}

function CardShell({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <motion.aside
      className="info-card"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10, transition: { duration: 0.22 } }}
      transition={{ duration: 0.45, ease: EASE }}
      aria-label="World notes and controls"
    >
      {children}
      <button type="button" className="info-card-close" onClick={onClose} aria-label="Close world notes">
        ×
      </button>
    </motion.aside>
  );
}

function ThresholdOverlay() {
  const interacted = useSceneInteraction(false, false);
  return (
    <div className="hero">
      <p className="hero-statement">
        Beyond space. <em>Beyond form.</em> Beyond existence.
      </p>
      <div className="hero-actions">
        <button type="button" className="btn-primary" onClick={() => navigateTo('nexus')}>
          Enter the Nexus <span className="btn-arrow">→</span>
        </button>
      </div>
      <AnimatePresence>
        {!interacted && (
          <motion.span
            className="world-prompt hero-prompt"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.5 } }}
            transition={{ duration: 0.7, delay: 0.8 }}
          >
            Scroll or drag up to approach the seam
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

function NexusOverlay() {
  const hoveredWorld = useUniverseStore((state) => state.hoveredWorld);
  const setHoveredWorld = useUniverseStore((state) => state.setHoveredWorld);
  const found = useDiscoveryStore((state) => state.found);
  const openEpilogue = useUniverseStore((state) => state.openEpilogue);
  const allFound = found.length >= WORLD_LIST.length;
  const hovered = hoveredWorld ? WORLDS[hoveredWorld] : null;

  const introDone = useIntroDone();
  const interacted = useSceneInteraction(false, false);
  const [infoOpen, setInfoOpen] = useState(false);
  const closeInfo = () => setInfoOpen(false);
  const toggleInfo = () => setInfoOpen((v) => !v);
  const closeCard = () => {
    setInfoOpen(false);
    if (useUniverseStore.getState().hoveredWorld) setHoveredWorld(null);
  };
  useInfoKey(toggleInfo, closeCard, infoOpen || Boolean(hovered));

  useEffect(() => {
    setHoveredWorld(null);
  }, [setHoveredWorld]);

  const showControlsCard = infoOpen && !hovered;

  return (
    <div className="nexus-overlay">
      <div className="world-intro-slot nexus-intro-slot">
        <AnimatePresence>
          {!introDone && (
            <motion.div
              className="world-intro nexus-intro"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10, transition: { duration: 0.9, ease: EASE } }}
              transition={{ duration: 0.8, ease: EASE, delay: 0.2 }}
            >
              <p className="kicker">The Nexus · 00</p>
              <h1 className="world-title">The still point</h1>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="nexus-bottom">
        <div className="nexus-card-anchor">
          <AnimatePresence mode="wait">
            {hovered ? (
              <CardShell key={hovered.id} onClose={() => setHoveredWorld(null)}>
                <p className="kicker">
                  {hovered.numeral} / 06 — {hovered.epithet}
                </p>
                <h2 className="info-card-title">{hovered.name}</h2>
                <p className="info-card-thesis">{hovered.thesis}</p>
                <button
                  type="button"
                  className="btn-primary btn-compact"
                  onClick={() => navigateTo(hovered.id)}
                >
                  Enter {hovered.name} <span className="btn-arrow">→</span>
                </button>
              </CardShell>
            ) : showControlsCard ? (
              <CardShell key="nexus-controls" onClose={closeInfo}>
                <p className="kicker">The Nexus</p>
                <h2 className="info-card-title">Six passages</h2>
                <p className="info-card-thesis">
                  Six worlds around a still point. Each holds one fragment, found by doing rather than reading.
                </p>
                <ul className="info-card-list">
                  <li>Drag to orbit · scroll to move closer</li>
                  <li>Hover a gate to preview · click to enter</li>
                  <li>Keys 1–6 enter directly · Enter opens the focused gate</li>
                </ul>
              </CardShell>
            ) : null}
          </AnimatePresence>
        </div>

        <div className="nexus-bar">
          <div className="nexus-bar-side">
            <InfoButton open={infoOpen} onClick={toggleInfo} label="Controls" />
          </div>

          <div className="nexus-gates-center">
            {allFound && (
              <button type="button" className="btn-between" onClick={openEpilogue}>
                <span className="btn-between-mark" aria-hidden="true" />
                The Between is open <span className="btn-arrow">→</span>
              </button>
            )}
            <div className="nexus-gates" role="group" aria-label="Choose a world">
              {WORLD_LIST.map((world) => {
                const isFound = found.includes(world.id);
                return (
                  <button
                    key={world.id}
                    type="button"
                    className={`gate-btn${hoveredWorld === world.id ? ' is-active' : ''}`}
                    onClick={() => navigateTo(world.id)}
                    onMouseEnter={() => setHoveredWorld(world.id)}
                    onMouseLeave={() => {
                      if (useUniverseStore.getState().hoveredWorld === world.id) {
                        setHoveredWorld(null);
                      }
                    }}
                    onFocus={() => setHoveredWorld(world.id)}
                    onBlur={() => {
                      if (useUniverseStore.getState().hoveredWorld === world.id) {
                        setHoveredWorld(null);
                      }
                    }}
                    aria-label={`Enter ${world.name}${isFound ? ' — fragment recovered' : ''}`}
                  >
                    <span className="gate-btn-num mono">{world.numeral}</span>
                    <span className="gate-btn-name">{world.name}</span>
                    <span
                      className={`gate-btn-dot${isFound ? ' is-found' : ''}`}
                      aria-hidden="true"
                      style={{ backgroundColor: isFound ? world.accent : undefined }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="nexus-bar-side nexus-bar-side-right" aria-hidden="true" />
        </div>

        <AnimatePresence>
          {!interacted && (
            <motion.p
              className="nexus-prompt"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.6 } }}
              transition={{ duration: 0.8, delay: 0.6 }}
            >
              Drag to orbit · Choose a gate to cross
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function WorldOverlayContent() {
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const telemetry = useUniverseStore((state) => state.telemetry);
  const found = useDiscoveryStore((state) => state.found);
  const isWorld = displayedWorld !== 'threshold' && displayedWorld !== 'nexus';
  const meta = isWorld ? WORLDS[displayedWorld] : null;

  const introDone = useIntroDone();
  const interacted = useSceneInteraction(isWorld, isWorld);
  const [infoOpen, setInfoOpen] = useState(false);
  const closeInfo = () => setInfoOpen(false);
  const toggleInfo = () => setInfoOpen((v) => !v);
  useInfoKey(toggleInfo, closeInfo, infoOpen && Boolean(meta));

  if (displayedWorld === 'threshold') return <ThresholdOverlay />;
  if (displayedWorld === 'nexus') return <NexusOverlay />;
  if (!meta) return null;

  const isFound = found.includes(meta.id);
  const ratio = telemetry?.ratio;
  const bullets = meta.hint.split(' · ').map((s) => s.trim()).filter(Boolean);

  return (
    <>
      <div className="world-intro-slot">
        <AnimatePresence>
          {!introDone && (
            <motion.div
              className="world-intro"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12, transition: { duration: 0.95, ease: EASE } }}
              transition={{ duration: 0.85, ease: EASE, delay: 0.18 }}
            >
              <div className="world-copy-head">
                <p className="kicker">
                  {meta.numeral} / 06 — {meta.epithet}
                </p>
              </div>
              <h1 className="world-title">{meta.name}</h1>
              <p className="world-intro-thesis">{meta.thesis}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="world-console-stack">
        <AnimatePresence>
          {infoOpen && (
            <CardShell onClose={closeInfo}>
              <p className="kicker">
                {meta.numeral} / 06 — {meta.epithet}
              </p>
              <h2 className="info-card-title">{meta.name}</h2>
              <p className="info-card-thesis">{meta.thesis}</p>
              <ul className="info-card-list">
                {bullets.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="info-card-goal">
                <span className="info-card-goal-label">Fragment</span> {meta.commandHint}
              </p>
              {isFound && <p className="info-card-found">Fragment recovered</p>}
            </CardShell>
          )}
        </AnimatePresence>

        <div className="world-console">
          <div className="console-prompt-row">
            <AnimatePresence>
              {!interacted && (
                <motion.span
                  className="world-prompt"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.55 } }}
                  transition={{ duration: 0.7, delay: 0.9 }}
                >
                  {WORLD_PROMPT[meta.id]}
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          {telemetry && (
            <div className="telemetry" aria-live="off">
              <div className="telemetry-head">
                <span className="kicker">{telemetry.label}</span>
                <span className="telemetry-right">
                  {isFound && (
                    <span className="found-dot" title="Fragment recovered" aria-label="Fragment recovered" />
                  )}
                  <span className="telemetry-value mono">{telemetry.value}</span>
                </span>
              </div>
              {typeof ratio === 'number' && (
                <div className="telemetry-track" aria-hidden="true">
                  <div
                    className="telemetry-fill"
                    style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%` }}
                  />
                </div>
              )}
            </div>
          )}

          <WorldActions
            world={meta.id}
            trailing={<InfoButton open={infoOpen} onClick={toggleInfo} />}
          />
        </div>
      </div>
    </>
  );
}

export function WorldOverlay() {
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const phase = useUniverseStore((state) => state.transition?.phase ?? null);
  const leaving = phase === 'exiting';

  // Keep hooks unconditional inside a keyed wrapper per scene.
  return (
    <motion.div
      key={displayedWorld}
      className={`world-overlay${leaving ? ' is-leaving' : ''} world-overlay-${displayedWorld}${displayedWorld === 'threshold' || displayedWorld === 'nexus' ? ' is-special' : ''}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={{ duration: leaving ? 0.28 : 0.5, ease: EASE }}
    >
      <WorldOverlayContent key={displayedWorld} />
    </motion.div>
  );
}
