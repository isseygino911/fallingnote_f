import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Looper, PEDAL_FADE } from './looper.ts';
import type { SavedLayer, SavedLoops } from './loopStore.ts';
import { loadLoops, LOOPS_VERSION } from './loopStore.ts';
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
    destination: { volume: { value: 0 } },
  };
  return tone;
});

vi.mock('tone', () => ({
  getTransport: () => tone.transport,
  getDestination: () => tone.destination,
  gainToDb: (gain: number) => 20 * Math.log10(gain),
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

/** A looper whose count-in is off, so recording starts at once on bar 1. Its own setup is not a change to count. */
function newLooper() {
  const looper = new Looper(playNote, onChange);
  looper.setCountIn(false);
  onChange.mockClear();
  return looper;
}

/** Records one note at transport tick `from`, until `to` is heard, and presses Done. */
function recordLoopAt(looper: Looper, from: number, to: number, pitch = 60) {
  looper.record();
  tone.heardTick = from;
  looper.noteOn(pitch, 0.8);
  tone.heardTick = from + 100;
  looper.noteOff(pitch);
  tone.heardTick = to;
  looper.done();
}

/** Records one note from bar 1 up to tick 400 and presses Done: a one bar loop. */
function recordOneNote(looper: Looper, pitch = 60) {
  looper.record();
  tone.heardTick = 0;
  looper.noteOn(pitch, 0.8);
  tone.heardTick = 190;
  looper.noteOff(pitch);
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

const note = (tick: number, pitch: number): LoopNote => ({
  tick,
  duration: 192,
  pitch,
  drum: false,
  velocity: 1,
});
const hit = (tick: number, pad: number): LoopNote => ({
  tick,
  duration: 1,
  pitch: pad,
  drum: true,
  velocity: 1,
});

/** A one pass clip from bar 1, unless `clip` says otherwise. */
const layerOf = (name: string, bars: number, notes: LoopNote[], clip: Partial<SavedLayer> = {}): SavedLayer => ({
  name,
  bars,
  notes,
  muted: false,
  solo: false,
  from: 0,
  end: null,
  octave: 0,
  semitones: 0,
  volume: 1,
  pan: 0,
  reverb: 0.2,
  drums: notes.length > 0 && notes.every((n) => n.drum),
  pedal: false,
  sound: 'piano',
  ...clip,
});

/** Two bars: pitches 60 and 61 in the first, 62 and 63 in the second; one note at the start of each bar. */
const TWO_BARS = layerOf('Two bars', 2, [note(0, 60), note(192, 61), note(BAR, 62), note(BAR + 192, 63)]);
/** Four bars: the same two bars twice. */
const FOUR_BARS = layerOf('Four bars', 4, [
  note(0, 60),
  note(192, 61),
  note(BAR, 62),
  note(BAR + 192, 63),
  note(2 * BAR, 60),
  note(2 * BAR + 192, 61),
  note(3 * BAR, 62),
  note(3 * BAR + 192, 63),
]);
const BASS = layerOf('Bass', 1, [note(0, 60)]);
const LEAD = layerOf('Lead', 1, [note(0, 72)]);
const KICK = layerOf('Kick', 1, [hit(0, 2)]);
/** Two notes half a bar apart, each written half a second long at 120 bpm. */
const SPLIT = layerOf('Split', 1, [note(0, 60), note(384, 62)]);

/** 120 bpm, so a 192-tick note is half a second. */
const loopsOf = (layers: SavedLayer[], extra: Partial<SavedLoops> = {}): SavedLoops => ({
  version: LOOPS_VERSION,
  bpm: 120,
  signature: '4/4',
  quantize: '1/8',
  cuts: [],
  startBar: 0,
  region: null,
  keyboardSound: 'piano',
  key: null,
  swing: 50,
  layers,
  ...extra,
});

/** A looper restored from `layers`, every layer stopped. */
function restoredLooper(layers: SavedLayer[], extra: Partial<SavedLoops> = {}) {
  const looper = newLooper();
  looper.restore(loopsOf(layers, extra));
  onChange.mockClear();
  return looper;
}

/** A looper restored from `layers` and playing them from the start bar. */
function playingLooper(layers: SavedLayer[], extra: Partial<SavedLoops> = {}) {
  const looper = newLooper();
  looper.restore(loopsOf(layers, extra));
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

/** How loud each note played so far was, in order. */
const velocities = (): number[] => playNote.mock.calls.map(([played]) => played.velocity);

/** How many seconds each note played so far was told to last, in order. */
const lengths = (): number[] => playNote.mock.calls.map(([, , seconds]) => seconds);

/** The pedal each note played so far was given, in order; undefined for a note the pedal does not hold. */
const pedals = (): ({ rings: number; fade: number } | undefined)[] => playNote.mock.calls.map(([, , , , pedal]) => pedal);

/** How many seconds each note played so far was told to ring on under the pedal, in order. */
const rings = (): (number | undefined)[] => pedals().map((pedal) => pedal?.rings);

/** Plays the bar starting at transport tick `tick` through, step by step, and answers which pitches sounded. */
function barPitches(tick: number) {
  playNote.mockClear();
  for (let at = tick; at < tick + BAR; at += STEP) fireStep(at);
  return pitches();
}

/** Plays the transport's first `count` bars one after the other, as it would, and answers the pitches of each. */
const songPitches = (count: number) => Array.from({ length: count }, (_, bar) => barPitches(bar * BAR));

/** Lets the metronome's beat at transport tick `tick` come round, and answers what the looper shows. */
function beatAt(looper: Looper, tick: number) {
  tone.heardTick = tick;
  repeated('192i')(0);
  return looper.beat;
}

/** `saved` as the app loads it from storage, so a save from any version is filled in as it would be. */
const loaded = (saved: object) => loadLoops({ getItem: () => JSON.stringify(saved) } as unknown as Storage);

/** A layer's notes as [tick, pitch], by tick. */
const sortedNotes = (layer: { notes: LoopNote[] }) =>
  layer.notes.map((n) => [n.tick, n.pitch]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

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

    it('makes deleted bars real first, so the song sounds as it did', () => {
      // bar 2 of three is cut: bar 3's note is heard in bar 2
      const looper = restoredLooper([layerOf('Cut', 3, [note(0, 60), note(BAR, 62), note(2 * BAR, 64)])], { cuts: [1] });
      const heard = looper.songNotes().map(({ tick, note }) => [tick, note.pitch]);
      looper.setSignature('2/4');
      expect(looper.cuts).toEqual([]);
      expect(looper.songNotes().map(({ tick, note }) => [tick, note.pitch])).toEqual(heard);
      expect(looper.layers[0].bars).toBe(4);
    });

    it('is taken back by Undo, the bars cut and the trims with it', () => {
      const looper = restoredLooper([layerOf('Cut', 3, [note(0, 60), note(2 * BAR, 64)], { end: 3 })], { cuts: [1] });
      const before = looper.snapshot();
      looper.setSignature('3/4');
      looper.revert();
      expect(looper.snapshot()).toEqual(before);
      expect(tone.transport.timeSignature).toEqual([4, 4]);
      looper.redo();
      expect(looper.signature).toBe('3/4');
    });

    it('is ignored while recording', () => {
      const looper = newLooper();
      looper.record();
      expect(looper.signatureLocked).toBe(true);
      looper.setSignature('3/4');
      expect(looper.signature).toBe('4/4');
    });

    it('keeps the notes where they are in time and moves the bar lines under them', () => {
      // 4/4 to 3/4: a clip from bar 2 (tick 768) starts 192 ticks into the new bar 2 (tick 576)
      const looper = restoredLooper([layerOf('Late', 2, [note(0, 60), note(BAR, 62)], { from: BAR })]);
      looper.setSignature('3/4');
      const [layer] = looper.layers;
      expect(layer.from).toBe(576);
      expect(sortedNotes(layer)).toEqual([
        [192, 60],
        [192 + BAR, 62],
      ]);
      expect(layer.bars).toBe(3);
    });

    it('makes a trim real: the notes past it go', () => {
      const looper = restoredLooper([layerOf('Trimmed', 2, [note(0, 60), note(BAR, 62)], { end: 1 })]);
      looper.setSignature('2/4');
      expect(sortedNotes(looper.layers[0])).toEqual([[0, 60]]);
      expect(looper.layers[0].bars).toBe(2);
      expect(looper.layers[0].end).toBeNull();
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

    it('puts the bar recording starts on at the start bar: the count-in is the bar before it', () => {
      const looper = new Looper(playNote, onChange);
      looper.setStart(2);
      looper.record();
      tone.heardTick = 0;
      expect(looper.heardTick()).toBe(BAR);
      tone.heardTick = BAR;
      expect(looper.heardTick()).toBe(2 * BAR);
    });

    it('puts the first bar recording starts on at the start bar with the count-in off', () => {
      const looper = newLooper();
      looper.setStart(1);
      looper.record();
      tone.heardTick = 0;
      expect(looper.heardTick()).toBe(BAR);
    });

    it('switches on every layer, from stopped, so each is heard while recording', () => {
      const looper = looperWithTwoLayers();
      looper.record();
      expect(looper.layers.map((layer) => layer.playing)).toEqual([true, true]);
    });

    it('leaves a muted layer muted', () => {
      const looper = looperWithTwoLayers();
      looper.toggleMute(looper.layers[0].id);
      looper.record();
      expect(looper.layers[0]).toMatchObject({ playing: true, muted: true });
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
      expect(beatAt(looper, 2 * BAR - 192)).toMatchObject({
        countIn: true,
        left: null,
      });
      expect(beatAt(looper, 2 * BAR)).toMatchObject({ countIn: true, left: 4 });
      expect(beatAt(looper, 3 * BAR - 192)).toMatchObject({
        countIn: true,
        left: 1,
      });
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
      expect(looper.layers[0]).toMatchObject({
        name: 'Piano 1',
        bars: 1,
        playing: true,
        drums: false,
      });
    });

    it('makes the layer audible and as written: neither muted nor soloed, octave 0, full volume, no pedal', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.layers[0]).toMatchObject({
        muted: false,
        solo: false,
        octave: 0,
        volume: 1,
        pedal: false,
      });
    });

    it('keeps the baked notes on the layer', () => {
      const looper = newLooper();
      recordOneNote(looper);
      const [layer] = looper.layers;
      expect(layer.notes).toHaveLength(1);
      expect(layer.notes[0]).toMatchObject({
        pitch: 60,
        drum: false,
        velocity: 0.8,
      });
    });

    it('makes a first loop one untrimmed pass from bar 1', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.layers[0]).toMatchObject({ from: 0, end: null });
    });
  });

  describe('recording over a loop', () => {
    /** A two bar loop recorded from bar 1, still playing. */
    function looperWithTwoBarLoop() {
      const looper = newLooper();
      recordLoopAt(looper, 0, 1000);
      return looper;
    }

    it('places a two bar loop recorded at bar 3 of the timeline at bar 3: from 2 bars in', () => {
      const looper = looperWithTwoBarLoop();
      tone.transport.ticks = 800;
      recordLoopAt(looper, 2 * BAR, 2 * BAR + 1000, 64);
      expect(looper.layers[1]).toMatchObject({
        bars: 2,
        from: 2 * BAR,
        end: null,
        playing: true,
      });
    });

    it('places a two bar loop recorded at bar 2 of the timeline at bar 2', () => {
      const looper = looperWithTwoBarLoop();
      tone.transport.ticks = 0;
      recordLoopAt(looper, BAR, BAR + 1000, 64);
      expect(looper.layers[1].from).toBe(BAR);
    });

    it('places it by the source bar it was recorded in when bars are cut', () => {
      const looper = looperWithTwoBarLoop();
      looper.deleteBars([1]);
      tone.transport.ticks = 800;
      recordLoopAt(looper, 2 * BAR, 2 * BAR + 1000, 64);
      // timeline bar 2 is source bar 3
      expect(looper.layers[1].from).toBe(3 * BAR);
    });

    it('sounds each loop once, the second where it was recorded', () => {
      const looper = looperWithTwoBarLoop();
      tone.transport.ticks = 800;
      recordLoopAt(looper, 2 * BAR, 2 * BAR + 1000, 64);
      looper.stopAll();
      looper.playAll();
      expect(songPitches(3)).toEqual([[60], [], [64]]);
    });

    it('brings in a loop recorded at bar 2 at that bar, once', () => {
      const looper = looperWithTwoBarLoop();
      tone.transport.ticks = 0;
      recordLoopAt(looper, BAR, BAR + 1000, 64);
      looper.stopAll();
      looper.playAll();
      expect(songPitches(3)).toEqual([[60], [64], []]);
    });

    it('grows the song when a longer loop is recorded', () => {
      const looper = looperWithTwoBarLoop();
      looper.stopAll();
      expect(looper.songEnd).toBe(2);
      recordLoopAt(looper, 0, 2 * BAR + 400, 64);
      expect(looper.layers[1].bars).toBe(3);
      expect(looper.songEnd).toBe(3);
      expect(looper.loop).toEqual({ from: 0, to: 3 });
    });
  });

  describe('the song', () => {
    it('has no end with no layers', () => {
      expect(newLooper().songEnd).toBeNull();
      expect(newLooper().loop).toBeNull();
    });

    it('is one pass of a loop long: a two bar loop alone is a two bar song', () => {
      const looper = playingLooper([TWO_BARS]);
      expect(looper.songEnd).toBe(2);
      expect(looper.loop).toEqual({ from: 0, to: 2 });
    });

    it('ends where the last clip does', () => {
      expect(playingLooper([BASS, TWO_BARS]).songEnd).toBe(2);
      expect(playingLooper([BASS, { ...FOUR_BARS, end: 3 }]).songEnd).toBe(3);
      expect(playingLooper([{ ...BASS, from: 3 * BAR }]).songEnd).toBe(4);
    });

    it('is shorter by the bars cut from before its end', () => {
      expect(playingLooper([FOUR_BARS], { cuts: [1] }).songEnd).toBe(3);
    });

    it('covers the bars from the start bar to its end', () => {
      const looper = playingLooper([FOUR_BARS]);
      looper.setStart(1);
      expect(looper.loop).toEqual({ from: 1, to: 4 });
    });

    it('has nothing to cover when the start bar is at or after its end', () => {
      const looper = playingLooper([TWO_BARS]);
      looper.setStart(2);
      expect(looper.loop).toBeNull();
    });

    it('covers the region instead when there is one', () => {
      const looper = playingLooper([FOUR_BARS]);
      looper.setRegion({ from: 1, to: 3 });
      expect(looper.loop).toEqual({ from: 1, to: 3 });
      looper.setRegion(null);
      expect(looper.loop).toEqual({ from: 0, to: 4 });
    });

    it('stops at the end: the step at the end of a two bar song stops the transport and every layer', () => {
      const looper = playingLooper([TWO_BARS]);
      expect(beatAt(looper, 2 * BAR - 192)).toMatchObject({ bar: 2, beat: 4 });
      tone.transport.stop.mockClear();
      fireStep(2 * BAR - STEP);
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(looper.layers[0].playing).toBe(true);

      fireStep(2 * BAR, 5);
      expect(tone.transport.stop).toHaveBeenCalledWith(5);
      expect(looper.layers.map((layer) => layer.playing)).toEqual([false]);
      expect(looper.beat).toBeNull();
    });

    it('plays the bars of a two bar loop once and then stops', () => {
      const looper = playingLooper([TWO_BARS]);
      expect(songPitches(4)).toEqual([[60, 61], [62, 63], [], []]);
      expect(looper.layers[0].playing).toBe(false);
    });

    it('plays the bars of a four bar loop once and then stops', () => {
      const looper = playingLooper([FOUR_BARS]);
      expect(songPitches(5)).toEqual([[60, 61], [62, 63], [60, 61], [62, 63], []]);
      expect(looper.layers[0].playing).toBe(false);
    });

    it('stops at the end whatever else plays: a shorter loop falls silent before it', () => {
      const looper = playingLooper([TWO_BARS, LEAD]);
      expect(songPitches(3)).toEqual([[60, 72, 61], [62, 63], []]);
      expect(looper.layers.map((layer) => layer.playing)).toEqual([false, false]);
    });

    it('does not stop at the end while counting in or recording, so a recording can run past the end', () => {
      const looper = newLooper();
      recordOneNote(looper);
      looper.record();
      expect(looper.recording).toBe('count-in');
      expect(beatAt(looper, 3 * BAR)).toMatchObject({ bar: 4, beat: 1 });
      tone.transport.stop.mockClear();
      fireStep(3 * BAR);
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(looper.layers[0].playing).toBe(true);
    });

    it('says where on the timeline is being heard, after going round the region', () => {
      const looper = playingLooper([TWO_BARS], { region: { from: 0, to: 2 } });
      fireStep(2 * BAR);
      tone.heardTick = 2 * BAR + 100;
      expect(looper.heardTick()).toBe(100);
    });

    it('hears nothing once the song has ended and stopped', () => {
      const looper = playingLooper([TWO_BARS]);
      fireStep(2 * BAR);
      tone.heardTick = 2 * BAR + 100;
      expect(looper.heardTick()).toBeNull();
    });
  });

  describe('start bar and region', () => {
    it('sets the start bar, never before bar 1, and reports the change', () => {
      const looper = newLooper();
      looper.setStart(2);
      expect(looper.startBar).toBe(2);
      expect(onChange).toHaveBeenCalledTimes(1);
      looper.setStart(-3);
      expect(looper.startBar).toBe(0);
    });

    it('plays from the start bar', () => {
      const looper = newLooper();
      looper.restore(loopsOf([FOUR_BARS]));
      looper.setStart(1);
      looper.playAll();
      expect(barPitches(0)).toEqual([62, 63]);
      tone.heardTick = 0;
      expect(looper.heardTick()).toBe(BAR);
    });

    it('plays from the start bar to the song end and stops, not going back to bar 1', () => {
      const looper = newLooper();
      looper.restore(loopsOf([FOUR_BARS]));
      looper.setStart(1);
      looper.playAll();
      expect(songPitches(4)).toEqual([[62, 63], [60, 61], [62, 63], []]);
      expect(looper.layers[0].playing).toBe(false);
    });

    it('plays from the start of the region and goes round it', () => {
      const looper = newLooper();
      looper.restore(loopsOf([FOUR_BARS], { startBar: 3 }));
      looper.setRegion({ from: 1, to: 3 });
      looper.playAll();
      expect(songPitches(3)).toEqual([
        [62, 63],
        [60, 61],
        [62, 63],
      ]);
    });

    it('goes round a region that runs past the song end, and never stops', () => {
      const looper = playingLooper([FOUR_BARS], { region: { from: 2, to: 6 } });
      tone.transport.stop.mockClear();
      expect(songPitches(5)).toEqual([[60, 61], [62, 63], [], [], [60, 61]]);
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(looper.layers[0].playing).toBe(true);
    });

    it('goes round the whole song with Repeat on, back to bar 1 from wherever Play started, and never stops', () => {
      const looper = newLooper();
      looper.restore(loopsOf([FOUR_BARS], { startBar: 3 }));
      looper.setRepeat(true);
      looper.playAll();
      tone.transport.stop.mockClear();
      expect(songPitches(3)).toEqual([
        [62, 63],
        [60, 61],
        [62, 63],
      ]);
      expect(tone.transport.stop).not.toHaveBeenCalled();
      expect(looper.layers[0].playing).toBe(true);
    });

    it('goes round the region rather than the whole song when both are set', () => {
      const looper = playingLooper([FOUR_BARS], { region: { from: 0, to: 1 } });
      looper.setRepeat(true);
      expect(songPitches(2)).toEqual([
        [60, 61],
        [60, 61],
      ]);
    });

    it('sets a region and reports the change', () => {
      const looper = newLooper();
      looper.setRegion({ from: 1, to: 3 });
      expect(looper.region).toEqual({ from: 1, to: 3 });
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['empty', { from: 2, to: 2 }],
      ['backwards', { from: 3, to: 1 }],
    ])('clears the region when it is %s', (_name, region) => {
      const looper = newLooper();
      looper.setRegion({ from: 1, to: 3 });
      looper.setRegion(region);
      expect(looper.region).toBeNull();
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
        expect.objectContaining({
          tick: 100,
          duration: 1,
          pitch: 3,
          drum: true,
          velocity: 0.9,
        }),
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
      expect(looper.layers[0].notes[0]).toMatchObject({
        pitch: 5,
        drum: true,
        duration: 1,
      });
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

    it('names a layer mixing drums and piano for its sound and not drums', () => {
      const looper = newLooper();
      looper.record();
      looper.hit(0, 1);
      looper.noteOn(60, 1);
      tone.heardTick = 400;
      looper.done();
      expect(looper.layers[0]).toMatchObject({ name: 'Piano 1', drums: false });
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
      expect(looper.layers.map((layer) => layer.name)).toEqual(['Piano 1', 'Drums 2']);
    });
  });

  describe('layers', () => {
    function looperWithLayer() {
      const looper = newLooper();
      recordOneNote(looper);
      return { looper, id: looper.layers[0].id };
    }

    it('renames a layer, trimming the name', () => {
      const { looper, id } = looperWithLayer();
      looper.renameLayer(id, '  Bass ');
      expect(looper.layers[0].name).toBe('Bass');
    });

    it('ignores an empty name', () => {
      const { looper, id } = looperWithLayer();
      looper.renameLayer(id, '   ');
      expect(looper.layers[0].name).toBe('Piano 1');
    });

    it('removes a deleted layer', () => {
      const { looper, id } = looperWithLayer();
      looper.deleteLayer(id);
      expect(looper.layers).toEqual([]);
    });

    it('brings a deleted layer back on Revert, in its place', () => {
      const looper = playingLooper([TWO_BARS, { ...TWO_BARS, name: 'Second' }]);
      const [first, second] = looper.layers;
      looper.deleteLayer(first.id);
      looper.revert();
      expect(looper.layers).toEqual([first, second]);
    });
  });

  describe('master', () => {
    it('sets the level of the output in decibels, kept within 0–1', () => {
      const looper = newLooper();
      looper.setMaster(0.5);
      expect(tone.destination.volume.value).toBeCloseTo(-6.02, 2);
      looper.setMaster(2);
      expect(looper.master).toBe(1);
      expect(tone.destination.volume.value).toBeCloseTo(0);
    });

    it('leaves the output at full level when the looper goes', () => {
      const looper = newLooper();
      looper.setMaster(0.5);
      looper.dispose();
      expect(tone.destination.volume.value).toBe(0);
    });
  });

  describe('octave', () => {
    function looperWith(layer: SavedLayer) {
      const looper = playingLooper([layer]);
      return { looper, id: looper.layers[0].id, layer: looper.layers[0] };
    }

    it('steps an octave at a time and does not toggle back to 0', () => {
      const { looper, id, layer } = looperWith(BASS);
      looper.shiftOctave(id, -1);
      expect(layer.octave).toBe(-1);
      looper.shiftOctave(id, 1);
      expect(layer.octave).toBe(0);
      looper.shiftOctave(id, 1);
      expect(layer.octave).toBe(1);
      looper.shiftOctave(id, 1);
      expect(layer.octave).toBe(2);
      looper.shiftOctave(id, -1);
      expect(layer.octave).toBe(1);
    });

    it('goes no further than two octaves either way, still reporting the change', () => {
      const { looper, id, layer } = looperWith(BASS);
      for (let i = 0; i < 3; i++) looper.shiftOctave(id, 1);
      expect(layer.octave).toBe(2);
      expect(onChange).toHaveBeenCalledTimes(3);
      for (let i = 0; i < 5; i++) looper.shiftOctave(id, -1);
      expect(layer.octave).toBe(-2);
    });

    it('reports each change', () => {
      const { looper, id } = looperWith(BASS);
      looper.shiftOctave(id, 1);
      expect(onChange).toHaveBeenCalledTimes(1);
      looper.shiftOctave(id, 1);
      expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('does nothing for an unknown layer', () => {
      const { looper } = looperWith(BASS);
      looper.shiftOctave(99, 1);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('moves a piano note by twelve pitches for each octave', () => {
      const { looper, layer } = looperWith(BASS);
      const written = layer.notes[0];
      looper.shiftOctave(layer.id, 1);
      expect(looper.heard(layer, written)).toEqual({ ...written, pitch: 72 });
      looper.shiftOctave(layer.id, 1);
      expect(looper.heard(layer, written)).toEqual({ ...written, pitch: 84 });
      for (let i = 0; i < 4; i++) looper.shiftOctave(layer.id, -1);
      expect(looper.heard(layer, written)).toEqual({ ...written, pitch: 36 });
    });

    it('leaves a note as written, as the same object, at octave 0 and full volume', () => {
      const { looper, layer } = looperWith(BASS);
      expect(looper.heard(layer, layer.notes[0])).toBe(layer.notes[0]);
    });

    it('leaves a drum hit as written, as the same object, at any octave and full volume', () => {
      const { looper, layer } = looperWith(KICK);
      looper.shiftOctave(layer.id, 1);
      looper.shiftOctave(layer.id, 1);
      expect(looper.heard(layer, layer.notes[0])).toBe(layer.notes[0]);
    });

    it('plays the notes of a layer octaves up or down, from the very next step', () => {
      const { looper, id } = looperWith(TWO_BARS);
      looper.shiftOctave(id, 1);
      expect(barPitches(0)).toEqual([72, 73]);
      looper.shiftOctave(id, -1);
      looper.shiftOctave(id, -1);
      looper.shiftOctave(id, -1);
      expect(barPitches(BAR)).toEqual([38, 39]);
      looper.shiftOctave(id, 1);
      looper.shiftOctave(id, 1);
      expect(barPitches(0)).toEqual([60, 61]);
    });

    it('plays a drum layer as written whatever its octave', () => {
      const { looper, id } = looperWith(KICK);
      looper.shiftOctave(id, 1);
      expect(barPitches(0)).toEqual([2]);
    });

    it('shifts one layer without the others', () => {
      const looper = playingLooper([BASS, LEAD]);
      looper.shiftOctave(looper.layers[0].id, -1);
      expect(barPitches(0)).toEqual([48, 72]);
    });

    it('does not shift the notes the layer keeps', () => {
      const { looper, layer } = looperWith(BASS);
      looper.shiftOctave(layer.id, 1);
      expect(layer.notes).toEqual(BASS.notes);
    });
  });

  describe('volume', () => {
    const SOFT = layerOf('Soft', 1, [{ ...note(0, 60), velocity: 0.8 }]);

    function looperWith(layer: SavedLayer) {
      const looper = playingLooper([layer]);
      return { looper, id: looper.layers[0].id, layer: looper.layers[0] };
    }

    it('sets a layer louder or softer and reports the change', () => {
      const { looper, id, layer } = looperWith(BASS);
      looper.setVolume(id, 0.4);
      expect(layer.volume).toBe(0.4);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('keeps the volume between 0 and 1', () => {
      const { looper, id, layer } = looperWith(BASS);
      looper.setVolume(id, 1.5);
      expect(layer.volume).toBe(1);
      looper.setVolume(id, -0.5);
      expect(layer.volume).toBe(0);
    });

    it('does nothing for an unknown layer', () => {
      const { looper } = looperWith(BASS);
      looper.setVolume(99, 0.5);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('plays the notes as hard as they were struck: the volume is the desk fader, not the velocity', () => {
      const { looper, id } = looperWith(SOFT);
      looper.setVolume(id, 0.5);
      barPitches(0);
      expect(velocities()).toEqual([0.8]);
    });

    it('still plays a layer at volume 0, as struck', () => {
      const { looper, id } = looperWith(SOFT);
      looper.setVolume(id, 0);
      expect(barPitches(0)).toEqual([60]);
      expect(velocities()).toEqual([0.8]);
    });

    it('plays a drum hit as struck too, on the same pad', () => {
      const { looper, id } = looperWith(KICK);
      looper.setVolume(id, 0.25);
      expect(barPitches(0)).toEqual([2]);
      expect(velocities()).toEqual([1]);
    });

    it('leaves the notes the layer keeps at their own velocity', () => {
      const { looper, id, layer } = looperWith(SOFT);
      looper.setVolume(id, 0.5);
      expect(layer.notes).toEqual(SOFT.notes);
    });

    it('heard: leaves a note as written, as the same object, at any volume', () => {
      const { looper, id, layer } = looperWith(SOFT);
      looper.setVolume(id, 0.5);
      expect(looper.heard(layer, layer.notes[0])).toBe(layer.notes[0]);
    });

    it('heard: moves the pitch and keeps the velocity at any volume', () => {
      const { looper, id, layer } = looperWith(BASS);
      looper.shiftOctave(id, 1);
      looper.setVolume(id, 0.5);
      expect(looper.heard(layer, layer.notes[0])).toMatchObject({
        pitch: 72,
        velocity: 1,
      });
    });
  });

  describe('pedal', () => {
    const MIXED = layerOf('Mixed', 1, [note(0, 60), hit(96, 2), note(384, 62)]);

    function looperWith(layer: SavedLayer) {
      const looper = playingLooper([layer]);
      return { looper, id: looper.layers[0].id, layer: looper.layers[0] };
    }

    it('puts the pedal down and up and reports each change', () => {
      const { looper, id, layer } = looperWith(SPLIT);
      looper.togglePedal(id);
      expect(layer.pedal).toBe(true);
      expect(onChange).toHaveBeenCalledTimes(1);
      looper.togglePedal(id);
      expect(layer.pedal).toBe(false);
    });

    it('does nothing for an unknown layer', () => {
      const { looper } = looperWith(SPLIT);
      looper.togglePedal(99);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('plays each note as written, with no pedal, while the pedal is up', () => {
      looperWith(SPLIT);
      barPitches(0);
      expect(lengths()).toEqual([0.5, 0.5]);
      expect(pedals()).toEqual([undefined, undefined]);
    });

    it('rings each note on to the next bar line while the pedal is down, keeping its written length', () => {
      const { looper, id } = looperWith(SPLIT);
      looper.togglePedal(id);
      expect(barPitches(0)).toEqual([60, 62]);
      expect(lengths()).toEqual([0.5, 0.5]);
      // the whole bar from tick 0, then half of it from tick 384, at 120 bpm
      expect(rings()).toEqual([2, 1]);
    });

    it('lifts the pedal at every bar line of a longer loop', () => {
      const { looper, id } = looperWith(TWO_BARS);
      looper.togglePedal(id);
      barPitches(0);
      expect(lengths()).toEqual([0.5, 0.5]);
      expect(rings()).toEqual([2, 1.5]);
      barPitches(BAR);
      expect(lengths()).toEqual([0.5, 0.5]);
      expect(rings()).toEqual([2, 1.5]);
    });

    it('plays as written again once the pedal comes up', () => {
      const { looper, id } = looperWith(SPLIT);
      looper.togglePedal(id);
      looper.togglePedal(id);
      barPitches(0);
      expect(lengths()).toEqual([0.5, 0.5]);
      expect(pedals()).toEqual([undefined, undefined]);
    });

    it('leaves a drum hit as written, with no pedal, while the pedal is down', () => {
      const { looper, id } = looperWith(MIXED);
      looper.togglePedal(id);
      expect(barPitches(0)).toEqual([60, 2, 62]);
      const [first, drum, last] = lengths();
      expect(first).toBe(0.5);
      expect(drum).toBeCloseTo(1 / 384);
      expect(last).toBe(0.5);
      expect(pedals()[1]).toBeUndefined();
    });

    it('lets each piano note fade over PEDAL_FADE seconds once the pedal lifts, while it is down', () => {
      const { looper, id } = looperWith(SPLIT);
      looper.togglePedal(id);
      barPitches(0);
      expect(pedals()).toEqual([
        { rings: 2, fade: PEDAL_FADE },
        { rings: 1, fade: PEDAL_FADE },
      ]);
    });

    it('gives the piano notes around a drum hit the pedal and the hit none', () => {
      const { looper, id } = looperWith(MIXED);
      looper.togglePedal(id);
      barPitches(0);
      expect(pedals()).toEqual([{ rings: 2, fade: PEDAL_FADE }, undefined, { rings: 1, fade: PEDAL_FADE }]);
    });

    it('does not change the notes the layer keeps', () => {
      const { looper, id, layer } = looperWith(SPLIT);
      looper.togglePedal(id);
      expect(layer.notes).toEqual(SPLIT.notes);
    });

    it('plays a restored layer with its pedal down', () => {
      playingLooper([{ ...SPLIT, pedal: true }]);
      barPitches(0);
      expect(lengths()).toEqual([0.5, 0.5]);
      expect(rings()).toEqual([2, 1]);
    });
  });

  describe('playing the steps', () => {
    it('plays a note at the step it falls in, at that step time, for its length in seconds', () => {
      playingLooper([TWO_BARS]);
      fireStep(0);
      expect(playNote).toHaveBeenCalledTimes(1);
      expect(playNote).toHaveBeenCalledWith(TWO_BARS.notes[0], 'piano', 0.5, 1, undefined, expect.any(Number));
      fireStep(STEP);
      expect(playNote).toHaveBeenCalledTimes(1);
      fireStep(192, 3);
      expect(playNote).toHaveBeenLastCalledWith(TWO_BARS.notes[1], 'piano', 0.5, 3, undefined, expect.any(Number));
    });

    it('delays a note that falls inside a step by its distance from the step', () => {
      playingLooper([layerOf('Off the grid', 1, [note(100, 64)])]);
      fireStep(72);
      expect(playNote).not.toHaveBeenCalled();
      fireStep(96, 1);
      expect(playNote).toHaveBeenCalledTimes(1);
      expect(playNote.mock.calls[0][3]).toBeCloseTo(1 + 4 / 384);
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

    it('plays the notes of every playing layer', () => {
      playingLooper([BASS, LEAD]);
      expect(barPitches(0)).toEqual([60, 72]);
    });

    it('plays loop bars 0, 1, 3 on timeline bars 0 to 2 when source bar 2 is cut, then stops', () => {
      playingLooper([FOUR_BARS], { cuts: [2] });
      expect(songPitches(4)).toEqual([[60, 61], [62, 63], [62, 63], []]);
    });

    it('plays a clip only from its start bar', () => {
      playingLooper([BASS, { ...TWO_BARS, from: BAR }]);
      expect(songPitches(3)).toEqual([[60], [60, 61], [62, 63]]);
    });

    it('stops a clip at its end', () => {
      playingLooper([BASS, { ...LEAD, end: 1 }, { ...FOUR_BARS, name: 'Long', end: 3 }]);
      expect(songPitches(3)).toEqual([
        [60, 72, 60, 61],
        [62, 63],
        [60, 61],
      ]);
    });

    it('plays nothing of a stopped layer', () => {
      const looper = newLooper();
      looper.restore(loopsOf([BASS]));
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

    it('stops playing a layer at the very next step once it is deleted', () => {
      const looper = playingLooper([TWO_BARS]);
      fireStep(0);
      looper.deleteLayer(looper.layers[0].id);
      fireStep(192);
      expect(pitches()).toEqual([60]);
    });
  });

  describe('one pass', () => {
    /** A one bar clip at bar 4 that keeps the song four bars long while a clip before it plays out its pass. */
    const PAD = layerOf('Pad', 1, [note(0, 72)], { from: 3 * BAR });

    it.each([
      ['untrimmed: the end of its pass', {}, 2],
      ['moved to bar 4: the end of its pass from there', { from: 3 * BAR }, 5],
      ['trimmed inside its pass: where it is trimmed', { end: 1 }, 1],
      ['trimmed at the end of its pass: the end of its pass', { end: 2 }, 2],
      ['trimmed past its pass: the end of its pass', { end: 5 }, 2],
    ])('ends a clip %s', (_name, clip, expected) => {
      const looper = restoredLooper([{ ...TWO_BARS, ...clip }]);
      expect(looper.clipEnd(looper.layers[0])).toBe(expected);
    });

    it.each([
      [0, 0],
      [1, 1],
      [2, null],
      [5, null],
    ])('plays source bar %i from loop bar %s of a clip', (source, expected) => {
      const looper = restoredLooper([TWO_BARS]);
      expect(looper.loopBar(looper.layers[0], source)).toBe(expected);
    });

    it.each([
      [1, null],
      [2, 0],
      [3, 1],
      [4, null],
    ])('plays source bar %i from loop bar %s of a clip from bar 3', (source, expected) => {
      const looper = restoredLooper([{ ...TWO_BARS, from: 2 * BAR }]);
      expect(looper.loopBar(looper.layers[0], source)).toBe(expected);
    });

    it.each([
      ['a clip', [TWO_BARS], 2],
      ['a clip moved to bar 4', [{ ...TWO_BARS, from: 3 * BAR }], 5],
      ['a clip trimmed inside its pass', [{ ...TWO_BARS, end: 1 }], 1],
      ['a clip trimmed past its pass', [{ ...TWO_BARS, end: 5 }], 2],
      ['a clip and a later clip', [TWO_BARS, PAD], 4],
    ])('ends the song where the last clip does, with %s', (_name, layers, expected) => {
      expect(restoredLooper(layers).songEnd).toBe(expected);
    });

    it('plays a clip once and then falls silent while another clip runs on', () => {
      playingLooper([TWO_BARS, PAD]);
      expect(songPitches(4)).toEqual([[60, 61], [62, 63], [], [72]]);
    });

    it('plays a clip trimmed inside its pass only up to the trim', () => {
      playingLooper([{ ...TWO_BARS, end: 1 }, PAD]);
      expect(songPitches(4)).toEqual([[60, 61], [], [], [72]]);
    });
  });

  describe('restoring a loop that repeated', () => {
    const A = layerOf('A', 2, [note(0, 60), note(BAR, 61)], { repeat: true });
    const SPAN_8 = layerOf('Span 8', 8, [note(0, 72)]);

    it('writes the repeats out as notes up to the song end', () => {
      const looper = restoredLooper([A, SPAN_8]);
      const [a, span] = looper.layers;
      expect(a).toMatchObject({ bars: 8, end: null, from: 0 });
      expect(sortedNotes(a)).toEqual(Array.from({ length: 8 }, (_, bar) => [bar * BAR, bar % 2 ? 61 : 60]));
      expect(span).toMatchObject({ bars: 8, notes: SPAN_8.notes });
    });

    it('writes the repeats out up to the trim, dropping what falls past it', () => {
      const looper = restoredLooper([{ ...A, end: 5 }, BASS]);
      const [a] = looper.layers;
      expect(a).toMatchObject({ bars: 5, end: null });
      expect(sortedNotes(a)).toEqual([
        [0, 60],
        [BAR, 61],
        [2 * BAR, 60],
        [3 * BAR, 61],
        [4 * BAR, 60],
      ]);
    });

    it('starts the copies where the clip starts', () => {
      const looper = restoredLooper([{ ...A, from: BAR }, { ...FOUR_BARS }]);
      const [a] = looper.layers;
      expect(a).toMatchObject({ bars: 3, from: BAR, end: null });
      expect(sortedNotes(a)).toEqual([
        [0, 60],
        [BAR, 61],
        [2 * BAR, 60],
      ]);
    });

    it('counts a clip that repeats as one pass when it ends the song', () => {
      const looper = restoredLooper([A, { ...BASS, repeat: true }]);
      const [a, bass] = looper.layers;
      expect(a).toMatchObject({ bars: 2, notes: A.notes });
      expect(bass.bars).toBe(2);
      expect(sortedNotes(bass)).toEqual([
        [0, 60],
        [BAR, 60],
      ]);
    });

    it('leaves a loop that already fills the song as it is', () => {
      const looper = restoredLooper([A, TWO_BARS]);
      expect(looper.layers[0]).toMatchObject({
        bars: 2,
        end: null,
        notes: A.notes,
      });
    });

    it('leaves a loop that did not repeat as it is', () => {
      const looper = restoredLooper([{ ...A, repeat: false }, SPAN_8]);
      expect(looper.layers[0]).toMatchObject({
        bars: 2,
        end: null,
        notes: A.notes,
      });
    });

    it('sounds the same: the repeats come round bar after bar to the song end, then Play stops', () => {
      const looper = newLooper();
      looper.restore(loopsOf([{ ...TWO_BARS, repeat: true }, layerOf('Span 4', 4, [])]));
      looper.playAll();
      expect(songPitches(5)).toEqual([[60, 61], [62, 63], [60, 61], [62, 63], []]);
    });

    it('does not write repeat when the loops are saved again', () => {
      const looper = restoredLooper([A, SPAN_8]);
      for (const layer of looper.snapshot().layers) expect(layer).not.toHaveProperty('repeat');
    });

    it('tiles a save with no version and no repeat: older saves went round', () => {
      const old = { ...loopsOf([TWO_BARS, SPAN_8]), version: undefined };
      const looper = restoredLooper(loaded(old).layers);
      expect(looper.layers[0].bars).toBe(8);
    });

    it('leaves a short layer short in a current save, which has no repeat to write out', () => {
      const looper = restoredLooper(loaded(loopsOf([TWO_BARS, SPAN_8])).layers);
      expect(looper.layers[0]).toMatchObject({
        bars: 2,
        notes: TWO_BARS.notes,
      });
    });

    it('leaves a short layer short in a version 1 save that said it did not repeat', () => {
      const looper = restoredLooper(loaded(loopsOf([{ ...TWO_BARS, repeat: false }, SPAN_8], { version: 1 })).layers);
      expect(looper.layers[0]).toMatchObject({
        bars: 2,
        notes: TWO_BARS.notes,
      });
    });
  });

  describe('songNotes', () => {
    /** Each note as [tick, pitch], in the order songNotes answers them. */
    const heardNotes = (looper: Looper) => looper.songNotes().map((n) => [n.tick, n.note.pitch]);

    it('has no notes with no layers', () => {
      expect(newLooper().songNotes()).toEqual([]);
    });

    it('answers every note of the song once from bar 1, each for its written length', () => {
      const looper = restoredLooper([TWO_BARS]);
      expect(heardNotes(looper)).toEqual([
        [0, 60],
        [192, 61],
        [BAR, 62],
        [BAR + 192, 63],
      ]);
      expect(looper.songNotes().map((n) => n.ticks)).toEqual([192, 192, 192, 192]);
    });

    it('names the layer each note belongs to, as the looper holds it', () => {
      const looper = restoredLooper([BASS, LEAD]);
      expect(looper.songNotes().map((n) => n.layer)).toEqual([looper.layers[0], looper.layers[1]]);
    });

    it('orders the notes of every layer by tick', () => {
      const looper = restoredLooper([layerOf('Late', 1, [note(384, 62)]), layerOf('Early', 1, [note(0, 60), note(576, 64)])]);
      expect(heardNotes(looper)).toEqual([
        [0, 60],
        [384, 62],
        [576, 64],
      ]);
    });

    it('counts ticks along the timeline, bars cut out of the song leaving no gap', () => {
      const looper = restoredLooper([FOUR_BARS], { cuts: [1] });
      expect(heardNotes(looper)).toEqual([
        [0, 60],
        [192, 61],
        [BAR, 60],
        [BAR + 192, 61],
        [2 * BAR, 62],
        [2 * BAR + 192, 63],
      ]);
    });

    it('places a clip from where it starts and leaves a clip out after it ends', () => {
      const looper = restoredLooper([BASS, { ...TWO_BARS, from: BAR }, { ...LEAD, from: 2 * BAR }]);
      expect(heardNotes(looper)).toEqual(
        [
          [0, 60],
          [BAR, 60],
          [BAR + 192, 61],
          [2 * BAR, 62],
          [2 * BAR + 192, 63],
          [2 * BAR, 72],
        ].sort((a, b) => a[0] - b[0]),
      );
    });

    it('leaves out the notes of a muted layer', () => {
      const looper = restoredLooper([BASS, LEAD]);
      looper.toggleMute(looper.layers[0].id);
      expect(heardNotes(looper)).toEqual([[0, 72]]);
    });

    it('answers only the soloed layers when any is soloed', () => {
      const looper = restoredLooper([BASS, LEAD, KICK]);
      looper.toggleSolo(looper.layers[1].id);
      expect(heardNotes(looper)).toEqual([[0, 72]]);
      looper.toggleSolo(looper.layers[2].id);
      expect(
        heardNotes(looper)
          .map(([, pitch]) => pitch)
          .sort(),
      ).toEqual([2, 72]);
    });

    it('leaves out a muted layer even when it is soloed', () => {
      const looper = restoredLooper([BASS, LEAD]);
      looper.toggleSolo(looper.layers[0].id);
      looper.toggleMute(looper.layers[0].id);
      expect(heardNotes(looper)).toEqual([]);
    });

    it('answers each note as heard: moved by the layer octave, as hard as it was struck at any volume', () => {
      const looper = restoredLooper([BASS, KICK]);
      for (const layer of looper.layers) {
        looper.shiftOctave(layer.id, 1);
        looper.setVolume(layer.id, 0.5);
      }
      const [bass, kick] = looper.songNotes();
      expect(bass.note).toMatchObject({ pitch: 72, velocity: 1 });
      expect(kick.note).toMatchObject({ pitch: 2, drum: true, velocity: 1 });
    });

    it('answers a note as written, with its length and no pedal, while the pedal is up', () => {
      const [only] = restoredLooper([SPLIT]).songNotes();
      expect(only).toMatchObject({ ticks: 192, pedal: false });
    });

    it('lets a piano note ring on to the next bar line while the pedal is down, and a drum hit not', () => {
      const looper = restoredLooper([
        layerOf('Held', 2, [note(0, 60), hit(96, 2), note(BAR + 384, 62)], {
          pedal: true,
        }),
      ]);
      expect(looper.songNotes().map(({ tick, ticks, pedal }) => ({ tick, ticks, pedal }))).toEqual([
        { tick: 0, ticks: BAR, pedal: true },
        { tick: 96, ticks: 1, pedal: false },
        { tick: BAR + 384, ticks: BAR - 384, pedal: true },
      ]);
    });

    it('answers the same song whether or not it plays, from whichever start bar, round whichever region', () => {
      const resting = restoredLooper([TWO_BARS]);
      const elsewhere = playingLooper([TWO_BARS], {
        startBar: 1,
        region: { from: 1, to: 2 },
      });
      expect(elsewhere.layers[0].playing).toBe(true);
      expect(heardNotes(elsewhere)).toEqual(heardNotes(resting));
      expect(heardNotes(elsewhere)).toHaveLength(4);
    });
  });

  describe('sounds', () => {
    const SOUNDING = layerOf('Violin', 1, [note(0, 60)], { sound: 'violin' });

    it('gives a layer a sound and reports the change', () => {
      const looper = restoredLooper([BASS]);
      looper.setSound(looper.layers[0].id, 'bass');
      expect(looper.layers[0].sound).toBe('bass');
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('names a new track for the sound it plays', () => {
      const looper = newLooper();
      looper.setKeyboardSound('violin');
      looper.addTrack(false);
      looper.addTrack(true);
      expect(looper.layers.map((layer) => layer.name)).toEqual(['Violin 1', 'Drums 2']);
    });

    it('renames a track still named for its sound when the sound changes', () => {
      const looper = newLooper();
      looper.addTrack(false);
      looper.setSound(looper.layers[0].id, 'strings');
      expect(looper.layers[0].name).toBe('Strings 1');
    });

    it('keeps a name the user gave when the sound changes', () => {
      const looper = restoredLooper([BASS]);
      looper.setSound(looper.layers[0].id, 'strings');
      expect(looper.layers[0].name).toBe('Bass');
    });

    it('changes only the layer it is given', () => {
      const looper = restoredLooper([BASS, LEAD]);
      looper.setSound(looper.layers[1].id, 'strings');
      expect(looper.layers.map((layer) => layer.sound)).toEqual(['piano', 'strings']);
    });

    it('does nothing for an unknown layer', () => {
      const looper = restoredLooper([BASS]);
      looper.setSound(99, 'bass');
      expect(looper.layers[0].sound).toBe('piano');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('plays each layer as its own sound', () => {
      playingLooper([SOUNDING, LEAD]);
      barPitches(0);
      expect(playNote.mock.calls.map(([, sound]) => sound)).toEqual(['violin', 'piano']);
    });

    it('plays a layer as its new sound from the very next step', () => {
      const looper = playingLooper([TWO_BARS]);
      fireStep(0);
      looper.setSound(looper.layers[0].id, 'mellotron');
      fireStep(192);
      expect(playNote.mock.calls.map(([, sound]) => sound)).toEqual(['piano', 'mellotron']);
    });

    it('previews a note as the layer sounds, even on a muted layer', () => {
      const looper = restoredLooper([SOUNDING]);
      looper.toggleMute(looper.layers[0].id);
      looper.preview(looper.layers[0], SOUNDING.notes[0]);
      expect(playNote).toHaveBeenCalledWith(SOUNDING.notes[0], 'violin', 0.5, 0, undefined, looper.layers[0].id);
    });
  });

  describe('keyboard sound', () => {
    it('is the piano until it is changed', () => {
      expect(newLooper().keyboardSound).toBe('piano');
    });

    it('is set and reported', () => {
      const looper = newLooper();
      looper.setKeyboardSound('strings');
      expect(looper.keyboardSound).toBe('strings');
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('gives a new recording the layer sound of the keyboard', () => {
      const looper = newLooper();
      looper.setKeyboardSound('violin');
      recordOneNote(looper);
      expect(looper.layers[0].sound).toBe('violin');
    });

    it('gives a recording the piano when the keyboard was never changed', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.layers[0].sound).toBe('piano');
    });

    it('leaves a recorded layer as it was when the keyboard changes, and the next recording takes the new sound', () => {
      const looper = newLooper();
      looper.setKeyboardSound('violin');
      recordOneNote(looper);
      looper.stopAll();
      looper.setKeyboardSound('bass');
      expect(looper.layers[0].sound).toBe('violin');
      recordOneNote(looper);
      expect(looper.layers.map((layer) => layer.sound)).toEqual(['violin', 'bass']);
    });

    it('does not change the sound of the layers when the keyboard changes', () => {
      const looper = restoredLooper([BASS]);
      looper.setKeyboardSound('strings');
      expect(looper.layers[0].sound).toBe('piano');
    });
  });

  describe('keeping sounds', () => {
    it('snapshots each layer sound and the keyboard sound', () => {
      const looper = restoredLooper([BASS, LEAD], { keyboardSound: 'bass' });
      looper.setSound(looper.layers[1].id, 'mellotron');
      const saved = looper.snapshot();
      expect(saved.keyboardSound).toBe('bass');
      expect(saved.layers.map((layer) => layer.sound)).toEqual(['piano', 'mellotron']);
    });

    it('restores each layer sound and the keyboard sound', () => {
      const looper = restoredLooper([layerOf('Strung', 1, [note(0, 60)], { sound: 'strings' }), BASS], {
        keyboardSound: 'violin',
      });
      expect(looper.keyboardSound).toBe('violin');
      expect(looper.layers.map((layer) => layer.sound)).toEqual(['strings', 'piano']);
    });

    it('round-trips through a snapshot into another looper', () => {
      const first = restoredLooper([BASS, LEAD]);
      first.setSound(first.layers[0].id, 'bass');
      first.setKeyboardSound('mellotron');
      const second = newLooper();
      second.restore(first.snapshot());
      expect(second.keyboardSound).toBe('mellotron');
      expect(second.layers.map((layer) => layer.sound)).toEqual(['bass', 'piano']);
    });
  });

  describe('duplicate', () => {
    /** Two bars: 60 at the start of the first, 62 a beat into the second. */
    const PHRASE = layerOf('Phrase', 2, [note(0, 60), note(BAR + 192, 62)]);

    function looperWith(layer: SavedLayer, extra: Partial<SavedLoops> = {}) {
      const looper = restoredLooper([layer], extra);
      return { looper, id: looper.layers[0].id };
    }

    it('copies a section straight after itself and grows the clip to take it in', () => {
      const { looper, id } = looperWith(PHRASE);
      looper.duplicate([id], { from: 0, to: 2 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(4);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR + 192, 62],
        [2 * BAR, 60],
        [3 * BAR + 192, 62],
      ]);
    });

    it('keeps what a note was written with, moving only its start', () => {
      const written = {
        tick: 10,
        duration: 100,
        pitch: 50,
        drum: false,
        velocity: 0.5,
      };
      const { looper, id } = looperWith(layerOf('One', 2, [written]));
      looper.duplicate([id], { from: 0, to: 1 });
      expect(looper.layers[0].notes).toContainEqual({
        ...written,
        tick: BAR + 10,
      });
      expect(looper.layers[0].notes).toContainEqual(written);
    });

    it('overwrites what the track has in the bars it copies into', () => {
      const { looper, id } = looperWith(PHRASE);
      looper.duplicate([id], { from: 0, to: 1 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(2);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 60],
      ]);
    });

    it('copies an empty bar too, clearing the bar it goes to', () => {
      const { looper, id } = looperWith(layerOf('Three', 3, [note(0, 60), note(2 * BAR, 64)]));
      looper.duplicate([id], { from: 1, to: 2 });
      expect(looper.layers[0].bars).toBe(3);
      expect(sortedNotes(looper.layers[0])).toEqual([[0, 60]]);
    });

    it('grows the clip only as far as the last bar copied into', () => {
      const { looper, id } = looperWith(PHRASE);
      looper.duplicate([id], { from: 1, to: 2 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(3);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR + 192, 62],
        [2 * BAR + 192, 62],
      ]);
    });

    it('skips cut bars: it copies from the layer bar a timeline bar plays, to the layer bar its copy plays', () => {
      const three = layerOf('Three', 3, [note(0, 60), note(BAR, 61), note(2 * BAR, 62)]);
      const { looper, id } = looperWith(three, { cuts: [1] });
      // timeline bars 0 and 1 play source bars 0 and 2; two bars on they play source bars 3 and 4
      looper.duplicate([id], { from: 0, to: 2 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(5);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
        [2 * BAR, 62],
        [3 * BAR, 60],
        [4 * BAR, 62],
      ]);
    });

    it('counts bars from where the clip starts', () => {
      const { looper, id } = looperWith({ ...PHRASE, from: BAR });
      looper.duplicate([id], { from: 1, to: 3 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: BAR, bars: 4 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR + 192, 62],
        [2 * BAR, 60],
        [3 * BAR + 192, 62],
      ]);
    });

    it.each([
      ['a trim at the end of the clip', 2, 4],
      ['a trim already past the copy', 6, 6],
      ['no trim', null, null],
    ])('moves the end with %s', (_name, end, expected) => {
      const { looper, id } = looperWith({ ...PHRASE, end });
      looper.duplicate([id], { from: 0, to: 2 });
      expect(looper.layers[0].end).toBe(expected);
    });

    it('reports the change', () => {
      const { looper, id } = looperWith(PHRASE);
      looper.duplicate([id], { from: 0, to: 2 });
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('is heard from the very next step, and the song is as long as the copy', () => {
      const looper = playingLooper([PHRASE]);
      looper.duplicate([looper.layers[0].id], { from: 0, to: 2 });
      expect(looper.songEnd).toBe(4);
      expect(songPitches(4)).toEqual([[60], [62], [60], [62]]);
    });

    it('can be reverted: the bars, notes and end come back', () => {
      const { looper, id } = looperWith({ ...PHRASE, end: 2 });
      const before = {
        bars: 2,
        end: 2,
        notes: structuredClone(looper.layers[0].notes),
      };
      looper.duplicate([id], { from: 0, to: 2 });
      expect(looper.canRevert).toBe(true);
      looper.revert();
      expect(looper.layers[0]).toMatchObject(before);
      expect(looper.canRevert).toBe(false);
    });

    it('can be reverted after a copy that overwrote notes', () => {
      const { looper, id } = looperWith(PHRASE);
      const before = structuredClone(looper.layers[0].notes);
      looper.duplicate([id], { from: 0, to: 1 });
      looper.revert();
      expect(looper.layers[0].notes).toEqual(before);
    });

    it('reverts a second copy and then the first, in turn', () => {
      const { looper, id } = looperWith(PHRASE);
      looper.duplicate([id], { from: 0, to: 2 });
      looper.duplicate([id], { from: 2, to: 4 });
      expect(looper.layers[0].bars).toBe(6);
      looper.revert();
      expect(looper.layers[0].bars).toBe(4);
      looper.revert();
      expect(looper.layers[0].bars).toBe(2);
    });

    it('does nothing for an unknown layer', () => {
      const { looper } = looperWith(PHRASE);
      looper.duplicate([99], { from: 0, to: 2 });
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
    });
  });

  describe('deleteSection', () => {
    /** Three bars, one note in each: 60, 61 and 62. */
    const THREE = layerOf('Three', 3, [note(0, 60), note(BAR, 61), note(2 * BAR, 62)]);

    function looperWith(layer: SavedLayer, extra: Partial<SavedLoops> = {}) {
      const looper = restoredLooper([layer], extra);
      return { looper, id: looper.layers[0].id };
    }

    it('silences a middle bar and leaves the clip as long as it was', () => {
      const { looper, id } = looperWith(THREE);
      looper.deleteSection(id, { from: 1, to: 2 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(3);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [2 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(3);
    });

    it('shortens the clip when the section reaches its end, and the song with it', () => {
      const { looper, id } = looperWith(THREE);
      looper.deleteSection(id, { from: 2, to: 3 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(2);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
      ]);
      expect(looper.songEnd).toBe(2);
    });

    it('shortens the clip by every bar of a section that reaches its end', () => {
      const { looper, id } = looperWith(THREE);
      looper.deleteSection(id, { from: 1, to: 3 });
      expect(looper.layers[0].bars).toBe(1);
      expect(sortedNotes(looper.layers[0])).toEqual([[0, 60]]);
      expect(looper.songEnd).toBe(1);
    });

    it('shortens the clip to the section start when the section runs past its end', () => {
      const { looper, id } = looperWith(THREE);
      looper.deleteSection(id, { from: 2, to: 5 });
      expect(looper.layers[0].bars).toBe(2);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 61],
      ]);
    });

    it('leaves one empty bar when the whole clip is deleted', () => {
      const { looper, id } = looperWith(THREE);
      looper.deleteSection(id, { from: 0, to: 3 });
      expect(looper.layers[0].bars).toBe(1);
      expect(looper.layers[0].notes).toEqual([]);
    });

    it('counts bars from where the clip starts: a middle bar goes silent', () => {
      const { looper, id } = looperWith({ ...THREE, from: BAR });
      looper.deleteSection(id, { from: 2, to: 3 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: BAR, bars: 3 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [2 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(4);
    });

    it('counts bars from where the clip starts: the last bar shortens it', () => {
      const { looper, id } = looperWith({ ...THREE, from: BAR });
      looper.deleteSection(id, { from: 3, to: 4 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: BAR, bars: 2 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
      ]);
      expect(looper.songEnd).toBe(3);
    });

    it('moves a trim in when the section reaches the trim', () => {
      const { looper, id } = looperWith({ ...THREE, end: 2 });
      looper.deleteSection(id, { from: 1, to: 2 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ bars: 1, end: 1 });
      expect(sortedNotes(layer)).toEqual([[0, 60]]);
    });

    it('leaves the trim and the length alone for a section before the trim', () => {
      const { looper, id } = looperWith({ ...THREE, end: 2 });
      looper.deleteSection(id, { from: 0, to: 1 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ bars: 3, end: 2 });
      expect(sortedNotes(layer)).toEqual([
        [BAR, 61],
        [2 * BAR, 62],
      ]);
    });

    it('skips cut bars: it removes the layer bars the section plays', () => {
      const four = layerOf('Four', 4, [note(0, 60), note(BAR, 61), note(2 * BAR, 62), note(3 * BAR, 63)]);
      const { looper, id } = looperWith(four, { cuts: [1] });
      // timeline bars 0, 1, 2 play source bars 0, 2, 3: the cut bar 1 is not touched
      looper.deleteSection(id, { from: 1, to: 2 });
      expect(looper.layers[0].bars).toBe(4);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 61],
        [3 * BAR, 63],
      ]);
    });

    it('skips cut bars when the section reaches the end: the clip ends at the section start', () => {
      const four = layerOf('Four', 4, [note(0, 60), note(BAR, 61), note(2 * BAR, 62), note(3 * BAR, 63)]);
      const { looper, id } = looperWith(four, { cuts: [1] });
      looper.deleteSection(id, { from: 1, to: 3 });
      // timeline bar 1 is source bar 2, so the clip keeps source bars 0 and 1
      expect(looper.layers[0].bars).toBe(2);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 61],
      ]);
    });

    it('is heard from the very next step: the bar goes silent', () => {
      const looper = playingLooper([THREE]);
      looper.deleteSection(looper.layers[0].id, { from: 1, to: 2 });
      expect(songPitches(3)).toEqual([[60], [], [62]]);
    });

    it('is heard from the very next step: the song is shorter and Play stops at its new end', () => {
      const looper = playingLooper([THREE]);
      looper.deleteSection(looper.layers[0].id, { from: 2, to: 3 });
      expect(songPitches(3)).toEqual([[60], [61], []]);
      expect(looper.layers[0].playing).toBe(false);
    });

    it('reports the change', () => {
      const { looper, id } = looperWith(THREE);
      looper.deleteSection(id, { from: 1, to: 2 });
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('can be reverted: the bars, notes and end come back', () => {
      const { looper, id } = looperWith({ ...THREE, end: 2 });
      const before = {
        bars: 3,
        end: 2,
        notes: structuredClone(looper.layers[0].notes),
      };
      looper.deleteSection(id, { from: 1, to: 2 });
      expect(looper.canRevert).toBe(true);
      looper.revert();
      expect(looper.layers[0]).toMatchObject(before);
      expect(looper.canRevert).toBe(false);
    });

    it('can be reverted after a middle bar went silent', () => {
      const { looper, id } = looperWith(THREE);
      const before = structuredClone(looper.layers[0].notes);
      looper.deleteSection(id, { from: 1, to: 2 });
      looper.revert();
      expect(looper.layers[0].notes).toEqual(before);
    });

    it('does nothing for an unknown layer', () => {
      const { looper } = looperWith(THREE);
      looper.deleteSection(99, { from: 1, to: 2 });
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
    });

    it('does nothing for an empty section', () => {
      const { looper, id } = looperWith(THREE);
      looper.deleteSection(id, { from: 1, to: 1 });
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
      expect(looper.layers[0].notes).toEqual(THREE.notes);
    });
  });

  describe('moveSection', () => {
    /** Three bars, one note in each: 60, 61 and 62. */
    const THREE = layerOf('Three', 3, [note(0, 60), note(BAR, 61), note(2 * BAR, 62)]);

    function looperWith(layer: SavedLayer, extra: Partial<SavedLoops> = {}) {
      const looper = restoredLooper([layer], extra);
      return { looper, id: looper.layers[0].id };
    }

    it('moves a middle bar right: the source goes silent, the destination is overwritten, the clip stays as long', () => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(id, { from: 1, to: 2 }, 2);
      const [layer] = looper.layers;
      expect(layer.bars).toBe(3);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [2 * BAR, 61],
      ]);
      expect(looper.songEnd).toBe(3);
    });

    it('moves the last bar earlier: the clip shrinks, and the song with it', () => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(id, { from: 2, to: 3 }, 0);
      const [layer] = looper.layers;
      expect(layer.bars).toBe(2);
      expect(sortedNotes(layer)).toEqual([
        [0, 62],
        [BAR, 61],
      ]);
      expect(looper.songEnd).toBe(2);
    });

    it('moves the first bar later: the clip starts a bar on and the notes shift back', () => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(id, { from: 0, to: 1 }, 1);
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: BAR, bars: 2 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 62],
      ]);
      expect(looper.songEnd).toBe(3);
    });

    it('moves past the end: the clip and the song grow', () => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(id, { from: 1, to: 2 }, 4);
      const [layer] = looper.layers;
      expect(layer.bars).toBe(5);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [2 * BAR, 62],
        [4 * BAR, 61],
      ]);
      expect(looper.songEnd).toBe(5);
    });

    it('grows a trim to take in a section landing past it', () => {
      const { looper, id } = looperWith({ ...THREE, end: 2 });
      looper.moveSection(id, { from: 1, to: 2 }, 4);
      expect(looper.layers[0]).toMatchObject({ bars: 5, end: 5 });
    });

    it('dropped before the start of a clip: it grows at the front and the notes shift along', () => {
      const { looper, id } = looperWith({ ...THREE, from: 3 * BAR });
      looper.moveSection(id, { from: 3, to: 4 }, 1);
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: BAR, bars: 5 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [3 * BAR, 61],
        [4 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(6);
    });

    it('copies instead of moving: the source notes stay', () => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(id, { from: 0, to: 1 }, 2, true);
      expect(looper.layers[0].bars).toBe(3);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 61],
        [2 * BAR, 60],
      ]);
    });

    it('moves a section over itself: a 2-bar span from bar 1 to bar 2', () => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(id, { from: 1, to: 3 }, 2);
      const [layer] = looper.layers;
      expect(layer.bars).toBe(4);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [2 * BAR, 61],
        [3 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(4);
    });

    it('skips cut bars: it moves the layer bars the timeline plays', () => {
      const four = layerOf('Four', 4, [note(0, 60), note(BAR, 61), note(2 * BAR, 62), note(3 * BAR, 63)]);
      const { looper, id } = looperWith(four, { cuts: [1] });
      // timeline bars 0, 1, 2 play source bars 0, 2, 3: bar 1 moves onto source bar 3
      looper.moveSection(id, { from: 1, to: 2 }, 2);
      expect(looper.layers[0].bars).toBe(4);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 61],
        [3 * BAR, 62],
      ]);
    });

    it('is heard from the very next step', () => {
      const looper = playingLooper([THREE]);
      looper.moveSection(looper.layers[0].id, { from: 1, to: 2 }, 2);
      expect(songPitches(3)).toEqual([[60], [], [61]]);
    });

    it('reports the change once', () => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(id, { from: 1, to: 2 }, 2);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('can be reverted: from, bars, notes and end come back', () => {
      const { looper, id } = looperWith({ ...THREE, end: 2 });
      const before = {
        from: 0,
        bars: 3,
        end: 2,
        notes: structuredClone(looper.layers[0].notes),
      };
      looper.moveSection(id, { from: 0, to: 1 }, 1);
      expect(looper.layers[0].from).toBe(BAR);
      expect(looper.canRevert).toBe(true);
      looper.revert();
      expect(looper.layers[0]).toMatchObject(before);
      expect(looper.canRevert).toBe(false);
    });

    it.each([
      ['an unknown layer', 99, { from: 1, to: 2 }, 2],
      ['an empty section', null, { from: 1, to: 1 }, 2],
      ['a backwards section', null, { from: 2, to: 1 }, 0],
      ['a target before the timeline', null, { from: 1, to: 2 }, -1],
      ['a target where the section already is', null, { from: 1, to: 2 }, 1],
    ])('does nothing for %s', (_name, layerId, span, to) => {
      const { looper, id } = looperWith(THREE);
      looper.moveSection(layerId ?? id, span, to);
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
      expect(looper.layers[0].notes).toEqual(THREE.notes);
    });
  });

  describe('insertBars', () => {
    /** Three bars, one note in each: 60, 61 and 62. */
    const THREE = layerOf('Three', 3, [note(0, 60), note(BAR, 61), note(2 * BAR, 62)]);
    /** Four bars; the notes are in the first three. */
    const FOUR = layerOf('Four', 4, [note(0, 60), note(BAR, 61), note(2 * BAR, 62)]);

    function looperWith(layers: SavedLayer[], extra: Partial<SavedLoops> = {}) {
      const looper = restoredLooper(layers, extra);
      return { looper, id: looper.layers[0].id };
    }

    it('puts an empty bar after a middle bar: the later notes come a bar later and the clip grows', () => {
      const { looper, id } = looperWith([THREE]);
      looper.insertBars(id, { from: 1, to: 2 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(4);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
        [3 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(4);
    });

    it('puts as many empty bars as the span has', () => {
      const { looper, id } = looperWith([THREE]);
      looper.insertBars(id, { from: 0, to: 2 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(5);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
        [4 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(5);
    });

    it('at the clip end adds empty bars at the end and moves no notes', () => {
      const { looper, id } = looperWith([THREE]);
      looper.insertBars(id, { from: 2, to: 3 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(4);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
        [2 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(4);
    });

    it('counts bars from where the clip starts', () => {
      const { looper, id } = looperWith([{ ...THREE, from: 2 * BAR }]);
      // the clip plays timeline bars 2, 3 and 4: the gap goes after bar 3
      looper.insertBars(id, { from: 3, to: 4 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: 2 * BAR, bars: 4 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
        [3 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(6);
    });

    it('moves a trim that lies past the gap along with the bars before it', () => {
      const { looper, id } = looperWith([{ ...THREE, end: 2 }]);
      looper.insertBars(id, { from: 0, to: 1 });
      const [layer] = looper.layers;
      expect(layer.end).toBe(3);
      expect(sortedNotes(layer).slice(0, 2)).toEqual([
        [0, 60],
        [2 * BAR, 61],
      ]);
      expect(looper.songEnd).toBe(3);
    });

    it('takes the gap into a trim that sits right at it', () => {
      const { looper, id } = looperWith([{ ...THREE, end: 2 }]);
      looper.insertBars(id, { from: 1, to: 2 });
      expect(looper.layers[0].end).toBe(3);
      expect(looper.songEnd).toBe(3);
    });

    it('moves later notes the same way with no bars cut', () => {
      const { looper, id } = looperWith([FOUR]);
      looper.insertBars(id, { from: 0, to: 1 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(5);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [2 * BAR, 61],
        [3 * BAR, 62],
      ]);
    });

    it('skips a cut bar after the gap: the later notes are heard as many bars later', () => {
      const { looper, id } = looperWith([FOUR], { cuts: [3] });
      looper.insertBars(id, { from: 0, to: 1 });
      const [layer] = looper.layers;
      // timeline bar 2 is source bar 2; one bar later it is timeline bar 3, source bar 4
      expect(layer.bars).toBe(5);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [2 * BAR, 61],
        [4 * BAR, 62],
      ]);
    });

    it('leaves the other layers alone', () => {
      const other = layerOf('Other', 2, [note(0, 70), note(BAR, 71)]);
      const { looper, id } = looperWith([THREE, other]);
      looper.insertBars(id, { from: 1, to: 2 });
      expect(looper.layers[1].bars).toBe(2);
      expect(sortedNotes(looper.layers[1])).toEqual([
        [0, 70],
        [BAR, 71],
      ]);
    });

    it('is heard from the very next step: a silent bar, then the later notes', () => {
      const looper = playingLooper([THREE]);
      looper.insertBars(looper.layers[0].id, { from: 1, to: 2 });
      expect(songPitches(4)).toEqual([[60], [61], [], [62]]);
    });

    it('reports the change once', () => {
      const { looper, id } = looperWith([THREE]);
      looper.insertBars(id, { from: 1, to: 2 });
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('can be reverted: the bars, notes and end come back', () => {
      const { looper, id } = looperWith([{ ...THREE, end: 3 }]);
      const before = {
        bars: 3,
        end: 3,
        notes: structuredClone(looper.layers[0].notes),
      };
      looper.insertBars(id, { from: 0, to: 1 });
      expect(looper.layers[0].bars).toBe(4);
      expect(looper.canRevert).toBe(true);
      looper.revert();
      expect(looper.layers[0]).toMatchObject(before);
      expect(looper.canRevert).toBe(false);
    });

    it.each([
      ['an unknown layer', 99, { from: 1, to: 2 }],
      ['an empty span', null, { from: 1, to: 1 }],
      ['a backwards span', null, { from: 2, to: 1 }],
    ])('does nothing for %s', (_name, layerId, span) => {
      const { looper, id } = looperWith([THREE]);
      looper.insertBars(layerId ?? id, span);
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
      expect(looper.layers[0].notes).toEqual(THREE.notes);
      expect(looper.layers[0].bars).toBe(3);
    });
  });

  describe('removeBars', () => {
    /** Three bars, one note in each: 60, 61 and 62. */
    const THREE = layerOf('Three', 3, [note(0, 60), note(BAR, 61), note(2 * BAR, 62)]);
    /** Four bars, one note in each: 60 to 63. */
    const FOUR = layerOf('Four', 4, [note(0, 60), note(BAR, 61), note(2 * BAR, 62), note(3 * BAR, 63)]);

    function looperWith(layers: SavedLayer[], extra: Partial<SavedLoops> = {}) {
      const looper = restoredLooper(layers, extra);
      return { looper, id: looper.layers[0].id };
    }

    it('takes a middle bar out: the later notes come a bar sooner and the clip shrinks', () => {
      const { looper, id } = looperWith([THREE]);
      looper.removeBars(id, { from: 1, to: 2 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(2);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 62],
      ]);
      expect(looper.songEnd).toBe(2);
    });

    it('takes out as many bars as the span has', () => {
      const { looper, id } = looperWith([FOUR]);
      looper.removeBars(id, { from: 1, to: 3 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(2);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 63],
      ]);
      expect(looper.songEnd).toBe(2);
    });

    it('takes out the last bar: the clip ends before it', () => {
      const { looper, id } = looperWith([THREE]);
      looper.removeBars(id, { from: 2, to: 3 });
      const [layer] = looper.layers;
      expect(layer.bars).toBe(2);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
      ]);
      expect(looper.songEnd).toBe(2);
    });

    it('leaves one empty bar when the whole clip is taken out', () => {
      const { looper, id } = looperWith([THREE]);
      looper.removeBars(id, { from: 0, to: 3 });
      expect(looper.layers[0].bars).toBe(1);
      expect(looper.layers[0].notes).toEqual([]);
    });

    it('counts bars from where the clip starts', () => {
      const { looper, id } = looperWith([{ ...THREE, from: 2 * BAR }]);
      // the clip plays timeline bars 2, 3 and 4: bar 3 goes
      looper.removeBars(id, { from: 3, to: 4 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: 2 * BAR, bars: 2 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 62],
      ]);
      expect(looper.songEnd).toBe(4);
    });

    it('moves a trim that lies past the gap sooner along with the bars after it', () => {
      const { looper, id } = looperWith([{ ...FOUR, end: 3 }]);
      looper.removeBars(id, { from: 0, to: 1 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ bars: 2, end: 2 });
      expect(sortedNotes(layer).slice(0, 2)).toEqual([
        [0, 61],
        [BAR, 62],
      ]);
      expect(looper.songEnd).toBe(2);
    });

    it('skips cut bars after the gap: the later notes are heard as many bars sooner', () => {
      const five = layerOf('Five', 5, [note(0, 60), note(BAR, 61), note(2 * BAR, 62), note(4 * BAR, 64)]);
      const { looper, id } = looperWith([five], { cuts: [3] });
      looper.removeBars(id, { from: 0, to: 2 });
      const [layer] = looper.layers;
      // timeline bars 0 and 1 are source bars 0 and 1; source bar 4 was timeline bar 3 and is now bar 1
      expect(layer.bars).toBe(2);
      expect(sortedNotes(layer)).toEqual([
        [0, 62],
        [BAR, 64],
      ]);
    });

    it('leaves the other layers alone', () => {
      const other = layerOf('Other', 2, [note(0, 70), note(BAR, 71)]);
      const { looper, id } = looperWith([THREE, other]);
      looper.removeBars(id, { from: 1, to: 2 });
      expect(looper.layers[1].bars).toBe(2);
      expect(sortedNotes(looper.layers[1])).toEqual([
        [0, 70],
        [BAR, 71],
      ]);
    });

    it('is heard from the very next step: the bar is gone and the later notes follow at once', () => {
      const looper = playingLooper([THREE]);
      looper.removeBars(looper.layers[0].id, { from: 1, to: 2 });
      expect(songPitches(2)).toEqual([[60], [62]]);
    });

    it('reports the change once', () => {
      const { looper, id } = looperWith([THREE]);
      looper.removeBars(id, { from: 1, to: 2 });
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('can be reverted: the bars, notes and end come back', () => {
      const { looper, id } = looperWith([{ ...THREE, end: 3 }]);
      const before = {
        bars: 3,
        end: 3,
        notes: structuredClone(looper.layers[0].notes),
      };
      looper.removeBars(id, { from: 1, to: 2 });
      expect(looper.layers[0].bars).toBe(2);
      expect(looper.canRevert).toBe(true);
      looper.revert();
      expect(looper.layers[0]).toMatchObject(before);
      expect(looper.canRevert).toBe(false);
    });

    it.each([
      ['an unknown layer', 99, { from: 1, to: 2 }],
      ['an empty span', null, { from: 1, to: 1 }],
      ['a backwards span', null, { from: 2, to: 1 }],
    ])('does nothing for %s', (_name, layerId, span) => {
      const { looper, id } = looperWith([THREE]);
      looper.removeBars(layerId ?? id, span);
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
      expect(looper.layers[0].notes).toEqual(THREE.notes);
      expect(looper.layers[0].bars).toBe(3);
    });
  });

  describe('cuts', () => {
    const CUT = loopsOf([TWO_BARS], { cuts: [1, 3] });

    function looperWithLayer(extra: Partial<SavedLoops> = {}) {
      const looper = newLooper();
      looper.restore(loopsOf([TWO_BARS], extra));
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
      [2, 1],
      [4, 2],
      [5, 3],
    ])('puts source bar %i at timeline bar %i with bars 1 and 3 cut', (source, bar) => {
      const looper = newLooper();
      looper.restore(CUT);
      expect(looper.timelineBar(source)).toBe(bar);
    });

    it.each([
      [0, 0],
      [1, 1],
      [2, null],
      [5, null],
    ])('plays bar %i of source from loop bar %s for a clip from bar 1', (source, expected) => {
      const looper = looperWithLayer();
      expect(looper.loopBar(looper.layers[0], source)).toBe(expected);
    });

    it.each([
      [1, null],
      [2, 0],
      [3, 1],
    ])('plays source bar %i from loop bar %s for a clip from source bar 2', (source, expected) => {
      const looper = looperWithLayer();
      expect(looper.loopBar({ ...looper.layers[0], from: 2 * BAR }, source)).toBe(expected);
    });

    it.each([
      [1, 1],
      [2, null],
      [3, null],
    ])('plays source bar %i from loop bar %s for a clip ending before source bar 2', (source, expected) => {
      const looper = looperWithLayer();
      expect(looper.loopBar({ ...looper.layers[0], end: 2 }, source)).toBe(expected);
    });

    it('cuts several bars at once as one step, by the source bars they play', () => {
      const looper = looperWithLayer();
      looper.deleteBars([3, 1]);
      expect(looper.cuts).toEqual([1, 3]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('maps the bars through the cuts already made', () => {
      const looper = looperWithLayer({ cuts: [1] });
      looper.deleteBars([0, 2]);
      expect(looper.cuts).toEqual([0, 1, 3]);
    });

    it('moves the start bar and the region up with the bars cut before them', () => {
      const looper = looperWithLayer({
        startBar: 3,
        region: { from: 1, to: 4 },
      });
      looper.deleteBars([0, 2]);
      expect(looper.startBar).toBe(1);
      expect(looper.region).toEqual({ from: 0, to: 2 });
    });

    it('drops a region whose bars are all cut', () => {
      const looper = looperWithLayer({ region: { from: 1, to: 2 } });
      looper.deleteBars([1]);
      expect(looper.region).toBeNull();
    });

    it('cuts nothing for no bars', () => {
      const looper = looperWithLayer();
      looper.deleteBars([]);
      expect(looper.cuts).toEqual([]);
      expect(looper.canRevert).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('clips', () => {
    function looperWithClip(extra: Partial<SavedLoops> = {}) {
      const looper = newLooper();
      looper.restore(loopsOf([TWO_BARS], extra));
      onChange.mockClear();
      return { looper, id: looper.layers[0].id, layer: looper.layers[0] };
    }

    it('moves a clip by whole bars, with its end, and reports the change', () => {
      const { looper, id, layer } = looperWithClip();
      looper.moveClip(id, 2);
      expect(layer).toMatchObject({ from: 2 * BAR, end: null });
      expect(onChange).toHaveBeenCalledTimes(1);
      looper.setClipEnd(id, 5);
      looper.moveClip(id, -1);
      expect(layer).toMatchObject({ from: BAR, end: 4 });
    });

    it('never moves a clip before bar 1', () => {
      const { looper, id, layer } = looperWithClip();
      looper.moveClip(id, 2);
      looper.setClipEnd(id, 5);
      looper.moveClip(id, -5);
      expect(layer).toMatchObject({ from: 0, end: 3 });
    });

    it('does nothing for a move that goes nowhere or an unknown clip', () => {
      const { looper, id } = looperWithClip();
      looper.moveClip(id, 0);
      looper.moveClip(id, -1);
      looper.moveClip(99, 1);
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
    });

    it('ends a clip before a timeline bar, and lets it run on with null', () => {
      const { looper, id, layer } = looperWithClip();
      looper.setClipEnd(id, 3);
      expect(layer.end).toBe(3);
      expect(onChange).toHaveBeenCalledTimes(1);
      looper.setClipEnd(id, null);
      expect(layer.end).toBeNull();
    });

    it('ends a clip in source bars when bars are cut', () => {
      const { looper, id, layer } = looperWithClip({ cuts: [1] });
      looper.setClipEnd(id, 3);
      // timeline bars 0, 1, 2 are source bars 0, 2, 3
      expect(layer.end).toBe(4);
    });

    it('keeps at least one bar in a clip', () => {
      const { looper, id, layer } = looperWithClip();
      looper.setClipEnd(id, 0);
      expect(layer.end).toBe(1);
      looper.moveClip(id, 2);
      looper.setClipEnd(id, null);
      looper.setClipEnd(id, 1);
      expect(layer.end).toBe(3);
    });

    it('does nothing for an end it has already or an unknown clip', () => {
      const { looper, id } = looperWithClip();
      looper.setClipEnd(id, null);
      looper.setClipEnd(99, 3);
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
    });

    it('moves the song end with its clips', () => {
      const { looper, id } = looperWithClip();
      looper.moveClip(id, 2);
      expect(looper.songEnd).toBe(4);
      looper.setClipEnd(id, 3);
      expect(looper.songEnd).toBe(3);
    });
  });

  describe('revert', () => {
    function looperWithClip(extra: Partial<SavedLoops> = {}) {
      const looper = newLooper();
      looper.restore(loopsOf([TWO_BARS], extra));
      onChange.mockClear();
      return { looper, id: looper.layers[0].id, layer: looper.layers[0] };
    }

    it('cannot revert before a change', () => {
      const { looper } = looperWithClip();
      expect(looper.canRevert).toBe(false);
      looper.revert();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('reverts the last delete, one step at a time', () => {
      const { looper } = looperWithClip();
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
      const { looper } = looperWithClip();
      looper.deleteBars([1, 3]);
      looper.revert();
      expect(looper.cuts).toEqual([]);
    });

    it('puts back the start bar and region a delete moved', () => {
      const { looper } = looperWithClip({
        startBar: 3,
        region: { from: 1, to: 2 },
      });
      looper.deleteBars([0, 1]);
      expect(looper.region).toBeNull();
      looper.revert();
      expect(looper).toMatchObject({ startBar: 3, region: { from: 1, to: 2 } });
    });

    it('leaves the start bar and region as they are now when it undoes a move or a trim', () => {
      const { looper, id, layer } = looperWithClip();
      looper.setClipEnd(id, 3);
      looper.setStart(2);
      looper.setRegion({ from: 1, to: 2 });
      looper.revert();
      expect(layer.end).toBeNull();
      expect(looper).toMatchObject({ startBar: 2, region: { from: 1, to: 2 } });
      looper.moveClip(id, 1);
      looper.setStart(3);
      looper.revert();
      expect(layer.from).toBe(0);
      expect(looper.startBar).toBe(3);
    });

    it('reverts a move, then a trim, then a delete, in turn', () => {
      const { looper, id, layer } = looperWithClip();
      looper.moveClip(id, 2);
      looper.setClipEnd(id, 5);
      looper.deleteBars([0]);
      looper.revert();
      expect(looper.cuts).toEqual([]);
      expect(layer).toMatchObject({ from: 2 * BAR, end: 5 });
      looper.revert();
      expect(layer).toMatchObject({ from: 2 * BAR, end: null });
      looper.revert();
      expect(layer).toMatchObject({ from: 0, end: null });
      expect(looper.canRevert).toBe(false);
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

    it('does not start, stop or move the layer', () => {
      const { looper, layer } = looperWithLayer();
      const { id, playing, from, end, drums } = layer;
      looper.setLoop(id, EDITED);
      expect(layer).toMatchObject({ id, playing, from, end, drums });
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
    const NOTE = {
      tick: 0,
      duration: 192,
      pitch: 64,
      drum: false,
      velocity: 0.7,
    };

    it('sounds the note at once for its length in seconds', () => {
      const looper = newLooper();
      looper.restore(loopsOf([BASS]));
      looper.setBpm(120);
      looper.preview(looper.layers[0], NOTE);
      expect(playNote).toHaveBeenCalledTimes(1);
      expect(playNote).toHaveBeenCalledWith(NOTE, 'piano', 0.5, 0, undefined, looper.layers[0].id);
    });

    it('sounds even when every layer is muted', () => {
      const looper = looperWithTwoLayers();
      for (const layer of looper.layers) looper.toggleMute(layer.id);
      looper.preview(looper.layers[0], NOTE);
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
    it('stops the transport and every layer, keeping where each clip is', () => {
      const looper = looperWithTwoLayers();
      looper.moveClip(looper.layers[1].id, 1);
      looper.playAll();
      tone.transport.stop.mockClear();
      looper.stopAll();
      expect(tone.transport.stop).toHaveBeenCalled();
      expect(looper.layers.map((layer) => layer.playing)).toEqual([false, false]);
      expect(looper.layers.map((layer) => layer.from)).toEqual([0, BAR]);
    });

    it('plays every layer, each clip where it is', () => {
      const looper = looperWithTwoLayers();
      looper.moveClip(looper.layers[1].id, 1);
      expect(looper.layers.map((layer) => layer.playing)).toEqual([false, false]);
      tone.transport.start.mockClear();
      looper.playAll();
      expect(looper.layers.map((layer) => layer.playing)).toEqual([true, true]);
      expect(looper.layers.map((layer) => layer.from)).toEqual([0, BAR]);
      expect(tone.transport.start).toHaveBeenCalled();
    });

    it('does nothing without layers', () => {
      const looper = newLooper();
      looper.playAll();
      expect(tone.transport.start).not.toHaveBeenCalled();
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
      version: LOOPS_VERSION,
      bpm: 120,
      signature: '3/4',
      quantize: '1/16',
      cuts: [1, 3],
      startBar: 1,
      region: { from: 1, to: 3 },
      keyboardSound: 'bass',
      key: { tonic: 7, mode: 'major' },
      swing: 62,
      layers: [
        layerOf('Bass', 2, [{ tick: 0, duration: 190, pitch: 60, drum: false, velocity: 0.8 }], {
          muted: true,
          from: BAR,
          end: null,
          octave: 1,
          volume: 0.5,
          pedal: true,
        }),
        layerOf('Kick', 1, [{ tick: 96, duration: 1, pitch: 2, drum: true, velocity: 1 }], {
          solo: true,
          from: 0,
          end: 3,
          octave: -2,
          volume: 0.25,
          pedal: false,
        }),
      ],
    };

    /** The same loops in 4/4 and uncut, from bar 1 with no region, to play through bars of BAR ticks. */
    const SAVED_4_4: SavedLoops = {
      ...SAVED,
      signature: '4/4',
      cuts: [],
      startBar: 0,
      region: null,
    };

    it('snapshots the tempo, meter, quantize, cuts, start bar, region and the layers worth saving', () => {
      const looper = newLooper();
      looper.setBpm(110);
      looper.setQuantize('1/4');
      recordOneNote(looper);
      looper.toggleMute(looper.layers[0].id);
      looper.setStart(1);
      looper.setRegion({ from: 0, to: 1 });
      looper.deleteBars([2, 5]);
      const [layer] = looper.layers;
      expect(looper.snapshot()).toEqual({
        version: LOOPS_VERSION,
        bpm: 110,
        signature: '4/4',
        quantize: '1/4',
        cuts: [2, 5],
        startBar: 1,
        region: { from: 0, to: 1 },
        keyboardSound: 'piano',
        key: null,
        swing: 50,
        layers: [
          {
            name: 'Piano 1',
            bars: 1,
            notes: layer.notes,
            muted: true,
            solo: false,
            from: 0,
            end: null,
            octave: 0,
            semitones: 0,
            volume: 1,
            pan: 0,
            reverb: 0.2,
            drums: false,
            pedal: false,
            sound: 'piano',
          },
        ],
      });
    });

    it('snapshots no repeat', () => {
      const looper = newLooper();
      recordOneNote(looper);
      expect(looper.snapshot().layers[0]).not.toHaveProperty('repeat');
    });

    it('snapshots where a moved or trimmed clip is', () => {
      const looper = newLooper();
      recordOneNote(looper);
      looper.moveClip(looper.layers[0].id, 2);
      looper.setClipEnd(looper.layers[0].id, 5);
      expect(looper.snapshot().layers[0]).toMatchObject({
        from: 2 * BAR,
        end: 5,
      });
    });

    it('snapshots a layer played octaves up or down', () => {
      const looper = newLooper();
      recordOneNote(looper);
      looper.shiftOctave(looper.layers[0].id, -1);
      looper.shiftOctave(looper.layers[0].id, -1);
      expect(looper.snapshot().layers[0].octave).toBe(-2);
    });

    it('snapshots a layer at its volume and with its pedal down', () => {
      const looper = newLooper();
      recordOneNote(looper);
      looper.setVolume(looper.layers[0].id, 0.3);
      looper.togglePedal(looper.layers[0].id);
      expect(looper.snapshot().layers[0]).toMatchObject({
        volume: 0.3,
        pedal: true,
      });
    });

    it('restores the tempo, meter and quantize', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(looper).toMatchObject({
        bpm: 120,
        signature: '3/4',
        quantize: '1/16',
      });
      expect(tone.transport.bpm.value).toBe(120);
    });

    it('restores the cuts, start bar and region, with nothing to revert', () => {
      const looper = newLooper();
      looper.deleteBars([0]);
      looper.restore(SAVED);
      expect(looper).toMatchObject({
        cuts: [1, 3],
        startBar: 1,
        region: { from: 1, to: 3 },
      });
      expect(looper.canRevert).toBe(false);
    });

    it('rebuilds the layers stopped, with their name, bars, notes, flags, clip, octave, volume and pedal', () => {
      const looper = newLooper();
      looper.restore(SAVED);
      expect(looper.layers).toHaveLength(2);
      expect(looper.layers[0]).toMatchObject({
        ...SAVED.layers[0],
        drums: false,
        playing: false,
      });
      expect(looper.layers[1]).toMatchObject({
        ...SAVED.layers[1],
        drums: true,
        playing: false,
      });
      expect(looper.layers[0].id).not.toBe(looper.layers[1].id);
    });

    it('plays a restored layer at its octave', () => {
      playingLooper([{ ...BASS, octave: 2 }]);
      expect(barPitches(0)).toEqual([84]);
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

    it('keeps a muted layer silent and hears only the soloed one once played, a drum hit as written', () => {
      const looper = newLooper();
      looper.restore(SAVED_4_4);
      looper.playAll();
      expect(barPitches(0)).toEqual([2]);
    });
  });

  const THREE_NOTES = layerOf('Three', 3, [note(0, 60), note(BAR, 61), note(2 * BAR, 62)]);

  /** A looper restored from `layers`, with the layers' ids in order. */
  function loopersWith(layers: SavedLayer[], extra: Partial<SavedLoops> = {}) {
    const looper = restoredLooper(layers, extra);
    return { looper, ids: looper.layers.map((layer) => layer.id) };
  }

  describe('moveLayer', () => {
    const names = (looper: Looper) => looper.layers.map((layer) => layer.name);

    it('moves a layer up to the place asked for, the others closing up around it', () => {
      const { looper, ids } = loopersWith([BASS, LEAD, KICK]);
      looper.moveLayer(ids[2], 0);
      expect(names(looper)).toEqual(['Kick', 'Bass', 'Lead']);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('moves a layer down', () => {
      const { looper, ids } = loopersWith([BASS, LEAD, KICK]);
      looper.moveLayer(ids[0], 1);
      expect(names(looper)).toEqual(['Lead', 'Bass', 'Kick']);
    });

    it('puts a layer last for an index past the end', () => {
      const { looper, ids } = loopersWith([BASS, LEAD, KICK]);
      looper.moveLayer(ids[0], 99);
      expect(names(looper)).toEqual(['Lead', 'Kick', 'Bass']);
    });

    it('puts a layer first for a negative index', () => {
      const { looper, ids } = loopersWith([BASS, LEAD, KICK]);
      looper.moveLayer(ids[2], -5);
      expect(names(looper)).toEqual(['Kick', 'Bass', 'Lead']);
    });

    it.each([
      ['an unknown layer', 99, 0],
      ['a layer already in that place', 0, 0],
      ["an index that clamps to the layer's own place", 2, 99],
    ])('does nothing for %s', (_name, which, index) => {
      const { looper, ids } = loopersWith([BASS, LEAD, KICK]);
      looper.moveLayer(ids[which] ?? 99, index);
      expect(names(looper)).toEqual(['Bass', 'Lead', 'Kick']);
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
    });

    it('can be reverted: the order comes back', () => {
      const { looper, ids } = loopersWith([BASS, LEAD, KICK]);
      looper.moveLayer(ids[2], 0);
      expect(looper.canRevert).toBe(true);
      looper.revert();
      expect(names(looper)).toEqual(['Bass', 'Lead', 'Kick']);
      expect(looper.canRevert).toBe(false);
    });

    it('takes back a recording first, then the move before it', () => {
      const { looper, ids } = loopersWith([BASS, LEAD]);
      looper.moveLayer(ids[1], 0);
      recordOneNote(looper);
      looper.revert();
      expect(names(looper)).toEqual(['Lead', 'Bass']);
      looper.revert();
      expect(names(looper)).toEqual(['Bass', 'Lead']);
    });
  });

  describe('redo', () => {
    const names = (looper: Looper) => looper.layers.map((layer) => layer.name);

    it('makes an undone change again, and Undo takes it back once more', () => {
      const { looper, ids } = loopersWith([BASS, LEAD]);
      looper.deleteLayer(ids[0]);
      looper.revert();
      expect(looper.canRedo).toBe(true);
      looper.redo();
      expect(names(looper)).toEqual(['Lead']);
      expect(looper.canRedo).toBe(false);
      looper.revert();
      expect(names(looper)).toEqual(['Bass', 'Lead']);
    });

    it('has nothing to redo once a new change is made', () => {
      const { looper, ids } = loopersWith([BASS, LEAD]);
      looper.moveLayer(ids[1], 0);
      looper.revert();
      looper.deleteLayer(ids[0]);
      expect(looper.canRedo).toBe(false);
    });

    it('puts back the start bar and region a redone bar delete moved', () => {
      const { looper } = loopersWith([TWO_BARS], { startBar: 1 });
      looper.deleteBars([0]);
      looper.revert();
      expect(looper.startBar).toBe(1);
      looper.redo();
      expect(looper.startBar).toBe(0);
      expect(looper.cuts).toEqual([0]);
    });

    it('undoes and redoes an edit of notes made as a step', () => {
      const { looper, ids } = loopersWith([BASS]);
      looper.setLoop(ids[0], { bars: 1, notes: [note(0, 65)] }, true);
      looper.revert();
      expect(sortedNotes(looper.layers[0])).toEqual([[0, 60]]);
      looper.redo();
      expect(sortedNotes(looper.layers[0])).toEqual([[0, 65]]);
    });
  });

  describe('tracks to record into', () => {
    it('adds an empty one-bar track at the start bar with the keyboard sound, armed', () => {
      const looper = restoredLooper([BASS], { startBar: 2 });
      looper.setKeyboardSound('violin');
      looper.addTrack(false);
      const added = looper.layers[1];
      expect(added).toMatchObject({
        bars: 1,
        notes: [],
        from: 2 * BAR,
        sound: 'violin',
        drums: false,
      });
      expect(looper.armed).toBe(added.id);
    });

    it('keeps an empty drum track a drum track across a save', () => {
      const looper = newLooper();
      looper.addTrack(true);
      const saved = looper.snapshot();
      looper.restore(saved);
      expect(looper.layers[0].drums).toBe(true);
    });

    it('arms a track, and disarms it when armed again', () => {
      const { looper, ids } = loopersWith([BASS]);
      looper.arm(ids[0]);
      expect(looper.armed).toBe(ids[0]);
      looper.arm(ids[0]);
      expect(looper.armed).toBeNull();
    });

    it('records into the armed track beside its notes, making no new track', () => {
      const { looper, ids } = loopersWith([BASS]);
      looper.arm(ids[0]);
      recordOneNote(looper, 67);
      expect(looper.layers).toHaveLength(1);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [0, 67],
      ]);
    });

    it('grows the armed clip backwards to hold a take played before it', () => {
      const { looper, ids } = loopersWith([layerOf('Late', 1, [note(0, 60)], { from: 2 * BAR })]);
      looper.arm(ids[0]);
      recordOneNote(looper, 67);
      const [layer] = looper.layers;
      expect(layer.from).toBe(0);
      expect(layer.bars).toBe(3);
      expect(sortedNotes(layer)).toEqual([
        [0, 67],
        [2 * BAR, 60],
      ]);
    });

    it('places an empty armed track where the take was played', () => {
      const looper = restoredLooper([], { startBar: 3 });
      looper.addTrack(false);
      looper.setStart(1);
      recordOneNote(looper);
      expect(looper.layers[0]).toMatchObject({ from: BAR, bars: 1 });
    });

    it('takes an overdub back with Undo', () => {
      const { looper, ids } = loopersWith([BASS]);
      looper.arm(ids[0]);
      recordOneNote(looper, 67);
      looper.revert();
      expect(sortedNotes(looper.layers[0])).toEqual([[0, 60]]);
    });

    it('disarms when the armed track is deleted', () => {
      const { looper, ids } = loopersWith([BASS]);
      looper.arm(ids[0]);
      looper.deleteLayer(ids[0]);
      expect(looper.armed).toBeNull();
    });
  });

  describe('duplicateLayer', () => {
    it('puts a copy right below, named as a copy, with the same notes and settings', () => {
      const { looper, ids } = loopersWith([layerOf('Bass', 1, [note(0, 60)], { sound: 'bass', volume: 0.5 }), LEAD]);
      looper.duplicateLayer(ids[0]);
      expect(looper.layers.map((layer) => layer.name)).toEqual(['Bass', 'Bass copy', 'Lead']);
      expect(looper.layers[1]).toMatchObject({
        sound: 'bass',
        volume: 0.5,
        notes: looper.layers[0].notes,
      });
      expect(looper.layers[1].id).not.toBe(ids[0]);
      looper.revert();
      expect(looper.layers).toHaveLength(2);
    });
  });

  describe('swing', () => {
    it('is off by default, and is kept in the snapshot and put back', () => {
      const looper = newLooper();
      expect(looper.swing).toBe(50);
      looper.setSwing(67);
      const saved = looper.snapshot();
      expect(saved.swing).toBe(67);
      const again = newLooper();
      again.restore(saved);
      expect(again.swing).toBe(67);
    });

    it('answers the song with its off-beat notes late and the notes on the beat in place, written as they were', () => {
      const looper = restoredLooper([layerOf('Eighths', 1, [note(0, 60), note(96, 62), note(192, 64)])]);
      looper.setSwing(67);
      expect(looper.songNotes().map((n) => n.tick)).toEqual([0, 96 + 33, 192]);
      expect(looper.layers[0].notes.map((n) => n.tick)).toEqual([0, 96, 192]);
    });
  });

  describe('quantizeLayer', () => {
    it('snaps where notes start to the grid and can be undone', () => {
      const { looper, ids } = loopersWith([layerOf('Loose', 1, [note(10, 60), note(200, 62), note(BAR - 5, 64)])]);
      looper.setQuantize('1/4');
      looper.quantizeLayer(ids[0]);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [192, 62],
        [BAR - 192, 64],
      ]);
      looper.revert();
      expect(sortedNotes(looper.layers[0])[0]).toEqual([10, 60]);
    });

    it('keeps how far it moved each note, and none for a note already on the grid', () => {
      const { looper, ids } = loopersWith([layerOf('Loose', 1, [note(0, 59), note(10, 60), note(180, 62)])]);
      looper.setQuantize('1/4');
      looper.quantizeLayer(ids[0]);
      expect(looper.layers[0].notes.map((n) => [n.tick, n.late])).toEqual([
        [0, undefined],
        [0, 10],
        [192, -12],
      ]);
      expect(looper.quantized(looper.layers[0])).toBe(true);
    });

    it('snaps again from where the notes were played, not from the last grid', () => {
      const { looper, ids } = loopersWith([layerOf('Loose', 1, [note(100, 60)])]);
      looper.setQuantize('1/4');
      looper.quantizeLayer(ids[0]);
      expect(looper.layers[0].notes[0]).toMatchObject({ tick: 192, late: -92 });
      looper.setQuantize('1/8');
      looper.quantizeLayer(ids[0]);
      expect(looper.layers[0].notes[0]).toMatchObject({ tick: 96, late: 4 });
    });

    it('puts the notes back where they were played, in order, and can be undone', () => {
      const { looper, ids } = loopersWith([layerOf('Loose', 1, [note(10, 60), note(200, 62)])]);
      looper.setQuantize('1/4');
      looper.quantizeLayer(ids[0]);
      looper.unquantizeLayer(ids[0]);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [10, 60],
        [200, 62],
      ]);
      expect(looper.layers[0].notes.every((n) => !('late' in n))).toBe(true);
      expect(looper.quantized(looper.layers[0])).toBe(false);
      looper.revert();
      expect(sortedNotes(looper.layers[0])[0]).toEqual([0, 60]);
    });

    it('has nothing to put back on a track quantize never moved', () => {
      const { looper, ids } = loopersWith([layerOf('Tight', 1, [note(0, 60)])]);
      looper.unquantizeLayer(ids[0]);
      expect(looper.canRevert).toBe(false);
    });

    it('does nothing with quantize off', () => {
      const { looper, ids } = loopersWith([layerOf('Loose', 1, [note(10, 60)])]);
      looper.setQuantize('Off');
      looper.quantizeLayer(ids[0]);
      expect(looper.canRevert).toBe(false);
    });
  });

  describe('semitones, pan and reverb', () => {
    it('plays a layer its semitones up on top of its octave, drum hits staying', () => {
      const { looper, ids } = loopersWith([layerOf('Mixed', 1, [note(0, 60), hit(0, 2)], { octave: 1 })]);
      looper.shiftSemitones(ids[0], 1);
      looper.shiftSemitones(ids[0], 1);
      const [layer] = looper.layers;
      expect(looper.heard(layer, layer.notes[0]).pitch).toBe(74);
      expect(looper.heard(layer, layer.notes[1]).pitch).toBe(2);
    });

    it('keeps semitones within eleven either way', () => {
      const { looper, ids } = loopersWith([BASS]);
      for (let i = 0; i < 20; i++) looper.shiftSemitones(ids[0], -1);
      expect(looper.layers[0].semitones).toBe(-11);
    });

    it('keeps pan within the speakers and reverb within 0–1', () => {
      const { looper, ids } = loopersWith([BASS]);
      looper.setPan(ids[0], -3);
      looper.setReverb(ids[0], 2);
      expect(looper.layers[0]).toMatchObject({ pan: -1, reverb: 1 });
    });
  });

  describe('metronome level', () => {
    it('sets how loud the click is, kept within 0–1', () => {
      const looper = newLooper();
      looper.setClickLevel(1);
      const full = (looper as unknown as { click: { volume: { value: number } } }).click.volume.value;
      looper.setClickLevel(0.5);
      const half = (looper as unknown as { click: { volume: { value: number } } }).click.volume.value;
      expect(full - half).toBeCloseTo(6.02, 2);
      looper.setClickLevel(7);
      expect(looper.clickLevel).toBe(1);
    });
  });

  describe('together', () => {
    it('makes section edits on several layers undo with one revert', () => {
      const { looper, ids } = loopersWith([layerOf('A', 3, THREE_NOTES.notes), layerOf('B', 3, THREE_NOTES.notes)]);
      looper.together(() => {
        looper.deleteSection(ids[0], { from: 1, to: 2 });
        looper.deleteSection(ids[1], { from: 1, to: 2 });
      });
      expect(looper.layers.map((layer) => sortedNotes(layer))).toEqual([
        [
          [0, 60],
          [2 * BAR, 62],
        ],
        [
          [0, 60],
          [2 * BAR, 62],
        ],
      ]);
      looper.revert();
      expect(looper.layers.map((layer) => layer.notes)).toEqual([THREE_NOTES.notes, THREE_NOTES.notes]);
      expect(looper.canRevert).toBe(false);
    });

    it('reports the change', () => {
      const { looper, ids } = loopersWith([THREE_NOTES]);
      looper.together(() => looper.deleteSection(ids[0], { from: 1, to: 2 }));
      expect(onChange).toHaveBeenCalled();
    });

    it('lets a later edit record its own step again, even after the change threw', () => {
      const { looper, ids } = loopersWith([THREE_NOTES]);
      expect(() =>
        looper.together(() => {
          throw new Error('failed');
        }),
      ).toThrow('failed');
      looper.deleteSection(ids[0], { from: 1, to: 2 });
      looper.revert();
      expect(looper.layers[0].notes).toEqual(THREE_NOTES.notes);
    });
  });

  describe('copyBars', () => {
    /** Each copied bar's notes as [tick, pitch], null for a bar outside the clip. */
    const shape = (track: { bars: (LoopNote[] | null)[] }) => track.bars.map((bar) => bar && bar.map((n) => [n.tick, n.pitch]));

    it('copies each bar with its ticks counted from its bar line', () => {
      const { looper, ids } = loopersWith([TWO_BARS]);
      const [copied] = looper.copyBars(ids, { from: 0, to: 2 });
      expect(copied).toMatchObject({ id: ids[0], drums: false });
      expect(shape(copied)).toEqual([
        [
          [0, 60],
          [192, 61],
        ],
        [
          [0, 62],
          [192, 63],
        ],
      ]);
    });

    it('copies only the bars of the span, counted from the timeline', () => {
      const { looper, ids } = loopersWith([TWO_BARS]);
      const [copied] = looper.copyBars(ids, { from: 1, to: 2 });
      expect(shape(copied)).toEqual([
        [
          [0, 62],
          [192, 63],
        ],
      ]);
    });

    it('answers null for bars outside the clip', () => {
      const { looper, ids } = loopersWith([{ ...TWO_BARS, from: BAR }]);
      const [copied] = looper.copyBars(ids, { from: 0, to: 4 });
      expect(shape(copied)).toEqual([
        null,
        [
          [0, 60],
          [192, 61],
        ],
        [
          [0, 62],
          [192, 63],
        ],
        null,
      ]);
    });

    it('skips bars cut from the timeline', () => {
      const { looper, ids } = loopersWith([FOUR_BARS], { cuts: [1] });
      // timeline bars 0, 1, 2 play source bars 0, 2, 3
      const [copied] = looper.copyBars(ids, { from: 0, to: 3 });
      expect(shape(copied)).toEqual([
        [
          [0, 60],
          [192, 61],
        ],
        [
          [0, 60],
          [192, 61],
        ],
        [
          [0, 62],
          [192, 63],
        ],
      ]);
    });

    it('keeps the ids in the order given, marks drum tracks, and drops unknown ids', () => {
      const { looper, ids } = loopersWith([BASS, LEAD, KICK]);
      const copied = looper.copyBars([ids[2], 99, ids[0]], { from: 0, to: 1 });
      expect(copied.map((track) => track.id)).toEqual([ids[2], ids[0]]);
      expect(copied.map((track) => track.drums)).toEqual([true, false]);
      expect(shape(copied[0])).toEqual([[[0, 2]]]);
    });

    it('changes nothing', () => {
      const { looper, ids } = loopersWith([THREE_NOTES]);
      looper.copyBars(ids, { from: 0, to: 3 });
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
      expect(looper.layers[0].notes).toEqual(THREE_NOTES.notes);
    });
  });

  describe('paste', () => {
    type Tracks = Parameters<Looper['paste']>[0];
    /** A copied piano track: each argument is one bar's notes, or null for a bar outside the clip. */
    const trackOf = (...bars: (LoopNote[] | null)[]): Tracks[number] => ({
      id: 0,
      drums: false,
      bars,
    });

    it('overwrites the bars it lands on', () => {
      const { looper, ids } = loopersWith([THREE_NOTES]);
      looper.paste([trackOf([note(0, 70)])], ids, 1);
      const [layer] = looper.layers;
      expect(layer.bars).toBe(3);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 70],
        [2 * BAR, 62],
      ]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('clears the bar it lands on when the copied bar is silent', () => {
      const { looper, ids } = loopersWith([THREE_NOTES]);
      looper.paste([trackOf([])], ids, 1);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [2 * BAR, 62],
      ]);
    });

    it('leaves the bar a null bar lands on be', () => {
      const { looper, ids } = loopersWith([THREE_NOTES]);
      looper.paste([trackOf(null, [note(0, 70)])], ids, 0);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 70],
        [2 * BAR, 62],
      ]);
    });

    it('grows the clip at the back, and the song with it', () => {
      const { looper, ids } = loopersWith([THREE_NOTES]);
      looper.paste([trackOf([note(0, 70)])], ids, 4);
      const [layer] = looper.layers;
      expect(layer.bars).toBe(5);
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [BAR, 61],
        [2 * BAR, 62],
        [4 * BAR, 70],
      ]);
      expect(looper.songEnd).toBe(5);
    });

    it('grows the clip at the front when dropped before its start: from moves back and the notes shift', () => {
      const { looper, ids } = loopersWith([{ ...THREE_NOTES, from: 2 * BAR }]);
      looper.paste([trackOf([note(0, 70)])], ids, 1);
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ from: BAR, bars: 4 });
      expect(sortedNotes(layer)).toEqual([
        [0, 70],
        [BAR, 60],
        [2 * BAR, 61],
        [3 * BAR, 62],
      ]);
      expect(looper.songEnd).toBe(5);
    });

    it('grows a trimmed end to the last bar landed on', () => {
      const { looper, ids } = loopersWith([{ ...THREE_NOTES, end: 2 }]);
      looper.paste([trackOf([note(0, 70)])], ids, 3);
      expect(looper.layers[0]).toMatchObject({ bars: 4, end: 4 });
    });

    it('pastes several tracks onto the layers given, each in its place', () => {
      const other = layerOf('Other', 2, [note(0, 80)]);
      const { looper, ids } = loopersWith([THREE_NOTES, other]);
      looper.paste([trackOf([note(0, 70)]), trackOf([note(0, 71)])], ids, 1);
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 70],
        [2 * BAR, 62],
      ]);
      expect(sortedNotes(looper.layers[1])).toEqual([
        [0, 80],
        [BAR, 71],
      ]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("keeps a skipped track's place: the next track still goes to the next layer", () => {
      const other = layerOf('Other', 2, [note(0, 80)]);
      const { looper, ids } = loopersWith([THREE_NOTES, other]);
      looper.paste([trackOf(null), trackOf([note(0, 71)])], ids, 1);
      expect(looper.layers[0].notes).toEqual(THREE_NOTES.notes);
      expect(sortedNotes(looper.layers[1])).toEqual([
        [0, 80],
        [BAR, 71],
      ]);
    });

    it('is undone by one revert, for every track', () => {
      const other = layerOf('Other', 2, [note(0, 80)]);
      const { looper, ids } = loopersWith([THREE_NOTES, other]);
      looper.paste([trackOf([note(0, 70)]), trackOf([note(0, 71)])], ids, 1);
      looper.revert();
      expect(looper.layers.map((layer) => layer.notes)).toEqual([THREE_NOTES.notes, other.notes]);
      expect(looper.canRevert).toBe(false);
    });

    it('is heard from the very next step', () => {
      const looper = playingLooper([THREE_NOTES]);
      looper.paste([trackOf([note(0, 70)])], [looper.layers[0].id], 1);
      expect(songPitches(3)).toEqual([[60], [70], [62]]);
    });

    it.each([
      ['drum bars onto a piano track', 0, true, [[hit(0, 2)]], 0],
      ['piano bars onto a drum track', 1, false, [[note(0, 70)]], 0],
      ['a track copied wholly from outside the clip', 0, false, [null, null], 0],
      ['an unknown layer', 5, false, [[note(0, 70)]], 0],
      ['a bar before the timeline', 0, false, [[note(0, 70)]], -1],
    ])('pastes nothing for %s, and records nothing', (_name, which, drums, bars, to) => {
      const { looper, ids } = loopersWith([THREE_NOTES, KICK]);
      looper.paste([{ id: 0, drums, bars }], [ids[which]], to);
      expect(onChange).not.toHaveBeenCalled();
      expect(looper.canRevert).toBe(false);
      expect(looper.layers.map((layer) => layer.notes)).toEqual([THREE_NOTES.notes, KICK.notes]);
    });
  });

  describe('duplicate on a trimmed clip', () => {
    it("grows the end only to the last bar copied, not to the clip's whole length", () => {
      const { looper, ids } = loopersWith([{ ...FOUR_BARS, end: 2 }]);
      looper.duplicate(ids, { from: 1, to: 2 });
      const [layer] = looper.layers;
      expect(layer).toMatchObject({ bars: 4, end: 3 });
      expect(sortedNotes(layer)).toEqual([
        [0, 60],
        [192, 61],
        [BAR, 62],
        [BAR + 192, 63],
        [2 * BAR, 62],
        [2 * BAR + 192, 63],
        [3 * BAR, 62],
        [3 * BAR + 192, 63],
      ]);
      expect(looper.songEnd).toBe(3);
    });

    it('leaves the trim alone when the copy lands inside it', () => {
      const { looper, ids } = loopersWith([{ ...FOUR_BARS, end: 3 }]);
      looper.duplicate(ids, { from: 0, to: 1 });
      expect(looper.layers[0].end).toBe(3);
    });
  });

  describe('duplicate on several tracks', () => {
    const OTHER = layerOf('Other', 3, [note(0, 80), note(BAR, 81), note(2 * BAR, 82)]);

    it('copies each track to the bars after the span', () => {
      const { looper, ids } = loopersWith([THREE_NOTES, OTHER]);
      looper.duplicate(ids, { from: 0, to: 1 });
      expect(sortedNotes(looper.layers[0])).toEqual([
        [0, 60],
        [BAR, 60],
        [2 * BAR, 62],
      ]);
      expect(sortedNotes(looper.layers[1])).toEqual([
        [0, 80],
        [BAR, 80],
        [2 * BAR, 82],
      ]);
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('is undone by a single revert for every track', () => {
      const { looper, ids } = loopersWith([THREE_NOTES, OTHER]);
      looper.duplicate(ids, { from: 0, to: 1 });
      looper.revert();
      expect(looper.layers.map((layer) => layer.notes)).toEqual([THREE_NOTES.notes, OTHER.notes]);
      expect(looper.canRevert).toBe(false);
    });
  });
});
