import { describe, expect, it } from 'vitest';
import type { Sound } from '../clock/sounds.ts';
import type { Layer, SongNote } from './looper.ts';
import type { LoopNote, TimeSignature } from './loops.ts';
import { midiFile } from './midiFile.ts';

const PPQ = 192;

interface Event {
  tick: number;
  status: number;
  /** a meta event's type then its payload; otherwise the data bytes */
  data: number[];
}

interface Voice {
  tick: number;
  kind: 'on' | 'off';
  channel: number;
  pitch: number;
  velocity: number;
}

interface Parsed {
  format: number;
  trackCount: number;
  division: number;
  tracks: Event[][];
}

/** `bytes` as a Standard MIDI File: its header and each track's events at absolute ticks. */
function parse(bytes: Uint8Array): Parsed {
  const u16 = (at: number) => (bytes[at] << 8) | bytes[at + 1];
  const u32 = (at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
  const tag = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
  expect(tag(0)).toBe('MThd');
  expect(u32(4)).toBe(6);
  const tracks: Event[][] = [];
  let at = 14;
  while (at < bytes.length) {
    expect(tag(at)).toBe('MTrk');
    const end = at + 8 + u32(at + 4);
    at += 8;
    const events: Event[] = [];
    let tick = 0;
    const variable = () => {
      let value = 0;
      do value = (value << 7) | (bytes[at] & 0x7f);
      while (bytes[at++] & 0x80);
      return value;
    };
    while (at < end) {
      tick += variable();
      const status = bytes[at++];
      if (status === 0xff) {
        const type = bytes[at++];
        const length = variable();
        events.push({ tick, status, data: [type, ...bytes.slice(at, at + length)] });
        at += length;
      } else {
        const length = (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 1 : 2;
        events.push({ tick, status, data: [...bytes.slice(at, at + length)] });
        at += length;
      }
    }
    expect(at).toBe(end);
    tracks.push(events);
  }
  return { format: u16(8), trackCount: u16(10), division: u16(12), tracks };
}

const meta = (track: Event[], type: number) => track.filter((e) => e.status === 0xff && e.data[0] === type);

/** A track's note-on and note-off events, in order. */
const voices = (track: Event[]): Voice[] =>
  track
    .filter((e) => (e.status & 0xf0) === 0x80 || (e.status & 0xf0) === 0x90)
    .map((e) => ({
      tick: e.tick,
      kind: (e.status & 0xf0) === 0x90 ? 'on' : 'off',
      channel: e.status & 0x0f,
      pitch: e.data[0],
      velocity: e.data[1],
    }));

const programs = (track: Event[]) => track.filter((e) => (e.status & 0xf0) === 0xc0);

const nameOf = (track: Event[]) => new TextDecoder().decode(Uint8Array.from(meta(track, 0x03)[0].data.slice(1)));

const layerOf = (id: number, change: Partial<Layer> = {}): Layer => ({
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
  reverb: 0.2,
  pedal: false,
  sound: 'piano',
  ...change,
});

const key = (pitch: number, velocity = 1): LoopNote => ({ tick: 0, duration: 1, pitch, drum: false, velocity });
const hit = (pad: number, velocity = 1): LoopNote => ({ tick: 0, duration: 1, pitch: pad, drum: true, velocity });

const sounding = (layer: Layer, note: LoopNote, tick = 0, ticks = 100): SongNote => ({ layer, note, tick, ticks, pedal: false });

/** The song as parsed: 120 bpm in 4/4 unless said otherwise. */
function written(layers: Layer[], notes: SongNote[], song: { bpm?: number; signature?: TimeSignature } = {}) {
  return parse(midiFile({ bpm: 120, signature: '4/4', ppq: PPQ, layers, notes, ...song }));
}

/** A parsed song of one layer playing `notes`, whose track is returned. */
function trackOf(layer: Layer, notes: SongNote[]) {
  return written([layer], notes).tracks[1];
}

describe('midiFile', () => {
  describe('header', () => {
    it('is format 1 with the pulses per quarter note as its division', () => {
      const layer = layerOf(1);
      const file = written([layer], [sounding(layer, key(60))]);
      expect(file.format).toBe(1);
      expect(file.division).toBe(PPQ);
    });

    it('counts the tempo track and each layer that has notes, leaving out one without', () => {
      const [a, b, silent] = [layerOf(1), layerOf(2), layerOf(3)];
      const file = written([a, silent, b], [sounding(a, key(60)), sounding(b, key(62))]);
      expect(file.trackCount).toBe(3);
      expect(file.tracks).toHaveLength(3);
    });

    it('is the tempo track alone for a song with no notes', () => {
      const file = written([layerOf(1)], []);
      expect(file.trackCount).toBe(1);
      expect(file.tracks).toHaveLength(1);
    });
  });

  describe('tempo track', () => {
    it('sets the tempo in microseconds a quarter note at the start', () => {
      const [conductor] = written([], [], { bpm: 120 }).tracks;
      const [tempo] = meta(conductor, 0x51);
      expect(tempo.tick).toBe(0);
      const [high, mid, low] = tempo.data.slice(1);
      expect((high << 16) | (mid << 8) | low).toBe(500_000);
    });

    it('rounds the tempo to a whole microsecond', () => {
      const [conductor] = written([], [], { bpm: 90 }).tracks;
      const [high, mid, low] = meta(conductor, 0x51)[0].data.slice(1);
      expect((high << 16) | (mid << 8) | low).toBe(666_667);
    });

    it.each([
      ['6/8', 6, 3],
      ['4/4', 4, 2],
      ['3/4', 3, 2],
    ] as [TimeSignature, number, number][])('sets %s as %i beats of a 2^%i note', (signature, beats, power) => {
      const [conductor] = written([], [], { signature }).tracks;
      const [time] = meta(conductor, 0x58);
      expect(time.tick).toBe(0);
      expect(time.data.slice(1, 3)).toEqual([beats, power]);
    });

    it('ends with end-of-track', () => {
      const [conductor] = written([], []).tracks;
      expect(conductor.at(-1)).toMatchObject({ status: 0xff, data: [0x2f] });
    });
  });

  describe('layer tracks', () => {
    it('is one track per layer with notes, in layer order, named after it', () => {
      const [a, b] = [layerOf(1, { name: 'Lead' }), layerOf(2, { name: 'Bass line' })];
      const file = written([a, b], [sounding(b, key(40)), sounding(a, key(60))]);
      expect(file.tracks.slice(1).map(nameOf)).toEqual(['Lead', 'Bass line']);
    });

    it('writes a name that is not ASCII as UTF-8', () => {
      const layer = layerOf(1, { name: 'Mélodie ♪' });
      expect(nameOf(trackOf(layer, [sounding(layer, key(60))]))).toBe('Mélodie ♪');
    });

    it('ends with end-of-track', () => {
      const layer = layerOf(1);
      expect(trackOf(layer, [sounding(layer, key(60))]).at(-1)).toMatchObject({ status: 0xff, data: [0x2f] });
    });

    it('holds only its own notes', () => {
      const [a, b] = [layerOf(1), layerOf(2)];
      const file = written([a, b], [sounding(a, key(60)), sounding(b, key(70))]);
      expect(voices(file.tracks[1]).map((v) => v.pitch)).toEqual([60, 60]);
      expect(voices(file.tracks[2]).map((v) => v.pitch)).toEqual([70, 70]);
    });
  });

  describe('programs', () => {
    it.each([
      ['piano', 0],
      ['violin', 40],
      ['strings', 48],
      ['mellotron', 49],
      ['bass', 43],
    ] as [Sound, number][])('writes a %s track as General MIDI program %i, on its channel at the start', (sound, program) => {
      const layer = layerOf(1, { sound });
      const [change, ...more] = programs(trackOf(layer, [sounding(layer, key(60))]));
      expect(more).toEqual([]);
      expect(change).toMatchObject({ tick: 0, status: 0xc0, data: [program] });
    });

    it('sets the program on the channel the track plays on', () => {
      const [a, b] = [layerOf(1), layerOf(2, { sound: 'bass' })];
      const file = written([a, b], [sounding(a, key(60)), sounding(b, key(40))]);
      expect(programs(file.tracks[2])[0].status).toBe(0xc1);
    });

    it('writes no program for a drum track', () => {
      const layer = layerOf(1, { drums: true });
      expect(programs(trackOf(layer, [sounding(layer, hit(0))]))).toEqual([]);
    });
  });

  describe('channels', () => {
    it('gives piano tracks channels 0, 1, 2 and on, skipping the drum channel 9', () => {
      const layers = Array.from({ length: 11 }, (_, i) => layerOf(i + 1));
      const file = written(
        layers,
        layers.map((layer) => sounding(layer, key(60))),
      );
      const channels = file.tracks.slice(1).map((track) => voices(track)[0].channel);
      expect(channels).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11]);
    });

    it('does not spend a piano channel on a drum track', () => {
      const [first, drums, second] = [layerOf(1), layerOf(2, { drums: true }), layerOf(3)];
      const file = written(
        [first, drums, second],
        [sounding(first, key(60)), sounding(drums, hit(0)), sounding(second, key(62))],
      );
      expect(file.tracks.slice(1).map((track) => voices(track)[0].channel)).toEqual([0, 9, 1]);
    });
  });

  describe('drums', () => {
    it.each([
      [0, 36],
      [1, 38],
      [2, 42],
      [3, 46],
      [4, 39],
      [5, 45],
      [6, 50],
      [7, 49],
    ])('plays pad %i as drum note %i on channel 9', (pad, drum) => {
      const layer = layerOf(1, { drums: true });
      const events = voices(trackOf(layer, [sounding(layer, hit(pad))]));
      expect(events).toEqual([
        expect.objectContaining({ kind: 'on', channel: 9, pitch: drum }),
        expect.objectContaining({ kind: 'off', channel: 9, pitch: drum }),
      ]);
    });

    it('sends a pad hit to the drum channel even on a track that also has keys, leaving the keys on theirs', () => {
      const layer = layerOf(1);
      const events = voices(
        trackOf(layer, [sounding(layer, key(60), 0), sounding(layer, hit(1), 200), sounding(layer, key(64), 400)]),
      );
      expect(events.filter((v) => v.kind === 'on').map(({ channel, pitch }) => [channel, pitch])).toEqual([
        [0, 60],
        [9, 38],
        [0, 64],
      ]);
    });

    it('keeps a key pitch as it is, even where a pad would have another note', () => {
      const layer = layerOf(1);
      expect(voices(trackOf(layer, [sounding(layer, key(1))]))[0].pitch).toBe(1);
    });
  });

  describe('velocity', () => {
    it.each([
      [1, 127],
      [0.5, 64],
      [0.2, 25],
      [0.001, 1],
    ])('writes %f as velocity %i', (velocity, expected) => {
      const layer = layerOf(1);
      const [on] = voices(trackOf(layer, [sounding(layer, key(60, velocity))]));
      expect(on.velocity).toBe(expected);
    });

    it('drops a note of velocity 0, both its on and its off', () => {
      const [layer, other] = [layerOf(1), layerOf(2)];
      const file = written(
        [layer, other],
        [sounding(layer, key(60, 0), 0), sounding(layer, key(62), 100), sounding(other, key(64), 0)],
      );
      expect(voices(file.tracks[1]).map((v) => v.pitch)).toEqual([62, 62]);
    });

    it('drops a drum hit of velocity 0', () => {
      const layer = layerOf(1, { drums: true });
      const file = written([layer], [sounding(layer, hit(0, 0)), sounding(layer, hit(1), 100)]);
      expect(voices(file.tracks[1]).map((v) => v.pitch)).toEqual([38, 38]);
    });

    it('releases with velocity 0', () => {
      const layer = layerOf(1);
      const [, off] = voices(trackOf(layer, [sounding(layer, key(60))]));
      expect(off).toMatchObject({ kind: 'off', velocity: 0 });
    });
  });

  describe('timing', () => {
    it('turns each note off the ticks it sounds after it starts', () => {
      const layer = layerOf(1);
      const events = voices(trackOf(layer, [sounding(layer, key(60), 300, 192)]));
      expect(events).toEqual([
        expect.objectContaining({ kind: 'on', tick: 300 }),
        expect.objectContaining({ kind: 'off', tick: 492 }),
      ]);
    });

    it('sounds a note that has no length for a tick, so it is heard', () => {
      const layer = layerOf(1);
      const events = voices(trackOf(layer, [sounding(layer, key(60), 50, 0)]));
      expect(events.map((v) => [v.kind, v.tick])).toEqual([
        ['on', 50],
        ['off', 51],
      ]);
    });

    it('puts a note off before a note on at the same tick, so a repeated key sounds again', () => {
      const layer = layerOf(1);
      const events = voices(trackOf(layer, [sounding(layer, key(60), 0, 100), sounding(layer, key(60), 100, 100)]));
      expect(events.map((v) => [v.kind, v.tick])).toEqual([
        ['on', 0],
        ['off', 100],
        ['on', 100],
        ['off', 200],
      ]);
    });

    it('orders the events of notes that overlap by tick', () => {
      const layer = layerOf(1);
      const events = voices(trackOf(layer, [sounding(layer, key(60), 0, 300), sounding(layer, key(64), 100, 50)]));
      expect(events.map((v) => [v.kind, v.pitch, v.tick])).toEqual([
        ['on', 60, 0],
        ['on', 64, 100],
        ['off', 64, 150],
        ['off', 60, 300],
      ]);
    });

    it.each([
      [127, [0x7f]],
      [128, [0x81, 0x00]],
      [200, [0x81, 0x48]],
      [16383, [0xff, 0x7f]],
      [16384, [0x81, 0x80, 0x00]],
    ])('encodes a wait of %i ticks as the variable-length bytes %j', (tick, delta) => {
      const layer = layerOf(1);
      const file = midiFile({
        bpm: 120,
        signature: '4/4',
        ppq: PPQ,
        layers: [layer],
        notes: [sounding(layer, key(60), tick)],
      });
      const bytes = [...file];
      const noteOn = [...delta, 0x90, 60, 127];
      const at = bytes.findIndex((_, i) => noteOn.every((byte, j) => bytes[i + j] === byte));
      expect(at).toBeGreaterThan(0);
      expect(parse(file).tracks[1].find((e) => e.status === 0x90)?.tick).toBe(tick);
    });
  });
});
