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

/** How good the MP3 is, in kilobits a second. */
const MP3_KBPS = 192;
/** Samples the MP3 encoder takes at a time: one of its frames. */
const MP3_FRAME = 1152;

/**
 * The whole song as audio, rendered faster than real time with the same
 * samples and room as Play: once from bar 1 to its end, muted tracks left out,
 * no metronome, and the last notes left to ring out.
 */
async function rendered(looper: Looper, pads: PadSound[]): Promise<AudioBuffer> {
  const notes = looper.songNotes();
  const ends = notes.map(({ tick, ticks, pedal }) => looper.seconds(tick + ticks) + (pedal ? PEDAL_FADE : 0));
  const length = Math.max(looper.seconds((looper.songEnd ?? 0) * looper.barTicks), ...ends) + TAIL;
  const audio = await Tone.Offline(async () => {
    // made inside the render, so they play on its context, at the master level
    Tone.getDestination().volume.value = Tone.gainToDb(looper.master);
    const instruments = new Instruments();
    const drums = new Drums(() => {}, instruments.desk);
    for (const { id, pan, reverb, volume } of looper.layers) instruments.desk.set(id, pan, reverb, volume);
    await Promise.all([
      instruments.ready(notes.filter(({ note }) => !note.drum).map(({ layer }) => ({ sound: layer.sound, channel: layer.id }))),
      ...notes.filter(({ note }) => note.drum).map(({ layer, note }) => drums.ready([pads[note.pitch]], layer.id)),
    ]);
    for (const { layer, note, tick, ticks, pedal } of notes) {
      const time = looper.seconds(tick);
      if (note.drum) drums.hit(pads[note.pitch], note.velocity, time, layer.id);
      else
        instruments.play(layer.sound, note.pitch, note.velocity, looper.seconds(ticks), time, pedal ? PEDAL_FADE : undefined, layer.id);
    }
  }, length);
  return audio.get()!;
}

/** The whole song as a WAV file. */
export const songWav = async (looper: Looper, pads: PadSound[]): Promise<Blob> => audioBufferToWav(await rendered(looper, pads));

/** The whole song as an MP3 file; the encoder is fetched the first time one is made. */
export async function songMp3(looper: Looper, pads: PadSound[]): Promise<Blob> {
  const [audio, { Mp3Encoder }] = await Promise.all([rendered(looper, pads), import('@breezystack/lamejs')]);
  const encoder = new Mp3Encoder(audio.numberOfChannels, audio.sampleRate, MP3_KBPS);
  // the encoder takes 16-bit samples
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
    Int16Array.from(audio.getChannelData(i), (sample) => Math.max(-1, Math.min(1, sample)) * 0x7fff),
  );
  const parts: Uint8Array[] = [];
  for (let at = 0; at < audio.length; at += MP3_FRAME) {
    const [left, right] = channels.map((channel) => channel.subarray(at, at + MP3_FRAME));
    parts.push(encoder.encodeBuffer(left, right));
  }
  parts.push(encoder.flush());
  return new Blob(parts as BlobPart[], { type: 'audio/mpeg' });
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
