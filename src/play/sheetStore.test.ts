import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sheet } from './sheet.ts';
import { EMPTY_SHEET } from './sheet.ts';
import { loadSheet, saveSheet } from './sheetStore.ts';

// sheetStore reads only the bpm limits from looper, which imports tone but uses it at call time
vi.mock('tone', () => ({}));

const KEY = 'tonika.sheet';

const SHEET: Sheet = {
  bpm: 120,
  signature: '3/4',
  notes: [
    { id: 'n1', pitch: 60, start: 0, length: 4 },
    { id: 'n2', pitch: 61, start: 4, length: 2, flat: true },
  ],
};

const note = (change: object) => ({ ...SHEET, notes: [{ ...SHEET.notes[0], ...change }] });

/** A Storage that keeps its items in memory. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  } as Storage;
}

describe('sheetStore', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = memoryStorage();
  });

  it('loads an empty sheet when nothing is saved', () => {
    expect(loadSheet(storage)).toEqual(EMPTY_SHEET);
  });

  it('round-trips a saved sheet', () => {
    saveSheet(storage, SHEET);
    expect(loadSheet(storage)).toEqual(SHEET);
  });

  it('saves under the key tonika.sheet', () => {
    saveSheet(storage, SHEET);
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(SHEET);
  });

  it('round-trips a sheet without notes', () => {
    saveSheet(storage, { ...SHEET, notes: [] });
    expect(loadSheet(storage)).toEqual({ ...SHEET, notes: [] });
  });

  it.each([
    ['invalid JSON', '{nope'],
    ['null', 'null'],
    ['a number', '5'],
    ['a bad signature', JSON.stringify({ ...SHEET, signature: '5/4' })],
    ['a bpm below 40', JSON.stringify({ ...SHEET, bpm: 39 })],
    ['a bpm above 240', JSON.stringify({ ...SHEET, bpm: 241 })],
    ['a fractional bpm', JSON.stringify({ ...SHEET, bpm: 90.5 })],
    ['notes that are not a list', JSON.stringify({ ...SHEET, notes: {} })],
    ['a note id that is not n and digits', JSON.stringify(note({ id: 'x1' }))],
    ['a pitch below 21', JSON.stringify(note({ pitch: 20 }))],
    ['a pitch above 108', JSON.stringify(note({ pitch: 109 }))],
    ['a negative start', JSON.stringify(note({ start: -1 }))],
    ['a length of 0', JSON.stringify(note({ length: 0 }))],
    ['a flat that is not a boolean', JSON.stringify(note({ flat: 'yes' }))],
    ['a note that is null', JSON.stringify({ ...SHEET, notes: [null] })],
  ])('loads an empty sheet for %s', (_, saved) => {
    storage.setItem(KEY, saved);
    expect(loadSheet(storage)).toEqual(EMPTY_SHEET);
  });

  it('accepts the edges of the valid ranges', () => {
    const edges: Sheet = {
      bpm: 40,
      signature: '4/4',
      notes: [
        { id: 'n1', pitch: 21, start: 0, length: 1 },
        { id: 'n2', pitch: 108, start: 0, length: 1 },
      ],
    };
    saveSheet(storage, edges);
    expect(loadSheet(storage)).toEqual(edges);
    saveSheet(storage, { ...edges, bpm: 240 });
    expect(loadSheet(storage).bpm).toBe(240);
  });
});
