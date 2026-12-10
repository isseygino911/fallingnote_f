# Plan: a Studio a beginner can use

Written 2026-12-10, after an audit of `/play` as a first-time user. Goal: making
music should be smooth without a manual, hardware or DAW vocabulary. Slices, each
ending with tests, typecheck and build green.

## Slice 1 — done 2026-12-10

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

## Slice 2 — done 2026-12-10

- **Step grid for drum tracks.** A drum track's editor is `DrumGrid.tsx`: a row
  per pad, a cell per sixteenth; click toggles a hit, a drag fills or clears a
  run as one Undo, and a hit put in sounds. `loopEdit.ts` `barSteps`, `stepOf`,
  `setStep`. `LoopEditor.tsx` is the frame it shares with the note editor
  (name, length, undo, redo, close) and `useLoopEdit` the edit-then-one-step
  logic. `PianoRoll.tsx` no longer draws drum tracks.

## Slice 3 — done 2026-12-10

- **Starter beats.** The empty state offers four one-bar drum patterns
  (`starterBeats.ts`). A click makes the drum track at the beat's tempo and
  plays it round; it is not left armed, so Record starts a new track over it.
  Drums are matched to pads by name.

## Slice 4 — done 2026-12-10

- **Song key.** `Looper.key` (saved with the project, `scale.ts`), picked in
  the toolbar. The note editor dims the rows outside the scale and the
  keyboard shows a dot on each key in it. It marks; it does not snap or change
  notes (snapping new notes to the scale is a possible follow-up).

## Slice 5 — done 2026-12-10

- **Plain track names.** A new track is "Piano 1", "Violin 2", "Drums 3", not
  "Loop 1"; a sound change renames a track that still has that name
  (`trackName` in `looper.ts`). Existing tracks keep their names.
- **Phone layout.** Under 720px nothing is wider than the screen: the toolbar
  wraps, a track's header sits over a full-width lane, and the page scrolls.

## Slice 6 — done 2026-12-10

- **More sounds.** Electric piano, guitar, electric bass, synth pad and synth
  lead, from smplr's General MIDI soundfonts, levelled by measuring the loudest
  0.4 s of five notes against the existing sounds. Not done: an acoustic drum
  kit (smplr's drum machines are all electronic; it needs samples of our own).

## Slice 7 — done 2026-12-10

- **Import MIDI.** Open menu → Import MIDI… reads a Standard MIDI File into a
  project (`midiImport.ts`, `midiProject`): one track per channel of each
  track, sound by General MIDI program, channel 10 as drum pads.
- **Open in Studio.** More → Open in Studio on a song's falling notes hands
  its notes to the Studio as a one-track project (`openInStudio` in
  `Player.tsx`). Bars are counted at 120 BPM: finding the song's tempo, so its
  bars fall on its beat, is a follow-up.

## Slice 8 — done 2026-12-10

- **Select mode.** A toggle in the ruler's tools and in the note editor makes
  presses select as with ⇧ held (box-drag, tap to extend), so selecting works
  with no modifier key. Copy, Paste and Duplicate were already buttons in the
  section menu.
- **A phone-sized keyboard.** Under 720px the keyboard is 30px a white key,
  wider than the screen, opening on middle C; a swipe scrolls it and a tap plays.

## Slice 9 — done 2026-12-10

- **Mute only (user, 2026-12-10).** The per-track play/stop button and
  `Looper.toggleLayer` are gone; this replaces D3 of tracks-view.md.
- **Non-destructive quantize (user left the choice of next item to Claude).**
  A snapped note keeps `late`, how far after its tick it was played; Quantize
  snaps from the played time and "Original timing" restores it
  (`Looper.unquantizeLayer`). Older saves load unchanged: their notes have no
  `late`, so there is nothing to restore for them.
- **Swing.** Off, Light, Medium, Heavy, saved with the project; a delay at
  playback and in exports, never a change to the notes.
- The toolbar is two rows below 1900px: with Swing and Key its display no
  longer fits three zones across (it overflowed after Key was added).

## Deferred (user, 2026-12-10)

- **Projects kept on the backend**: not now. With no accounts every project
  would be shared; revisit when the app has them.
- **An acoustic drum kit**: skipped for now. It needs sample files of our own.

Nothing else is open in this plan.

## Decisions (user)

- 2026-12-10: arm, mute and solo stay icons with tooltips, not the letters R, M, S.
- 2026-12-10: a track has Mute only, no play/stop of its own (replaces D3 of tracks-view.md).
- 2026-12-10: which larger item came next was left to Claude; quantize and swing were taken, as they
  needed nothing from outside the app.
- 2026-12-10: server-side projects and an acoustic drum kit are deferred (see Deferred above).
