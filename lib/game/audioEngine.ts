import { ComboType, TowerArchetype } from './types';
import { TolkienSkinId } from './skinRegistry';

const STORAGE_KEY = 'ironhorn_audio_prefs_v1';
const MAX_TOTAL_VOICES = 14;
const NOISE_DURATION_SEC = 2.0;
const MUSIC_HEADROOM_SCALE = 0.55;
const MUSIC_MUTE_RAMP_SEC = 0.015;

type SoundCategory = 'shot' | 'combo' | 'impact' | 'kill' | 'build' | 'ui' | 'horn' | 'breach';

const CATEGORY_CAPS: Record<SoundCategory, number> = {
  shot: 4,
  combo: 2,
  impact: 3,
  kill: 3,
  build: 2,
  ui: 2,
  horn: 1,
  breach: 1,
};

interface SkinAmbienceConfig {
  windFreq: number;
  windQ: number;
  lfoRate: number;
  lfoDepth: number;
  droneFreq: number;
  droneCutoff: number;
  hornRoot: number;
}

const SKIN_AMBIENCE: Record<TolkienSkinId, SkinAmbienceConfig> = {
  'ironhorn-watch': {
    windFreq: 340,
    windQ: 1.4,
    lfoRate: 0.11,
    lfoDepth: 140,
    droneFreq: 65.41, // C2
    droneCutoff: 155,
    hornRoot: 98.0, // G2
  },
  'lothlorien-vale': {
    windFreq: 430,
    windQ: 1.1,
    lfoRate: 0.08,
    lfoDepth: 160,
    droneFreq: 82.41, // E2
    droneCutoff: 195,
    hornRoot: 110.0, // A2
  },
  'khazad-hold': {
    windFreq: 240,
    windQ: 1.8,
    lfoRate: 0.07,
    lfoDepth: 95,
    droneFreq: 55.0, // A1
    droneCutoff: 125,
    hornRoot: 82.41, // E2
  },
  'ashlands-front': {
    windFreq: 210,
    windQ: 1.6,
    lfoRate: 0.13,
    lfoDepth: 120,
    droneFreq: 49.0, // G1
    droneCutoff: 115,
    hornRoot: 73.42, // D2
  },
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export class TolkienAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicDuckGain: GainNode | null = null;
  private musicMidCarve: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;

  private ambienceWindSource: AudioBufferSourceNode | null = null;
  private ambienceWindFilter: BiquadFilterNode | null = null;
  private ambienceWindGain: GainNode | null = null;
  private ambienceLfo: OscillatorNode | null = null;
  private ambienceLfoGain: GainNode | null = null;
  private ambienceDroneOsc: OscillatorNode | null = null;
  private ambienceDroneFilter: BiquadFilterNode | null = null;
  private ambienceDroneGain: GainNode | null = null;
  private hornTimer: number | null = null;

  private currentSkin: TolkienSkinId = 'ironhorn-watch';
  private muted = false;
  private musicMuted = false;
  private paused = false;
  private masterVolume = 0.75;
  private sfxVolume = 0.85;
  private ambienceVolume = 0.45;
  private musicVolume = 0.65;

  private activeVoices = 0;
  private categoryVoices: Record<SoundCategory, number> = {
    shot: 0,
    combo: 0,
    impact: 0,
    kill: 0,
    build: 0,
    ui: 0,
    horn: 0,
    breach: 0,
  };
  private lastEventTs: Record<string, number> = {};

  private visibilityHandler: (() => void) | null = null;
  private pauseListeners = new Set<(paused: boolean) => void>();

  constructor() {
    this.loadPrefs();
    this.attachVisibilityListener();
  }

  private loadPrefs(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<{
        muted: boolean;
        musicMuted: boolean;
        masterVolume: number;
        sfxVolume: number;
        ambienceVolume: number;
        musicVolume: number;
      }>;
      if (typeof parsed.muted === 'boolean') this.muted = parsed.muted;
      if (typeof parsed.musicMuted === 'boolean') this.musicMuted = parsed.musicMuted;
      if (typeof parsed.masterVolume === 'number' && Number.isFinite(parsed.masterVolume)) {
        this.masterVolume = clamp01(parsed.masterVolume);
      }
      if (typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)) {
        this.sfxVolume = clamp01(parsed.sfxVolume);
      }
      if (typeof parsed.ambienceVolume === 'number' && Number.isFinite(parsed.ambienceVolume)) {
        this.ambienceVolume = clamp01(parsed.ambienceVolume);
      }
      if (typeof parsed.musicVolume === 'number' && Number.isFinite(parsed.musicVolume)) {
        this.musicVolume = clamp01(parsed.musicVolume);
      }
    } catch {
      // Ignore storage errors
    }
  }

  private savePrefs(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          muted: this.muted,
          musicMuted: this.musicMuted,
          masterVolume: this.masterVolume,
          sfxVolume: this.sfxVolume,
          ambienceVolume: this.ambienceVolume,
          musicVolume: this.musicVolume,
        }),
      );
    } catch {
      // Ignore storage errors
    }
  }

  private attachVisibilityListener(): void {
    if (typeof document === 'undefined' || this.visibilityHandler) return;
    this.visibilityHandler = () => {
      const hidden = typeof document !== 'undefined' && document.hidden;
      this.notifyPauseChange(this.paused || hidden);
      if (this.l2TrackEl) {
      if (this.paused && !this.l2TrackEl.paused) {
        this.l2TrackEl.pause();
      } else if (!this.paused && this.getTrackPathForLevel(this.currentTrackLevelId) && !this.l2TrackUnavailable.has(this.getTrackPathForLevel(this.currentTrackLevelId)!)) {
        this.l2TrackEl.play().catch(() => {});
      }
    }
    if (!this.ctx) return;
      const now = this.ctx.currentTime;
      if (hidden) {
        if (this.ambienceBus) {
          this.ambienceBus.gain.setTargetAtTime(0, now, 0.05);
        }
        if (this.musicBus) {
          this.musicBus.gain.setTargetAtTime(0, now, 0.05);
        }
        if (this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      } else {
        if (this.ambienceBus) {
          this.ambienceBus.gain.setTargetAtTime(this.ambienceVolume, now, 0.12);
        }
        if (this.musicBus) {
          this.musicBus.gain.setTargetAtTime(this.getTargetMusicGain(), now, 0.12);
        }
        if (this.ctx.state === 'suspended' && !this.paused) {
          this.ctx.resume().catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private detachVisibilityListener(): void {
    if (typeof document === 'undefined' || !this.visibilityHandler) return;
    document.removeEventListener('visibilitychange', this.visibilityHandler);
    this.visibilityHandler = null;
  }

  private createNoiseBuffers(ctx: AudioContext): void {
    const length = Math.floor(ctx.sampleRate * NOISE_DURATION_SEC);

    if (!this.whiteNoiseBuffer) {
      const white = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = white.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.whiteNoiseBuffer = white;
    }

    if (!this.pinkNoiseBuffer) {
      const pink = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = pink.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
        data[i] = Math.max(-1, Math.min(1, sample));
      }
      this.pinkNoiseBuffer = pink;
    }
  }

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    this.attachVisibilityListener();

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;

      this.ambienceBus = this.ctx.createGain();
      const hidden = typeof document !== 'undefined' && document.hidden;
      this.ambienceBus.gain.value = hidden ? 0 : this.ambienceVolume;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.getTargetMusicGain();

      this.musicDuckGain = this.ctx.createGain();
      this.musicDuckGain.gain.value = 1.0;

      this.musicMidCarve = this.ctx.createBiquadFilter();
      this.musicMidCarve.type = 'peaking';
      this.musicMidCarve.frequency.value = 800;
      this.musicMidCarve.Q.value = 0.9;
      this.musicMidCarve.gain.value = -3.5;

      this.sfxBus.connect(this.compressor);
      this.ambienceBus.connect(this.compressor);
      this.musicBus.connect(this.musicDuckGain);
      this.musicDuckGain.connect(this.musicMidCarve);
      this.musicMidCarve.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.createNoiseBuffers(this.ctx);
      this.startAmbienceBed();
    }

    if (
      this.ctx.state === 'suspended' &&
      !this.paused &&
      (typeof document === 'undefined' || !document.hidden)
    ) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private startAmbienceBed(): void {
    if (!this.ctx || !this.ambienceBus || !this.pinkNoiseBuffer || this.ambienceWindSource) return;

    const cfg = SKIN_AMBIENCE[this.currentSkin];
    const now = this.ctx.currentTime;

    // 1. Low-pass filtered pink-noise mountain wind with slow LFO modulation
    const windSource = this.ctx.createBufferSource();
    windSource.buffer = this.pinkNoiseBuffer;
    windSource.loop = true;

    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.setValueAtTime(cfg.windFreq, now);
    windFilter.Q.setValueAtTime(cfg.windQ, now);

    const windGain = this.ctx.createGain();
    windGain.gain.setValueAtTime(0.24, now);

    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(cfg.lfoRate, now);

    const lfoGain = this.ctx.createGain();
    lfoGain.gain.setValueAtTime(cfg.lfoDepth, now);

    lfo.connect(lfoGain);
    lfoGain.connect(windFilter.frequency);

    windSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(this.ambienceBus);

    windSource.start(now);
    lfo.start(now);

    this.ambienceWindSource = windSource;
    this.ambienceWindFilter = windFilter;
    this.ambienceWindGain = windGain;
    this.ambienceLfo = lfo;
    this.ambienceLfoGain = lfoGain;

    // 2. Subtle deep valley drone
    const droneOsc = this.ctx.createOscillator();
    droneOsc.type = 'triangle';
    droneOsc.frequency.setValueAtTime(cfg.droneFreq, now);

    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(cfg.droneCutoff, now);

    const droneGain = this.ctx.createGain();
    droneGain.gain.setValueAtTime(0.085, now);

    droneOsc.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(this.ambienceBus);
    droneOsc.start(now);

    this.ambienceDroneOsc = droneOsc;
    this.ambienceDroneFilter = droneFilter;
    this.ambienceDroneGain = droneGain;

    // 3. Occasional distant low-brass/horn fifths
    this.scheduleDistantHorn();
  }

  private scheduleDistantHorn(): void {
    if (typeof window === 'undefined') return;
    if (this.hornTimer !== null) {
      window.clearTimeout(this.hornTimer);
      this.hornTimer = null;
    }
    const delayMs = 9500 + Math.random() * 8500;
    this.hornTimer = window.setTimeout(() => {
      this.hornTimer = null;
      if (!this.ctx || !this.ambienceBus) return;
      if (
        this.ctx.state === 'running' &&
        !this.muted &&
        !this.paused &&
        this.ambienceVolume > 0.01 &&
        (typeof document === 'undefined' || !document.hidden)
      ) {
        this.playDistantValleyFifth();
      }
      this.scheduleDistantHorn();
    }, delayMs);
  }

  private playDistantValleyFifth(): void {
    if (!this.ctx || !this.ambienceBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const root = SKIN_AMBIENCE[this.currentSkin].hornRoot;
    const fifth = root * 1.498; // Just-ish fifth
    const pan = (Math.random() * 2 - 1) * 0.55;

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.linearRampToValueAtTime(420, now + 0.9);
    filter.frequency.exponentialRampToValueAtTime(170, now + 3.4);
    filter.Q.setValueAtTime(1.2, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.065, now + 0.85);
    env.gain.setValueAtTime(0.055, now + 1.8);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 3.5);

    const oscRoot = ctx.createOscillator();
    oscRoot.type = 'sawtooth';
    oscRoot.frequency.setValueAtTime(root, now);

    const oscFifth = ctx.createOscillator();
    oscFifth.type = 'triangle';
    oscFifth.frequency.setValueAtTime(fifth, now);

    const fifthGain = ctx.createGain();
    fifthGain.gain.setValueAtTime(0.6, now);

    oscRoot.connect(filter);
    oscFifth.connect(fifthGain);
    fifthGain.connect(filter);
    filter.connect(env);
    env.connect(panner);
    panner.connect(this.ambienceBus);

    oscRoot.onended = () => {
      oscRoot.disconnect();
      oscFifth.disconnect();
      fifthGain.disconnect();
      filter.disconnect();
      env.disconnect();
      panner.disconnect();
    };

    oscRoot.start(now);
    oscFifth.start(now + 0.08);
    oscRoot.stop(now + 3.55);
    oscFifth.stop(now + 3.55);
  }

  public setAmbienceSkin(skinId: TolkienSkinId): void {
    this.currentSkin = skinId;
    if (this.l2TrackEl) {
      if (this.paused && !this.l2TrackEl.paused) {
        this.l2TrackEl.pause();
      } else if (!this.paused && this.getTrackPathForLevel(this.currentTrackLevelId) && !this.l2TrackUnavailable.has(this.getTrackPathForLevel(this.currentTrackLevelId)!)) {
        this.l2TrackEl.play().catch(() => {});
      }
    }
    if (!this.ctx) return;
    const cfg = SKIN_AMBIENCE[skinId];
    const now = this.ctx.currentTime;
    if (this.ambienceWindFilter) {
      this.ambienceWindFilter.frequency.setTargetAtTime(cfg.windFreq, now, 0.35);
      this.ambienceWindFilter.Q.setTargetAtTime(cfg.windQ, now, 0.35);
    }
    if (this.ambienceLfo) {
      this.ambienceLfo.frequency.setTargetAtTime(cfg.lfoRate, now, 0.35);
    }
    if (this.ambienceLfoGain) {
      this.ambienceLfoGain.gain.setTargetAtTime(cfg.lfoDepth, now, 0.35);
    }
    if (this.ambienceDroneOsc) {
      this.ambienceDroneOsc.frequency.setTargetAtTime(cfg.droneFreq, now, 0.35);
    }
    if (this.ambienceDroneFilter) {
      this.ambienceDroneFilter.frequency.setTargetAtTime(cfg.droneCutoff, now, 0.35);
    }
  }

  public onPauseChange(cb: (paused: boolean) => void): () => void {
    this.pauseListeners.add(cb);
    return () => {
      this.pauseListeners.delete(cb);
    };
  }

  private notifyPauseChange(paused: boolean): void {
    for (const cb of this.pauseListeners) {
      try {
        cb(paused);
      } catch {
        // Ignore listener errors
      }
    }
  }

  public setPaused(paused: boolean): void {
    const changed = this.paused !== paused;
    this.paused = paused;
    if (changed) {
      const hidden = typeof document !== 'undefined' && document.hidden;
      this.notifyPauseChange(paused || hidden);
    }
    if (this.l2TrackEl) {
      if (this.paused && !this.l2TrackEl.paused) {
        this.l2TrackEl.pause();
      } else if (!this.paused && this.getTrackPathForLevel(this.currentTrackLevelId) && !this.l2TrackUnavailable.has(this.getTrackPathForLevel(this.currentTrackLevelId)!)) {
        this.l2TrackEl.play().catch(() => {});
      }
    }
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    } else if (
      !paused &&
      this.ctx.state === 'suspended' &&
      !this.muted &&
      (typeof document === 'undefined' || !document.hidden)
    ) {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private getTargetMusicGain(): number {
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (hidden || this.muted || this.musicMuted) return 0;
    return this.musicVolume * MUSIC_HEADROOM_SCALE;
  }

  private rampGainParam(
    param: AudioParam,
    target: number,
    now: number,
    durationSec: number,
  ): void {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + durationSec);
  }

  public setMuted(m: boolean): void {
    if (this.muted === m) return;
    this.muted = m;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(
          this.muted ? 0 : this.masterVolume,
          now,
          0.03,
        );
      }
      if (this.musicBus) {
        this.rampGainParam(
          this.musicBus.gain,
          this.getTargetMusicGain(),
          now,
          MUSIC_MUTE_RAMP_SEC,
        );
      }
    }
    this.savePrefs();
    this.syncLevel2TrackVolume();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public setMasterVolume(v: number): void {
    this.masterVolume = clamp01(v);
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
    }
    this.savePrefs();
    this.syncLevel2TrackVolume();
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setSfxVolume(v: number): void {
    this.sfxVolume = clamp01(v);
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.03);
    }
    this.savePrefs();
    this.syncLevel2TrackVolume();
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public setAmbienceVolume(v: number): void {
    this.ambienceVolume = clamp01(v);
    if (this.ambienceBus && this.ctx) {
      const hidden = typeof document !== 'undefined' && document.hidden;
      this.ambienceBus.gain.setTargetAtTime(
        hidden ? 0 : this.ambienceVolume,
        this.ctx.currentTime,
        0.05,
      );
    }
    this.savePrefs();
    this.syncLevel2TrackVolume();
  }

  public getAmbienceVolume(): number {
    return this.ambienceVolume;
  }

  public setMusicVolume(v: number): void {
    this.musicVolume = clamp01(v);
    if (this.musicBus && this.ctx) {
      this.rampGainParam(
        this.musicBus.gain,
        this.getTargetMusicGain(),
        this.ctx.currentTime,
        MUSIC_MUTE_RAMP_SEC,
      );
    }
    this.savePrefs();
    this.syncLevel2TrackVolume();
  }

  public getMusicVolume(): number {
    return this.musicVolume;
  }

  public setMusicMuted(m: boolean): void {
    if (this.musicMuted === m) return;
    this.musicMuted = m;
    if (this.musicBus && this.ctx) {
      this.rampGainParam(
        this.musicBus.gain,
        this.getTargetMusicGain(),
        this.ctx.currentTime,
        MUSIC_MUTE_RAMP_SEC,
      );
    }
    this.savePrefs();
    this.syncLevel2TrackVolume();
  }

  public isMusicMuted(): boolean {
    return this.musicMuted;
  }

  public getMusicBus(): {
    ctx: AudioContext;
    musicBus: GainNode;
    noiseBuffer: AudioBuffer;
  } | null {
    this.ensureContext();
    if (!this.ctx || !this.musicBus) return null;
    const noiseBuffer = this.whiteNoiseBuffer ?? this.pinkNoiseBuffer;
    if (!noiseBuffer) return null;
    return {
      ctx: this.ctx,
      musicBus: this.musicBus,
      noiseBuffer,
    };
  }

  public duckMusic(db = 3.0, holdSec = 0.35): void {
    if (!this.ctx || !this.musicDuckGain || this.muted || this.musicMuted) return;
    const now = this.ctx.currentTime;
    const duckLinear = Math.pow(10, -Math.max(0, db) / 20);
    const gainParam = this.musicDuckGain.gain;
    const attackSec = 0.025;
    const holdEnd = now + attackSec + Math.max(0, holdSec);

    gainParam.cancelScheduledValues(now);
    gainParam.setValueAtTime(gainParam.value, now);
    gainParam.linearRampToValueAtTime(duckLinear, now + attackSec);
    gainParam.setValueAtTime(duckLinear, holdEnd);
    gainParam.setTargetAtTime(1.0, holdEnd, 0.14);
  }

  private computePan(worldX = 0): number {
    const clampedX = Math.max(-20, Math.min(20, worldX));
    return Math.max(-0.75, Math.min(0.75, (clampedX / 20) * 0.75));
  }

  private canTrigger(category: SoundCategory, key: string, cooldownMs: number): boolean {
    if (this.muted) return false;
    if (this.activeVoices >= MAX_TOTAL_VOICES) return false;
    if (this.categoryVoices[category] >= CATEGORY_CAPS[category]) return false;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastEventTs[key] ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastEventTs[key] = now;
    return true;
  }

  private allocateVoice(
    category: SoundCategory,
    worldX = 0,
  ): {
    ctx: AudioContext;
    panner: StereoPannerNode;
    releaseOn: (node: AudioScheduledSourceNode, extraNodes: AudioNode[]) => void;
  } | null {
    if (!this.ctx || !this.sfxBus) return null;
    const ctx = this.ctx;
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(this.computePan(worldX), ctx.currentTime);
    panner.connect(this.sfxBus);

    this.activeVoices++;
    this.categoryVoices[category]++;
    let released = false;

    const releaseOn = (node: AudioScheduledSourceNode, extraNodes: AudioNode[]) => {
      node.onended = () => {
        if (released) return;
        released = true;
        this.activeVoices = Math.max(0, this.activeVoices - 1);
        this.categoryVoices[category] = Math.max(0, this.categoryVoices[category] - 1);
        for (const n of extraNodes) {
          try {
            n.disconnect();
          } catch {
            // Ignore already disconnected nodes
          }
        }
        try {
          panner.disconnect();
        } catch {
          // Ignore already disconnected node
        }
      };
    };

    return { ctx, panner, releaseOn };
  }

  private playFilteredNoise(
    ctx: AudioContext,
    buffer: AudioBuffer | null,
    dest: AudioNode,
    nodes: AudioNode[],
    options: {
      startTime: number;
      duration: number;
      filterType: BiquadFilterType;
      freqStart: number;
      freqEnd?: number;
      q?: number;
      gainPeak: number;
      attack?: number;
      offset?: number;
    },
  ): AudioBufferSourceNode | null {
    if (!buffer) return null;
    const {
      startTime,
      duration,
      filterType,
      freqStart,
      freqEnd,
      q = 1.2,
      gainPeak,
      attack = 0.005,
      offset = Math.random() * 1.1,
    } = options;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(Math.max(30, freqStart), startTime);
    if (freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), startTime + duration);
    }
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(attack, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    nodes.push(src, filter, gain);
    src.start(startTime, offset % NOISE_DURATION_SEC);
    src.stop(startTime + duration + 0.01);
    return src;
  }

  private playOscVoice(
    ctx: AudioContext,
    dest: AudioNode,
    nodes: AudioNode[],
    options: {
      type: OscillatorType;
      startTime: number;
      duration: number;
      freqStart: number;
      freqEnd?: number;
      gainPeak: number;
      attack?: number;
      detune?: number;
    },
  ): OscillatorNode {
    const {
      type,
      startTime,
      duration,
      freqStart,
      freqEnd,
      gainPeak,
      attack = 0.004,
      detune = 0,
    } = options;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), startTime);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
    }
    if (detune !== 0) {
      osc.detune.setValueAtTime(detune, startTime);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(attack, duration * 0.4));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);

    nodes.push(osc, gain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.01);
    return osc;
  }

  public playUiClick(): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('ui', 'ui', 40)) return;

    const voice = this.allocateVoice('ui', 0);
    if (!voice) return;
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];

    const tick = this.playOscVoice(ctx, voice.panner, nodes, {
      type: 'triangle',
      startTime: now,
      duration: 0.048,
      freqStart: 540,
      freqEnd: 230,
      gainPeak: 0.13,
      attack: 0.002,
    });
    this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
      startTime: now,
      duration: 0.025,
      filterType: 'bandpass',
      freqStart: 1900,
      q: 2.2,
      gainPeak: 0.06,
      attack: 0.001,
    });
    voice.releaseOn(tick, nodes);
  }

  public playTowerBuild(worldX = 0): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('build', 'build', 75)) return;

    const voice = this.allocateVoice('build', worldX);
    if (!voice) return;
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];

    // Heavy stone masonry thump
    this.playOscVoice(ctx, voice.panner, nodes, {
      type: 'triangle',
      startTime: now,
      duration: 0.16,
      freqStart: 135,
      freqEnd: 52,
      gainPeak: 0.25,
      attack: 0.003,
    });
    this.playFilteredNoise(ctx, this.pinkNoiseBuffer, voice.panner, nodes, {
      startTime: now,
      duration: 0.11,
      filterType: 'lowpass',
      freqStart: 620,
      freqEnd: 180,
      gainPeak: 0.16,
      attack: 0.003,
    });

    // Iron chisel / anvil clink
    this.playOscVoice(ctx, voice.panner, nodes, {
      type: 'sine',
      startTime: now + 0.035,
      duration: 0.2,
      freqStart: 1180,
      freqEnd: 1140,
      gainPeak: 0.11,
      attack: 0.002,
    });
    const clinkOver = this.playOscVoice(ctx, voice.panner, nodes, {
      type: 'triangle',
      startTime: now + 0.035,
      duration: 0.22,
      freqStart: 1775,
      freqEnd: 1740,
      gainPeak: 0.07,
      attack: 0.002,
    });

    voice.releaseOn(clinkOver, nodes);
  }

  public playWaveHorn(): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('horn', 'horn', 400)) return;

    const voice = this.allocateVoice('horn', 0);
    if (!voice) return;
    this.duckMusic(3.0, 0.45);
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];

    const brassFilter = ctx.createBiquadFilter();
    brassFilter.type = 'lowpass';
    brassFilter.frequency.setValueAtTime(280, now);
    brassFilter.frequency.exponentialRampToValueAtTime(880, now + 0.18);
    brassFilter.frequency.exponentialRampToValueAtTime(340, now + 0.95);
    brassFilter.Q.setValueAtTime(1.8, now);
    brassFilter.connect(voice.panner);
    nodes.push(brassFilter);

    const hornRoot = this.playOscVoice(ctx, brassFilter, nodes, {
      type: 'sawtooth',
      startTime: now,
      duration: 0.95,
      freqStart: 116.54, // Bb2 war horn
      freqEnd: 123.47,
      gainPeak: 0.2,
      attack: 0.09,
    });
    this.playOscVoice(ctx, brassFilter, nodes, {
      type: 'sawtooth',
      startTime: now + 0.02,
      duration: 0.92,
      freqStart: 174.61, // F3 fifth
      freqEnd: 185.0,
      gainPeak: 0.13,
      attack: 0.11,
      detune: 6,
    });
    this.playOscVoice(ctx, brassFilter, nodes, {
      type: 'triangle',
      startTime: now,
      duration: 0.9,
      freqStart: 58.27, // Bb1 sub
      freqEnd: 61.7,
      gainPeak: 0.16,
      attack: 0.08,
    });

    voice.releaseOn(hornRoot, nodes);
  }

  public playShot(archetype: TowerArchetype, worldX = 0): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('shot', `shot_${archetype}`, 55)) return;

    const voice = this.allocateVoice('shot', worldX);
    if (!voice) return;
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];
    const jitter = (Math.random() - 0.5) * 0.08;

    switch (archetype) {
      case TowerArchetype.ElvenWatchtower: {
        // Yew bowstring twang + arrow air whoosh
        this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'triangle',
          startTime: now,
          duration: 0.085,
          freqStart: 310 * (1 + jitter),
          freqEnd: 135,
          gainPeak: 0.14,
          attack: 0.002,
        });
        const whoosh = this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
          startTime: now + 0.008,
          duration: 0.11,
          filterType: 'bandpass',
          freqStart: 2400 * (1 + jitter),
          freqEnd: 950,
          q: 2.0,
          gainPeak: 0.11,
          attack: 0.008,
        });
        if (whoosh) {
          voice.releaseOn(whoosh, nodes);
        } else {
          const fallback = nodes[0] as AudioScheduledSourceNode;
          voice.releaseOn(fallback, nodes);
        }
        break;
      }

      case TowerArchetype.FrostRuneCairn: {
        // Shimmering harmonic chime + crystal crackle
        this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'sine',
          startTime: now,
          duration: 0.22,
          freqStart: 880 * (1 + jitter),
          freqEnd: 830,
          gainPeak: 0.095,
          attack: 0.006,
        });
        const chime = this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'sine',
          startTime: now + 0.01,
          duration: 0.25,
          freqStart: 1320 * (1 + jitter),
          freqEnd: 1245,
          gainPeak: 0.07,
          attack: 0.008,
          detune: 8,
        });
        this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
          startTime: now,
          duration: 0.12,
          filterType: 'highpass',
          freqStart: 3400,
          freqEnd: 5200,
          q: 1.5,
          gainPeak: 0.065,
          attack: 0.004,
        });
        voice.releaseOn(chime, nodes);
        break;
      }

      case TowerArchetype.DwarvenTrebuchet: {
        // Low oak-timber release thump + creak
        const thump = this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'triangle',
          startTime: now,
          duration: 0.24,
          freqStart: 125 * (1 + jitter * 0.5),
          freqEnd: 46,
          gainPeak: 0.26,
          attack: 0.005,
        });
        this.playFilteredNoise(ctx, this.pinkNoiseBuffer, voice.panner, nodes, {
          startTime: now,
          duration: 0.18,
          filterType: 'bandpass',
          freqStart: 420,
          freqEnd: 170,
          q: 1.6,
          gainPeak: 0.18,
          attack: 0.006,
        });
        voice.releaseOn(thump, nodes);
        break;
      }

      case TowerArchetype.IronwoodBallista: {
        // Heavy torsion snap + iron punch
        this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'sawtooth',
          startTime: now,
          duration: 0.09,
          freqStart: 390 * (1 + jitter),
          freqEnd: 105,
          gainPeak: 0.16,
          attack: 0.002,
        });
        const punch = this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'triangle',
          startTime: now,
          duration: 0.14,
          freqStart: 165,
          freqEnd: 62,
          gainPeak: 0.22,
          attack: 0.002,
        });
        this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
          startTime: now,
          duration: 0.065,
          filterType: 'bandpass',
          freqStart: 1450,
          freqEnd: 650,
          q: 1.8,
          gainPeak: 0.13,
          attack: 0.002,
        });
        voice.releaseOn(punch, nodes);
        break;
      }

      case TowerArchetype.WizardsBeacon: {
        // Warm harmonic swell + arc crackle
        this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'triangle',
          startTime: now,
          duration: 0.2,
          freqStart: 330 * (1 + jitter),
          freqEnd: 495,
          gainPeak: 0.11,
          attack: 0.018,
        });
        const swell = this.playOscVoice(ctx, voice.panner, nodes, {
          type: 'sine',
          startTime: now,
          duration: 0.22,
          freqStart: 495 * (1 + jitter),
          freqEnd: 660,
          gainPeak: 0.085,
          attack: 0.02,
        });
        this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
          startTime: now + 0.01,
          duration: 0.14,
          filterType: 'bandpass',
          freqStart: 2800,
          freqEnd: 1600,
          q: 3.2,
          gainPeak: 0.08,
          attack: 0.005,
        });
        voice.releaseOn(swell, nodes);
        break;
      }
    }
  }

  public playBoulderImpact(worldX = 0): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('impact', 'boulder_impact', 70)) return;

    const voice = this.allocateVoice('impact', worldX);
    if (!voice) return;
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];

    // Sub-bass stone thud
    const sub = this.playOscVoice(ctx, voice.panner, nodes, {
      type: 'sine',
      startTime: now,
      duration: 0.34,
      freqStart: 92,
      freqEnd: 34,
      gainPeak: 0.3,
      attack: 0.004,
    });
    // Rock debris rumble
    this.playFilteredNoise(ctx, this.pinkNoiseBuffer, voice.panner, nodes, {
      startTime: now,
      duration: 0.28,
      filterType: 'lowpass',
      freqStart: 780,
      freqEnd: 140,
      q: 1.0,
      gainPeak: 0.24,
      attack: 0.004,
    });
    // Stone fracture crack
    this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
      startTime: now,
      duration: 0.075,
      filterType: 'bandpass',
      freqStart: 1350,
      freqEnd: 520,
      q: 1.8,
      gainPeak: 0.14,
      attack: 0.002,
    });

    voice.releaseOn(sub, nodes);
  }

  public playCombo(combo: ComboType, worldX = 0): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('combo', `combo_${combo}`, 130)) return;

    const voice = this.allocateVoice('combo', worldX);
    if (!voice) return;
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];

    if (combo === ComboType.Shatter) {
      this.duckMusic(3.0, 0.35);
      // SHATTER!: Multi-band crystalline burst + percussive hit
      this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'triangle',
        startTime: now,
        duration: 0.18,
        freqStart: 165,
        freqEnd: 54,
        gainPeak: 0.26,
        attack: 0.002,
      });
      this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'sine',
        startTime: now,
        duration: 0.3,
        freqStart: 1240,
        freqEnd: 780,
        gainPeak: 0.14,
        attack: 0.003,
      });
      const highCrystal = this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'sine',
        startTime: now + 0.015,
        duration: 0.34,
        freqStart: 1960,
        freqEnd: 1420,
        gainPeak: 0.11,
        attack: 0.003,
        detune: 11,
      });
      this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
        startTime: now,
        duration: 0.24,
        filterType: 'highpass',
        freqStart: 2600,
        freqEnd: 4800,
        q: 1.4,
        gainPeak: 0.17,
        attack: 0.002,
      });
      voice.releaseOn(highCrystal, nodes);
    } else if (combo === ComboType.StormBreak) {
      this.duckMusic(3.0, 0.35);
      // STORM-BREAK!: Band-passed noise thunderclap + descending electric arc snap
      const arc = this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'sawtooth',
        startTime: now,
        duration: 0.26,
        freqStart: 920,
        freqEnd: 110,
        gainPeak: 0.18,
        attack: 0.002,
      });
      this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'sine',
        startTime: now + 0.02,
        duration: 0.36,
        freqStart: 110,
        freqEnd: 38,
        gainPeak: 0.26,
        attack: 0.005,
      });
      const thunder = this.playFilteredNoise(ctx, this.pinkNoiseBuffer, voice.panner, nodes, {
        startTime: now,
        duration: 0.42,
        filterType: 'bandpass',
        freqStart: 640,
        freqEnd: 145,
        q: 0.9,
        gainPeak: 0.25,
        attack: 0.004,
      });
      voice.releaseOn(thunder ?? arc, nodes);
    } else if (combo === ComboType.FrostfireBurst) {
      // Thermal shock burst + steam hiss
      const boom = this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'triangle',
        startTime: now,
        duration: 0.32,
        freqStart: 150,
        freqEnd: 42,
        gainPeak: 0.26,
        attack: 0.003,
      });
      this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
        startTime: now,
        duration: 0.26,
        filterType: 'bandpass',
        freqStart: 2100,
        freqEnd: 680,
        q: 1.3,
        gainPeak: 0.18,
        attack: 0.003,
      });
      voice.releaseOn(boom, nodes);
    } else {
      // ArmorCrush: heavy hammer-on-steel impact
      const ring = this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'triangle',
        startTime: now,
        duration: 0.34,
        freqStart: 540,
        freqEnd: 470,
        gainPeak: 0.16,
        attack: 0.002,
      });
      this.playOscVoice(ctx, voice.panner, nodes, {
        type: 'sine',
        startTime: now,
        duration: 0.28,
        freqStart: 130,
        freqEnd: 44,
        gainPeak: 0.26,
        attack: 0.002,
      });
      this.playFilteredNoise(ctx, this.whiteNoiseBuffer, voice.panner, nodes, {
        startTime: now,
        duration: 0.12,
        filterType: 'bandpass',
        freqStart: 1500,
        freqEnd: 600,
        q: 2.0,
        gainPeak: 0.14,
        attack: 0.002,
      });
      voice.releaseOn(ring, nodes);
    }
  }

  public playKill(worldX = 0): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('kill', 'kill', 65)) return;

    const voice = this.allocateVoice('kill', worldX);
    if (!voice) return;
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];

    // Orc/Troll body thud + gravelly exhale
    const thud = this.playOscVoice(ctx, voice.panner, nodes, {
      type: 'triangle',
      startTime: now,
      duration: 0.17,
      freqStart: 145,
      freqEnd: 52,
      gainPeak: 0.19,
      attack: 0.003,
    });
    this.playFilteredNoise(ctx, this.pinkNoiseBuffer, voice.panner, nodes, {
      startTime: now + 0.01,
      duration: 0.14,
      filterType: 'bandpass',
      freqStart: 520,
      freqEnd: 210,
      q: 1.5,
      gainPeak: 0.12,
      attack: 0.006,
    });

    voice.releaseOn(thud, nodes);
  }

  public playGateBreach(worldX = 0): void {
    const ctx = this.ensureContext();
    if (!this.ctx || !ctx || !this.sfxBus) return;
    if (!this.canTrigger('breach', 'breach', 220)) return;

    const voice = this.allocateVoice('breach', worldX);
    if (!voice) return;
    const now = ctx.currentTime;
    const nodes: AudioNode[] = [];

    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.setValueAtTime(520, now);
    hornFilter.frequency.exponentialRampToValueAtTime(190, now + 0.52);
    hornFilter.connect(voice.panner);
    nodes.push(hornFilter);

    // Urgent low keep-breach warning horn + tritone pulse
    const lowHorn = this.playOscVoice(ctx, hornFilter, nodes, {
      type: 'sawtooth',
      startTime: now,
      duration: 0.52,
      freqStart: 98,
      freqEnd: 78,
      gainPeak: 0.25,
      attack: 0.015,
    });
    this.playOscVoice(ctx, hornFilter, nodes, {
      type: 'sawtooth',
      startTime: now + 0.02,
      duration: 0.48,
      freqStart: 138.6,
      freqEnd: 110,
      gainPeak: 0.18,
      attack: 0.015,
    });

    voice.releaseOn(lowHorn, nodes);
  }

  private safeStopAndDisconnect(node: AudioScheduledSourceNode | null): void {
    if (!node) return;
    try {
      node.stop();
    } catch {
      // Ignore already stopped source
    }
    this.safeDisconnect(node);
  }

  private safeDisconnect(node: AudioNode | null): void {
    if (!node) return;
    try {
      node.disconnect();
    } catch {
      // Ignore already disconnected node
    }
  }

  // ---------------------------------------------------------------------------
  // Level 2 (Shattered Causeway) — 105 BPM Dark Cinematic Ambient Soundtrack
  // Purely instrumental, zero external assets, strict polyphony & teardown.
  // ---------------------------------------------------------------------------
  private l2MusicActive = false;
  private l2SchedulerId: number | null = null;
  private l2NextStepTime = 0;
  private l2StepIndex = 0;
  private l2WaveIntensity = 0.2;
  private l2ActiveVoices = 0;
  private readonly l2MaxVoices = 10;
  private l2TrackedNodes: Set<AudioNode> = new Set();
  private l2DelayInput: GainNode | null = null;
  private l2DelayL: DelayNode | null = null;
  private l2DelayR: DelayNode | null = null;
  private l2DelayFilter: BiquadFilterNode | null = null;
  private l2DelayFeedback: GainNode | null = null;
  private l2DelayWet: GainNode | null = null;
  private actionGain: GainNode | null = null;

  // 128 BPM eighth-note step = 60 / 128 / 2 = 0.234375s (Level 2 driving action)
  private static readonly L2_STEP_SEC = 60 / 128 / 2;
  // 16-bar cycle at 8 eighth-notes/bar = 128 steps
  private static readonly L2_CYCLE_STEPS = 128;
  // Dark D-minor / Phrygian root progression (Hz): D2, A1, Bb1, C2
  private static readonly L2_DRONE_ROOTS = [73.42, 55.0, 58.27, 65.41];
  // Sparse haunting woodwind/horn motif (Hz, 0 = rest) across 128 eighth-note steps
  private static readonly L2_MOTIF_STEPS: ReadonlyArray<{ step: number; freq: number; dur: number }> = [
    { step: 0, freq: 293.66, dur: 1.6 },   // D4
    { step: 6, freq: 349.23, dur: 1.1 },   // F4
    { step: 10, freq: 329.63, dur: 1.4 },  // E4
    { step: 16, freq: 261.63, dur: 1.8 },  // C4
    { step: 24, freq: 293.66, dur: 2.0 },  // D4
    { step: 36, freq: 220.0, dur: 1.4 },   // A3
    { step: 42, freq: 233.08, dur: 1.2 },  // Bb3
    { step: 48, freq: 220.0, dur: 1.5 },   // A3
    { step: 56, freq: 196.0, dur: 1.8 },   // G3
    { step: 68, freq: 349.23, dur: 1.4 },  // F4
    { step: 74, freq: 329.63, dur: 1.1 },  // E4
    { step: 80, freq: 293.66, dur: 1.6 },  // D4
    { step: 88, freq: 233.08, dur: 1.4 },  // Bb3
    { step: 96, freq: 220.0, dur: 2.2 },   // A3
    { step: 112, freq: 261.63, dur: 1.2 }, // C4
    { step: 118, freq: 293.66, dur: 2.0 }, // D4
  ];

  public setActionTrackLevel(levelId: string | null): void {
    this.currentTrackLevelId = levelId;
    const nextTrack = this.getTrackPathForLevel(levelId);
    if (this.l2TrackSrc && this.l2TrackSrc !== nextTrack) {
      this.stopLevel2Track();
    }
    // Disable procedural action synth whenever a dedicated MP3 track is mapped
    if (this.l2MusicActive || this.l2SchedulerId !== null) {
      this.stopLevel2Music();
    }
    this.actionLevelId = null;
    this.l2MusicActive = false;
    if (nextTrack && this.ctx && this.ctx.state === 'running' && !this.paused) {
      this.startLevel2TrackIfAvailable();
    }
  }

  public unlockActionMusic(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.paused) return;
    if (this.getTrackPathForLevel(this.currentTrackLevelId)) {
      this.startLevel2TrackIfAvailable();
    }
    if (this.l2MusicActive && this.l2SchedulerId === null) {
      this.startLevel2Scheduler();
    }
  }

  public setActionWaveIntensity(waveNumber: number): void {
    this.l2WaveIntensity = Math.max(0.2, Math.min(1.0, 0.2 + (Math.max(1, waveNumber) - 1) * 0.09));
  }

  private actionLevelId: string | null = null;
  private currentTrackLevelId: string | null = null;
  private l2TrackEl: HTMLAudioElement | null = null;
  private l2TrackSrc: string | null = null;
  private l2TrackUnavailable: Set<string> = new Set();

  private getTrackPathForLevel(levelId: string | null): string | null {
    if (levelId === 'ironhorn-pass') return '/assets/audio/Black_Iron_Engine.mp3';
    if (levelId === 'shattered-causeway') return '/assets/audio/The_Causeway_Grind.mp3';
    if (levelId === 'split-merge-choke') return '/assets/audio/The_Great_Machine_Falls.mp3';
    if (levelId === 'twin-branch-rejoin') return '/assets/audio/Calculated_Siege.mp3';
    if (levelId === 'threefold-breach') return '/assets/audio/Iron_Pulse.mp3';
    if (levelId === 'barrow-bend-switchbacks') return '/assets/audio/Calculated_Siege.mp3';
    return null;
  }

  private syncLevel2TrackVolume(): void {
    if (!this.l2TrackEl) return;
    const vol = this.muted || this.musicMuted ? 0 : clamp01(this.masterVolume * this.musicVolume * 0.7);
    this.l2TrackEl.volume = vol;
  }

  private startLevel2TrackIfAvailable(): void {
    const trackPath = this.getTrackPathForLevel(this.currentTrackLevelId);
    if (
      typeof window === 'undefined' ||
      !trackPath ||
      this.l2TrackUnavailable.has(trackPath) ||
      this.paused
    ) {
      return;
    }
    if (!this.l2TrackEl || this.l2TrackSrc !== trackPath) {
      this.stopLevel2Track();
      const el = new Audio(trackPath);
      el.loop = true;
      el.preload = 'none';
      el.addEventListener('error', () => {
        this.l2TrackUnavailable.add(trackPath);
        if (this.l2TrackSrc === trackPath) {
          this.l2TrackEl = null;
          this.l2TrackSrc = null;
        }
      });
      this.l2TrackEl = el;
      this.l2TrackSrc = trackPath;
    }
    this.syncLevel2TrackVolume();
    this.l2TrackEl.play().catch(() => {
      // Ignore autoplay/missing-file rejection
    });
  }

  private stopLevel2Track(): void {
    if (!this.l2TrackEl) return;
    try {
      this.l2TrackEl.pause();
      this.l2TrackEl.currentTime = 0;
    } catch {
      // Ignore
    }
  }

  public setLevel2MusicActive(active: boolean): void {
    this.setActionTrackLevel(active ? 'shattered-causeway' : null);
  }

  public unlockLevel2Music(): void {
    this.unlockActionMusic();
  }

  public setLevel2WaveIntensity(waveNumber: number): void {
    this.setActionWaveIntensity(waveNumber);
  }

  private getActionGainMultiplier(): number {
    if (this.actionLevelId === 'shattered-causeway') return 1.8; // +5.1 dB
    if (
      this.actionLevelId === 'split-merge-choke' ||
      this.actionLevelId === 'twin-branch-rejoin' ||
      this.actionLevelId === 'threefold-breach' ||
      this.actionLevelId === 'barrow-bend-switchbacks'
    ) {
      return 2.4; // +7.6 dB lift for Levels 3-6
    }
    return 1.0;
  }

  private ensureLevel2DelaySend(ctx: AudioContext): void {
    if (!this.actionGain && this.musicBus) {
      this.actionGain = ctx.createGain();
      this.actionGain.gain.value = this.getActionGainMultiplier();
      this.actionGain.connect(this.musicBus);
    } else if (this.actionGain) {
      this.actionGain.gain.setTargetAtTime(this.getActionGainMultiplier(), ctx.currentTime, 0.03);
    }
    if (this.l2DelayInput || !this.ambienceBus) return;
    const input = ctx.createGain();
    input.gain.value = 1.0;

    const delayL = ctx.createDelay(1.0);
    delayL.delayTime.value = 0.34;
    const delayR = ctx.createDelay(1.0);
    delayR.delayTime.value = 0.47;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;

    const feedback = ctx.createGain();
    feedback.gain.value = 0.36;

    const wet = ctx.createGain();
    wet.gain.value = 0.32;

    const merger = ctx.createChannelMerger(2);

    input.connect(delayL);
    input.connect(delayR);
    delayL.connect(filter);
    delayR.connect(filter);
    filter.connect(feedback);
    feedback.connect(delayL);
    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    merger.connect(wet);
    wet.connect(this.ambienceBus);

    this.l2DelayInput = input;
    this.l2DelayL = delayL;
    this.l2DelayR = delayR;
    this.l2DelayFilter = filter;
    this.l2DelayFeedback = feedback;
    this.l2DelayWet = wet;
    this.l2TrackedNodes.add(merger);
  }

  private getActionStepDuration(): number {
    switch (this.actionLevelId) {
      case 'split-merge-choke':
        return 60 / 116 / 2; // 116 BPM eighth-note
      case 'twin-branch-rejoin':
        return 60 / 124 / 4; // 124 BPM sixteenth-note
      case 'threefold-breach':
        return 60 / 132 / 4; // 132 BPM sixteenth-note
      case 'shattered-causeway':
      default:
        return TolkienAudioEngine.L2_STEP_SEC; // 105 BPM eighth-note
    }
  }

  private startLevel2Scheduler(): void {
    if (typeof window === 'undefined' || !this.ctx || this.l2SchedulerId !== null) return;
    this.ensureLevel2DelaySend(this.ctx);
    this.l2NextStepTime = this.ctx.currentTime + 0.06;
    this.l2SchedulerId = window.setInterval(() => {
      if (!this.l2MusicActive || this.paused || !this.ctx || this.ctx.state !== 'running') return;
      const horizon = this.ctx.currentTime + 0.12;
      const stepDur = this.getActionStepDuration();
      while (this.l2NextStepTime < horizon) {
        this.scheduleLevel2Step(this.l2StepIndex, this.l2NextStepTime);
        this.l2NextStepTime += stepDur;
        this.l2StepIndex = (this.l2StepIndex + 1) % TolkienAudioEngine.L2_CYCLE_STEPS;
      }
    }, 25);
  }

  private stopLevel2Music(): void {
    if (typeof window !== 'undefined' && this.l2SchedulerId !== null) {
      window.clearInterval(this.l2SchedulerId);
      this.l2SchedulerId = null;
    }
    for (const node of this.l2TrackedNodes) {
      if ('stop' in node) {
        this.safeStopAndDisconnect(node as AudioScheduledSourceNode);
      } else {
        this.safeDisconnect(node);
      }
    }
    this.l2TrackedNodes.clear();
    this.safeDisconnect(this.l2DelayInput);
    this.safeDisconnect(this.l2DelayL);
    this.safeDisconnect(this.l2DelayR);
    this.safeDisconnect(this.l2DelayFilter);
    this.safeDisconnect(this.l2DelayFeedback);
    this.safeDisconnect(this.l2DelayWet);
    this.safeDisconnect(this.actionGain);
    this.l2DelayInput = null;
    this.l2DelayL = null;
    this.l2DelayR = null;
    this.l2DelayFilter = null;
    this.l2DelayFeedback = null;
    this.l2DelayWet = null;
    this.actionGain = null;
    this.l2ActiveVoices = 0;
  }

  private scheduleLevel2Step(step: number, time: number): void {
    if (!this.ctx || !this.musicBus) return;

    if (this.actionLevelId === 'split-merge-choke') {
      this.scheduleLevel3Step(this.ctx, step, time);
      return;
    }
    if (this.actionLevelId === 'twin-branch-rejoin') {
      this.scheduleLevel4Step(this.ctx, step, time);
      return;
    }
    if (this.actionLevelId === 'threefold-breach') {
      this.scheduleLevel5Step(this.ctx, step, time);
      return;
    }

    // Level 2 (128 BPM, D Minor): driving 8th-note bass ostinato + punchy tom/kick + sharp staccato accents
    const barRootIdx = Math.floor(step / 16) % TolkienAudioEngine.L2_DRONE_ROOTS.length;
    const bassFreq = TolkienAudioEngine.L2_DRONE_ROOTS[barRootIdx] * (step % 4 === 2 ? 1.5 : 1.0);
    this.spawnLevel2Pulse(this.ctx, time, bassFreq, step % 4 === 0);

    // Punchy low-end kick/tom pitch-drop on strong beats & syncopated drive
    if (step % 4 === 0 || step % 8 === 6) {
      this.spawnActionTom(this.ctx, time, step % 4 === 0 ? 115 : 85);
    }

    // Sharp rhythmic brass/lead accents
    const phraseStep = step % 32;
    if (phraseStep === 0 || phraseStep === 6 || phraseStep === 12 || phraseStep === 16 || phraseStep === 22 || phraseStep === 28) {
      const accentFreq = phraseStep === 6 || phraseStep === 22 ? 349.23 : phraseStep === 12 ? 329.63 : 293.66;
      this.spawnActionBrass(this.ctx, time, accentFreq, 0.2, 0);
    }
  }

  private spawnLevel2Drone(ctx: AudioContext, time: number, freq: number, dur: number): void {
    if (!this.musicBus || this.l2ActiveVoices >= this.l2MaxVoices) return;
    this.l2ActiveVoices++;

    const oscSaw = ctx.createOscillator();
    oscSaw.type = 'sawtooth';
    oscSaw.frequency.setValueAtTime(freq, time);

    const oscTri = ctx.createOscillator();
    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(freq * 0.5, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(180 + this.l2WaveIntensity * 120, time);
    filter.Q.value = 1.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.14, time + 0.8);
    gain.gain.setValueAtTime(0.14, time + Math.max(0.9, dur - 1.0));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    oscSaw.connect(filter);
    oscTri.connect(filter);
    filter.connect(gain);
    gain.connect(this.actionGain ?? this.musicBus);
    if (this.l2DelayInput) gain.connect(this.l2DelayInput);

    this.l2TrackedNodes.add(oscSaw);
    this.l2TrackedNodes.add(oscTri);
    this.l2TrackedNodes.add(filter);
    this.l2TrackedNodes.add(gain);

    oscSaw.start(time);
    oscTri.start(time);
    oscSaw.stop(time + dur + 0.04);
    oscTri.stop(time + dur + 0.04);
    oscSaw.onended = () => {
      this.l2ActiveVoices = Math.max(0, this.l2ActiveVoices - 1);
      this.l2TrackedNodes.delete(oscSaw);
      this.l2TrackedNodes.delete(oscTri);
      this.l2TrackedNodes.delete(filter);
      this.l2TrackedNodes.delete(gain);
      this.safeDisconnect(oscSaw);
      this.safeDisconnect(oscTri);
      this.safeDisconnect(filter);
      this.safeDisconnect(gain);
    };
  }

  private spawnLevel2Lead(ctx: AudioContext, time: number, freq: number, dur: number): void {
    if (!this.musicBus || this.l2ActiveVoices >= this.l2MaxVoices) return;
    this.l2ActiveVoices++;

    const oscSine = ctx.createOscillator();
    oscSine.type = 'sine';
    oscSine.frequency.setValueAtTime(freq, time);

    const oscTri = ctx.createOscillator();
    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(freq, time);

    const vibrato = ctx.createOscillator();
    vibrato.type = 'sine';
    vibrato.frequency.setValueAtTime(4.8, time);
    const vibGain = ctx.createGain();
    vibGain.gain.setValueAtTime(2.2, time);
    vibrato.connect(vibGain);
    vibGain.connect(oscSine.frequency);
    vibGain.connect(oscTri.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 1.4, time);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.11, time + 0.14);
    gain.gain.setValueAtTime(0.09, time + Math.max(0.2, dur - 0.35));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    oscSine.connect(filter);
    oscTri.connect(filter);
    filter.connect(gain);
    gain.connect(this.actionGain ?? this.musicBus);
    if (this.l2DelayInput) gain.connect(this.l2DelayInput);

    this.l2TrackedNodes.add(oscSine);
    this.l2TrackedNodes.add(oscTri);
    this.l2TrackedNodes.add(vibrato);
    this.l2TrackedNodes.add(vibGain);
    this.l2TrackedNodes.add(filter);
    this.l2TrackedNodes.add(gain);

    oscSine.start(time);
    oscTri.start(time);
    vibrato.start(time);
    oscSine.stop(time + dur + 0.04);
    oscTri.stop(time + dur + 0.04);
    vibrato.stop(time + dur + 0.04);
    oscSine.onended = () => {
      this.l2ActiveVoices = Math.max(0, this.l2ActiveVoices - 1);
      this.l2TrackedNodes.delete(oscSine);
      this.l2TrackedNodes.delete(oscTri);
      this.l2TrackedNodes.delete(vibrato);
      this.l2TrackedNodes.delete(vibGain);
      this.l2TrackedNodes.delete(filter);
      this.l2TrackedNodes.delete(gain);
      this.safeDisconnect(oscSine);
      this.safeDisconnect(oscTri);
      this.safeDisconnect(vibrato);
      this.safeDisconnect(vibGain);
      this.safeDisconnect(filter);
      this.safeDisconnect(gain);
    };
  }

  private spawnLevel2Pulse(ctx: AudioContext, time: number, freq: number, accented: boolean): void {
    if (!this.musicBus || this.l2ActiveVoices >= this.l2MaxVoices) return;
    this.l2ActiveVoices++;

    const dur = 0.13;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoff = 220 + this.l2WaveIntensity * 520;
    filter.frequency.setValueAtTime(cutoff, time);
    filter.frequency.exponentialRampToValueAtTime(140, time + dur);
    filter.Q.value = 1.1;

    const peak = (accented ? 0.065 : 0.04) * this.l2WaveIntensity;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.actionGain ?? this.musicBus);
    if (this.l2DelayInput) gain.connect(this.l2DelayInput);

    this.l2TrackedNodes.add(osc);
    this.l2TrackedNodes.add(filter);
    this.l2TrackedNodes.add(gain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
    osc.onended = () => {
      this.l2ActiveVoices = Math.max(0, this.l2ActiveVoices - 1);
      this.l2TrackedNodes.delete(osc);
      this.l2TrackedNodes.delete(filter);
      this.l2TrackedNodes.delete(gain);
      this.safeDisconnect(osc);
      this.safeDisconnect(filter);
      this.safeDisconnect(gain);
    };
  }

  // Level 3: Tactical Escalation (116 BPM, D Minor, 8th-note steps)
  private static readonly L3_BASS = [73.42, 73.42, 87.31, 73.42, 65.41, 73.42, 58.27, 65.41]; // D2, F2, C2, Bb1
  private static readonly L3_BRASS: ReadonlyArray<{ step: number; freq: number; dur: number }> = [
    { step: 0, freq: 293.66, dur: 0.24 },
    { step: 3, freq: 349.23, dur: 0.22 },
    { step: 8, freq: 329.63, dur: 0.26 },
    { step: 14, freq: 261.63, dur: 0.22 },
    { step: 16, freq: 293.66, dur: 0.28 },
    { step: 22, freq: 233.08, dur: 0.24 },
    { step: 26, freq: 261.63, dur: 0.24 },
    { step: 30, freq: 220.0, dur: 0.3 },
  ];

  // Level 4: Twin-Front Skirmish (124 BPM, E Minor, 16th-note steps)
  private static readonly L4_ARP = [164.81, 196.0, 246.94, 329.63, 246.94, 196.0, 293.66, 246.94]; // E3, G3, B3, E4, D4
  private static readonly L4_LEAD: ReadonlyArray<{ step: number; freq: number; dur: number }> = [
    { step: 0, freq: 659.25, dur: 0.55 },
    { step: 12, freq: 587.33, dur: 0.45 },
    { step: 20, freq: 493.88, dur: 0.6 },
    { step: 32, freq: 523.25, dur: 0.55 },
    { step: 44, freq: 493.88, dur: 0.45 },
    { step: 52, freq: 392.0, dur: 0.7 },
  ];

  // Level 5: Final Breach (132 BPM, C Minor, 16th-note steps)
  private static readonly L5_MOTOR = [65.41, 65.41, 77.78, 65.41, 98.0, 65.41, 58.27, 65.41]; // C2, Eb2, G2, Bb1
  private static readonly L5_ANTHEM: ReadonlyArray<{ step: number; freq: number; dur: number }> = [
    { step: 0, freq: 261.63, dur: 1.1 },
    { step: 16, freq: 311.13, dur: 0.9 },
    { step: 28, freq: 293.66, dur: 0.8 },
    { step: 36, freq: 392.0, dur: 1.2 },
    { step: 52, freq: 349.23, dur: 0.9 },
    { step: 64, freq: 311.13, dur: 1.1 },
    { step: 80, freq: 293.66, dur: 0.9 },
    { step: 96, freq: 261.63, dur: 1.4 },
  ];

  private scheduleLevel3Step(ctx: AudioContext, step: number, time: number): void {
    const bassFreq = TolkienAudioEngine.L3_BASS[step % TolkienAudioEngine.L3_BASS.length];
    this.spawnLevel2Pulse(ctx, time, bassFreq, step % 4 === 0);

    // Syncopated tom pitch-drop percussion
    if (step % 8 === 0 || step % 8 === 3 || step % 8 === 6) {
      this.spawnActionTom(ctx, time, step % 8 === 0 ? 110 : 88);
    }

    // Staccato brass intervals (32-step phrase)
    const phraseStep = step % 32;
    for (let i = 0; i < TolkienAudioEngine.L3_BRASS.length; i++) {
      const n = TolkienAudioEngine.L3_BRASS[i];
      if (n.step === phraseStep) {
        this.spawnActionBrass(ctx, time, n.freq, n.dur, 0);
        break;
      }
    }
  }

  private scheduleLevel4Step(ctx: AudioContext, step: number, time: number): void {
    // Sustained low E2 cello/bass pedal every 32 steps
    if (step % 32 === 0) {
      this.spawnLevel2Drone(ctx, time, 82.41, this.getActionStepDuration() * 31.5);
    }

    // Interlocking 16th-note stereo-panned arpeggio
    const arpFreq = TolkienAudioEngine.L4_ARP[step % TolkienAudioEngine.L4_ARP.length];
    const pan = step % 2 === 0 ? -0.45 : 0.45;
    this.spawnActionArp(ctx, time, arpFreq, pan);

    // Woodwind/plucked counterpoint
    const phraseStep = step % 64;
    for (let i = 0; i < TolkienAudioEngine.L4_LEAD.length; i++) {
      const n = TolkienAudioEngine.L4_LEAD[i];
      if (n.step === phraseStep) {
        this.spawnLevel2Lead(ctx, time, n.freq, n.dur);
        break;
      }
    }
  }

  private scheduleLevel5Step(ctx: AudioContext, step: number, time: number): void {
    // Heavy sub-bass downbeat hits
    if (step % 16 === 0 || step % 16 === 10) {
      this.spawnActionSubHit(ctx, time, 55.0);
    }

    // Relentless 8th/16th industrial-fantasy motor
    if (step % 2 === 0 || this.l2WaveIntensity > 0.45) {
      const motorFreq = TolkienAudioEngine.L5_MOTOR[Math.floor(step / 2) % TolkienAudioEngine.L5_MOTOR.length];
      this.spawnLevel2Pulse(ctx, time, motorFreq, step % 4 === 0);
    }

    // Broad minor-key horn/string anthem
    const phraseStep = step % 128;
    for (let i = 0; i < TolkienAudioEngine.L5_ANTHEM.length; i++) {
      const n = TolkienAudioEngine.L5_ANTHEM[i];
      if (n.step === phraseStep) {
        this.spawnActionBrass(ctx, time, n.freq, n.dur, 0.15);
        break;
      }
    }
  }

  private spawnActionBrass(ctx: AudioContext, time: number, freq: number, dur: number, pan: number): void {
    if (!this.musicBus || this.l2ActiveVoices >= this.l2MaxVoices) return;
    this.l2ActiveVoices++;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, time);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq * 1.005, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 1.8, time);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.1, time + dur);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    const peak = 0.085 + this.l2WaveIntensity * 0.05;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, time);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this.actionGain ?? this.musicBus);
    if (this.l2DelayInput) panner.connect(this.l2DelayInput);

    this.l2TrackedNodes.add(osc1);
    this.l2TrackedNodes.add(osc2);
    this.l2TrackedNodes.add(filter);
    this.l2TrackedNodes.add(gain);
    this.l2TrackedNodes.add(panner);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + dur + 0.03);
    osc2.stop(time + dur + 0.03);
    osc1.onended = () => {
      this.l2ActiveVoices = Math.max(0, this.l2ActiveVoices - 1);
      this.l2TrackedNodes.delete(osc1);
      this.l2TrackedNodes.delete(osc2);
      this.l2TrackedNodes.delete(filter);
      this.l2TrackedNodes.delete(gain);
      this.l2TrackedNodes.delete(panner);
      this.safeDisconnect(osc1);
      this.safeDisconnect(osc2);
      this.safeDisconnect(filter);
      this.safeDisconnect(gain);
      this.safeDisconnect(panner);
    };
  }

  private spawnActionTom(ctx: AudioContext, time: number, startFreq: number): void {
    if (!this.musicBus || this.l2ActiveVoices >= this.l2MaxVoices) return;
    this.l2ActiveVoices++;

    const dur = 0.18;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.11, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(gain);
    gain.connect(this.actionGain ?? this.musicBus);

    this.l2TrackedNodes.add(osc);
    this.l2TrackedNodes.add(gain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
    osc.onended = () => {
      this.l2ActiveVoices = Math.max(0, this.l2ActiveVoices - 1);
      this.l2TrackedNodes.delete(osc);
      this.l2TrackedNodes.delete(gain);
      this.safeDisconnect(osc);
      this.safeDisconnect(gain);
    };
  }

  private spawnActionArp(ctx: AudioContext, time: number, freq: number, pan: number): void {
    if (!this.musicBus || this.l2ActiveVoices >= this.l2MaxVoices) return;
    this.l2ActiveVoices++;

    const dur = 0.11;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900 + this.l2WaveIntensity * 1200, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.06, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, time);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this.actionGain ?? this.musicBus);
    if (this.l2DelayInput) panner.connect(this.l2DelayInput);

    this.l2TrackedNodes.add(osc);
    this.l2TrackedNodes.add(filter);
    this.l2TrackedNodes.add(gain);
    this.l2TrackedNodes.add(panner);

    osc.start(time);
    osc.stop(time + dur + 0.02);
    osc.onended = () => {
      this.l2ActiveVoices = Math.max(0, this.l2ActiveVoices - 1);
      this.l2TrackedNodes.delete(osc);
      this.l2TrackedNodes.delete(filter);
      this.l2TrackedNodes.delete(gain);
      this.l2TrackedNodes.delete(panner);
      this.safeDisconnect(osc);
      this.safeDisconnect(filter);
      this.safeDisconnect(gain);
      this.safeDisconnect(panner);
    };
  }

  private spawnActionSubHit(ctx: AudioContext, time: number, freq: number): void {
    if (!this.musicBus || this.l2ActiveVoices >= this.l2MaxVoices) return;
    this.l2ActiveVoices++;

    const dur = 0.35;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.4, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.65, time + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.16, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(gain);
    gain.connect(this.actionGain ?? this.musicBus);

    this.l2TrackedNodes.add(osc);
    this.l2TrackedNodes.add(gain);

    osc.start(time);
    osc.stop(time + dur + 0.02);
    osc.onended = () => {
      this.l2ActiveVoices = Math.max(0, this.l2ActiveVoices - 1);
      this.l2TrackedNodes.delete(osc);
      this.l2TrackedNodes.delete(gain);
      this.safeDisconnect(osc);
      this.safeDisconnect(gain);
    };
  }

  public dispose(): void {
    this.l2MusicActive = false;
    this.stopLevel2Track();
    this.stopLevel2Music();
    this.detachVisibilityListener();

    if (typeof window !== 'undefined' && this.hornTimer !== null) {
      window.clearTimeout(this.hornTimer);
      this.hornTimer = null;
    }

    if (this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.musicBus?.gain.cancelScheduledValues(now);
        this.musicDuckGain?.gain.cancelScheduledValues(now);
        this.masterGain?.gain.cancelScheduledValues(now);
      } catch {
        // Ignore automation cleanup errors
      }
    }

    this.safeStopAndDisconnect(this.ambienceWindSource);
    this.safeDisconnect(this.ambienceWindFilter);
    this.safeDisconnect(this.ambienceWindGain);

    this.safeStopAndDisconnect(this.ambienceLfo);
    this.safeDisconnect(this.ambienceLfoGain);

    this.safeStopAndDisconnect(this.ambienceDroneOsc);
    this.safeDisconnect(this.ambienceDroneFilter);
    this.safeDisconnect(this.ambienceDroneGain);

    this.safeDisconnect(this.sfxBus);
    this.safeDisconnect(this.ambienceBus);
    this.safeDisconnect(this.musicBus);
    this.safeDisconnect(this.musicDuckGain);
    this.safeDisconnect(this.musicMidCarve);
    this.safeDisconnect(this.compressor);
    this.safeDisconnect(this.masterGain);

    try {
      if (this.ctx && this.ctx.state !== 'closed') {
        this.ctx.close().catch(() => {});
      }
    } catch {
      // Ignore context close errors
    }

    this.ambienceWindSource = null;
    this.ambienceWindFilter = null;
    this.ambienceWindGain = null;
    this.ambienceLfo = null;
    this.ambienceLfoGain = null;
    this.ambienceDroneOsc = null;
    this.ambienceDroneFilter = null;
    this.ambienceDroneGain = null;
    this.sfxBus = null;
    this.ambienceBus = null;
    this.musicBus = null;
    this.musicDuckGain = null;
    this.musicMidCarve = null;
    this.compressor = null;
    this.masterGain = null;
    this.whiteNoiseBuffer = null;
    this.pinkNoiseBuffer = null;
    this.ctx = null;
    this.pauseListeners.clear();

    this.activeVoices = 0;
    (Object.keys(this.categoryVoices) as SoundCategory[]).forEach((k) => {
      this.categoryVoices[k] = 0;
    });
    this.lastEventTs = {};
  }
}

export const audioEngine = new TolkienAudioEngine();
