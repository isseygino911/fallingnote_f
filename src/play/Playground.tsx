import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as Tone from 'tone';
import { AppNav } from '../AppNav.tsx';
import type { SampleState } from '../clock/piano.ts';
import { createPiano } from '../clock/piano.ts';
import { animateKeyboard } from '../player/animate.ts';
import { drawFrame } from '../player/render.ts';
import { longestNote } from '../player/visible.ts';
import { noteName } from '../shared/key.ts';
import { Dampers } from './dampers.ts';
import { LiveNotes } from './liveNotes.ts';
import { LoopBar } from './LoopBar.tsx';
import { Looper } from './looper.ts';
import type { MidiStatus } from './midi.ts';
import { listenToMidi } from './midi.ts';
import type { Octave } from './octaveShift.ts';
import { OctaveShift } from './octaveShift.ts';

/** Seconds a released note is kept: the renderer shows 3 s above the keyboard, so by then it is gone. */
const KEEP = 3;

const seconds = () => performance.now() / 1000;
const frequency = (pitch: number) => Tone.mtof(pitch as Tone.Unit.MidiNote);

function midiMessage(status: MidiStatus): string {
  switch (status.kind) {
    case 'connecting':
      return 'Looking for MIDI keyboards…';
    case 'unsupported':
      return 'This browser cannot read MIDI keyboards. Open Tonika in Chrome or Edge.';
    case 'denied':
      return 'MIDI access was blocked. Allow it in the site settings, then reload.';
    case 'ready':
      return status.inputs.length
        ? `Connected: ${status.inputs.join(', ')}`
        : 'No MIDI keyboard connected. Plug one in by USB.';
  }
}

const SOUND_STATUS: Record<SampleState, string> = {
  loading: 'Loading piano…',
  ready: 'Sampled piano',
  error: 'Piano samples failed to load',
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
  const [octave, setOctave] = useState<Octave>(0);
  const [midi, setMidi] = useState<MidiStatus>({ kind: 'connecting' });
  const [samples, setSamples] = useState<SampleState>('loading');
  const [soundOn, setSoundOn] = useState(() => Tone.getContext().state === 'running');
  const [held, setHeld] = useState<number[]>([]);
  const [looper, setLooper] = useState<Looper | null>(null);
  const [, looperChanged] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    let ready = false;
    const piano = createPiano((state) => {
      ready = state === 'ready';
      setSamples(state);
    });
    const looper = new Looper((note, length, time) => {
      if (ready) piano.sampler.triggerAttackRelease(frequency(note.pitch), length, time, note.velocity);
      const draw = Tone.getDraw();
      draw.schedule(() => notes.press(note.pitch, note.velocity, seconds(), true), time);
      draw.schedule(() => notes.release(note.pitch, seconds(), true), time + length);
    }, looperChanged);
    setLooper(looper);
    const dampers = new Dampers();
    const stop = (pitch: number) => {
      looper.noteOff(pitch);
      if (ready) piano.sampler.triggerRelease(frequency(pitch), Tone.immediate());
    };
    const unlisten = listenToMidi((event) => {
      const now = seconds();
      if (event.kind === 'on') {
        const pitch = shift.press(event.pitch);
        if (pitch === null) return;
        notes.press(pitch, event.velocity, now);
        dampers.press(pitch);
        looper.noteOn(pitch, event.velocity);
        if (ready) piano.sampler.triggerAttack(frequency(pitch), Tone.immediate(), event.velocity);
      } else if (event.kind === 'off') {
        const pitch = shift.release(event.pitch);
        if (pitch === null) return;
        notes.release(pitch, now);
        if (dampers.release(pitch)) stop(pitch);
      } else {
        dampers.setPedal(event.down).forEach(stop);
      }
      setHeld(notes.held());
    }, setMidi);
    return () => {
      unlisten();
      looper.dispose();
      piano.dispose();
    };
  }, [notes, shift]);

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

  return (
    <>
      <AppNav current="play" />
      <div className="bar">
        <p className={midi.kind === 'ready' && midi.inputs.length ? 'midi-status' : 'midi-status off'} role="status">
          {midiMessage(midi)}
        </p>
        <div className="group" role="group" aria-label="Octave">
          {([-1, 1] as const).map((step) => (
            <button
              key={step}
              type="button"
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
        {soundOn ? (
          <p className="sound-status">{SOUND_STATUS[samples]}</p>
        ) : (
          // the window listener above starts the sound; this button is where to click
          <button type="button" className="primary">
            Turn on sound
          </button>
        )}
      </div>
      {looper && <LoopBar looper={looper} />}
      <main className="stage">
        <LiveCanvas notes={notes} />
        <p className="held" aria-hidden="true">
          {held.length ? held.map(noteName).join('  ') : 'Play a key'}
        </p>
      </main>
    </>
  );
}
