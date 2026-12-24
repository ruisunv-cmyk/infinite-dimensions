'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { audioEngine } from '@/audio/AudioEngine';
import { isUnknownPath, sceneFromPath } from '@/content/worlds';
import { useSettingsStore } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import { Chrome } from '@/ui/Chrome';
import { AmbientMusicPlayer } from '@/ui/AmbientMusicPlayer';

const UniverseCanvas = dynamic(
  () =>
    import('@/experience/canvas/UniverseCanvas').then(
      (module) => module.UniverseCanvas,
    ),
  { ssr: false, loading: () => null },
);

export function ExperienceRoot({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const initialized = useRef(false);
  const readingMode = useUniverseStore((state) => state.readingMode);
  const displayedWorld = useUniverseStore((state) => state.displayedWorld);
  const setReadingMode = useUniverseStore((state) => state.setReadingMode);
  const soundEnabled = useSettingsStore((state) => state.soundEnabled);
  const volume = useSettingsStore((state) => state.volume);
  const entered = useUniverseStore((state) => state.entered);
  const webglAvailable = useUniverseStore((state) => state.webglAvailable);

  useEffect(() => {
    const state = useUniverseStore.getState();
    if (!initialized.current) {
      initialized.current = true;
      if (pathname === '/archive') {
        state.initializeScene('nexus');
        state.openArchiveFromRoute();
      } else if (isUnknownPath(pathname)) {
        // The 404 page lives in the reading layer; reveal it instead of
        // dropping the visitor onto the Threshold with no explanation.
        state.initializeScene('threshold');
        state.setReadingMode(true);
      } else {
        state.initializeScene(sceneFromPath(pathname));
      }
      return;
    }

    if (isUnknownPath(pathname)) {
      state.setReadingMode(true);
      return;
    }
    if (pathname === '/archive') {
      if (!state.archiveOpen) state.openArchiveFromRoute();
      return;
    }
    if (state.archiveOpen) state.closeArchiveFromRoute();
    state.syncFromRoute(sceneFromPath(pathname));
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;
    const mark = () => {
      if (!cancelled) useUniverseStore.getState().markEntryStage('fonts');
    };
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(mark).catch(mark);
    } else {
      mark();
    }
    const fallback = window.setTimeout(mark, 3200);
    return () => {
      cancelled = true;
      window.clearTimeout(fallback);
    };
  }, []);

  // Homepage opens directly into the live artwork shortly after mount so the
  // scene's opening sequence is never obscured by a waiting gate.
  useEffect(() => {
    if (pathname !== '/' || entered || readingMode) return;
    if (webglAvailable === false) return;
    const id = window.setTimeout(() => {
      useUniverseStore.getState().enter();
    }, 650);
    return () => window.clearTimeout(id);
  }, [pathname, entered, readingMode, webglAvailable]);

  useEffect(() => {
    audioEngine.setWorld(displayedWorld);
  }, [displayedWorld]);

  useEffect(() => {
    audioEngine.setVolume(volume);
    if (soundEnabled) void audioEngine.enable();
    else audioEngine.disable();
  }, [soundEnabled, volume]);

  useEffect(() => {
    const onVisibility = () => audioEngine.setSuspended(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.reading = readingMode ? 'true' : 'false';
    return () => {
      document.documentElement.dataset.reading = 'false';
    };
  }, [readingMode]);

  return (
    <div className="experience-root">
      <div className="stage-layer" aria-hidden="true">
        <UniverseCanvas />
      </div>
      <div className="vignette-layer" aria-hidden="true" />
      <Chrome />
      <AmbientMusicPlayer />
      <div id="reading-layer" className="reading-layer">
        {children}
      </div>
      <button
        type="button"
        className="reading-exit"
        onClick={() => setReadingMode(false)}
      >
        Return to the experience <span aria-hidden="true">↗</span>
      </button>
    </div>
  );
}
