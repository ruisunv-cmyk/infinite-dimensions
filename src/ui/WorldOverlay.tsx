'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { WORLDS, WORLD_LIST } from '@/content/worlds';
import { navigateTo } from '@/lib/navigation';
import { useDiscoveryStore } from '@/state/discoveryStore';
import { useUniverseStore } from '@/state/universeStore';
import { WorldActions } from '@/ui/WorldActions';

const EASE = [0.16, 1, 0.3, 1] as const;

function ThresholdOverlay() {
  return (
    <div className="hero">
      <p className="kicker hero-kicker">Threshold · 00</p>
      <h1 className="hero-title">
        <span>Infinite</span>
        <em>Dimensions</em>
      </h1>
      <p className="hero-statement">Beyond space. Beyond form. Beyond existence.</p>
      <div className="hero-actions">
        <button type="button" className="btn-primary" onClick={() => navigateTo('nexus')}>
          Enter the Nexus <span className="btn-arrow">→</span>
        </button>
        <span className="hero-note mono">Scroll or drag to approach the seam</span>
      </div>
      <div className="hero-foot mono">
        <span>Six worlds</span>
        <span className="hero-foot-rule" aria-hidden="true" />
        <span>One threshold</span>
      </div>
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

  return (
    <div className="nexus-overlay">
      <div className="nexus-heading">
        <p className="kicker">The Nexus · 00</p>
        <h1 className="nexus-title">The still point</h1>
        <p className="nexus-sub">
          Six passages surround the still point. Orbit, focus a gate, and enter.
        </p>
      </div>

      <div className="nexus-bottom">
        <div className="nexus-panel">
          <AnimatePresence mode="wait">
            {hovered ? (
              <motion.div
                key={hovered.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.32, ease: EASE }}
              >
                <p className="kicker">
                  {hovered.numeral} / 06 — {hovered.epithet}
                </p>
                <h2 className="nexus-panel-title">{hovered.name}</h2>
                <p className="nexus-panel-thesis">{hovered.thesis}</p>
                <button
                  type="button"
                  className="btn-primary btn-compact"
                  onClick={() => navigateTo(hovered.id)}
                >
                  Enter {hovered.name} <span className="btn-arrow">→</span>
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="default"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
              >
                <p className="kicker">Navigation</p>
                <p className="nexus-panel-thesis">
                  Drag to orbit the amphitheatre. Scroll to move closer. Hover a gate
                  to read its signal, then click to cross.
                </p>
                <p className="hint mono">Keys 1–6 enter directly · Arrows orbit · Index lists everything</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="nexus-gates-wrap">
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
      </div>
    </div>
  );
}

function WorldOverlayContent() {
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const telemetry = useUniverseStore((state) => state.telemetry);
  const found = useDiscoveryStore((state) => state.found);

  if (displayedWorld === 'threshold') return <ThresholdOverlay />;
  if (displayedWorld === 'nexus') return <NexusOverlay />;

  const meta = WORLDS[displayedWorld];
  const isFound = found.includes(meta.id);
  const ratio = telemetry?.ratio;

  return (
    <>
      <div className="world-copy">
        <div className="world-copy-head">
          <p className="kicker">
            {meta.numeral} / 06 — {meta.epithet}
          </p>
          {isFound && <span className="found-tag">Fragment recovered</span>}
        </div>
        <h1 className="world-title">{meta.name}</h1>
        <p className="world-thesis">{meta.thesis}</p>
        <p className="world-hint mono">{meta.hint}</p>
      </div>

      <div className="world-console">
        {telemetry && (
          <div className="telemetry" aria-live="off">
            <div className="telemetry-head">
              <span className="kicker">{telemetry.label}</span>
              <span className="telemetry-value mono">{telemetry.value}</span>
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
        <WorldActions world={meta.id} />
      </div>
    </>
  );
}

export function WorldOverlay() {
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const phase = useUniverseStore((state) => state.transition?.phase ?? null);
  const leaving = phase === 'exiting';

  return (
    <motion.div
      key={displayedWorld}
      className={`world-overlay${leaving ? ' is-leaving' : ''} world-overlay-${displayedWorld}`}
      initial={{ opacity: 0, y: 22 }}
      animate={{ opacity: leaving ? 0 : 1, y: leaving ? 10 : 0 }}
      transition={{ duration: leaving ? 0.32 : 0.85, ease: EASE }}
    >
      <WorldOverlayContent />
    </motion.div>
  );
}
