/**
 * ANIME TOWER — Pixel Art Edition
 * Shared 28-color 16-bit Japanese Fantasy Palette.
 * All custom pixel sprites, pagoda tiles, icons, and canvas effects
 * strictly sample from this unified palette for visual cohesion.
 */
export const PIXEL_PALETTE = {
  ink: '#080B16',
  night: '#101426',
  abyss: '#151B32',
  deep: '#202B49',
  deepLit: '#2A3759',
  slate: '#394D70',
  slateLit: '#526A92',

  violetDark: '#4E377A',
  violet: '#7254A5',
  lavender: '#A27AD4',
  lavenderLit: '#C9ADF0',

  cyanDark: '#237A91',
  cyan: '#39B9D0',
  turquoise: '#77D8D5',

  goldDark: '#9B6E24',
  gold: '#F0C66A',
  goldLit: '#FCE6A6',

  ivory: '#F2E8D5',
  parchment: '#D8CCB6',
  muted: '#8993A8',
  mutedLit: '#AEBAD0',

  coralDark: '#8E4340',
  coral: '#D87872',
  coralLit: '#F2ACA6',

  greenDark: '#335049',
  green: '#557A70',
  greenLit: '#7FB5A4',

  white: '#FFFDF7',
} as const;

/**
 * Single-character palette map for ASCII integer-grid pixel sprites.
 * '.' or ' ' represents transparent.
 */
export const SPRITE_COLOR_MAP: Record<string, string> = {
  k: PIXEL_PALETTE.ink,
  n: PIXEL_PALETTE.night,
  a: PIXEL_PALETTE.abyss,
  d: PIXEL_PALETTE.deep,
  b: PIXEL_PALETTE.deepLit,
  s: PIXEL_PALETTE.slate,
  S: PIXEL_PALETTE.slateLit,

  V: PIXEL_PALETTE.violetDark,
  v: PIXEL_PALETTE.violet,
  l: PIXEL_PALETTE.lavender,
  L: PIXEL_PALETTE.lavenderLit,

  C: PIXEL_PALETTE.cyanDark,
  c: PIXEL_PALETTE.cyan,
  t: PIXEL_PALETTE.turquoise,

  O: PIXEL_PALETTE.goldDark,
  g: PIXEL_PALETTE.gold,
  y: PIXEL_PALETTE.goldLit,

  i: PIXEL_PALETTE.ivory,
  p: PIXEL_PALETTE.parchment,
  m: PIXEL_PALETTE.muted,
  M: PIXEL_PALETTE.mutedLit,

  R: PIXEL_PALETTE.coralDark,
  r: PIXEL_PALETTE.coral,
  P: PIXEL_PALETTE.coralLit,

  G: PIXEL_PALETTE.greenDark,
  e: PIXEL_PALETTE.green,
  E: PIXEL_PALETTE.greenLit,

  w: PIXEL_PALETTE.white,
};
