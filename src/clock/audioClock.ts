import type { Clock, Loop } from './clock.ts';
import { wrapLoop } from './clock.ts';

/** The original recording, played by an <audio> element. */
export class AudioClock implements Clock {
  private readonly audio: HTMLAudioElement;
  private readonly onChange: () => void;
  private loop: Loop | null = null;

  constructor(src: string, onChange: () => void) {
    this.onChange = onChange;
    this.audio = new Audio();
    // set before the address: a backend on another origin (VITE_API_URL) only answers a request that names its origin
    this.audio.crossOrigin = 'anonymous';
    this.audio.src = src;
    this.audio.preload = 'auto';
    this.audio.preservesPitch = true;
    for (const event of ['play', 'pause', 'ended', 'durationchange', 'error']) {
      this.audio.addEventListener(event, onChange);
    }
    // Keeps the loop turning while the tab is hidden and no frame asks for now().
    this.audio.addEventListener('timeupdate', this.applyLoop);
  }

  private applyLoop = () => {
    const time = this.audio.currentTime;
    const wrapped = wrapLoop(time, this.loop);
    if (wrapped !== time) this.audio.currentTime = wrapped;
    return wrapped;
  };

  now() {
    return this.applyLoop();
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

  setLoop(loop: Loop | null) {
    this.loop = loop;
  }

  dispose() {
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }
}
