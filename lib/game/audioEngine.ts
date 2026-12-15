import { ComboType, TowerArchetype } from './types';
import { TolkienSkinId } from './skinRegistry';

const STORAGE_KEY = 'ironhorn_audio_prefs_v1';
const MAX_VOICES = 14;

export class TolkienAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private ambienceOsc: OscillatorNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;

  private muted = false;
  private masterVolume = 0.75;
  private sfxVolume = 0.85;
  private activeVoices = 0;
  private lastEventTs: Record<string, number> = {};

  constructor() {
    this.loadPrefs();
  }

  private loadPrefs(): void {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<{ muted: boolean; masterVolume: number; sfxVolume: number }>;
      if (typeof parsed.muted === 'boolean') this.muted = parsed.muted;
      if (typeof parsed.masterVolume === 'number') this.masterVolume = Math.max(0, Math.min(1, parsed.masterVolume));
      if (typeof parsed.sfxVolume === 'number') this.sfxVolume = Math.max(0, Math.min(1, parsed.sfxVolume));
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
          masterVolume: this.masterVolume,
          sfxVolume: this.sfxVolume,
        }),
      );
    } catch {
      // Ignore storage errors
    }
  }

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;

      this.ambienceBus = this.ctx.createGain();
      this.ambienceBus.gain.value = 0.14;

      this.sfxBus.connect(this.compressor);
      this.ambienceBus.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.startAmbienceBed();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private startAmbienceBed(): void {
    if (!this.ctx || !this.ambienceBus || this.ambienceOsc) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 65;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 160;

    osc.connect(filter);
    filter.connect(this.ambienceBus);
    osc.start();
    this.ambienceOsc = osc;
    this.ambienceFilter = filter;
  }

  public setAmbienceSkin(skinId: TolkienSkinId): void {
    if (!this.ambienceOsc || !this.ambienceFilter || !this.ctx) return;
    const map: Record<TolkienSkinId, { freq: number; cutoff: number }> = {
      'ironhorn-watch': { freq: 65, cutoff: 160 },
      'lothlorien-vale': { freq: 82, cutoff: 210 },
      'khazad-hold': { freq: 55, cutoff: 135 },
      'ashlands-front': { freq: 48, cutoff: 120 },
    };
    const cfg = map[skinId];
    this.ambienceOsc.frequency.setTargetAtTime(cfg.freq, this.ctx.currentTime, 0.25);
    this.ambienceFilter.frequency.setTargetAtTime(cfg.cutoff, this.ctx.currentTime, 0.25);
  }

  public setPaused(paused: boolean): void {
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    } else if (!paused && this.ctx.state === 'suspended' && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    if (this.muted === m) return;
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.03);
    }
    this.savePrefs();
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.03);
    }
    this.savePrefs();
    return this.muted;
  }

  public setMasterVolume(v: number): void {
    this.masterVolume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.03);
    }
    this.savePrefs();
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setSfxVolume(v: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.03);
    }
    this.savePrefs();
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  private canTrigger(key: string, cooldownMs: number): boolean {
    if (this.muted || this.activeVoices >= MAX_VOICES) return false;
    const now = performance.now();
    const prev = this.lastEventTs[key] ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastEventTs[key] = now;
    return true;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainLevel: number,
    worldX = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxBus || this.muted) return;

    this.activeVoices++;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.85, Math.min(0.85, worldX / 22));

    osc.connect(gain);
    gain.connect(panner);
    panner.connect(this.sfxBus);

    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      osc.disconnect();
      gain.disconnect();
      panner.disconnect();
    };
    osc.start(now);
    osc.stop(now + duration);
  }

  public playUiClick(): void {
    if (!this.canTrigger('ui', 40)) return;
    this.playTone(420, 260, 0.055, 'triangle', 0.14);
  }

  public playTowerBuild(): void {
    if (!this.canTrigger('build', 80)) return;
    this.playTone(140, 72, 0.18, 'triangle', 0.28);
  }

  public playWaveHorn(): void {
    if (!this.canTrigger('horn', 350)) return;
    this.playTone(130, 146, 0.55, 'sawtooth', 0.22);
  }

  public playShot(archetype: TowerArchetype, worldX = 0): void {
    if (!this.canTrigger(`shot_${archetype}`, 55)) return;
    switch (archetype) {
      case TowerArchetype.DwarvenTrebuchet:
        this.playTone(110, 48, 0.22, 'triangle', 0.24, worldX);
        break;
      case TowerArchetype.FrostRuneCairn:
        this.playTone(680, 420, 0.12, 'sine', 0.12, worldX);
        break;
      case TowerArchetype.WizardsBeacon:
        this.playTone(520, 190, 0.14, 'sawtooth', 0.14, worldX);
        break;
      default:
        this.playTone(280, 120, 0.08, 'triangle', 0.16, worldX);
        break;
    }
  }

  public playCombo(combo: ComboType, worldX = 0): void {
    if (!this.canTrigger(`combo_${combo}`, 120)) return;
    if (combo === ComboType.Shatter) {
      this.playTone(920, 240, 0.28, 'sine', 0.24, worldX);
    } else {
      this.playTone(340, 75, 0.34, 'sawtooth', 0.24, worldX);
    }
  }

  public playKill(worldX = 0): void {
    if (!this.canTrigger('kill', 60)) return;
    this.playTone(180, 70, 0.14, 'triangle', 0.16, worldX);
  }

  public playGateBreach(): void {
    if (!this.canTrigger('breach', 200)) return;
    this.playTone(95, 42, 0.45, 'sawtooth', 0.3);
  }

  public dispose(): void {
    try {
      this.ambienceOsc?.stop();
      this.ambienceOsc?.disconnect();
      this.ambienceFilter?.disconnect();
      this.sfxBus?.disconnect();
      this.ambienceBus?.disconnect();
      this.compressor?.disconnect();
      this.masterGain?.disconnect();
      if (this.ctx && this.ctx.state !== 'closed') {
        this.ctx.close().catch(() => {});
      }
    } catch {
      // Ignore cleanup errors
    }
    this.ambienceOsc = null;
    this.ctx = null;
  }
}

export const audioEngine = new TolkienAudioEngine();
