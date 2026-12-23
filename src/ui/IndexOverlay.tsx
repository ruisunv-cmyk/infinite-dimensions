'use client';

import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { SCENES, WORLD_LIST } from '@/content/worlds';
import { navigateTo, openArchive } from '@/lib/navigation';
import { useDiscoveryStore } from '@/state/discoveryStore';
import { useSettingsStore } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import type { QualityMode } from '@/types/universe';

const EASE = [0.16, 1, 0.3, 1] as const;
const QUALITY: Array<{ value: QualityMode; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'high', label: 'High' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'low', label: 'Low' },
];

export function IndexOverlay() {
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const closeIndex = useUniverseStore((state) => state.closeIndex);
  const setReadingMode = useUniverseStore((state) => state.setReadingMode);
  const found = useDiscoveryStore((state) => state.found);
  const qualityMode = useSettingsStore((state) => state.qualityMode);
  const setQualityMode = useSettingsStore((state) => state.setQualityMode);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const go = (target: Parameters<typeof navigateTo>[0]) => {
    navigateTo(target);
    closeIndex();
  };

  return (
    <motion.div
      className="modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeIndex();
      }}
    >
      <motion.div
        ref={panelRef}
        className="modal-panel index-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Index of the universe"
        tabIndex={-1}
        initial={{ opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 16 }}
        transition={{ duration: 0.5, ease: EASE }}
      >
        <header className="modal-head">
          <div>
            <p className="kicker">Index</p>
            <h2 className="modal-title">The known universe</h2>
          </div>
          <button type="button" className="modal-close" onClick={closeIndex} aria-label="Close index">
            Close <span aria-hidden="true">×</span>
          </button>
        </header>

        <div className="index-grid">
          <section aria-label="Places">
            <p className="kicker section-label">Places</p>
            <button
              type="button"
              className={`index-item${displayedWorld === 'threshold' ? ' is-active' : ''}`}
              onClick={() => go('threshold')}
            >
              <span className="index-num mono">00</span>
              <span className="index-body">
                <span className="index-name">{SCENES.threshold.name}</span>
                <span className="index-sub">{SCENES.threshold.kicker}</span>
              </span>
              <span className="index-arrow" aria-hidden="true">→</span>
            </button>
            <button
              type="button"
              className={`index-item${displayedWorld === 'nexus' ? ' is-active' : ''}`}
              onClick={() => go('nexus')}
            >
              <span className="index-num mono">00</span>
              <span className="index-body">
                <span className="index-name">{SCENES.nexus.name}</span>
                <span className="index-sub">{SCENES.nexus.kicker}</span>
              </span>
              <span className="index-arrow" aria-hidden="true">→</span>
            </button>

            {WORLD_LIST.map((world) => {
              const isFound = found.includes(world.id);
              return (
                <button
                  key={world.id}
                  type="button"
                  className={`index-item${displayedWorld === world.id ? ' is-active' : ''}`}
                  onClick={() => go(world.id)}
                >
                  <span className="index-num mono">{world.numeral}</span>
                  <span className="index-body">
                    <span className="index-name">{world.name}</span>
                    <span className="index-sub">{world.epithet}</span>
                  </span>
                  <span
                    className={`index-dot${isFound ? ' is-found' : ''}`}
                    title={isFound ? 'Fragment recovered' : 'Fragment unresolved'}
                    aria-hidden="true"
                  />
                  <span className="index-arrow" aria-hidden="true">→</span>
                </button>
              );
            })}
          </section>

          <aside className="index-aside">
            <section>
              <p className="kicker section-label">Collection</p>
              <button type="button" className="index-card" onClick={() => { closeIndex(); openArchive(); }}>
                <span className="index-card-title">The Archive</span>
                <span className="index-card-meta mono">{found.length} / 6 fragments recovered</span>
                <span className="index-arrow" aria-hidden="true">→</span>
              </button>
            </section>

            <section>
              <p className="kicker section-label">Rendering</p>
              <div className="segmented" role="group" aria-label="Rendering quality">
                {QUALITY.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`segmented-btn${qualityMode === option.value ? ' is-active' : ''}`}
                    aria-pressed={qualityMode === option.value}
                    onClick={() => setQualityMode(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </section>

            <section>
              <p className="kicker section-label">Quiet reading</p>
              <button
                type="button"
                className="index-card"
                onClick={() => setReadingMode(true)}
              >
                <span className="index-card-title">Reading Mode</span>
                <span className="index-card-meta">The same universe, without the renderer</span>
                <span className="index-arrow" aria-hidden="true">→</span>
              </button>
            </section>

            <p className="index-foot mono">
              Esc closes · 1–6 enter worlds from the Nexus · M toggles sound
            </p>
          </aside>
        </div>
      </motion.div>
    </motion.div>
  );
}
