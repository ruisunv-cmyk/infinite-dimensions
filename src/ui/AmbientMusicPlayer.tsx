'use client';

import { useEffect, useRef, useState } from 'react';

const STORAGE_KEY = 'infinite-dimensions-ambient-music';
const MUSIC_SRC =
  'https://raw.githubusercontent.com/ruisunv-cmyk/infinite-dimensions/main/Weightless%20Contemplation%20(1).mp3';

export function AmbientMusicPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [expanded, setExpanded] = useState(false);

  // Keep playback off after a full reload: browsers require a fresh user
  // gesture before audible media can start. The setting is remembered as a
  // preference, but never used to bypass the browser's autoplay policy.
  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    setEnabled(false);
    if (saved === 'true') {
      window.localStorage.setItem(STORAGE_KEY, 'false');
    }
  }, []);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (enabled) {
      audio.pause();
      setEnabled(false);
      window.localStorage.setItem(STORAGE_KEY, 'false');
      return;
    }

    audio.volume = 0.24;
    void audio.play().then(() => {
      setEnabled(true);
      window.localStorage.setItem(STORAGE_KEY, 'true');
    }).catch(() => {
      setEnabled(false);
      window.localStorage.setItem(STORAGE_KEY, 'false');
    });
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
          title={enabled ? 'Turn background music off' : 'Turn background music on'}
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
          {enabled && (
            <span className="ambient-player-bars" aria-hidden="true">
              <i /><i /><i />
            </span>
          )}
        </button>
        <button
          type="button"
          className="ambient-player-expand"
          onClick={() => setExpanded((value) => !value)}
          aria-label={expanded ? 'Hide music title' : 'Show music title'}
          title="Music information"
        >
          <span />
        </button>
      </div>
    </>
  );
}
