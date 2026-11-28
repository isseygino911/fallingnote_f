import type { Note } from './types.ts';

const TICKS_PER_QUARTER = 480;
/** 120 bpm → 2 quarters per second */
const TICKS_PER_SECOND = TICKS_PER_QUARTER * 2;

function variableLength(value: number): number[] {
  const bytes = [value & 0x7f];
  for (let rest = value >>> 7; rest > 0; rest >>>= 7) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

const uint32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** Standard MIDI File, format 0, one track, 480 ticks per quarter at 120 bpm. */
export function notesToMidi(notes: Note[], semitones = 0): Uint8Array {
  const events: { tick: number; on: boolean; pitch: number; velocity: number }[] = [];
  for (const n of notes) {
    const pitch = n.p + semitones;
    if (pitch < 0 || pitch > 127) continue;
    const start = Math.round(n.t * TICKS_PER_SECOND);
    const end = Math.max(start + 1, Math.round((n.t + n.d) * TICKS_PER_SECOND));
    const velocity = Math.min(127, Math.max(1, Math.round(n.v * 127)));
    events.push({ tick: start, on: true, pitch, velocity }, { tick: end, on: false, pitch, velocity: 0 });
  }
  // note-offs before note-ons on the same tick, so a repeated pitch re-triggers
  events.sort((a, b) => a.tick - b.tick || Number(a.on) - Number(b.on));

  const track = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20]; // tempo: 500000 µs per quarter
  let tick = 0;
  for (const e of events) {
    track.push(...variableLength(e.tick - tick), e.on ? 0x90 : 0x80, e.pitch, e.velocity);
    tick = e.tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00);

  return Uint8Array.from([
    ...ascii('MThd'),
    ...uint32(6),
    0x00, 0x00, // format 0
    0x00, 0x01, // one track
    TICKS_PER_QUARTER >> 8, TICKS_PER_QUARTER & 0xff,
    ...ascii('MTrk'),
    ...uint32(track.length),
    ...track,
  ]);
}
