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
  from: 768,
  end: 3,
  notes: [
    { tick: 0, duration: 190, pitch: 60, drum: false, velocity: 0.8 },
    { tick: 768, duration: 1, pitch: 3, drum: true, velocity: 1 },
  ],
};

const LOOPS: SavedLoops = {
  bpm: 120,
  signature: '6/8',
  quantize: '1/16',
  cuts: [1, 4],
  startBar: 2,
  region: { from: 1, to: 3 },
  layers: [LAYER],
};

const withLoops = (change: object) => ({ ...LOOPS, ...change });
const withRegion = (change: object) => withLoops({ region: { ...LOOPS.region, ...change } });
const withLayer = (change: object) => withLoops({ layers: [{ ...LAYER, ...change }] });
const withNote = (change: object) => withLayer({ notes: [{ ...LAYER.notes[0], ...change }] });

/** `object` without the given keys. */
const without = (object: object, ...keys: string[]) => Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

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

  it('has no layers, cuts or region and starts at bar 1 by default', () => {
    expect(EMPTY_LOOPS).toEqual({
      bpm: 90,
      signature: '4/4',
      quantize: '1/8',
      cuts: [],
      startBar: 0,
      region: null,
      layers: [],
    });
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

  it('loads loops saved before cuts and clips with no cuts, start at bar 1, no region, and clips from 0 to the end', () => {
    const old = { ...without(LOOPS, 'cuts', 'startBar', 'region'), layers: [without(LAYER, 'from', 'end')] };
    storage.setItem(KEY, JSON.stringify(old));
    expect(loadLoops(storage)).toEqual({
      ...LOOPS,
      cuts: [],
      startBar: 0,
      region: null,
      layers: [{ ...LAYER, from: 0, end: null }],
    });
  });

  it('accepts the bpm limits, drum hits of length 0, cuts and start bar from 0, an open clip end and a one bar region', () => {
    saveLoops(storage, withNote({ duration: 0 }));
    expect(loadLoops(storage)).toEqual(withNote({ duration: 0 }));
    saveLoops(storage, withLoops({ bpm: 40 }));
    expect(loadLoops(storage).bpm).toBe(40);
    saveLoops(storage, withLoops({ bpm: 240 }));
    expect(loadLoops(storage).bpm).toBe(240);
    saveLoops(storage, withLoops({ cuts: [0, 1], startBar: 0 }));
    expect(loadLoops(storage)).toMatchObject({ cuts: [0, 1], startBar: 0 });
    saveLoops(storage, withLayer({ from: 0, end: null }));
    expect(loadLoops(storage).layers[0]).toMatchObject({ from: 0, end: null });
    saveLoops(storage, withRegion({ from: 0, to: 1 }));
    expect(loadLoops(storage).region).toEqual({ from: 0, to: 1 });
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
    ['a negative start bar', withLoops({ startBar: -1 })],
    ['a fractional start bar', withLoops({ startBar: 1.5 })],
    ['a start bar that is text', withLoops({ startBar: '1' })],
    ['a region that is not an object', withLoops({ region: 3 })],
    ['a region starting before bar 1', withRegion({ from: -1 })],
    ['a region of no bars', withRegion({ from: 2, to: 2 })],
    ['a region ending before it starts', withRegion({ from: 3, to: 1 })],
    ['a fractional region end', withRegion({ to: 2.5 })],
    ['a region end that is text', withRegion({ to: '3' })],
    ['layers that are not an array', withLoops({ layers: {} })],
    ['a layer that is null', withLoops({ layers: [null] })],
    ['an empty layer name', withLayer({ name: '' })],
    ['a layer name that is a number', withLayer({ name: 4 })],
    ['zero bars', withLayer({ bars: 0 })],
    ['fractional bars', withLayer({ bars: 1.5 })],
    ['a muted flag that is not boolean', withLayer({ muted: 1 })],
    ['a solo flag that is not boolean', withLayer({ solo: 'no' })],
    ['a negative clip start', withLayer({ from: -768 })],
    ['a fractional clip start', withLayer({ from: 1.5 })],
    ['a clip start that is text', withLayer({ from: '0' })],
    ['a clip end of bar 0', withLayer({ end: 0 })],
    ['a fractional clip end', withLayer({ end: 2.5 })],
    ['a clip end that is text', withLayer({ end: '2' })],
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
