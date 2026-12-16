import { MusicSynth } from './musicSynth';

export type MusicStage = 'pastoral' | 'clash' | 'skirmish' | 'warfare' | 'victory' | 'defeat';

const BPM = 120;
const STEPS_PER_BAR = 16;
const STEP_DURATION_SEC = 60 / BPM / 4; // 0.125s per 16th-note step at 120 BPM
const LOOKAHEAD_SEC = 0.12;
const SCHEDULE_INTERVAL_MS = 25;

/**
 * Equal-temperament pitch table (A4 = 440 Hz) covering sub-bass war horns through
 * upper woodwind/violin registers in D-Dorian and D-minor harmonic palettes.
 */
const NOTE_FREQ = {
  A1: 55.0,
  Bb1: 58.27,
  B1: 61.74,
  C2: 65.41,
  Cs2: 69.3,
  D2: 73.42,
  Eb2: 77.78,
  E2: 82.41,
  F2: 87.31,
  Fs2: 92.5,
  G2: 98.0,
  Ab2: 103.83,
  A2: 110.0,
  Bb2: 116.54,
  B2: 123.47,
  C3: 130.81,
  Cs3: 138.59,
  D3: 146.83,
  Eb3: 155.56,
  E3: 164.81,
  F3: 174.61,
  Fs3: 185.0,
  G3: 196.0,
  Ab3: 207.65,
  A3: 220.0,
  Bb3: 233.08,
  B3: 246.94,
  C4: 261.63,
  Cs4: 277.18,
  D4: 293.66,
  Eb4: 311.13,
  E4: 329.63,
  F4: 349.23,
  Fs4: 369.99,
  G4: 392.0,
  Ab4: 415.3,
  A4: 440.0,
  Bb4: 466.16,
  B4: 493.88,
  C5: 523.25,
  Cs5: 554.37,
  D5: 587.33,
  Eb5: 622.25,
  E5: 659.25,
  F5: 698.46,
  Fs5: 739.99,
  G5: 783.99,
  Ab5: 830.61,
  A5: 880.0,
  Bb5: 932.33,
  B5: 987.77,
  C6: 1046.5,
  Cs6: 1108.73,
  D6: 1174.66,
  Eb6: 1244.51,
} as const;

type NoteName = keyof typeof NOTE_FREQ;

/** Compact `[stepInBar, note, stepsDur, gain]` tuple for readable score tables. */
type MelodicHit = readonly [step: number, note: NoteName, stepsDur: number, gain: number];

interface HarmonyChord {
  root: NoteName;
  third: NoteName;
  fifth: NoteName;
  color: NoteName;
}

const CHORDS: Record<string, HarmonyChord> = {
  Dm: { root: 'D3', third: 'F3', fifth: 'A3', color: 'C4' },
  DmLow: { root: 'D2', third: 'F3', fifth: 'A3', color: 'D4' },
  C: { root: 'C3', third: 'E3', fifth: 'G3', color: 'D4' },
  G_B: { root: 'B2', third: 'D3', fifth: 'G3', color: 'B3' },
  G: { root: 'G2', third: 'B3', fifth: 'D4', color: 'G4' },
  Gm: { root: 'G2', third: 'Bb3', fifth: 'D4', color: 'G4' },
  F: { root: 'F2', third: 'A3', fifth: 'C4', color: 'F4' },
  Am: { root: 'A2', third: 'C4', fifth: 'E4', color: 'G4' },
  A: { root: 'A2', third: 'Cs4', fifth: 'E4', color: 'G4' },
  Em7: { root: 'E3', third: 'G3', fifth: 'B3', color: 'D4' },
  Bb: { root: 'Bb2', third: 'D3', fifth: 'F3', color: 'C4' },
  Eb_D: { root: 'D2', third: 'Eb3', fifth: 'G3', color: 'Bb3' },
  Ab: { root: 'Ab2', third: 'C3', fifth: 'Eb3', color: 'Ab3' },
};

// ============================================================================
// STAGE 0: PASTORAL (32 bars, perceived 60 BPM half-time feel in D-Dorian)
// Form: A1 (bars 0-7) | A2 (bars 8-15) | B1 (bars 16-23) | B2 (bars 24-31)
// ============================================================================

const PASTORAL_BARS = 32;

const PASTORAL_PROGRESSION: readonly (keyof typeof CHORDS)[] = [
  // A1: serene valley opening
  'Dm', 'Dm', 'C', 'C', 'G_B', 'G_B', 'Am', 'Am',
  // A2: warm sunlight expansion
  'Dm', 'Dm', 'F', 'F', 'C', 'C', 'Am', 'Am',
  // B1: Dorian lift to the ridge
  'G', 'G', 'F', 'F', 'Em7', 'Em7', 'Am', 'Am',
  // B2: gentle return home
  'Dm', 'Dm', 'C', 'C', 'G', 'G', 'Dm', 'Dm',
];

// Wood flute lead: soaring half-time lines (primarily quarter/half-note durations)
const PASTORAL_FLUTE_PHRASES: readonly (readonly MelodicHit[])[] = [
  // Bar 0-3 (A1a)
  [[0, 'A4', 8, 0.36], [8, 'D5', 8, 0.4]],
  [[0, 'E5', 6, 0.42], [6, 'F5', 2, 0.36], [8, 'E5', 8, 0.38]],
  [[0, 'D5', 8, 0.38], [8, 'B4', 4, 0.35], [12, 'C5', 4, 0.36]],
  [[0, 'A4', 12, 0.36]],
  // Bar 4-7 (A1b)
  [[0, 'G4', 6, 0.34], [6, 'A4', 2, 0.32], [8, 'B4', 8, 0.38]],
  [[0, 'D5', 8, 0.4], [8, 'B4', 8, 0.35]],
  [[0, 'A4', 8, 0.36], [8, 'G4', 4, 0.32], [12, 'E4', 4, 0.3]],
  [[0, 'A4', 10, 0.34]],
  // Bar 8-11 (A2a)
  [[0, 'D5', 8, 0.4], [8, 'F5', 6, 0.44], [14, 'G5', 2, 0.38]],
  [[0, 'A5', 10, 0.46], [10, 'G5', 6, 0.4]],
  [[0, 'F5', 8, 0.42], [8, 'E5', 4, 0.38], [12, 'D5', 4, 0.36]],
  [[0, 'C5', 12, 0.36]],
  // Bar 12-15 (A2b)
  [[0, 'E5', 8, 0.4], [8, 'G5', 8, 0.42]],
  [[0, 'E5', 6, 0.38], [6, 'D5', 2, 0.34], [8, 'C5', 8, 0.36]],
  [[0, 'B4', 6, 0.36], [6, 'C5', 2, 0.34], [8, 'E5', 8, 0.38]],
  [[0, 'A4', 12, 0.34]],
  // Bar 16-19 (B1a - bright Dorian B natural)
  [[0, 'B4', 6, 0.38], [6, 'D5', 2, 0.36], [8, 'G5', 8, 0.44]],
  [[0, 'Fs5', 4, 0.38], [4, 'G5', 4, 0.42], [8, 'D5', 8, 0.38]],
  [[0, 'F5', 8, 0.42], [8, 'C5', 4, 0.36], [12, 'D5', 4, 0.38]],
  [[0, 'A4', 12, 0.36]],
  // Bar 20-23 (B1b)
  [[0, 'E5', 6, 0.4], [6, 'G5', 2, 0.38], [8, 'B5', 8, 0.42]],
  [[0, 'A5', 6, 0.4], [6, 'G5', 2, 0.36], [8, 'E5', 8, 0.36]],
  [[0, 'E5', 8, 0.38], [8, 'D5', 4, 0.34], [12, 'C5', 4, 0.32]],
  [[0, 'E5', 10, 0.36]],
  // Bar 24-27 (B2a - return)
  [[0, 'F5', 8, 0.42], [8, 'E5', 4, 0.38], [12, 'D5', 4, 0.36]],
  [[0, 'A4', 8, 0.36], [8, 'D5', 8, 0.38]],
  [[0, 'E5', 8, 0.38], [8, 'C5', 6, 0.34], [14, 'D5', 2, 0.32]],
  [[0, 'G4', 12, 0.34]],
  // Bar 28-31 (B2b - calm cadence)
  [[0, 'B4', 8, 0.36], [8, 'D5', 8, 0.38]],
  [[0, 'G5', 6, 0.38], [6, 'F5', 2, 0.34], [8, 'D5', 8, 0.36]],
  [[0, 'A4', 8, 0.34], [8, 'E5', 4, 0.32], [12, 'D5', 4, 0.32]],
  [[0, 'D5', 14, 0.34]],
];

// Clarinet warm counterpoint answering in the breathing spaces
const PASTORAL_CLARINET_PHRASES: readonly (readonly MelodicHit[])[] = [
  [],
  [[8, 'A3', 8, 0.24]],
  [[4, 'G3', 4, 0.22], [8, 'E4', 6, 0.26]],
  [[0, 'E4', 6, 0.26], [6, 'D4', 4, 0.24], [10, 'C4', 6, 0.22]],
  [],
  [[4, 'D4', 4, 0.24], [8, 'G4', 6, 0.26]],
  [[4, 'C4', 4, 0.22], [12, 'A3', 4, 0.22]],
  [[2, 'E4', 6, 0.25], [8, 'D4', 4, 0.24], [12, 'C4', 4, 0.22]],
  [],
  [[8, 'F4', 6, 0.26], [14, 'E4', 2, 0.22]],
  [[4, 'C4', 4, 0.24], [8, 'A3', 8, 0.22]],
  [[4, 'G3', 6, 0.24], [10, 'A3', 6, 0.24]],
  [[8, 'C4', 8, 0.24]],
  [[4, 'G3', 4, 0.22], [8, 'E4', 6, 0.26]],
  [[8, 'A3', 6, 0.24]],
  [[2, 'E4', 6, 0.25], [8, 'C4', 8, 0.22]],
  [],
  [[8, 'B3', 6, 0.26]],
  [[4, 'A3', 4, 0.24], [12, 'F3', 4, 0.22]],
  [[0, 'F4', 6, 0.26], [6, 'E4', 4, 0.24], [10, 'C4', 6, 0.22]],
  [],
  [[8, 'E4', 6, 0.26]],
  [[4, 'B3', 4, 0.22], [8, 'A3', 8, 0.24]],
  [[2, 'C4', 6, 0.24], [8, 'B3', 8, 0.22]],
  [],
  [[8, 'F3', 8, 0.24]],
  [[4, 'E4', 4, 0.24], [8, 'G3', 6, 0.22]],
  [[4, 'E4', 6, 0.24], [10, 'D4', 6, 0.22]],
  [[8, 'G3', 8, 0.24]],
  [[8, 'B3', 8, 0.24]],
  [[4, 'F3', 4, 0.22], [8, 'A3', 8, 0.24]],
  [[4, 'A3', 10, 0.22]],
];

// ============================================================================
// STAGE 1: CLASH (24 bars, brooding D-minor / Phrygian threat)
// Form: A (bars 0-7) | B (bars 8-15) | C (bars 16-23)
// ============================================================================

const CLASH_BARS = 24;

const CLASH_PROGRESSION: readonly (keyof typeof CHORDS)[] = [
  'DmLow', 'DmLow', 'Eb_D', 'DmLow', 'Gm', 'Eb_D', 'Ab', 'A',
  'DmLow', 'Eb_D', 'Bb', 'Ab', 'Gm', 'Eb_D', 'Ab', 'A',
  'DmLow', 'Gm', 'Eb_D', 'DmLow', 'Bb', 'Ab', 'Eb_D', 'A',
];

// Anxious low-register solo clarinet fragments
const CLASH_CLARINET_PHRASES: readonly (readonly MelodicHit[])[] = [
  [[4, 'D3', 4, 0.28], [10, 'F3', 4, 0.26]],
  [[0, 'E3', 3, 0.28], [3, 'Eb3', 5, 0.32], [11, 'D3', 4, 0.26]],
  [[2, 'G3', 4, 0.3], [8, 'Eb3', 6, 0.32]],
  [[4, 'F3', 3, 0.28], [7, 'E3', 2, 0.25], [10, 'D3', 5, 0.28]],
  [[0, 'Bb3', 5, 0.32], [6, 'A3', 3, 0.28], [11, 'G3', 4, 0.28]],
  [[2, 'Eb3', 4, 0.3], [8, 'G3', 3, 0.32], [12, 'F3', 4, 0.28]],
  [[0, 'Ab3', 6, 0.34], [8, 'G3', 4, 0.3], [13, 'Eb3', 3, 0.28]],
  [[0, 'E3', 4, 0.3], [6, 'Cs4', 5, 0.34], [12, 'A3', 4, 0.28]],
  // B: rising dread
  [[2, 'D4', 4, 0.34], [7, 'Eb4', 3, 0.36], [11, 'D4', 4, 0.32]],
  [[0, 'Bb3', 4, 0.32], [6, 'G3', 4, 0.3], [12, 'Eb3', 4, 0.3]],
  [[2, 'F3', 4, 0.32], [8, 'Bb3', 5, 0.34]],
  [[0, 'C4', 4, 0.34], [6, 'Ab3', 6, 0.34]],
  [[0, 'G3', 3, 0.32], [4, 'Bb3', 4, 0.34], [10, 'D4', 4, 0.36]],
  [[2, 'Eb4', 5, 0.36], [9, 'Bb3', 5, 0.32]],
  [[0, 'Ab3', 4, 0.34], [6, 'F3', 4, 0.3], [11, 'Eb3', 4, 0.3]],
  [[0, 'E3', 3, 0.32], [4, 'A3', 4, 0.34], [9, 'Cs4', 5, 0.36]],
  // C: approaching march
  [[0, 'D3', 4, 0.32], [6, 'F3', 2, 0.3], [8, 'Ab3', 5, 0.35]],
  [[2, 'G3', 4, 0.32], [8, 'Bb3', 4, 0.34], [13, 'A3', 3, 0.3]],
  [[0, 'Eb3', 5, 0.34], [7, 'G3', 4, 0.32], [12, 'Bb3', 4, 0.34]],
  [[0, 'A3', 6, 0.34], [8, 'F3', 4, 0.3], [13, 'D3', 3, 0.28]],
  [[0, 'Bb3', 4, 0.34], [6, 'D4', 4, 0.36], [12, 'F3', 4, 0.3]],
  [[2, 'Ab3', 5, 0.36], [9, 'Eb3', 5, 0.32]],
  [[0, 'G3', 4, 0.34], [6, 'Eb3', 4, 0.32], [11, 'D3', 4, 0.3]],
  [[0, 'Cs4', 4, 0.36], [6, 'A3', 4, 0.32], [11, 'E3', 4, 0.3]],
];

// Asymmetric approaching drum hits (step indices per bar, cycling every 4 bars)
const CLASH_WAR_DRUM_PATTERNS: readonly (readonly number[])[] = [
  [0, 10],
  [0, 6, 11],
  [0, 5, 10, 14],
  [0, 4, 9, 13],
];

const CLASH_TOM_PATTERNS: readonly (readonly number[])[] = [
  [14],
  [8, 15],
  [3, 12, 15],
  [6, 11, 14, 15],
];

// ============================================================================
// STAGE 2: SKIRMISH (24 bars, driving 120 BPM battle momentum)
// Form: A (bars 0-7) | B (bars 8-15) | A' (bars 16-23)
// ============================================================================

const SKIRMISH_BARS = 24;

const SKIRMISH_PROGRESSION: readonly (keyof typeof CHORDS)[] = [
  'DmLow', 'DmLow', 'C', 'Bb', 'Gm', 'DmLow', 'Bb', 'A',
  'Gm', 'F', 'C', 'DmLow', 'Bb', 'Gm', 'Eb_D', 'A',
  'DmLow', 'F', 'G', 'DmLow', 'Bb', 'C', 'Gm', 'A',
];

const SKIRMISH_LEAD_FLUTE: readonly (readonly MelodicHit[])[] = [
  // A: bold agile battle theme
  [[0, 'D5', 4, 0.4], [4, 'F5', 2, 0.38], [6, 'G5', 2, 0.4], [8, 'A5', 6, 0.46], [14, 'G5', 2, 0.38]],
  [[0, 'F5', 4, 0.42], [4, 'E5', 2, 0.38], [6, 'D5', 2, 0.36], [8, 'E5', 6, 0.4]],
  [[0, 'C5', 4, 0.38], [4, 'E5', 2, 0.38], [6, 'G5', 2, 0.42], [8, 'F5', 4, 0.42], [12, 'E5', 4, 0.38]],
  [[0, 'D5', 4, 0.4], [4, 'F5', 4, 0.42], [8, 'D5', 6, 0.38]],
  [[0, 'G5', 4, 0.44], [4, 'Bb5', 2, 0.44], [6, 'A5', 2, 0.42], [8, 'G5', 4, 0.4], [12, 'F5', 4, 0.38]],
  [[0, 'A5', 4, 0.46], [4, 'G5', 2, 0.4], [6, 'F5', 2, 0.38], [8, 'D5', 6, 0.4]],
  [[0, 'F5', 2, 0.4], [2, 'G5', 2, 0.42], [4, 'Bb5', 4, 0.44], [8, 'A5', 4, 0.42], [12, 'G5', 4, 0.4]],
  [[0, 'A5', 6, 0.46], [8, 'E5', 4, 0.4], [12, 'Cs5', 4, 0.42]],
  // B: fluttering rapid runs
  [[0, 'G5', 2, 0.42], [2, 'A5', 2, 0.42], [4, 'Bb5', 2, 0.44], [6, 'G5', 2, 0.4], [8, 'D5', 4, 0.4], [12, 'G5', 4, 0.42]],
  [[0, 'F5', 2, 0.42], [2, 'G5', 2, 0.42], [4, 'A5', 4, 0.44], [8, 'C6', 4, 0.46], [12, 'A5', 4, 0.42]],
  [[0, 'G5', 4, 0.42], [4, 'E5', 2, 0.38], [6, 'C5', 2, 0.36], [8, 'G5', 4, 0.42], [12, 'E5', 4, 0.38]],
  [[0, 'D5', 2, 0.4], [2, 'E5', 2, 0.4], [4, 'F5', 2, 0.42], [6, 'G5', 2, 0.44], [8, 'A5', 6, 0.46]],
  [[0, 'Bb5', 4, 0.44], [4, 'A5', 2, 0.42], [6, 'G5', 2, 0.4], [8, 'F5', 4, 0.42], [12, 'D5', 4, 0.38]],
  [[0, 'G5', 2, 0.42], [2, 'F5', 2, 0.4], [4, 'Eb5', 4, 0.42], [8, 'D5', 4, 0.4], [12, 'C5', 4, 0.38]],
  [[0, 'Eb5', 2, 0.42], [2, 'F5', 2, 0.42], [4, 'G5', 4, 0.44], [8, 'Bb5', 4, 0.46], [12, 'G5', 4, 0.42]],
  [[0, 'A5', 4, 0.46], [4, 'G5', 2, 0.42], [6, 'E5', 2, 0.4], [8, 'Cs5', 4, 0.42], [12, 'A4', 4, 0.38]],
  // A': Dorian heroic push
  [[0, 'D5', 4, 0.42], [4, 'A5', 4, 0.46], [8, 'G5', 2, 0.42], [10, 'F5', 2, 0.4], [12, 'E5', 4, 0.4]],
  [[0, 'F5', 4, 0.42], [4, 'C6', 4, 0.46], [8, 'A5', 4, 0.44], [12, 'F5', 4, 0.4]],
  [[0, 'G5', 2, 0.42], [2, 'A5', 2, 0.44], [4, 'B5', 4, 0.46], [8, 'G5', 4, 0.42], [12, 'D5', 4, 0.38]],
  [[0, 'F5', 4, 0.42], [4, 'E5', 2, 0.4], [6, 'D5', 2, 0.38], [8, 'A4', 6, 0.4]],
  [[0, 'Bb5', 2, 0.44], [2, 'A5', 2, 0.42], [4, 'G5', 2, 0.4], [6, 'F5', 2, 0.4], [8, 'D5', 8, 0.42]],
  [[0, 'E5', 2, 0.4], [2, 'F5', 2, 0.4], [4, 'G5', 4, 0.44], [8, 'C6', 4, 0.46], [12, 'G5', 4, 0.42]],
  [[0, 'Bb5', 4, 0.44], [4, 'G5', 4, 0.42], [8, 'F5', 4, 0.4], [12, 'D5', 4, 0.38]],
  [[0, 'E5', 4, 0.42], [4, 'A5', 4, 0.46], [8, 'Cs6', 4, 0.46], [12, 'A5', 4, 0.44]],
];

// ============================================================================
// STAGE 3: WARFARE (24 bars, maximum orchestral density & stereo horn warfare)
// Form: A (bars 0-7) | B (bars 8-15) | C (bars 16-23)
// ============================================================================

const WARFARE_BARS = 24;

const WARFARE_PROGRESSION: readonly (keyof typeof CHORDS)[] = [
  'DmLow', 'Bb', 'Gm', 'A', 'DmLow', 'Eb_D', 'Bb', 'A',
  'Gm', 'Eb_D', 'C', 'DmLow', 'Bb', 'Ab', 'Gm', 'A',
  'DmLow', 'C', 'Bb', 'A', 'Gm', 'Bb', 'Eb_D', 'A',
];

const WARFARE_CLIMAX_RUNS: readonly (readonly MelodicHit[])[] = [
  // A: ferocious high woodwind runs
  [[0, 'D5', 2, 0.42], [2, 'E5', 2, 0.42], [4, 'F5', 2, 0.44], [6, 'G5', 2, 0.44], [8, 'A5', 2, 0.46], [10, 'Bb5', 2, 0.46], [12, 'C6', 2, 0.48], [14, 'D6', 2, 0.48]],
  [[0, 'D6', 4, 0.48], [4, 'Bb5', 2, 0.44], [6, 'A5', 2, 0.42], [8, 'G5', 4, 0.42], [12, 'F5', 4, 0.4]],
  [[0, 'G5', 2, 0.44], [2, 'A5', 2, 0.44], [4, 'Bb5', 2, 0.46], [6, 'D6', 2, 0.48], [8, 'C6', 4, 0.46], [12, 'Bb5', 4, 0.44]],
  [[0, 'A5', 2, 0.46], [2, 'G5', 2, 0.42], [4, 'F5', 2, 0.42], [6, 'E5', 2, 0.4], [8, 'Cs5', 4, 0.44], [12, 'A5', 4, 0.46]],
  [[0, 'D5', 2, 0.42], [2, 'F5', 2, 0.44], [4, 'A5', 2, 0.46], [6, 'D6', 2, 0.48], [8, 'A5', 4, 0.44], [12, 'F5', 4, 0.42]],
  [[0, 'Eb5', 2, 0.44], [2, 'G5', 2, 0.44], [4, 'Bb5', 2, 0.46], [6, 'G5', 2, 0.42], [8, 'Eb5', 4, 0.42], [12, 'Bb5', 4, 0.44]],
  [[0, 'F5', 2, 0.44], [2, 'G5', 2, 0.44], [4, 'Bb5', 2, 0.46], [6, 'D6', 2, 0.48], [8, 'C6', 4, 0.46], [12, 'Bb5', 4, 0.44]],
  [[0, 'A5', 4, 0.46], [4, 'E5', 4, 0.42], [8, 'Cs5', 2, 0.42], [10, 'E5', 2, 0.44], [12, 'A5', 4, 0.46]],
  // B: urgent chromatic/modal clash
  [[0, 'G5', 2, 0.44], [2, 'Bb5', 2, 0.46], [4, 'D6', 4, 0.48], [8, 'C6', 2, 0.46], [10, 'Bb5', 2, 0.44], [12, 'A5', 4, 0.44]],
  [[0, 'Eb5', 2, 0.44], [2, 'F5', 2, 0.44], [4, 'G5', 2, 0.44], [6, 'Bb5', 2, 0.46], [8, 'Eb6', 4, 0.46], [12, 'Bb5', 4, 0.44]],
  [[0, 'C6', 2, 0.48], [2, 'Bb5', 2, 0.46], [4, 'A5', 2, 0.44], [6, 'G5', 2, 0.42], [8, 'E5', 4, 0.42], [12, 'G5', 4, 0.44]],
  [[0, 'D5', 2, 0.42], [2, 'F5', 2, 0.44], [4, 'A5', 2, 0.46], [6, 'C6', 2, 0.46], [8, 'D6', 6, 0.48]],
  [[0, 'Bb5', 2, 0.46], [2, 'A5', 2, 0.44], [4, 'G5', 2, 0.44], [6, 'F5', 2, 0.42], [8, 'D5', 4, 0.42], [12, 'Bb5', 4, 0.46]],
  [[0, 'Ab5', 2, 0.46], [2, 'G5', 2, 0.44], [4, 'F5', 2, 0.42], [6, 'Eb5', 2, 0.42], [8, 'C5', 4, 0.4], [12, 'Ab5', 4, 0.46]],
  [[0, 'G5', 2, 0.44], [2, 'Bb5', 2, 0.46], [4, 'D6', 4, 0.48], [8, 'Bb5', 4, 0.44], [12, 'G5', 4, 0.42]],
  [[0, 'A5', 2, 0.46], [2, 'B5', 2, 0.46], [4, 'Cs6', 4, 0.48], [8, 'A5', 4, 0.46], [12, 'E5', 4, 0.42]],
  // C: ascending storm wave
  [[0, 'D5', 2, 0.44], [2, 'E5', 2, 0.44], [4, 'F5', 2, 0.46], [6, 'A5', 2, 0.46], [8, 'D6', 4, 0.48], [12, 'A5', 4, 0.46]],
  [[0, 'C6', 2, 0.48], [2, 'B5', 2, 0.46], [4, 'A5', 2, 0.44], [6, 'G5', 2, 0.44], [8, 'E5', 4, 0.42], [12, 'C6', 4, 0.48]],
  [[0, 'Bb5', 2, 0.46], [2, 'A5', 2, 0.44], [4, 'F5', 2, 0.42], [6, 'D5', 2, 0.42], [8, 'Bb5', 4, 0.46], [12, 'F5', 4, 0.42]],
  [[0, 'E5', 2, 0.44], [2, 'G5', 2, 0.44], [4, 'A5', 2, 0.46], [6, 'Cs6', 2, 0.48], [8, 'A5', 4, 0.46], [12, 'E5', 4, 0.42]],
  [[0, 'G5', 2, 0.46], [2, 'A5', 2, 0.46], [4, 'Bb5', 2, 0.46], [6, 'D6', 2, 0.48], [8, 'Bb5', 4, 0.46], [12, 'G5', 4, 0.44]],
  [[0, 'F5', 2, 0.44], [2, 'G5', 2, 0.44], [4, 'Bb5', 2, 0.46], [6, 'D6', 2, 0.48], [8, 'F5', 4, 0.44], [12, 'Bb5', 4, 0.46]],
  [[0, 'Eb5', 2, 0.44], [2, 'G5', 2, 0.44], [4, 'Bb5', 4, 0.46], [8, 'D6', 4, 0.48], [12, 'Bb5', 4, 0.46]],
  [[0, 'Cs6', 2, 0.48], [2, 'A5', 2, 0.46], [4, 'E5', 2, 0.44], [6, 'A5', 2, 0.46], [8, 'D6', 6, 0.48]],
];

/**
 * Deterministic Web Audio `currentTime` lookahead sequencer for Level 1.
 * Drives four intensity-escalating instrumental stages plus clash stinger and
 * victory/defeat cadences through {@link MusicSynth}.
 */
export class Level1ScoreSequencer {
  private readonly ctx: AudioContext;
  private readonly synth: MusicSynth;

  private timerId: ReturnType<typeof setInterval> | null = null;
  private isPlaying = false;
  private paused = false;
  private disposed = false;

  private stage: MusicStage = 'pastoral';
  private stepIndex = 0;
  private nextNoteTime = 0;

  constructor(ctx: AudioContext, synth: MusicSynth) {
    this.ctx = ctx;
    this.synth = synth;
  }

  public start(): void {
    if (this.disposed) return;
    if (this.stage === 'victory' || this.stage === 'defeat') {
      this.stage = 'pastoral';
      this.stepIndex = 0;
    }
    if (this.isPlaying) {
      if (this.timerId === null && !this.paused) {
        this.nextNoteTime = this.ctx.currentTime + 0.02;
        this.startTimer();
      }
      return;
    }

    this.isPlaying = true;
    this.paused = false;
    this.stepIndex = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.02;
    this.startTimer();
  }

  public stop(): void {
    this.clearTimer();
    this.isPlaying = false;
    this.stepIndex = 0;
    this.synth.stopAllImmediate();
  }

  public setStage(stage: MusicStage): void {
    if (this.disposed) return;
    if (stage === this.stage) return;

    if (stage === 'victory' || stage === 'defeat') {
      this.playCadence(stage);
      return;
    }

    if (this.stage === 'pastoral' && stage === 'clash' && this.isPlaying && !this.paused) {
      this.triggerClashStinger();
      return;
    }

    this.stage = stage;
    this.stepIndex = 0;
    if (this.isPlaying && !this.paused && this.timerId === null) {
      this.nextNoteTime = this.ctx.currentTime + 0.02;
      this.startTimer();
    }
  }

  public setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;

    if (paused) {
      this.clearTimer();
      this.synth.stopAllImmediate();
      return;
    }

    if (this.isPlaying && this.stage !== 'victory' && this.stage !== 'defeat') {
      this.nextNoteTime = this.ctx.currentTime + 0.02;
      this.startTimer();
    }
  }

  /**
   * Immediate pastoral -> clash shock transition:
   * triggers 18ms anti-click severance of peaceful voices, fires a punchy
   * dissonant low-brass tritone/minor-2nd stack + war-drum/timpani impact +
   * metallic clang at `ctx.currentTime + 0.02`, and locks into Stage 1 (`'clash'`).
   */
  public triggerClashStinger(): void {
    if (this.disposed) return;

    this.synth.stopAllImmediate();

    const hitTime = this.ctx.currentTime + 0.02;
    // Punchy dissonant low-brass minor-second / tritone stack across stereo
    this.synth.playWarHorn(hitTime, NOTE_FREQ.D2, 0.92, 0.94, -0.52);
    this.synth.playWarHorn(hitTime, NOTE_FREQ.Eb2, 0.88, 0.86, 0.52);
    this.synth.playWarHorn(hitTime + 0.012, NOTE_FREQ.Ab2, 0.78, 0.68, 0.0);
    // Heavy war drum + timpani punch + metallic iron weapon clang
    this.synth.playDrum(hitTime, 'war', 0.98, -0.08);
    this.synth.playDrum(hitTime + 0.008, 'tom', 0.66, 0.16);
    this.synth.playMetallicClang(hitTime, 0.94, 0.22);

    this.stage = 'clash';
    this.stepIndex = 2; // Resume right after the initial stinger beat
    this.nextNoteTime = hitTime + STEP_DURATION_SEC * 2;

    if (!this.paused) {
      this.isPlaying = true;
      if (this.timerId === null) {
        this.startTimer();
      }
    }
  }

  /**
   * Stops loop scheduling and performs the one-shot victory or defeat cadence.
   */
  public playCadence(kind: 'victory' | 'defeat'): void {
    if (this.disposed) return;

    this.clearTimer();
    this.isPlaying = false;
    this.stage = kind;
    this.synth.stopAllImmediate();

    const t = this.ctx.currentTime + 0.02;

    if (kind === 'victory') {
      // Resolute full horn & string D-major chord (Picardy third resolution)
      this.synth.playWarHorn(t, NOTE_FREQ.D2, 2.5, 0.84, -0.55);
      this.synth.playWarHorn(t, NOTE_FREQ.A2, 2.4, 0.78, 0.55);
      this.synth.playWarHorn(t + 0.03, NOTE_FREQ.D3, 2.2, 0.68, 0.0);

      this.synth.playViolin(t, NOTE_FREQ.Fs4, 2.8, 0.54, 'legato', -0.42);
      this.synth.playViolin(t, NOTE_FREQ.A4, 2.8, 0.52, 'legato', 0.42);
      this.synth.playViolin(t + 0.04, NOTE_FREQ.D5, 2.6, 0.48, 'legato', 0.0);

      this.synth.playDrum(t, 'war', 0.85, 0.0);
      this.synth.playDrum(t + 0.375, 'tom', 0.55, -0.3);
      this.synth.playDrum(t + 0.5, 'war', 0.78, 0.2);

      // Triumphant rising wood-flute fanfare into gentle resolution
      this.synth.playWoodFlute(t + 0.5, NOTE_FREQ.A4, 0.45, 0.44, 0.18);
      this.synth.playWoodFlute(t + 1.0, NOTE_FREQ.D5, 0.45, 0.46, 0.18);
      this.synth.playWoodFlute(t + 1.5, NOTE_FREQ.E5, 0.45, 0.46, 0.18);
      this.synth.playWoodFlute(t + 2.0, NOTE_FREQ.Fs5, 1.1, 0.48, 0.18);

      // Quiet mandolin + wood-flute pastoral resolution
      const arp: readonly NoteName[] = ['D4', 'A4', 'D5', 'Fs5', 'A5'];
      arp.forEach((n, idx) => {
        this.synth.playMandolin(t + 2.6 + idx * 0.28, NOTE_FREQ[n], 0.95, 0.34 - idx * 0.03, -0.28);
      });
      this.synth.playClarinet(t + 3.2, NOTE_FREQ.D4, 2.4, 0.24, -0.22);
      this.synth.playWoodFlute(t + 3.4, NOTE_FREQ.D5, 2.3, 0.32, 0.2);
      this.synth.playMandolin(t + 4.4, NOTE_FREQ.D5, 1.6, 0.22, -0.15);
      return;
    }

    // Defeat: heavy low-brass/sub-bass impact + lone dissonant wood flute & clarinet echo
    this.synth.playWarHorn(t, NOTE_FREQ.D2, 2.9, 0.88, -0.5);
    this.synth.playWarHorn(t, NOTE_FREQ.Eb2, 2.7, 0.8, 0.5);
    this.synth.playWarHorn(t + 0.04, NOTE_FREQ.Ab2, 2.3, 0.65, 0.0);
    this.synth.playDrum(t, 'war', 0.96, 0.0);
    this.synth.playMetallicClang(t, 0.62, -0.28);

    this.synth.playViolin(t + 0.15, NOTE_FREQ.F3, 1.6, 0.48, 'legato', -0.35);
    this.synth.playViolin(t + 1.55, NOTE_FREQ.Eb3, 1.5, 0.42, 'legato', 0.35);
    this.synth.playViolin(t + 2.9, NOTE_FREQ.D3, 2.1, 0.34, 'legato', 0.0);

    // Lone dissonant wood flute & clarinet echo fading out
    this.synth.playWoodFlute(t + 2.1, NOTE_FREQ.F5, 1.1, 0.34, 0.26);
    this.synth.playClarinet(t + 2.75, NOTE_FREQ.Ab4, 1.35, 0.26, -0.34);
    this.synth.playWoodFlute(t + 3.35, NOTE_FREQ.Eb5, 1.85, 0.22, 0.28);
    this.synth.playClarinet(t + 4.3, NOTE_FREQ.D4, 2.2, 0.15, -0.32);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimer();
    this.isPlaying = false;
    this.synth.stopAllImmediate();
  }

  private startTimer(): void {
    this.clearTimer();
    this.timerId = setInterval(() => {
      this.schedulerTick();
    }, SCHEDULE_INTERVAL_MS);
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private schedulerTick(): void {
    if (this.disposed || !this.isPlaying || this.paused) return;
    if (this.stage === 'victory' || this.stage === 'defeat') return;
    if (this.ctx.state === 'suspended') return;

    const now = this.ctx.currentTime;
    // Prevent catch-up burst if tab was suspended or throttled
    if (this.nextNoteTime < now - 0.25) {
      this.nextNoteTime = now + 0.015;
    }

    while (this.nextNoteTime < now + LOOKAHEAD_SEC) {
      this.scheduleStep(this.stepIndex, this.nextNoteTime);
      this.advanceStep();
    }
  }

  private advanceStep(): void {
    this.nextNoteTime += STEP_DURATION_SEC;
    const totalBars = this.getTotalBarsForStage(this.stage);
    const totalSteps = totalBars * STEPS_PER_BAR;
    this.stepIndex = (this.stepIndex + 1) % totalSteps;
  }

  private getTotalBarsForStage(stage: MusicStage): number {
    switch (stage) {
      case 'pastoral':
        return PASTORAL_BARS;
      case 'clash':
        return CLASH_BARS;
      case 'skirmish':
        return SKIRMISH_BARS;
      case 'warfare':
        return WARFARE_BARS;
      default:
        return 1;
    }
  }

  private scheduleStep(stepIndex: number, time: number): void {
    const bar = Math.floor(stepIndex / STEPS_PER_BAR);
    const step = stepIndex % STEPS_PER_BAR;

    switch (this.stage) {
      case 'pastoral':
        this.schedulePastoralStep(bar, step, time);
        break;
      case 'clash':
        this.scheduleClashStep(bar, step, time);
        break;
      case 'skirmish':
        this.scheduleSkirmishStep(bar, step, time);
        break;
      case 'warfare':
        this.scheduleWarfareStep(bar, step, time);
        break;
      default:
        break;
    }
  }

  private scheduleMelodicPhrase(
    instrument: 'flute' | 'clarinet',
    phrase: readonly MelodicHit[],
    step: number,
    time: number,
    pan: number,
  ): void {
    for (let i = 0; i < phrase.length; i++) {
      const [hitStep, note, stepsDur, gain] = phrase[i];
      if (hitStep !== step) continue;
      const dur = stepsDur * STEP_DURATION_SEC;
      if (instrument === 'flute') {
        this.synth.playWoodFlute(time, NOTE_FREQ[note], dur, gain, pan);
      } else {
        this.synth.playClarinet(time, NOTE_FREQ[note], dur, gain, pan);
      }
    }
  }

  // --------------------------------------------------------------------------
  // Stage 0: Pastoral (Half-time 60 BPM perceived feel in D-Dorian)
  // --------------------------------------------------------------------------
  private schedulePastoralStep(bar: number, step: number, time: number): void {
    const chord = CHORDS[PASTORAL_PROGRESSION[bar % PASTORAL_BARS]];

    // Soft legato violins changing every 2 bars (long 3.85s swell = 60 BPM half-time)
    if (bar % 2 === 0 && step === 0) {
      const dur = STEP_DURATION_SEC * 31;
      this.synth.playViolin(time, NOTE_FREQ[chord.root], dur, 0.28, 'legato', -0.45);
      this.synth.playViolin(time, NOTE_FREQ[chord.fifth], dur, 0.24, 'legato', 0.45);
    }

    // Bright plucked mandolin arpeggio ostinato (gentle 8th-note half-time flow)
    const arpSteps: readonly number[] = [0, 2, 4, 8, 10, 12];
    const arpIdx = arpSteps.indexOf(step);
    if (arpIdx !== -1) {
      const patternA: readonly (keyof HarmonyChord)[] = ['root', 'fifth', 'color', 'third', 'fifth', 'color'];
      const patternB: readonly (keyof HarmonyChord)[] = ['root', 'third', 'fifth', 'color', 'fifth', 'third'];
      const slot = (bar >= 16 ? patternB : patternA)[arpIdx];
      // Octave up for airy plucked sparkle
      const baseFreq = NOTE_FREQ[chord[slot]];
      const mandolinFreq = baseFreq < 220 ? baseFreq * 2 : baseFreq;
      const velocity = arpIdx === 0 ? 0.34 : arpIdx === 3 ? 0.3 : 0.24;
      this.synth.playMandolin(time, mandolinFreq, 0.58, velocity, -0.34, false);
    }

    // Phrase-end mandolin flourish on bars 7, 15, 23, 31
    if (bar % 8 === 7 && step === 14) {
      this.synth.playMandolin(time, NOTE_FREQ[chord.color] * 2, 0.65, 0.24, -0.28, false);
    }

    // Airy wood flute lead + warm clarinet counterpoint
    this.scheduleMelodicPhrase('flute', PASTORAL_FLUTE_PHRASES[bar], step, time, 0.22);
    this.scheduleMelodicPhrase('clarinet', PASTORAL_CLARINET_PHRASES[bar], step, time, -0.22);

    // Sparse hand drum taps reinforcing the relaxed 60 BPM pulse
    if (step === 0) {
      this.synth.playDrum(time, 'hand', 0.24, 0.12);
    } else if (step === 10 && bar % 2 === 1) {
      this.synth.playDrum(time, 'hand', 0.17, 0.16);
    } else if (bar % 4 === 3 && step === 14) {
      this.synth.playDrum(time, 'hand', 0.15, 0.08);
    }
  }

  // --------------------------------------------------------------------------
  // Stage 1: Clash (Brooding low strings, brass drone, anxious clarinet, clangs)
  // --------------------------------------------------------------------------
  private scheduleClashStep(bar: number, step: number, time: number): void {
    const chord = CHORDS[CLASH_PROGRESSION[bar % CLASH_BARS]];

    // Brooding low strings (every 2 bars)
    if (bar % 2 === 0 && step === 0) {
      const dur = STEP_DURATION_SEC * 30;
      this.synth.playViolin(time, NOTE_FREQ[chord.root] * 2, dur, 0.38, 'legato', -0.4);
      this.synth.playViolin(time, NOTE_FREQ[chord.third], dur, 0.34, 'legato', 0.4);
    }

    // Dissonant low-brass drone + tritone/minor-2nd rub on key tension bars
    if (bar % 4 === 0 && step === 0) {
      this.synth.playWarHorn(time, NOTE_FREQ.D2, STEP_DURATION_SEC * 28, 0.36, -0.22);
    }
    if (bar % 4 === 2 && step === 0) {
      const tensionNote: NoteName = bar >= 16 ? 'Ab2' : 'Eb2';
      this.synth.playWarHorn(time, NOTE_FREQ[tensionNote], STEP_DURATION_SEC * 18, 0.3, 0.24);
    }

    // Anxious low-register solo clarinet
    this.scheduleMelodicPhrase('clarinet', CLASH_CLARINET_PHRASES[bar], step, time, -0.18);

    // Sparse tense mandolin half-bar tremolos in section B/C
    if (bar >= 8 && step === 0 && bar % 2 === 1) {
      this.synth.playMandolin(time, NOTE_FREQ[chord.color], 0.72, 0.26, 0.36, true);
    }

    // Metallic iron strikes on irregular phrase accents
    if ((bar % 3 === 1 && step === 8) || (bar % 4 === 3 && step === 12)) {
      const clangPan = bar % 2 === 0 ? 0.46 : -0.46;
      this.synth.playMetallicClang(time, bar >= 16 ? 0.42 : 0.3, clangPan);
    }

    // Irregular heavy approaching war drum cadence
    const warHits = CLASH_WAR_DRUM_PATTERNS[bar % CLASH_WAR_DRUM_PATTERNS.length];
    if (warHits.includes(step)) {
      const weight = 0.56 + (bar / CLASH_BARS) * 0.22;
      this.synth.playDrum(time, 'war', step === 0 ? weight : weight * 0.82, -0.12);
    }

    const tomHits = CLASH_TOM_PATTERNS[bar % CLASH_TOM_PATTERNS.length];
    if (tomHits.includes(step)) {
      this.synth.playDrum(time, 'tom', 0.44 + (bar / CLASH_BARS) * 0.14, 0.28);
    }
  }

  // --------------------------------------------------------------------------
  // Stage 2: Skirmish (Driving 120 BPM momentum, spiccato, tremolos, brass hits)
  // --------------------------------------------------------------------------
  private scheduleSkirmishStep(bar: number, step: number, time: number): void {
    const chord = CHORDS[SKIRMISH_PROGRESSION[bar % SKIRMISH_BARS]];

    // Rapid spiccato violins driving 8th-note motor with 16th turnarounds
    const isMotorStep = step % 2 === 0 || (bar % 2 === 1 && step === 15);
    if (isMotorStep) {
      const motorNotes: readonly NoteName[] = [chord.root, chord.fifth, chord.third, chord.fifth];
      const note = motorNotes[Math.floor(step / 2) % motorNotes.length];
      const baseFreq = NOTE_FREQ[note];
      const spiccatoFreq = baseFreq < 240 ? baseFreq * 2 : baseFreq;
      const accent = step % 4 === 0 ? 0.46 : 0.32;
      const pan = step % 4 === 0 ? -0.36 : 0.36;
      this.synth.playViolin(time, spiccatoFreq, 0.18, accent, 'spiccato', pan);
    }

    // Tense mandolin tremolos on strong rhythmic anchors
    if (step === 0 || step === 8) {
      const tremoNote = step === 0 ? chord.fifth : chord.color;
      this.synth.playMandolin(time, NOTE_FREQ[tremoNote], 0.88, 0.38, -0.44, true);
    }

    // Punching low-brass horn motifs
    if (step === 0) {
      this.synth.playWarHorn(time, NOTE_FREQ[chord.root], 0.58, 0.56, -0.3);
    } else if (bar % 2 === 0 && step === 6) {
      this.synth.playWarHorn(time, NOTE_FREQ[chord.fifth] * 0.5, 0.42, 0.48, 0.32);
    } else if (bar % 2 === 1 && step === 10) {
      this.synth.playWarHorn(time, NOTE_FREQ[chord.third] * 0.5, 0.5, 0.5, 0.28);
    }

    // Active war drums + floor tom rolls
    if (step === 0 || step === 8 || (bar % 2 === 1 && step === 10)) {
      this.synth.playDrum(time, 'war', step === 0 ? 0.8 : 0.68, 0.0);
    }
    if (step === 4 || step === 12 || step === 14 || (bar % 4 === 3 && step === 15)) {
      const tomPan = step === 4 ? -0.32 : step === 12 ? 0.32 : 0.15;
      this.synth.playDrum(time, 'tom', step === 15 ? 0.52 : 0.62, tomPan);
    }

    // Battle metallic accents every 2 bars
    if (bar % 2 === 1 && step === 12) {
      this.synth.playMetallicClang(time, 0.38, 0.42);
    }

    // Fluttering flute lead + lower clarinet doubling/counter-runs
    this.scheduleMelodicPhrase('flute', SKIRMISH_LEAD_FLUTE[bar], step, time, 0.28);
    if (step === 0 || step === 6 || step === 12) {
      const counterNote = step === 0 ? chord.third : step === 6 ? chord.fifth : chord.color;
      this.synth.playClarinet(time, NOTE_FREQ[counterNote], 0.38, 0.28, -0.26);
    }
  }

  // --------------------------------------------------------------------------
  // Stage 3: Warfare (Maximum density, stereo war horns -0.65 / +0.65, clangs)
  // --------------------------------------------------------------------------
  private scheduleWarfareStep(bar: number, step: number, time: number): void {
    const chord = CHORDS[WARFARE_PROGRESSION[bar % WARFARE_BARS]];

    // Ferocious bronze war horns calling back and forth across stereo (-0.65 / +0.65)
    if (step === 0) {
      // Deep sub-bass anchor left
      this.synth.playWarHorn(time, NOTE_FREQ[chord.root], 0.82, 0.78, -0.65);
    }
    if (step === 4 && bar % 2 === 0) {
      // Antiphonal right horn answer
      this.synth.playWarHorn(time, NOTE_FREQ[chord.fifth] * 0.5, 0.65, 0.72, 0.65);
    }
    if (step === 8) {
      // Right horn roar on beat 3
      const answerRoot: NoteName = bar % 4 === 3 ? 'A2' : chord.root;
      this.synth.playWarHorn(time, NOTE_FREQ[answerRoot], 0.75, 0.76, 0.65);
    }
    if (step === 12 && bar % 2 === 1) {
      // Left horn counter-stab into next bar
      this.synth.playWarHorn(time, NOTE_FREQ[chord.third] * 0.5, 0.52, 0.7, -0.65);
    }

    // Ascending tension ostinato on mandolin kept below 480 Hz so 500-1200 Hz stays clear for flute
    const tensionScale: readonly NoteName[] = ['D4', 'Eb4', 'F4', 'G4', 'A4', 'Bb4', 'A4', 'Cs4'];
    if (step % 4 === 0) {
      const climbIdx = ((bar % 4) * 2 + Math.floor(step / 8)) % tensionScale.length;
      const tremoNote = tensionScale[climbIdx];
      this.synth.playMandolin(time, NOTE_FREQ[tremoNote], 0.44, 0.4, -0.48, true);
    } else if (step % 2 === 1 && bar % 2 === 1) {
      // Driving offbeat mandolin bite kept in low-mid pocket (< 480 Hz)
      let biteFreq = NOTE_FREQ[chord.color];
      while (biteFreq > 470) biteFreq *= 0.5;
      while (biteFreq < 220) biteFreq *= 2;
      this.synth.playMandolin(time, biteFreq, 0.16, 0.32, 0.45, false);
    }

    // Frantic chord-tracking spiccato violins (245-475 Hz) with 16th anticipations, avoiding 500-1200 Hz clutter
    if (step % 2 === 0 || step === 7 || (bar % 2 === 1 && (step === 13 || step === 15))) {
      const motorSlots: readonly (keyof HarmonyChord)[] = [
        'root',
        'fifth',
        'third',
        'color',
        'fifth',
        'third',
        'color',
        'fifth',
      ];
      const slot = motorSlots[Math.floor(step / 2) % motorSlots.length];
      let spiccatoFreq = NOTE_FREQ[chord[slot]];
      while (spiccatoFreq < 245) spiccatoFreq *= 2;
      while (spiccatoFreq > 475) spiccatoFreq *= 0.5;
      const pan = step % 4 === 0 ? -0.38 : 0.38;
      this.synth.playViolin(time, spiccatoFreq, 0.16, step % 4 === 0 ? 0.48 : 0.35, 'spiccato', pan);
    }

    // Escalated percussion weight: 4-on-the-floor war drums + syncopated pickup, wide floor toms, anvil clangs
    if (step === 0 || step === 4 || step === 8 || step === 12 || (bar % 2 === 1 && step === 14)) {
      const warGain = step === 0 || step === 8 ? 0.94 : step === 14 ? 0.72 : 0.8;
      this.synth.playDrum(time, 'war', warGain, 0.0);
    }
    if (step === 2 || step === 6 || step === 10 || step === 14 || step === 15) {
      const tomPan = step === 2 || step === 10 ? -0.42 : 0.42;
      this.synth.playDrum(time, 'tom', step === 15 ? 0.62 : 0.56, tomPan);
    }
    if (step === 4 || step === 12 || (bar % 2 === 1 && step === 0)) {
      const clangPan = step === 4 ? -0.55 : 0.55;
      this.synth.playMetallicClang(time, step === 0 ? 0.64 : 0.48, clangPan);
    }

    // High woodwind runs own the 500-1200 Hz band cleanly; clarinet anchors harmonic tension below 440 Hz
    this.scheduleMelodicPhrase('flute', WARFARE_CLIMAX_RUNS[bar], step, time, 0.3);
    if (step === 0 || step === 6 || step === 10 || step === 12) {
      const counterSlot: keyof HarmonyChord =
        step === 0 ? 'third' : step === 6 ? 'fifth' : step === 10 ? 'color' : 'third';
      let clFreq = NOTE_FREQ[chord[counterSlot]];
      while (clFreq < 145) clFreq *= 2;
      while (clFreq > 440) clFreq *= 0.5;
      this.synth.playClarinet(time, clFreq, 0.28, step === 0 ? 0.3 : 0.26, -0.28);
    }
  }
}
