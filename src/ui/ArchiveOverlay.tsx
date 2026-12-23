'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { FRAGMENTS } from '@/content/fragments';
import { WORLDS } from '@/content/worlds';
import { closeArchive } from '@/lib/navigation';
import { useDiscoveryStore } from '@/state/discoveryStore';
import { useUniverseStore } from '@/state/universeStore';

const EASE = [0.16, 1, 0.3, 1] as const;

export function ArchiveOverlay() {
  const found = useDiscoveryStore((state) => state.found);
  const reset = useDiscoveryStore((state) => state.reset);
  const openEpilogue = useUniverseStore((state) => state.openEpilogue);
  const [confirmReset, setConfirmReset] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const allFound = found.length >= FRAGMENTS.length;

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  return (
    <motion.div
      className="modal-backdrop archive-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeArchive();
      }}
    >
      <motion.div
        ref={panelRef}
        className="modal-panel archive-panel"
        role="dialog"
        aria-modal="true"
        aria-label="The Archive"
        tabIndex={-1}
        initial={{ opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 16 }}
        transition={{ duration: 0.55, ease: EASE }}
      >
        <header className="modal-head archive-head">
          <div>
            <p className="kicker">Collection</p>
            <h2 className="modal-title">The Archive</h2>
            <p className="archive-intro">
              Six fragments were left in six worlds. Each one is found by doing, not by
              arriving. Recovered fragments remain here across visits.
            </p>
          </div>
          <button type="button" className="modal-close" onClick={closeArchive} aria-label="Close archive">
            Close <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="archive-progress-row">
          <div className="archive-progress-copy">
            <span className="kicker">Recovered</span>
            <span className="archive-count">
              {String(found.length).padStart(2, '0')} <small>/ 06</small>
            </span>
          </div>
          <div className="archive-progress-track" aria-hidden="true">
            <div
              className="archive-progress-fill"
              style={{ width: `${(found.length / FRAGMENTS.length) * 100}%` }}
            />
          </div>
          {allFound ? (
            <button type="button" className="btn-between" onClick={openEpilogue}>
              <span className="btn-between-mark" aria-hidden="true" />
              Enter The Between <span className="btn-arrow">→</span>
            </button>
          ) : (
            <p className="archive-remaining mono">
              {FRAGMENTS.length - found.length} signal{FRAGMENTS.length - found.length === 1 ? '' : 's'} still unresolved
            </p>
          )}
        </div>

        <div className="archive-grid">
          {FRAGMENTS.map((fragment) => {
            const isFound = found.includes(fragment.id);
            const world = WORLDS[fragment.world];
            return (
              <article
                key={fragment.id}
                className={`fragment-card${isFound ? ' is-found' : ' is-locked'}`}
              >
                <div className="fragment-card-top">
                  <span className="kicker">
                    Fragment {String(fragment.index).padStart(2, '0')} · {world.name}
                  </span>
                  <span
                    className="fragment-swatch"
                    aria-hidden="true"
                    style={{ backgroundColor: isFound ? world.accent : undefined }}
                  />
                </div>
                {isFound ? (
                  <>
                    <h3 className="fragment-title">{fragment.title}</h3>
                    <p className="fragment-body">{fragment.body}</p>
                  </>
                ) : (
                  <>
                    <h3 className="fragment-title is-locked">Signal unresolved</h3>
                    <p className="fragment-body fragment-clue">
                      <span className="mono">Clue — </span>
                      {fragment.hint}
                    </p>
                  </>
                )}
              </article>
            );
          })}
        </div>

        <footer className="archive-foot">
          <p className="mono">
            {allFound
              ? 'All six fragments are present. The still point in the Nexus has opened.'
              : 'Return to a world and try its interaction again. Nothing here is unlocked by waiting.'}
          </p>
          {found.length > 0 && (
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                if (confirmReset) {
                  reset();
                  setConfirmReset(false);
                } else {
                  setConfirmReset(true);
                }
              }}
              onBlur={() => setConfirmReset(false)}
            >
              {confirmReset ? 'Confirm reset — this clears all fragments' : 'Reset progress'}
            </button>
          )}
        </footer>
      </motion.div>
    </motion.div>
  );
}
