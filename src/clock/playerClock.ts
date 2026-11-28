import type { NotesFile } from '../shared/types.ts';
import { AudioClock } from './audioClock.ts';
import type { Clock, Loop } from './clock.ts';
import type { SampleState } from './synthClock.ts';
import { SynthClock } from './synthClock.ts';

/**
 * The clock the player talks to: the recording while the song is at its
 * original pitch, the sampled piano whenever it is transposed. Switching keeps
 * position, speed, loop and play state.
 */
export class PlayerClock implements Clock {
  private readonly song: NotesFile;
  private readonly onChange: () => void;
  private readonly audio: AudioClock;
  private synth: SynthClock | null = null;
  private active: Clock;
  private speed = 1;
  private loop: Loop | null = null;

  constructor(audioSrc: string, song: NotesFile, transpose: number, onChange: () => void) {
    this.song = song;
    this.onChange = onChange;
    this.audio = new AudioClock(audioSrc, onChange);
    this.active = this.audio;
    this.setTranspose(transpose);
  }

  setTranspose(semitones: number) {
    if (semitones === 0) {
      this.activate(this.audio);
      return;
    }
    if (!this.synth) {
      this.synth = new SynthClock(this.song, this.onChange);
      this.synth.setSpeed(this.speed);
      this.synth.setLoop(this.loop);
    }
    this.synth.setOffset(semitones);
    this.activate(this.synth);
  }

  private activate(next: Clock) {
    const previous = this.active;
    if (next === previous) return;
    const wasPlaying = previous.isPlaying();
    previous.pause();
    next.seek(previous.now());
    this.active = next;
    if (wasPlaying) next.play();
    this.onChange();
  }

  /** State of the piano samples while the sampled piano is in use, else null. */
  sampleState(): SampleState | null {
    return this.active === this.synth ? this.synth.sampleState() : null;
  }

  now() {
    return this.active.now();
  }

  isPlaying() {
    return this.active.isPlaying();
  }

  play() {
    this.active.play();
  }

  pause() {
    this.active.pause();
  }

  seek(time: number) {
    this.active.seek(time);
  }

  setSpeed(speed: number) {
    this.speed = speed;
    this.audio.setSpeed(speed);
    this.synth?.setSpeed(speed);
  }

  setLoop(loop: Loop | null) {
    this.loop = loop;
    this.audio.setLoop(loop);
    this.synth?.setLoop(loop);
  }

  dispose() {
    this.audio.dispose();
    this.synth?.dispose();
  }
}
