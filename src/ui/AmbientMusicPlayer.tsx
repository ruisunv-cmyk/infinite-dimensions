'use client';

import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'infinite-dimensions-music-enabled';
const MUSIC_SRC = '/audio/weightless-contemplation.mp3';

export function AmbientMusicPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = 0.24;

    const saved = window.localStorage.getItem(STORAGE_KEY);
    setEnabled(saved === 'true');
    setReady(true);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !ready) return;

    if (enabled) {
      audio.play().catch(() => {
        // Browsers may block playback until a direct user gesture.
        setEnabled(false);
        window.localStorage.setItem(STORAGE_KEY, 'false');
      });
    } else {
      audio.pause();
    }
  }, [enabled, ready]);

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    window.localStorage.setItem(STORAGE_KEY, String(next));
    if (next) {
      void audioRef.current?.play().catch(() => {
        setEnabled(false);
        window.localStorage.setItem(STORAGE_KEY, 'false');
      });
    }
  };

  return (
    <>
      <audio
        ref={audioRef}
        src={MUSIC_SRC}
        loop
        preload="none"
        aria-label="Weightless Contemplation ambient background music"
      />
      <div className={`ambient-player${expanded ? ' is-expanded' : ''}`}>
        {expanded && (
          <span className="ambient-player-title">WEIGHTLESS CONTEMPLATION</span>
        )}
        <button
          type="button"
          className={`ambient-player-toggle${enabled ? ' is-playing' : ''}`}
          onClick={toggle}
          aria-label={enabled ? 'Turn background music off' : 'Turn background music on'}
          aria-pressed={enabled}
          title={enabled ? 'Mute background music' : 'Play background music'}
        >
          <span className="ambient-player-icon" aria-hidden="true">
            {enabled ? (
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M4 10v4h4l5 4V6l-5 4H4Z" />
                <path d="M16 9.5a4 4 0 0 1 0 5M18.5 7a7.5 7.5 0 0 1 0 10" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M4 10v4h4l5 4V6l-5 4H4Z" />
                <path d="m17 9 5 6m0-6-5 6" />
              </svg>
            )}
          </span>
          {enabled && <span className="ambient-player-bars" aria-hidden="true"><i /><i /><i /></span>}
        </button>
        <button
          type="button"
          className="ambient-player-expand"
          onClick={() => setExpanded((value) => !value)}
          aria-label={expanded ? 'Hide music title' : 'Show music title'}
        >
          <span />
        </button>
      </div>
    </>
  );
}
