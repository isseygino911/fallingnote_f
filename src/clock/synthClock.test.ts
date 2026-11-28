import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SynthClock } from './synthClock.ts';

const sampler = vi.hoisted(() => ({ onload: () => {}, triggerAttackRelease: vi.fn() }));

vi.mock('tone', () => ({
  start: () => Promise.resolve(),
  immediate: () => 0,
  mtof: (pitch: number) => pitch,
  Sampler: class {
    triggerAttackRelease = sampler.triggerAttackRelease;
    constructor(options: { onload: () => void }) {
      sampler.onload = options.onload;
    }
    connect() {
      return this;
    }
    releaseAll() {}
    dispose() {}
  },
  Reverb: class {
    ready = Promise.resolve();
    toDestination() {
      return this;
    }
    dispose() {}
  },
}));

const song = {
  version: 1 as const,
  duration: 10,
  notes: [{ t: 0, d: 1, p: 60, v: 0.8 }],
  pedals: [{ t: 0.5, d: 2.5 }],
};

/** Lets the reverb's ready promise settle after the samples have loaded. */
async function samplesLoaded() {
  sampler.onload();
  await Promise.resolve();
}

describe('SynthClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    sampler.triggerAttackRelease.mockClear();
  });

  it('starts once the samples arrive when play was requested first', async () => {
    const clock = new SynthClock(song, () => {});
    clock.play();
    expect(vi.getTimerCount()).toBe(0);

    await samplesLoaded();
    expect(clock.isPlaying()).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    expect(sampler.triggerAttackRelease).toHaveBeenCalledTimes(1);
    clock.dispose();
  });

  it('holds a note released under the pedal until the pedal lifts, stretched by the speed', async () => {
    const clock = new SynthClock(song, () => {});
    clock.setSpeed(0.5);
    clock.play();
    await samplesLoaded();

    expect(sampler.triggerAttackRelease).toHaveBeenCalledWith(60, 6, 0, 0.8);
    clock.dispose();
  });

  it('stays stopped when the samples arrive after dispose', async () => {
    const onChange = vi.fn();
    const clock = new SynthClock(song, onChange);
    clock.play();
    clock.dispose();
    onChange.mockClear();

    await samplesLoaded();
    expect(clock.isPlaying()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(sampler.triggerAttackRelease).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
