export type SynthVoiceCategory =
  | 'mandolin'
  | 'flute'
  | 'clarinet'
  | 'violin'
  | 'warHorn'
  | 'drum'
  | 'clang';

const MAX_TOTAL_VOICES = 28;

const CATEGORY_CAPS: Record<SynthVoiceCategory, number> = {
  mandolin: 8,
  flute: 3,
  clarinet: 3,
  violin: 6,
  warHorn: 4,
  drum: 6,
  clang: 3,
};

const MIN_EXP_GAIN = 0.0001;
const SATURATION_CURVE_SAMPLES = 1024;

interface VoiceHandle {
  category: SynthVoiceCategory;
  voiceGain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  cleaned: boolean;
  cleanup: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function createSaturationCurve(drive: number): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(SATURATION_CURVE_SAMPLES * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const norm = Math.tanh(drive);
  for (let i = 0; i < SATURATION_CURVE_SAMPLES; i++) {
    const x = (i * 2) / (SATURATION_CURVE_SAMPLES - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

export class MusicSynth {
  private ctx: AudioContext | null;
  private destination: AudioNode | null;
  private noiseBuffer: AudioBuffer | null;
  private hornSaturationCurve: Float32Array<ArrayBuffer> | null;
  private disposed = false;

  private activeVoices = new Set<VoiceHandle>();
  private categoryCounts: Record<SynthVoiceCategory, number> = {
    mandolin: 0,
    flute: 0,
    clarinet: 0,
    violin: 0,
    warHorn: 0,
    drum: 0,
    clang: 0,
  };

  constructor(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer) {
    this.ctx = ctx;
    this.destination = destination;
    this.noiseBuffer = noiseBuffer;
    this.hornSaturationCurve = createSaturationCurve(1.85);
  }

  public playMandolin(
    time: number,
    freq: number,
    duration: number,
    gain: number,
    pan = 0,
    tremolo = false,
  ): void {
    const setup = this.prepareNote('mandolin', time, freq, duration, gain, pan);
    if (!setup) return;

    const { ctx, startTime, safeFreq, safeDur, safeGain, safePan, nyquist } = setup;
    const voice = this.allocateVoice('mandolin', safePan);
    if (!voice) return;

    const { voiceGain, panner, sources, nodes } = voice;

    if (!tremolo || safeDur < 0.14) {
      const lastOsc = this.scheduleMandolinPluck(
        ctx,
        panner,
        sources,
        nodes,
        startTime,
        safeFreq,
        safeDur,
        safeGain,
        nyquist,
      );
      this.finalizeVoice(voice, voiceGain, lastOsc);
      return;
    }

    // Rapid alternating down-up tremolo plucks across duration (capped to bound node count).
    const step = 0.075;
    const maxPlucks = 12;
    const count = clamp(Math.floor(safeDur / step), 2, maxPlucks);
    const actualStep = safeDur / count;
    let lastOsc: AudioScheduledSourceNode | null = null;

    for (let i = 0; i < count; i++) {
      const pluckTime = startTime + i * actualStep;
      const isLast = i === count - 1;
      const pluckDur = isLast ? Math.max(0.14, actualStep * 2.2) : Math.max(0.085, actualStep * 1.45);
      const velocityScale = i % 2 === 0 ? 1.0 : 0.84;
      const phraseTaper = isLast ? 0.9 : 1.0 - (i / count) * 0.12;
      lastOsc = this.scheduleMandolinPluck(
        ctx,
        panner,
        sources,
        nodes,
        pluckTime,
        safeFreq,
        pluckDur,
        safeGain * velocityScale * phraseTaper,
        nyquist,
      );
    }

    if (lastOsc) {
      this.finalizeVoice(voice, voiceGain, lastOsc);
    } else {
      voice.cleanup();
    }
  }

  private scheduleMandolinPluck(
    ctx: AudioContext,
    dest: AudioNode,
    sources: AudioScheduledSourceNode[],
    nodes: AudioNode[],
    startTime: number,
    freq: number,
    dur: number,
    gain: number,
    nyquist: number,
  ): OscillatorNode {
    const oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(freq, startTime);
    oscA.detune.setValueAtTime(-5, startTime);

    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.setValueAtTime(freq, startTime);
    oscB.detune.setValueAtTime(6, startTime);

    const oscAGain = ctx.createGain();
    oscAGain.gain.setValueAtTime(0.68, startTime);

    const oscBGain = ctx.createGain();
    oscBGain.gain.setValueAtTime(0.32, startTime);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(2.4, startTime);
    const brightStart = clamp(freq * 5.4, 900, nyquist * 0.78);
    const warmEnd = clamp(freq * 1.4, 320, nyquist * 0.55);
    filter.frequency.setValueAtTime(brightStart, startTime);
    filter.frequency.exponentialRampToValueAtTime(
      warmEnd,
      startTime + Math.min(0.16, dur * 0.52),
    );

    const bodyFormant = ctx.createBiquadFilter();
    bodyFormant.type = 'bandpass';
    bodyFormant.frequency.setValueAtTime(clamp(freq * 1.65, 420, 1450), startTime);
    bodyFormant.Q.setValueAtTime(1.45, startTime);

    const lpSumGain = ctx.createGain();
    lpSumGain.gain.setValueAtTime(0.78, startTime);
    const bodySumGain = ctx.createGain();
    bodySumGain.gain.setValueAtTime(0.28, startTime);

    const env = ctx.createGain();
    const peak = clamp(gain * 0.46, MIN_EXP_GAIN, 0.9);
    const attackEnd = startTime + 0.006;
    const midDecayTime = Math.max(attackEnd + 0.008, startTime + Math.min(0.08, dur * 0.35));
    const stopTime = startTime + dur + 0.025;

    env.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    env.gain.linearRampToValueAtTime(peak, attackEnd);
    env.gain.exponentialRampToValueAtTime(Math.max(MIN_EXP_GAIN, peak * 0.36), midDecayTime);
    env.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + dur);

    if (dur >= 0.22) {
      this.attachPitchVibrato(
        ctx,
        sources,
        nodes,
        startTime,
        stopTime,
        4.8,
        Math.min(0.095, dur * 0.35),
        [
          { param: oscA.frequency, depthHz: freq * 0.0026 },
          { param: oscB.frequency, depthHz: freq * 0.0026 },
        ],
      );
    }

    oscA.connect(oscAGain);
    oscB.connect(oscBGain);
    oscAGain.connect(filter);
    oscBGain.connect(filter);
    oscAGain.connect(bodyFormant);
    oscBGain.connect(bodyFormant);
    filter.connect(lpSumGain);
    bodyFormant.connect(bodySumGain);
    lpSumGain.connect(env);
    bodySumGain.connect(env);
    env.connect(dest);

    if (this.noiseBuffer) {
      const pluckDecay = Math.max(0.014, Math.min(0.028, dur * 0.45));
      this.scheduleAttackTransient(
        ctx,
        dest,
        sources,
        nodes,
        startTime,
        0.005,
        pluckDecay,
        clamp(freq * 3.1, 1400, Math.min(4400, nyquist * 0.75)),
        2.2,
        clamp(gain * 0.14, MIN_EXP_GAIN, 0.22),
      );
    }

    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(stopTime);
    oscB.stop(stopTime);

    sources.push(oscA, oscB);
    nodes.push(
      oscA,
      oscB,
      oscAGain,
      oscBGain,
      filter,
      bodyFormant,
      lpSumGain,
      bodySumGain,
      env,
    );
    return oscA;
  }

  public playWoodFlute(
    time: number,
    freq: number,
    duration: number,
    gain: number,
    pan = 0,
  ): void {
    const setup = this.prepareNote('flute', time, freq, duration, gain, pan);
    if (!setup || !this.noiseBuffer) return;

    const { ctx, startTime, safeFreq, safeDur, safeGain, safePan, nyquist } = setup;
    const voice = this.allocateVoice('flute', safePan);
    if (!voice) return;

    const { voiceGain, panner, sources, nodes } = voice;
    const attack = Math.max(0.006, Math.min(0.038, safeDur * 0.22));
    const release = Math.min(0.12, safeDur * 0.28);
    const stopTime = startTime + safeDur + 0.03;

    // Fundamental sine + soft 2nd harmonic
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(safeFreq, startTime);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(clamp(safeFreq * 2, 40, nyquist), startTime);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.84, startTime);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.16, startTime);

    // Subtle vibrato LFO that blooms after the attack
    this.attachPitchVibrato(
      ctx,
      sources,
      nodes,
      startTime,
      stopTime,
      5.2,
      Math.min(0.09, safeDur * 0.35),
      [
        { param: osc1.frequency, depthHz: safeFreq * 0.0055 },
        { param: osc2.frequency, depthHz: safeFreq * 0.011 },
      ],
    );

    // Warm resonant low-pass + woody air-column band-pass formant
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(clamp(safeFreq * 3.6, 1100, nyquist * 0.75), startTime);
    bodyFilter.Q.setValueAtTime(1.25, startTime);

    const airFormant = ctx.createBiquadFilter();
    airFormant.type = 'bandpass';
    airFormant.frequency.setValueAtTime(clamp(safeFreq * 1.8, 650, 2800), startTime);
    airFormant.Q.setValueAtTime(1.8, startTime);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.76, startTime);
    const formantGain = ctx.createGain();
    formantGain.gain.setValueAtTime(0.24, startTime);

    const toneEnv = ctx.createGain();
    const peak = clamp(safeGain * 0.42, MIN_EXP_GAIN, 0.85);
    toneEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    toneEnv.gain.linearRampToValueAtTime(peak, startTime + attack);
    const sustainEnd = Math.max(startTime + attack + 0.005, startTime + safeDur - release);
    toneEnv.gain.linearRampToValueAtTime(peak * 0.92, sustainEnd);
    toneEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + safeDur);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(bodyFilter);
    g2.connect(bodyFilter);
    g1.connect(airFormant);
    g2.connect(airFormant);
    bodyFilter.connect(bodyGain);
    airFormant.connect(formantGain);
    bodyGain.connect(toneEnv);
    formantGain.connect(toneEnv);
    toneEnv.connect(panner);

    // Filtered breath-noise attack chiff (attack >= 5ms)
    const breathAttack = Math.max(0.005, Math.min(0.008, safeDur * 0.2));
    const breathDur = Math.max(breathAttack + 0.008, Math.min(0.068, safeDur * 0.45));
    this.scheduleAttackTransient(
      ctx,
      panner,
      sources,
      nodes,
      startTime,
      breathAttack,
      breathDur,
      clamp(safeFreq * 1.9, 650, Math.min(4200, nyquist * 0.75)),
      2.8,
      clamp(safeGain * 0.11, MIN_EXP_GAIN, 0.2),
    );

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(stopTime);
    osc2.stop(stopTime);

    sources.push(osc1, osc2);
    nodes.push(
      osc1,
      osc2,
      g1,
      g2,
      bodyFilter,
      airFormant,
      bodyGain,
      formantGain,
      toneEnv,
    );

    this.finalizeVoice(voice, voiceGain, osc1);
  }

  public playClarinet(
    time: number,
    freq: number,
    duration: number,
    gain: number,
    pan = 0,
  ): void {
    const setup = this.prepareNote('clarinet', time, freq, duration, gain, pan);
    if (!setup) return;

    const { ctx, startTime, safeFreq, safeDur, safeGain, safePan, nyquist } = setup;
    const voice = this.allocateVoice('clarinet', safePan);
    if (!voice) return;

    const { voiceGain, panner, sources, nodes } = voice;
    const attack = Math.max(0.006, Math.min(0.028, safeDur * 0.2));
    const release = Math.min(0.07, safeDur * 0.25);
    const stopTime = startTime + safeDur + 0.03;

    // Odd-harmonic focused square + warm triangle blend
    const sqOsc = ctx.createOscillator();
    sqOsc.type = 'square';
    sqOsc.frequency.setValueAtTime(safeFreq, startTime);

    const triOsc = ctx.createOscillator();
    triOsc.type = 'triangle';
    triOsc.frequency.setValueAtTime(safeFreq, startTime);
    triOsc.detune.setValueAtTime(2.5, startTime);

    const sqGain = ctx.createGain();
    sqGain.gain.setValueAtTime(0.36, startTime);

    const triGain = ctx.createGain();
    triGain.gain.setValueAtTime(0.64, startTime);

    // Gentle woodwind pitch vibrato blooming after attack
    if (safeDur >= 0.16) {
      this.attachPitchVibrato(
        ctx,
        sources,
        nodes,
        startTime,
        stopTime,
        4.9,
        Math.min(0.11, safeDur * 0.38),
        [
          { param: sqOsc.frequency, depthHz: safeFreq * 0.0038 },
          { param: triOsc.frequency, depthHz: safeFreq * 0.0038 },
        ],
      );
    }

    // Resonant bandpass/low-pass reed formant shaping
    const bpFilter = ctx.createBiquadFilter();
    bpFilter.type = 'bandpass';
    bpFilter.frequency.setValueAtTime(clamp(safeFreq * 1.9, 440, 2100), startTime);
    bpFilter.Q.setValueAtTime(0.75, startTime);

    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.Q.setValueAtTime(1.35, startTime);
    lpFilter.frequency.setValueAtTime(clamp(safeFreq * 3.2, 850, nyquist * 0.7), startTime);
    lpFilter.frequency.exponentialRampToValueAtTime(
      clamp(safeFreq * 2.1, 600, nyquist * 0.55),
      startTime + safeDur,
    );

    const env = ctx.createGain();
    const peak = clamp(safeGain * 0.44, MIN_EXP_GAIN, 0.85);
    env.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + attack);
    const sustainEnd = Math.max(startTime + attack + 0.005, startTime + safeDur - release);
    env.gain.linearRampToValueAtTime(peak * 0.9, sustainEnd);
    env.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + safeDur);

    sqOsc.connect(sqGain);
    triOsc.connect(triGain);
    sqGain.connect(bpFilter);
    triGain.connect(bpFilter);
    bpFilter.connect(lpFilter);
    lpFilter.connect(env);
    env.connect(panner);

    // Subtle filtered-noise breath/reed attack transient
    if (this.noiseBuffer) {
      const reedAttack = Math.max(0.005, Math.min(0.007, safeDur * 0.18));
      const reedDecay = Math.max(reedAttack + 0.008, Math.min(0.048, safeDur * 0.35));
      this.scheduleAttackTransient(
        ctx,
        panner,
        sources,
        nodes,
        startTime,
        reedAttack,
        reedDecay,
        clamp(safeFreq * 2.4, 850, Math.min(3400, nyquist * 0.7)),
        2.3,
        clamp(safeGain * 0.09, MIN_EXP_GAIN, 0.16),
      );
    }

    sqOsc.start(startTime);
    triOsc.start(startTime);
    sqOsc.stop(stopTime);
    triOsc.stop(stopTime);

    sources.push(sqOsc, triOsc);
    nodes.push(sqOsc, triOsc, sqGain, triGain, bpFilter, lpFilter, env);

    this.finalizeVoice(voice, voiceGain, sqOsc);
  }

  public playViolin(
    time: number,
    freq: number,
    duration: number,
    gain: number,
    mode: 'legato' | 'spiccato',
    pan = 0,
  ): void {
    const setup = this.prepareNote('violin', time, freq, duration, gain, pan);
    if (!setup) return;

    const { ctx, startTime, safeFreq, safeDur, safeGain, safePan, nyquist } = setup;
    const voice = this.allocateVoice('violin', safePan);
    if (!voice) return;

    const { voiceGain, panner, sources, nodes } = voice;
    const isLegato = mode === 'legato';
    const effectiveDur = isLegato ? safeDur : Math.min(safeDur, 0.21);
    const stopTime = startTime + effectiveDur + 0.03;

    // Detuned sawtooth/triangle ensemble
    const sawLeft = ctx.createOscillator();
    sawLeft.type = 'sawtooth';
    sawLeft.frequency.setValueAtTime(safeFreq, startTime);
    sawLeft.detune.setValueAtTime(-7, startTime);

    const sawRight = ctx.createOscillator();
    sawRight.type = 'sawtooth';
    sawRight.frequency.setValueAtTime(safeFreq, startTime);
    sawRight.detune.setValueAtTime(7, startTime);

    const triCore = ctx.createOscillator();
    triCore.type = 'triangle';
    triCore.frequency.setValueAtTime(safeFreq, startTime);

    const sawLGain = ctx.createGain();
    sawLGain.gain.setValueAtTime(0.27, startTime);
    const sawRGain = ctx.createGain();
    sawRGain.gain.setValueAtTime(0.27, startTime);
    const triGain = ctx.createGain();
    triGain.gain.setValueAtTime(0.46, startTime);

    // Subtle bowed vibrato on sustained legato notes
    if (isLegato && effectiveDur >= 0.16) {
      this.attachPitchVibrato(
        ctx,
        sources,
        nodes,
        startTime,
        stopTime,
        5.4,
        Math.min(0.14, effectiveDur * 0.4),
        [
          { param: sawLeft.frequency, depthHz: safeFreq * 0.0045 },
          { param: sawRight.frequency, depthHz: safeFreq * 0.0045 },
          { param: triCore.frequency, depthHz: safeFreq * 0.0045 },
        ],
      );
    }

    // Formant-shaped filtering: woody body peak + resonant formant bandpass + warm bow low-pass
    const bodyPeak = ctx.createBiquadFilter();
    bodyPeak.type = 'peaking';
    bodyPeak.frequency.setValueAtTime(480, startTime);
    bodyPeak.Q.setValueAtTime(1.5, startTime);
    bodyPeak.gain.setValueAtTime(3.2, startTime);

    const formantBp = ctx.createBiquadFilter();
    formantBp.type = 'bandpass';
    formantBp.frequency.setValueAtTime(clamp(safeFreq * 1.7, 460, 1650), startTime);
    formantBp.Q.setValueAtTime(1.6, startTime);

    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.Q.setValueAtTime(isLegato ? 1.15 : 1.45, startTime);

    const lpPathGain = ctx.createGain();
    lpPathGain.gain.setValueAtTime(0.76, startTime);
    const bpPathGain = ctx.createGain();
    bpPathGain.gain.setValueAtTime(0.26, startTime);

    const env = ctx.createGain();
    const peak = clamp(safeGain * (isLegato ? 0.36 : 0.44), MIN_EXP_GAIN, 0.85);
    env.gain.setValueAtTime(MIN_EXP_GAIN, startTime);

    if (isLegato) {
      const attack = Math.max(0.006, Math.min(0.13, effectiveDur * 0.35));
      const release = Math.min(0.15, effectiveDur * 0.3);
      const sustainEnd = Math.max(startTime + attack + 0.005, startTime + effectiveDur - release);

      lpFilter.frequency.setValueAtTime(clamp(safeFreq * 2.1, 720, nyquist * 0.68), startTime);
      lpFilter.frequency.linearRampToValueAtTime(
        clamp(safeFreq * 3.6, 1100, nyquist * 0.78),
        startTime + attack,
      );
      lpFilter.frequency.exponentialRampToValueAtTime(
        clamp(safeFreq * 2.2, 740, nyquist * 0.68),
        startTime + effectiveDur,
      );

      env.gain.linearRampToValueAtTime(peak, startTime + attack);
      env.gain.linearRampToValueAtTime(peak * 0.88, sustainEnd);
      env.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + effectiveDur);
    } else {
      const attack = 0.007;
      lpFilter.frequency.setValueAtTime(clamp(safeFreq * 4.5, 1300, nyquist * 0.8), startTime);
      lpFilter.frequency.exponentialRampToValueAtTime(
        clamp(safeFreq * 1.75, 620, nyquist * 0.58),
        startTime + effectiveDur,
      );

      env.gain.linearRampToValueAtTime(peak, startTime + attack);
      env.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + effectiveDur);
    }

    sawLeft.connect(sawLGain);
    sawRight.connect(sawRGain);
    triCore.connect(triGain);
    sawLGain.connect(bodyPeak);
    sawRGain.connect(bodyPeak);
    triGain.connect(bodyPeak);
    bodyPeak.connect(lpFilter);
    bodyPeak.connect(formantBp);
    lpFilter.connect(lpPathGain);
    formantBp.connect(bpPathGain);
    lpPathGain.connect(env);
    bpPathGain.connect(env);
    env.connect(panner);

    // Soft bow rosin transient
    if (this.noiseBuffer) {
      const rosinAttack = isLegato
        ? Math.max(0.006, Math.min(0.032, effectiveDur * 0.22))
        : 0.005;
      const rosinDecay = isLegato
        ? Math.max(rosinAttack + 0.015, Math.min(0.13, effectiveDur * 0.45))
        : Math.max(0.018, Math.min(0.044, effectiveDur * 0.35));
      this.scheduleAttackTransient(
        ctx,
        panner,
        sources,
        nodes,
        startTime,
        rosinAttack,
        rosinDecay,
        clamp(safeFreq * 2.7, 1200, Math.min(3800, nyquist * 0.75)),
        2.1,
        clamp(safeGain * (isLegato ? 0.065 : 0.095), MIN_EXP_GAIN, isLegato ? 0.13 : 0.16),
      );
    }

    sawLeft.start(startTime);
    sawRight.start(startTime);
    triCore.start(startTime);
    sawLeft.stop(stopTime);
    sawRight.stop(stopTime);
    triCore.stop(stopTime);

    sources.push(sawLeft, sawRight, triCore);
    nodes.push(
      sawLeft,
      sawRight,
      triCore,
      sawLGain,
      sawRGain,
      triGain,
      bodyPeak,
      formantBp,
      lpFilter,
      lpPathGain,
      bpPathGain,
      env,
    );

    this.finalizeVoice(voice, voiceGain, sawLeft);
  }

  public playWarHorn(
    time: number,
    freq: number,
    duration: number,
    gain: number,
    pan = 0,
  ): void {
    const setup = this.prepareNote('warHorn', time, freq, duration, gain, pan);
    if (!setup || !this.hornSaturationCurve) return;

    const { ctx, startTime, safeFreq, safeDur, safeGain, safePan, nyquist } = setup;
    const voice = this.allocateVoice('warHorn', safePan);
    if (!voice) return;

    const { voiceGain, panner, sources, nodes } = voice;
    const attack = Math.max(0.006, Math.min(0.14, safeDur * 0.28));
    const release = Math.min(0.24, safeDur * 0.32);
    const stopTime = startTime + safeDur + 0.04;

    // Wide-panned detuned sawtooth stacks + deep sub support
    const detunes = [-12, 0, 12];
    const spreadPans = [-0.45, 0, 0.45];
    const mixSum = ctx.createGain();
    mixSum.gain.setValueAtTime(1.0, startTime);

    let primaryOsc: OscillatorNode | null = null;

    for (let i = 0; i < detunes.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(safeFreq, startTime);
      osc.detune.setValueAtTime(detunes[i], startTime);

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(i === 1 ? 0.36 : 0.28, startTime);

      const widthPan = ctx.createStereoPanner();
      widthPan.pan.setValueAtTime(clamp(safePan * 0.4 + spreadPans[i], -1, 1), startTime);

      osc.connect(oscGain);
      oscGain.connect(widthPan);
      widthPan.connect(mixSum);

      osc.start(startTime);
      osc.stop(stopTime);

      sources.push(osc);
      nodes.push(osc, oscGain, widthPan);
      if (!primaryOsc) primaryOsc = osc;
    }

    // Sub-octave weight
    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(Math.max(28, safeFreq * 0.5), startTime);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.32, startTime);
    subOsc.connect(subGain);
    subGain.connect(mixSum);
    subOsc.start(startTime);
    subOsc.stop(stopTime);
    sources.push(subOsc);
    nodes.push(subOsc, subGain);

    // Sweeping low-pass brass flare
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.9, startTime);
    const lowCut = clamp(safeFreq * 1.4, 140, nyquist * 0.5);
    const flareCut = clamp(safeFreq * 5.2, 460, Math.min(2800, nyquist * 0.8));
    const tailCut = clamp(safeFreq * 2.1, 220, nyquist * 0.6);

    filter.frequency.setValueAtTime(lowCut, startTime);
    filter.frequency.exponentialRampToValueAtTime(flareCut, startTime + Math.min(0.24, safeDur * 0.42));
    filter.frequency.exponentialRampToValueAtTime(tailCut, startTime + safeDur);

    // Subtle precomputed WaveShaper saturation
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.hornSaturationCurve;
    shaper.oversample = 'none';

    const env = ctx.createGain();
    const peak = clamp(safeGain * 0.46, MIN_EXP_GAIN, 0.85);
    env.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + attack);
    const sustainEnd = Math.max(startTime + attack + 0.005, startTime + safeDur - release);
    env.gain.linearRampToValueAtTime(peak * 0.9, sustainEnd);
    env.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + safeDur);

    // Route through panner (sub + mix already widened, panner centers overall image)
    mixSum.connect(filter);
    filter.connect(shaper);
    shaper.connect(env);
    env.connect(panner);

    nodes.push(mixSum, filter, shaper, env);

    if (primaryOsc) {
      this.finalizeVoice(voice, voiceGain, primaryOsc);
    } else {
      voice.cleanup();
    }
  }

  public playDrum(
    time: number,
    kind: 'hand' | 'war' | 'tom',
    gain: number,
    pan = 0,
  ): void {
    const durMap: Record<'hand' | 'war' | 'tom', number> = {
      hand: 0.14,
      war: 0.48,
      tom: 0.3,
    };
    const setup = this.prepareNote('drum', time, 120, durMap[kind], gain, pan);
    if (!setup || !this.noiseBuffer) return;

    const { ctx, startTime, safeGain, safePan } = setup;
    const voice = this.allocateVoice('drum', safePan);
    if (!voice) return;

    const { voiceGain, panner, sources, nodes } = voice;

    if (kind === 'war') {
      const bodyOsc = ctx.createOscillator();
      bodyOsc.type = 'sine';
      bodyOsc.frequency.setValueAtTime(120, startTime);
      bodyOsc.frequency.exponentialRampToValueAtTime(38, startTime + 0.24);

      const bodyEnv = ctx.createGain();
      const bodyPeak = clamp(safeGain * 0.85, MIN_EXP_GAIN, 1.0);
      bodyEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
      bodyEnv.gain.linearRampToValueAtTime(bodyPeak, startTime + 0.005);
      bodyEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + 0.46);

      bodyOsc.connect(bodyEnv);
      bodyEnv.connect(panner);

      const noiseSrc = this.createNoiseSource(ctx, startTime, 0.12);
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.setValueAtTime(920, startTime);
      noiseFilter.frequency.exponentialRampToValueAtTime(210, startTime + 0.09);
      noiseFilter.Q.setValueAtTime(1.1, startTime);

      const noiseEnv = ctx.createGain();
      noiseEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
      noiseEnv.gain.linearRampToValueAtTime(clamp(safeGain * 0.42, MIN_EXP_GAIN, 0.65), startTime + 0.005);
      noiseEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + 0.095);

      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseEnv);
      noiseEnv.connect(panner);

      const stopTime = startTime + 0.49;
      bodyOsc.start(startTime);
      bodyOsc.stop(stopTime);

      sources.push(bodyOsc, noiseSrc);
      nodes.push(bodyOsc, bodyEnv, noiseSrc, noiseFilter, noiseEnv);
      this.finalizeVoice(voice, voiceGain, bodyOsc);
      return;
    }

    if (kind === 'hand') {
      const bodyOsc = ctx.createOscillator();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(295, startTime);
      bodyOsc.frequency.exponentialRampToValueAtTime(165, startTime + 0.065);

      const bodyEnv = ctx.createGain();
      const bodyPeak = clamp(safeGain * 0.48, MIN_EXP_GAIN, 0.85);
      bodyEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
      bodyEnv.gain.linearRampToValueAtTime(bodyPeak, startTime + 0.005);
      bodyEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + 0.12);

      const dampFilter = ctx.createBiquadFilter();
      dampFilter.type = 'lowpass';
      dampFilter.frequency.setValueAtTime(1150, startTime);
      dampFilter.Q.setValueAtTime(0.9, startTime);

      bodyOsc.connect(dampFilter);
      dampFilter.connect(bodyEnv);
      bodyEnv.connect(panner);

      const slapSrc = this.createNoiseSource(ctx, startTime, 0.055);
      const slapFilter = ctx.createBiquadFilter();
      slapFilter.type = 'bandpass';
      slapFilter.frequency.setValueAtTime(1850, startTime);
      slapFilter.Q.setValueAtTime(1.8, startTime);

      const slapEnv = ctx.createGain();
      slapEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
      slapEnv.gain.linearRampToValueAtTime(clamp(safeGain * 0.34, MIN_EXP_GAIN, 0.55), startTime + 0.005);
      slapEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + 0.042);

      slapSrc.connect(slapFilter);
      slapFilter.connect(slapEnv);
      slapEnv.connect(panner);

      const stopTime = startTime + 0.15;
      bodyOsc.start(startTime);
      bodyOsc.stop(stopTime);

      sources.push(bodyOsc, slapSrc);
      nodes.push(bodyOsc, dampFilter, bodyEnv, slapSrc, slapFilter, slapEnv);
      this.finalizeVoice(voice, voiceGain, bodyOsc);
      return;
    }

    // kind === 'tom'
    const tomOsc = ctx.createOscillator();
    tomOsc.type = 'sine';
    tomOsc.frequency.setValueAtTime(168, startTime);
    tomOsc.frequency.exponentialRampToValueAtTime(78, startTime + 0.15);

    const tomEnv = ctx.createGain();
    const tomPeak = clamp(safeGain * 0.68, MIN_EXP_GAIN, 0.95);
    tomEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    tomEnv.gain.linearRampToValueAtTime(tomPeak, startTime + 0.005);
    tomEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + 0.28);

    tomOsc.connect(tomEnv);
    tomEnv.connect(panner);

    const stickSrc = this.createNoiseSource(ctx, startTime, 0.075);
    const stickFilter = ctx.createBiquadFilter();
    stickFilter.type = 'bandpass';
    stickFilter.frequency.setValueAtTime(840, startTime);
    stickFilter.Q.setValueAtTime(1.4, startTime);

    const stickEnv = ctx.createGain();
    stickEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    stickEnv.gain.linearRampToValueAtTime(clamp(safeGain * 0.32, MIN_EXP_GAIN, 0.5), startTime + 0.005);
    stickEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + 0.055);

    stickSrc.connect(stickFilter);
    stickFilter.connect(stickEnv);
    stickEnv.connect(panner);

    const stopTime = startTime + 0.31;
    tomOsc.start(startTime);
    tomOsc.stop(stopTime);

    sources.push(tomOsc, stickSrc);
    nodes.push(tomOsc, tomEnv, stickSrc, stickFilter, stickEnv);
    this.finalizeVoice(voice, voiceGain, tomOsc);
  }

  public playMetallicClang(time: number, gain: number, pan = 0): void {
    const setup = this.prepareNote('clang', time, 420, 0.44, gain, pan);
    if (!setup || !this.noiseBuffer) return;

    const { ctx, startTime, safeGain, safePan, nyquist } = setup;
    const voice = this.allocateVoice('clang', safePan);
    if (!voice) return;

    const { voiceGain, panner, sources, nodes } = voice;
    const base = 360 + Math.random() * 55;
    const stopTime = startTime + 0.45;

    // Bandpass-shaped bus for metallic partials
    const metalBus = ctx.createBiquadFilter();
    metalBus.type = 'bandpass';
    metalBus.frequency.setValueAtTime(clamp(base * 4.4, 900, nyquist * 0.75), startTime);
    metalBus.Q.setValueAtTime(0.85, startTime);

    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.setValueAtTime(280, startTime);

    metalBus.connect(hpFilter);
    hpFilter.connect(panner);
    nodes.push(metalBus, hpFilter);

    // Inharmonic FM pairs
    const ratios = [1.0, 1.47, 2.09, 2.86];
    const decays = [0.42, 0.34, 0.27, 0.2];
    const weights = [0.34, 0.28, 0.22, 0.16];
    let primaryCarrier: OscillatorNode | null = null;

    for (let i = 0; i < ratios.length; i++) {
      const carrierFreq = clamp(base * ratios[i], 60, nyquist * 0.8);
      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(carrierFreq, startTime);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(clamp(carrierFreq * 1.414, 80, nyquist * 0.8), startTime);

      const modGain = ctx.createGain();
      const modIndex = carrierFreq * 0.85;
      modGain.gain.setValueAtTime(modIndex, startTime);
      modGain.gain.exponentialRampToValueAtTime(1.0, startTime + 0.09);

      const partialEnv = ctx.createGain();
      const partialPeak = clamp(safeGain * weights[i] * 0.65, MIN_EXP_GAIN, 0.65);
      partialEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
      partialEnv.gain.linearRampToValueAtTime(partialPeak, startTime + 0.005);
      partialEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + decays[i]);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(partialEnv);
      partialEnv.connect(metalBus);

      carrier.start(startTime);
      mod.start(startTime);
      carrier.stop(stopTime);
      mod.stop(stopTime);

      sources.push(carrier, mod);
      nodes.push(carrier, mod, modGain, partialEnv);
      if (!primaryCarrier) primaryCarrier = carrier;
    }

    // Crisp metallic strike transient from shared noiseBuffer
    const strikeSrc = this.createNoiseSource(ctx, startTime, 0.06);
    const strikeFilter = ctx.createBiquadFilter();
    strikeFilter.type = 'bandpass';
    strikeFilter.frequency.setValueAtTime(3400, startTime);
    strikeFilter.Q.setValueAtTime(1.5, startTime);

    const strikeEnv = ctx.createGain();
    strikeEnv.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    strikeEnv.gain.linearRampToValueAtTime(clamp(safeGain * 0.38, MIN_EXP_GAIN, 0.55), startTime + 0.005);
    strikeEnv.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + 0.048);

    strikeSrc.connect(strikeFilter);
    strikeFilter.connect(strikeEnv);
    strikeEnv.connect(panner);

    sources.push(strikeSrc);
    nodes.push(strikeSrc, strikeFilter, strikeEnv);

    if (primaryCarrier) {
      this.finalizeVoice(voice, voiceGain, primaryCarrier);
    } else {
      voice.cleanup();
    }
  }

  public stopAllImmediate(): void {
    if (!this.ctx) {
      this.activeVoices.clear();
      this.resetCategoryCounts();
      return;
    }

    const now = this.ctx.currentTime;
    const rampEnd = now + 0.018;
    const stopAt = now + 0.022;
    const snapshot = Array.from(this.activeVoices);

    this.activeVoices.clear();
    this.resetCategoryCounts();

    for (const voice of snapshot) {
      this.fadeOutAndCleanupVoice(voice, now, rampEnd, stopAt);
    }
  }

  public dispose(): void {
    this.stopAllImmediate();
    this.disposed = true;
    this.ctx = null;
    this.destination = null;
    this.noiseBuffer = null;
    this.hornSaturationCurve = null;
  }

  private resetCategoryCounts(): void {
    this.categoryCounts.mandolin = 0;
    this.categoryCounts.flute = 0;
    this.categoryCounts.clarinet = 0;
    this.categoryCounts.violin = 0;
    this.categoryCounts.warHorn = 0;
    this.categoryCounts.drum = 0;
    this.categoryCounts.clang = 0;
  }

  private prepareNote(
    _category: SynthVoiceCategory,
    time: number,
    freq: number,
    duration: number,
    gain: number,
    pan: number,
  ): {
    ctx: AudioContext;
    startTime: number;
    safeFreq: number;
    safeDur: number;
    safeGain: number;
    safePan: number;
    nyquist: number;
  } | null {
    if (this.disposed || !this.ctx || !this.destination) return null;
    if (!Number.isFinite(time) || !Number.isFinite(freq) || !Number.isFinite(duration) || !Number.isFinite(gain)) {
      return null;
    }
    if (gain <= MIN_EXP_GAIN) return null;

    const ctx = this.ctx;
    const nyquist = ctx.sampleRate * 0.45;
    const startTime = Math.max(ctx.currentTime, time);
    const safeFreq = clamp(freq, 24, nyquist);
    const safeDur = clamp(duration, 0.025, 16);
    const safeGain = clamp(gain, 0, 1.5);
    const safePan = Number.isFinite(pan) ? clamp(pan, -1, 1) : 0;

    return { ctx, startTime, safeFreq, safeDur, safeGain, safePan, nyquist };
  }

  private attachPitchVibrato(
    ctx: AudioContext,
    sources: AudioScheduledSourceNode[],
    nodes: AudioNode[],
    startTime: number,
    stopTime: number,
    rateHz: number,
    bloomSec: number,
    targets: readonly { param: AudioParam; depthHz: number }[],
  ): void {
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(rateHz, startTime);

    const bloomEnd = startTime + Math.max(0.008, bloomSec);
    for (const { param, depthHz } of targets) {
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
      lfoGain.gain.linearRampToValueAtTime(depthHz, bloomEnd);
      lfo.connect(lfoGain);
      lfoGain.connect(param);
      nodes.push(lfoGain);
    }

    lfo.start(startTime);
    lfo.stop(stopTime);
    sources.push(lfo);
    nodes.push(lfo);
  }

  private scheduleAttackTransient(
    ctx: AudioContext,
    dest: AudioNode,
    sources: AudioScheduledSourceNode[],
    nodes: AudioNode[],
    startTime: number,
    attackSec: number,
    decaySec: number,
    centerFreq: number,
    q: number,
    peakGain: number,
  ): void {
    const safeAttack = Math.max(0.005, attackSec);
    const safeDecay = Math.max(safeAttack + 0.008, decaySec);
    const noiseSrc = this.createNoiseSource(ctx, startTime, safeDecay + 0.008);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const env = ctx.createGain();
    env.gain.setValueAtTime(MIN_EXP_GAIN, startTime);
    env.gain.linearRampToValueAtTime(Math.max(MIN_EXP_GAIN, peakGain), startTime + safeAttack);
    env.gain.exponentialRampToValueAtTime(MIN_EXP_GAIN, startTime + safeDecay);

    noiseSrc.connect(filter);
    filter.connect(env);
    env.connect(dest);

    sources.push(noiseSrc);
    nodes.push(noiseSrc, filter, env);
  }

  private createNoiseSource(
    ctx: AudioContext,
    startTime: number,
    duration: number,
  ): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const bufDur = Math.max(0.05, this.noiseBuffer ? this.noiseBuffer.duration : 1);
    const offset = (Math.random() * bufDur) % bufDur;
    src.start(startTime, offset);
    src.stop(startTime + duration + 0.01);
    return src;
  }

  private allocateVoice(
    category: SynthVoiceCategory,
    pan: number,
  ): {
    voiceGain: GainNode;
    panner: StereoPannerNode;
    sources: AudioScheduledSourceNode[];
    nodes: AudioNode[];
    cleanup: () => void;
  } | null {
    if (!this.ctx || !this.destination) return null;

    // Enforce per-category cap by stealing the oldest voice in that category.
    if (this.categoryCounts[category] >= CATEGORY_CAPS[category]) {
      this.stealOldestVoice(category);
    }

    // Enforce global polyphony cap across all instruments.
    if (this.activeVoices.size >= MAX_TOTAL_VOICES) {
      this.stealOldestVoice(null);
    }

    if (
      this.categoryCounts[category] >= CATEGORY_CAPS[category] ||
      this.activeVoices.size >= MAX_TOTAL_VOICES
    ) {
      return null;
    }

    const ctx = this.ctx;
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, ctx.currentTime);

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(1.0, ctx.currentTime);

    panner.connect(voiceGain);
    voiceGain.connect(this.destination);

    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [panner, voiceGain];

    const handle: VoiceHandle = {
      category,
      voiceGain,
      sources,
      nodes,
      cleaned: false,
      cleanup: () => {
        if (handle.cleaned) return;
        handle.cleaned = true;
        if (this.activeVoices.delete(handle)) {
          this.categoryCounts[category] = Math.max(0, this.categoryCounts[category] - 1);
        }
        for (const n of handle.nodes) {
          try {
            n.disconnect();
          } catch {
            // Ignore already disconnected node
          }
        }
      },
    };

    this.activeVoices.add(handle);
    this.categoryCounts[category]++;

    return {
      voiceGain,
      panner,
      sources,
      nodes,
      cleanup: handle.cleanup,
    };
  }

  private stealOldestVoice(category: SynthVoiceCategory | null): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const voice of this.activeVoices) {
      if (category !== null && voice.category !== category) continue;
      if (this.activeVoices.delete(voice)) {
        this.categoryCounts[voice.category] = Math.max(
          0,
          this.categoryCounts[voice.category] - 1,
        );
      }
      this.fadeOutAndCleanupVoice(voice, now, now + 0.015, now + 0.019);
      return;
    }
  }

  private fadeOutAndCleanupVoice(
    voice: VoiceHandle,
    now: number,
    rampEnd: number,
    stopAt: number,
  ): void {
    try {
      const g = voice.voiceGain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(MIN_EXP_GAIN, g.value), now);
      g.linearRampToValueAtTime(MIN_EXP_GAIN, rampEnd);
    } catch {
      // Ignore parameter automation errors on closing context
    }

    let cleanupDriver: AudioScheduledSourceNode | null = null;
    for (const src of voice.sources) {
      try {
        src.onended = null;
        src.stop(stopAt);
        if (!cleanupDriver) cleanupDriver = src;
      } catch {
        // Ignore already stopped or unstarted source errors
      }
    }

    if (cleanupDriver) {
      cleanupDriver.onended = () => {
        voice.cleanup();
      };
    }

    setTimeout(() => {
      voice.cleanup();
    }, 35);
  }

  private finalizeVoice(
    voice: { cleanup: () => void },
    _voiceGain: GainNode,
    endDriver: AudioScheduledSourceNode,
  ): void {
    endDriver.onended = () => {
      voice.cleanup();
    };
  }
}
