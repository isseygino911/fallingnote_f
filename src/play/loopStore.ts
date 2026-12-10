import type { Sound } from '../clock/sounds.ts';
import type { Key } from '../shared/types.ts';
import { isKey } from './scale.ts';
import { isSound } from '../clock/sounds.ts';
import type { Span } from './looper.ts';
import { DEFAULT_REVERB, MAX_BPM, MAX_OCTAVE, MAX_SEMITONES, MIN_BPM } from './looper.ts';
import type { LoopNote, Quantize, Swing, TimeSignature } from './loops.ts';
import { QUANTIZE, SWINGS, TIME_SIGNATURES, meter } from './loops.ts';

const STORAGE_KEY = 'tonika.loops';
const SONGS_KEY = 'tonika.songs';
const OPEN_KEY = 'tonika.project';
/** Where the Sheet panel kept a song of its own, before it showed a track. */
const OLD_SHEET_KEY = 'tonika.sheet';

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
  /** played this many semitones up or down as well */
  semitones: number;
  /** 0–1 */
  volume: number;
  /** -1 (left) to 1 (right) */
  pan: number;
  /** 0–1, how much of it goes to the reverb */
  reverb: number;
  /** holds only drum hits; an empty track is what it was made as */
  drums: boolean;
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
  /** the key the song is in, which the editors show the scale of; null for none */
  key: Key | null;
  /** how late the off-beat eighths are played */
  swing: Swing;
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
  key: null,
  swing: 50,
  layers: [],
};

/** What loops saved before cuts, clips and the song's key were kept lack. */
const OLDER = {
  version: 1,
  cuts: [],
  startBar: 0,
  region: null,
  keyboardSound: 'piano',
  key: null,
  swing: 50,
};
const OLDER_LAYER = {
  from: 0,
  end: null,
  octave: 0,
  semitones: 0,
  volume: 1,
  pan: 0,
  pedal: false,
  sound: 'piano',
};

const whole = (value: unknown, min: number, max = Infinity) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isNote = (value: unknown): value is LoopNote => {
  const note = value as LoopNote;
  return (
    typeof note === 'object' &&
    note !== null &&
    whole(note.tick, 0) &&
    whole(note.duration, 0) &&
    (note.late === undefined || Number.isInteger(note.late)) &&
    whole(note.pitch, 0, 127) &&
    typeof note.drum === 'boolean' &&
    typeof note.velocity === 'number' &&
    note.velocity >= 0 &&
    note.velocity <= 1
  );
};

const within = (value: unknown, min: number, max: number) => typeof value === 'number' && value >= min && value <= max;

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
    whole(layer.semitones, -MAX_SEMITONES, MAX_SEMITONES) &&
    within(layer.volume, 0, 1) &&
    within(layer.pan, -1, 1) &&
    within(layer.reverb, 0, 1) &&
    typeof layer.drums === 'boolean' &&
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
    isKey(loops.key) &&
    SWINGS.includes(loops.swing) &&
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
        if (Array.isArray(layer.notes)) {
          for (const note of layer.notes) if (isObject(note)) wholeTicks(note);
          // before empty tracks, a track's kind was read from its notes
          layer.drums ??= layer.notes.every((note) => isObject(note) && note.drum === true);
        }
        // before tracks had their own, the instruments shared a room and the drums played dry
        layer.reverb ??= layer.drums ? 0 : DEFAULT_REVERB;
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

/** The name of the project that is open, kept across reloads; '' for one never saved. */
export const loadOpenName = (storage: Storage): string => storage.getItem(OPEN_KEY) ?? '';

export function saveOpenName(storage: Storage, name: string) {
  storage.setItem(OPEN_KEY, name);
}

/** `value` with every object's keys in order, so two saves of the same thing read the same. */
const ordered = (_: string, value: unknown) =>
  isObject(value) && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;

/** What of a project Save keeps and an edit changes, as text to compare: its tracks, tempo and meter. */
export const projectPrint = ({ bpm, signature, cuts, key, swing, layers }: SavedLoops) =>
  JSON.stringify({ bpm, signature, cuts, key, swing, layers }, ordered);

/**
 * `loops` with the song the Sheet panel once kept on its own as a track named Sheet, and that
 * song taken out of `storage`; `loops` as they are when there is none. The song's times are
 * sixteenths, `ppq` ticks a quarter note; an empty project takes its tempo and meter too.
 */
export function adoptOldSheet(storage: Storage, loops: SavedLoops, ppq: number): SavedLoops {
  const sheet = read(storage, OLD_SHEET_KEY);
  storage.removeItem(OLD_SHEET_KEY);
  if (!isObject(sheet) || !Array.isArray(sheet.notes) || !sheet.notes.length || !sheet.notes.every(isObject)) return loops;
  const unit = ppq / 4;
  const notes = sheet.notes.map((note: Record<string, unknown>) => ({
    tick: Number(note.start) * unit,
    duration: Number(note.length) * unit,
    pitch: Number(note.pitch),
    drum: false,
    velocity: 0.8,
    ...(note.flat === true && { flat: true }),
  }));
  const own = loops.layers.length
    ? loops
    : {
        ...loops,
        bpm: sheet.bpm as number,
        signature: sheet.signature as TimeSignature,
      };
  const end = Math.max(...notes.map((note) => note.tick + note.duration));
  const layer = {
    ...OLDER_LAYER,
    name: 'Sheet',
    bars: Math.ceil(end / meter(own.signature, ppq).barTicks),
    notes,
    muted: false,
    solo: false,
    reverb: DEFAULT_REVERB,
    drums: false,
  };
  const adopted = { ...own, layers: [...loops.layers, layer] };
  return isLoops(adopted) ? adopted : loops;
}
