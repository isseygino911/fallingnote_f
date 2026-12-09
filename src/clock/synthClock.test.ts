import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SampleState } from './piano.ts';
import { SynthClock } from './synthClock.ts';

const piano = vi.hoisted(() => ({
  settle: (_state: 'ready' | 'error') => {},
  play: vi.fn(),
  press: vi.fn(),
  lift: vi.fn(),
  stopAll: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock('tone', () => ({
  start: () => Promise.resolve(),
  immediate: () => 0,
}));

vi.mock('./piano.ts', () => ({
  createPiano: (onSettled: (state: Exclude<SampleState, 'loading'>) => void) => {
    piano.settle = onSettled;
    return {
      play: piano.play,
      press: piano.press,
      lift: piano.lift,
      stopAll: piano.stopAll,
      dispose: piano.dispose,
    };
  },
}));

const song = {
  version: 1 as const,
  duration: 10,
  notes: [{ t: 0, d: 1, p: 60, v: 0.8 }],
  pedals: [{ t: 0.5, d: 2.5 }],
};

/** The piano reports its samples loaded, and the promise callbacks it triggers settle. */
async function samplesLoaded() {
  piano.settle('ready');
  await Promise.resolve();
}

describe('SynthClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    piano.play.mockClear();
  });

  it('starts once the samples arrive when play was requested first', async () => {
    const clock = new SynthClock(song, () => {});
    clock.play();
    expect(vi.getTimerCount()).toBe(0);

    await samplesLoaded();
    expect(clock.isPlaying()).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    expect(piano.play).toHaveBeenCalledTimes(1);
    clock.dispose();
  });

  it('holds a note released under the pedal until the pedal lifts, stretched by the speed', async () => {
    const clock = new SynthClock(song, () => {});
    clock.setSpeed(0.5);
    clock.play();
    await samplesLoaded();

    expect(piano.play).toHaveBeenCalledWith(60, 0.8, 6, 0);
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
    expect(piano.play).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
