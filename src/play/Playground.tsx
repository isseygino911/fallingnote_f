import type { PointerEvent } from 'react';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as Tone from 'tone';
import { AppNav } from '../AppNav.tsx';
import { Icon } from '../Icon.tsx';
import { Tooltips } from '../Tooltips.tsx';
import type { ChannelId } from '../clock/desk.ts';
import { Instruments } from '../clock/instruments.ts';
import type { Sound } from '../clock/sounds.ts';
import { animateKeyboard } from '../player/animate.ts';
import { FIRST_PITCH, keyLayout, pitchAt, WHITE_KEY_COUNT } from '../player/keyboard.ts';
import { BLACK_KEY_HEIGHT, drawFrame, keyboardHeight } from '../player/render.ts';
import { longestNote } from '../player/visible.ts';
import { noteName } from '../shared/key.ts';
import type { Key } from '../shared/types.ts';
import { Dampers } from './dampers.ts';
import { PAD_COUNT, soundLabel } from './drumKits.ts';
import { DrumPanel, isTyping } from './DrumPanel.tsx';
import { Drums } from './drums.ts';
import type { DrumSetup } from './drumSetup.ts';
import { isDrumNote, KEY_ROWS, keyLabel, loadSetup, padForKey, padForMidi, saveSetup, withNote } from './drumSetup.ts';
import { LiveNotes } from './liveNotes.ts';
import { LoopControls } from './LoopBar.tsx';
import type { Pedal } from './looper.ts';
import { Looper } from './looper.ts';
import { adoptOldSheet, loadLoops, saveLoops } from './loopStore.ts';
import { Mixer } from './Mixer.tsx';
import { ProjectBar } from './ProjectBar.tsx';
import { inScale } from './scale.ts';
import { SoundSelect, soundStatus } from './SoundSelect.tsx';
import type { MidiStatus } from './midi.ts';
import { listenToMidi } from './midi.ts';
import type { Octave } from './octaveShift.ts';
import { OctaveShift } from './octaveShift.ts';
import { TrackSheet } from './TrackSheet.tsx';
import { TrackView } from './TrackView.tsx';
import { DEFAULT_TYPED_OCTAVE, loadTyping, OCTAVE_KEYS, saveTyping, TYPED_CODES, typedOctave, typedPitch } from './typingKeys.ts';

/** How hard a pad hit by click or computer key, or a piano key typed, is. */
const KEY_VELOCITY = 0.8;

/** Seconds a released note is kept: the renderer shows 3 s above the keyboard, so by then it is gone. */
const KEEP = 3;

const seconds = () => performance.now() / 1000;

/** Where middle C's middle is across the 88 keys, 0–1: the 24th of the white keys. */
const MIDDLE_C = 23.5 / WHITE_KEY_COUNT;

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

/** How hard a key clicked at its top plays, and how much harder at its bottom: a piano key gives more the further out it is pressed. */
const CLICK_VELOCITY = { top: 0.45, more: 0.5 };

/**
 * Draws the live notes rising from the keyboard, every frame. The keyboard plays: a press on a
 * key sounds it until it is let go, and a drag along the keys runs over them.
 */
function LiveCanvas({
  notes,
  onDown,
  onUp,
}: {
  notes: LiveNotes;
  onDown: (pitch: number, velocity: number) => void;
  onUp: (pitch: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** the key each pointer holds down */
  const pressed = useRef(new Map<number, number>());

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

  /** The key under the pointer and how hard a press there plays it; null above the keyboard or off it. */
  const keyAt = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const tall = keyboardHeight(box.height);
    const down = (e.clientY - (box.bottom - tall)) / tall;
    if (down < 0 || down > 1) return null;
    const pitch = pitchAt(keyLayout(box.width), e.clientX - box.left, down < BLACK_KEY_HEIGHT);
    return pitch === null ? null : { pitch, velocity: CLICK_VELOCITY.top + CLICK_VELOCITY.more * down };
  };
  /** The pointer now holds `key`, or nothing: the key it held comes up. */
  const hold = (pointer: number, key: { pitch: number; velocity: number } | null) => {
    const held = pressed.current.get(pointer);
    if (held === key?.pitch) return;
    if (held !== undefined) onUp(held);
    if (key) {
      pressed.current.set(pointer, key.pitch);
      onDown(key.pitch, key.velocity);
    } else pressed.current.delete(pointer);
  };

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="A piano keyboard to play, with the notes you and your tracks play rising from it"
      onPointerDown={(e) => {
        const key = e.button === 0 ? keyAt(e) : null;
        if (!key) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        hold(e.pointerId, key);
      }}
      onPointerMove={(e) => pressed.current.has(e.pointerId) && hold(e.pointerId, keyAt(e))}
      onPointerUp={(e) => hold(e.pointerId, null)}
      onPointerCancel={(e) => hold(e.pointerId, null)}
    />
  );
}

/** A dot on every key of the keyboard that is a note of the song's key. */
function ScaleMap({ scale }: { scale: Key }) {
  return (
    <div className="scale-map" aria-hidden="true">
      {keyLayout(100).map((key, i) =>
        inScale(FIRST_PITCH + i, scale) ? (
          <span key={i} className={key.black ? 'black' : undefined} style={{ left: `${key.x + key.w / 2}%` }} />
        ) : null,
      )}
    </div>
  );
}

/** The computer keys that play the piano, each over the key it plays, while typing the piano is on. */
function TypingMap({ octave }: { octave: number }) {
  const keys = keyLayout(100);
  return (
    <div className="typing-map" aria-hidden="true">
      {TYPED_CODES.map((code) => {
        const key = keys[typedPitch(code, octave)! - FIRST_PITCH];
        return (
          key && (
            <kbd key={code} className={key.black ? 'black' : undefined} style={{ left: `${key.x + key.w / 2}%` }}>
              {keyLabel(code)}
            </kbd>
          )
        );
      })}
    </div>
  );
}

/** The studio: play the piano by MIDI keyboard, by typing or on screen, hear it sampled and see each note as it is played, and record it into tracks. */
export function Playground() {
  const notes = useMemo(() => new LiveNotes(KEEP), []);
  const shift = useMemo(() => new OctaveShift(), []);
  const [sheetOpen, setSheetOpen] = useState(false);
  // kept mounted once opened, so it can slide shut and Verovio is fetched only when wanted
  const [sheetUsed, setSheetUsed] = useState(false);
  const [octave, setOctave] = useState<Octave>(0);
  const [midi, setMidi] = useState<MidiStatus>({ kind: 'connecting' });
  const [instruments, setInstruments] = useState<Instruments | null>(null);
  const [, instrumentsChanged] = useReducer((n: number) => n + 1, 0);
  const [soundOn, setSoundOn] = useState(() => Tone.getContext().state === 'running');
  const [held, setHeld] = useState<number[]>([]);
  const [looper, setLooper] = useState<Looper | null>(null);
  const [, looperChanged] = useReducer((n: number) => n + 1, 0);
  const [mixerOpen, setMixerOpen] = useState(false);
  /** the track open in the note editor, or null */
  const [editing, setEditing] = useState<number | null>(null);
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
  /** a piano key goes down, as heard, or comes up: from MIDI, the keys on screen or the computer's */
  const pianoRef = useRef({ down: (_pitch: number, _velocity: number) => {}, up: (_pitch: number) => {} });
  /** whether the user turned typing the piano on or off; until they choose, it is on while no MIDI keyboard is */
  const [typingChoice, setTypingChoice] = useState(() => loadTyping(localStorage));
  const [typedFrom, setTypedFrom] = useState(DEFAULT_TYPED_OCTAVE);

  const changeSetup = useCallback((next: DrumSetup) => {
    setupRef.current = next;
    setSetup(next);
  }, []);
  const arm = useCallback((pad: number | null) => {
    armedRef.current = pad;
    setArmed(pad);
  }, []);
  const hitPad = useCallback((pad: number) => hitPadRef.current(pad, KEY_VELOCITY), []);
  const pianoDown = useCallback((pitch: number, velocity: number) => pianoRef.current.down(pitch, velocity), []);
  const pianoUp = useCallback((pitch: number) => pianoRef.current.up(pitch), []);

  useEffect(() => {
    saveSetup(localStorage, setup);
    drums?.load(setup.pads);
    for (const layer of looper?.layers ?? []) if (layer.notes.some((note) => note.drum)) drums?.load(setup.pads, layer.id);
  }, [setup, drums, looper]);

  useEffect(() => {
    const instruments = new Instruments(instrumentsChanged);
    setInstruments(instruments);
    const drums = new Drums(drumsChanged, instruments.desk);
    setDrums(drums);
    const flash = (pad: number) => setHits((counts) => counts.map((n, i) => (i === pad ? n + 1 : n)));
    /**
     * Sounds a loop note as `as` at audio-clock `time` and shows it rising when it is
     * heard, as long as its key is held; a pedal rings it on without drawing it longer.
     */
    const sound = (
      as: Sound,
      pitch: number,
      velocity: number,
      length: number,
      time: number,
      pedal: Pedal | undefined,
      channel: ChannelId,
    ) => {
      const draw = Tone.getDraw();
      instruments.play(as, pitch, velocity, pedal?.rings ?? length, time, pedal?.fade, channel);
      draw.schedule(() => notes.press(pitch, velocity, seconds(), 'loop'), time);
      draw.schedule(() => notes.release(pitch, seconds(), 'loop'), time + length);
    };
    // the looper changes on every beat; it is saved only when what is kept has changed
    let saved = '';
    const looper = new Looper(
      (note, as, length, time, pedal, track) => {
        if (!note.drum) return sound(as, note.pitch, note.velocity, length, time, pedal, track);
        drums.hit(setupRef.current.pads[note.pitch], note.velocity, time, track);
        Tone.getDraw().schedule(() => flash(note.pitch), time);
      },
      () => {
        const snapshot = looper.snapshot();
        const keep = JSON.stringify(snapshot);
        if (keep !== saved) {
          saved = keep;
          saveLoops(localStorage, snapshot);
          // each track's channel of the desk, set and its sound loading before it is first heard
          const tracks = new Set<ChannelId>(looper.layers.map((layer) => layer.id));
          instruments.keep(tracks);
          drums.keep(tracks);
          for (const layer of looper.layers) {
            instruments.desk.set(layer.id, layer.pan, layer.reverb, layer.volume);
            if (layer.notes.some((note) => note.drum)) drums.load(setupRef.current.pads, layer.id);
            if (!layer.drums) instruments.state(layer.sound, layer.id);
          }
        }
        looperChanged();
      },
    );
    looper.restore(adoptOldSheet(localStorage, loadLoops(localStorage), Tone.getTransport().PPQ));
    setLooper(looper);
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
    const down = (pitch: number, velocity: number, now = seconds()) => {
      notes.press(pitch, velocity, now);
      dampers.press(pitch);
      looper.noteOn(pitch, velocity);
      instruments.press(looper.keyboardSound, pitch, velocity, dampers.pedal);
      setHeld(notes.held());
    };
    const up = (pitch: number, now = seconds()) => {
      notes.release(pitch, now);
      if (dampers.release(pitch)) stop(pitch);
      setHeld(notes.held());
    };
    pianoRef.current = { down: (pitch, velocity) => down(pitch, velocity), up: (pitch) => up(pitch) };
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
        if (pitch !== null) down(pitch, event.velocity, now);
      } else if (event.kind === 'off') {
        const pitch = shift.release(event.pitch);
        if (pitch !== null) up(pitch, now);
      } else {
        dampers.setPedal(event.down).forEach(stop);
      }
    }, setMidi);
    return () => {
      unlisten();
      looper.dispose();
      drums.dispose();
      instruments.dispose();
    };
  }, [notes, shift, changeSetup, arm]);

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

  const keysScroll = useRef<HTMLDivElement>(null);
  // a keyboard wider than the screen opens with middle C in the middle
  useEffect(() => {
    const el = keysScroll.current;
    if (el) el.scrollLeft = el.scrollWidth * MIDDLE_C - el.clientWidth / 2;
  }, []);

  const keyboard = midiStatus(midi);
  const typing = typingChoice ?? !keyboard.ok;
  /** Whether a computer key is a drum pad's just now: while the drums are open, and any key while one is being set up. */
  const padKey = (code: string) => drumsOpen && (armed !== null ? KEY_ROWS.flat().includes(code) : padForKey(setup, code) !== null);
  const typed = useRef({ typing, typedFrom, padKey });
  typed.current = { typing, typedFrom, padKey };
  // typing the piano: the home row plays from C, Z and X move it an octave; a key lets go of the note it started
  useEffect(() => {
    const sounding = new Map<string, number>();
    const release = () => {
      for (const pitch of sounding.values()) pianoRef.current.up(pitch);
      sounding.clear();
    };
    const onDown = (e: KeyboardEvent) => {
      const { typing, typedFrom, padKey } = typed.current;
      if (!typing || e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || padKey(e.code)) return;
      const step = OCTAVE_KEYS[e.code];
      const pitch = typedPitch(e.code, typedFrom);
      if (step) setTypedFrom(typedOctave(typedFrom, step));
      else if (pitch !== null && !sounding.has(e.code)) {
        sounding.set(e.code, pitch);
        pianoRef.current.down(pitch, KEY_VELOCITY);
      } else return;
      e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => {
      const pitch = sounding.get(e.code);
      if (pitch === undefined) return;
      sounding.delete(e.code);
      pianoRef.current.up(pitch);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', release);
    return () => {
      release();
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', release);
    };
  }, []);
  const keyboardSound = looper?.keyboardSound ?? 'piano';
  const samples = instruments?.state(keyboardSound) ?? 'loading';
  // the note editor, the mixer and the sheet share the place under the tracks: opening one closes the others
  const showSheet = (open: boolean) => {
    setSheetOpen(open);
    if (!open) return;
    setSheetUsed(true);
    setMixerOpen(false);
    setEditing(null);
  };
  const showMixer = (open: boolean) => {
    setMixerOpen(open);
    if (!open) return;
    setSheetOpen(false);
    setEditing(null);
  };
  const edit = (id: number | null) => {
    setEditing(id);
    if (id === null) return;
    setSheetOpen(false);
    setMixerOpen(false);
  };

  return (
    <>
      <Tooltips />
      <AppNav current="play" />
      {looper && <ProjectBar looper={looper} pads={setup.pads} />}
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
                data-tip={step < 0 ? 'Play the keyboard an octave lower' : 'Play the keyboard an octave higher'}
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
            aria-pressed={typing}
            aria-label="Play with the computer keyboard"
            data-tip={
              typing
                ? `Typing plays the piano: A to ; are the keys from C${typedFrom}, the row above the black keys. Z and X move an octave. Click to turn off`
                : 'Play the piano by typing: A to ; become piano keys. Good with no MIDI keyboard'
            }
            onClick={() => {
              setTypingChoice(!typing);
              saveTyping(localStorage, !typing);
            }}
          >
            <Icon name="typing" />
          </button>
        </div>
        <div className="zone center">
          {looper && (
            <LoopControls
              looper={looper}
              // while the drums are open their keys play pads, and while typing the piano its keys play notes
              taken={(code) => padKey(code) || (typing && (typedPitch(code, typedFrom) !== null || code in OCTAVE_KEYS))}
            />
          )}
        </div>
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
              aria-pressed={mixerOpen}
              aria-controls="mixer-panel"
              data-tip="Mixer: a fader, mute and solo for every track"
              onClick={() => showMixer(!mixerOpen)}
            >
              <Icon name="mixer" />
              <span className="label">Mixer</span>
            </button>
            <button
              type="button"
              className="toggle"
              aria-pressed={sheetOpen}
              aria-controls="sheet-panel"
              data-tip="Sheet: a track written as sheet music, to read and edit"
              onClick={() => showSheet(!sheetOpen)}
            >
              <Icon name="sheet" />
              <span className="label">Sheet</span>
            </button>
            <button
              type="button"
              className="toggle"
              aria-pressed={drumsOpen}
              aria-controls="drum-panel"
              data-tip="Drums: eight pads to play and record"
              onClick={() => {
                setDrumsOpen(!drumsOpen);
                if (!drumsOpen) setDrumsShown(true);
                arm(null);
              }}
            >
              <Icon name="pads" />
              <span className="label">Drums</span>
            </button>
          </div>
        </div>
      </div>
      {/* the drums open beside the tracks and the keyboard, which narrow to make room */}
      <div className="play-area">
        <div className="play-column">
          {looper && instruments && (
            <TrackView
              looper={looper}
              instruments={instruments}
              pads={setup.pads.map((pad) => soundLabel(pad.sound))}
              editing={editing}
              onEditing={edit}
            />
          )}
          {mixerOpen && looper && instruments && <Mixer looper={looper} instruments={instruments} />}
          <div className={sheetOpen ? 'sheet-slot open' : 'sheet-slot'}>
            {sheetUsed && looper && <TrackSheet looper={looper} />}
          </div>
          <main className="stage">
            {/* on a phone the keyboard is wider than the screen, so its keys can be tapped, and scrolls sideways */}
            <div className="stage-scroll" ref={keysScroll}>
              <div className="stage-keys">
                <LiveCanvas notes={notes} onDown={pianoDown} onUp={pianoUp} />
                {looper?.key && <ScaleMap scale={looper.key} />}
                {typing && <TypingMap octave={typedFrom} />}
              </div>
            </div>
            {looper?.beat?.left && (
              // remounted on every beat so its pulse plays again
              <p key={`${looper.beat.bar}.${looper.beat.beat}`} className="countdown" aria-live="assertive">
                {looper.beat.left}
              </p>
            )}
            <p className="held" aria-hidden="true">
              {held.length ? held.map(noteName).join('  ') : typing ? 'Click the keys or type to play' : 'Click a key to play'}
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
        <p className={keyboard.ok ? 'status' : 'status off'} role="status" data-tip={keyboard.detail}>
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
