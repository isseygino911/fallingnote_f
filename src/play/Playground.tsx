import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as Tone from 'tone';
import { AppNav } from '../AppNav.tsx';
import type { SampleState } from '../clock/piano.ts';
import { createPiano } from '../clock/piano.ts';
import { animateKeyboard } from '../player/animate.ts';
import { drawFrame } from '../player/render.ts';
import { longestNote } from '../player/visible.ts';
import { noteName } from '../shared/key.ts';
import { Dampers } from './dampers.ts';
import { PAD_COUNT } from './drumKits.ts';
import { DrumPanel } from './DrumPanel.tsx';
import { Drums } from './drums.ts';
import type { DrumSetup } from './drumSetup.ts';
import { isDrumNote, loadSetup, padForMidi, saveSetup, withNote } from './drumSetup.ts';
import { LiveNotes } from './liveNotes.ts';
import { gridSixteenths, LiveScore } from './liveScore.ts';
import { LoopControls, LoopLayers } from './LoopBar.tsx';
import { Looper } from './looper.ts';
import type { MidiStatus } from './midi.ts';
import { listenToMidi } from './midi.ts';
import type { Octave } from './octaveShift.ts';
import { OctaveShift } from './octaveShift.ts';
import { SheetPanel } from './SheetPanel.tsx';

/** How hard a pad hit by click or computer key is. */
const KEY_VELOCITY = 0.8;

/** Seconds a released note is kept: the renderer shows 3 s above the keyboard, so by then it is gone. */
const KEEP = 3;

const seconds = () => performance.now() / 1000;
const frequency = (pitch: number) => Tone.mtof(pitch as Tone.Unit.MidiNote);

/** The keyboard's status: a short label for the toolbar, the full sentence for its tooltip. */
function midiStatus(status: MidiStatus): { ok: boolean; label: string; detail: string } {
  switch (status.kind) {
    case 'connecting':
      return { ok: false, label: 'Looking for MIDI…', detail: 'Looking for MIDI keyboards…' };
    case 'unsupported':
      return {
        ok: false,
        label: 'No MIDI in this browser',
        detail: 'This browser cannot read MIDI keyboards. Open Tonika in Chrome or Edge.',
      };
    case 'denied':
      return {
        ok: false,
        label: 'MIDI blocked',
        detail: 'MIDI access was blocked. Allow it in the site settings, then reload.',
      };
    case 'ready':
      return status.inputs.length
        ? { ok: true, label: status.inputs.join(', '), detail: `Connected: ${status.inputs.join(', ')}` }
        : { ok: false, label: 'No keyboard', detail: 'No MIDI keyboard connected. Plug one in by USB.' };
  }
}

const SOUND_STATUS: Record<SampleState, string> = {
  loading: 'Loading piano…',
  ready: 'Piano',
  error: 'Piano failed to load',
};

/** Draws the live notes rising from the keyboard, every frame. */
function LiveCanvas({ notes }: { notes: LiveNotes }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    return animateKeyboard(canvasRef.current!, (ctx, { width, height, keys }) => {
      const now = seconds();
      const frame = notes.frame(now);
      drawFrame(ctx, {
        width,
        height,
        keys,
        notes: frame.notes,
        hands: frame.voices,
        maxDuration: longestNote(frame.notes),
        now,
        offset: 0,
        showNames: true,
      });
    });
  }, [notes]);

  return <canvas ref={canvasRef} role="img" aria-label="Notes you and your loops play, rising from a piano keyboard" />;
}

/** Play a MIDI keyboard: hear a sampled piano and see each note on screen as it is played. */
export function Playground() {
  const notes = useMemo(() => new LiveNotes(KEEP), []);
  const shift = useMemo(() => new OctaveShift(), []);
  const score = useMemo(() => new LiveScore(), []);
  const [scoreVersion, scoreChanged] = useReducer((n: number) => n + 1, 0);
  const [sheetOpen, setSheetOpen] = useState(false);
  // kept mounted once opened, so it can slide shut and Verovio is fetched only when wanted
  const [sheetUsed, setSheetUsed] = useState(false);
  // the sheet writes only while it is open; the MIDI callback reads this
  const sheetOpenRef = useRef(false);
  const [octave, setOctave] = useState<Octave>(0);
  const [midi, setMidi] = useState<MidiStatus>({ kind: 'connecting' });
  const [samples, setSamples] = useState<SampleState>('loading');
  const [soundOn, setSoundOn] = useState(() => Tone.getContext().state === 'running');
  const [held, setHeld] = useState<number[]>([]);
  const [looper, setLooper] = useState<Looper | null>(null);
  const [, looperChanged] = useReducer((n: number) => n + 1, 0);
  const [drums, setDrums] = useState<Drums | null>(null);
  const [, drumsChanged] = useReducer((n: number) => n + 1, 0);
  const [setup, setSetup] = useState(() => loadSetup(localStorage));
  const [armed, setArmed] = useState<number | null>(null);
  const [drumsOpen, setDrumsOpen] = useState(false);
  // stays true while the panel slides shut, so it is unmounted only once out of sight
  const [drumsShown, setDrumsShown] = useState(false);
  const [hits, setHits] = useState(() => Array<number>(PAD_COUNT).fill(0));
  // the MIDI and loop callbacks outlive renders, so they read these
  const setupRef = useRef<DrumSetup>(setup);
  const armedRef = useRef<number | null>(null);
  const hitPadRef = useRef<(pad: number, velocity: number) => void>(() => {});

  const changeSetup = useCallback((next: DrumSetup) => {
    setupRef.current = next;
    setSetup(next);
  }, []);
  const arm = useCallback((pad: number | null) => {
    armedRef.current = pad;
    setArmed(pad);
  }, []);
  const hitPad = useCallback((pad: number) => hitPadRef.current(pad, KEY_VELOCITY), []);

  useEffect(() => {
    saveSetup(localStorage, setup);
    drums?.load(setup.pads);
  }, [setup, drums]);

  useEffect(() => {
    let ready = false;
    const piano = createPiano((state) => {
      ready = state === 'ready';
      setSamples(state);
    });
    const drums = new Drums(drumsChanged);
    setDrums(drums);
    const flash = (pad: number) => setHits((counts) => counts.map((n, i) => (i === pad ? n + 1 : n)));
    const looper = new Looper((note, length, time) => {
      const draw = Tone.getDraw();
      if (note.drum) {
        drums.hit(setupRef.current.pads[note.pitch], note.velocity, time);
        draw.schedule(() => flash(note.pitch), time);
        return;
      }
      if (ready) piano.sampler.triggerAttackRelease(frequency(note.pitch), length, time, note.velocity);
      draw.schedule(() => notes.press(note.pitch, note.velocity, seconds(), true), time);
      draw.schedule(() => notes.release(note.pitch, seconds(), true), time + length);
    }, looperChanged);
    setLooper(looper);
    hitPadRef.current = (pad, velocity) => {
      drums.hit(setupRef.current.pads[pad], velocity, Tone.immediate());
      looper.hit(pad, velocity);
      flash(pad);
    };
    const dampers = new Dampers();
    const stop = (pitch: number) => {
      looper.noteOff(pitch);
      if (ready) piano.sampler.triggerRelease(frequency(pitch), Tone.immediate());
    };
    const unlisten = listenToMidi((event) => {
      const now = seconds();
      if (event.kind !== 'pedal') {
        const armedPad = armedRef.current;
        if (armedPad !== null && event.kind === 'on') {
          changeSetup(withNote(setupRef.current, armedPad, event.pitch));
          arm(null);
          return;
        }
        if (isDrumNote(setupRef.current, event.channel, event.pitch)) {
          const pad = padForMidi(setupRef.current, event.channel, event.pitch);
          if (pad !== null && event.kind === 'on') hitPadRef.current(pad, event.velocity);
          return;
        }
      }
      if (event.kind === 'on') {
        const pitch = shift.press(event.pitch);
        if (pitch === null) return;
        notes.press(pitch, event.velocity, now);
        if (sheetOpenRef.current) {
          score.press(pitch, now, { bpm: looper.bpm, signature: looper.signature }, looper.secondsIntoBar());
          scoreChanged();
        }
        dampers.press(pitch);
        looper.noteOn(pitch, event.velocity);
        if (ready) piano.sampler.triggerAttack(frequency(pitch), Tone.immediate(), event.velocity);
      } else if (event.kind === 'off') {
        const pitch = shift.release(event.pitch);
        if (pitch === null) return;
        notes.release(pitch, now);
        if (sheetOpenRef.current) {
          score.release(pitch, now);
          scoreChanged();
        }
        if (dampers.release(pitch)) stop(pitch);
      } else {
        dampers.setPedal(event.down).forEach(stop);
      }
      setHeld(notes.held());
    }, setMidi);
    return () => {
      unlisten();
      looper.dispose();
      drums.dispose();
      piano.dispose();
    };
  }, [notes, shift, score, changeSetup, arm]);

  // a MIDI key is not a user gesture, so the browser lets sound start only on a click or a key here
  useEffect(() => {
    if (soundOn) return;
    const start = () => void Tone.start().then(() => setSoundOn(true));
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', start);
    return () => {
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
    };
  }, [soundOn]);

  const keyboard = midiStatus(midi);

  return (
    <>
      <AppNav current="play" />
      <div className="bar toolbar">
        {looper && <LoopControls looper={looper} />}
        <div className="zone instrument" role="group" aria-label="Instrument">
          <div className="group" role="group" aria-label="Octave">
            {([-1, 1] as const).map((step) => (
              <button
                key={step}
                type="button"
                className="toggle"
                aria-pressed={octave === step}
                aria-label={step < 0 ? 'Octave down' : 'Octave up'}
                onClick={() => {
                  const next = octave === step ? 0 : step;
                  shift.octave = next;
                  setOctave(next);
                }}
              >
                {step < 0 ? '−8' : '+8'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="toggle"
            aria-pressed={sheetOpen}
            aria-controls="sheet-panel"
            onClick={() => {
              sheetOpenRef.current = !sheetOpen;
              setSheetOpen(!sheetOpen);
              setSheetUsed(true);
            }}
          >
            Sheet
          </button>
          <button
            type="button"
            className="toggle"
            aria-pressed={drumsOpen}
            aria-controls="drum-panel"
            onClick={() => {
              setDrumsOpen(!drumsOpen);
              if (!drumsOpen) setDrumsShown(true);
              arm(null);
            }}
          >
            Drums
          </button>
          {!soundOn && (
            // the window listener above starts the sound; this button is where to click
            <button type="button" className="primary">
              Turn on sound
            </button>
          )}
          <p
            className={keyboard.ok && samples !== 'error' ? 'status-pill' : 'status-pill off'}
            role="status"
            title={soundOn ? `${keyboard.detail}\n${SOUND_STATUS[samples]}` : keyboard.detail}
          >
            <span className="status-dot" aria-hidden="true" />
            <span className="status-label">{keyboard.label}</span>
            {soundOn && samples !== 'ready' && <span>· {SOUND_STATUS[samples]}</span>}
          </p>
        </div>
      </div>
      {looper && <LoopLayers looper={looper} />}
      {/* the drums open beside the keyboard, which narrows to make room */}
      <div className="play-area">
        <div className="play-column">
          <div className={sheetOpen ? 'sheet-slot open' : 'sheet-slot'}>
            {sheetUsed && (
              <SheetPanel
                score={score}
                version={scoreVersion}
                grid={gridSixteenths(looper?.quantize ?? 'Off')}
                now={seconds}
                onClear={() => {
                  score.clear();
                  scoreChanged();
                }}
              />
            )}
          </div>
          <main className="stage">
            <LiveCanvas notes={notes} />
            <p className="held" aria-hidden="true">
              {held.length ? held.map(noteName).join('  ') : 'Play a key'}
            </p>
          </main>
        </div>
        <div
          className={drumsOpen ? 'drum-slot open' : 'drum-slot'}
          onTransitionEnd={(e) => e.target === e.currentTarget && !drumsOpen && setDrumsShown(false)}
        >
          {drums && drumsShown && (
            <DrumPanel
              setup={setup}
              onSetup={changeSetup}
              state={drums.state(setup.pads)}
              hits={hits}
              onHit={hitPad}
              armed={armed}
              onArm={arm}
            />
          )}
        </div>
      </div>
    </>
  );
}
