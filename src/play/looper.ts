import * as Tone from 'tone';
import type { Key } from '../shared/types.ts';
import type { Sound } from '../clock/sounds.ts';
import { SOUND_LABELS } from '../clock/sounds.ts';
import type { SavedLayer, SavedLoops } from './loopStore.ts';
import { LOOPS_VERSION } from './loopStore.ts';
import type { Baked, LoopNote, Meter, Quantize, Swing, Take, TimeSignature } from './loops.ts';
import { bake, gridTicks, meter, nextBar, pedalled, swingDelay } from './loops.ts';

export const MIN_BPM = 40;
export const MAX_BPM = 240;
/** How many octaves a layer can be played up or down. */
export const MAX_OCTAVE = 2;
/** How many semitones a layer can be played up or down, on top of its octaves. */
export const MAX_SEMITONES = 11;
/** How much of a new track goes to the reverb, 0–1. */
export const DEFAULT_REVERB = 0.2;

export interface Layer {
  id: number;
  name: string;
  bars: number;
  playing: boolean;
  /** holds only drum hits */
  drums: boolean;
  notes: LoopNote[];
  /** silenced without stopping */
  muted: boolean;
  solo: boolean;
  /** the source tick its first pass begins at, a bar line; the clip starts here */
  from: number;
  /** the source bar its clip ends before, a trim inside its one pass; null untrimmed */
  end: number | null;
  /** played this many octaves up (positive) or down (negative), up to MAX_OCTAVE; 0 as written */
  octave: number;
  /** played this many semitones up or down as well, up to MAX_SEMITONES */
  semitones: number;
  /** 0–1, how loud it plays */
  volume: number;
  /** where it sits between the left speaker (-1) and the right (1) */
  pan: number;
  /** 0–1, how much of it goes to the reverb */
  reverb: number;
  /** the sustain pedal is down: each note rings on to the next bar line */
  pedal: boolean;
  /** what its notes play as; a drum track's hits play its pads */
  sound: Sound;
}

/** Bars from `from` up to, not including, `to`. */
export interface Span {
  from: number;
  to: number;
}

/** A layer's clip as Revert puts it back. */
type Clip = Pick<Layer, 'from' | 'end' | 'bars' | 'notes' | 'drums'>;

/** A track's bars as copied: each bar's notes, ticks from its bar line; null for a bar outside the clip. */
export interface CopiedTrack {
  id: number;
  drums: boolean;
  bars: (LoopNote[] | null)[];
}

/** What Undo and Redo put back; the start bar and region only around a delete, which moved them. */
interface Arrangement {
  signature: TimeSignature;
  cuts: number[];
  /** the layers, top to bottom */
  layers: Layer[];
  marks?: { startBar: number; region: Span | null };
  clips: Map<number, Clip>;
}

/** Counting in also covers waiting for the next bar line while loops play. */
export type Recording = 'off' | 'count-in' | 'recording';

export interface Beat {
  /** from 1 */
  bar: number;
  /** from 1 */
  beat: number;
  countIn: boolean;
  /** beats left to count down before recording, in its last bar; null otherwise */
  left: number | null;
}

/** How a note held by the sustain pedal sounds: `rings` seconds, then dying away over `fade`. */
export interface Pedal {
  rings: number;
  fade: number;
}

/**
 * Sounds and shows one loop note as `sound` at audio-context `time`. `seconds`: how long
 * the key is held, as written; with `pedal`, the note sounds on past that. `track` is
 * the id of the layer it belongs to.
 */
export type PlayNote = (
  note: LoopNote,
  sound: Sound,
  seconds: number,
  time: number,
  pedal: Pedal | undefined,
  track: number,
) => void;

/** A note the song plays, as heard: `tick` from bar 1, sounding `ticks`, on past its length when the pedal holds it. */
export interface SongNote {
  layer: Layer;
  note: LoopNote;
  tick: number;
  ticks: number;
  pedal: boolean;
}

/** Seconds a note fades over once the sustain pedal lifts: a long tail into the next bar. */
export const PEDAL_FADE = 4;

/**
 * Loop layers on Tone's transport: a tempo grid with a metronome, recording
 * live playing into a new layer of whole bars, and each layer looping in step
 * with the others. Read its fields to draw it; `onChange` fires after every change.
 *
 * Bars are counted two ways. A *timeline* bar is one as heard, from bar 1 (0
 * here). A *source* bar is one of the loops' endless repeats; cutting a bar from
 * the timeline drops one source bar, so later ones come a bar sooner.
 *
 * Each layer is a clip on the timeline, playing its bars once; copying a
 * section lays it down again right after itself. The song ends where the last
 * clip does, and Play runs once from the start bar to that end and stops, or
 * goes round: the loop region when one is set, the whole song with Repeat on.
 */
/**
 * Older saves' layers with their repeats written out: a layer that went round
 * plays its passes as copies up to its trim, or with none up to the song's end,
 * where every layer's clip ended, one that went round counting one pass.
 */
function writeOutRepeats(layers: SavedLayer[], barTicks: number): Omit<SavedLayer, 'repeat'>[] {
  const first = (layer: SavedLayer) => layer.from / barTicks;
  const pass = (layer: SavedLayer) => first(layer) + layer.bars;
  const songEnd = Math.max(
    ...layers.map((layer) => (layer.repeat ? (layer.end ?? pass(layer)) : Math.min(layer.end ?? pass(layer), pass(layer)))),
  );
  return layers.map(({ repeat, ...layer }) => {
    const bars = (layer.end ?? songEnd) - first(layer);
    if (!repeat || bars <= layer.bars) return layer;
    const passes = Math.ceil(bars / layer.bars);
    const notes = Array.from({ length: passes }, (_, k) =>
      layer.notes.map((note) => ({
        ...note,
        tick: note.tick + k * layer.bars * barTicks,
      })),
    )
      .flat()
      .filter((note) => note.tick < bars * barTicks);
    return { ...layer, bars, notes, end: null };
  });
}

/** `note` at `tick`, played `late` ticks after that; a note played on its tick keeps no `late`. */
function timed({ late: _, ...note }: LoopNote, tick: number, late: number): LoopNote {
  return late ? { ...note, tick, late } : { ...note, tick };
}

/** The name a new track gets: what it plays and its number, as in "Piano 1", "Violin 2", "Drums 3". */
const trackName = (drums: boolean, sound: Sound, id: number) => `${drums ? 'Drums' : SOUND_LABELS[sound]} ${id}`;

export class Looper {
  bpm = 90;
  signature: TimeSignature = '4/4';
  quantize: Quantize = '1/8';
  metronome = true;
  countIn = true;
  /** Play goes round the whole song instead of stopping at its end */
  repeat = false;
  /** how loud everything plays, 0–1 */
  master = 1;
  /** how loud the metronome clicks, 0–1 */
  clickLevel = 0.5;
  /** the id of the track a recording goes into; null records a new track */
  armed: number | null = null;
  /** what the keyboard plays as; a new recording plays as it too */
  keyboardSound: Sound = 'piano';
  /** the key the song is in; null for none */
  key: Key | null = null;
  /** how late the off-beat eighths are played; 50 is straight */
  swing: Swing = 50;
  recording: Recording = 'off';
  layers: Layer[] = [];
  /** source bars cut from the timeline, ascending */
  cuts: number[] = [];
  /** the timeline bar Play starts from */
  startBar = 0;
  /** timeline bars Play goes round instead of the whole song */
  region: Span | null = null;
  /** the beat last heard; null while stopped */
  beat: Beat | null = null;
  private readonly transport = Tone.getTransport();
  private readonly click = new Tone.Synth().toDestination();
  private clickId: number | undefined;
  /** tick of the bar line recording starts on */
  private recordFrom = 0;
  /**
   * Where the timeline is at transport ticks: from each anchor on, it runs
   * with the transport. Play adds one at the start; going round adds one.
   */
  private anchors = [{ tick: 0, pos: 0 }];
  private recordStartId: number | undefined;
  private stepId: number | undefined;
  /** the arrangement before each change Undo can take back */
  private history: Arrangement[] = [];
  /** the arrangement before each Undo, for Redo; a new change empties it */
  private undone: Arrangement[] = [];
  /** inside `together`: the changes count as one, already remembered */
  private grouped = false;
  private takes: Take[] = [];
  private lastId = 0;

  constructor(
    private readonly playNote: PlayNote,
    private readonly onChange: () => void,
  ) {
    this.click.oscillator.type = 'square';
    this.click.envelope.attack = 0.001;
    this.click.envelope.decay = 0.04;
    this.click.envelope.sustain = 0;
    this.click.envelope.release = 0.01;
    this.click.volume.value = this.clickDb;
    this.transport.bpm.value = this.bpm;
    this.applySignature();
  }

  private get meter(): Meter {
    return meter(this.signature, this.transport.PPQ);
  }

  get barTicks() {
    return this.meter.barTicks;
  }

  /** Ticks notes snap to; 0 when quantize is off. */
  get grid() {
    return gridTicks(this.quantize, this.transport.PPQ);
  }

  private get running() {
    return this.transport.state === 'started';
  }

  /** The transport tick being heard now. */
  private nowTick() {
    return this.transport.getTicksAtTime(Tone.immediate());
  }

  /** How long `ticks` last at the tempo. */
  seconds(ticks: number) {
    return (ticks * 60) / (this.transport.bpm.value * this.transport.PPQ);
  }

  private applySignature() {
    const [beats, unit] = this.signature.split('/').map(Number);
    this.transport.timeSignature = [beats, unit];
    if (this.clickId !== undefined) this.transport.clear(this.clickId);
    if (this.stepId !== undefined) this.transport.clear(this.stepId);
    this.clickId = this.transport.scheduleRepeat(this.onBeat, `${this.meter.beatTicks}i`, 0);
    this.stepId = this.transport.scheduleRepeat(this.onStep, `${this.step}i`, 0);
  }

  /**
   * Plays the notes due in the next 32nd from `time` on. Looking only that far
   * ahead, an edit, a mute or a stop is heard almost at once.
   */
  private onStep = (time: number) => {
    const { barTicks } = this.meter;
    const step = this.step;
    const heard = this.position(Math.round(this.transport.getTicksAtTime(time)), true);
    if (heard < 0) return;
    if (this.pastSongEnd(heard)) {
      this.transport.stop(time);
      Tone.getDraw().schedule(() => this.stopAll(), time);
      return;
    }
    const source = this.sourceBar(Math.floor(heard / barTicks));
    const into = heard % barTicks;
    for (const layer of this.layers) {
      const loopBar = this.loopBar(layer, source);
      if (!layer.playing || loopBar === null || !this.audible(layer)) continue;
      const at = loopBar * barTicks + into;
      for (const note of layer.notes) {
        if (note.tick >= at && note.tick < at + step) {
          const pedal = this.pedalled(layer, note)
            ? {
                rings: this.seconds(pedalled(note, barTicks)),
                fade: PEDAL_FADE,
              }
            : undefined;
          this.playNote(
            this.heard(layer, note),
            layer.sound,
            this.seconds(note.duration),
            time + this.seconds(note.tick - at + this.swingDelay(note.tick)),
            pedal,
            layer.id,
          );
        }
      }
    }
  };

  /** Whether the layer's sustain pedal holds `note`: drum hits it never does. */
  private pedalled(layer: Layer, note: LoopNote) {
    return layer.pedal && !note.drum;
  }

  /**
   * Every note the whole song plays, once from bar 1 to its end as Play all
   * hears it, in order: muted layers left out, and only the soloed ones when any is.
   */
  songNotes(): SongNote[] {
    const { barTicks } = this.meter;
    const notes: SongNote[] = [];
    for (let bar = 0; bar < (this.songEnd ?? 0); bar++) {
      const source = this.sourceBar(bar);
      for (const layer of this.layers) {
        const loopBar = this.loopBar(layer, source);
        if (loopBar === null || !this.audible(layer)) continue;
        const at = loopBar * barTicks;
        for (const note of layer.notes) {
          if (note.tick < at || note.tick >= at + barTicks) continue;
          const pedal = this.pedalled(layer, note);
          notes.push({
            layer,
            note: this.heard(layer, note),
            tick: bar * barTicks + note.tick - at + this.swingDelay(note.tick),
            ticks: pedal ? pedalled(note, barTicks) : note.duration,
            pedal,
          });
        }
      }
    }
    return notes.sort((a, b) => a.tick - b.tick);
  }

  /** A 32nd, in ticks: how far ahead loop notes are scheduled. */
  private get step() {
    return this.transport.PPQ / 8;
  }

  /**
   * Where on the timeline transport tick `tick` falls, in ticks from bar 1.
   * With `wrap`, a bar line past the end of the bars Play goes round goes back to their start: never
   * while counting in or recording, so a recording can run past the end.
   */
  private position(tick: number, wrap: boolean) {
    let anchor = this.anchors[0];
    for (const a of this.anchors) if (a.tick <= tick) anchor = a;
    const pos = anchor.pos + tick - anchor.tick;
    const { barTicks } = this.meter;
    const loop = this.round;
    if (!wrap || !loop || this.recording !== 'off' || pos < loop.to * barTicks || pos % barTicks) return pos;
    this.anchors = [...this.anchors.slice(-7), { tick, pos: loop.from * barTicks }];
    return loop.from * barTicks;
  }

  /** Whether loops playing with nothing to go round have reached the song's end, where Play stops; never while recording. */
  private pastSongEnd(pos: number) {
    const end = this.songEnd;
    if (this.round || end === null || this.recording !== 'off' || !this.layers.some((layer) => layer.playing)) return false;
    return pos >= end * this.meter.barTicks;
  }

  /** Starts the timeline at `pos`, in ticks from bar 1. */
  private startTransport(pos: number, time?: number) {
    void Tone.start();
    this.anchors = [{ tick: 0, pos }];
    this.transport.position = 0;
    this.transport.start(time);
  }

  /** The timeline bar source bar `source` is heard as. */
  timelineBar(source: number) {
    return source - this.cuts.filter((cut) => cut < source).length;
  }

  /** The timeline bar the song ends before; null with no layers. */
  get songEnd() {
    if (!this.layers.length) return null;
    return this.timelineBar(Math.max(...this.layers.map((l) => this.clipEnd(l))));
  }

  /** The timeline bars Play goes round: the region, or with Repeat on the whole song; null when it plays once. */
  private get round(): Span | null {
    if (this.region) return this.region;
    const end = this.songEnd;
    return this.repeat && end ? { from: 0, to: end } : null;
  }

  /** The bars Play covers: round the region, or once from the start bar to the song's end. */
  get loop(): Span | null {
    if (this.region) return this.region;
    const end = this.songEnd;
    return end !== null && end > this.startBar ? { from: this.startBar, to: end } : null;
  }

  /** The source bar heard as timeline bar `bar` (from 0). */
  sourceBar(bar: number) {
    let source = bar;
    for (const cut of this.cuts) if (cut <= source) source++;
    return source;
  }

  /** The source bar a layer's clip ends before: where it is trimmed or its one pass ends. */
  clipEnd(layer: Layer) {
    const pass = layer.from / this.meter.barTicks + layer.bars;
    return layer.end === null ? pass : Math.min(layer.end, pass);
  }

  /** Which of the layer's bars (from 0) plays in source bar `source`; null outside its clip. */
  loopBar(layer: Layer, source: number) {
    const first = layer.from / this.meter.barTicks;
    return source < first || source >= this.clipEnd(layer) ? null : source - first;
  }

  private capture(marks: boolean): Arrangement {
    const clips = new Map(
      this.layers.map((l): [number, Clip] => [
        l.id,
        {
          from: l.from,
          end: l.end,
          bars: l.bars,
          notes: l.notes,
          drums: l.drums,
        },
      ]),
    );
    return {
      signature: this.signature,
      cuts: this.cuts,
      layers: [...this.layers],
      marks: marks ? { startBar: this.startBar, region: this.region } : undefined,
      clips,
    };
  }

  /** Keeps the arrangement as it is, for Undo to come back to. */
  private remember(marks = false) {
    if (this.grouped) return;
    this.history.push(this.capture(marks));
    this.undone = [];
  }

  private put(arrangement: Arrangement) {
    if (arrangement.signature !== this.signature) {
      this.signature = arrangement.signature;
      this.applySignature();
    }
    this.cuts = arrangement.cuts;
    this.layers = [...arrangement.layers];
    if (arrangement.marks) Object.assign(this, arrangement.marks);
    for (const layer of this.layers) Object.assign(layer, arrangement.clips.get(layer.id));
    if (!this.layers.some((l) => l.id === this.armed)) this.armed = null;
    this.onChange();
  }

  /** Cuts timeline bars (from 0) out; later bars, the start bar and the region move up. */
  deleteBars(bars: number[]) {
    if (!bars.length) return;
    this.remember(true);
    const before = (bar: number) => bar - bars.filter((cut) => cut < bar).length;
    this.cuts = [...new Set([...this.cuts, ...bars.map((bar) => this.sourceBar(bar))])].sort((a, b) => a - b);
    this.startBar = before(this.startBar);
    if (this.region) {
      const region = {
        from: before(this.region.from),
        to: before(this.region.to),
      };
      this.region = region.to > region.from ? region : null;
    }
    this.onChange();
  }

  /** Moves a layer's clip by `by` timeline bars, never before bar 1. */
  moveClip(id: number, by: number) {
    const layer = this.layers.find((l) => l.id === id);
    const { barTicks } = this.meter;
    const shift = layer ? Math.max(by, -layer.from / barTicks) : 0;
    if (!layer || !shift) return;
    this.remember();
    layer.from += shift * barTicks;
    if (layer.end !== null) layer.end += shift;
    this.onChange();
  }

  /** Ends a layer's clip before timeline bar `end`, at least one bar in; null leaves it untrimmed. */
  setClipEnd(id: number, end: number | null) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    const first = layer.from / this.meter.barTicks;
    const source = end === null ? null : Math.max(first + 1, this.sourceBar(end - 1) + 1);
    if (source === layer.end) return;
    this.remember();
    layer.end = source;
    this.onChange();
  }

  /**
   * Copies these layers' timeline bars `span` to the bars right after them, over
   * whatever the layers have there; their clips grow to take the copy in. Bars cut
   * from the timeline are skipped, as when heard.
   */
  duplicate(ids: number[], span: Span) {
    this.paste(this.copyBars(ids, span), ids, span.to);
  }

  /** The bars `span` of each of these layers, in this order, to paste. */
  copyBars(ids: number[], span: Span): CopiedTrack[] {
    const { barTicks } = this.meter;
    return ids.flatMap((id) => {
      const layer = this.layers.find((l) => l.id === id);
      if (!layer) return [];
      const bars = Array.from({ length: Math.max(0, span.to - span.from) }, (_, i) => {
        const bar = this.loopBar(layer, this.sourceBar(span.from + i));
        if (bar === null) return null;
        return layer.notes
          .filter((note) => Math.floor(note.tick / barTicks) === bar)
          .map((note) => ({ ...note, tick: note.tick - bar * barTicks }));
      });
      return [{ id, drums: layer.drums, bars }];
    });
  }

  /**
   * Pastes copied tracks from timeline bar `to` on, the first onto layer
   * `ids[0]` and so on, over whatever those layers have there; a bar copied
   * from outside a clip leaves the bar it lands on be. Piano bars don't land
   * on a drum track, nor drum bars on a piano one.
   */
  paste(tracks: CopiedTrack[], ids: number[], to: number) {
    const pairs = tracks.flatMap((track, i) => {
      const layer = this.layers.find((l) => l.id === ids[i]);
      return layer && layer.drums === track.drums && track.bars.some(Boolean) ? [{ layer, track }] : [];
    });
    if (!pairs.length || to < 0) return;
    this.remember();
    for (const { layer, track } of pairs) this.lay(layer, track.bars, to);
    this.onChange();
  }

  /**
   * Lays copied bars on a layer from timeline bar `to` on, each over the bar it
   * lands on; null bars leave theirs be. Bars `left` (source bars) are left
   * silent unless something landed there. The clip grows to take the bars in,
   * including before its start, and sheds left bars at either end, never below one bar.
   */
  private lay(layer: Layer, copied: (LoopNote[] | null)[], to: number, left: number[] = []) {
    const pieces = copied.flatMap((notes, i) => (notes ? [{ at: this.sourceBar(to + i), notes }] : []));
    if (!pieces.length) return;
    const { barTicks } = this.meter;
    const barOf = (note: LoopNote) => Math.floor(note.tick / barTicks);
    const last = Math.max(...pieces.map((piece) => piece.at));
    const first = Math.min(layer.from / barTicks, ...pieces.map((piece) => piece.at));
    // the clip now starts at `first`: its notes move along by the bars it grew at the front
    const grown = layer.from / barTicks - first;
    const notes = layer.notes.map((note) => ({
      ...note,
      tick: note.tick + grown * barTicks,
    }));
    const landing = new Set(pieces.map((piece) => piece.at - first));
    const vacated = new Set(left.map((bar) => bar - first).filter((bar) => !landing.has(bar)));
    let kept = [
      ...notes.filter((note) => !landing.has(barOf(note)) && !vacated.has(barOf(note))),
      ...pieces.flatMap((piece) =>
        piece.notes.map((note) => ({
          ...note,
          tick: note.tick + (piece.at - first) * barTicks,
        })),
      ),
    ];
    let start = first;
    let bars = Math.max(layer.bars + grown, last - first + 1);
    // bars left at either end go, rather than lingering silent
    while (bars > 1 && vacated.has(bars - 1)) bars--;
    let lead = 0;
    while (lead < bars - 1 && vacated.has(lead)) lead++;
    if (lead) {
      start += lead;
      bars -= lead;
      kept = kept.map((note) => ({
        ...note,
        tick: note.tick - lead * barTicks,
      }));
    }
    layer.from = start * barTicks;
    layer.bars = bars;
    layer.notes = kept.filter((note) => note.tick >= 0 && note.tick < bars * barTicks).sort((a, b) => a.tick - b.tick);
    if (layer.end !== null) layer.end = Math.max(layer.end, last + 1);
  }

  /**
   * Moves a layer's timeline bars `span` to start at timeline bar `to`, over
   * whatever the layer has there, leaving silence where they were; with `copy`
   * they stay where they were too. The clip grows to take the section in, and
   * sheds bars left silent at either end, never below one bar.
   */
  moveSection(id: number, span: Span, to: number, copy = false) {
    const [copied] = this.copyBars([id], span);
    if (!copied || span.to <= span.from || to < 0 || to === span.from) return;
    this.remember();
    const sources = Array.from({ length: span.to - span.from }, (_, i) => this.sourceBar(span.from + i));
    this.lay(
      this.layers.find((l) => l.id === id)!,
      copied.bars,
      to,
      copy ? [] : sources,
    );
    this.onChange();
  }

  /**
   * Puts as many empty bars as `span` has right after it, on this layer only:
   * the layer's later bars come that many bars later, and the clip grows by them.
   */
  insertBars(id: number, span: Span) {
    const layer = this.layers.find((l) => l.id === id);
    const size = span.to - span.from;
    if (!layer || size < 1) return;
    this.remember();
    const { barTicks } = this.meter;
    const first = layer.from / barTicks;
    const after = this.sourceBar(span.to - 1) + 1;
    // a source bar from the gap on, heard that many timeline bars later; cut bars just move along
    const later = (source: number) =>
      this.cuts.includes(source) ? source + size : this.sourceBar(this.timelineBar(source) + size);
    const end = this.clipEnd(layer);
    layer.notes = layer.notes.map((note) => {
      const bar = first + Math.floor(note.tick / barTicks);
      return bar < after ? note : { ...note, tick: note.tick + (later(bar) - bar) * barTicks };
    });
    if (end > after) layer.bars = later(end - 1) + 1 - first;
    else layer.bars = Math.max(layer.bars, later(after) - first);
    // a trim past the gap moves with the bars before it; one right at the gap takes the gap in
    if (layer.end !== null && layer.end >= after) layer.end = layer.end > after ? later(layer.end - 1) + 1 : later(after);
    this.onChange();
  }

  /**
   * Takes timeline bars `span` out of this layer only: their notes go, and the
   * layer's later bars come that many bars sooner, so the clip shrinks by them,
   * never below one bar.
   */
  removeBars(id: number, span: Span) {
    const layer = this.layers.find((l) => l.id === id);
    const size = span.to - span.from;
    if (!layer || size < 1) return;
    this.remember();
    const { barTicks } = this.meter;
    const first = layer.from / barTicks;
    const gone = new Set(Array.from({ length: size }, (_, i) => this.sourceBar(span.from + i)));
    const after = this.sourceBar(span.to - 1) + 1;
    // a source bar past the gap, heard that many timeline bars sooner; cut bars just move along
    const sooner = (source: number) =>
      this.cuts.includes(source) ? source - size : this.sourceBar(this.timelineBar(source) - size);
    const end = this.clipEnd(layer);
    layer.notes = layer.notes.flatMap((note) => {
      const bar = first + Math.floor(note.tick / barTicks);
      if (gone.has(bar)) return [];
      return bar < after ? [note] : [{ ...note, tick: note.tick + (sooner(bar) - bar) * barTicks }];
    });
    layer.bars = Math.max(1, (end > after ? sooner(end - 1) + 1 : this.sourceBar(span.from)) - first);
    if (layer.end !== null) layer.end = layer.end > after ? sooner(layer.end - 1) + 1 : Math.min(layer.end, first + layer.bars);
    this.onChange();
  }

  /**
   * Deletes a layer's notes in timeline bars `span`, leaving those bars silent so
   * the other layers keep time. A section reaching the clip's end shortens the
   * clip to end before it instead, never below one bar.
   */
  deleteSection(id: number, span: Span) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer || span.to <= span.from) return;
    this.remember();
    const { barTicks } = this.meter;
    const first = layer.from / barTicks;
    const gone = new Set(Array.from({ length: span.to - span.from }, (_, i) => this.sourceBar(span.from + i) - first));
    layer.notes = layer.notes.filter((note) => !gone.has(Math.floor(note.tick / barTicks)));
    if (span.to >= this.timelineBar(this.clipEnd(layer))) {
      layer.bars = Math.max(1, this.sourceBar(span.from) - first);
      layer.notes = layer.notes.filter((note) => note.tick < layer.bars * barTicks);
      if (layer.end !== null) layer.end = Math.min(layer.end, first + layer.bars);
    }
    this.onChange();
  }

  get canRevert() {
    return this.history.length > 0;
  }

  get canRedo() {
    return this.undone.length > 0;
  }

  /** Makes the changes `change` makes count as one, which Revert undoes at once. */
  together(change: () => void) {
    this.remember();
    this.grouped = true;
    try {
      change();
    } finally {
      this.grouped = false;
    }
    this.onChange();
  }

  /** Moves a layer to place `index` (from 0) in the list of tracks, the others closing up around it. */
  moveLayer(id: number, index: number) {
    const from = this.layers.findIndex((l) => l.id === id);
    const to = Math.min(Math.max(0, index), this.layers.length - 1);
    if (from < 0 || from === to) return;
    this.remember();
    const layers = this.layers.filter((l) => l.id !== id);
    layers.splice(to, 0, this.layers[from]);
    this.layers = layers;
    this.onChange();
  }

  /** Undoes the last change to the tracks: a recording, an edit of notes, or a delete, move, trim, copy or paste. */
  revert() {
    const last = this.history.pop();
    if (!last) return;
    this.undone.push(this.capture(!!last.marks));
    this.put(last);
  }

  /** Makes the change the last Undo took back again. */
  redo() {
    const next = this.undone.pop();
    if (!next) return;
    this.history.push(this.capture(!!next.marks));
    this.put(next);
  }

  /** Play starts from timeline bar `bar`. */
  setStart(bar: number) {
    this.startBar = Math.max(0, bar);
    this.onChange();
  }

  /** Play goes round these timeline bars, or the whole song with null. */
  setRegion(region: Span | null) {
    this.region = region && region.to > region.from ? region : null;
    this.onChange();
  }

  private onBeat = (time: number) => {
    const { beats, beatTicks, accents } = this.meter;
    const { barTicks } = this.meter;
    const tick = Math.round(this.transport.getTicksAtTime(time));
    const heard = this.position(tick, true);
    const beat = Math.round((((heard % barTicks) + barTicks) % barTicks) / beatTicks) % beats;
    const ahead = this.recordFrom - tick;
    const countIn = this.recording === 'count-in' && ahead > 0;
    const left = countIn && ahead <= barTicks ? Math.round(ahead / beatTicks) : null;
    if (this.metronome || countIn) {
      const pitch = beat === 0 ? 'C6' : accents.includes(beat) ? 'G5' : 'C5';
      this.click.triggerAttackRelease(pitch, 0.03, time);
    }
    Tone.getDraw().schedule(() => {
      // a beat queued just before Stop all arrives after it
      if (!this.running) return;
      this.beat = {
        bar: Math.floor(heard / barTicks) + 1,
        beat: beat + 1,
        countIn,
        left,
      };
      this.onChange();
    }, time);
  };

  /** Where on the timeline is being heard now, in ticks from bar 1; null while stopped. */
  heardTick() {
    return this.running ? this.position(this.nowTick(), false) : null;
  }

  /** Seconds since the bar line being heard; 0 while stopped. */
  secondsIntoBar() {
    return this.running ? this.seconds(this.nowTick() % this.meter.barTicks) : 0;
  }

  setBpm(bpm: number) {
    this.bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm)));
    this.transport.bpm.value = this.bpm;
    this.onChange();
  }

  /** Locked while recording: the take is counted in bars of the meter it began in. */
  get signatureLocked() {
    return this.recording !== 'off';
  }

  /**
   * Changes the meter. The notes stay where they are in time and the bar lines
   * move under them: each clip grows to whole bars of the new meter, its trim
   * and the bars deleted from the song made real first.
   */
  setSignature(signature: TimeSignature) {
    if (this.signatureLocked || signature === this.signature) return;
    this.remember(true);
    const old = this.meter.barTicks;
    this.writeOutCuts();
    this.signature = signature;
    this.applySignature();
    const bar = this.meter.barTicks;
    for (const layer of this.layers) {
      const length = layer.bars * old;
      const from = Math.floor(layer.from / bar) * bar;
      const into = layer.from - from;
      layer.notes = layer.notes.map((note) => ({
        ...note,
        tick: note.tick + into,
      }));
      layer.from = from;
      layer.bars = Math.ceil((into + length) / bar);
    }
    this.startBar = Math.floor((this.startBar * old) / bar);
    this.region = null;
    this.onChange();
  }

  /**
   * Makes the song as heard the song as kept: each clip loses its bars cut from
   * the timeline and those past its trim, and nothing is cut or trimmed any more.
   */
  private writeOutCuts() {
    const { barTicks } = this.meter;
    for (const layer of this.layers) {
      const first = layer.from / barTicks;
      const end = this.clipEnd(layer);
      const start = this.timelineBar(first);
      layer.notes = layer.notes.flatMap((note) => {
        const bar = first + Math.floor(note.tick / barTicks);
        if (bar >= end || this.cuts.includes(bar)) return [];
        return [
          {
            ...note,
            tick: (this.timelineBar(bar) - start) * barTicks + (note.tick % barTicks),
          },
        ];
      });
      layer.from = start * barTicks;
      layer.bars = Math.max(1, this.timelineBar(end) - start);
      layer.end = null;
    }
    this.cuts = [];
  }

  setQuantize(quantize: Quantize) {
    this.quantize = quantize;
    this.onChange();
  }

  setMetronome(on: boolean) {
    this.metronome = on;
    this.onChange();
  }

  /** With it on, Play goes back to bar 1 at the song's end instead of stopping there. */
  setRepeat(on: boolean) {
    this.repeat = on;
    this.onChange();
  }

  /** Sets the level of everything heard: the tracks, the keyboard, the drums and the click. */
  setMaster(level: number) {
    this.master = Math.min(1, Math.max(0, level));
    Tone.getDestination().volume.value = Tone.gainToDb(this.master);
    this.onChange();
  }

  /** How loud the metronome clicks, 0–1. */
  setClickLevel(level: number) {
    this.clickLevel = Math.min(1, Math.max(0, level));
    this.click.volume.value = this.clickDb;
    this.onChange();
  }

  private get clickDb() {
    return Tone.gainToDb(this.clickLevel) - 8;
  }

  setCountIn(on: boolean) {
    this.countIn = on;
    this.onChange();
  }

  private stopTransport() {
    this.transport.stop();
  }

  /**
   * Records after a whole bar counted down when count-in is on: from the start
   * bar, or while loops play, from the bar line after next. With it off, from
   * the start bar or the next bar line. Every layer plays along.
   */
  record() {
    if (this.recording !== 'off') return;
    const { barTicks } = this.meter;
    this.takes = [];
    for (const layer of this.layers) layer.playing = true;
    if (this.running) {
      // the next bar line may be a beat away; the one after leaves a whole bar to count
      this.recordFrom = nextBar(this.transport.ticks, barTicks) + (this.countIn ? barTicks : 0);
    } else {
      this.recordFrom = this.countIn ? barTicks : 0;
      this.startTransport(this.startBar * barTicks - this.recordFrom);
    }
    if (this.recordFrom === 0) {
      this.recording = 'recording';
    } else {
      this.recording = 'count-in';
      this.recordStartId = this.transport.scheduleOnce((time) => {
        Tone.getDraw().schedule(() => {
          this.recording = 'recording';
          this.onChange();
        }, time);
      }, `${this.recordFrom}i`);
    }
    this.onChange();
  }

  /** A note started sounding; `pitch` as heard. */
  noteOn(pitch: number, velocity: number) {
    if (this.recording === 'off') return;
    this.takes.push({
      pitch,
      drum: false,
      velocity,
      start: this.nowTick(),
      end: null,
    });
  }

  /** A drum pad (from 0) was hit. */
  hit(pad: number, velocity: number) {
    if (this.recording === 'off') return;
    const start = this.nowTick();
    this.takes.push({ pitch: pad, drum: true, velocity, start, end: start });
  }

  /** A note stopped sounding: its key came up, or the pedal let it go. */
  noteOff(pitch: number) {
    if (this.recording === 'off') return;
    const take = this.takes.find((t) => !t.drum && t.pitch === pitch && t.end === null);
    if (take) take.end = this.nowTick();
  }

  /**
   * Ends the recording; during the count-in it is a cancel. What was played
   * goes into the armed track, over what it holds there, or with none armed
   * becomes a layer of whole bars, its clip one pass where it was played.
   * Either plays from now on.
   */
  done() {
    if (this.recording === 'off') return;
    const to = this.nowTick();
    const { barTicks } = this.meter;
    const baked = to > this.recordFrom ? bake(this.takes, this.recordFrom, to, barTicks, this.grid, this.transport.PPQ) : null;
    this.endRecording();
    if (baked) {
      const recorded = this.sourceBar(Math.floor(this.position(this.recordFrom, false) / barTicks));
      const armed = this.layers.find((l) => l.id === this.armed);
      this.remember();
      if (armed) this.overdub(armed, baked, recorded);
      else
        this.addLayer(baked, {
          from: recorded * barTicks,
          playing: true,
          sound: this.keyboardSound,
        });
    }
    this.onChange();
  }

  /** Adds a take's notes to a layer from source bar `at`, beside the notes it has; its clip grows to hold them. */
  private overdub(layer: Layer, { bars, notes }: Baked, at: number) {
    const { barTicks } = this.meter;
    const empty = !layer.notes.length;
    const first = empty ? at : Math.min(layer.from / barTicks, at);
    const grown = empty ? 0 : layer.from / barTicks - first;
    const moved = (list: LoopNote[], by: number) =>
      by ? list.map((note) => ({ ...note, tick: note.tick + by * barTicks })) : list;
    layer.notes = [...moved(empty ? [] : layer.notes, grown), ...moved(notes, at - first)].sort((a, b) => a.tick - b.tick);
    layer.bars = empty ? bars : Math.max(layer.bars + grown, at - first + bars);
    layer.from = first * barTicks;
    if (layer.end !== null) layer.end = empty ? null : Math.max(layer.end, at + bars);
    layer.drums = layer.notes.every((note) => note.drum);
    layer.playing = true;
  }

  /** A new empty track of one bar at the start bar, armed for the next recording; `drums` for a drum track. */
  addTrack(drums: boolean) {
    this.remember();
    const layer = this.addLayer(
      { bars: 1, notes: [] },
      {
        from: this.sourceBar(this.startBar) * this.meter.barTicks,
        sound: this.keyboardSound,
        drums,
      },
    );
    this.armed = layer.id;
    this.onChange();
  }

  /** Recording goes into track `id`; null, or the armed one again, records a new track. */
  arm(id: number | null) {
    this.armed = id === this.armed ? null : id;
    this.onChange();
  }

  /** A copy of a layer, right below it. */
  duplicateLayer(id: number) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    this.remember();
    const { id: _, name, playing, ...rest } = layer;
    const copy = this.addLayer(rest, { ...rest, name: `${name} copy` });
    this.layers = this.layers.filter((l) => l !== copy);
    this.layers.splice(this.layers.indexOf(layer) + 1, 0, copy);
    this.onChange();
  }

  /** Snaps where a layer's notes start to the quantize grid; nothing with quantize off. */
  quantizeLayer(id: number) {
    const layer = this.layers.find((l) => l.id === id);
    const grid = this.grid;
    if (!layer || !grid) return;
    const last = layer.bars * this.meter.barTicks - grid;
    const notes = layer.notes.map((note) => {
      // from where it was played, not from where an earlier quantize put it
      const played = note.tick + (note.late ?? 0);
      const tick = Math.max(0, Math.min(last, Math.round(played / grid) * grid));
      return tick === note.tick ? note : timed(note, tick, played - tick);
    });
    if (notes.every((note, i) => note === layer.notes[i])) return;
    this.remember();
    layer.notes = notes;
    this.onChange();
  }

  private endRecording() {
    this.recording = 'off';
    this.takes = [];
    if (this.recordStartId !== undefined) this.transport.clear(this.recordStartId);
    this.recordStartId = undefined;
  }

  /** A new layer, stopped and from bar 1 unless `saved` says otherwise. */
  private addLayer({ bars, notes }: Baked, saved?: Partial<Omit<Layer, 'id' | 'bars' | 'notes'>>): Layer {
    const id = ++this.lastId;
    // an empty track is what it was made as
    const drums = notes.length ? notes.every((note) => note.drum) : (saved?.drums ?? false);
    const layer: Layer = {
      id,
      name: trackName(drums, saved?.sound ?? 'piano', id),
      muted: false,
      solo: false,
      playing: false,
      from: 0,
      end: null,
      octave: 0,
      semitones: 0,
      volume: 1,
      pan: 0,
      // drums play dry until asked otherwise
      reverb: drums ? 0 : DEFAULT_REVERB,
      pedal: false,
      sound: 'piano',
      ...saved,
      bars,
      drums,
      notes,
    };
    this.layers.push(layer);
    return layer;
  }

  /** New notes or length for a layer; heard from the next bar, without restarting it. `step` makes it one Undo takes back. */
  setLoop(id: number, { bars, notes }: Baked, step = false) {
    if (step) this.remember();
    this.change(id, (layer) => {
      layer.bars = bars;
      layer.notes = notes;
    });
  }

  /** A layer's note as it sounds: moved by the layer's octave and semitones (drum hits stay). Its volume is the desk's to apply. */
  heard(layer: Layer, note: LoopNote): LoopNote {
    const pitch = note.drum ? note.pitch : note.pitch + 12 * layer.octave + layer.semitones;
    return pitch === note.pitch ? note : { ...note, pitch };
  }

  /** Plays a layer an octave lower (-1) or higher (1), no further than MAX_OCTAVE either way. */
  shiftOctave(id: number, step: -1 | 1) {
    this.change(id, (layer) => (layer.octave = Math.max(-MAX_OCTAVE, Math.min(MAX_OCTAVE, layer.octave + step))));
  }

  /** Plays a layer a semitone lower (-1) or higher (1), no further than MAX_SEMITONES either way. */
  shiftSemitones(id: number, step: -1 | 1) {
    this.change(id, (layer) => (layer.semitones = Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, layer.semitones + step))));
  }

  /** Where a layer sits between the left speaker (-1) and the right (1). */
  setPan(id: number, pan: number) {
    this.change(id, (layer) => (layer.pan = Math.max(-1, Math.min(1, pan))));
  }

  /** How much of a layer goes to the reverb, 0–1. */
  setReverb(id: number, amount: number) {
    this.change(id, (layer) => (layer.reverb = Math.max(0, Math.min(1, amount))));
  }

  /** How loud a layer plays, 0–1. */
  setVolume(id: number, volume: number) {
    this.change(id, (layer) => (layer.volume = Math.max(0, Math.min(1, volume))));
  }

  togglePedal(id: number) {
    this.change(id, (layer) => (layer.pedal = !layer.pedal));
  }

  /** Sounds a layer's note now, as the piano roll places it; heard even on a muted layer. */
  preview(layer: Layer, note: LoopNote) {
    this.playNote(this.heard(layer, note), layer.sound, this.seconds(note.duration), Tone.immediate(), undefined, layer.id);
  }

  /** What a layer's notes play as. */
  setSound(id: number, sound: Sound) {
    this.change(id, (layer) => {
      // a track still named for its sound is named for the new one; a name the user gave stays
      if (layer.name === trackName(layer.drums, layer.sound, layer.id)) layer.name = trackName(layer.drums, sound, layer.id);
      layer.sound = sound;
    });
  }

  /** What the keyboard plays as, and so what a new recording does. */
  setKeyboardSound(sound: Sound) {
    this.keyboardSound = sound;
    this.onChange();
  }

  /** Heard: not muted, and soloed when any layer is. */
  audible(layer: Layer) {
    return !layer.muted && (layer.solo || !this.layers.some((l) => l.solo));
  }

  toggleMute(id: number) {
    this.change(id, (layer) => (layer.muted = !layer.muted));
  }

  toggleSolo(id: number) {
    this.change(id, (layer) => (layer.solo = !layer.solo));
  }

  private change(id: number, apply: (layer: Layer) => void) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    apply(layer);
    this.onChange();
  }

  /** How late the off-beat eighths are played, in Play and in exports; the notes stay where they are written. */
  setSwing(swing: Swing) {
    this.swing = swing;
    this.onChange();
  }

  /** How many ticks late a note written at `tick` of its track is heard, for the swing. A bar is whole beats, so its place in the bar is its place in the song. */
  private swingDelay(tick: number) {
    return swingDelay(tick, this.transport.PPQ, this.swing, this.signature);
  }

  /** Whether quantize has moved any of a layer's notes from where it was played. */
  quantized(layer: Layer) {
    return layer.notes.some((note) => note.late);
  }

  /** Puts a layer's notes back where they were played, undoing what quantize did to them. */
  unquantizeLayer(id: number) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer || !this.quantized(layer)) return;
    const last = layer.bars * this.meter.barTicks - 1;
    this.remember();
    layer.notes = layer.notes
      .map((note) => (note.late ? timed(note, Math.max(0, Math.min(last, note.tick + note.late)), 0) : note))
      .sort((a, b) => a.tick - b.tick);
    this.onChange();
  }

  /** The key the song is in, for the editors and the keyboard to show its scale; null for none. It changes no note. */
  setKey(key: Key | null) {
    this.key = key;
    this.onChange();
  }

  /** What to keep across reloads. */
  snapshot(): SavedLoops {
    return {
      version: LOOPS_VERSION,
      bpm: this.bpm,
      signature: this.signature,
      quantize: this.quantize,
      cuts: this.cuts,
      startBar: this.startBar,
      region: this.region,
      keyboardSound: this.keyboardSound,
      key: this.key,
      swing: this.swing,
      layers: this.layers.map(({ id: _, playing, ...layer }) => layer),
    };
  }

  /** Puts back what `snapshot` kept, every layer stopped; an older save's repeats are written out as copies. */
  restore({ bpm, signature, quantize, cuts, startBar, region, keyboardSound, key, swing, layers }: SavedLoops) {
    this.layers = [];
    this.keyboardSound = keyboardSound;
    this.key = key;
    this.swing = swing;
    this.cuts = cuts;
    this.startBar = startBar;
    this.region = region;
    this.history = [];
    this.undone = [];
    this.armed = null;
    this.bpm = bpm;
    this.transport.bpm.value = bpm;
    this.signature = signature;
    this.applySignature();
    this.quantize = quantize;
    for (const { bars, notes, ...saved } of writeOutRepeats(layers, this.meter.barTicks)) this.addLayer({ bars, notes }, saved);
    this.onChange();
  }

  /** Every layer, from the start bar (the region's start when there is one). */
  playAll() {
    if (!this.layers.length) return;
    this.stopTransport();
    for (const layer of this.layers) layer.playing = true;
    this.startTransport((this.region?.from ?? this.startBar) * this.meter.barTicks);
    this.onChange();
  }

  /** Stops every layer, the metronome and any recording. */
  stopAll() {
    this.endRecording();
    this.stopTransport();
    for (const layer of this.layers) layer.playing = false;
    this.beat = null;
    this.onChange();
  }

  renameLayer(id: number, name: string) {
    const layer = this.layers.find((l) => l.id === id);
    const trimmed = name.trim();
    if (!layer || !trimmed) return;
    layer.name = trimmed;
    this.onChange();
  }

  deleteLayer(id: number) {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer) return;
    this.remember();
    if (this.armed === id) this.armed = null;
    this.layers = this.layers.filter((l) => l !== layer);
    this.onChange();
  }

  dispose() {
    this.endRecording();
    this.transport.stop();
    this.transport.cancel(0);
    this.click.dispose();
    // the other pages play through the same output
    Tone.getDestination().volume.value = 0;
  }
}
