# Studio conventions: remaining items

Decisions (2026-12-09): the Sheet becomes a view of the selected track; MP3
export may add an encoder dependency; a click on the ruler sets where Play
starts (drag or ⇧/⌘-click selects); the track "Ped" stays, renamed Sustain.

Slices, each ending with tests and build green:

1. Track engine (`looper.ts`, `loopStore.ts`): undo/redo over every track
   edit including recording and note edits; Add track and record-arm
   (recording goes into the armed track); duplicate; quantize a track;
   semitone transpose; pan and reverb amount per track; metronome level;
   time signature change after recording.
2. Audio (`clock/`): a channel per track (pan, reverb send, level meter) and
   a master meter, samples shared between channels.
3. Track and mixer UI: the new controls, ruler click, zoom and smooth
   scroll, tap tempo, Back to start, octave row, Sustain, shortcuts.
4. Note editor: velocity, selecting several notes, undo through the looper.
5. Sheet as a view of the selected track; the separate sheet song, its
   player and Write mode go.
6. Project bar: file actions out of the site menu, "Projects", unsaved
   marker, Open warning, MP3 export.
7. Layout: Tracks always shown (chip row and toggle go), stage shrinks while
   not playing live.

Status (2026-12-10): all seven slices are built, with tests and build green.
A follow-up the same day closed what the first pass left open: the timeline
scrolls smoothly (a lane draws one bar more than is shown and slides); the
time signature changes after bars are deleted and is undone by Undo; the open
project's name is kept across reloads, so "Edited" compares against the saved
project; and the Sheet's old own song (`tonika.sheet`) is adopted as a track.
Nothing is left open.
