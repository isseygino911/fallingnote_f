import type { Clock } from './clock.ts';

/** The original recording, played by an <audio> element. */
export class AudioClock implements Clock {
  private readonly audio: HTMLAudioElement;
  private readonly onChange: () => void;

  constructor(src: string, onChange: () => void) {
    this.onChange = onChange;
    this.audio = new Audio(src);
    this.audio.preload = 'auto';
    this.audio.preservesPitch = true;
    for (const event of ['play', 'pause', 'ended', 'durationchange', 'error']) {
      this.audio.addEventListener(event, onChange);
    }
  }

  now() {
    return this.audio.currentTime;
  }

  /** Length of the recording in seconds, or null until the browser has read it. */
  duration() {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : null;
  }

  /** True once the browser has given up on loading the recording; Play can do nothing then. */
  failed() {
    return this.audio.error !== null;
  }

  isPlaying() {
    return !this.audio.paused && !this.audio.ended;
  }

  play() {
    this.audio.play().catch(this.onChange);
  }

  pause() {
    this.audio.pause();
  }

  seek(time: number) {
    this.audio.currentTime = time;
  }

  setSpeed(speed: number) {
    this.audio.playbackRate = speed;
  }

  dispose() {
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }
}
