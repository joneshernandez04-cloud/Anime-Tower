import {
  placePhrase,
  type ChipNoteEvent,
  type ChiptuneTrackDefinition,
  type PhraseStep,
} from '../types.ts';

const STEPS_PER_BAR = 16;

// Helper for sparkling soft fantasy chord arpeggios (2 beats per chord shimmer)
function fantasyArpBar(
  bar: number,
  rootA: string,
  offsetsA: number[],
  rootB?: string,
  offsetsB?: number[],
  vel = 0.52
): ChipNoteEvent[] {
  const b = bar * STEPS_PER_BAR;
  const secondRoot = rootB ?? rootA;
  const secondOffsets = offsetsB ?? offsetsA;
  return [
    {
      step: b + 0,
      note: rootA,
      durationSteps: 6,
      velocity: vel,
      arpOffsets: offsetsA,
      arpRateMs: 48,
      steppedDecay: true,
    },
    {
      step: b + 8,
      note: secondRoot,
      durationSteps: 6,
      velocity: vel * 0.9,
      arpOffsets: secondOffsets,
      arpRateMs: 48,
      steppedDecay: true,
    },
  ];
}

// Discreet, flowing RPG bass pattern (warm triangle, never heavy)
function towerBassBar(
  bar: number,
  root: string,
  fifth: string,
  passing: string
): ChipNoteEvent[] {
  const b = bar * STEPS_PER_BAR;
  return [
    { step: b + 0, note: root, durationSteps: 6, velocity: 0.88 },
    { step: b + 6, note: fifth, durationSteps: 4, velocity: 0.72 },
    { step: b + 10, note: root, durationSteps: 4, velocity: 0.78 },
    { step: b + 14, note: passing, durationSteps: 2, velocity: 0.68 },
  ];
}

// Very light retro brushed percussion (keeps menu calm & inviting)
function buildTowerPercussion(bars: number): {
  kicks: ChipNoteEvent[];
  hats: ChipNoteEvent[];
  snares: ChipNoteEvent[];
} {
  const kicks: ChipNoteEvent[] = [];
  const hats: ChipNoteEvent[] = [];
  const snares: ChipNoteEvent[] = [];

  for (let bar = 0; bar < bars; bar += 1) {
    const b = bar * STEPS_PER_BAR;
    const isBSection = bar >= 16 && bar < 24;
    const isTurnaround = bar >= 24;

    kicks.push({ step: b + 0, note: 'K', durationSteps: 2, velocity: 0.62 });
    if (isBSection) {
      kicks.push({ step: b + 10, note: 'K', durationSteps: 2, velocity: 0.52 });
    }

    if (!isTurnaround) {
      hats.push(
        { step: b + 4, note: 'H', durationSteps: 1, velocity: 0.45 },
        { step: b + 12, note: 'H', durationSteps: 1, velocity: 0.48 }
      );
      if (isBSection || bar >= 8) {
        hats.push(
          { step: b + 2, note: 'H', durationSteps: 1, velocity: 0.28 },
          { step: b + 10, note: 'H', durationSteps: 1, velocity: 0.3 }
        );
      }
    }

    if (bar >= 8 && bar < 24) {
      snares.push({
        step: b + 8,
        note: 'S',
        durationSteps: 2,
        velocity: isBSection ? 0.38 : 0.28,
      });
    }
    if (bar === 15 || bar === 23 || bar === 27) {
      hats.push({ step: b + 14, note: 'H', durationSteps: 1, velocity: 0.5 });
    }
  }

  return { kicks, hats, snares };
}

function buildLeadMelody(): ChipNoteEvent[] {
  // Section A (Bars 0–7): Iconic ANIME TOWER signature theme — mysterious & wondrous
  const sectionA: PhraseStep[] = [
    // Bar 0 (Dm9)
    [0, 'D5', 4, { vibratoDepthCents: 10 }],
    [4, 'A4', 2],
    [6, 'F4', 2],
    [8, 'G4', 4],
    [12, 'A4', 4],
    // Bar 1 (Cmaj7)
    [16, 'C5', 6, { vibratoDepthCents: 12 }],
    [22, 'B4', 2],
    [24, 'A4', 4],
    [28, 'G4', 4],
    // Bar 2 (Bbmaj7)
    [32, 'F4', 4],
    [36, 'A4', 4],
    [40, 'D5', 4, { bendFromSemitones: -1, bendMs: 36 }],
    [44, 'C5', 4],
    // Bar 3 (A7sus4 -> A7)
    [48, 'A4', 8, { vibratoDepthCents: 14 }],
    [56, 'G4', 4],
    [60, 'E4', 4],

    // Bar 4 (Dm9)
    [64, 'D5', 4, { vibratoDepthCents: 10 }],
    [68, 'F5', 2],
    [70, 'E5', 2],
    [72, 'D5', 4],
    [76, 'C5', 4],
    // Bar 5 (G/B)
    [80, 'B4', 6, { vibratoDepthCents: 12 }],
    [86, 'C5', 2],
    [88, 'D5', 4],
    [92, 'B4', 4],
    // Bar 6 (Gm7)
    [96, 'Bb4', 4],
    [100, 'A4', 4],
    [104, 'G4', 4],
    [108, 'F4', 4],
    // Bar 7 (A7)
    [112, 'E4', 6, { vibratoDepthCents: 12 }],
    [118, 'F4', 2],
    [120, 'G4', 4],
    [124, 'A4', 4],
  ];

  // Section A' (Bars 8–15): Curious upward lift with playful fantasy ornaments
  const sectionAPrime: PhraseStep[] = [
    // Bar 8 (Dm9)
    [0, 'D5', 3],
    [3, 'E5', 1],
    [4, 'F5', 4, { vibratoDepthCents: 12 }],
    [8, 'E5', 2],
    [10, 'D5', 2],
    [12, 'C5', 4],
    // Bar 9 (Cmaj7)
    [16, 'E5', 6, { vibratoDepthCents: 14 }],
    [22, 'D5', 2],
    [24, 'C5', 4],
    [28, 'G4', 4],
    // Bar 10 (Bbmaj7)
    [32, 'A4', 4],
    [36, 'D5', 4],
    [40, 'F5', 4, { bendFromSemitones: -2, bendMs: 42 }],
    [44, 'E5', 4],
    // Bar 11 (A7sus4)
    [48, 'D5', 4],
    [52, 'C5', 4],
    [56, 'A4', 8, { vibratoDepthCents: 12 }],

    // Bar 12 (Dm9)
    [64, 'A4', 2],
    [66, 'D5', 2],
    [68, 'F5', 4],
    [72, 'G5', 4, { vibratoDepthCents: 14 }],
    [76, 'F5', 4],
    // Bar 13 (G/B)
    [80, 'E5', 4],
    [84, 'D5', 4],
    [88, 'B4', 4],
    [92, 'D5', 4],
    // Bar 14 (Gm7 -> C7)
    [96, 'C5', 4],
    [100, 'Bb4', 4],
    [104, 'A4', 4],
    [108, 'G4', 4],
    // Bar 15 (A7sus4 -> A7)
    [112, 'A4', 10, { vibratoDepthCents: 14 }],
    [122, 'G4', 2],
    [124, 'A4', 4],
  ];

  // Section B (Bars 16–23): Bright discovery & fantasy vista
  const sectionB: PhraseStep[] = [
    // Bar 16 (Fmaj7)
    [0, 'C5', 4],
    [4, 'F5', 4, { vibratoDepthCents: 12 }],
    [8, 'E5', 4],
    [12, 'C5', 4],
    // Bar 17 (G6)
    [16, 'D5', 6, { vibratoDepthCents: 12 }],
    [22, 'E5', 2],
    [24, 'D5', 4],
    [28, 'B4', 4],
    // Bar 18 (Em7)
    [32, 'G4', 4],
    [36, 'B4', 4],
    [40, 'E5', 4, { bendFromSemitones: -1, bendMs: 36 }],
    [44, 'D5', 4],
    // Bar 19 (Am7)
    [48, 'C5', 8, { vibratoDepthCents: 14 }],
    [56, 'B4', 4],
    [60, 'A4', 4],

    // Bar 20 (Bbmaj7)
    [64, 'Bb4', 4],
    [68, 'D5', 4],
    [72, 'F5', 4, { vibratoDepthCents: 12 }],
    [76, 'D5', 4],
    // Bar 21 (C6)
    [80, 'E5', 6, { vibratoDepthCents: 14 }],
    [86, 'F5', 2],
    [88, 'G5', 4],
    [92, 'E5', 4],
    // Bar 22 (Dm9)
    [96, 'F5', 4],
    [100, 'E5', 4],
    [104, 'D5', 4],
    [108, 'C5', 4],
    // Bar 23 (A7sus4 -> A7)
    [112, 'A4', 8, { vibratoDepthCents: 12 }],
    [120, 'G4', 4],
    [124, 'A4', 4],
  ];

  // Turnaround (Bars 24–27): Mysterious breathing resolution seamlessly into Bar 0
  const turnaround: PhraseStep[] = [
    // Bar 24 (Gm7)
    [0, 'Bb4', 6, { vibratoDepthCents: 10 }],
    [6, 'A4', 2],
    [8, 'G4', 4],
    [12, 'F4', 4],
    // Bar 25 (Am7)
    [16, 'A4', 6, { vibratoDepthCents: 10 }],
    [22, 'G4', 2],
    [24, 'E4', 4],
    [28, 'G4', 4],
    // Bar 26 (Bbmaj7)
    [32, 'F4', 4],
    [36, 'A4', 4],
    [40, 'C5', 4],
    [44, 'D5', 4],
    // Bar 27 (A7sus4)
    [48, 'E5', 6, { vibratoDepthCents: 12 }],
    [54, 'D5', 2],
    [56, 'C5', 4],
    [60, 'A4', 4],
  ];

  return [
    ...placePhrase(0, STEPS_PER_BAR, sectionA),
    ...placePhrase(8, STEPS_PER_BAR, sectionAPrime),
    ...placePhrase(16, STEPS_PER_BAR, sectionB),
    ...placePhrase(24, STEPS_PER_BAR, turnaround),
  ];
}

function buildHarmonyCounter(): ChipNoteEvent[] {
  // Subtle warm counter-voice enters in Section A' and Section B
  const aPrimeCounter: PhraseStep[] = [
    [0, 'A4', 8, { velocity: 0.72 }],
    [8, 'G4', 8, { velocity: 0.68 }],
    [16, 'G4', 8, { velocity: 0.72 }],
    [24, 'E4', 8, { velocity: 0.66 }],
    [32, 'F4', 8, { velocity: 0.72 }],
    [40, 'A4', 8, { velocity: 0.7 }],
    [48, 'E4', 12, { velocity: 0.7 }],
    [64, 'F4', 8, { velocity: 0.72 }],
    [72, 'A4', 8, { velocity: 0.72 }],
    [80, 'G4', 8, { velocity: 0.72 }],
    [88, 'D4', 8, { velocity: 0.68 }],
    [96, 'G4', 8, { velocity: 0.7 }],
    [104, 'E4', 8, { velocity: 0.68 }],
    [112, 'E4', 12, { velocity: 0.72 }],
  ];

  const bCounter: PhraseStep[] = [
    [0, 'A4', 8, { velocity: 0.75 }],
    [8, 'G4', 8, { velocity: 0.7 }],
    [16, 'B4', 8, { velocity: 0.75 }],
    [24, 'G4', 8, { velocity: 0.7 }],
    [32, 'E4', 8, { velocity: 0.72 }],
    [40, 'G4', 8, { velocity: 0.72 }],
    [48, 'E4', 8, { velocity: 0.72 }],
    [56, 'G4', 8, { velocity: 0.7 }],
    [64, 'F4', 8, { velocity: 0.75 }],
    [72, 'A4', 8, { velocity: 0.75 }],
    [80, 'G4', 8, { velocity: 0.75 }],
    [88, 'C5', 8, { velocity: 0.75 }],
    [96, 'A4', 8, { velocity: 0.75 }],
    [104, 'F4', 8, { velocity: 0.7 }],
    [112, 'E4', 12, { velocity: 0.72 }],
  ];

  return [
    ...placePhrase(8, STEPS_PER_BAR, aPrimeCounter),
    ...placePhrase(16, STEPS_PER_BAR, bCounter),
  ];
}

function buildArpeggios(): ChipNoteEvent[] {
  const chords: Array<[string, number[]]> = [
    // Bars 0–7
    ['D4', [0, 3, 7, 14]],
    ['C4', [0, 4, 7, 11]],
    ['Bb3', [0, 4, 7, 11]],
    ['A3', [0, 5, 7, 12]],
    ['D4', [0, 3, 7, 10]],
    ['B3', [0, 3, 8, 12]],
    ['G3', [0, 3, 7, 10]],
    ['A3', [0, 4, 7, 10]],
    // Bars 8–15
    ['D4', [0, 3, 7, 14]],
    ['C4', [0, 4, 7, 11]],
    ['Bb3', [0, 4, 7, 11]],
    ['A3', [0, 5, 7, 10]],
    ['D4', [0, 3, 7, 10]],
    ['B3', [0, 3, 8, 12]],
    ['G3', [0, 3, 7, 10]],
    ['A3', [0, 4, 7, 12]],
    // Bars 16–23
    ['F4', [0, 4, 7, 11]],
    ['G4', [0, 4, 7, 9]],
    ['E4', [0, 3, 7, 10]],
    ['A3', [0, 3, 7, 10]],
    ['Bb3', [0, 4, 7, 11]],
    ['C4', [0, 4, 7, 9]],
    ['D4', [0, 3, 7, 14]],
    ['A3', [0, 5, 7, 10]],
    // Bars 24–27
    ['G3', [0, 3, 7, 10]],
    ['A3', [0, 3, 7, 10]],
    ['Bb3', [0, 4, 7, 11]],
    ['A3', [0, 5, 7, 12]],
  ];

  const events: ChipNoteEvent[] = [];
  chords.forEach(([root, offsets], bar) => {
    events.push(...fantasyArpBar(bar, root, offsets, root, offsets, 0.48));
  });
  return events;
}

function buildBass(): ChipNoteEvent[] {
  const prog: Array<[string, string, string]> = [
    // Bars 0–7
    ['D2', 'A2', 'C2'],
    ['C2', 'G2', 'B1'],
    ['Bb1', 'F2', 'A1'],
    ['A1', 'E2', 'C2'],
    ['D2', 'A2', 'C2'],
    ['B1', 'G2', 'A1'],
    ['G1', 'D2', 'A1'],
    ['A1', 'E2', 'C2'],
    // Bars 8–15
    ['D2', 'A2', 'C2'],
    ['C2', 'G2', 'B1'],
    ['Bb1', 'F2', 'A1'],
    ['A1', 'E2', 'C2'],
    ['D2', 'A2', 'C2'],
    ['B1', 'G2', 'A1'],
    ['G1', 'D2', 'C2'],
    ['A1', 'E2', 'E2'],
    // Bars 16–23
    ['F2', 'C3', 'F2'],
    ['G2', 'D3', 'F2'],
    ['E2', 'B2', 'G2'],
    ['A2', 'E3', 'G2'],
    ['Bb1', 'F2', 'B1'],
    ['C2', 'G2', 'C2'],
    ['D2', 'A2', 'C2'],
    ['A1', 'E2', 'G1'],
    // Bars 24–27
    ['G1', 'D2', 'G1'],
    ['A1', 'E2', 'A1'],
    ['Bb1', 'F2', 'A1'],
    ['A1', 'E2', 'C2'],
  ];

  const events: ChipNoteEvent[] = [];
  prog.forEach(([root, fifth, passing], bar) => {
    events.push(...towerBassBar(bar, root, fifth, passing));
  });
  return events;
}

const perc = buildTowerPercussion(28);

export const MENU_THEME_TRACK: ChiptuneTrackDefinition = {
  id: 'menu',
  title: 'THE TOWER THEME',
  topicIds: [],
  bpm: 104,
  keySignature: 'D Dorian',
  mood: 'Misterio, curiosidad, fantasía y aventura retro',
  bars: 28,
  stepsPerBar: STEPS_PER_BAR,
  swingAmount: 0,
  masterGainTrim: 1.0,
  channels: [
    {
      id: 'lead-pulse25',
      waveform: 'pulse25',
      gain: 0.34,
      events: buildLeadMelody(),
    },
    {
      id: 'harmony-pulse50',
      waveform: 'pulse50',
      gain: 0.16,
      events: buildHarmonyCounter(),
    },
    {
      id: 'chime-arp-pulse12',
      waveform: 'pulse12',
      gain: 0.15,
      events: buildArpeggios(),
    },
    {
      id: 'bass-triangle',
      waveform: 'triangle',
      gain: 0.44,
      events: buildBass(),
    },
    {
      id: 'perc-kick',
      waveform: 'noise-kick',
      gain: 0.24,
      events: perc.kicks,
    },
    {
      id: 'perc-hat',
      waveform: 'noise-hat',
      gain: 0.14,
      events: perc.hats,
    },
    {
      id: 'perc-snare',
      waveform: 'noise-snare',
      gain: 0.14,
      events: perc.snares,
    },
  ],
};
