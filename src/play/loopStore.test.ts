import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adoptOldSheet,
  deleteSong,
  EMPTY_LOOPS,
  loadLoops,
  loadOpenName,
  loadSongs,
  LOOPS_VERSION,
  projectPrint,
  saveLoops,
  saveOpenName,
  saveSong,
} from './loopStore.ts';
import type { SavedLayer, SavedLoops } from './loopStore.ts';

// loopStore reads only the bpm limits from looper, which imports tone but uses it at call time
vi.mock('tone', () => ({}));

const KEY = 'tonika.loops';
const SONGS_KEY = 'tonika.songs';

const LAYER: SavedLayer = {
  name: 'Bass',
  bars: 2,
  muted: true,
  solo: false,
  from: 768,
  end: 3,
  octave: 1,
  semitones: -3,
  volume: 0.5,
  pan: -0.5,
  reverb: 0.4,
  drums: false,
  pedal: true,
  sound: 'violin',
  notes: [
    { tick: 0, duration: 190, pitch: 60, drum: false, velocity: 0.8 },
    { tick: 768, duration: 1, pitch: 3, drum: true, velocity: 1 },
  ],
};

const LOOPS: SavedLoops = {
  version: LOOPS_VERSION,
  bpm: 120,
  signature: '6/8',
  quantize: '1/16',
  cuts: [1, 4],
  startBar: 2,
  region: { from: 1, to: 3 },
  keyboardSound: 'strings',
  key: { tonic: 9, mode: 'minor' },
  swing: 62,
  layers: [LAYER],
};

const withLoops = (change: object) => ({ ...LOOPS, ...change });
const withRegion = (change: object) => withLoops({ region: { ...LOOPS.region, ...change } });
const withLayer = (change: object) => withLoops({ layers: [{ ...LAYER, ...change }] });
const withNote = (change: object) => withLayer({ notes: [{ ...LAYER.notes[0], ...change }] });
/** Loops of the first version, whose layers could go round to the song's end: they saved `repeat`. */
const withVersion1Layer = (change: object) => withLoops({ version: 1, layers: [{ ...LAYER, ...change }] });

/** `object` without the given keys. */
const without = (object: object, ...keys: string[]) =>
  Object.fromEntries(Object.entries(object).filter(([key]) => !keys.includes(key)));

/** Loops as saved before versions, cuts, clips, repeat, octaves, volume and the pedal existed. */
const OLD_LOOPS = {
  ...without(LOOPS, 'version', 'cuts', 'startBar', 'region'),
  layers: [without(LAYER, 'from', 'end', 'octave', 'volume', 'pedal')],
};
/** What `OLD_LOOPS` load as: version 1, its loops went round to the song's end, so they repeat. */
const OLD_LOOPS_LOADED: SavedLoops = {
  ...LOOPS,
  version: 1,
  cuts: [],
  startBar: 0,
  region: null,
  layers: [
    {
      ...LAYER,
      from: 0,
      end: null,
      repeat: true,
      octave: 0,
      volume: 1,
      pedal: false,
    },
  ],
};

/** Loops whose note starts and lasts a fraction of a tick, as recorded from the transport's clock once did. */
const FRACTIONAL = withNote({ tick: 10.4, duration: 190.6 });
/** What `FRACTIONAL` load as: whole ticks. */
const FRACTIONAL_LOADED = withNote({ tick: 10, duration: 191 });

/** A Storage that keeps its items in memory. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  } as Storage;
}

describe('loopStore', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = memoryStorage();
  });

  it('has no layers, cuts or region and starts at bar 1 by default, in the current version', () => {
    expect(EMPTY_LOOPS).toEqual({
      version: LOOPS_VERSION,
      bpm: 90,
      signature: '4/4',
      quantize: '1/8',
      cuts: [],
      startBar: 0,
      region: null,
      keyboardSound: 'piano',
      key: null,
      swing: 50,
      layers: [],
    });
  });

  it('loads empty loops when nothing is saved', () => {
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it('keeps how far quantize moved a note, and turns away one that is not whole ticks', () => {
    const late = (value: unknown) => withLoops({ layers: [{ ...LAYER, notes: [{ ...LAYER.notes[0], late: value }] }] });
    storage.setItem(KEY, JSON.stringify(late(-12)));
    expect(loadLoops(storage).layers[0].notes[0].late).toBe(-12);
    storage.setItem(KEY, JSON.stringify(late(1.5)));
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it('round-trips saved loops, which have no repeat to keep', () => {
    saveLoops(storage, LOOPS);
    expect(loadLoops(storage)).toEqual(LOOPS);
    expect(loadLoops(storage).layers[0]).not.toHaveProperty('repeat');
  });

  it('saves under the key tonika.loops', () => {
    saveLoops(storage, LOOPS);
    expect(JSON.parse(storage.getItem(KEY)!)).toEqual(LOOPS);
  });

  it('loads empty loops when the saved text is not JSON', () => {
    storage.setItem(KEY, '{not json');
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it('loads older loops as version 1 with no cuts, start at bar 1, no region, clips from 0 to the end that repeat, octave 0, full volume and no pedal', () => {
    storage.setItem(KEY, JSON.stringify(OLD_LOOPS));
    expect(loadLoops(storage)).toEqual(OLD_LOOPS_LOADED);
  });

  it('loads a version 1 layer saved without repeat as repeating, keeping the rest of what it saved', () => {
    storage.setItem(KEY, JSON.stringify(withLoops({ version: 1 })));
    expect(loadLoops(storage)).toEqual(withVersion1Layer({ repeat: true }));
  });

  it('keeps the repeat a version 1 layer saved, on or off', () => {
    saveLoops(storage, withVersion1Layer({ repeat: false }) as SavedLoops);
    expect(loadLoops(storage).layers[0].repeat).toBe(false);
    saveLoops(storage, withVersion1Layer({ repeat: true }) as SavedLoops);
    expect(loadLoops(storage).layers[0].repeat).toBe(true);
  });

  it('drops the repeat of a current version layer: a clip plays once, repeats are saved as copies', () => {
    storage.setItem(KEY, JSON.stringify(withLayer({ repeat: true })));
    const [layer] = loadLoops(storage).layers;
    expect(layer).not.toHaveProperty('repeat');
    expect(loadLoops(storage)).toEqual(LOOPS);
  });

  it('rounds the fractional ticks and durations of notes to whole ticks and loads them', () => {
    storage.setItem(KEY, JSON.stringify(FRACTIONAL));
    expect(loadLoops(storage)).toEqual(FRACTIONAL_LOADED);
  });

  it('rounds a drum hit a fraction of a tick long to 0, not to a minimum', () => {
    storage.setItem(KEY, JSON.stringify(withNote({ drum: true, duration: 0.4 })));
    expect(loadLoops(storage).layers[0].notes[0]).toMatchObject({
      drum: true,
      duration: 0,
    });
  });

  it('accepts the bpm limits, drum hits of length 0, cuts and start bar from 0, an open clip end, a one bar region, every octave up to two either way, volume 0 to 1 and the pedal up', () => {
    saveLoops(storage, withNote({ duration: 0 }) as SavedLoops);
    expect(loadLoops(storage)).toEqual(withNote({ duration: 0 }));
    saveLoops(storage, withLoops({ bpm: 40 }));
    expect(loadLoops(storage).bpm).toBe(40);
    saveLoops(storage, withLoops({ bpm: 240 }));
    expect(loadLoops(storage).bpm).toBe(240);
    saveLoops(storage, withLoops({ cuts: [0, 1], startBar: 0 }));
    expect(loadLoops(storage)).toMatchObject({ cuts: [0, 1], startBar: 0 });
    saveLoops(storage, withLayer({ from: 0, end: null }) as SavedLoops);
    expect(loadLoops(storage).layers[0]).toMatchObject({ from: 0, end: null });
    saveLoops(storage, withRegion({ from: 0, to: 1 }) as SavedLoops);
    expect(loadLoops(storage).region).toEqual({ from: 0, to: 1 });
    for (const octave of [-2, -1, 0, 1, 2]) {
      saveLoops(storage, withLayer({ octave }) as SavedLoops);
      expect(loadLoops(storage).layers[0].octave).toBe(octave);
    }
    for (const volume of [0, 0.25, 1]) {
      saveLoops(storage, withLayer({ volume }) as SavedLoops);
      expect(loadLoops(storage).layers[0].volume).toBe(volume);
    }
    saveLoops(storage, withLayer({ pedal: false }) as SavedLoops);
    expect(loadLoops(storage).layers[0].pedal).toBe(false);
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['a version below 1', withLoops({ version: 0 })],
    ['a version this app does not know', withLoops({ version: LOOPS_VERSION + 1 })],
    ['a fractional version', withLoops({ version: 1.5 })],
    ['a version that is text', withLoops({ version: '2' })],
    ['a version that is null', withLoops({ version: null })],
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
    ['a version 1 repeat flag that is text', withVersion1Layer({ repeat: 'yes' })],
    ['a version 1 repeat flag that is a number', withVersion1Layer({ repeat: 1 })],
    ['an octave of 3', withLayer({ octave: 3 })],
    ['an octave of -3', withLayer({ octave: -3 })],
    ['a fractional octave', withLayer({ octave: 1.5 })],
    ['an octave that is text', withLayer({ octave: '1' })],
    ['a volume below 0', withLayer({ volume: -0.1 })],
    ['a volume above 1', withLayer({ volume: 1.1 })],
    ['a volume that is text', withLayer({ volume: '1' })],
    ['a pedal that is text', withLayer({ pedal: 'yes' })],
    ['a pedal that is a number', withLayer({ pedal: 1 })],
    ['notes that are not an array', withLayer({ notes: null })],
    ['a negative tick', withNote({ tick: -1 })],
    ['a tick that is text', withNote({ tick: '10' })],
    ['a negative duration', withNote({ duration: -1 })],
    ['a duration that is text', withNote({ duration: '190' })],
    ['a duration that is missing', withNote({ duration: undefined })],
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
    saveLoops(storage, withLoops({ layers: [LAYER, { ...LAYER, bars: 0 }] }) as SavedLoops);
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it.each(['piano', 'violin', 'strings', 'mellotron', 'bass'])(
    'round-trips the sound %s, of a layer and of the keyboard',
    (sound) => {
      saveLoops(
        storage,
        withLoops({
          keyboardSound: sound,
          layers: [{ ...LAYER, sound }],
        }) as SavedLoops,
      );
      expect(loadLoops(storage)).toMatchObject({
        keyboardSound: sound,
        layers: [{ sound }],
      });
    },
  );

  it('loads a layer saved without a sound as the piano, keeping the rest of what it saved', () => {
    storage.setItem(KEY, JSON.stringify(withLayer({ sound: undefined })));
    expect(loadLoops(storage)).toEqual(withLayer({ sound: 'piano' }));
  });

  it('loads loops saved without a keyboard sound as the piano, keeping the rest of what they saved', () => {
    storage.setItem(KEY, JSON.stringify(without(LOOPS, 'keyboardSound')));
    expect(loadLoops(storage)).toEqual(withLoops({ keyboardSound: 'piano' }));
  });

  it('loads a song saved without sounds as the piano', () => {
    storage.setItem(
      SONGS_KEY,
      JSON.stringify([
        {
          name: 'Old',
          loops: {
            ...without(LOOPS, 'keyboardSound'),
            layers: [without(LAYER, 'sound')],
          },
        },
      ]),
    );
    const [song] = loadSongs(storage);
    expect(song.loops.keyboardSound).toBe('piano');
    expect(song.loops.layers[0].sound).toBe('piano');
  });

  it.each([
    ['a layer sound that is not one of ours', withLayer({ sound: 'banjo' })],
    ['a layer sound that is a number', withLayer({ sound: 4 })],
    ['a layer sound that is null', withLayer({ sound: null })],
    ['a layer sound with the wrong case', withLayer({ sound: 'Piano' })],
    ['a keyboard sound that is not one of ours', withLoops({ keyboardSound: 'banjo' })],
    ['a keyboard sound that is null', withLoops({ keyboardSound: null })],
    ['a keyboard sound that is a number', withLoops({ keyboardSound: 0 })],
  ])('loads empty loops for %s', (_name, saved) => {
    storage.setItem(KEY, JSON.stringify(saved));
    expect(loadLoops(storage)).toEqual(EMPTY_LOOPS);
  });

  it('leaves out a song with an unknown sound, keeping the others', () => {
    storage.setItem(
      SONGS_KEY,
      JSON.stringify([
        { name: 'Good', loops: LOOPS },
        { name: 'Odd layer', loops: withLayer({ sound: 'banjo' }) },
        { name: 'Odd keyboard', loops: withLoops({ keyboardSound: 'banjo' }) },
      ]),
    );
    expect(loadSongs(storage)).toEqual([{ name: 'Good', loops: LOOPS }]);
  });

  describe('songs', () => {
    const SLOW: SavedLoops = { ...LOOPS, bpm: 60 };

    it('loads no songs when none are saved', () => {
      expect(loadSongs(storage)).toEqual([]);
    });

    it('loads no songs when the saved text is not JSON or not a list', () => {
      storage.setItem(SONGS_KEY, '{not json');
      expect(loadSongs(storage)).toEqual([]);
      storage.setItem(SONGS_KEY, JSON.stringify({ name: 'Blues', loops: LOOPS }));
      expect(loadSongs(storage)).toEqual([]);
    });

    it('saves a song under the key tonika.songs and loads it back', () => {
      saveSong(storage, 'Blues', LOOPS);
      expect(JSON.parse(storage.getItem(SONGS_KEY)!)).toEqual([{ name: 'Blues', loops: LOOPS }]);
      expect(loadSongs(storage)).toEqual([{ name: 'Blues', loops: LOOPS }]);
    });

    it('answers the songs now saved, sorted by name', () => {
      saveSong(storage, 'Zed', LOOPS);
      saveSong(storage, 'alpha', SLOW);
      const songs = saveSong(storage, 'Mid', LOOPS);
      expect(songs.map((song) => song.name)).toEqual(['alpha', 'Mid', 'Zed']);
      expect(loadSongs(storage)).toEqual(songs);
    });

    it('replaces the song of the same name', () => {
      saveSong(storage, 'Blues', LOOPS);
      const songs = saveSong(storage, 'Blues', SLOW);
      expect(songs).toEqual([{ name: 'Blues', loops: SLOW }]);
      expect(loadSongs(storage)).toEqual(songs);
    });

    it('leaves out songs that are not songs', () => {
      storage.setItem(
        SONGS_KEY,
        JSON.stringify([
          { name: 'Good', loops: LOOPS },
          { loops: LOOPS },
          { name: '   ', loops: LOOPS },
          { name: 4, loops: LOOPS },
          { name: 'Bad loops', loops: withLoops({ bpm: 5 }) },
          { name: 'Bad duration', loops: withNote({ duration: -1 }) },
          { name: 'Bad volume', loops: withLayer({ volume: 2 }) },
          { name: 'Bad repeat', loops: withVersion1Layer({ repeat: 'yes' }) },
          { name: 'Bad version', loops: withLoops({ version: 3 }) },
          { name: 'No loops' },
          null,
          'Blues',
        ]),
      );
      expect(loadSongs(storage)).toEqual([{ name: 'Good', loops: LOOPS }]);
    });

    it('loads the loops of an older song with what came later filled in', () => {
      storage.setItem(SONGS_KEY, JSON.stringify([{ name: 'Old', loops: OLD_LOOPS }]));
      expect(loadSongs(storage)).toEqual([{ name: 'Old', loops: OLD_LOOPS_LOADED }]);
    });

    it('loads a version 1 song with the repeat its layers saved', () => {
      storage.setItem(SONGS_KEY, JSON.stringify([{ name: 'Round', loops: withVersion1Layer({ repeat: false }) }]));
      expect(loadSongs(storage)[0].loops.layers[0].repeat).toBe(false);
    });

    it('rounds the fractional ticks and durations of a song to whole ticks and keeps it', () => {
      storage.setItem(SONGS_KEY, JSON.stringify([{ name: 'Sloppy', loops: FRACTIONAL }]));
      expect(loadSongs(storage)).toEqual([{ name: 'Sloppy', loops: FRACTIONAL_LOADED }]);
    });

    it('does not touch the loops saved for reload', () => {
      saveLoops(storage, LOOPS);
      saveSong(storage, 'Blues', SLOW);
      expect(loadLoops(storage)).toEqual(LOOPS);
    });

    it('deletes a song and answers the songs left', () => {
      saveSong(storage, 'Blues', LOOPS);
      saveSong(storage, 'Waltz', SLOW);
      const songs = deleteSong(storage, 'Blues');
      expect(songs).toEqual([{ name: 'Waltz', loops: SLOW }]);
      expect(loadSongs(storage)).toEqual(songs);
    });

    it('leaves the songs as they are when deleting a name that is not saved', () => {
      saveSong(storage, 'Blues', LOOPS);
      expect(deleteSong(storage, 'Waltz')).toEqual([{ name: 'Blues', loops: LOOPS }]);
    });
  });

  describe('the open project', () => {
    it('has no name until one is kept', () => {
      expect(loadOpenName(storage)).toBe('');
      saveOpenName(storage, 'Blues');
      expect(loadOpenName(storage)).toBe('Blues');
    });

    it('reads the same however the keys of a save are ordered', () => {
      const shuffled = {
        ...LOOPS,
        layers: [Object.fromEntries(Object.entries(LAYER).reverse()) as unknown as SavedLayer],
      };
      expect(projectPrint(shuffled)).toBe(projectPrint(LOOPS));
    });

    it('reads differently once a track, the tempo or the meter changes, and not for where Play starts', () => {
      expect(projectPrint(withLayer({ volume: 0.6 }))).not.toBe(projectPrint(LOOPS));
      expect(projectPrint(withLoops({ bpm: 121 }))).not.toBe(projectPrint(LOOPS));
      expect(projectPrint(withLoops({ signature: '3/4' }))).not.toBe(projectPrint(LOOPS));
      expect(projectPrint(withLoops({ startBar: 0 }))).toBe(projectPrint(LOOPS));
    });
  });

  describe('adoptOldSheet', () => {
    const SHEET = 'tonika.sheet';
    // two quarter notes, the second ending the first bar of 3/4 and a sixteenth more
    const OLD = {
      bpm: 72,
      signature: '3/4',
      notes: [
        { id: 'n1', pitch: 60, start: 0, length: 4 },
        { id: 'n2', pitch: 61, start: 9, length: 4, flat: true },
      ],
    };

    it('leaves the loops as they are with no old sheet', () => {
      expect(adoptOldSheet(storage, LOOPS, 192)).toBe(LOOPS);
    });

    it('gives an empty project the sheet as a track, with its tempo and meter', () => {
      storage.setItem(SHEET, JSON.stringify(OLD));
      const loops = adoptOldSheet(storage, EMPTY_LOOPS, 192);
      expect(loops).toMatchObject({ bpm: 72, signature: '3/4' });
      expect(loops.layers).toHaveLength(1);
      expect(loops.layers[0]).toMatchObject({
        name: 'Sheet',
        bars: 2,
        drums: false,
        notes: [
          { tick: 0, duration: 192, pitch: 60, drum: false },
          { tick: 432, duration: 192, pitch: 61, drum: false, flat: true },
        ],
      });
    });

    it("adds the track after a project's own, which keeps its tempo and meter", () => {
      storage.setItem(SHEET, JSON.stringify(OLD));
      const loops = adoptOldSheet(storage, LOOPS, 192);
      expect(loops).toMatchObject({ bpm: 120, signature: '6/8' });
      expect(loops.layers.map((layer) => layer.name)).toEqual(['Bass', 'Sheet']);
    });

    it('takes the sheet out of storage, so it is adopted once', () => {
      storage.setItem(SHEET, JSON.stringify(OLD));
      adoptOldSheet(storage, EMPTY_LOOPS, 192);
      expect(storage.getItem(SHEET)).toBeNull();
    });

    it.each([
      ['an empty sheet', { ...OLD, notes: [] }],
      ['a sheet with a note that is not one', { ...OLD, notes: [{ pitch: 'C' }] }],
      ['what is not a sheet', 'nonsense'],
    ])('leaves the loops as they are for %s', (_, sheet) => {
      storage.setItem(SHEET, JSON.stringify(sheet));
      expect(adoptOldSheet(storage, LOOPS, 192)).toBe(LOOPS);
    });
  });
});
