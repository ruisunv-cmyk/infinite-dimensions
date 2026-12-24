import type { SceneId } from '@/types/universe';

const MUSIC_SRC =
  'https://raw.githubusercontent.com/ruisunv-cmyk/infinite-dimensions/main/Weightless%20Contemplation%20(1).mp3';

/**
 * The experience uses one continuous music track instead of generated
 * per-world soundscapes, synth notes, pings, or transition effects.
 */
class AudioEngine {
  private audio: HTMLAudioElement | null = null;
  private enabled = false;
  private volume = 0.24;
  private suspended = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  async enable(): Promise<void> {
    if (typeof window === 'undefined') return;
    this.enabled = true;

    if (!this.audio) {
      this.audio = new Audio(MUSIC_SRC);
      this.audio.loop = true;
      this.audio.preload = 'none';
      this.audio.volume = this.volume;
    }

    if (this.suspended || document.hidden) return;
    try {
      await this.audio.play();
    } catch {
      // Playback may be blocked until a direct user gesture.
      this.enabled = false;
    }
  }

  disable(): void {
    this.enabled = false;
    this.audio?.pause();
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.audio) this.audio.volume = this.volume;
  }

  // Retained as no-op compatibility methods for existing scene controllers.
  setWorld(_world: SceneId, _ramp = 1.6): void {
    void _world;
    void _ramp;
  }
  setTension(_value: number): void {
    void _value;
  }
  ping(_frequency = 440, _gain = 0.09, _duration = 2.2): void {
    void _frequency;
    void _gain;
    void _duration;
  }
  transition(): void {}

  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) {
      this.audio?.pause();
    } else if (this.enabled) {
      void this.audio?.play().catch(() => {
        this.enabled = false;
      });
    }
  }

  get suspendedState(): boolean {
    return this.suspended;
  }

  dispose(): void {
    this.disable();
    this.audio?.removeAttribute('src');
    this.audio?.load();
    this.audio = null;
  }
}

export const audioEngine = new AudioEngine();
export const AUDIO_WORLDS: SceneId[] = [
  'threshold', 'nexus', 'void', 'geometria',
  'fractal-worlds', 'hyperspace', 'temporal', 'beyond',
];
