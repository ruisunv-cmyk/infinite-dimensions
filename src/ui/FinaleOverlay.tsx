'use client';

import { motion } from 'framer-motion';
import { FRAGMENT_BY_WORLD, FRAGMENTS } from '@/content/fragments';
import { navigateTo, openArchive } from '@/lib/navigation';
import { useDiscoveryStore } from '@/state/discoveryStore';
import { useUniverseStore } from '@/state/universeStore';

const EASE = [0.16, 1, 0.3, 1] as const;

export function FinaleOverlay() {
  const setFinaleOpen = useUniverseStore((state) => state.setFinaleOpen);
  const openEpilogue = useUniverseStore((state) => state.openEpilogue);
  const found = useDiscoveryStore((state) => state.found);
  const fragment = FRAGMENT_BY_WORLD.beyond;
  const allFound = found.length >= FRAGMENTS.length;

  return (
    <motion.div
      className="finale"
      role="dialog"
      aria-modal="true"
      aria-label="Beyond — the crossing"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 1.1, ease: EASE }}
    >
      <div className="finale-glow" aria-hidden="true" />
      <motion.div
        className="finale-inner"
        initial={{ opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35, duration: 1.2, ease: EASE }}
      >
        <p className="kicker">06 / 06 — Beyond · The crossing</p>
        <h2 className="finale-title">
          The horizon was <em>never</em> an edge.
        </h2>
        <p className="finale-lead">
          The bridge holds for a moment, then becomes ordinary light. You are through.
          The last fragment settles into the archive like a room you have always known.
        </p>

        <div className="finale-fragment">
          <p className="kicker">Fragment 06 · Recovered</p>
          <h3>{fragment.title}</h3>
          <p>{fragment.body}</p>
        </div>

        <p className="finale-status mono">
          {allFound
            ? 'Six of six fragments recovered. The Between is open.'
            : `${found.length} of 6 fragments recovered. The Between remains closed until the other worlds are answered.`}
        </p>

        <div className="finale-actions">
          {allFound && (
            <button
              type="button"
              className="btn-between"
              onClick={() => {
                setFinaleOpen(false);
                openEpilogue();
              }}
            >
              <span className="btn-between-mark" aria-hidden="true" />
              Enter The Between <span className="btn-arrow">→</span>
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setFinaleOpen(false);
              navigateTo('nexus');
            }}
          >
            Return to the Nexus <span className="btn-arrow">→</span>
          </button>
          <button
            type="button"
            className="btn-quiet"
            onClick={() => {
              setFinaleOpen(false);
              openArchive();
            }}
          >
            Open the archive
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
