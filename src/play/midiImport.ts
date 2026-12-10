import type { Sound } from '../clock/sounds.ts';
import { DEFAULT_REVERB, MAX_BPM, MIN_BPM } from './looper.ts';
import type { SavedLayer, SavedLoops } from './loopStore.ts';
import { EMPTY_LOOPS } from './loopStore.ts';
import type { LoopNote, TimeSignature } from './loops.ts';
import { TIME_SIGNATURES, meter } from './loops.ts';
import { DRUM_CHANNEL, PAD_DRUMS, PROGRAMS } from './midiFile.ts';
import { HIGHEST, LOWEST } from './sheet.ts';

/** General MIDI drums that are not a pad's own but play as one: the other kick and snare, the pedalled hat. */
const DRUM_ALIASES: Record<number, number> = { 35: 36, 40: 38, 44: 42 };

/** Tempo a file plays at when it names none: MIDI's own default. */
const DEFAULT_BPM = 120;

/** The sound a General MIDI program is heard as: its own when we have it, else the nearest of its family. */
function soundFor(program: number): Sound {
  const exact = (Object.keys(PROGRAMS) as Sound[]).find((sound) => sound !== 'steinway' && PROGRAMS[sound] === program);
  if (exact) return exact;
  if (program < 8) return program >= 4 ? 'epiano' : 'piano';
  if (program >= 24 && program < 32) return 'guitar';
  if (program >= 32 && program < 40) return 'ebass';
  if (program >= 40 && program < 48) return 'violin';
  if (program >= 48 && program < 56) return 'strings';
  if (program >= 80 && program < 88) return 'lead';
  if (program >= 88 && program < 96) return 'pad';
  return 'piano';
}

/** Reads a Standard MIDI File's bytes in order. */
class Reader {
  at = 0;
  constructor(private readonly bytes: Uint8Array) {}
  get done() {
    return this.at >= this.bytes.length;
  }
  byte() {
    if (this.done) throw new RangeError('The file ends early');
    return this.bytes[this.at++];
  }
  peek() {
    return this.bytes[this.at];
  }
  word(length: number) {
    let value = 0;
    for (let i = 0; i < length; i++) value = value * 256 + this.byte();
    return value;
  }
  text(length: number) {
    return new TextDecoder().decode(this.take(length));
  }
  take(length: number) {
    if (this.at + length > this.bytes.length) throw new RangeError('The file ends early');
    const part = this.bytes.subarray(this.at, this.at + length);
    this.at += length;
    return part;
  }
  /** Everything not yet read. */
  rest() {
    return this.take(this.bytes.length - this.at);
  }
  /** A variable-length quantity: 7 bits a byte, the high bit set on all but the last. */
  variable() {
    let value = 0;
    for (;;) {
      const byte = this.byte();
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
  }
}

/** What one channel of one track of the file plays. */
interface Part {
  name: string;
  channel: number;
  program: number;
  /** each note in the file's own ticks */
  notes: { tick: number; end: number; pitch: number; velocity: number }[];
}

interface MidiSong {
  /** the file's ticks a quarter note */
  division: number;
  bpm: number;
  signature: TimeSignature;
  parts: Part[];
}

function read(bytes: Uint8Array): MidiSong {
  const file = new Reader(bytes);
  if (file.text(4) !== 'MThd') throw new TypeError('Not a MIDI file');
  const header = new Reader(file.take(file.word(4)));
  header.word(2);
  header.word(2);
  const division = header.word(2);
  // time in frames a second, not beats: not what a song is written in
  if (division & 0x8000 || !division) throw new TypeError('MIDI files timed in frames are not read');
  const song: MidiSong = { division, bpm: DEFAULT_BPM, signature: '4/4', parts: [] };
  let tempoSet = false;
  let meterSet = false;
  while (!file.done) {
    const kind = file.text(4);
    const chunk = new Reader(file.take(file.word(4)));
    if (kind !== 'MTrk') continue;
    let tick = 0;
    let status = 0;
    let name = '';
    const parts = new Map<number, Part>();
    /** the notes sounding, by channel and pitch */
    const open = new Map<string, Part['notes'][number]>();
    const part = (channel: number) => {
      let found = parts.get(channel);
      if (!found) parts.set(channel, (found = { name: '', channel, program: 0, notes: [] }));
      return found;
    };
    while (!chunk.done) {
      tick += chunk.variable();
      // a data byte first means the last status again
      if (chunk.peek() & 0x80) status = chunk.byte();
      if (status === 0xff) {
        const type = chunk.byte();
        const data = new Reader(chunk.take(chunk.variable()));
        if (type === 0x03) name = new TextDecoder().decode(data.rest()).trim();
        else if (type === 0x51 && !tempoSet) {
          song.bpm = 60_000_000 / data.word(3);
          tempoSet = true;
        } else if (type === 0x58 && !meterSet) {
          const written = `${data.byte()}/${2 ** data.byte()}`;
          if ((TIME_SIGNATURES as readonly string[]).includes(written)) song.signature = written as TimeSignature;
          meterSet = true;
        }
      } else if (status === 0xf0 || status === 0xf7) {
        chunk.take(chunk.variable());
      } else {
        const type = status & 0xf0;
        const channel = status & 0x0f;
        const first = chunk.byte();
        // program change and channel pressure carry one byte, the rest two
        const second = type === 0xc0 || type === 0xd0 ? 0 : chunk.byte();
        const key = `${channel}.${first}`;
        if (type === 0xc0) part(channel).program = first;
        else if (type === 0x90 && second > 0) {
          const note = { tick, end: tick, pitch: first, velocity: second / 127 };
          // a key struck again before it came up ends there
          const sounding = open.get(key);
          if (sounding) sounding.end = tick;
          open.set(key, note);
          part(channel).notes.push(note);
        } else if (type === 0x80 || type === 0x90) {
          const sounding = open.get(key);
          if (sounding) sounding.end = tick;
          open.delete(key);
        }
      }
    }
    // a note never let go of ends with the track
    for (const note of open.values()) note.end = tick;
    for (const found of parts.values()) if (found.notes.length) song.parts.push({ ...found, name });
  }
  return song;
}

/**
 * A Standard MIDI File as a project to open: its tempo and meter (4/4 when the meter is not one of
 * ours), and a track for each channel of each of its tracks that plays a note, with the sound
 * nearest its General MIDI program; channel 10 becomes drum tracks of the pads its drums match.
 * Times are scaled to `ppq` ticks a quarter note. Null when `bytes` is not a MIDI file that can be read.
 */
export function midiProject(bytes: Uint8Array, ppq: number): SavedLoops | null {
  let song: MidiSong;
  try {
    song = read(bytes);
  } catch {
    return null;
  }
  const scale = ppq / song.division;
  const { barTicks } = meter(song.signature, ppq);
  const layers = song.parts.flatMap((part, i): SavedLayer[] => {
    const drums = part.channel === DRUM_CHANNEL;
    const notes = part.notes.flatMap((note): LoopNote[] => {
      const tick = Math.round(note.tick * scale);
      if (drums) {
        const pad = PAD_DRUMS.indexOf(DRUM_ALIASES[note.pitch] ?? note.pitch);
        return pad < 0 ? [] : [{ tick, duration: 1, pitch: pad, drum: true, velocity: note.velocity }];
      }
      if (note.pitch < LOWEST || note.pitch > HIGHEST) return [];
      return [{ tick, duration: Math.max(1, Math.round((note.end - note.tick) * scale)), pitch: note.pitch, drum: false, velocity: note.velocity }];
    });
    if (!notes.length) return [];
    const end = Math.max(...notes.map((note) => note.tick + note.duration));
    const sound = drums ? 'piano' : soundFor(part.program);
    return [
      {
        name: part.name || `${drums ? 'Drums' : 'Track'} ${i + 1}`,
        bars: Math.max(1, Math.ceil(end / barTicks)),
        notes,
        muted: false,
        solo: false,
        from: 0,
        end: null,
        octave: 0,
        semitones: 0,
        volume: 1,
        pan: 0,
        reverb: drums ? 0 : DEFAULT_REVERB,
        drums,
        pedal: false,
        sound,
      },
    ];
  });
  if (!layers.length) return null;
  return {
    ...EMPTY_LOOPS,
    bpm: Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(song.bpm))),
    signature: song.signature,
    layers,
  };
}
