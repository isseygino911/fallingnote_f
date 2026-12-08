import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_LOOPS, loadLoops, saveLoops } from './loopStore.ts';
import type { SavedLayer, SavedLoops } from './loopStore.ts';

// loopStore reads only the bpm limits from looper, which imports tone but uses it at call time
vi.mock('tone', () => ({}));

const KEY = 'tonika.loops';

const LAYER: SavedLayer = {
  name: 'Bass',
  bars: 2,
  muted: true,
  solo: false,
  notes: [
    { tick: 0, duration: 190, pitch: 60, drum: false, velocity: 0.8 },
    { tick: 768, duration: 1, pitch: 3, drum: true, velocity: 1 },
  ],
};

const LOOPS: SavedLoops = { bpm: 120, signature: '6/8', quantize: '1/16', cuts: [1, 4], layers: [LAYER] };

const withLoops = (change: object) => ({ ...LOOPS, ...change });
const withLayer = (change: object) => withLoops({ layers: [{ ...LAYER, ...change }] });
const withNote = (change: object) => withLayer({ notes: [{ ...LAYER.notes[0], ...change }] });

/** A Storage that keeps its items in memory. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  } as Storage;
}

describe('loopStore', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = memoryStorage();
  });

  it('has no layers and no cuts by default', () => {
    expect(EMPTY_LOOPS).toEqual({ bpm: 90, signature: '4/4', quantize: '1/8', cuts: [], layers: [] });
  });

  it('loads empty loops when nothing is saved', () => {
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it('round-trips saved loops', () => {
    saveLoops(storage, LOOPS);
    expect(loadLoops(storage)).toEqual(LOOPS);
  });

  it('saves under the key tonika.loops', () => {
    saveLoops(storage, LOOPS);
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(LOOPS);
  });

  it('loads empty loops when the saved text is not JSON', () => {
    storage.setItem(KEY, '{not json');
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it('loads loops saved before bars could be cut, with no cuts', () => {
    const old = Object.fromEntries(Object.entries(LOOPS).filter(([key]) => key !== 'cuts'));
    storage.setItem(KEY, JSON.stringify(old));
    expect(loadLoops(storage)).toEqual({ ...LOOPS, cuts: [] });
  });

  it('accepts the bpm limits, drum hits of length 0 and cuts from 0', () => {
    saveLoops(storage, withNote({ duration: 0 }));
    expect(loadLoops(storage)).toEqual(withNote({ duration: 0 }));
    saveLoops(storage, withLoops({ bpm: 40 }));
    expect(loadLoops(storage).bpm).toBe(40);
    saveLoops(storage, withLoops({ bpm: 240 }));
    expect(loadLoops(storage).bpm).toBe(240);
    saveLoops(storage, withLoops({ cuts: [0, 1] }));
    expect(loadLoops(storage).cuts).toEqual([0, 1]);
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['a bpm below the limit', withLoops({ bpm: 39 })],
    ['a bpm above the limit', withLoops({ bpm: 241 })],
    ['a fractional bpm', withLoops({ bpm: 90.5 })],
    ['a bpm that is text', withLoops({ bpm: '90' })],
    ['an unknown signature', withLoops({ signature: '5/4' })],
    ['an unknown quantize', withLoops({ quantize: '1/32' })],
    ['cuts that are not an array', withLoops({ cuts: 2 })],
    ['a negative cut', withLoops({ cuts: [-1] })],
    ['a fractional cut', withLoops({ cuts: [1.5] })],
    ['a cut that is text', withLoops({ cuts: ['1'] })],
    ['cuts that are not ascending', withLoops({ cuts: [3, 1] })],
    ['a cut repeated', withLoops({ cuts: [2, 2] })],
    ['layers that are not an array', withLoops({ layers: {} })],
    ['a layer that is null', withLoops({ layers: [null] })],
    ['an empty layer name', withLayer({ name: '' })],
    ['a layer name that is a number', withLayer({ name: 4 })],
    ['zero bars', withLayer({ bars: 0 })],
    ['fractional bars', withLayer({ bars: 1.5 })],
    ['a muted flag that is not boolean', withLayer({ muted: 1 })],
    ['a solo flag that is not boolean', withLayer({ solo: 'no' })],
    ['notes that are not an array', withLayer({ notes: null })],
    ['a negative tick', withNote({ tick: -1 })],
    ['a fractional tick', withNote({ tick: 0.5 })],
    ['a negative duration', withNote({ duration: -1 })],
    ['a fractional duration', withNote({ duration: 1.5 })],
    ['a pitch above 127', withNote({ pitch: 128 })],
    ['a negative pitch', withNote({ pitch: -1 })],
    ['a fractional pitch', withNote({ pitch: 60.5 })],
    ['a drum flag that is not boolean', withNote({ drum: 0 })],
    ['a velocity above 1', withNote({ velocity: 1.1 })],
    ['a negative velocity', withNote({ velocity: -0.1 })],
    ['a velocity that is text', withNote({ velocity: '1' })],
  ])('loads empty loops for %s', (_name, saved) => {
    storage.setItem(KEY, JSON.stringify(saved));
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it('rejects everything when only one of several layers is invalid', () => {
    saveLoops(storage, withLoops({ layers: [LAYER, { ...LAYER, bars: 0 }] }));
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });
});
