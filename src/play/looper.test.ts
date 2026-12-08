import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Looper } from './looper.ts';
import type { SavedLayer, SavedLoops } from './loopStore.ts';
import type { LoopNote } from './loops.ts';

const BAR = 768;
/** the ticks between two looks at what to play: a 32nd note at 192 ticks to the quarter */
const STEP = 24;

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
  const tone = {
    transport: makeTransport(),
    makeTransport,
    /** the tick being heard now, as `getTicksAtTime` answers */
    heardTick: 0,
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

const note = (tick: number, pitch: number): LoopNote => ({ tick, duration: 192, pitch, drum: false, velocity: 1 });

const layerOf = (name: string, bars: number, notes: LoopNote[]): SavedLayer => ({ name, bars, notes, muted: false, solo: false });

/** Two bars: pitches 60 and 61 in the first, 62 and 63 in the second; one note at the start of each bar. */
const TWO_BARS = layerOf('Two bars', 2, [note(0, 60), note(192, 61), note(BAR, 62), note(BAR + 192, 63)]);
const BASS = layerOf('Bass', 1, [note(0, 60)]);
const LEAD = layerOf('Lead', 1, [note(0, 72)]);

/** 120 bpm, so a 192-tick note is half a second. */
const loopsOf = (layers: SavedLayer[], cuts: number[] = []): SavedLoops => ({
  bpm: 120,
  signature: '4/4',
  quantize: '1/8',
  cuts,
  layers,
});

/** A looper restored from `layers` and playing them from bar 1. */
function playingLooper(layers: SavedLayer[], cuts: number[] = []) {
  const looper = newLooper();
  looper.restore(loopsOf(layers, cuts));
  looper.playAll();
  onChange.mockClear();
  return looper;
}

/** The callback the transport repeats every `interval`; the latest, since a new signature replaces it. */
function repeated(interval: string) {
  const calls = tone.transport.scheduleRepeat.mock.calls as unknown as [(time: number) => void, string][];
  return calls.filter(([, every]) => every === interval).at(-1)![0];
}

/** The step at transport tick `tick` comes round, at audio-context `time`. */
function fireStep(tick: number, time = 1) {
  tone.heardTick = tick;
  repeated(`${STEP}i`)(time);
}

/** The pitches played so far, in order. */
const pitches = (): number[] => playNote.mock.calls.map(([played]) => played.pitch);

/** Plays the bar starting at transport tick `tick` through, step by step, and answers which pitches sounded. */
function barPitches(tick: number) {
  playNote.mockClear();
  for (let at = tick; at < tick + BAR; at += STEP) fireStep(at);
  return pitches();
}

/** Lets the metronome's beat at transport tick `tick` come round, and answers what the looper shows. */
function beatAt(looper: Looper, tick: number) {
  tone.heardTick = tick;
  repeated('192i')(0);
  return looper.beat;
}

describe('Looper', () => {
  beforeEach(() => {
    tone.transport = tone.makeTransport();
    tone.heardTick = 0;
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

    it('schedules the beat for the new meter and the step the loops are played by', () => {
      const looper = newLooper();
      looper.setSignature('3/4');
      expect(tone.transport.scheduleRepeat).toHaveBeenCalledWith(expect.any(Function), '192i', 0);
      expect(tone.transport.scheduleRepeat).toHaveBeenCalledWith(expect.any(Function), `${STEP}i`, 0);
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

    it('waits for the next bar line while the transport runs, with the count-in off', () => {
      const looper = newLooper();
      tone.transport.state = 'started';
      tone.transport.ticks = 1000;
      looper.record();
      expect(tone.transport.start).not.toHaveBeenCalled();
      expect(looper.recording).toBe('count-in');
      expect(tone.transport.scheduleOnce).toHaveBeenCalledWith(expect.any(Function), `${2 * BAR}i`);
    });

    it('counts in a whole bar after the next bar line while the transport runs, with the count-in on', () => {
      const looper = new Looper(playNote, onChange);
      tone.transport.state = 'started';
      tone.transport.ticks = 1000;
      looper.record();
      expect(looper.recording).toBe('count-in');
      expect(tone.transport.scheduleOnce).toHaveBeenCalledWith(expect.any(Function), `${3 * BAR}i`);
    });
  });

  describe('count-in', () => {
    it('counts the beats down through the bar before recording, from stopped', () => {
      const looper = new Looper(playNote, onChange);
      looper.record();
      expect([0, 192, 384, 576].map((tick) => beatAt(looper, tick))).toEqual([
        expect.objectContaining({ countIn: true, left: 4 }),
        expect.objectContaining({ countIn: true, left: 3 }),
        expect.objectContaining({ countIn: true, left: 2 }),
        expect.objectContaining({ countIn: true, left: 1 }),
      ]);
    });

    it('has nothing left to count from the bar line recording starts on', () => {
      const looper = new Looper(playNote, onChange);
      looper.record();
      expect(beatAt(looper, BAR)).toMatchObject({ countIn: false, left: null });
    });

    it('counts down only the last bar before recording while loops play', () => {
      const looper = newLooper();
      recordOneNote(looper);
      looper.setCountIn(true);
      tone.transport.ticks = 800;
      looper.record();
      // recording starts at tick 3*BAR: the bar from 2*BAR is the one counted down
      expect(beatAt(looper, 2 * BAR - 192)).toMatchObject({ countIn: true, left: null });
      expect(beatAt(looper, 2 * BAR)).toMatchObject({ countIn: true, left: 4 });
      expect(beatAt(looper, 3 * BAR - 192)).toMatchObject({ countIn: true, left: 1 });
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
    });

    it('counts a first loop from bar 1: it starts from 0', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.layers[0].from).toBe(0);
    });
  });

  describe('bar 1 is where the first loop begins', () => {
    /** One loop playing; the transport's bar 1 is where it began, at tick BAR. */
    function looperWithFirstLoop() {
      const looper = newLooper();
      recordOneNote(looper);
      return looper;
    }

    /** Records a second loop over the first, from the bar line at tick 2*BAR. */
    function recordSecondLoop(looper: Looper) {
      tone.transport.ticks = 800;
      looper.record();
      tone.heardTick = 2 * BAR;
      looper.noteOn(64, 0.8);
      tone.heardTick = 2 * BAR + 100;
      looper.noteOff(64);
      tone.heardTick = 2 * BAR + 400;
      looper.done();
    }

    it('counts the heard tick from there', () => {
      const looper = looperWithFirstLoop();
      tone.heardTick = BAR + 232;
      expect(looper.heardTick()).toBe(232);
      tone.heardTick = 400;
      expect(looper.heardTick()).toBe(400 - BAR);
    });

    it('keeps it for a loop recorded while the first plays', () => {
      const looper = looperWithFirstLoop();
      recordSecondLoop(looper);
      expect(looper.layers).toHaveLength(2);
      expect(looper.layers[0].from).toBe(0);
      expect(looper.layers[1].from).toBe(2 * BAR);
      expect(looper.heardTick()).toBe(BAR + 400);
    });

    it('starts the second loop from the source bar of its timeline bar', () => {
      const looper = looperWithFirstLoop();
      looper.deleteBars([1]);
      recordSecondLoop(looper);
      expect(looper.layers[1].from).toBe(3 * BAR);
    });

    it('shows a beat before it as counting in, with no beats to count down', () => {
      const looper = looperWithFirstLoop();
      expect(beatAt(looper, 2 * 192)).toMatchObject({ bar: 0, beat: 3, countIn: true, left: null });
    });

    it('numbers the bars of a beat from it', () => {
      const looper = looperWithFirstLoop();
      expect(beatAt(looper, BAR + 192)).toMatchObject({ bar: 1, beat: 2, countIn: false, left: null });
      expect(beatAt(looper, 2 * BAR)).toMatchObject({ bar: 2, beat: 1, countIn: false, left: null });
    });

    it('goes back to the start of the transport after Stop all and Play all', () => {
      const looper = looperWithFirstLoop();
      looper.stopAll();
      looper.playAll();
      tone.heardTick = 500;
      expect(looper.layers[0].from).toBe(0);
      expect(looper.heardTick()).toBe(500);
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
      expect(looper.layers[0].notes).toEqual([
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
      expect(looper.layers[0].notes[0]).toMatchObject({ pitch: 5, drum: true, duration: 1 });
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
      const piano = looper.layers[0].notes.find((n) => !n.drum);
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
      return { looper, id: looper.layers[0].id };
    }

    it('stops a playing layer when toggled', () => {
      const { looper, id } = looperWithLayer();
      looper.toggleLayer(id);
      expect(looper.layers[0].playing).toBe(false);
      expect(looper.layers[0].from).toBeNull();
    });

    it('restarts a stopped layer at the next bar line while the transport runs', () => {
      const { looper, id } = looperWithLayer();
      looper.toggleLayer(id);
      tone.transport.ticks = 800;
      looper.toggleLayer(id);
      expect(looper.layers[0].playing).toBe(true);
      // the first loop began at tick BAR, which is bar 1; the next bar line, 2*BAR, is bar 2
      expect(looper.layers[0].from).toBe(BAR);
    });

    it('restarts it from the source bar of the next bar line when bars are cut', () => {
      const { looper, id } = looperWithLayer();
      looper.deleteBars([1]);
      looper.toggleLayer(id);
      tone.transport.ticks = 800;
      looper.toggleLayer(id);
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

    it('removes a deleted layer', () => {
      const { looper, id } = looperWithLayer();
      looper.deleteLayer(id);
      expect(looper.layers).toEqual([]);
    });
  });

  describe('playing the steps', () => {
    it('plays a note at the step it falls in, at that step time, for its length in seconds', () => {
      playingLooper([TWO_BARS]);
      fireStep(0);
      expect(playNote).toHaveBeenCalledTimes(1);
      expect(playNote).toHaveBeenCalledWith(TWO_BARS.notes[0], 0.5, 1);
      fireStep(STEP);
      expect(playNote).toHaveBeenCalledTimes(1);
      fireStep(192, 3);
      expect(playNote).toHaveBeenLastCalledWith(TWO_BARS.notes[1], 0.5, 3);
    });

    it('delays a note that falls inside a step by its distance from the step', () => {
      playingLooper([layerOf('Off the grid', 1, [note(100, 64)])]);
      fireStep(72);
      expect(playNote).not.toHaveBeenCalled();
      fireStep(96, 1);
      expect(playNote).toHaveBeenCalledTimes(1);
      expect(playNote.mock.calls[0][2]).toBeCloseTo(1 + 4 / 384);
    });

    it('plays each note once as a bar goes by', () => {
      playingLooper([TWO_BARS]);
      expect(barPitches(0)).toEqual([60, 61]);
    });

    it('does not schedule anything for the notes', () => {
      playingLooper([TWO_BARS]);
      barPitches(0);
      expect(tone.transport.scheduleOnce).not.toHaveBeenCalled();
    });

    it.each([
      [0, [60, 61]],
      [BAR, [62, 63]],
      [2 * BAR, [60, 61]],
      [3 * BAR, [62, 63]],
    ])('plays the right bar of a two bar loop at tick %i', (tick, expected) => {
      playingLooper([TWO_BARS]);
      expect(barPitches(tick)).toEqual(expected);
    });

    it('plays the notes of every playing layer', () => {
      playingLooper([BASS, LEAD]);
      expect(barPitches(0)).toEqual([60, 72]);
    });

    it('plays loop bars 0, 1, 1, 0 on timeline bars 0 to 3 when source bar 2 is cut', () => {
      playingLooper([TWO_BARS], [2]);
      expect([0, 1, 2, 3].map((bar) => barPitches(bar * BAR))).toEqual([
        [60, 61],
        [62, 63],
        [62, 63],
        [60, 61],
      ]);
    });

    it('plays nothing before bar 1', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(barPitches(0)).toEqual([]);
      expect(barPitches(BAR)).toEqual([60]);
    });

    it('plays nothing of a stopped layer', () => {
      const looper = newLooper();
      looper.restore(loopsOf([BASS]));
      expect(barPitches(0)).toEqual([]);
    });

    it('plays nothing of a layer toggled off', () => {
      const looper = playingLooper([BASS]);
      looper.toggleLayer(looper.layers[0].id);
      expect(barPitches(0)).toEqual([]);
    });

    it('plays nothing of a muted layer', () => {
      const looper = playingLooper([TWO_BARS]);
      looper.toggleMute(looper.layers[0].id);
      expect(barPitches(0)).toEqual([]);
    });

    it('stops playing a layer at the very next step once it is muted', () => {
      const looper = playingLooper([TWO_BARS]);
      fireStep(0);
      looper.toggleMute(looper.layers[0].id);
      fireStep(192);
      expect(pitches()).toEqual([60]);
    });

    it('stops playing a layer at the very next step once it is stopped', () => {
      const looper = playingLooper([TWO_BARS]);
      fireStep(0);
      looper.toggleLayer(looper.layers[0].id);
      fireStep(192);
      expect(pitches()).toEqual([60]);
    });

    it('stops playing a layer at the very next step once it is deleted', () => {
      const looper = playingLooper([TWO_BARS]);
      fireStep(0);
      looper.deleteLayer(looper.layers[0].id);
      fireStep(192);
      expect(pitches()).toEqual([60]);
    });
  });

  describe('cuts', () => {
    const CUT = loopsOf([TWO_BARS], [1, 3]);

    function looperWithLayer(cuts: number[] = []) {
      const looper = newLooper();
      looper.restore(loopsOf([TWO_BARS], cuts));
      onChange.mockClear();
      return looper;
    }

    it.each([
      [0, 0],
      [1, 2],
      [2, 4],
      [3, 5],
    ])('hears timeline bar %i as source bar %i with bars 1 and 3 cut', (bar, source) => {
      const looper = newLooper();
      looper.restore(CUT);
      expect(looper.sourceBar(bar)).toBe(source);
    });

    it('hears every timeline bar as itself while none is cut', () => {
      expect(newLooper().sourceBar(5)).toBe(5);
    });

    it.each([
      [0, 0],
      [1, 1],
      [2, 0],
      [5, 1],
    ])('plays bar %i of source from loop bar %i for a layer that has not started', (source, expected) => {
      const looper = looperWithLayer();
      expect(looper.loopBar(looper.layers[0], source)).toBe(expected);
    });

    it.each([
      [1, null],
      [2, 0],
      [3, 1],
    ])('plays source bar %i from loop bar %s for a layer started at source bar 2', (source, expected) => {
      const looper = looperWithLayer();
      expect(looper.loopBar({ ...looper.layers[0], from: 2 * BAR }, source)).toBe(expected);
    });

    it('cuts several bars at once as one step, by the source bars they play', () => {
      const looper = looperWithLayer();
      looper.deleteBars([3, 1]);
      expect(looper.cuts).toEqual([1, 3]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('maps the bars through the cuts already made', () => {
      const looper = looperWithLayer([1]);
      looper.deleteBars([0, 2]);
      expect(looper.cuts).toEqual([0, 1, 3]);
    });

    it('cuts nothing for no bars', () => {
      const looper = looperWithLayer();
      looper.deleteBars([]);
      expect(looper.cuts).toEqual([]);
      expect(looper.canRevert).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('cannot revert before a delete', () => {
      const looper = looperWithLayer();
      expect(looper.canRevert).toBe(false);
      looper.revert();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('reverts the last delete, one step at a time', () => {
      const looper = looperWithLayer();
      looper.deleteBars([1]);
      looper.deleteBars([1]);
      expect(looper.cuts).toEqual([1, 2]);
      expect(looper.canRevert).toBe(true);
      onChange.mockClear();
      looper.revert();
      expect(looper.cuts).toEqual([1]);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(looper.canRevert).toBe(true);
      looper.revert();
      expect(looper.cuts).toEqual([]);
      expect(looper.canRevert).toBe(false);
    });

    it('reverts a delete of several bars as one step', () => {
      const looper = looperWithLayer();
      looper.deleteBars([1, 3]);
      looper.revert();
      expect(looper.cuts).toEqual([]);
    });
  });

  describe('setLoop', () => {
    const EDITED = {
      bars: 2,
      notes: [
        { tick: 96, duration: 48, pitch: 67, drum: false, velocity: 0.5 },
        { tick: 960, duration: 96, pitch: 55, drum: false, velocity: 1 },
      ],
    };

    function looperWithLayer() {
      const looper = newLooper();
      recordOneNote(looper);
      return { looper, layer: looper.layers[0] };
    }

    it('sets the bars and notes of the layer, and what a snapshot saves', () => {
      const { looper, layer } = looperWithLayer();
      looper.setLoop(layer.id, EDITED);
      expect(layer).toMatchObject(EDITED);
      expect(looper.snapshot().layers[0]).toMatchObject(EDITED);
    });

    it('does not start, stop or restart the layer', () => {
      const { looper, layer } = looperWithLayer();
      const { id, playing, from, drums } = layer;
      looper.setLoop(id, EDITED);
      expect(layer).toMatchObject({ id, playing, from, drums });
    });

    it('is heard from the very next step', () => {
      const looper = playingLooper([BASS]);
      looper.setLoop(looper.layers[0].id, { bars: 1, notes: [note(0, 65)] });
      expect(barPitches(0)).toEqual([65]);
    });

    it('reports the change', () => {
      const { looper, layer } = looperWithLayer();
      onChange.mockClear();
      looper.setLoop(layer.id, EDITED);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('does nothing for an unknown layer', () => {
      const { looper } = looperWithLayer();
      onChange.mockClear();
      looper.setLoop(99, EDITED);
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    const NOTE = { tick: 0, duration: 192, pitch: 64, drum: false, velocity: 0.7 };

    it('sounds the note at once for its length in seconds', () => {
      const looper = newLooper();
      looper.setBpm(120);
      looper.preview(NOTE);
      expect(playNote).toHaveBeenCalledTimes(1);
      expect(playNote).toHaveBeenCalledWith(NOTE, 0.5, 0);
    });

    it('sounds even when every layer is muted', () => {
      const looper = looperWithTwoLayers();
      for (const layer of looper.layers) looper.toggleMute(layer.id);
      looper.preview(NOTE);
      expect(playNote).toHaveBeenCalledTimes(1);
    });
  });

  describe('mute and solo', () => {
    function looperWithTwoPlayingLayers() {
      const looper = playingLooper([BASS, LEAD]);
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

    it('plays no note of a muted layer, without stopping it', () => {
      const { looper, first } = looperWithTwoPlayingLayers();
      looper.toggleMute(first.id);
      expect(barPitches(0)).toEqual([72]);
      expect(first).toMatchObject({ playing: true, from: 0 });
    });

    it('plays only the notes of the soloed layer', () => {
      const { looper, second } = looperWithTwoPlayingLayers();
      looper.toggleSolo(second.id);
      expect(barPitches(0)).toEqual([72]);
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
    });

    it('restarts every layer at 0', () => {
      const looper = looperWithTwoLayers();
      expect(looper.layers.map((layer) => layer.playing)).toEqual([false, false]);
      tone.transport.start.mockClear();
      looper.playAll();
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
      cuts: [1, 3],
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

    /** The same loops in 4/4 and uncut, to play through bars of BAR ticks. */
    const SAVED_4_4: SavedLoops = { ...SAVED, signature: '4/4', cuts: [] };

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
        cuts: [],
        layers: [{ name: 'Loop 1', bars: 1, notes: layer.notes, muted: true, solo: false }],
      });
    });

    it('snapshots the cuts', () => {
      const looper = newLooper();
      looper.deleteBars([2, 5]);
      expect(looper.snapshot().cuts).toEqual([2, 5]);
    });

    it('restores the tempo, meter and quantize', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(looper).toMatchObject({ bpm: 120, signature: '3/4', quantize: '1/16' });
      expect(tone.transport.bpm.value).toBe(120);
    });

    it('restores the cuts, with nothing to revert', () => {
      const looper = newLooper();
      looper.deleteBars([0]);
      looper.restore(SAVED);
      expect(looper.cuts).toEqual([1, 3]);
      expect(looper.canRevert).toBe(false);
    });

    it('rebuilds the layers stopped, with their name, bars, notes and flags', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(looper.layers).toHaveLength(2);
      expect(looper.layers[0]).toMatchObject({ ...SAVED.layers[0], drums: false, playing: false, from: null });
      expect(looper.layers[1]).toMatchObject({ ...SAVED.layers[1], drums: true, playing: false, from: null });
      expect(looper.layers[0].id).not.toBe(looper.layers[1].id);
    });

    it('does not start anything', () => {
      const looper = newLooper();
      looper.restore(SAVED_4_4);
      expect(tone.transport.start).not.toHaveBeenCalled();
      expect(barPitches(0)).toEqual([]);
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

    it('keeps a muted layer silent and hears only the soloed one once played', () => {
      const looper = newLooper();
      looper.restore(SAVED_4_4);
      looper.playAll();
      expect(barPitches(0)).toEqual([2]);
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
      looper.beat = { bar: 1, beat: 2, countIn: false, left: null };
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
      looper.beat = { bar: 1, beat: 1, countIn: false, left: null };
      onChange.mockClear();
      looper.stopClick();
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(looper.beat).toEqual({ bar: 1, beat: 1, countIn: false, left: null });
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
