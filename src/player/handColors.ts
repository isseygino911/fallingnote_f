import type { Hand } from '../shared/hands.ts';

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

/** Amber against blue, the right hand also the lighter of the two. */
export const HAND_COLOR: Record<Hand, HandColor> = {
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
};
