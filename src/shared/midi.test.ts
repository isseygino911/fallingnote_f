import { assert, test } from 'vitest';
import { notesToMidi } from './midi.ts';
import type { Note } from './types.ts';

const TRACK_DATA_OFFSET = 22;
const TEMPO_META = 0x51;
const MICROSECONDS_PER_QUARTER_AT_120_BPM = 500000;
const MIDDLE_C: Note = { t: 0, d: 1, p: 60, v: 1 };

interface NoteEvent {
  kind: 'on' | 'off';
  tick: number;
  channel: number;
  pitch: number;
  velocity: number;
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Decodes the single track, honouring running status, into note events and tempo values. */
function parseTrack(bytes: Uint8Array): { notes: NoteEvent[]; tempos: number[] } {
  const notes: NoteEvent[] = [];
  const tempos: number[] = [];
  let pos = TRACK_DATA_OFFSET;
  let tick = 0;
  let status = 0;

  const readVarLen = (): number => {
    let value = 0;
    let byte = 0;
    do {
      byte = bytes[pos++];
      value = (value << 7) | (byte & 0x7f);
    } while (byte & 0x80);
    return value;
  };

  while (pos < bytes.length) {
    tick += readVarLen();
    if (bytes[pos] & 0x80) status = bytes[pos++];
    if (status === 0xff) {
      const metaType = bytes[pos++];
      const length = readVarLen();
      if (metaType === TEMPO_META) {
        tempos.push((bytes[pos] << 16) | (bytes[pos + 1] << 8) | bytes[pos + 2]);
      }
      pos += length;
    } else if (status === 0xf0 || status === 0xf7) {
      pos += readVarLen();
    } else {
      const message = status & 0xf0;
      const first = bytes[pos++];
      const second = message === 0xc0 || message === 0xd0 ? 0 : bytes[pos++];
      if (message === 0x90 || message === 0x80) {
        notes.push({
          kind: message === 0x90 && second > 0 ? 'on' : 'off',
          tick,
          channel: status & 0x0f,
          pitch: first,
          velocity: second,
        });
      }
    }
  }
  return { notes, tempos };
}

function noteOns(bytes: Uint8Array): NoteEvent[] {
  return parseTrack(bytes).notes.filter((event) => event.kind === 'on');
}

function noteOffs(bytes: Uint8Array): NoteEvent[] {
  return parseTrack(bytes).notes.filter((event) => event.kind === 'off');
}

test('notesToMidi returns a Uint8Array with a format-0, one-track, 480-division header', () => {
  const midi = notesToMidi([MIDDLE_C]);
  assert.ok(midi instanceof Uint8Array);
  assert.strictEqual(ascii(midi, 0, 4), 'MThd');
  assert.strictEqual(view(midi).getUint32(4), 6);
  assert.strictEqual(view(midi).getUint16(8), 0);
  assert.strictEqual(view(midi).getUint16(10), 1);
  assert.strictEqual(view(midi).getUint16(12), 480);
});

test('notesToMidi writes one MTrk chunk whose length field matches its byte length', () => {
  const midi = notesToMidi([MIDDLE_C, { t: 1.5, d: 0.25, p: 64, v: 0.5 }]);
  assert.strictEqual(ascii(midi, 14, 18), 'MTrk');
  assert.strictEqual(view(midi).getUint32(18), midi.length - TRACK_DATA_OFFSET);
});

test('notesToMidi ends the track with the end-of-track meta event', () => {
  const midi = notesToMidi([MIDDLE_C]);
  assert.deepEqual([...midi.subarray(-3)], [0xff, 0x2f, 0x00]);
});

test('notesToMidi encodes a single note as note-on 90 3C 7F and a note-off for the same pitch', () => {
  const midi = notesToMidi([MIDDLE_C]);
  const noteOnAt = midi.findIndex((byte, i) => byte === 0x90 && midi[i + 1] === 0x3c && midi[i + 2] === 0x7f);
  assert.ok(noteOnAt >= TRACK_DATA_OFFSET, 'expected bytes 90 3C 7F in the track');

  const { notes } = parseTrack(midi);
  assert.strictEqual(notes.length, 2);
  assert.deepEqual(notes[0], { kind: 'on', tick: 0, channel: 0, pitch: 60, velocity: 127 });
  assert.strictEqual(notes[1].kind, 'off');
  assert.strictEqual(notes[1].channel, 0);
  assert.strictEqual(notes[1].pitch, 60);
});

test('notesToMidi times events at 960 ticks per second (480 per quarter at 120 bpm)', () => {
  const midi = notesToMidi([MIDDLE_C, { t: 1.5, d: 0.25, p: 64, v: 1 }]);
  assert.deepEqual(noteOns(midi).map((event) => [event.pitch, event.tick]), [[60, 0], [64, 1440]]);
  assert.deepEqual(noteOffs(midi).map((event) => [event.pitch, event.tick]), [[60, 960], [64, 1680]]);
  for (const tempo of parseTrack(midi).tempos) {
    assert.strictEqual(tempo, MICROSECONDS_PER_QUARTER_AT_120_BPM);
  }
});

test('notesToMidi scales velocity to round(v * 127) clamped to 1-127', () => {
  const velocities = [0.5, 0, 0.001, 1, 1.5].map((v, i) => ({ t: i, d: 0.5, p: 60 + i, v }));
  assert.deepEqual(noteOns(notesToMidi(velocities)).map((event) => event.velocity), [64, 1, 1, 127, 127]);
});

test('notesToMidi shifts pitch by the given semitones', () => {
  const up = notesToMidi([MIDDLE_C], 2);
  assert.deepEqual(noteOns(up).map((event) => event.pitch), [0x3e]);
  assert.deepEqual(noteOffs(up).map((event) => event.pitch), [0x3e]);
  assert.deepEqual(noteOns(notesToMidi([MIDDLE_C], -12)).map((event) => event.pitch), [48]);
});

test('notesToMidi drops notes whose shifted pitch leaves 0-127 and keeps the boundaries', () => {
  const notes = [0, 5, 60, 120, 127].map((p, i) => ({ t: i, d: 0.5, p, v: 1 }));
  assert.deepEqual(noteOns(notesToMidi(notes)).map((event) => event.pitch), [0, 5, 60, 120, 127]);
  assert.deepEqual(noteOns(notesToMidi(notes, 7)).map((event) => event.pitch), [7, 12, 67, 127]);
  assert.deepEqual(noteOns(notesToMidi(notes, -5)).map((event) => event.pitch), [0, 55, 115, 122]);
  assert.strictEqual(noteOffs(notesToMidi(notes, 7)).length, 4);
});

test('notesToMidi produces a valid empty track for no notes', () => {
  const midi = notesToMidi([]);
  assert.strictEqual(ascii(midi, 0, 4), 'MThd');
  assert.strictEqual(view(midi).getUint32(18), midi.length - TRACK_DATA_OFFSET);
  assert.deepEqual([...midi.subarray(-3)], [0xff, 0x2f, 0x00]);
  assert.deepEqual(parseTrack(midi).notes, []);
});
