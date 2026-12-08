import type { Span } from './looper.ts';
import { MAX_BPM, MIN_BPM } from './looper.ts';
import type { LoopNote, Quantize, TimeSignature } from './loops.ts';
import { QUANTIZE, TIME_SIGNATURES } from './loops.ts';
import { whole } from './sheetStore.ts';

const STORAGE_KEY = 'tonika.loops';

export interface SavedLayer {
  name: string;
  bars: number;
  notes: LoopNote[];
  muted: boolean;
  solo: boolean;
  /** the source tick its first pass begins at */
  from: number;
  /** the source bar its clip ends before; null to run to the song's end */
  end: number | null;
}

/** The loops and the beat they keep, as kept across reloads. */
export interface SavedLoops {
  bpm: number;
  signature: TimeSignature;
  quantize: Quantize;
  /** source bars cut from the timeline, ascending */
  cuts: number[];
  /** the timeline bar Play starts from */
  startBar: number;
  region: Span | null;
  layers: SavedLayer[];
}

export const EMPTY_LOOPS: SavedLoops = {
  bpm: 90,
  signature: '4/4',
  quantize: '1/8',
  cuts: [],
  startBar: 0,
  region: null,
  layers: [],
};

/** What loops saved before cuts and clips were kept lack. */
const OLDER = { cuts: [], startBar: 0, region: null };
const OLDER_LAYER = { from: 0, end: null };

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
    (layer.end === null || whole(layer.end, 1))
  );
};

const isLoops = (value: unknown): value is SavedLoops => {
  const loops = value as SavedLoops;
  return (
    typeof loops === 'object' &&
    loops !== null &&
    whole(loops.bpm, MIN_BPM, MAX_BPM) &&
    TIME_SIGNATURES.includes(loops.signature) &&
    QUANTIZE.includes(loops.quantize) &&
    Array.isArray(loops.cuts) &&
    loops.cuts.every((cut, i) => whole(cut, 0) && (i === 0 || cut > loops.cuts[i - 1])) &&
    whole(loops.startBar, 0) &&
    (loops.region === null ||
      (isObject(loops.region) && whole(loops.region.from, 0) && whole(loops.region.to, loops.region.from + 1))) &&
    Array.isArray(loops.layers) &&
    loops.layers.every(isLayer)
  );
};

/** The loops saved in `storage`; none when there are none or they are not loops. */
export function loadLoops(storage: Storage): SavedLoops {
  try {
    const saved: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null');
    // older saves lack what came later; fill it in
    if (isObject(saved)) {
      for (const [key, value] of Object.entries(OLDER)) if (!(key in saved)) saved[key] = value;
      if (Array.isArray(saved.layers))
        for (const layer of saved.layers) if (isObject(layer)) Object.assign(layer, { ...OLDER_LAYER, ...layer });
    }
    return isLoops(saved) ? saved : EMPTY_LOOPS;
  } catch {
    return EMPTY_LOOPS;
  }
}

export function saveLoops(storage: Storage, loops: SavedLoops) {
  storage.setItem(STORAGE_KEY, JSON.stringify(loops));
}
