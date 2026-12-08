import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Looper } from './looper.ts';
import type { SavedLoops } from './loopStore.ts';

const BAR = 768;

const tone = vi.hoisted(() => {
  const makeTransport = () => {
    const transport = {
      bpm: { value: 0 },
      PPQ: 192,
      state: 'stopped',
      /** the transport's own position, which the looper reads while it runs */
      ticks: 0,
      timeSignature: [0, 0],
      position: 0 as number | string,
      start: vi.fn(() => {
        transport.state = 'started';
      }),
      stop: vi.fn(() => {
        transport.state = 'stopped';
      }),
      cancel: vi.fn(),
      scheduleRepeat: vi.fn(() => 1),
      scheduleOnce: vi.fn(() => 2),
      clear: vi.fn(),
      getTicksAtTime: () => tone.heardTick,
    };
    return transport;
  };
  interface FakePart {
    loop: boolean;
    loopEnd: string;
    /** what the part calls for each note as it comes round */
    callback: (time: number, note: unknown) => void;
    /** the notes the part was made with */
    notes: { tick: number; duration: number; pitch: number; drum: boolean }[];
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
  }
  const tone = {
    transport: makeTransport(),
    makeTransport,
    /** the tick being heard now, as `getTicksAtTime` answers */
    heardTick: 0,
    parts: [] as FakePart[],
  };
  return tone;
});

vi.mock('tone', () => ({
  getTransport: () => tone.transport,
  getDraw: () => ({ schedule: (callback: () => void) => callback() }),
  immediate: () => 0,
  start: () => Promise.resolve(),
  Synth: class {
    oscillator = {};
    envelope = {};
    volume = {};
    triggerAttackRelease = vi.fn();
    toDestination() {
      return this;
    }
    dispose() {}
  },
  Part: class {
    loop = false;
    loopEnd = '';
    start = vi.fn();
    stop = vi.fn();
    dispose = vi.fn();
    constructor(
      public callback: (time: number, note: unknown) => void,
      public notes: { tick: number; duration: number; pitch: number; drum: boolean }[],
    ) {
      tone.parts.push(this);
    }
  },
}));

const playNote = vi.fn();
const onChange = vi.fn();

/** A looper whose count-in is off, so recording starts at once on bar 1. */
function newLooper() {
  const looper = new Looper(playNote, onChange);
  looper.setCountIn(false);
  return looper;
}

/** Records one note from bar 1 up to tick 400 and presses Done. */
function recordOneNote(looper: Looper) {
  looper.record();
  tone.heardTick = 0;
  looper.noteOn(60, 0.8);
  tone.heardTick = 190;
  looper.noteOff(60);
  tone.heardTick = 400;
  looper.done();
}

/** Two layers; the transport is stopped between them so the second also records from bar 1. */
function looperWithTwoLayers() {
  const looper = newLooper();
  recordOneNote(looper);
  looper.stopAll();
  recordOneNote(looper);
  looper.stopAll();
  return looper;
}

/** Plays the first note of a layer's part, as the transport would when it comes round. */
function fireFirstNote(part: (typeof tone.parts)[number]) {
  part.callback(0, part.notes[0]);
}

describe('Looper', () => {
  beforeEach(() => {
    tone.transport = tone.makeTransport();
    tone.heardTick = 0;
    tone.parts = [];
    playNote.mockClear();
    onChange.mockClear();
  });

  describe('setBpm', () => {
    it.each([
      [10, 40],
      [500, 240],
      [100.4, 100],
      [100.6, 101],
    ])('turns %f into %i', (given, expected) => {
      const looper = newLooper();
      looper.setBpm(given);
      expect(looper.bpm).toBe(expected);
      expect(tone.transport.bpm.value).toBe(expected);
    });
  });

  describe('setSignature', () => {
    it('changes the meter while there is no layer', () => {
      const looper = newLooper();
      looper.setSignature('3/4');
      expect(looper.signature).toBe('3/4');
    });

    it('is ignored once a layer exists', () => {
      const looper = newLooper();
      recordOneNote(looper);
      looper.setSignature('3/4');
      expect(looper.signature).toBe('4/4');
    });
  });

  describe('record', () => {
    it('starts the stopped transport and counts in one bar', () => {
      const looper = new Looper(playNote, onChange);
      looper.record();
      expect(tone.transport.start).toHaveBeenCalled();
      expect(looper.recording).toBe('count-in');
      expect(tone.transport.scheduleOnce).toHaveBeenCalledWith(expect.any(Function), `${BAR}i`);
    });

    it('records at once with the count-in off', () => {
      const looper = newLooper();
      looper.record();
      expect(tone.transport.start).toHaveBeenCalled();
      expect(looper.recording).toBe('recording');
    });

    it('moves from the count-in to recording when the bar line comes', () => {
      const looper = new Looper(playNote, onChange);
      looper.record();
      const [startRecording] = tone.transport.scheduleOnce.mock.calls[0] as unknown as [(time: number) => void];
      startRecording(0);
      expect(looper.recording).toBe('recording');
    });

    it('waits for the next bar line while the transport runs', () => {
      const looper = newLooper();
      tone.transport.state = 'started';
      tone.transport.ticks = 1000;
      looper.record();
      expect(tone.transport.start).not.toHaveBeenCalled();
      expect(looper.recording).toBe('count-in');
      expect(tone.transport.scheduleOnce).toHaveBeenCalledWith(expect.any(Function), `${2 * BAR}i`);
    });
  });

  describe('done', () => {
    it('makes no layer during the count-in', () => {
      const looper = new Looper(playNote, onChange);
      looper.record();
      tone.heardTick = 100;
      looper.done();
      expect(looper.layers).toEqual([]);
      expect(looper.recording).toBe('off');
    });

    it('makes no layer when nothing was played', () => {
      const looper = newLooper();
      looper.record();
      tone.heardTick = 400;
      looper.done();
      expect(looper.layers).toEqual([]);
      expect(looper.recording).toBe('off');
    });

    it('makes a playing layer of whole bars from what was played', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.recording).toBe('off');
      expect(looper.layers).toHaveLength(1);
      expect(looper.layers[0]).toMatchObject({ name: 'Loop 1', bars: 1, playing: true, drums: false });
    });

    it('makes the layer audible: neither muted nor soloed', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.layers[0]).toMatchObject({ muted: false, solo: false });
    });

    it('keeps the baked notes on the layer', () => {
      const looper = newLooper();
      recordOneNote(looper);
      const [layer] = looper.layers;
      expect(layer.notes).toHaveLength(1);
      expect(layer.notes[0]).toMatchObject({ pitch: 60, drum: false, velocity: 0.8 });
      expect(tone.parts[0].notes).toEqual(layer.notes.map((note) => expect.objectContaining(note)));
    });

    it('loops the layer over its bars from the bar line after Done', () => {
      const looper = newLooper();
      recordOneNote(looper);
      const [part] = tone.parts;
      expect(part.loop).toBe(true);
      expect(part.loopEnd).toBe(`${BAR}i`);
      expect(part.start).toHaveBeenCalledWith(`${BAR}i`);
    });

    it('notes the tick the layer starts from: the end of the bars recorded', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.layers[0].from).toBe(BAR);
    });
  });

  describe('drums', () => {
    it('records a hit as a drum note one tick long', () => {
      const looper = newLooper();
      looper.setQuantize('Off');
      looper.record();
      tone.heardTick = 100;
      looper.hit(3, 0.9);
      tone.heardTick = 400;
      looper.done();
      expect(tone.parts[0].notes).toEqual([
        expect.objectContaining({ tick: 100, duration: 1, pitch: 3, drum: true, velocity: 0.9 }),
      ]);
    });

    it('ignores a hit while not recording', () => {
      const looper = newLooper();
      looper.hit(0, 1);
      looper.record();
      tone.heardTick = 400;
      looper.done();
      expect(looper.layers).toEqual([]);
    });

    it('does not let a note-off with the same number end a drum hit', () => {
      const looper = newLooper();
      looper.record();
      tone.heardTick = 0;
      looper.hit(5, 1);
      tone.heardTick = 300;
      looper.noteOff(5);
      tone.heardTick = 400;
      looper.done();
      expect(tone.parts[0].notes[0]).toMatchObject({ pitch: 5, drum: true, duration: 1 });
    });

    it('still ends a piano note that shares its number with a drum pad', () => {
      const looper = newLooper();
      looper.setQuantize('Off');
      looper.record();
      tone.heardTick = 0;
      looper.noteOn(5, 1);
      looper.hit(5, 1);
      tone.heardTick = 300;
      looper.noteOff(5);
      tone.heardTick = 400;
      looper.done();
      const piano = tone.parts[0].notes.find((note) => !note.drum);
      expect(piano?.duration).toBe(300);
    });

    it('names a layer of only drum hits "Drums N" and marks it as drums', () => {
      const looper = newLooper();
      looper.record();
      looper.hit(0, 1);
      tone.heardTick = 400;
      looper.done();
      expect(looper.layers[0]).toMatchObject({ name: 'Drums 1', drums: true });
    });

    it('names a layer mixing drums and piano "Loop N" and not drums', () => {
      const looper = newLooper();
      looper.record();
      looper.hit(0, 1);
      looper.noteOn(60, 1);
      tone.heardTick = 400;
      looper.done();
      expect(looper.layers[0]).toMatchObject({ name: 'Loop 1', drums: false });
    });

    it('numbers layers across both kinds', () => {
      const looper = newLooper();
      recordOneNote(looper);
      looper.stopAll();
      looper.record();
      tone.heardTick = 0;
      looper.hit(1, 1);
      tone.heardTick = 400;
      looper.done();
      expect(looper.layers.map((layer) => layer.name)).toEqual(['Loop 1', 'Drums 2']);
    });
  });

  describe('layers', () => {
    function looperWithLayer() {
      const looper = newLooper();
      recordOneNote(looper);
      return { looper, id: looper.layers[0].id, part: tone.parts[0] };
    }

    it('stops a playing layer when toggled', () => {
      const { looper, id, part } = looperWithLayer();
      looper.toggleLayer(id);
      expect(part.stop).toHaveBeenCalled();
      expect(looper.layers[0].playing).toBe(false);
      expect(looper.layers[0].from).toBeNull();
    });

    it('restarts a stopped layer at the next bar line while the transport runs', () => {
      const { looper, id, part } = looperWithLayer();
      looper.toggleLayer(id);
      tone.transport.ticks = 800;
      looper.toggleLayer(id);
      expect(part.start).toHaveBeenLastCalledWith(`${2 * BAR}i`);
      expect(looper.layers[0].playing).toBe(true);
      expect(looper.layers[0].from).toBe(2 * BAR);
    });

    it('starts a stopped layer from 0 while the transport is stopped', () => {
      const looper = looperWithTwoLayers();
      looper.toggleLayer(looper.layers[0].id);
      expect(looper.layers[0]).toMatchObject({ playing: true, from: 0 });
    });

    it('renames a layer, trimming the name', () => {
      const { looper, id } = looperWithLayer();
      looper.renameLayer(id, '  Bass ');
      expect(looper.layers[0].name).toBe('Bass');
    });

    it('ignores an empty name', () => {
      const { looper, id } = looperWithLayer();
      looper.renameLayer(id, '   ');
      expect(looper.layers[0].name).toBe('Loop 1');
    });

    it('disposes the part of a deleted layer', () => {
      const { looper, id, part } = looperWithLayer();
      looper.deleteLayer(id);
      expect(part.dispose).toHaveBeenCalled();
      expect(looper.layers).toEqual([]);
    });
  });

  describe('mute and solo', () => {
    function looperWithTwoPlayingLayers() {
      const looper = looperWithTwoLayers();
      looper.playAll();
      onChange.mockClear();
      return { looper, first: looper.layers[0], second: looper.layers[1] };
    }

    it('flips mute and reports the change', () => {
      const { looper, first } = looperWithTwoPlayingLayers();
      looper.toggleMute(first.id);
      expect(first.muted).toBe(true);
      expect(onChange).toHaveBeenCalledTimes(1);
      looper.toggleMute(first.id);
      expect(first.muted).toBe(false);
    });

    it('flips solo and reports the change', () => {
      const { looper, first } = looperWithTwoPlayingLayers();
      looper.toggleSolo(first.id);
      expect(first.solo).toBe(true);
      expect(onChange).toHaveBeenCalledTimes(1);
      looper.toggleSolo(first.id);
      expect(first.solo).toBe(false);
    });

    it('hears every layer while none is muted or soloed', () => {
      const { looper, first, second } = looperWithTwoPlayingLayers();
      expect(looper.audible(first)).toBe(true);
      expect(looper.audible(second)).toBe(true);
    });

    it('does not hear a muted layer', () => {
      const { looper, first, second } = looperWithTwoPlayingLayers();
      looper.toggleMute(first.id);
      expect(looper.audible(first)).toBe(false);
      expect(looper.audible(second)).toBe(true);
    });

    it('hears only the soloed layers', () => {
      const { looper, first, second } = looperWithTwoPlayingLayers();
      looper.toggleSolo(first.id);
      expect(looper.audible(first)).toBe(true);
      expect(looper.audible(second)).toBe(false);
      looper.toggleSolo(second.id);
      expect(looper.audible(second)).toBe(true);
    });

    it('does not hear a layer that is both muted and soloed', () => {
      const { looper, first } = looperWithTwoPlayingLayers();
      looper.toggleSolo(first.id);
      looper.toggleMute(first.id);
      expect(looper.audible(first)).toBe(false);
    });

    it('plays the notes of an audible layer', () => {
      looperWithTwoPlayingLayers();
      fireFirstNote(tone.parts[0]);
      expect(playNote).toHaveBeenCalledTimes(1);
    });

    it('plays no note of a muted layer, without stopping or restarting it', () => {
      const { looper, first } = looperWithTwoPlayingLayers();
      const [part] = tone.parts;
      const starts = part.start.mock.calls.length;
      const stops = part.stop.mock.calls.length;
      looper.toggleMute(first.id);
      fireFirstNote(part);
      expect(playNote).not.toHaveBeenCalled();
      expect(first.playing).toBe(true);
      expect(part.start.mock.calls).toHaveLength(starts);
      expect(part.stop.mock.calls).toHaveLength(stops);
    });

    it('plays no note of a layer while another is soloed', () => {
      const { looper, second } = looperWithTwoPlayingLayers();
      looper.toggleSolo(second.id);
      fireFirstNote(tone.parts[0]);
      expect(playNote).not.toHaveBeenCalled();
      fireFirstNote(tone.parts[1]);
      expect(playNote).toHaveBeenCalledTimes(1);
    });
  });

  describe('stopAll and playAll', () => {
    it('stops the transport and marks every layer stopped', () => {
      const looper = looperWithTwoLayers();
      looper.playAll();
      tone.transport.stop.mockClear();
      looper.stopAll();
      expect(tone.transport.stop).toHaveBeenCalled();
      expect(looper.layers.map((layer) => layer.playing)).toEqual([false, false]);
      expect(looper.layers.map((layer) => layer.from)).toEqual([null, null]);
      for (const part of tone.parts) expect(part.stop).toHaveBeenLastCalledWith(0);
    });

    it('restarts every layer at 0', () => {
      const looper = looperWithTwoLayers();
      expect(looper.layers.map((layer) => layer.playing)).toEqual([false, false]);
      tone.transport.start.mockClear();
      looper.playAll();
      for (const part of tone.parts) expect(part.start).toHaveBeenLastCalledWith('0i');
      expect(looper.layers.map((layer) => layer.playing)).toEqual([true, true]);
      expect(looper.layers.map((layer) => layer.from)).toEqual([0, 0]);
      expect(tone.transport.start).toHaveBeenCalled();
    });
  });

  describe('heardTick and barTicks', () => {
    it('answers the tick being heard while the transport runs', () => {
      const looper = newLooper();
      tone.transport.state = 'started';
      tone.heardTick = 1234;
      expect(looper.heardTick()).toBe(1234);
    });

    it('answers null while the transport is stopped', () => {
      const looper = newLooper();
      tone.heardTick = 1234;
      expect(looper.heardTick()).toBeNull();
    });

    it('counts the ticks of a bar in the current signature', () => {
      const looper = newLooper();
      expect(looper.barTicks).toBe(BAR);
      looper.setSignature('3/4');
      expect(looper.barTicks).toBe(576);
    });
  });

  describe('snapshot and restore', () => {
    const SAVED: SavedLoops = {
      bpm: 120,
      signature: '3/4',
      quantize: '1/16',
      layers: [
        {
          name: 'Bass',
          bars: 2,
          muted: true,
          solo: false,
          notes: [{ tick: 0, duration: 190, pitch: 60, drum: false, velocity: 0.8 }],
        },
        {
          name: 'Kick',
          bars: 1,
          muted: false,
          solo: true,
          notes: [{ tick: 96, duration: 1, pitch: 2, drum: true, velocity: 1 }],
        },
      ],
    };

    it('snapshots the tempo, meter, quantize and the layers worth saving', () => {
      const looper = newLooper();
      looper.setBpm(110);
      looper.setQuantize('1/4');
      recordOneNote(looper);
      looper.toggleMute(looper.layers[0].id);
      const [layer] = looper.layers;
      expect(looper.snapshot()).toEqual({
        bpm: 110,
        signature: '4/4',
        quantize: '1/4',
        layers: [{ name: 'Loop 1', bars: 1, notes: layer.notes, muted: true, solo: false }],
      });
    });

    it('restores the tempo, meter and quantize', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(looper).toMatchObject({ bpm: 120, signature: '3/4', quantize: '1/16' });
      expect(tone.transport.bpm.value).toBe(120);
    });

    it('rebuilds the layers stopped, with their name, bars, notes and flags', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(looper.layers).toHaveLength(2);
      expect(looper.layers[0]).toMatchObject({ ...SAVED.layers[0], drums: false, playing: false, from: null });
      expect(looper.layers[1]).toMatchObject({ ...SAVED.layers[1], drums: true, playing: false, from: null });
      expect(looper.layers[0].id).not.toBe(looper.layers[1].id);
    });

    it('gives the rebuilt parts the saved notes, without starting them', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(tone.parts).toHaveLength(2);
      expect(tone.parts[0].notes).toEqual(SAVED.layers[0].notes.map((note) => expect.objectContaining(note)));
      for (const part of tone.parts) expect(part.start).not.toHaveBeenCalled();
    });

    it('reports the change', () => {
      const looper = newLooper();
      onChange.mockClear();
      looper.restore(SAVED);
      expect(onChange).toHaveBeenCalled();
    });

    it('snapshots what it restored', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(looper.snapshot()).toEqual(SAVED);
    });

    it('keeps a restored muted layer silent', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      fireFirstNote(tone.parts[0]);
      expect(playNote).not.toHaveBeenCalled();
    });
  });

  describe('startClick and stopClick', () => {
    it('starts the stopped transport from position 0 and reports the change', () => {
      const looper = newLooper();
      tone.transport.position = '3:0:0';
      onChange.mockClear();
      looper.startClick();
      expect(tone.transport.position).toBe(0);
      expect(tone.transport.start).toHaveBeenCalledWith(0);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('does nothing when the transport is already started', () => {
      const looper = newLooper();
      tone.transport.state = 'started';
      tone.transport.position = '3:0:0';
      onChange.mockClear();
      looper.startClick();
      expect(tone.transport.start).not.toHaveBeenCalled();
      expect(tone.transport.position).toBe('3:0:0');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('stops the transport it started and clears the beat', () => {
      const looper = newLooper();
      looper.startClick();
      looper.beat = { bar: 1, beat: 2, countIn: false };
      onChange.mockClear();
      looper.stopClick();
      expect(tone.transport.stop).toHaveBeenCalledTimes(1);
      expect(looper.beat).toBeNull();
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('does nothing the second time', () => {
      const looper = newLooper();
      looper.startClick();
      looper.stopClick();
      onChange.mockClear();
      looper.stopClick();
      expect(tone.transport.stop).toHaveBeenCalledTimes(1);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('does nothing when the click was never started', () => {
      const looper = newLooper();
      tone.transport.state = 'started';
      looper.beat = { bar: 1, beat: 1, countIn: false };
      onChange.mockClear();
      looper.stopClick();
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(looper.beat).toEqual({ bar: 1, beat: 1, countIn: false });
      expect(onChange).not.toHaveBeenCalled();
    });

    it('leaves the transport running when a recording began after the click', () => {
      const looper = newLooper();
      looper.startClick();
      looper.record();
      looper.stopClick();
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(tone.transport.state).toBe('started');
    });

    it('leaves the transport running when a layer is playing', () => {
      const looper = newLooper();
      recordOneNote(looper);
      tone.transport.state = 'stopped';
      looper.startClick();
      looper.stopClick();
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(tone.transport.state).toBe('started');
    });
  });
});
