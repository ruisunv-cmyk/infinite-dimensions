export type WorldId =
  | 'void'
  | 'geometria'
  | 'fractal-worlds'
  | 'hyperspace'
  | 'temporal'
  | 'beyond';

export type SceneId = 'threshold' | 'nexus' | WorldId;

export type QualityTier = 'high' | 'balanced' | 'low';
export type QualityMode = 'auto' | QualityTier;

export interface Fragment {
  id: string;
  world: WorldId;
  index: number;
  title: string;
  body: string;
  hint: string;
}

export interface WorldMeta {
  id: WorldId;
  index: number;
  numeral: string;
  name: string;
  epithet: string;
  thesis: string;
  description: string;
  hint: string;
  commandHint: string;
  essay: string[];
  accent: string;
  accent2: string;
  core: string;
  soundNote: string;
  path: string;
}

export interface SceneMeta {
  id: 'threshold' | 'nexus';
  name: string;
  kicker: string;
  thesis: string;
  description: string;
  path: string;
}

export interface Telemetry {
  label: string;
  value: string;
  ratio?: number;
}

export type WorldCommand =
  | 'reset'
  | 'fold'
  | 'cycle-shape'
  | 'set-shape'
  | 'project-in'
  | 'project-out'
  | 'time-past'
  | 'time-now'
  | 'time-future'
  | 'freeze'
  | 'hold-start'
  | 'hold-end';
