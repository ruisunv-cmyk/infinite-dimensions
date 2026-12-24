'use client';

import { useSettingsStore } from '@/state/settingsStore';
import { audioEngine } from '@/audio/AudioEngine';

export function AmbientMusicPlayer() {
  const enabled = useSettingsStore((state) => state.soundEnabled);
  const setEnabled = useSettingsStore((state) => state.setSoundEnabled);

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    if (next) void audioEngine.enable();
    else audioEngine.disable();
  };

  return (
    <button
      type="button"
      className={`ambient-player-toggle${enabled ? ' is-playing' : ''}`}
      onClick={toggle}
      aria-label={enabled ? 'Turn background music off' : 'Turn background music on'}
      aria-pressed={enabled}
      title={enabled ? 'Turn background music off' : 'Play background music'}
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
  );
}
