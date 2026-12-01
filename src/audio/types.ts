// Core types and music-theory utilities for ANIME TOWER's original 8-bit chiptune soundtrack

export type TrackId = 'menu';

export type ChipWaveform =
  | 'pulse12'
  | 'pulse25'
  | 'pulse50'
  | 'triangle'
  | 'noise-hat'
  | 'noise-snare'
  | 'noise-kick'
  | 'noise-wood';

export interface ChipNoteEvent {
  /** Zero-based 16th-note step inside the loop (0 <= step < totalSteps) */
  step: number;
  /** Pitch in scientific notation (e.g. 'D4', 'F#5', 'Bb3') or drum hit ('K','S','H','W') */
  note: string;
  /** Duration measured in 16th-note steps */
  durationSteps: number;
  /** Relative note velocity (0.1 to 1.0) */
  velocity?: number;
  /** Optional brief pitch bend entering the note (in semitones, e.g. -2 for upward scoop) */
  bendFromSemitones?: number;
  /** Duration of pitch bend in milliseconds (default 42ms) */
  bendMs?: number;
  /** Gentle retro vibrato depth in cents on held notes */
  vibratoDepthCents?: number;
  /** Rapid 8-bit chip chord arpeggio semitone offsets cycled during the note */
  arpOffsets?: number[];
  /** Step rate for rapid chip arpeggio in milliseconds (default 38ms) */
  arpRateMs?: number;
  /** Use classic retro stepped volume decay envelope */
  steppedDecay?: boolean;
}

export interface ChiptuneChannel {
  id: string;
  waveform: ChipWaveform;
  gain: number;
  events: ChipNoteEvent[];
}

export interface ChiptuneTrackDefinition {
  id: TrackId;
  title: string;
  topicIds: string[];
  bpm: number;
  keySignature: string;
  mood: string;
  bars: number;
  stepsPerBar: number;
  /** Subtle groove swing applied to odd 16th/8th subdivisions (0 = straight, up to 0.22) */
  swingAmount?: number;
  /** Per-track loudness calibration factor (0.7 to 1.2) */
  masterGainTrim?: number;
  channels: ChiptuneChannel[];
}

export interface AudioSettingsState {
  musicEnabled: boolean;
  musicVolume: number; // 0.0 to 1.0 (default 0.25)
  soundEnabled: boolean;
  masterMuted: boolean;
}

const NOTE_SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const freqCache = new Map<string, number>();

export function noteToMidi(note: string): number {
  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(note.trim());
  if (!match) return 60;
  const base = NOTE_SEMITONES[match[1].toUpperCase()] ?? 0;
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const octave = Number(match[3]);
  return (octave + 1) * 12 + base + accidental;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function noteToFreq(note: string): number {
  const cached = freqCache.get(note);
  if (cached !== undefined) return cached;
  const freq = midiToFreq(noteToMidi(note));
  freqCache.set(note, freq);
  return freq;
}

export function getTrackTotalSteps(track: ChiptuneTrackDefinition): number {
  return track.bars * track.stepsPerBar;
}

export function getTrackLoopDurationSeconds(track: ChiptuneTrackDefinition): number {
  const beatsPerBar = track.stepsPerBar / 4;
  const totalBeats = track.bars * beatsPerBar;
  return (totalBeats * 60) / track.bpm;
}

export type PhraseStep = [
  offsetStep: number,
  note: string,
  durationSteps: number,
  extras?: Omit<ChipNoteEvent, 'step' | 'note' | 'durationSteps'>
];

/**
 * Helper to place a multi-bar musical phrase starting at a given 0-based bar index.
 */
export function placePhrase(
  startBar: number,
  stepsPerBar: number,
  phrase: PhraseStep[]
): ChipNoteEvent[] {
  const baseStep = startBar * stepsPerBar;
  return phrase.map(([offsetStep, note, durationSteps, extras]) => ({
    step: baseStep + offsetStep,
    note,
    durationSteps,
    ...extras,
  }));
}
