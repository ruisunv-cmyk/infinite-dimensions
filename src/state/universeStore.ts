'use client';

import { create } from 'zustand';
import type { SceneId, Telemetry, WorldId } from '@/types/universe';

type TransitionPhase = 'exiting' | 'entering';

export interface TransitionState {
  id: number;
  phase: TransitionPhase;
  target: SceneId;
}

export interface FragmentToast {
  id: string;
  title: string;
  index: number;
}

interface EntryStages {
  fonts: boolean;
  canvas: boolean;
  scene: boolean;
}

interface UniverseState {
  displayedWorld: SceneId;
  targetWorld: SceneId;
  transition: TransitionState | null;
  pendingTarget: SceneId | null;
  transitionCount: number;
  entered: boolean;
  entryStages: EntryStages;
  webglAvailable: boolean | null;
  readingMode: boolean;
  indexOpen: boolean;
  archiveOpen: boolean;
  epilogueOpen: boolean;
  finaleOpen: boolean;
  hoveredWorld: WorldId | null;
  lastScene: SceneId;
  telemetry: Telemetry | null;
  toast: FragmentToast | null;

  markEntryStage: (stage: keyof EntryStages) => void;
  setWebglAvailable: (available: boolean) => void;
  enter: () => void;
  initializeScene: (scene: SceneId) => void;
  requestNavigation: (target: SceneId) => void;
  swapWorld: () => void;
  finishTransition: () => void;
  syncFromRoute: (scene: SceneId) => void;
  openArchive: () => void;
  closeArchive: () => void;
  openArchiveFromRoute: () => void;
  closeArchiveFromRoute: () => void;
  openEpilogue: () => void;
  closeEpilogue: () => void;
  setFinaleOpen: (open: boolean) => void;
  setReadingMode: (on: boolean) => void;
  openIndex: () => void;
  closeIndex: () => void;
  setHoveredWorld: (world: WorldId | null) => void;
  setTelemetry: (telemetry: Telemetry | null) => void;
  showToast: (toast: FragmentToast) => void;
  clearToast: () => void;
}

function beginTransition(
  state: UniverseState,
  target: SceneId,
): Partial<UniverseState> {
  return {
    targetWorld: target,
    transitionCount: state.transitionCount + 1,
    transition: {
      id: state.transitionCount + 1,
      phase: 'exiting',
      target,
    },
    pendingTarget: null,
    indexOpen: false,
    finaleOpen: false,
    epilogueOpen: false,
    hoveredWorld: null,
    telemetry: null,
  };
}

export const useUniverseStore = create<UniverseState>((set, get) => ({
  displayedWorld: 'threshold',
  targetWorld: 'threshold',
  transition: null,
  pendingTarget: null,
  transitionCount: 0,
  entered: false,
  entryStages: { fonts: false, canvas: false, scene: false },
  webglAvailable: null,
  readingMode: false,
  indexOpen: false,
  archiveOpen: false,
  epilogueOpen: false,
  finaleOpen: false,
  hoveredWorld: null,
  lastScene: 'threshold',
  telemetry: null,
  toast: null,

  markEntryStage: (stage) =>
    set((state) => ({
      entryStages: { ...state.entryStages, [stage]: true },
    })),

  setWebglAvailable: (available) =>
    set((state) => ({
      webglAvailable: available,
      entryStages: available
        ? state.entryStages
        : { ...state.entryStages, canvas: true },
    })),

  enter: () => set({ entered: true, indexOpen: false }),

  initializeScene: (scene) => {
    const state = get();
    if (state.transition) return;
    set({
      displayedWorld: scene,
      targetWorld: scene,
      lastScene: scene,
      telemetry: null,
      hoveredWorld: null,
    });
  },

  requestNavigation: (target) => {
    const state = get();
    if (state.transition) {
      set({ pendingTarget: target });
      return;
    }
    if (target === state.targetWorld && target === state.displayedWorld) {
      set({ indexOpen: false, archiveOpen: false, epilogueOpen: false });
      return;
    }
    set({
      ...beginTransition(state, target),
      archiveOpen: false,
      lastScene: target,
    });
  },

  swapWorld: () =>
    set((state) => {
      if (!state.transition) return state;
      return {
        displayedWorld: state.transition.target,
        lastScene: state.transition.target,
        transition: { ...state.transition, phase: 'entering' },
        telemetry: null,
        hoveredWorld: null,
        toast: null,
      };
    }),

  finishTransition: () =>
    set((state) => {
      const pending = state.pendingTarget;
      if (pending && pending !== state.displayedWorld) {
        return {
          ...beginTransition(state, pending),
          archiveOpen: false,
          lastScene: pending,
        };
      }
      return { transition: null, pendingTarget: null };
    }),

  syncFromRoute: (scene) => {
    const state = get();
    if (!state.entered) {
      if (!state.transition) {
        set({
          displayedWorld: scene,
          targetWorld: scene,
          lastScene: scene,
        });
      }
      return;
    }
    if (state.transition) {
      if (scene !== state.targetWorld) set({ pendingTarget: scene });
      return;
    }
    if (scene !== state.targetWorld) {
      set({ ...beginTransition(state, scene), lastScene: scene });
    }
  },

  openArchive: () =>
    set((state) => ({
      archiveOpen: true,
      indexOpen: false,
      epilogueOpen: false,
      lastScene: state.displayedWorld,
    })),

  closeArchive: () =>
    set((state) => ({
      archiveOpen: false,
      targetWorld: state.lastScene,
      displayedWorld: state.lastScene,
    })),

  openArchiveFromRoute: () =>
    set((state) => ({
      archiveOpen: true,
      indexOpen: false,
      epilogueOpen: false,
      lastScene: state.displayedWorld,
    })),

  closeArchiveFromRoute: () => set({ archiveOpen: false }),

  openEpilogue: () =>
    set((state) => ({ epilogueOpen: true, indexOpen: false, archiveOpen: state.archiveOpen })),

  closeEpilogue: () => set({ epilogueOpen: false }),

  setFinaleOpen: (open) => set({ finaleOpen: open }),

  setReadingMode: (on) =>
    set({ readingMode: on, indexOpen: false, archiveOpen: false, epilogueOpen: false }),

  openIndex: () => set({ indexOpen: true, epilogueOpen: false }),

  closeIndex: () => set({ indexOpen: false }),

  setHoveredWorld: (world) =>
    set((state) => (state.hoveredWorld === world ? state : { hoveredWorld: world })),

  setTelemetry: (telemetry) =>
    set((state) => {
      if (
        state.telemetry?.label === telemetry?.label &&
        state.telemetry?.value === telemetry?.value &&
        state.telemetry?.ratio === telemetry?.ratio
      ) {
        return state;
      }
      return { telemetry };
    }),

  showToast: (toast) => set({ toast }),

  clearToast: () => set({ toast: null }),
}));

export function selectEntryProgress(state: UniverseState): number {
  if (state.webglAvailable === false) {
    return state.entryStages.fonts ? 1 : 0;
  }
  const stages = state.entryStages;
  const done = Number(stages.fonts) + Number(stages.canvas) + Number(stages.scene);
  return done / 3;
}
