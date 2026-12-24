import * as THREE from 'three';

export const CORE_POS = new THREE.Vector3(0.6, 2.1, -5.5);
export const PASSAGE_NAVIGATE_AT = 2.35;
export const PASSAGE_TOTAL = 3.2;

export interface ThresholdSharedUniforms {
  uTime: { value: number };
  uIntro: { value: number };
  uLight: { value: number };
  uOrganic: { value: number };
  uApproach: { value: number };
  uPassage: { value: number };
  uPointer: { value: THREE.Vector3 };
  uPointerEnergy: { value: number };
  uShock: { value: number };
  uShockOrigin: { value: THREE.Vector3 };
  uPixelRatio: { value: number };
}

export function createThresholdUniforms(): ThresholdSharedUniforms {
  return {
    uTime: { value: 0 },
    uIntro: { value: 0 },
    uLight: { value: 0 },
    uOrganic: { value: 0 },
    uApproach: { value: 0 },
    uPassage: { value: 0 },
    uPointer: { value: new THREE.Vector3(0, 2, -5) },
    uPointerEnergy: { value: 0 },
    uShock: { value: 0 },
    uShockOrigin: { value: new THREE.Vector3(0, 2, -5) },
    uPixelRatio: { value: 1 },
  };
}

/**
 * Mutable bridge shared by the render loop, post-processing effect and DOM UI.
 * Avoids per-frame React state updates while keeping everything in sync.
 */
export const thresholdController = {
  /** 0..1 scroll approach toward the dimensional structure. */
  approach: 0,
  /** Set on first pointer/wheel interaction with the canvas to accelerate the opening. */
  introSkipRequested: false,
  /** Active in-scene flight toward and through the threshold. */
  passageActive: false,
  passageElapsed: 0,
  passageNavigated: false,
  passageDurationNavigate: PASSAGE_NAVIGATE_AT,
  /** Set when passage completes so UI can recover if navigation is cancelled. */
  passageCancelRequested: false,
  /** Wall-clock timestamp (performance.now()) of the scene's first rendered frame. */
  introStartPerf: 0,
  lensUV: { x: 0.5, y: 0.5 },
  coreUV: { x: 0.5, y: 0.5 },
  lensStrength: 0.6,
  coreStrength: 0.5,
};

export function resetThresholdController(): void {
  thresholdController.approach = 0;
  thresholdController.introSkipRequested = false;
  thresholdController.passageActive = false;
  thresholdController.passageElapsed = 0;
  thresholdController.passageNavigated = false;
  thresholdController.passageCancelRequested = false;
  thresholdController.introStartPerf = 0;
  thresholdController.lensUV.x = 0.5;
  thresholdController.lensUV.y = 0.5;
  thresholdController.lensStrength = 0.6;
  thresholdController.coreStrength = 0.5;
}

export function startThresholdPassage(reducedMotion: boolean): boolean {
  const c = thresholdController;
  if (c.passageActive) return false;
  c.passageActive = true;
  c.passageElapsed = 0;
  c.passageNavigated = false;
  c.passageCancelRequested = false;
  c.passageDurationNavigate = reducedMotion ? 0.85 : PASSAGE_NAVIGATE_AT;
  return true;
}

export function cancelThresholdPassage(): void {
  if (!thresholdController.passageActive) return;
  thresholdController.passageActive = false;
  thresholdController.passageCancelRequested = true;
}
