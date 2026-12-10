import type { Sound } from '../clock/sounds.ts';
import type { Layer, SongNote } from './looper.ts';
import type { TimeSignature } from './loops.ts';

/** The General MIDI program each sound is written as. */
export const PROGRAMS: Record<Sound, number> = {
  piano: 0,
  steinway: 0,
  epiano: 4,
  guitar: 25,
  ebass: 33,
  bass: 43,
  violin: 40,
  strings: 48,
  mellotron: 49,
  pad: 89,
  lead: 81,
};

/** The General MIDI drum each pad is written as, in pad order: kick, snare, closed hat, open hat, clap, low tom, high tom, crash. */
export const PAD_DRUMS = [36, 38, 42, 46, 39, 45, 50, 49];

/** MIDI's drum channel (10, from 0). */
export const DRUM_CHANNEL = 9;
/** The channels piano tracks take in turn: all but the drums'; past 15 tracks they share. */
const CHANNELS = Array.from({ length: 16 }, (_, i) => i).filter((i) => i !== DRUM_CHANNEL);

export interface MidiSong {
  bpm: number;
  signature: TimeSignature;
  /** ticks a quarter note lasts, as the notes are counted */
  ppq: number;
  /** the tracks, top to bottom */
  layers: Layer[];
  notes: SongNote[];
}

/** `value` as a MIDI variable-length quantity: 7 bits a byte, high bit set on all but the last. */
function variableLength(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

const word = (value: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (value >> (8 * (bytes - 1 - i))) & 0xff);

const text = (value: string) => [...new TextEncoder().encode(value)];

/** A track chunk from events at absolute ticks, in order, ending with end-of-track. */
function track(events: { tick: number; data: number[] }[]): number[] {
  let last = 0;
  const body = events.flatMap(({ tick, data }) => {
    const delta = variableLength(tick - last);
    last = tick;
    return [...delta, ...data];
  });
  body.push(0, 0xff, 0x2f, 0);
  return [...text('MTrk'), ...word(body.length, 4), ...body];
}

/**
 * The song as a Standard MIDI File (format 1): a first track with the tempo and
 * meter, then one per layer that plays a note, named after it. Piano tracks get
 * their sound's General MIDI program, a channel each; pad hits play on channel 10.
 */
export function midiFile({ bpm, signature, ppq, layers, notes }: MidiSong): Uint8Array<ArrayBuffer> {
  const [beats, unit] = signature.split('/').map(Number);
  const tempo = Math.round(60_000_000 / bpm);
  const conductor = track([
    { tick: 0, data: [0xff, 0x51, 3, ...word(tempo, 3)] },
    { tick: 0, data: [0xff, 0x58, 4, beats, Math.log2(unit), 24, 8] },
  ]);
  // a silent note is left out, so a layer of only those gets no track
  const heard = notes.filter((n) => n.note.velocity * n.layer.volume > 0);
  const playing = layers.filter((layer) => heard.some((n) => n.layer === layer));
  let pianoTracks = 0;
  const tracks = playing.map((layer) => {
    const on = layer.drums ? DRUM_CHANNEL : CHANNELS[pianoTracks++ % CHANNELS.length];
    const named = text(layer.name);
    const events = [{ tick: 0, data: [0xff, 0x03, ...variableLength(named.length), ...named] }];
    if (!layer.drums) events.push({ tick: 0, data: [0xc0 | on, PROGRAMS[layer.sound]] });
    // each note's on and off; an off sorts before an on at the same tick, so a repeated key sounds again
    const keys = heard
      .filter((n) => n.layer === layer)
      .flatMap(({ note, tick, ticks }) => {
        // a pad hit plays on the drum channel, even on a track that also holds keys
        const channel = note.drum ? DRUM_CHANNEL : on;
        const pitch = note.drum ? (PAD_DRUMS[note.pitch] ?? PAD_DRUMS[0]) : note.pitch;
        // MIDI has no fader a drum track could have to itself, so a track's volume is written into its notes
        const velocity = Math.max(1, Math.min(127, Math.round(note.velocity * layer.volume * 127)));
        return [
          { tick, off: false, data: [0x90 | channel, pitch, velocity] },
          { tick: tick + Math.max(1, ticks), off: true, data: [0x80 | channel, pitch, 0] },
        ];
      })
      .sort((a, b) => a.tick - b.tick || Number(b.off) - Number(a.off));
    return track([...events, ...keys]);
  });
  const header = [...text('MThd'), ...word(6, 4), ...word(1, 2), ...word(tracks.length + 1, 2), ...word(ppq, 2)];
  return new Uint8Array([...header, ...conductor, ...tracks.flat()]);
}
