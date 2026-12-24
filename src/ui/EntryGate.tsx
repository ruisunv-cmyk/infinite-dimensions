'use client';

import { motion } from 'framer-motion';
import { audioEngine } from '@/audio/AudioEngine';
import { WordmarkType } from '@/ui/WordmarkType';
import { useSettingsStore } from '@/state/settingsStore';
import {
  selectEntryProgress,
  useUniverseStore,
} from '@/state/universeStore';

export function EntryGate() {
  const progress = useUniverseStore(selectEntryProgress);
  const stages = useUniverseStore((state) => state.entryStages);
  const webglAvailable = useUniverseStore((state) => state.webglAvailable);
  const enter = useUniverseStore((state) => state.enter);
  const setReadingMode = useUniverseStore((state) => state.setReadingMode);

  const stageLabel =
    webglAvailable === false
      ? 'Renderer unavailable — Reading Mode is ready'
      : !stages.fonts
        ? 'Setting the type'
        : !stages.canvas
          ? 'Waking the renderer'
          : !stages.scene
            ? 'Constructing the threshold'
            : 'The threshold is open';

  const canEnter = progress >= 0.999;

  const handleEnter = (sound: boolean) => {
    const universe = useUniverseStore.getState();
    if (universe.webglAvailable === false) {
      setReadingMode(true);
      enter();
      return;
    }
    useSettingsStore.getState().setSoundEnabled(sound);
    if (sound) {
      void audioEngine.enable();
      window.setTimeout(() => audioEngine.ping(196, 0.055, 2.8), 180);
    }
    enter();
  };

  return (
    <motion.div
      className="entry-gate"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.9, ease: [0.76, 0, 0.24, 1] } }}
    >
      <div className="entry-scrim" aria-hidden="true" />

      <header className="entry-top">
        <span className="entry-brand">
          <WordmarkType />
          <span className="sr-only">Infinite Dimensions</span>
        </span>
      </header>

      <div className="entry-main">
        <motion.h1
          className="entry-title"
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.32, duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
        >
          <span>Infinite</span>
          <em>Dimensions</em>
        </motion.h1>
      </div>

      <footer className="entry-footer">
        <div className="entry-progress">
          <div className="entry-progress-head">
            <span className="kicker">{stageLabel}</span>
            <span className="mono">{Math.round(progress * 100)}%</span>
          </div>
          <div className="progress-track" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Preparing the experience">
            <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>

        <div className="entry-actions">
          {webglAvailable === false ? (
            <button type="button" className="btn-primary" onClick={() => handleEnter(false)}>
              Enter Reading Mode <span className="btn-arrow">→</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-primary"
                disabled={!canEnter}
                onClick={() => handleEnter(true)}
              >
                Enter the universe <span className="btn-arrow">→</span>
              </button>
              <button
                type="button"
                className="btn-quiet"
                disabled={!canEnter}
                onClick={() => handleEnter(false)}
              >
                Enter in silence
              </button>
            </>
          )}
        </div>
      </footer>
    </motion.div>
  );
}
