'use client';

import { motion } from 'framer-motion';
import { FRAGMENTS } from '@/content/fragments';
import { WORLDS } from '@/content/worlds';
import { navigateTo } from '@/lib/navigation';
import { useUniverseStore } from '@/state/universeStore';

const EASE = [0.16, 1, 0.3, 1] as const;

export function EpilogueOverlay() {
  const closeEpilogue = useUniverseStore((state) => state.closeEpilogue);
  const archiveOpen = useUniverseStore((state) => state.archiveOpen);

  return (
    <motion.div
      className="epilogue"
      role="dialog"
      aria-modal="true"
      aria-label="The Between — epilogue"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.8, ease: EASE }}
    >
      <div className="epilogue-stars" aria-hidden="true" />
      <div className="epilogue-inner">
        <header className="epilogue-head">
          <p className="kicker">Epilogue · The Between</p>
          <h2 className="epilogue-title">
            The space <em>between</em> worlds
          </h2>
          <p className="epilogue-lead">
            You did not find six separate places. You found six ways of looking at the
            same threshold. What remains is quiet, weightless, and entirely yours.
          </p>
        </header>

        <div className="epilogue-constellation" aria-hidden="true">
          {FRAGMENTS.map((fragment, index) => (
            <span
              key={fragment.id}
              className="epilogue-node"
              style={{
                left: `${12 + index * 15.2}%`,
                top: `${index % 2 === 0 ? 34 : 64}%`,
                backgroundColor: WORLDS[fragment.world].accent,
              }}
            />
          ))}
          <span className="epilogue-line" />
        </div>

        <div className="epilogue-grid">
          {FRAGMENTS.map((fragment) => {
            const world = WORLDS[fragment.world];
            return (
              <article key={fragment.id} className="epilogue-card">
                <p className="kicker">
                  {String(fragment.index).padStart(2, '0')} · {world.name}
                </p>
                <h3>{fragment.title}</h3>
                <p>{fragment.body}</p>
              </article>
            );
          })}
        </div>

        <div className="epilogue-close">
          <p className="epilogue-final">
            Beyond space. Beyond form. <em>Beyond existence.</em>
          </p>
          <div className="epilogue-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                closeEpilogue();
                navigateTo('nexus');
              }}
            >
              Return to the Nexus <span className="btn-arrow">→</span>
            </button>
            <button type="button" className="btn-quiet" onClick={closeEpilogue}>
              {archiveOpen ? 'Back to the archive' : 'Remain a little longer'}
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
