/**
 * Which strings are free to ring, given the keys and the sustain pedal. Says
 * when a pitch's sound should stop: when its key comes up with the pedal up,
 * or when the pedal comes up after its key did.
 */
export class Dampers {
  private readonly down = new Set<number>();
  private readonly ringing = new Set<number>();
  /** the sustain pedal is down */
  pedal = false;

  press(pitch: number) {
    this.down.add(pitch);
    this.ringing.add(pitch);
  }

  /** True when the sound of `pitch` should stop now. */
  release(pitch: number): boolean {
    this.down.delete(pitch);
    if (this.pedal) return false;
    this.ringing.delete(pitch);
    return true;
  }

  /** The pitches whose sound should stop now. */
  setPedal(down: boolean): number[] {
    this.pedal = down;
    if (down) return [];
    const stop = [...this.ringing].filter((pitch) => !this.down.has(pitch));
    for (const pitch of stop) this.ringing.delete(pitch);
    return stop;
  }
}
