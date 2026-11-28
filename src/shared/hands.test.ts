import { describe, expect, it } from 'vitest';
import { assignHands } from './hands.ts';
import type { Note } from './types.ts';

const note = (t: number, p: number, d = 0.4): Note => ({ t, d, p, v: 0.8 });
const byStart = (notes: Note[]) => notes.sort((a, b) => a.t - b.t || a.p - b.p);

/** A broken-chord bass under a melody, both moved by `shift` semitones. */
function bassAndMelody(shift: number): Note[] {
  const bass = [36, 43, 48, 43];
  const melody = [72, 74, 76, 79, 76, 74];
  const notes: Note[] = [];
  for (let beat = 0; beat < 24; beat++) {
    notes.push(note(beat * 0.5, bass[beat % bass.length] + shift));
    notes.push(note(beat * 0.5, melody[beat % melody.length] + shift));
  }
  return byStart(notes);
}

const handsByPitch = (notes: Note[], test: (p: number) => boolean) =>
  new Set(assignHands(notes).filter((_, i) => test(notes[i].p)));

describe('assignHands', () => {
  it('returns one hand per note', () => {
    expect(assignHands([])).toEqual([]);
    expect(assignHands(bassAndMelody(0))).toHaveLength(48);
  });

  it('gives a bass to the left hand and a melody two octaves above to the right', () => {
    const notes = bassAndMelody(0);
    expect(handsByPitch(notes, (p) => p <= 48)).toEqual(new Set(['L']));
    expect(handsByPitch(notes, (p) => p >= 72)).toEqual(new Set(['R']));
  });

  it('still splits the hands when both play an octave higher, above middle C', () => {
    const notes = bassAndMelody(24);
    expect(handsByPitch(notes, (p) => p <= 72)).toEqual(new Set(['L']));
    expect(handsByPitch(notes, (p) => p >= 96)).toEqual(new Set(['R']));
  });

  it('keeps a lone melody that crosses middle C in one hand', () => {
    const line = [57, 59, 60, 62, 60, 59, 57, 60, 64, 62, 59, 61];
    const notes = Array.from({ length: 48 }, (_, i) => note(i * 0.3, line[i % line.length], 0.3));
    expect(new Set(assignHands(notes)).size).toBe(1);
  });

  it('falls back to middle C for a lone line', () => {
    const low = Array.from({ length: 12 }, (_, i) => note(i * 0.3, 43 + (i % 5)));
    const high = Array.from({ length: 12 }, (_, i) => note(i * 0.3, 72 + (i % 5)));
    expect(new Set(assignHands(low))).toEqual(new Set(['L']));
    expect(new Set(assignHands(high))).toEqual(new Set(['R']));
  });

  it('keeps each chord within one hand together', () => {
    const left = [36, 43, 48];
    const right = [60, 64, 67, 72];
    const notes: Note[] = [];
    for (let bar = 0; bar < 8; bar++) {
      for (const p of [...left, ...right]) notes.push(note(bar, p, 0.9));
    }
    const hands = assignHands(notes);
    notes.forEach((n, i) => expect(hands[i]).toBe(left.includes(n.p) ? 'L' : 'R'));
  });

  it('holds the split while the left hand plays on alone between phrases', () => {
    const notes = bassAndMelody(0).filter((n) => n.p <= 48 || n.t < 4 || n.t >= 6);
    expect(handsByPitch(notes, (p) => p <= 48)).toEqual(new Set(['L']));
  });

  it('follows a lone line that travels from the bass to the treble', () => {
    const notes = Array.from({ length: 60 }, (_, i) => note(i * 0.3, 36 + i, 0.3));
    const hands = assignHands(notes);
    expect(hands[0]).toBe('L');
    expect(hands[59]).toBe('R');
    expect(hands.filter((hand, i) => i > 0 && hand !== hands[i - 1])).toHaveLength(1);
  });
});
