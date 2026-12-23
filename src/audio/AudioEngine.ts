import type { SceneId } from '@/types/universe';

interface SoundProfile {
  notes: number[];
  cutoff: number;
  noise: number;
  delay: number;
  lfo: number;
}

const PROFILES: Record<SceneId, SoundProfile> = {
  threshold: { notes: [55, 82.41, 110, 164.81], cutoff: 420, noise: 0.014, delay: 0.46, lfo: 0.055 },
  nexus: { notes: [49, 73.42, 98, 146.83], cutoff: 520, noise: 0.011, delay: 0.52, lfo: 0.07 },
  void: { notes: [36.71, 55, 73.42, 110], cutoff: 250, noise: 0.018, delay: 0.62, lfo: 0.04 },
  geometria: { notes: [65.41, 98, 130.81, 196], cutoff: 600, noise: 0.009, delay: 0.44, lfo: 0.065 },
  'fractal-worlds': { notes: [46.25, 69.3, 92.5, 138.59], cutoff: 720, noise: 0.012, delay: 0.38, lfo: 0.085 },
  hyperspace: { notes: [61.74, 92.5, 123.47, 185], cutoff: 880, noise: 0.008, delay: 0.5, lfo: 0.095 },
  temporal: { notes: [58.27, 87.31, 116.54, 174.61], cutoff: 640, noise: 0.011, delay: 0.58, lfo: 0.06 },
  beyond: { notes: [65.41, 98, 130.81, 196, 261.63], cutoff: 1050, noise: 0.012, delay: 0.64, lfo: 0.05 },
};

const PROFILE_KEYS: SceneId[] = [
  'threshold',
  'nexus',
  'void',
  'geometria',
  'fractal-worlds',
  'hyperspace',
  'temporal',
  'beyond',
];

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private delay: DelayNode | null = null;
  private feedback: GainNode | null = null;
  private noiseGain: GainNode | null = null;
  private voices: Array<{ osc: OscillatorNode; gain: GainNode }> = [];
  private lfo: OscillatorNode | null = null;
  private lfoGain: GainNode | null = null;
  private built = false;
  private enabled = false;
  private volume = 0.55;
  private world: SceneId = 'threshold';
  private tension = 0;
  private suspended = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  async enable(): Promise<void> {
    if (typeof window === 'undefined') return;
    this.enabled = true;
    try {
      if (!this.ctx) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      if (!this.built) this.build();
      this.applyMasterTarget(0.8);
      this.setWorld(this.world, 0.12);
    } catch {
      this.enabled = false;
    }
  }

  disable(): void {
    this.enabled = false;
    this.applyMasterTarget(0, 0.45);
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.enabled) this.applyMasterTarget(0.8);
  }

  setWorld(world: SceneId, ramp = 1.6): void {
    this.world = world;
    if (!this.ctx || !this.built) return;
    const profile = PROFILES[world] ?? PROFILES.threshold;
    const now = this.ctx.currentTime;
    this.voices.forEach((voice, index) => {
      const note = profile.notes[index % profile.notes.length];
      voice.osc.frequency.setTargetAtTime(note, now, ramp * 0.4);
    });
    if (this.filter) {
      const cutoff = profile.cutoff * (0.85 + this.tension * 0.9);
      this.filter.frequency.setTargetAtTime(cutoff, now, ramp * 0.35);
    }
    if (this.noiseGain) {
      this.noiseGain.gain.setTargetAtTime(profile.noise, now, ramp * 0.4);
    }
    if (this.delay) {
      this.delay.delayTime.setTargetAtTime(profile.delay, now, ramp * 0.4);
    }
    if (this.lfo) {
      this.lfo.frequency.setTargetAtTime(profile.lfo, now, 0.4);
    }
  }

  setTension(value: number): void {
    this.tension = Math.min(1, Math.max(0, value));
    if (!this.ctx || !this.filter) return;
    const profile = PROFILES[this.world] ?? PROFILES.threshold;
    this.filter.frequency.setTargetAtTime(
      profile.cutoff * (0.85 + this.tension * 0.9),
      this.ctx.currentTime,
      0.15,
    );
  }

  ping(frequency = 440, gain = 0.09, duration = 2.2): void {
    if (!this.ctx || !this.built || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, now);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(gain, now + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(env);
    if (this.filter) env.connect(this.filter);
    if (this.delay) env.connect(this.delay);
    osc.start(now);
    osc.stop(now + duration + 0.1);
  }

  transition(): void {
    if (!this.ctx || !this.built || !this.enabled || !this.master) return;
    const now = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * 1.6);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const x = i / bufferSize;
      data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * x) ** 2;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(180, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.7);
    filter.frequency.exponentialRampToValueAtTime(220, now + 1.5);
    filter.Q.value = 1.1;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.55);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now);
    src.stop(now + 1.65);
  }

  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (!this.ctx) return;
    if (suspended) {
      void this.ctx.suspend();
    } else if (this.enabled) {
      void this.ctx.resume();
    }
  }

  get suspendedState(): boolean {
    return this.suspended;
  }

  dispose(): void {
    this.enabled = false;
    try {
      this.voices.forEach((voice) => voice.osc.stop());
      this.lfo?.stop();
      void this.ctx?.close();
    } catch {
      // no-op
    }
    this.ctx = null;
    this.built = false;
    this.voices = [];
    this.lfo = null;
    this.lfoGain = null;
  }

  private applyMasterTarget(level: number, ramp = 0.25): void {
    if (!this.ctx || !this.master) return;
    const target = Math.max(0.0001, level * this.volume * 0.42);
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, ramp);
  }

  private build(): void {
    if (!this.ctx || this.built) return;
    const ctx = this.ctx;
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 20;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.05;
    compressor.release.value = 0.4;
    master.connect(compressor);
    compressor.connect(ctx.destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.75;
    filter.connect(master);

    const delay = ctx.createDelay(1.2);
    delay.delayTime.value = 0.46;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.34;
    const wet = ctx.createGain();
    wet.gain.value = 0.24;
    filter.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(master);

    const profile = PROFILES[this.world] ?? PROFILES.threshold;
    const types: OscillatorType[] = ['sine', 'triangle', 'sine', 'triangle'];
    const gains = [0.085, 0.05, 0.045, 0.03];
    for (let i = 0; i < 4; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = types[i];
      osc.frequency.value = profile.notes[i];
      osc.detune.value = i % 2 === 0 ? -4 : 5;
      const gain = ctx.createGain();
      gain.gain.value = gains[i];
      osc.connect(gain);
      gain.connect(filter);
      osc.start();
      this.voices.push({ osc, gain });
    }

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = profile.lfo;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < noiseData.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      noiseData[i] = last * 3.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 620;
    noiseFilter.Q.value = 0.6;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = profile.noise;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(filter);
    noise.start();

    this.master = master;
    this.filter = filter;
    this.delay = delay;
    this.feedback = feedback;
    this.noiseGain = noiseGain;
    this.lfo = lfo;
    this.lfoGain = lfoGain;
    this.built = true;
  }
}

export const audioEngine = new AudioEngine();

export const AUDIO_WORLDS = PROFILE_KEYS;
