import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { Icon } from '../Icon.tsx';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isTyping } from './DrumPanel.tsx';
import { DrumGrid } from './DrumGrid.tsx';
import { PAD_COUNT } from './drumKits.ts';
import type { Instruments } from '../clock/instruments.ts';
import {
  LayerArm,
  LayerMute,
  LayerName,
  LayerSolo,
  LayerSound,
  LayerVolume,
  layerClass,
  trackColor,
} from './LoopBar.tsx';
import type { CopiedTrack, Layer, Looper, Span } from './looper.ts';
import { MAX_OCTAVE, MAX_SEMITONES } from './looper.ts';
import { barSteps } from './loopEdit.ts';
import { PianoRoll } from './PianoRoll.tsx';
import type { StarterBeat } from './starterBeats.ts';
import { beatLoop, STARTER_BEATS } from './starterBeats.ts';

/** How many bars can be shown at once, zoomed in to out; scroll for the rest, and the view follows the playhead. */
const ZOOMS = [4, 8, 16, 32, 64];
/**
 * The bars a lane or the ruler draws: one more than are shown, as the view may begin
 * part of the way into its first bar, the last then showing in part too.
 */
const Page = createContext(17);
/** Empty bars the view reaches past the song's end, to drag sections and clips into. */
const ROOM_BARS = 4;
/** Fewest pitch rows a lane is drawn with, so a loop of one note is not a full-height bar. */
const MIN_ROWS = 12;

/** Bars `from` on, `size` of them. */
const run = (from: number, size: number) => Array.from({ length: size }, (_, i) => from + i);

/**
 * One lane: the layer's clip, framed and named once for each pass of it in view, and its notes
 * as a little piano roll, bar by bar as each bar in view plays it, from bar `start`.
 */
function Lane({ looper, layer, start }: { looper: Looper; layer: Layer; start: number }) {
  const PAGE_BARS = useContext(Page);
  const { barTicks } = looper;
  // an empty track is drawn around middle C
  const pitches = layer.notes.length ? layer.notes.map((note) => note.pitch) : [60];
  const top = layer.drums ? PAD_COUNT - 1 : Math.max(...pitches);
  const rows = layer.drums ? PAD_COUNT : Math.max(MIN_ROWS, top - Math.min(...pitches) + 1);
  /** the bar of the loop each bar in view plays; null where the clip is not */
  const loopBars = run(start, PAGE_BARS).map((bar) => looper.loopBar(layer, looper.sourceBar(bar)));
  /** each pass in view: the bar in view it begins at, and how many bars of it follow */
  const passes: { at: number; size: number }[] = [];
  loopBars.forEach((loopBar, i) => {
    if (loopBar === null) return;
    const last = passes[passes.length - 1];
    if (last && last.at + last.size === i && loopBar !== 0) last.size++;
    else passes.push({ at: i, size: 1 });
  });
  return (
    <div className="lane" aria-hidden="true">
      {passes.map(({ at, size }) => (
        <div
          key={at}
          className="clip"
          style={{
            left: `${(at / PAGE_BARS) * 100}%`,
            width: `${(size / PAGE_BARS) * 100}%`,
          }}
        >
          <span className="clip-name">{layer.name}</span>
        </div>
      ))}
      <svg className="lane-notes" viewBox={`0 0 ${PAGE_BARS * barTicks} ${rows}`} preserveAspectRatio="none">
        {loopBars.map((loopBar, i) =>
          loopBar === null
            ? null
            : layer.notes.map((note, n) =>
                Math.floor(note.tick / barTicks) === loopBar ? (
                  <rect
                    key={`${i}.${n}`}
                    className="note"
                    x={(i - loopBar) * barTicks + note.tick}
                    y={top - note.pitch + (layer.drums ? 0.2 : 0)}
                    // a drum hit has no length; it is drawn as a 32nd
                    width={layer.drums ? barTicks / 32 : Math.max(note.duration, barTicks / 64)}
                    height={layer.drums ? 0.6 : 1}
                  />
                ) : null,
              ),
        )}
      </svg>
    </div>
  );
}

/** How far a press may wander and still be a click, px. */
const CLICK_SLOP = 4;
/** How close to a clip's end a press trims it rather than moving it, px. */
const EDGE = 8;

interface ClipDrag {
  /** the whole clip, its end, the selected section, or a ⇧-drawn box selecting bars */
  mode: 'move' | 'trim' | 'section' | 'box';
  x: number;
  y: number;
  /** the bar pressed */
  at: number;
  /** ⌥ is held: a dragged section is copied, not moved */
  copy: boolean;
  /** bars moved, or the bar the clip would end before */
  bars: number;
  moved: boolean;
}

/** The keys held at a click. */
type Keys = { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean };

/** The span from the first to the last of `bars`; null with none. */
const spanOf = (bars: number[]): Span | null => (bars.length ? { from: Math.min(...bars), to: Math.max(...bars) + 1 } : null);

/**
 * The bars selected after a click on `bar`: with ⇧ the run from the first bar
 * selected to it, with ⌘ or Ctrl that bar added or dropped, otherwise that bar
 * alone, or none when it was the only one.
 */
function pick(bars: number[], bar: number, keys: Keys) {
  if (keys.shiftKey && bars.length) {
    const [from] = bars;
    const step = bar < from ? -1 : 1;
    return Array.from({ length: Math.abs(bar - from) + 1 }, (_, i) => from + i * step);
  }
  if (keys.metaKey || keys.ctrlKey) return bars.includes(bar) ? bars.filter((b) => b !== bar) : [...bars, bar];
  return bars.length === 1 && bars[0] === bar ? [] : [bar];
}

/** Bars from the view's right edge within which the section menu lines up with the section's end instead. */
const MENU_ROOM = 5;

/**
 * Where the section menu sits: above the section, from its first bar in view
 * (the view of `PAGE_BARS` bars starting at bar `start`, which may be part of
 * the way into a bar), or near the right edge ending with its last; never over
 * the bars next to it, which a ⇧-click may add.
 */
function menuPlace(bars: number[], start: number, PAGE_BARS: number): CSSProperties {
  const first = Math.max(0, Math.min(...bars) - start);
  if (first < PAGE_BARS - MENU_ROOM) return { left: `${(first / PAGE_BARS) * 100}%` };
  const last = Math.max(...bars) - start + 1;
  return { right: `${((PAGE_BARS - last) / PAGE_BARS) * 100}%` };
}

/** A dragged section: how many bars along it would land, and whether ⌥ copies it. */
interface SectionDrag {
  bars: number;
  copy: boolean;
}

/**
 * A track's lane as one control: click a bar of its clip to select it (⇧ for a
 * run of bars, also onto other tracks; ⌘ to add one; ⇧-drag for a box of bars over
 * tracks), drag the selected section
 * to move it (⌥ to copy it), click empty space to start Play there, drag the
 * clip to move it, drag its end to trim it. The section menu comes in as `menu`.
 */
function LaneControl({
  looper,
  layer,
  start,
  editing,
  selecting,
  section,
  sectionDrag,
  menu,
  onClickBar,
  onSectionDrag,
  onDropSection,
  onBox,
  onEdit,
}: {
  looper: Looper;
  layer: Layer;
  /** the first bar drawn */
  start: number;
  editing: boolean;
  /** Select is on: a press selects as with ⇧ held, for a touch screen that has no ⇧ */
  selecting: boolean;
  /** the selected timeline bars of this track's clip */
  section: number[];
  /** the selected section being dragged, on this track and the others selected with it */
  sectionDrag: SectionDrag | null;
  /** the section menu, over this track's lane; null on the other tracks of a selection */
  menu: ReactNode;
  /** a click on timeline bar `bar`, in this track's clip or not */
  onClickBar: (bar: number, keys: Keys, inClip: boolean) => void;
  /** the selected section is dragged this far, or let go of with null */
  onSectionDrag: (drag: SectionDrag | null) => void;
  /** the dragged section is dropped */
  onDropSection: () => void;
  /** a box is drawn from bar `from` at height `fromY` to bar `to` at height `toY`, px on the page */
  onBox: (from: number, fromY: number, to: number, toY: number) => void;
  onEdit: () => void;
}) {
  const PAGE_BARS = useContext(Page);
  const [drag, setDrag] = useState<ClipDrag | null>(null);
  const clipEnd = looper.timelineBar(looper.clipEnd(layer));
  const barAt = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { box, bar: ((e.clientX - box.left) / box.width) * PAGE_BARS };
  };
  const span = section.length ? { from: Math.min(...section), to: Math.max(...section) + 1 } : null;
  const size = span ? span.to - span.from : 0;
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    const { box, bar } = barAt(e);
    const edge = box.left + ((clipEnd - start) / PAGE_BARS) * box.width;
    const at = start + Math.floor(bar);
    const mode =
      e.shiftKey || selecting
      ? 'box'
      : Math.abs(e.clientX - edge) <= EDGE
        ? 'trim'
        : span && at >= span.from && at < span.to
          ? 'section'
          : 'move';
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      mode,
      x: e.clientX,
      y: e.clientY,
      at,
      bars: mode === 'trim' ? clipEnd : 0,
      moved: false,
      copy: e.altKey,
    });
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    const { box, bar } = barAt(e);
    const moved = drag.moved || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > CLICK_SLOP;
    if (drag.mode === 'box') {
      if (moved) onBox(drag.at, drag.y, Math.max(0, start + Math.floor(bar)), e.clientY);
      if (moved !== drag.moved) setDrag({ ...drag, moved });
      return;
    }
    const by = Math.round(((e.clientX - drag.x) / box.width) * PAGE_BARS);
    const bars = drag.mode === 'trim' ? Math.max(1, Math.round(bar) + start) : by;
    if (moved !== drag.moved || bars !== drag.bars || e.altKey !== drag.copy) {
      setDrag({ ...drag, moved, bars, copy: e.altKey });
      if (moved && drag.mode === 'section') onSectionDrag({ bars, copy: e.altKey });
    }
  };
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    if (!drag) return;
    setDrag(null);
    if (drag.moved && drag.mode === 'section') return onDropSection();
    if (drag.moved && drag.mode === 'box') return;
    if (drag.moved) {
      if (drag.mode === 'move') looper.moveClip(layer.id, drag.bars);
      else looper.setClipEnd(layer.id, drag.bars);
      return;
    }
    const bar = start + Math.floor(barAt(e).bar);
    const keys = { shiftKey: e.shiftKey || selecting, metaKey: e.metaKey, ctrlKey: e.ctrlKey };
    onClickBar(bar, keys, looper.loopBar(layer, looper.sourceBar(bar)) !== null);
  };
  const cancel = () => {
    if (drag?.mode === 'section') onSectionDrag(null);
    setDrag(null);
  };
  const shift = drag?.moved && drag.mode === 'move' ? drag.bars : 0;
  const inView = (bar: number) => bar >= start && bar < start + PAGE_BARS;
  const at = (bar: number) => `${((bar - start) / PAGE_BARS) * 100}%`;
  const shown = section.filter(inView);
  const dragging = sectionDrag && span ? { ...sectionDrag, span } : null;
  // where a dragged section would land
  const landing = dragging ? Array.from({ length: size }, (_, i) => dragging.span.from + dragging.bars + i).filter(inView) : [];
  // the view, in %, cut to the dragged section, so its notes can follow the pointer
  const viewPart = (bar: number) => Math.min(100, Math.max(0, ((bar - start) / PAGE_BARS) * 100));
  return (
    <div className="lane-cell">
      <div className="lane-window">
        <button
          type="button"
          className={drag?.moved ? 'lane-button dragging' : 'lane-button'}
          aria-label={`Edit ${layer.name}`}
          aria-pressed={editing}
          // pointer presses are handled above; this is the keyboard's Enter or Space
          onClick={(e) => e.detail === 0 && onEdit()}
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={cancel}
        >
          <div className="lane-shift" style={{ transform: `translateX(${(shift / PAGE_BARS) * 100}%)` }}>
            <Lane looper={looper} layer={layer} start={start} />
          </div>
          {shown.map((bar) => (
            <div
              key={bar}
              className={dragging && !dragging.copy ? 'section-bar leaving' : 'section-bar'}
              style={{ left: at(bar) }}
            />
          ))}
          {dragging && (
            <div
              className="section-ghost"
              style={{
                clipPath: `inset(0 ${100 - viewPart(dragging.span.to)}% 0 ${viewPart(dragging.span.from)}%)`,
                transform: `translateX(${(dragging.bars / PAGE_BARS) * 100}%)`,
              }}
            >
              <Lane looper={looper} layer={layer} start={start} />
            </div>
          )}
          {landing.map((bar) => (
            <div key={bar} className="section-bar landing" style={{ left: at(bar) }} />
          ))}
          {drag?.moved && drag.mode === 'trim' && <div className="trim-mark" style={{ left: at(drag.bars) }} />}
        </button>
      </div>
      {!sectionDrag && menu}
    </div>
  );
}

/**
 * Where the transport is, moved every frame rather than on React's beat-by-beat
 * renders. `at` places a tick across the area, 0–1; null hides it.
 */
export function Playhead({ looper, at }: { looper: Looper; at: (tick: number) => number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const place = useRef(at);
  place.current = at;
  useEffect(() => {
    let frame = 0;
    const move = () => {
      const tick = looper.heardTick();
      const x = tick === null ? null : place.current(tick);
      const el = ref.current;
      if (el) {
        el.hidden = x === null;
        if (x !== null) el.style.left = `${x * 100}%`;
      }
      frame = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(frame);
  }, [looper]);
  return <div ref={ref} className="playhead" hidden />;
}

/** A shift signed, with its unit: +8 is an octave up, +3 st three semitones. */
const signed = (value: number, unit = '') => (value ? `${value < 0 ? '−' : '+'}${Math.abs(value)}${unit}` : '0');
const octaveLabel = (octave: number) => signed(8 * octave);

/** A value stepped down and up by − and +, shown between them. */
function Stepper({
  label,
  shown,
  value,
  limit,
  onStep,
}: {
  /** what is stepped, as in "Octave" */
  label: string;
  shown: string;
  value: number;
  /** how far it goes either way */
  limit: number;
  onStep: (step: -1 | 1) => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <span>{label}</span>
      <button type="button" aria-label={`${label} down`} disabled={value === -limit} onClick={() => onStep(-1)}>
        −
      </button>
      <output className={value ? 'shifted' : undefined}>{shown}</output>
      <button type="button" aria-label={`${label} up`} disabled={value === limit} onClick={() => onStep(1)}>
        +
      </button>
    </div>
  );
}

/**
 * What else a track can do, tucked in a popup behind one button: sustain, octave and
 * transpose for a piano track, then quantize, duplicate and delete. The button names
 * whichever of the first three are on, or shows three dots when none is.
 */
function TrackOptions({ looper, layer }: { looper: Looper; layer: Layer }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<CSSProperties>();
  const id = `track-options-${layer.id}`;
  const on = [
    layer.pedal && 'Sus',
    layer.octave && octaveLabel(layer.octave),
    layer.semitones && signed(layer.semitones, 'st'),
  ].filter(Boolean);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={['track-options', on.length > 0 && 'on'].filter(Boolean).join(' ')}
        popoverTarget={id}
        aria-label={`${layer.name} options`}
        data-tip="More for this track: sustain, octave, transpose, quantize, duplicate, delete"
      >
        {on.length ? on.join(' ') : <Icon name="more" />}
      </button>
      <div
        id={id}
        popover="auto"
        className="track-options-menu"
        style={place}
        onToggle={(e) => {
          if (e.newState !== 'open' || !anchor.current) return;
          const { bottom, left } = anchor.current.getBoundingClientRect();
          setPlace({ top: bottom + 4, left });
        }}
      >
        {!layer.drums && (
          <>
            <button
              type="button"
              className="toggle"
              aria-pressed={layer.pedal}
              data-tip="Sustain: every note rings on to the end of its bar, an effect on top of the pedal you recorded"
              onClick={() => looper.togglePedal(layer.id)}
            >
              Sustain
            </button>
            <Stepper
              label="Octave"
              shown={octaveLabel(layer.octave)}
              value={layer.octave}
              limit={MAX_OCTAVE}
              onStep={(step) => looper.shiftOctave(layer.id, step)}
            />
            <Stepper
              label="Transpose"
              shown={signed(layer.semitones)}
              value={layer.semitones}
              limit={MAX_SEMITONES}
              onStep={(step) => looper.shiftSemitones(layer.id, step)}
            />
          </>
        )}
        <button
          type="button"
          disabled={!looper.grid}
          data-tip={
            looper.grid
              ? `Move every note's start onto the ${looper.quantize} grid, from where you played it. Original timing puts it back`
              : 'Choose a Quantize grid in the toolbar first'
          }
          onClick={() => looper.quantizeLayer(layer.id)}
        >
          Quantize{looper.grid ? ` to ${looper.quantize}` : ''}
        </button>
        <button
          type="button"
          disabled={!looper.quantized(layer)}
          data-tip={
            looper.quantized(layer)
              ? 'Put every note back where you played it, undoing Quantize'
              : 'Nothing to put back: no note of this track was moved by Quantize'
          }
          onClick={() => looper.unquantizeLayer(layer.id)}
        >
          Original timing
        </button>
        <button type="button" data-tip="A copy of this track right below it" onClick={() => looper.duplicateLayer(layer.id)}>
          Duplicate
        </button>
        <button
          type="button"
          className="danger"
          data-tip="Delete this track (Undo brings it back)"
          onClick={() => looper.deleteLayer(layer.id)}
        >
          Delete
        </button>
      </div>
    </>
  );
}

/**
 * The loop layers as tracks: a header each, its notes along a bar ruler, and a
 * playhead. Click a lane to edit its notes; click bar numbers (⇧ or ⌘ for more
 * than one) to delete those bars from the timeline.
 */
export function TrackView({
  looper,
  instruments,
  pads,
  editing,
  onEditing: setEditing,
}: {
  looper: Looper;
  instruments: Instruments;
  pads: string[];
  /** the track whose notes are open in the note editor, or null */
  editing: number | null;
  onEditing: (id: number | null) => void;
}) {
  const { barTicks, beat, layers } = looper;
  /** the bars selected on the lanes, on every track from `anchor`, where the selection began, to `to` */
  const [section, setSection] = useState<{
    anchor: number;
    to: number;
    bars: number[];
  } | null>(null);
  const [sectionDrag, setSectionDrag] = useState<SectionDrag | null>(null);
  /** Select is on: presses on the lanes select bars as with ⇧ held */
  const [selecting, setSelecting] = useState(false);
  /** the bars last copied, to paste */
  const [clipboard, setClipboard] = useState<CopiedTrack[] | null>(null);
  /** a track being dragged up or down by its grip: from where, how far, and the other rows' middles then */
  const [lift, setLift] = useState<{
    id: number;
    y: number;
    dy: number;
    height: number;
    center: number;
    mids: number[];
  } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  /** timeline bars, from 0 */
  const [selected, setSelected] = useState<number[]>([]);
  const edited = layers.find((layer) => layer.id === editing);
  /** where the view begins, in bars: scrolling is smooth, so it may be part of the way into one */
  const [scroll, setScroll] = useState(0);
  /** the bars shown at once */
  const [shown, setShown] = useState(16);
  const zoom = ZOOMS.indexOf(shown);
  /** the first bar drawn, and how many are: the last shows in part when the first does */
  const start = Math.floor(scroll);
  const PAGE_BARS = shown + 1;
  /** a press on the ruler: the bar pressed, and whether it has become a drag over bars */
  const rulerDrag = useRef<{ from: number; moved: boolean } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const tracks = useRef<HTMLElement>(null);
  // a sideways swipe, or ⇧ and the wheel, scrolls through the bars; taking the swipe keeps macOS from going back a page,
  // which needs a listener that isn't passive, as React's onWheel is
  useEffect(() => {
    const el = tracks.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!by) return;
      e.preventDefault();
      if (scroller.current) scroller.current.scrollLeft += by;
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const { startBar, region, songEnd } = looper;
  // the bars there are to scroll through: the song and some room past it, or more while the playhead is out there
  const heard = beat && !beat.countIn ? beat.bar - 1 : null;
  const total = Math.max(shown, (songEnd ?? 0) + ROOM_BARS, (heard ?? 0) + 1, Math.ceil(scroll) + shown);
  // the playhead leaving the view turns it to the next page of bars
  useEffect(() => {
    if (heard !== null && (heard < start || heard >= scroll + shown)) setScroll(heard - (heard % shown));
  }, [heard, start, scroll, shown]);
  // the scrollbar shows where the view is when the playhead or a zoom turned it, leaving it be mid-scroll (it is
  // within a pixel then); before the browser paints, or a shorter scrollbar clamps first and its scroll event
  // turns the view to the wrong bars
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const left = (scroll / total) * el.scrollWidth;
    if (Math.abs(el.scrollLeft - left) > 1) el.scrollLeft = left;
  }, [scroll, total, shown]);
  const from = scroll * barTicks;
  const span = shown * barTicks;
  /** The bar of the ruler under the pointer; null off its ends. */
  const rulerBar = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const bar = Math.floor(((e.clientX - box.left) / box.width) * PAGE_BARS);
    return bar >= 0 && bar < PAGE_BARS ? start + bar : null;
  };
  const select = (bar: number, keys: Keys) => {
    setSection(null);
    setSelected(pick(selected, bar, keys));
  };
  const deleteSelected = () => {
    looper.deleteBars(selected);
    setSelected([]);
  };
  /** A new empty track, open in the note editor: its notes can be clicked in as well as recorded. */
  const addTrack = (drums: boolean) => {
    looper.addTrack(drums);
    setEditing(looper.armed);
  };
  /**
   * Starts the song from a drum beat: a drum track holding it, at its tempo in 4/4, going round
   * at once to play over. Record then makes a new track beside it. One Undo takes the track back.
   */
  const startWith = (beat: StarterBeat) => {
    looper.setSignature('4/4');
    looper.setBpm(beat.bpm);
    looper.together(() => {
      looper.addTrack(true);
      const id = looper.armed!;
      looper.setLoop(id, beatLoop(beat, looper.barTicks / barSteps('4/4'), pads));
      looper.renameLayer(id, `${beat.name} beat`);
      looper.arm(null);
    });
    looper.setRepeat(true);
    looper.playAll();
  };
  const first = Math.min(...selected);
  // the selected bars as one span, to go round
  const picked = selected.length ? { from: first, to: Math.max(...selected) + 1 } : null;
  const looping = !!region && !!picked && region.from === picked.from && region.to === picked.to;

  const place = (id: number) => layers.findIndex((layer) => layer.id === id);
  const ends = section ? [place(section.anchor), place(section.to)] : [];
  // the tracks the lane selection covers, top to bottom
  const boxed = ends.length && !ends.includes(-1) ? layers.slice(Math.min(...ends), Math.max(...ends) + 1) : [];
  const boxSpan = spanOf(section?.bars ?? []);
  // a track's selected bars: those its clip has
  const barsOf = (layer: Layer) =>
    boxed.includes(layer) && section ? section.bars.filter((bar) => looper.loopBar(layer, looper.sourceBar(bar)) !== null) : [];
  // each selected track's own section
  const spans = boxed.flatMap((layer) => {
    const span = spanOf(barsOf(layer));
    return span ? [{ id: layer.id, span }] : [];
  });
  const setBars = (bars: number[]) => setSection(section && bars.length ? { ...section, bars } : null);
  // one change to every selected track's section, which Revert undoes at once
  const each = (change: (id: number, span: Span) => void) =>
    looper.together(() => spans.forEach(({ id, span }) => change(id, span)));
  const clickBar = (id: number, bar: number, keys: Keys, inClip: boolean) => {
    setSelected([]);
    // ⇧ stretches the selection to this bar on this track, over the tracks between
    if (section && keys.shiftKey)
      return setSection({
        ...section,
        to: id,
        bars: pick(section.bars, bar, keys),
      });
    if (!inClip) {
      setSection(null);
      return looper.setStart(bar);
    }
    const alone = section && section.anchor === id && section.to === id;
    const bars = pick(alone ? section.bars : [], bar, keys);
    setSection(bars.length ? { anchor: id, to: id, bars } : null);
  };
  // the track at height `y` on the page, the first or last beyond the list
  const trackAt = (y: number) => {
    const rows = [...(list.current?.children ?? [])];
    const i = rows.findIndex((row) => y < row.getBoundingClientRect().bottom);
    return layers[i < 0 ? layers.length - 1 : i];
  };
  const drawBox = (from: number, fromY: number, to: number, toY: number) => {
    const anchor = trackAt(fromY);
    const last = trackAt(toY);
    if (!anchor || !last) return;
    setSelected([]);
    setSection({
      anchor: anchor.id,
      to: last.id,
      bars: run(Math.min(from, to), Math.abs(to - from) + 1),
    });
  };
  const dragSection = (drag: SectionDrag | null) => {
    // never before bar 1
    const first = Math.min(...spans.map(({ span }) => span.from));
    setSectionDrag(drag && spans.length ? { ...drag, bars: Math.max(drag.bars, -first) } : null);
  };
  const dropSection = () => {
    setSectionDrag(null);
    if (!sectionDrag?.bars || !section) return;
    const { bars, copy } = sectionDrag;
    each((id, span) => looper.moveSection(id, span, span.from + bars, copy));
    // the section lands where it was dropped and stays selected there
    setBars(section.bars.map((bar) => bar + bars));
  };
  /** Copies the lanes' selected bars, or with none the ruler's on every track; false with nothing selected. */
  const copy = () => {
    const tracks =
      boxSpan && boxed.length
        ? looper.copyBars(
            boxed.map((layer) => layer.id),
            boxSpan,
          )
        : picked
          ? looper.copyBars(
              layers.map((layer) => layer.id),
              picked,
            )
          : [];
    if (!tracks.length) return false;
    setClipboard(tracks);
    return true;
  };
  /**
   * Pastes from the first selected bar: on the lanes from the selection's top
   * track down, on the ruler back onto the tracks copied; false with nothing to paste or nowhere to.
   */
  const paste = () => {
    const size = clipboard?.[0]?.bars.length ?? 0;
    if (!clipboard || !size) return false;
    if (boxSpan && boxed.length) {
      const top = place(boxed[0].id);
      const ids = layers.slice(top, top + clipboard.length).map((layer) => layer.id);
      looper.paste(clipboard, ids, boxSpan.from);
      setSection({
        anchor: ids[0],
        to: ids[ids.length - 1],
        bars: run(boxSpan.from, size),
      });
    } else if (picked) {
      looper.paste(
        clipboard,
        clipboard.map((track) => track.id),
        picked.from,
      );
      setSelected(run(picked.from, size));
    } else return false;
    return true;
  };
  // ⌘C, ⌘V, ⌘Z and ⇧⌘Z, or Ctrl; not while typing, nor copying with nothing selected, so text still copies;
  // the sheet and the note editor take the keys themselves while they have the focus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      const ownUndo = e.target instanceof Element && e.target.closest('#sheet-panel, .piano-roll');
      if (key === 'z' && !ownUndo) {
        if (e.shiftKey) looper.redo();
        else looper.revert();
        e.preventDefault();
      } else if (!e.shiftKey && ((key === 'c' && copy()) || (key === 'v' && paste()))) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const size = boxSpan ? boxSpan.to - boxSpan.from : 0;
  const menuBars = section?.bars.filter((bar) => bar >= start && bar < scroll + shown) ?? [];
  const sectionMenu = boxSpan && spans.length > 0 && menuBars.length > 0 && (
    <div
      className="section-menu"
      role="group"
      aria-label={`${size === 1 ? `Bar ${boxSpan.to}` : `Bars ${boxSpan.from + 1}–${boxSpan.to}`} of ${boxed.map((layer) => layer.name).join(', ')}`}
      style={menuPlace(menuBars, scroll, shown)}
    >
      <button
        type="button"
        data-tip={size === 1 ? 'Copy this bar into the next one' : `Copy these ${size} bars right after them`}
        onClick={() => {
          looper.duplicate(
            boxed.map((layer) => layer.id),
            boxSpan,
          );
          // the copy is the section now, so Duplicate again lays down the next one
          setBars(run(boxSpan.to, size));
        }}
      >
        Duplicate
      </button>
      <button type="button" data-tip="Copy (⌘C), to paste with ⌘V" onClick={copy}>
        Copy
      </button>
      <button type="button" disabled={!clipboard} data-tip="Paste over these bars on (⌘V)" onClick={paste}>
        Paste
      </button>
      <button
        type="button"
        data-tip={
          size === 1 ? "Clear this bar's notes, leaving it silent" : `Clear the notes in these ${size} bars, leaving them silent`
        }
        onClick={() => {
          each((id, span) => looper.deleteSection(id, span));
          setSection(null);
        }}
      >
        Clear
      </button>
      <button
        type="button"
        data-tip={
          size === 1
            ? 'Delete this bar from the track; the rest of the track comes a bar sooner'
            : `Delete these ${size} bars from the track; the rest of the track comes ${size} bars sooner`
        }
        onClick={() => {
          each((id, span) => looper.removeBars(id, span));
          setSection(null);
        }}
      >
        Delete
      </button>
      <button
        type="button"
        data-tip={
          size === 1
            ? 'Add an empty bar after this one; the rest of the track comes a bar later'
            : `Add ${size} empty bars after these; the rest of the track comes ${size} bars later`
        }
        onClick={() => {
          // the same gap on every track, so they stay in time with each other
          each((id) => looper.insertBars(id, boxSpan));
          setSection(null);
        }}
      >
        Add empty
      </button>
      {boxed.length === 1 && (
        <button
          type="button"
          onClick={() => {
            setSection(null);
            setEditing(boxed[0].id);
          }}
        >
          Edit notes
        </button>
      )}
    </div>
  );
  // where a track dragged by its grip would go, and how the rows it passes make room
  const liftFrom = lift ? place(lift.id) : -1;
  const liftTo = lift ? lift.mids.filter((mid) => mid < lift.center + lift.dy).length : -1;
  const rowShift = (i: number) => {
    if (!lift) return 0;
    if (i === liftFrom) return lift.dy;
    if (liftFrom < liftTo && i > liftFrom && i <= liftTo) return -lift.height;
    if (liftTo < liftFrom && i >= liftTo && i < liftFrom) return lift.height;
    return 0;
  };
  return (
    <Page value={PAGE_BARS}>
      <section
        className="tracks"
        aria-label="Tracks"
        style={
          {
            '--bars': PAGE_BARS,
            '--shown': shown,
            '--into': scroll - start,
            '--beats': looper.signature.split('/')[0],
          } as CSSProperties
        }
        ref={tracks}
      >
        {/* every row, so the bar marks and the playhead over them reach the last track however far the list scrolls */}
        <div className="tracks-body">
          <div className="track ruler-row">
            <div className="track-head">
              <div className="group" role="group" aria-label="Undo and redo">
                <button
                  type="button"
                  aria-label="Undo"
                  disabled={!looper.canRevert}
                  data-tip="Undo the last recording or edit"
                  data-key="⌘Z"
                  onClick={() => looper.revert()}
                >
                  <Icon name="undo" />
                </button>
                <button
                  type="button"
                  aria-label="Redo"
                  disabled={!looper.canRedo}
                  data-tip="Redo"
                  data-key="⇧⌘Z"
                  onClick={() => looper.redo()}
                >
                  <Icon name="redo" />
                </button>
              </div>
              <div className="group" role="group" aria-label="Zoom">
                <button
                  type="button"
                  aria-label="Zoom out"
                  disabled={zoom === ZOOMS.length - 1}
                  data-tip="Zoom out: show more bars"
                  onClick={() => setShown(ZOOMS[zoom + 1])}
                >
                  <Icon name="zoomOut" />
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  disabled={zoom === 0}
                  data-tip="Zoom in: show fewer bars"
                  onClick={() => setShown(ZOOMS[zoom - 1])}
                >
                  <Icon name="zoomIn" />
                </button>
              </div>
              <button
                type="button"
                className="toggle"
                aria-pressed={selecting}
                aria-label="Select bars"
                data-tip="Select: drag over the tracks to select bars, or tap a bar and then another to select the run between. The same as holding ⇧"
                onClick={() => setSelecting(!selecting)}
              >
                <Icon name="select" />
              </button>
              {!picked && !region && <span className="ruler-hint">Click a bar to play from it; drag to select bars</span>}
              {picked && (
                <>
                  <button
                    type="button"
                    className="toggle"
                    aria-pressed={looping}
                    data-tip={looping ? 'Go round the whole song again' : 'Go round only the selected bars'}
                    onClick={() => looper.setRegion(looping ? null : picked)}
                  >
                    Loop
                  </button>
                  <button type="button" data-tip="Copy these bars on every track (⌘C)" onClick={copy}>
                    Copy
                  </button>
                  <button type="button" disabled={!clipboard} data-tip="Paste from here (⌘V)" onClick={paste}>
                    Paste
                  </button>
                </>
              )}
              {region && !picked && (
                <button type="button" data-tip="Go round the whole song again" onClick={() => looper.setRegion(null)}>
                  Loop {region.from + 1}–{region.to} ×
                </button>
              )}
            </div>
            <div className="ruler-window">
              <ol
                className="ruler"
                aria-label="Bars"
                onPointerDown={(e) => {
                  const bar = rulerBar(e);
                  rulerDrag.current = e.button === 0 && bar !== null ? { from: bar, moved: false } : null;
                }}
                onPointerMove={(e) => {
                  const drag = rulerDrag.current;
                  const bar = rulerBar(e);
                  if (!drag || !e.buttons || bar === null || (!drag.moved && bar === drag.from)) return;
                  drag.moved = true;
                  setSection(null);
                  setSelected(run(Math.min(drag.from, bar), Math.abs(bar - drag.from) + 1));
                }}
              >
                {Array.from({ length: PAGE_BARS }, (_, i) => {
                  const bar = start + i;
                  return (
                    <li
                      key={i}
                      className={[
                        bar === startBar && 'start',
                        region && bar >= region.from && bar < region.to && 'in-region',
                        songEnd !== null && bar >= songEnd && 'past-end',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <button
                        type="button"
                        aria-pressed={selected.includes(bar)}
                        data-tip={
                          bar === startBar
                            ? 'Play starts here. Drag over bars to select them; ⇧ for a run of bars, ⌘ to add one'
                            : 'Play from this bar. Drag over bars to select them; ⇧ for a run of bars, ⌘ to add one'
                        }
                        onClick={(e) => {
                          // the click that ends a drag over bars has selected them already
                          if (rulerDrag.current?.moved) return;
                          if (e.shiftKey || e.metaKey || e.ctrlKey) return select(bar, e);
                          setSelected([]);
                          looper.setStart(bar);
                        }}
                      >
                        {bar + 1}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
          {layers.length ? (
            <ul className="track-list" ref={list}>
              {layers.map((layer, i) => (
                <li
                  key={layer.id}
                  className={[
                    layerClass('track', layer),
                    !looper.audible(layer) && 'silent',
                    layer === edited && 'editing',
                    lift && (i === liftFrom ? 'lifted' : 'making-room'),
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    ...trackColor(layer),
                    transform: lift ? `translateY(${rowShift(i)}px)` : undefined,
                  }}
                >
                  <div className="track-head">
                    <button
                      type="button"
                      className="track-grip"
                      aria-label={`Move ${layer.name} up or down`}
                      data-tip="Drag to move this track up or down; or ↑ ↓"
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !list.current) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const rows = [...list.current.children].map((row) => row.getBoundingClientRect());
                        setLift({
                          id: layer.id,
                          y: e.clientY,
                          dy: 0,
                          height: rows[i].height,
                          center: rows[i].top + rows[i].height / 2,
                          mids: rows.filter((_, j) => j !== i).map((row) => row.top + row.height / 2),
                        });
                      }}
                      onPointerMove={(e) => lift && setLift({ ...lift, dy: e.clientY - lift.y })}
                      onPointerUp={() => {
                        if (lift) looper.moveLayer(lift.id, liftTo);
                        setLift(null);
                      }}
                      onPointerCancel={() => setLift(null)}
                      onKeyDown={(e) => {
                        const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                        if (!by) return;
                        e.preventDefault();
                        looper.moveLayer(layer.id, i + by);
                      }}
                    >
                      ⠿
                    </button>
                    <LayerName looper={looper} layer={layer} />
                    <LayerArm looper={looper} layer={layer} />
                    <LayerMute looper={looper} layer={layer} />
                    <LayerSolo looper={looper} layer={layer} />
                    <LayerSound looper={looper} layer={layer} instruments={instruments} />
                    <LayerVolume looper={looper} layer={layer} />
                    <TrackOptions looper={looper} layer={layer} />
                  </div>
                  <LaneControl
                    looper={looper}
                    layer={layer}
                    start={start}
                    editing={layer === edited}
                    selecting={selecting}
                    section={barsOf(layer)}
                    sectionDrag={boxed.includes(layer) ? sectionDrag : null}
                    menu={layer === boxed[0] ? sectionMenu : null}
                    onClickBar={(bar, keys, inClip) => clickBar(layer.id, bar, keys, inClip)}
                    onSectionDrag={dragSection}
                    onDropSection={dropSection}
                    onBox={drawBox}
                    onEdit={() => setEditing(layer === edited ? null : layer.id)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="tracks-empty">
              <strong>Start with a beat</strong>
              <div className="starter-beats" role="group" aria-label="Start with a beat">
                {STARTER_BEATS.map((beat) => (
                  <button
                    key={beat.name}
                    type="button"
                    data-tip={`A ${beat.name} drum beat at ${beat.bpm} BPM, playing round and round to play along to. Change it on its step grid`}
                    onClick={() => startWith(beat)}
                  >
                    {beat.name}
                    <small>{beat.bpm} BPM</small>
                  </button>
                ))}
              </div>
              <strong>Or record your own</strong>
              <ol>
                <li>
                  Press <b>Record</b>, wait for the count of four, then play: click the piano below, type on your computer
                  keyboard, or use a MIDI keyboard.
                </li>
                <li>
                  Press <b>Done</b>: what you played becomes a track here.
                </li>
                <li>
                  Record again to layer more over it, or add a <b>Drum track</b> and click its beats in.
                </li>
              </ol>
            </div>
          )}
          <div className="track add-track">
            <div className="track-head">
              <button type="button" data-tip="Add an empty track: Record goes into it, or click its notes in below" onClick={() => addTrack(false)}>
                + Track
              </button>
              <button type="button" data-tip="Add an empty drum track: Record goes into it, or click its beats in below" onClick={() => addTrack(true)}>
                + Drum track
              </button>
            </div>
          </div>
          <div className="bar-marks">
            {selected
              .filter((bar) => bar >= start && bar < scroll + shown)
              .map((bar) => (
                <div key={bar} className="bar-mark" style={{ left: `${((bar - scroll) / shown) * 100}%` }}>
                  <button
                    type="button"
                    className="bar-delete"
                    aria-label={selected.length === 1 ? `Delete bar ${bar + 1}` : `Delete ${selected.length} bars`}
                    data-tip={selected.length === 1 ? 'Delete this bar' : `Delete the ${selected.length} selected bars`}
                    onClick={deleteSelected}
                  >
                    ×
                  </button>
                </div>
              ))}
          </div>
          <div className="playhead-track">
            <Playhead looper={looper} at={(tick) => (tick >= from && tick < from + span ? (tick - from) / span : null)} />
          </div>
        </div>
      </section>
      {total > shown && (
        <div className="tracks-scrollbar">
          <div
            ref={scroller}
            className="tracks-scroll"
            aria-label="Scroll through the bars"
            onScroll={(e) => {
              const el = e.currentTarget;
              const at = (el.scrollLeft / el.scrollWidth) * total;
              if (Math.abs(at - scroll) > 1e-3) setScroll(at);
            }}
          >
            <div style={{ width: `${(total / shown) * 100}%` }} />
          </div>
        </div>
      )}
      {edited &&
        (edited.drums ? (
          <DrumGrid key={edited.id} looper={looper} layer={edited} pads={pads} onClose={() => setEditing(null)} />
        ) : (
          <PianoRoll key={edited.id} looper={looper} layer={edited} onClose={() => setEditing(null)} />
        ))}
    </Page>
  );
}
