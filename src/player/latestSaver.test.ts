import { describe, expect, it, vi } from 'vitest';
import { latestSaver } from './latestSaver.ts';

/** A save whose requests are settled by hand, in any order. */
function manualSave() {
  const calls: { value: number; resolve: () => void; reject: (reason: Error) => void }[] = [];
  const save = (value: number) =>
    new Promise<void>((resolve, reject) => calls.push({ value, resolve, reject }));
  return { calls, save };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('latestSaver', () => {
  it('saves a value straight away', () => {
    const { calls, save } = manualSave();
    latestSaver(save, () => {})(2);
    expect(calls.map((call) => call.value)).toEqual([2]);
  });

  it('sends only the newest value once the save under way settles', async () => {
    const { calls, save } = manualSave();
    const push = latestSaver(save, () => {});
    push(1);
    push(2);
    push(3);
    expect(calls).toHaveLength(1);

    calls[0].resolve();
    await settled();
    expect(calls.map((call) => call.value)).toEqual([1, 3]);

    calls[1].resolve();
    await settled();
    expect(calls).toHaveLength(2);
  });

  it('reports a failed save and still sends what came after it', async () => {
    const { calls, save } = manualSave();
    const onError = vi.fn();
    const push = latestSaver(save, onError);
    push(1);
    push(2);

    calls[0].reject(new Error('offline'));
    await settled();
    expect(onError).toHaveBeenCalledWith(new Error('offline'));
    expect(calls.map((call) => call.value)).toEqual([1, 2]);

    calls[1].resolve();
    await settled();
    push(0);
    expect(calls.map((call) => call.value)).toEqual([1, 2, 0]);
  });
});
