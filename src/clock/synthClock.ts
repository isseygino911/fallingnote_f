import * as Tone from 'tone';
import type { Note, NotesFile } from '../shared/types.ts';
import { onKeyboard } from '../player/keyboard.ts';
import { firstNoteAtOrAfter } from '../player/visible.ts';
import type { Clock, Loop } from './clock.ts';
import { positionAfter } from './clock.ts';
import type { Piano, SampleState } from './piano.ts';
import { createPiano } from './piano.ts';
import { soundingDurations } from './sustain.ts';

const TICK_MS = 25;
/** Real seconds of notes handed to the audio thread ahead of the playhead. */
const SCHEDULE_AHEAD = 0.2;

/** The transcribed notes played on a sampled piano, shifted by `offset` semitones. */
export class SynthClock implements Clock {
  private readonly notes: Note[];
  /** seconds each note sounds, pedal included; same order as `notes` */
  private readonly sounding: number[];
  private readonly duration: number;
  private readonly onChange: () => void;
  private readonly piano: Piano;
  private samples: SampleState = 'loading';
  private offset = 0;
  private speed = 1;
  private loop: Loop | null = null;
  /** song position at `anchorTime` */
  private position = 0;
  /** audio-context time at which `position` was current */
  private anchorTime = 0;
  /** index of the next note to schedule */
  private cursor = 0;
  /** play was requested; sound starts once the samples and the reverb are ready */
  private playing = false;
  private disposed = false;
  private timer: number | undefined;

  /** Loads at once; the audio context starts with the first play() from a user gesture. */
  constructor(song: NotesFile, onChange: () => void) {
    this.notes = song.notes;
    this.sounding = soundingDurations(song.notes, song.pedals);
    this.duration = song.duration;
    this.onChange = onChange;
    this.piano = createPiano((state) => this.samplesSettled(state));
  }

  private samplesSettled(state: SampleState) {
    if (this.disposed) return;
    this.samples = state;
    if (state === 'error') this.playing = false;
    else if (this.playing) this.start();
    this.onChange();
  }

  private get running() {
    return this.timer !== undefined;
  }

  sampleState() {
    return this.samples;
  }

  setOffset(semitones: number) {
    this.offset = semitones;
    if (this.running) this.anchor(this.now());
  }

  now() {
    if (!this.running) return this.position;
    const elapsed = Tone.immediate() - this.anchorTime;
    return positionAfter(this.position, elapsed, this.speed, this.loop, this.duration);
  }

  isPlaying() {
    return this.playing;
  }

  play() {
    void Tone.start();
    if (this.playing || this.samples === 'error') return;
    this.playing = true;
    if (this.samples === 'ready') this.start();
    this.onChange();
  }

  pause() {
    if (!this.playing) return;
    this.position = this.now();
    this.playing = false;
    this.halt();
    this.onChange();
  }

  seek(time: number) {
    this.anchor(time);
  }

  setSpeed(speed: number) {
    const position = this.now();
    this.speed = speed;
    this.anchor(position);
  }

  setLoop(loop: Loop | null) {
    const position = this.now();
    this.loop = loop;
    this.anchor(position);
  }

  dispose() {
    this.disposed = true;
    this.playing = false;
    this.halt();
    this.piano.dispose();
  }

  private start() {
    this.anchor(this.position >= this.duration ? (this.loop?.a ?? 0) : this.position);
    this.timer = window.setInterval(this.tick, TICK_MS);
    this.tick();
  }

  private halt() {
    window.clearInterval(this.timer);
    this.timer = undefined;
    this.piano.sampler.releaseAll();
  }

  /** Restarts timing and scheduling from `position`, silencing what was queued. */
  private anchor(position: number) {
    this.position = position;
    this.anchorTime = Tone.immediate();
    this.cursor = firstNoteAtOrAfter(this.notes, position);
    if (this.running) this.piano.sampler.releaseAll();
  }

  private tick = () => {
    const elapsed = Tone.immediate() - this.anchorTime;
    const unwrapped = this.position + elapsed * this.speed;
    if (unwrapped >= this.duration) {
      this.position = this.duration;
      this.playing = false;
      this.halt();
      this.onChange();
      return;
    }
    if (this.loop && unwrapped >= this.loop.b) this.anchor(this.now());

    const horizon = Math.min(
      this.position + (Tone.immediate() - this.anchorTime + SCHEDULE_AHEAD) * this.speed,
      this.loop?.b ?? Infinity,
    );
    while (this.cursor < this.notes.length && this.notes[this.cursor].t < horizon) {
      const index = this.cursor++;
      const note = this.notes[index];
      const pitch = note.p + this.offset;
      if (!onKeyboard(pitch)) continue;
      const when = this.anchorTime + (note.t - this.position) / this.speed;
      this.piano.sampler.triggerAttackRelease(
        Tone.mtof(pitch as Tone.Unit.MidiNote),
        this.sounding[index] / this.speed,
        Math.max(when, Tone.immediate()),
        note.v,
      );
    }
  };
}
