# Plan: a Studio a beginner can use

Written 2026-12-10, after an audit of `/play` as a first-time user. Goal: making
music should be smooth without a manual, hardware or DAW vocabulary. Slices, each
ending with tests, typecheck and build green.

## Slice 1 — done 2026-12-10 (uncommitted)

- **Play without hardware.** The keyboard on screen plays (press, drag, lower on
  a key is louder), and typing plays (A to ; from C4, Z/X octave; on by itself
  while no MIDI keyboard is connected). `player/keyboard.ts` `pitchAt`,
  `play/typingKeys.ts`; MIDI, pointer and typed keys share one path in
  `Playground.tsx`.
- **Tooltips and icons.** `src/Tooltips.tsx` shows `data-tip` (+ `data-key`) on
  hover and keyboard focus; every `title` in `src/play` became one.
  `src/Icon.tsx` holds the line icons: Save, New, Open, undo, redo, zoom, arm,
  mute, solo, delete, close, more are icons now.
- **Mixer correctness.** A fader is a channel gain (`faderGain`), not a velocity
  scale; a limiter sits on the master, live and in exports; faders move in 1%.
- **One panel at a time.** Note editor, Mixer and Sheet share the slot under the
  tracks; the note editor grows into the room. A new track opens in the editor.
- The empty state says how to make a first track with no MIDI keyboard.

## Slice 2 — done 2026-12-10 (uncommitted)

- **Step grid for drum tracks.** A drum track's editor is `DrumGrid.tsx`: a row
  per pad, a cell per sixteenth; click toggles a hit, a drag fills or clears a
  run as one Undo, and a hit put in sounds. `loopEdit.ts` `barSteps`, `stepOf`,
  `setStep`. `LoopEditor.tsx` is the frame it shares with the note editor
  (name, length, undo, redo, close) and `useLoopEdit` the edit-then-one-step
  logic. `PianoRoll.tsx` no longer draws drum tracks.

## Slice 3 — done 2026-12-10 (uncommitted)

- **Starter beats.** The empty state offers four one-bar drum patterns
  (`starterBeats.ts`). A click makes the drum track at the beat's tempo and
  plays it round; it is not left armed, so Record starts a new track over it.
  Drums are matched to pads by name.

## Next slices, in order

4. **Song key**: a key and scale for the project; the note editor shades the
   notes outside it and can snap to it; the on-screen keys mark it.
5. **Narrow screens and touch**: the toolbar and panels under 720px; visible
   buttons for what needs ⇧/⌘/⌥ today.
6. **Plain words**: tracks named for their sound ("Piano 1"), not "Loop 1"; one
   way to silence a track (Mute), not two.
7. **More sounds**: a synth, a pad, electric bass, guitar, an acoustic kit.
8. **Non-destructive quantize and swing; MIDI import and "Open in Studio" from
   Songs; projects kept on the backend.**

## Decisions (user)

- 2026-12-10: arm, mute and solo stay icons with tooltips, not the letters R, M, S.
