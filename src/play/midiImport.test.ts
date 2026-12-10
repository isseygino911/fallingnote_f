import { describe, expect, it, vi } from 'vitest';
import type { Sound } from '../clock/sounds.ts';
import type { Layer, SongNote } from './looper.ts';
import { DEFAULT_REVERB } from './looper.ts';
import { EMPTY_LOOPS } from './loopStore.ts';
import type { SavedLoops } from './loopStore.ts';
import type { LoopNote } from './loops.ts';
import { meter } from './loops.ts';
import { midiFile } from './midiFile.ts';
import { midiProject } from './midiImport.ts';

vi.mock('tone', () => ({}));

const PPQ = 192;
const { barTicks } = meter('4/4', PPQ);

const word = (value: number, bytes: number) => Array.from({ length: bytes }, (_, i) => Math.floor(value / 256 ** (bytes - 1 - i)) % 256);
const text = (value: string) => [...new TextEncoder().encode(value)];

/** `value` as a variable-length quantity. */
function variable(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

/** An event: `delta` ticks after the one before, then its bytes. */
const event = (delta: number, ...data: number[]) => [...variable(delta), ...data];
const meta = (delta: number, type: number, ...data: number[]) => event(delta, 0xff, type, ...variable(data.length), ...data);

const noteOn = (delta: number, channel: number, pitch: number, velocity = 100) => event(delta, 0x90 | channel, pitch, velocity);
const noteOff = (delta: number, channel: number, pitch: number) => event(delta, 0x80 | channel, pitch, 0);
const program = (delta: number, channel: number, number: number) => event(delta, 0xc0 | channel, number);
const name = (delta: number, value: string) => meta(delta, 0x03, ...text(value));
const tempo = (delta: number, microseconds: number) => meta(delta, 0x51, ...word(microseconds, 3));
const timeSignature = (delta: number, beats: number, power: number) => meta(delta, 0x58, beats, power, 24, 8);
const endOfTrack = (delta: number) => meta(delta, 0x2f);

const track = (...events: number[][]) => {
  const body = events.flat();
  return [...text('MTrk'), ...word(body.length, 4), ...body];
};

const header = (division: number, tracks: number) => [...text('MThd'), ...word(6, 4), ...word(1, 2), ...word(tracks, 2), ...word(division, 2)];

/** A format-1 file of `tracks`, counted in `division` ticks a quarter note. */
const file = (division: number, ...tracks: number[][]) => new Uint8Array([...header(division, tracks.length), ...tracks.flat()]);

/** One key held for half a beat on channel 0: the smallest track that plays. */
const NOTE = [noteOn(0, 0, 60), noteOff(96, 0, 60)];

function opened(bytes: Uint8Array, ppq = PPQ): SavedLoops {
  const loops = midiProject(bytes, ppq);
  expect(loops).not.toBeNull();
  return loops as SavedLoops;
}

/** The project of a file of one track of `events`, counted in `PPQ` ticks a quarter note. */
const played = (...events: number[][]) => opened(file(PPQ, track(...events)));

/** The first layer's notes of a file of one track of `events`. */
const notesOf = (...events: number[][]) => played(...events).layers[0].notes;

describe('midiProject', () => {
  describe('files that are not read', () => {
    it('is null for no bytes', () => {
      expect(midiProject(new Uint8Array(), PPQ)).toBeNull();
    });

    it('is null for bytes that are not MIDI', () => {
      expect(midiProject(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]), PPQ)).toBeNull();
    });

    it('is null for a header with no notes after it', () => {
      expect(midiProject(file(PPQ), PPQ)).toBeNull();
    });

    it('is null for tracks that play no note', () => {
      expect(midiProject(file(PPQ, track(tempo(0, 500_000), endOfTrack(0))), PPQ)).toBeNull();
    });

    it('is null for a file cut short', () => {
      const whole = file(PPQ, track(...NOTE));
      expect(midiProject(whole.slice(0, -3), PPQ)).toBeNull();
    });

    it('is null for a file timed in frames a second', () => {
      expect(midiProject(file(0xe728, track(...NOTE)), PPQ)).toBeNull();
    });
  });

  describe('tempo and meter', () => {
    it.each([
      [500_000, 120],
      [600_000, 100],
      [666_667, 90],
    ])('reads a tempo of %i microseconds a quarter note as %i bpm', (microseconds, bpm) => {
      expect(played(tempo(0, microseconds), ...NOTE).bpm).toBe(bpm);
    });

    it('rounds the tempo to a whole bpm', () => {
      expect(played(tempo(0, 400_000 + 1), ...NOTE).bpm).toBe(150);
    });

    it('is 120 bpm when the file sets none', () => {
      expect(played(...NOTE).bpm).toBe(120);
    });

    it.each([
      [100_000, 240],
      [2_000_000, 40],
    ])('keeps a tempo of %i microseconds within 40 to 240 bpm, at %i', (microseconds, bpm) => {
      expect(played(tempo(0, microseconds), ...NOTE).bpm).toBe(bpm);
    });

    it('takes the first tempo the file sets', () => {
      expect(played(tempo(0, 500_000), tempo(96, 600_000), ...NOTE).bpm).toBe(120);
    });

    it.each([
      [3, 2, '3/4'],
      [6, 3, '6/8'],
      [2, 2, '2/4'],
      [4, 2, '4/4'],
    ])('reads %i beats of a 2^%i note as %s', (beats, power, signature) => {
      expect(played(timeSignature(0, beats, power), ...NOTE).signature).toBe(signature);
    });

    it('is 4/4 when the meter is not one of ours', () => {
      expect(played(timeSignature(0, 5, 2), ...NOTE).signature).toBe('4/4');
    });

    it('is 4/4 when the file sets no meter', () => {
      expect(played(...NOTE).signature).toBe('4/4');
    });

    it('takes tempo and meter from a track of their own apart from the notes', () => {
      const loops = opened(file(PPQ, track(tempo(0, 600_000), timeSignature(0, 3, 2)), track(...NOTE)));
      expect([loops.bpm, loops.signature]).toEqual([100, '3/4']);
    });
  });

  describe('notes', () => {
    it('pairs each note on with its note off, as a key of the velocity struck', () => {
      expect(notesOf(noteOn(0, 0, 60, 64), noteOff(96, 0, 60))).toEqual([
        { tick: 0, duration: 96, pitch: 60, drum: false, velocity: 64 / 127 },
      ]);
    });

    it('scales ticks and durations from the file’s ticks a quarter note to ours', () => {
      const loops = opened(file(480, track(noteOn(480, 0, 60), noteOff(240, 0, 60))), 192);
      expect(loops.layers[0].notes).toEqual([{ tick: 192, duration: 96, pitch: 60, drum: false, velocity: 100 / 127 }]);
    });

    it('scales the other way when the file counts fewer ticks than we do', () => {
      const loops = opened(file(96, track(noteOn(96, 0, 60), noteOff(48, 0, 60))), 192);
      expect(loops.layers[0].notes).toEqual([{ tick: 192, duration: 96, pitch: 60, drum: false, velocity: 100 / 127 }]);
    });

    it('ends a note at a note on of velocity 0', () => {
      expect(notesOf(noteOn(0, 0, 60), noteOn(96, 0, 60, 0))[0]).toMatchObject({ tick: 0, duration: 96 });
    });

    it('reads running status, a data byte with no status byte before it', () => {
      const notes = notesOf(
        event(0, 0x90, 60, 100),
        event(48, 62, 100),
        event(48, 60, 0),
        event(48, 62, 0),
      );
      expect(notes.map(({ tick, duration, pitch }) => ({ tick, duration, pitch }))).toEqual([
        { tick: 0, duration: 96, pitch: 60 },
        { tick: 48, duration: 96, pitch: 62 },
      ]);
    });

    it('ends a note never released at the last event of its track', () => {
      expect(notesOf(noteOn(0, 0, 60), endOfTrack(480))[0]).toMatchObject({ tick: 0, duration: 480 });
    });

    it('gives a note released the moment it starts a duration of 1', () => {
      expect(notesOf(noteOn(0, 0, 60), noteOff(0, 0, 60))[0].duration).toBe(1);
    });

    it('ends a key struck again before it came up where it is struck again', () => {
      const notes = notesOf(noteOn(0, 0, 60), noteOn(96, 0, 60), noteOff(96, 0, 60));
      expect(notes.map(({ tick, duration }) => ({ tick, duration }))).toEqual([
        { tick: 0, duration: 96 },
        { tick: 96, duration: 96 },
      ]);
    });

    it('keeps the same pitch on two channels apart', () => {
      const loops = played(noteOn(0, 0, 60), noteOn(0, 1, 60), noteOff(96, 0, 60), noteOff(48, 1, 60));
      expect(loops.layers.map((layer) => layer.notes[0].duration)).toEqual([96, 144]);
    });

    it('keeps pitches 21 to 108 and drops those outside, below or above', () => {
      const pitches = [20, 21, 108, 109];
      const notes = notesOf(...pitches.map((pitch) => noteOn(0, 0, pitch)), ...pitches.map((pitch) => noteOff(96, 0, pitch)));
      expect(notes.map((note) => note.pitch)).toEqual([21, 108]);
    });

    it('is null for a file whose only notes are out of range', () => {
      expect(midiProject(file(PPQ, track(noteOn(0, 0, 10), noteOff(96, 0, 10))), PPQ)).toBeNull();
    });
  });

  describe('sounds', () => {
    it.each([
      [0, 'piano'],
      [4, 'epiano'],
      [25, 'guitar'],
      [33, 'ebass'],
      [43, 'bass'],
      [40, 'violin'],
      [48, 'strings'],
      [49, 'mellotron'],
      [81, 'lead'],
      [89, 'pad'],
    ] as [number, Sound][])('hears program %i as %s', (number, sound) => {
      expect(played(program(0, 0, number), ...NOTE).layers[0].sound).toBe(sound);
    });

    it.each([
      [26, 'guitar'],
      [35, 'ebass'],
      [41, 'violin'],
      [50, 'strings'],
      [82, 'lead'],
      [90, 'pad'],
      [5, 'epiano'],
      [1, 'piano'],
      [60, 'piano'],
    ] as [number, Sound][])('hears program %i, one we have no sound for, as the nearest of its family, %s', (number, sound) => {
      expect(played(program(0, 0, number), ...NOTE).layers[0].sound).toBe(sound);
    });

    it('is piano for a track with no program change', () => {
      expect(played(...NOTE).layers[0].sound).toBe('piano');
    });
  });

  describe('drums', () => {
    it.each([
      [36, 0],
      [38, 1],
      [42, 2],
      [46, 3],
      [39, 4],
      [45, 5],
      [50, 6],
      [49, 7],
      [35, 0],
      [40, 1],
      [44, 2],
    ])('plays General MIDI drum %i on channel 10 as pad %i', (drum, pad) => {
      const loops = played(noteOn(0, 9, drum), noteOff(96, 9, drum));
      expect(loops.layers[0].drums).toBe(true);
      expect(loops.layers[0].notes).toEqual([{ tick: 0, duration: 1, pitch: pad, drum: true, velocity: 100 / 127 }]);
    });

    it('drops a drum no pad matches and keeps the rest', () => {
      const notes = notesOf(noteOn(0, 9, 60), noteOn(0, 9, 36), noteOff(96, 9, 60), noteOff(0, 9, 36));
      expect(notes.map((note) => note.pitch)).toEqual([0]);
    });

    it('is null for a drum track no pad matches', () => {
      expect(midiProject(file(PPQ, track(noteOn(0, 9, 60), noteOff(96, 9, 60))), PPQ)).toBeNull();
    });

    it('does not take a pitch on channel 10 for a key, nor a drum pitch on another channel for a pad', () => {
      const loops = played(noteOn(0, 9, 36), noteOn(0, 0, 36), noteOff(96, 9, 36), noteOff(0, 0, 36));
      expect(loops.layers.map(({ drums, notes }) => [drums, notes[0].pitch, notes[0].drum])).toEqual([
        [true, 0, true],
        [false, 36, false],
      ]);
    });

    it('gives drums no reverb and other tracks the default', () => {
      const loops = played(noteOn(0, 0, 60), noteOn(0, 9, 36), noteOff(96, 0, 60), noteOff(0, 9, 36));
      expect(loops.layers.map((layer) => layer.reverb)).toEqual([DEFAULT_REVERB, 0]);
    });
  });

  describe('layers', () => {
    it('names a layer after its track’s name', () => {
      expect(played(name(0, 'Lead line'), ...NOTE).layers[0].name).toBe('Lead line');
    });

    it('reads a name that is not ASCII as UTF-8', () => {
      expect(played(name(0, 'Mélodie ♪'), ...NOTE).layers[0].name).toBe('Mélodie ♪');
    });

    it('names layers with no track name Track N, or Drums N for drums, counting the layers', () => {
      const loops = opened(file(PPQ, track(tempo(0, 500_000)), track(...NOTE), track(noteOn(0, 9, 36), noteOff(96, 9, 36))));
      expect(loops.layers.map((layer) => layer.name)).toEqual(['Track 1', 'Drums 2']);
    });

    it('makes a layer of each channel of a track that plays', () => {
      const loops = played(
        name(0, 'Duo'),
        program(0, 0, 0),
        program(0, 1, 40),
        noteOn(0, 0, 60),
        noteOn(0, 1, 64),
        noteOff(96, 0, 60),
        noteOff(0, 1, 64),
      );
      expect(loops.layers.map(({ name: layer, sound, notes }) => [layer, sound, notes[0].pitch])).toEqual([
        ['Duo', 'piano', 60],
        ['Duo', 'violin', 64],
      ]);
    });

    it('leaves out a channel that only has a program change', () => {
      expect(played(program(0, 1, 40), ...NOTE).layers).toHaveLength(1);
    });

    it('makes a layer of each track that plays, in the file’s order', () => {
      const loops = opened(file(PPQ, track(name(0, 'One'), ...NOTE), track(name(0, 'Two'), ...NOTE)));
      expect(loops.layers.map((layer) => layer.name)).toEqual(['One', 'Two']);
    });

    it('is as many bars as the last note reaches into, rounded up', () => {
      expect(played(noteOn(0, 0, 60), noteOff(barTicks, 0, 60)).layers[0].bars).toBe(1);
      expect(played(noteOn(barTicks, 0, 60), noteOff(1, 0, 60)).layers[0].bars).toBe(2);
      expect(played(noteOn(barTicks * 2, 0, 60), noteOff(barTicks * 2, 0, 60)).layers[0].bars).toBe(4);
    });

    it('counts bars of the meter the file is in', () => {
      const threeFour = meter('3/4', PPQ).barTicks;
      expect(played(timeSignature(0, 3, 2), noteOn(threeFour, 0, 60), noteOff(1, 0, 60)).layers[0].bars).toBe(2);
    });

    it('is at least one bar', () => {
      expect(played(noteOn(0, 0, 60), noteOff(0, 0, 60)).layers[0].bars).toBe(1);
    });

    it('starts each layer unmuted, untrimmed and plain', () => {
      expect(played(...NOTE).layers[0]).toMatchObject({
        muted: false,
        solo: false,
        from: 0,
        end: null,
        octave: 0,
        semitones: 0,
        volume: 1,
        pan: 0,
        pedal: false,
        drums: false,
      });
    });
  });

  describe('project', () => {
    it('has everything but tempo, meter and layers as an empty project has it', () => {
      const { version, quantize, cuts, startBar, region, keyboardSound, key } = EMPTY_LOOPS;
      expect(played(...NOTE)).toMatchObject({ version, quantize, cuts, startBar, region, keyboardSound, key });
    });
  });

  describe('round trip', () => {
    const layerOf = (id: number, change: Partial<Layer>): Layer => ({
      id,
      name: `Layer ${id}`,
      bars: 1,
      playing: false,
      drums: false,
      notes: [],
      muted: false,
      solo: false,
      from: 0,
      end: null,
      octave: 0,
      semitones: 0,
      volume: 1,
      pan: 0,
      reverb: DEFAULT_REVERB,
      pedal: false,
      sound: 'piano',
      ...change,
    });
    const sounding = (layer: Layer, note: Pick<LoopNote, 'pitch' | 'velocity'> & { drum?: boolean }, tick: number, ticks: number): SongNote => ({
      layer,
      note: { tick: 0, duration: ticks, drum: false, ...note },
      tick,
      ticks,
      pedal: false,
    });

    const lead = layerOf(1, { name: 'Lead', sound: 'violin' });
    const bass = layerOf(2, { name: 'Bass line', sound: 'bass' });
    const beat = layerOf(3, { name: 'Beat', drums: true });
    const notes = [
      sounding(lead, { pitch: 60, velocity: 0.5 }, 0, 96),
      sounding(lead, { pitch: 64, velocity: 1 }, 192, 100),
      sounding(bass, { pitch: 40, velocity: 0.8 }, 96, 300),
      sounding(beat, { pitch: 0, velocity: 1, drum: true }, 0, 1),
      sounding(beat, { pitch: 1, velocity: 0.6, drum: true }, 192, 1),
      sounding(beat, { pitch: 7, velocity: 0.3, drum: true }, 384, 1),
    ];
    const loops = opened(midiFile({ bpm: 100, signature: '3/4', ppq: PPQ, layers: [lead, bass, beat], notes }), PPQ);

    it('keeps tempo and meter', () => {
      expect([loops.bpm, loops.signature]).toEqual([100, '3/4']);
    });

    it('keeps each layer’s name, sound and kind', () => {
      expect(loops.layers.map(({ name: layer, sound, drums }) => ({ name: layer, sound, drums }))).toEqual([
        { name: 'Lead', sound: 'violin', drums: false },
        { name: 'Bass line', sound: 'bass', drums: false },
        { name: 'Beat', sound: 'piano', drums: true },
      ]);
    });

    it('keeps each note’s tick, pitch and kind, and the length of those that are keys', () => {
      expect(loops.layers.map((layer) => layer.notes.map(({ tick, duration, pitch, drum }) => ({ tick, duration, pitch, drum })))).toEqual([
        [
          { tick: 0, duration: 96, pitch: 60, drum: false },
          { tick: 192, duration: 100, pitch: 64, drum: false },
        ],
        [{ tick: 96, duration: 300, pitch: 40, drum: false }],
        [
          { tick: 0, duration: 1, pitch: 0, drum: true },
          { tick: 192, duration: 1, pitch: 1, drum: true },
          { tick: 384, duration: 1, pitch: 7, drum: true },
        ],
      ]);
    });

    it('keeps each velocity to within 1/127', () => {
      const read = loops.layers.flatMap((layer) => layer.notes.map((note) => note.velocity));
      expect(read).toHaveLength(notes.length);
      read.forEach((velocity, i) => {
        expect(Math.abs(velocity - notes[i].note.velocity)).toBeLessThanOrEqual(1 / 127);
      });
    });
  });
});
