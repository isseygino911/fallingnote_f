import type { Sound } from '../clock/sounds.ts';
import { isSound } from '../clock/sounds.ts';
import type { Span } from './looper.ts';
import { MAX_BPM, MAX_OCTAVE, MIN_BPM } from './looper.ts';
import type { LoopNote, Quantize, TimeSignature } from './loops.ts';
import { QUANTIZE, TIME_SIGNATURES } from './loops.ts';
import { whole } from './sheetStore.ts';

const STORAGE_KEY = 'tonika.loops';
const SONGS_KEY = 'tonika.songs';

export interface SavedLayer {
  name: string;
  bars: number;
  notes: LoopNote[];
  muted: boolean;
  solo: boolean;
  /** the source tick its first pass begins at */
  from: number;
  /** the source bar its clip ends before; null when untrimmed */
  end: number | null;
  /** older saves only: went round to the song's end; read in, its repeats are written out as copies */
  repeat?: boolean;
  /** played this many octaves up (positive) or down (negative); 0 as written */
  octave: number;
  /** 0–1 */
  volume: number;
  /** the sustain pedal is down */
  pedal: boolean;
  /** what its notes play as */
  sound: Sound;
}

/** Saves before 2 lack it; from 2 on a clip plays once and repeats are saved as copies. */
export const LOOPS_VERSION = 2;

/** The loops and the beat they keep, as kept across reloads. */
export interface SavedLoops {
  version: number;
  bpm: number;
  signature: TimeSignature;
  quantize: Quantize;
  /** source bars cut from the timeline, ascending */
  cuts: number[];
  /** the timeline bar Play starts from */
  startBar: number;
  region: Span | null;
  /** what the keyboard plays as */
  keyboardSound: Sound;
  layers: SavedLayer[];
}

/** Loops saved under a name, to open again later. */
export interface SavedSong {
  name: string;
  loops: SavedLoops;
}

export const EMPTY_LOOPS: SavedLoops = {
  version: LOOPS_VERSION,
  bpm: 90,
  signature: '4/4',
  quantize: '1/8',
  cuts: [],
  startBar: 0,
  region: null,
  keyboardSound: 'piano',
  layers: [],
};

/** What loops saved before cuts and clips were kept lack. */
const OLDER = { version: 1, cuts: [], startBar: 0, region: null, keyboardSound: 'piano' };
const OLDER_LAYER = { from: 0, end: null, octave: 0, volume: 1, pedal: false, sound: 'piano' };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isNote = (value: unknown): value is LoopNote => {
  const note = value as LoopNote;
  return (
    typeof note === 'object' &&
    note !== null &&
    whole(note.tick, 0) &&
    whole(note.duration, 0) &&
    whole(note.pitch, 0, 127) &&
    typeof note.drum === 'boolean' &&
    typeof note.velocity === 'number' &&
    note.velocity >= 0 &&
    note.velocity <= 1
  );
};

const isLayer = (value: unknown): value is SavedLayer => {
  const layer = value as SavedLayer;
  return (
    typeof layer === 'object' &&
    layer !== null &&
    typeof layer.name === 'string' &&
    layer.name.trim() !== '' &&
    whole(layer.bars, 1) &&
    Array.isArray(layer.notes) &&
    layer.notes.every(isNote) &&
    typeof layer.muted === 'boolean' &&
    typeof layer.solo === 'boolean' &&
    whole(layer.from, 0) &&
    (layer.end === null || whole(layer.end, 1)) &&
    (layer.repeat === undefined || typeof layer.repeat === 'boolean') &&
    whole(layer.octave, -MAX_OCTAVE, MAX_OCTAVE) &&
    typeof layer.volume === 'number' &&
    layer.volume >= 0 &&
    layer.volume <= 1 &&
    typeof layer.pedal === 'boolean' &&
    isSound(layer.sound)
  );
};

const isLoops = (value: unknown): value is SavedLoops => {
  const loops = value as SavedLoops;
  return (
    typeof loops === 'object' &&
    loops !== null &&
    whole(loops.version, 1, LOOPS_VERSION) &&
    whole(loops.bpm, MIN_BPM, MAX_BPM) &&
    TIME_SIGNATURES.includes(loops.signature) &&
    QUANTIZE.includes(loops.quantize) &&
    Array.isArray(loops.cuts) &&
    loops.cuts.every((cut, i) => whole(cut, 0) && (i === 0 || cut > loops.cuts[i - 1])) &&
    whole(loops.startBar, 0) &&
    (loops.region === null ||
      (isObject(loops.region) && whole(loops.region.from, 0) && whole(loops.region.to, loops.region.from + 1))) &&
    isSound(loops.keyboardSound) &&
    Array.isArray(loops.layers) &&
    loops.layers.every(isLayer)
  );
};

/** `saved` as loops, older saves filled in; null when it is not loops. */
function asLoops(saved: unknown): SavedLoops | null {
  // older saves lack what came later; fill it in
  if (isObject(saved)) {
    for (const [key, value] of Object.entries(OLDER)) if (!(key in saved)) saved[key] = value;
    if (Array.isArray(saved.layers))
      for (const layer of saved.layers) {
        if (!isObject(layer)) continue;
        Object.assign(layer, { ...OLDER_LAYER, ...layer });
        // before version 2 a clip saved without `repeat` went round to the song's end; from 2 none repeats
        if (saved.version === 1) layer.repeat ??= true;
        else delete layer.repeat;
        // recordings once kept the clock's fractional ticks
        if (Array.isArray(layer.notes)) for (const note of layer.notes) if (isObject(note)) wholeTicks(note);
      }
  }
  return isLoops(saved) ? saved : null;
}

function wholeTicks(note: Record<string, unknown>) {
  if (typeof note.tick === 'number') note.tick = Math.round(note.tick);
  if (typeof note.duration === 'number') note.duration = Math.round(note.duration);
}

const read = (storage: Storage, key: string): unknown => {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};

/** The loops saved in `storage`; none when there are none or they are not loops. */
export const loadLoops = (storage: Storage): SavedLoops => asLoops(read(storage, STORAGE_KEY)) ?? EMPTY_LOOPS;

export function saveLoops(storage: Storage, loops: SavedLoops) {
  storage.setItem(STORAGE_KEY, JSON.stringify(loops));
}

/** The songs saved in `storage`, by name; any that are not songs are left out. */
export function loadSongs(storage: Storage): SavedSong[] {
  const saved = read(storage, SONGS_KEY);
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((song: unknown) => {
    if (!isObject(song) || typeof song.name !== 'string' || !song.name.trim()) return [];
    const loops = asLoops(song.loops);
    return loops ? [{ name: song.name, loops }] : [];
  });
}

/** Saves `loops` as the song `name`, in place of one of that name; returns the songs now saved. */
export function saveSong(storage: Storage, name: string, loops: SavedLoops): SavedSong[] {
  const songs = loadSongs(storage).filter((song) => song.name !== name);
  return writeSongs(
    storage,
    [...songs, { name, loops }].sort((a, b) => a.name.localeCompare(b.name)),
  );
}

/** Deletes the song `name`; returns the songs left. */
export const deleteSong = (storage: Storage, name: string): SavedSong[] =>
  writeSongs(
    storage,
    loadSongs(storage).filter((song) => song.name !== name),
  );

function writeSongs(storage: Storage, songs: SavedSong[]) {
  storage.setItem(SONGS_KEY, JSON.stringify(songs));
  return songs;
}
