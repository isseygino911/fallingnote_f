import { audioBufferToWav } from 'smplr';
import * as Tone from 'tone';
import { Instruments } from '../clock/instruments.ts';
import type { PadSound } from './drumKits.ts';
import { Drums } from './drums.ts';
import type { Looper } from './looper.ts';
import { PEDAL_FADE } from './looper.ts';
import { midiFile } from './midiFile.ts';

/** Seconds kept past the last note's end for the room to die away. */
const TAIL = 3;

/**
 * The whole song as a WAV file, rendered faster than real time with the same
 * samples and room as Play: once from bar 1 to its end, muted tracks left out,
 * no metronome, and the last notes left to ring out.
 */
export async function songWav(looper: Looper, pads: PadSound[]): Promise<Blob> {
  const notes = looper.songNotes();
  const ends = notes.map(({ tick, ticks, pedal }) => looper.seconds(tick + ticks) + (pedal ? PEDAL_FADE : 0));
  const length = Math.max(looper.seconds((looper.songEnd ?? 0) * looper.barTicks), ...ends) + TAIL;
  const rendered = await Tone.Offline(async () => {
    // made inside the render, so they play on its context, at the master level
    Tone.getDestination().volume.value = Tone.gainToDb(looper.master);
    const instruments = new Instruments();
    const drums = new Drums(() => {});
    await Promise.all([
      instruments.ready(notes.filter(({ note }) => !note.drum).map(({ layer }) => layer.sound)),
      drums.ready(notes.filter(({ note }) => note.drum).map(({ note }) => pads[note.pitch])),
    ]);
    for (const { layer, note, tick, ticks, pedal } of notes) {
      const time = looper.seconds(tick);
      if (note.drum) drums.hit(pads[note.pitch], note.velocity, time);
      else instruments.play(layer.sound, note.pitch, note.velocity, looper.seconds(ticks), time, pedal ? PEDAL_FADE : undefined);
    }
  }, length);
  return audioBufferToWav(rendered.get()!);
}

/** The whole song as a Standard MIDI File, as `songWav` hears it. */
export const songMidi = (looper: Looper): Blob =>
  new Blob(
    [
      midiFile({
        bpm: looper.bpm,
        signature: looper.signature,
        ppq: Tone.getTransport().PPQ,
        layers: looper.layers,
        notes: looper.songNotes(),
      }),
    ],
    { type: 'audio/midi' },
  );

/** Saves `blob` to the user's downloads as `name`. */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // the download has its own hold on the file once started
  setTimeout(() => URL.revokeObjectURL(url));
}
