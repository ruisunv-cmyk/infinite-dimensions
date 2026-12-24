'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { audioEngine } from '@/audio/AudioEngine';
import { SCENES, WORLDS } from '@/content/worlds';
import { navigateTo } from '@/lib/navigation';
import { useSettingsStore } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import type { QualityMode } from '@/types/universe';

const QUALITY_OPTIONS: Array<{ value: QualityMode; label: string; note: string }> = [
  { value: 'auto', label: 'Auto', note: 'Adapts to frame time' },
  { value: 'high', label: 'High', note: 'Full atmosphere' },
  { value: 'balanced', label: 'Balanced', note: 'Lighter effects' },
  { value: 'low', label: 'Low', note: 'Maximum fluidity' },
];

export function TopBar() {
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const openIndex = useUniverseStore((state) => state.openIndex);
  const setReadingMode = useUniverseStore((state) => state.setReadingMode);
  const soundEnabled = useSettingsStore((state) => state.soundEnabled);
  const setSoundEnabled = useSettingsStore((state) => state.setSoundEnabled);
  const qualityMode = useSettingsStore((state) => state.qualityMode);
  const setQualityMode = useSettingsStore((state) => state.setQualityMode);
  const [qualityOpen, setQualityOpen] = useState(false);
  const qualityRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!qualityOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!qualityRef.current?.contains(event.target as Node)) setQualityOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [qualityOpen]);

  const location =
    displayedWorld === 'threshold'
      ? SCENES.threshold.name
      : displayedWorld === 'nexus'
        ? SCENES.nexus.name
        : `${WORLDS[displayedWorld].numeral} / ${WORLDS[displayedWorld].name}`;

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      void audioEngine.enable();
      audioEngine.ping(392, 0.04, 1.6);
    } else {
      audioEngine.disable();
    }
  };

  return (
    <header className={`topbar${displayedWorld === 'threshold' ? ' topbar-threshold' : ''}`}>
      <button
        type="button"
        className="wordmark"
        onClick={() => navigateTo('threshold')}
        aria-label="Infinite Dimensions — return to Threshold"
      >
        <span className="wordmark-glyph" aria-hidden="true" />
        <span className="wordmark-text">Infinite Dimensions</span>
      </button>

      <div className="topbar-location mono" aria-live="polite">
        <span className="topbar-location-dot" aria-hidden="true" />
        {location}
      </div>

      <nav className="topbar-controls" aria-label="Experience controls">
        <button type="button" className="top-btn" onClick={openIndex}>
          Index
        </button>
        <button
          type="button"
          className={`top-btn${soundEnabled ? ' is-on' : ''}`}
          onClick={toggleSound}
          aria-pressed={soundEnabled}
          title="Toggle sound (M)"
        >
          <span className="sound-bars" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {soundEnabled ? 'Sound on' : 'Sound off'}
        </button>

        <div className="quality-wrap" ref={qualityRef}>
          <button
            type="button"
            className="top-btn top-btn-quality"
            onClick={() => setQualityOpen((open) => !open)}
            aria-expanded={qualityOpen}
            aria-haspopup="menu"
          >
            {qualityMode === 'auto' ? 'Auto' : qualityMode}
          </button>
          <AnimatePresence>
            {qualityOpen && (
              <motion.div
                className="quality-menu"
                role="menu"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                <p className="kicker quality-menu-title">Rendering</p>
                {QUALITY_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={qualityMode === option.value}
                    className={`quality-option${qualityMode === option.value ? ' is-active' : ''}`}
                    onClick={() => {
                      setQualityMode(option.value);
                      setQualityOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    <small>{option.note}</small>
                  </button>
                ))}
                <div className="quality-divider" />
                <button
                  type="button"
                  className="quality-option"
                  onClick={() => {
                    setQualityOpen(false);
                    setReadingMode(true);
                  }}
                >
                  <span>Reading Mode</span>
                  <small>No renderer · full text</small>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </nav>
    </header>
  );
}
