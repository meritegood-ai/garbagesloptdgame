import { audioEngine } from './audioEngine';
import { Level1ScoreSequencer, MusicStage as ScoreMusicStage } from './musicScoreLevel1';
import { MusicSynth } from './musicSynth';
import { LevelId } from './types';

export type MusicStage = ScoreMusicStage | 'siege' | 'boss';
export type MusicCadenceKind = 'victory' | 'defeat';

function toScoreStage(stage: MusicStage): ScoreMusicStage {
  if (stage === 'boss') return 'warfare';
  if (stage === 'siege') return 'skirmish';
  return stage;
}

export class Level1MusicRouter {
  private activeLevel: LevelId | null = null;
  private stage: ScoreMusicStage = 'pastoral';
  private paused = false;

  private synth: MusicSynth | null = null;
  private sequencer: Level1ScoreSequencer | null = null;

  private unsubscribePause: (() => void) | null = null;
  private gestureHandler: (() => void) | null = null;
  private watchedCtx: AudioContext | null = null;
  private ctxStateHandler: (() => void) | null = null;

  constructor() {
    this.ensurePauseSubscription();
  }

  private ensurePauseSubscription(): void {
    if (this.unsubscribePause) return;
    this.unsubscribePause = audioEngine.onPauseChange((paused) => {
      this.setPaused(paused);
    });
  }

  private isLevel1Active(): boolean {
    return this.activeLevel === LevelId.IronhornPass;
  }

  public setActiveLevel(levelId: LevelId): void {
    this.activeLevel = levelId;
    this.ensurePauseSubscription();

    // HARD LEVEL GATE: Only LevelId.IronhornPass is allowed to play.
    if (levelId !== LevelId.IronhornPass) {
      this.detachGestureUnlockers();
      this.detachCtxStateListener();
      this.stage = 'pastoral';
      if (this.sequencer) {
        this.sequencer.stop();
        this.sequencer.dispose();
        this.sequencer = null;
      }
      if (this.synth) {
        this.synth.stopAllImmediate();
        this.synth.dispose();
        this.synth = null;
      }
      return;
    }

    this.resetToPastoral();
    this.unlockAndStartIfLevel1();
  }

  public setStage(stage: MusicStage): void {
    const mapped = toScoreStage(stage);
    this.stage = mapped;
    if (!this.isLevel1Active()) return;

    if (!this.sequencer) {
      if (!this.paused && mapped !== 'victory' && mapped !== 'defeat') {
        this.unlockAndStartIfLevel1();
      }
      return;
    }

    this.sequencer.setStage(mapped);
    if (!this.paused && mapped !== 'victory' && mapped !== 'defeat') {
      this.sequencer.start();
    }
  }

  public resetToPastoral(): void {
    this.stage = 'pastoral';
    if (!this.isLevel1Active()) return;

    if (this.sequencer) {
      this.sequencer.setStage('pastoral');
      if (!this.paused) {
        this.sequencer.start();
      }
    } else if (!this.paused) {
      this.unlockAndStartIfLevel1();
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (this.sequencer) {
      this.sequencer.setPaused(paused);
    }
    if (paused) {
      this.synth?.stopAllImmediate();
      return;
    }
    if (this.isLevel1Active() && this.stage !== 'victory' && this.stage !== 'defeat') {
      this.unlockAndStartIfLevel1();
    }
  }

  public playCadence(kind: MusicCadenceKind): void {
    this.stage = kind;
    if (!this.isLevel1Active()) return;

    const bus = audioEngine.getMusicBus();
    if (!bus || bus.ctx.state !== 'running') {
      this.synth?.stopAllImmediate();
      return;
    }

    const seq = this.ensurePipeline(bus);
    seq.playCadence(kind);
  }

  public unlockAndStartIfLevel1(): void {
    if (!this.isLevel1Active() || this.paused) return;
    if (this.stage === 'victory' || this.stage === 'defeat') return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const bus = audioEngine.getMusicBus();
    if (!bus) {
      this.attachGestureUnlockers();
      return;
    }

    if (bus.ctx.state !== 'running') {
      this.attachCtxStateListener(bus.ctx);
      this.attachGestureUnlockers();
      return;
    }

    this.detachGestureUnlockers();
    this.detachCtxStateListener();

    const seq = this.ensurePipeline(bus);
    seq.setPaused(false);
    seq.setStage(this.stage);
    seq.start();
  }

  private ensurePipeline(bus: {
    ctx: AudioContext;
    musicBus: GainNode;
    noiseBuffer: AudioBuffer;
  }): Level1ScoreSequencer {
    if (!this.synth) {
      this.synth = new MusicSynth(bus.ctx, bus.musicBus, bus.noiseBuffer);
    }
    if (!this.sequencer) {
      this.sequencer = new Level1ScoreSequencer(bus.ctx, this.synth);
    }
    return this.sequencer;
  }

  private attachCtxStateListener(ctx: AudioContext): void {
    if (this.watchedCtx === ctx && this.ctxStateHandler) return;
    this.detachCtxStateListener();
    this.watchedCtx = ctx;
    this.ctxStateHandler = () => {
      if (ctx.state === 'running' && this.isLevel1Active()) {
        this.unlockAndStartIfLevel1();
      }
    };
    ctx.addEventListener('statechange', this.ctxStateHandler);
  }

  private detachCtxStateListener(): void {
    if (this.watchedCtx && this.ctxStateHandler) {
      this.watchedCtx.removeEventListener('statechange', this.ctxStateHandler);
    }
    this.watchedCtx = null;
    this.ctxStateHandler = null;
  }

  private attachGestureUnlockers(): void {
    if (typeof window === 'undefined' || this.gestureHandler) return;
    this.gestureHandler = () => {
      if (!this.isLevel1Active()) {
        this.detachGestureUnlockers();
        return;
      }
      const ctx = audioEngine.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx
          .resume()
          .then(() => {
            this.unlockAndStartIfLevel1();
          })
          .catch(() => {});
      } else {
        this.unlockAndStartIfLevel1();
      }
    };

    window.addEventListener('pointerdown', this.gestureHandler, { capture: true, passive: true });
    window.addEventListener('keydown', this.gestureHandler, { capture: true, passive: true });
    window.addEventListener('touchstart', this.gestureHandler, { capture: true, passive: true });
  }

  private detachGestureUnlockers(): void {
    if (typeof window === 'undefined' || !this.gestureHandler) return;
    window.removeEventListener('pointerdown', this.gestureHandler, { capture: true });
    window.removeEventListener('keydown', this.gestureHandler, { capture: true });
    window.removeEventListener('touchstart', this.gestureHandler, { capture: true });
    this.gestureHandler = null;
  }

  public dispose(): void {
    this.detachGestureUnlockers();
    this.detachCtxStateListener();
    if (this.unsubscribePause) {
      this.unsubscribePause();
      this.unsubscribePause = null;
    }
    if (this.sequencer) {
      this.sequencer.stop();
      this.sequencer.dispose();
      this.sequencer = null;
    }
    if (this.synth) {
      this.synth.stopAllImmediate();
      this.synth.dispose();
      this.synth = null;
    }
    this.activeLevel = null;
    this.stage = 'pastoral';
    this.paused = false;
  }
}

export const musicEngine = new Level1MusicRouter();
