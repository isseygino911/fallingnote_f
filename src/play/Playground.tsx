import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as Tone from 'tone';
import { AppNav } from '../AppNav.tsx';
import { Instruments } from '../clock/instruments.ts';
import type { Sound } from '../clock/sounds.ts';
import { animateKeyboard } from '../player/animate.ts';
import { drawFrame } from '../player/render.ts';
import { longestNote } from '../player/visible.ts';
import { noteName } from '../shared/key.ts';
import { Dampers } from './dampers.ts';
import { PAD_COUNT, soundLabel } from './drumKits.ts';
import { DrumPanel } from './DrumPanel.tsx';
import { Drums } from './drums.ts';
import type { DrumSetup } from './drumSetup.ts';
import { isDrumNote, loadSetup, padForMidi, saveSetup, withNote } from './drumSetup.ts';
import { History } from './history.ts';
import type { Player } from './liveNotes.ts';
import { LiveNotes } from './liveNotes.ts';
import { LiveTake } from './liveTake.ts';
import { LoopControls, LoopLayers } from './LoopBar.tsx';
import type { Pedal } from './looper.ts';
import { Looper } from './looper.ts';
import { loadLoops, saveLoops } from './loopStore.ts';
import { Mixer } from './Mixer.tsx';
import { Songs } from './Songs.tsx';
import { SoundSelect, soundStatus } from './SoundSelect.tsx';
import type { MidiStatus } from './midi.ts';
import { listenToMidi } from './midi.ts';
import type { Octave } from './octaveShift.ts';
import { OctaveShift } from './octaveShift.ts';
import { gridSixteenths } from './notation.ts';
import type { Sheet } from './sheet.ts';
import { addNote, barLength, beatLength, clearSheet, nextTakeStart, setLength } from './sheet.ts';
import type { SheetMode } from './SheetPanel.tsx';
import { SheetPanel } from './SheetPanel.tsx';
import { SheetPlayer } from './sheetPlayer.ts';
import { loadSheet, saveSheet } from './sheetStore.ts';
import { TrackView } from './TrackView.tsx';

/** How hard a pad hit by click or computer key is. */
const KEY_VELOCITY = 0.8;

/** How often a silent Write take is looked for, in ms. */
const QUIET_CHECK_MS = 100;

/** How hard the sheet plays its notes. */
const SHEET_VELOCITY = 0.7;

/** Seconds a released note is kept: the renderer shows 3 s above the keyboard, so by then it is gone. */
const KEEP = 3;

const seconds = () => performance.now() / 1000;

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
  const history = useMemo(() => new History<Sheet>(loadSheet(localStorage)), []);
  const take = useMemo(() => new LiveTake(), []);
  // the sheet, the take and the player change outside React; each change counts up
  const [sheetVersion, sheetChanged] = useReducer((n: number) => n + 1, 0);
  const [player, setPlayer] = useState<SheetPlayer | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // kept mounted once opened, so it can slide shut and Verovio is fetched only when wanted
  const [sheetUsed, setSheetUsed] = useState(false);
  const [sheetMode, setSheetMode] = useState<SheetMode>('write');
  // the sheet writes only while it is open and in Write; the MIDI callback reads these
  const sheetOpenRef = useRef(false);
  const sheetModeRef = useRef<SheetMode>('write');
  const [octave, setOctave] = useState<Octave>(0);
  const [midi, setMidi] = useState<MidiStatus>({ kind: 'connecting' });
  const [instruments, setInstruments] = useState<Instruments | null>(null);
  const [, instrumentsChanged] = useReducer((n: number) => n + 1, 0);
  const [soundOn, setSoundOn] = useState(() => Tone.getContext().state === 'running');
  const [held, setHeld] = useState<number[]>([]);
  const [looper, setLooper] = useState<Looper | null>(null);
  const [, looperChanged] = useReducer((n: number) => n + 1, 0);
  const [tracksOpen, setTracksOpen] = useState(true);
  const [mixerOpen, setMixerOpen] = useState(false);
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
  // ends the Write take and the metronome it started
  const endTakeRef = useRef(() => {});

  const changeSetup = useCallback((next: DrumSetup) => {
    setupRef.current = next;
    setSetup(next);
  }, []);
  const arm = useCallback((pad: number | null) => {
    armedRef.current = pad;
    setArmed(pad);
  }, []);
  const hitPad = useCallback((pad: number) => hitPadRef.current(pad, KEY_VELOCITY), []);

  useEffect(() => saveSheet(localStorage, history.present), [history, sheetVersion]);

  useEffect(() => {
    saveSetup(localStorage, setup);
    drums?.load(setup.pads);
  }, [setup, drums]);

  useEffect(() => {
    const instruments = new Instruments(instrumentsChanged);
    setInstruments(instruments);
    const drums = new Drums(drumsChanged);
    setDrums(drums);
    const flash = (pad: number) => setHits((counts) => counts.map((n, i) => (i === pad ? n + 1 : n)));
    /**
     * Sounds a loop or sheet note as `as` at audio-clock `time` and shows it rising when it is
     * heard, as long as its key is held; a pedal rings it on without drawing it longer.
     */
    const sound = (as: Sound, pitch: number, velocity: number, length: number, time: number, by: Player, pedal?: Pedal) => {
      const draw = Tone.getDraw();
      instruments.play(as, pitch, velocity, pedal?.rings ?? length, time, pedal?.fade);
      draw.schedule(() => notes.press(pitch, velocity, seconds(), by), time);
      draw.schedule(() => notes.release(pitch, seconds(), by), time + length);
    };
    // the looper changes on every beat; it is saved only when what is kept has changed
    let saved = '';
    const looper = new Looper(
      (note, as, length, time, pedal) => {
        if (!note.drum) return sound(as, note.pitch, note.velocity, length, time, 'loop', pedal);
        drums.hit(setupRef.current.pads[note.pitch], note.velocity, time);
        Tone.getDraw().schedule(() => flash(note.pitch), time);
      },
      () => {
        const snapshot = looper.snapshot();
        const keep = JSON.stringify(snapshot);
        if (keep !== saved) {
          saved = keep;
          saveLoops(localStorage, snapshot);
        }
        looperChanged();
      },
    );
    looper.restore(loadLoops(localStorage));
    setLooper(looper);
    const player = new SheetPlayer(
      () => history.present,
      () => Tone.now(),
      (pitch, length, time) => sound('piano', pitch, SHEET_VELOCITY, length, time, 'sheet'),
      () => instruments.stopAll(),
      sheetChanged,
    );
    setPlayer(player);
    // the sheet when the take's first note goes on it: an empty one takes the loop tempo and meter
    let takeSheet: Pick<Sheet, 'bpm' | 'signature'> = { bpm: history.present.bpm, signature: history.present.signature };
    const writing = () => sheetOpenRef.current && sheetModeRef.current === 'write' && !player.playing;
    endTakeRef.current = () => {
      take.end();
      looper.stopClick();
    };
    // a bar with no key down ends the phrase, so a pause is not written as bars of rest;
    // the next key starts a new one on the next bar line. Playing the sheet ends it too.
    const quiet = setInterval(() => {
      const bar = (barLength(takeSheet.signature) * 15) / takeSheet.bpm;
      if (take.running && (player.playing || take.quietFor(seconds()) >= bar)) {
        endTakeRef.current();
        sheetChanged();
      }
    }, QUIET_CHECK_MS);
    hitPadRef.current = (pad, velocity) => {
      drums.hit(setupRef.current.pads[pad], velocity, Tone.immediate());
      looper.hit(pad, velocity);
      flash(pad);
    };
    const dampers = new Dampers();
    const stop = (pitch: number) => {
      looper.noteOff(pitch);
      instruments.lift(pitch);
    };
    const unlisten = listenToMidi((event, now) => {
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
        if (writing()) {
          if (!take.running) {
            const sheet = history.present;
            // only the time is taken: the notes go on whatever the sheet holds when each key comes up
            takeSheet = sheet.notes.length
              ? { bpm: sheet.bpm, signature: sheet.signature }
              : { bpm: looper.bpm, signature: looper.signature };
            // with no loops to keep in step with, the metronome takes the sheet's time
            if (!looper.signatureLocked) {
              looper.setBpm(takeSheet.bpm);
              looper.setSignature(takeSheet.signature);
            }
            // the loop clock places the take in its bar only when the sheet keeps the same time
            const inStep = takeSheet.bpm === looper.bpm && takeSheet.signature === looper.signature;
            // a click to play along to, with this key on beat 1
            if (inStep && looper.metronome) looper.startClick();
            take.start(now, {
              bpm: takeSheet.bpm,
              beat: beatLength(takeSheet.signature),
              bar: barLength(takeSheet.signature),
              startAt: nextTakeStart(sheet),
              intoBar: inStep ? looper.secondsIntoBar() : 0,
            });
          }
          take.press(pitch, now);
          sheetChanged();
        }
        dampers.press(pitch);
        looper.noteOn(pitch, event.velocity);
        instruments.press(looper.keyboardSound, pitch, event.velocity, dampers.pedal);
      } else if (event.kind === 'off') {
        const pitch = shift.release(event.pitch);
        if (pitch === null) return;
        notes.release(pitch, now);
        const written = take.release(pitch, now, gridSixteenths(looper.quantize));
        if (written) {
          let next = addNote({ ...history.present, ...takeSheet }, written.note).sheet;
          for (const joined of written.joined) {
            const earlier = next.notes.find((n) => n.pitch === joined.pitch && n.start === joined.start);
            if (earlier) next = setLength(next, earlier.id, joined.length);
          }
          history.push(next);
          sheetChanged();
        }
        if (dampers.release(pitch)) stop(pitch);
      } else {
        dampers.setPedal(event.down).forEach(stop);
      }
      setHeld(notes.held());
    }, setMidi);
    return () => {
      clearInterval(quiet);
      unlisten();
      player.dispose();
      looper.dispose();
      drums.dispose();
      instruments.dispose();
    };
  }, [notes, shift, history, take, changeSetup, arm]);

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
  const keyboardSound = looper?.keyboardSound ?? 'piano';
  const samples = instruments?.state(keyboardSound) ?? 'loading';
  const grid = gridSixteenths(looper?.quantize ?? 'Off');
  // drawn from the take only when it changes, not on every loop beat
  const pending = useMemo(() => take.sounding(seconds(), grid), [take, grid, sheetVersion]);
  const editSheet = (next: Sheet) => {
    // an edit that changes nothing, such as a length the note already has, is no step to undo
    if (JSON.stringify(next) === JSON.stringify(history.present)) return;
    history.push(next);
    sheetChanged();
  };

  // the mixer and the sheet share the place under the tracks: opening one closes the other
  const showSheet = (open: boolean) => {
    sheetOpenRef.current = open;
    setSheetOpen(open);
    if (open) {
      setSheetUsed(true);
      setMixerOpen(false);
    } else if (sheetOpen) {
      endTakeRef.current();
      player?.pause();
    }
  };

  return (
    <>
      <AppNav current="play">{looper && <Songs looper={looper} pads={setup.pads} />}</AppNav>
      <div className="bar toolbar">
        <div className="zone instrument" role="group" aria-label="Instrument">
          {looper && instruments && (
            <label className="field">
              Keyboard
              <SoundSelect
                value={keyboardSound}
                label="Keyboard sound"
                instruments={instruments}
                onChange={(sound) => looper.setKeyboardSound(sound)}
              />
            </label>
          )}
          <div className="group" role="group" aria-label="Octave">
            {([-1, 1] as const).map((step) => (
              <button
                key={step}
                type="button"
                className="toggle"
                aria-pressed={octave === step}
                aria-label={step < 0 ? 'Octave down' : 'Octave up'}
                title={step < 0 ? 'Play the keyboard an octave lower' : 'Play the keyboard an octave higher'}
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
        </div>
        <div className="zone center">{looper && <LoopControls looper={looper} />}</div>
        <div className="zone views">
          {!soundOn && (
            // the window listener above starts the sound; this button is where to click
            <button type="button" className="primary">
              Turn on sound
            </button>
          )}
          <div className="group" role="group" aria-label="Panels">
            <button
              type="button"
              className="toggle"
              aria-pressed={tracksOpen}
              title="Tracks: arrange what you record along the bars"
              onClick={() => setTracksOpen(!tracksOpen)}
            >
              <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 7h10M4 12h16M4 17h7" />
              </svg>
              Tracks
            </button>
            <button
              type="button"
              className="toggle"
              aria-pressed={mixerOpen}
              aria-controls="mixer-panel"
              title="Mixer: a fader, mute and solo for every track"
              onClick={() => {
                setMixerOpen(!mixerOpen);
                if (!mixerOpen) showSheet(false);
              }}
            >
              <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 4v16M12 4v16M18 4v16M4 9h4M10 15h4M16 7h4" />
              </svg>
              Mixer
            </button>
            <button
              type="button"
              className="toggle"
              aria-pressed={sheetOpen}
              aria-controls="sheet-panel"
              title="Sheet: what you play, written as sheet music"
              onClick={() => showSheet(!sheetOpen)}
            >
              <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M10 17V5l9-2v12" />
                <circle cx="7.5" cy="17" r="2.5" />
                <circle cx="16.5" cy="15" r="2.5" />
              </svg>
              Sheet
            </button>
            <button
              type="button"
              className="toggle"
              aria-pressed={drumsOpen}
              aria-controls="drum-panel"
              title="Drums: eight pads to play and record"
              onClick={() => {
                setDrumsOpen(!drumsOpen);
                if (!drumsOpen) setDrumsShown(true);
                arm(null);
              }}
            >
              <svg className="line-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
              </svg>
              Drums
            </button>
          </div>
        </div>
      </div>
      {/* the drums open beside the tracks and the keyboard, which narrow to make room */}
      <div className="play-area">
        <div className="play-column">
          {looper &&
            instruments &&
            (tracksOpen ? (
              <TrackView looper={looper} instruments={instruments} pads={setup.pads.map((pad) => soundLabel(pad.sound))} />
            ) : (
              <LoopLayers looper={looper} instruments={instruments} />
            ))}
          {mixerOpen && looper && instruments && <Mixer looper={looper} instruments={instruments} />}
          <div className={sheetOpen ? 'sheet-slot open' : 'sheet-slot'}>
            {sheetUsed && player && (
              <SheetPanel
                sheet={history.present}
                pending={pending}
                mode={sheetMode}
                onMode={(mode) => {
                  sheetModeRef.current = mode;
                  setSheetMode(mode);
                  endTakeRef.current();
                  sheetChanged();
                }}
                player={player}
                grid={grid}
                onEdit={editSheet}
                canUndo={history.canUndo}
                canRedo={history.canRedo}
                onUndo={() => {
                  history.undo();
                  sheetChanged();
                }}
                onRedo={() => {
                  history.redo();
                  sheetChanged();
                }}
                onClear={() => {
                  endTakeRef.current();
                  player.seek(0);
                  editSheet(clearSheet(history.present));
                }}
              />
            )}
          </div>
          <main className="stage">
            <LiveCanvas notes={notes} />
            {looper?.beat?.left && (
              // remounted on every beat so its pulse plays again
              <p key={`${looper.beat.bar}.${looper.beat.beat}`} className="countdown" aria-live="assertive">
                {looper.beat.left}
              </p>
            )}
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
      <footer className="status-bar">
        <p className={keyboard.ok ? 'status' : 'status off'} role="status" title={keyboard.detail}>
          <span className="status-dot" aria-hidden="true" />
          <span className="status-label">{keyboard.ok ? keyboard.label : keyboard.detail}</span>
        </p>
        {soundOn && (
          <p className={samples === 'error' ? 'status off' : samples === 'loading' ? 'status busy' : 'status'} role="status">
            <span className="status-dot" aria-hidden="true" />
            {soundStatus(keyboardSound, samples)}
          </p>
        )}
        {looper && (
          <p className="status-summary">
            {looper.layers.length} {looper.layers.length === 1 ? 'track' : 'tracks'}
            {looper.songEnd !== null && ` · ${looper.songEnd} ${looper.songEnd === 1 ? 'bar' : 'bars'}`} · {looper.bpm} BPM ·{' '}
            {looper.signature}
          </p>
        )}
      </footer>
    </>
  );
}
