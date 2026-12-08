import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenToMidi, parseMidi } from './midi.ts';
import type { MidiEvent, MidiStatus } from './midi.ts';

describe('parseMidi', () => {
  it('reads a note-on with its velocity scaled to 0–1', () => {
    expect(parseMidi([0x90, 60, 127])).toEqual({ kind: 'on', channel: 0, pitch: 60, velocity: 1 });
    expect(parseMidi([0x90, 60, 64])).toEqual({ kind: 'on', channel: 0, pitch: 60, velocity: 64 / 127 });
  });

  it('reads a note-on on any channel, reporting the channel', () => {
    expect(parseMidi([0x93, 72, 127])).toEqual({ kind: 'on', channel: 3, pitch: 72, velocity: 1 });
    expect(parseMidi([0x99, 36, 127])).toEqual({ kind: 'on', channel: 9, pitch: 36, velocity: 1 });
    expect(parseMidi([0x9f, 48, 127])).toEqual({ kind: 'on', channel: 15, pitch: 48, velocity: 1 });
  });

  it('reads a note-on with velocity 0 as a note-off on its channel', () => {
    expect(parseMidi([0x90, 60, 0])).toEqual({ kind: 'off', channel: 0, pitch: 60 });
    expect(parseMidi([0x93, 60, 0])).toEqual({ kind: 'off', channel: 3, pitch: 60 });
  });

  it('reads a note-off on any channel, reporting the channel', () => {
    expect(parseMidi([0x80, 60, 40])).toEqual({ kind: 'off', channel: 0, pitch: 60 });
    expect(parseMidi([0x82, 61, 0])).toEqual({ kind: 'off', channel: 2, pitch: 61 });
    expect(parseMidi([0x89, 38, 20])).toEqual({ kind: 'off', channel: 9, pitch: 38 });
  });

  it('reads the sustain pedal: down from 64, up below', () => {
    expect(parseMidi([0xb0, 64, 127])).toEqual({ kind: 'pedal', down: true });
    expect(parseMidi([0xb0, 64, 64])).toEqual({ kind: 'pedal', down: true });
    expect(parseMidi([0xb0, 64, 63])).toEqual({ kind: 'pedal', down: false });
    expect(parseMidi([0xb2, 64, 0])).toEqual({ kind: 'pedal', down: false });
  });

  it('ignores other controllers', () => {
    expect(parseMidi([0xb0, 1, 127])).toBeNull();
    expect(parseMidi([0xb0, 66, 127])).toBeNull();
  });

  it('ignores short messages and other message types', () => {
    expect(parseMidi([0xf8])).toBeNull();
    expect(parseMidi([0x90, 60])).toBeNull();
    expect(parseMidi([])).toBeNull();
    expect(parseMidi([0xa0, 60, 100])).toBeNull();
    expect(parseMidi([0xe0, 0, 64])).toBeNull();
  });
});

interface FakeInput {
  name: string | null;
  state: string;
  onmidimessage: ((message: { data: Uint8Array; timeStamp?: number }) => void) | null;
}

function fakeInput(name: string | null, state = 'connected'): FakeInput {
  return { name, state, onmidimessage: null };
}

function stubMidi(request: (() => Promise<unknown>) | undefined) {
  vi.stubGlobal('navigator', { requestMIDIAccess: request });
}

function stubMidiAccess(inputs: FakeInput[]) {
  const access = { inputs: new Map(inputs.map((input, i) => [String(i), input])), onstatechange: null };
  stubMidi(() => Promise.resolve(access));
  return access;
}

/** Lets the promise from requestMIDIAccess settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function listen() {
  const events: MidiEvent[] = [];
  const times: number[] = [];
  const statuses: MidiStatus[] = [];
  const stop = listenToMidi(
    (event, time) => {
      events.push(event);
      times.push(time);
    },
    (status) => statuses.push(status),
  );
  return { events, times, statuses, stop };
}

describe('listenToMidi', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports unsupported when the browser has no MIDI access', () => {
    stubMidi(undefined);
    const { statuses } = listen();
    expect(statuses).toEqual([{ kind: 'unsupported' }]);
  });

  it('reports connecting, then the names of the connected inputs', async () => {
    stubMidiAccess([fakeInput('Piano'), fakeInput('Pad')]);
    const { statuses } = listen();
    expect(statuses).toEqual([{ kind: 'connecting' }]);
    await settle();
    expect(statuses.at(-1)).toEqual({ kind: 'ready', inputs: ['Piano', 'Pad'] });
  });

  it('leaves out inputs that are not connected', async () => {
    stubMidiAccess([fakeInput('Piano'), fakeInput('Old', 'disconnected')]);
    const { statuses } = listen();
    await settle();
    expect(statuses.at(-1)).toEqual({ kind: 'ready', inputs: ['Piano'] });
  });

  it('reports denied when access is refused', async () => {
    stubMidi(() => Promise.reject(new Error('denied')));
    const { statuses } = listen();
    await settle();
    expect(statuses.at(-1)).toEqual({ kind: 'denied' });
  });

  it('forwards parsed messages from an input and drops the ones it ignores', async () => {
    const input = fakeInput('Piano');
    stubMidiAccess([input]);
    const { events } = listen();
    await settle();
    input.onmidimessage?.({ data: new Uint8Array([0x90, 60, 127]) });
    input.onmidimessage?.({ data: new Uint8Array([0xf8]) });
    input.onmidimessage?.({ data: new Uint8Array([0xb0, 64, 127]) });
    expect(events).toEqual([
      { kind: 'on', channel: 0, pitch: 60, velocity: 1 },
      { kind: 'pedal', down: true },
    ]);
  });

  it("passes the message's own timestamp, in seconds", async () => {
    const input = fakeInput('Piano');
    stubMidiAccess([input]);
    const { times } = listen();
    await settle();
    input.onmidimessage?.({ data: new Uint8Array([0x90, 60, 127]), timeStamp: 1500 });
    expect(times).toEqual([1.5]);
  });

  it.each([[undefined], [0]])('falls back to the current time when the timestamp is %s', async (timeStamp) => {
    const input = fakeInput('Piano');
    stubMidiAccess([input]);
    const { times } = listen();
    await settle();
    const before = performance.now() / 1000;
    input.onmidimessage?.({ data: new Uint8Array([0x90, 60, 127]), timeStamp });
    const after = performance.now() / 1000;
    expect(times).toHaveLength(1);
    expect(times[0]).toBeGreaterThanOrEqual(before);
    expect(times[0]).toBeLessThanOrEqual(after);
  });

  it('listens to an input plugged in later', async () => {
    const access = stubMidiAccess([fakeInput('Piano')]);
    const { events, statuses } = listen();
    await settle();
    const late = fakeInput('Late');
    access.inputs.set('late', late);
    (access.onstatechange as unknown as () => void)();
    expect(statuses.at(-1)).toEqual({ kind: 'ready', inputs: ['Piano', 'Late'] });
    late.onmidimessage?.({ data: new Uint8Array([0x80, 61, 0]) });
    expect(events).toEqual([{ kind: 'off', channel: 0, pitch: 61 }]);
  });

  it('stops listening to every input when stopped', async () => {
    const inputs = [fakeInput('Piano'), fakeInput('Pad')];
    stubMidiAccess(inputs);
    const { stop } = listen();
    await settle();
    expect(inputs.every((input) => input.onmidimessage !== null)).toBe(true);
    stop();
    expect(inputs.every((input) => input.onmidimessage === null)).toBe(true);
  });

  it('reports nothing if stopped before access is granted', async () => {
    const input = fakeInput('Piano');
    stubMidiAccess([input]);
    const { statuses, stop } = listen();
    stop();
    await settle();
    expect(statuses).toEqual([{ kind: 'connecting' }]);
    expect(input.onmidimessage).toBeNull();
  });
});
