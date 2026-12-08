import type { Hand } from '../shared/hands.ts';

/** Who plays a note: either hand, or on the Play page a loop or the sheet. */
export type Voice = Hand | 'loop' | 'sheet';

interface HandColor {
  /** falling note on a white key; also a lit white key */
  note: string;
  /** the same note once it reaches the keyboard */
  sounding: string;
  /** falling note on a black key: a darker shade of the hand's colour */
  blackNote: string;
  /** the same note once it reaches the keyboard; also a lit black key */
  blackSounding: string;
  /** note name written on a black-key note */
  blackNoteLabel: string;
}

/** Amber against blue, the right hand also the lighter of the two; loops in green, the sheet in rose. */
export const HAND_COLOR: Record<Voice, HandColor> = {
  R: {
    note: '#f2b54d',
    sounding: '#ffdf9c',
    blackNote: '#b07a22',
    blackSounding: '#dba03c',
    blackNoteLabel: '#1c1304',
  },
  L: {
    note: '#4688e6',
    sounding: '#9cc6ff',
    blackNote: '#2b5cae',
    blackSounding: '#4c8ade',
    blackNoteLabel: '#e6efff',
  },
  loop: {
    note: '#4cc38a',
    sounding: '#a6f0c6',
    blackNote: '#2f8a5d',
    blackSounding: '#45b37c',
    blackNoteLabel: '#0c2418',
  },
  sheet: {
    note: '#ef6f9c',
    sounding: '#ffb3cf',
    blackNote: '#b04670',
    blackSounding: '#d95a8a',
    blackNoteLabel: '#2a0a17',
  },
};
