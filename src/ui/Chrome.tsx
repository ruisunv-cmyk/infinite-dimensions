'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence } from 'framer-motion';
import { audioEngine } from '@/audio/AudioEngine';
import { TransitionVeil } from '@/experience/director/TransitionVeil';
import { WORLD_ORDER } from '@/content/worlds';
import { closeArchive, navigateTo } from '@/lib/navigation';
import { useSettingsStore } from '@/state/settingsStore';
import { useUniverseStore } from '@/state/universeStore';
import { ArchiveOverlay } from '@/ui/ArchiveOverlay';
import { ContextLostNotice } from '@/ui/ContextLostNotice';
import { EntryGate } from '@/ui/EntryGate';
import { EpilogueOverlay } from '@/ui/EpilogueOverlay';
import { FinaleOverlay } from '@/ui/FinaleOverlay';
import { FragmentToast } from '@/ui/FragmentToast';
import { IndexOverlay } from '@/ui/IndexOverlay';
import { TopBar } from '@/ui/TopBar';
import { WorldOverlay } from '@/ui/WorldOverlay';

export function Chrome() {
  const pathname = usePathname();
  const entered = useUniverseStore((state) => state.entered);
  const readingMode = useUniverseStore((state) => state.readingMode);
  const indexOpen = useUniverseStore((state) => state.indexOpen);
  const archiveOpen = useUniverseStore((state) => state.archiveOpen);
  const epilogueOpen = useUniverseStore((state) => state.epilogueOpen);
  const finaleOpen = useUniverseStore((state) => state.finaleOpen);
  const toast = useUniverseStore((state) => state.toast);
  const webglAvailable = useUniverseStore((state) => state.webglAvailable);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = useUniverseStore.getState();
      if (state.readingMode) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === 'Escape') {
        if (state.indexOpen) state.closeIndex();
        else if (state.epilogueOpen) state.closeEpilogue();
        else if (state.archiveOpen) closeArchive();
        return;
      }

      if (!state.entered) return;
      if (state.indexOpen || state.archiveOpen || state.epilogueOpen || state.finaleOpen) {
        return;
      }

      if (event.key.toLowerCase() === 'm') {
        const settings = useSettingsStore.getState();
        const next = !settings.soundEnabled;
        settings.setSoundEnabled(next);
        if (next) void audioEngine.enable();
        else audioEngine.disable();
        return;
      }

      if (state.displayedWorld === 'nexus' && state.transition === null) {
        if (/^[1-6]$/.test(event.key)) {
          const world = WORLD_ORDER[Number(event.key) - 1];
          if (world) navigateTo(world);
        } else if (event.key === 'Enter' && state.hoveredWorld) {
          navigateTo(state.hoveredWorld);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // On the homepage, mount minimal chrome from frame one so title timing stays
  // locked to the 3D opening sequence. Other routes keep the legacy EntryGate.
  const homeLive = pathname === '/' && webglAvailable !== false && !readingMode;
  const showChrome = (entered || homeLive) && !readingMode;

  return (
    <div className="chrome-layer">
      <AnimatePresence>
        {!showChrome && <EntryGate key="entry-gate" />}
      </AnimatePresence>

      {showChrome && (
        <>
          <TopBar />
          <WorldOverlay />
        </>
      )}

      <AnimatePresence>
        {entered && !readingMode && indexOpen && <IndexOverlay key="index-overlay" />}
      </AnimatePresence>
      <AnimatePresence>
        {entered && archiveOpen && <ArchiveOverlay key="archive-overlay" />}
      </AnimatePresence>
      <AnimatePresence>
        {entered && epilogueOpen && <EpilogueOverlay key="epilogue-overlay" />}
      </AnimatePresence>
      <AnimatePresence>
        {entered && finaleOpen && <FinaleOverlay key="finale-overlay" />}
      </AnimatePresence>
      <AnimatePresence>
        {entered && !readingMode && toast && <FragmentToast key={toast.id} />}
      </AnimatePresence>

      {entered && !readingMode && webglAvailable === false && <ContextLostNotice />}

      <TransitionVeil />
    </div>
  );
}
