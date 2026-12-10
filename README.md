# Tonika — frontend

One React app for the whole of Tonika. It talks to the backend's `/api`.

| Address | Page |
|---|---|
| `/` | **Songs**: the library. Add a song from a YouTube link or a file, rename, delete. |
| `/song/<id>` | **Falling notes** over an 88-key keyboard: speed, seek, loop A/B, transpose with a sampled piano, note names, MIDI export. |
| `/song/<id>/sheet` | **Sheet music**: the song as a two-staff piano score, drawn with Verovio. The notes sounding now are highlighted and kept in view; tap a note to jump there. Speed, seek, PDF download (A4, 300 dpi), and Remake score under More. The score takes about half a minute to make the first time. |
| `/transpose` | **Transpose a sheet**: upload a sheet, change its key, download a PDF or MEI. Nothing is stored and there is no audio. |
| `/play` | **Studio**: play the piano on screen, by typing or from a USB MIDI keyboard, with eight drum pads, and record it into tracks. Each key lights on the keyboard and its note rises while held. |

`?t=<seconds>` on a song address opens it at that position.

## Navigation

- Outside a song, the main menu: **Tonika | Songs | Sheets | Transpose | Studio**.
- Inside a song, a song header replaces it: back to Songs, the title, and the
  tabs **Falling notes | Sheet music**. Switching tabs keeps the playback
  position (the link carries it as `?t=<seconds>`). The playback controls are
  the row below.
- Moving between pages never reloads the site, and Back and Forward work.
  `src/router.ts` does this with `history.pushState`; write links between pages
  with its `<Link>`, and build their addresses with `src/routes.ts`.

## Transpose a sheet

- Add a `.musicxml`/`.xml` file (read in the browser), an `.mxl`, a
  `.mid`/`.midi` (becomes a two-staff piano score), a `.pdf`, or pictures
  (`.png`, `.jpg`). PDFs and pictures are read by Audiveris on the backend,
  which takes seconds to minutes; Cancel stops it. Several pictures are the
  pages of one sheet, in the order added (they are joined into a PDF of
  300 dpi pages, never scaled).
- The panel beside the preview (above it on a narrow screen) shows the key it
  found. Correct it with From, pick To, or step in semitones; Nearest, Up and
  Down choose the octave. Edit the title if you like, and pick the parts and
  their clefs.
- The preview redraws in the new key. Download PDF (A4) or MEI (MuseScore 4.2+
  opens it; Verovio cannot write MusicXML). New sheet starts over.

## Play

- Sounds for the keyboard and each track: Piano, Steinway grand, Electric
  piano, Guitar, Electric bass, Double bass, Violin, Strings, Mellotron violins,
  Synth pad and Synth lead (`clock/sounds.ts`; the newer five are General MIDI
  soundfonts through smplr). `LEVELS` in `clock/instruments.ts` brings them to
  about the same loudness.
- Three ways to play, all recorded alike. **On screen**: press a key of the
  keyboard at the bottom (lower on the key is louder; drag to run over keys).
  **Typing** (the keyboard button in the toolbar): A to ; are the keys from C4
  and the row above them the black keys, Z and X move an octave; it is on by
  itself while no MIDI keyboard is connected, and a choice made with the
  button is kept (`tonika.typing`). While it is on, K and L are piano keys,
  not the metronome and loop shortcuts. **MIDI**: every input is used,
  including ones plugged in later.
- Every control explains itself in a tooltip when the pointer rests on it or
  the keyboard focuses it, with its shortcut. A control gets one with
  `data-tip` (and `data-key`); `src/Tooltips.tsx` shows them, and
  `src/Icon.tsx` holds the line icons the buttons use in place of words.
- Each key lights on the 88-key keyboard and leaves a bar that grows upward
  while held, then floats away. Notes below middle C are blue, the rest amber.
  Held note names show large at the top.
- Sound is the same sampled piano as the player, with velocity and the sustain
  pedal (CC64). The **Keyboard** menu also has a **Steinway grand**: a
  larger recording (57 MB of samples in `public/samples/steinway`, from the
  CC0 Versilian Community Sample Library) with
  its own samples for notes struck with the pedal down and for the damper
  falling as a key comes up.
- Octave buttons in the bar: **−8** (8vb) plays every key an octave lower,
  **+8** (8va) an octave higher. Only one is on; clicking the lit one turns it
  off. A key held when the shift changes still stops the note it started. Notes
  pushed past A0–C8 are ignored.
- Toolbar: **Tempo** (− / number / +, 40–240 BPM, default 90; **Tap tempo**
  under it sets it from taps). **Time signature** (2/4, 3/4, 4/4, 6/8) can
  change with tracks recorded: the notes stay where they are in time and the
  bar lines move (bars deleted from the song and trims are made real first);
  Undo takes it back, and it is locked only while recording. **Quantize** (Off, 1/4, 1/8,
  1/16; default 1/8) snaps where notes start and keeps how long they were
  held. The **metronome** (on by default) accents the downbeat, and beat 4 in
  6/8. **Count-in** (1234, on by default) is one bar. The beat counter shows
  bar.beat.
- The transport reads Back to start, Play, Stop, Record, Loop. **Play** starts
  every track from the start marker and **Stop** stops everything, including a
  recording. **Loop** sends Play back to bar 1 at the song's end; it is also
  lit while selected bars loop, and clicking it then ends that loop. Keys:
  **Space** play/stop, **R** record, **L** loop, **K** metronome, **Home** back
  to bar 1; a key that is a drum pad's while the drums are open plays the pad.
- **Record**: with nothing playing, a count-in (when on) then recording from
  the start marker. With tracks playing, recording starts at the next bar
  line. The button reads **Cancel** during the count-in and **Done** while
  recording. What was played becomes a new track of whole bars, or goes into
  the track armed with **R**, beside the notes it has.
- What is recorded is what is heard: the octave shift and the sustain pedal are
  included. A note still sounding at the take's end is cut there. A note struck
  up to a sixteenth early counts as the downbeat.
- A new track is named for what it plays and its number ("Piano 1", "Violin 2",
  "Drums 3"); changing its sound renames it, unless you gave it a name.
- Under 720px wide the Studio is one scrolling column: the toolbar wraps, each
  track's controls sit over its lane, which gets the whole width, and the
  keyboard is at the bottom of the page, its keys a fingertip wide: it opens
  on middle C and a sideways swipe scrolls it.
- Tracks: each row has a grip to reorder it, its name (click to
  rename), **R** (record into it), **M**, **S**, its sound, its level, and a
  **⋯** menu: Sustain (every note rings on to the end of its bar), Octave,
  Transpose in semitones, Quantize to the grid, Duplicate and Delete.
  **+ Track** and **+ Drum track** add an empty, armed track.
- The ruler: click a bar to play from it; drag over bars, or ⇧/⌘-click, to
  select them for Loop, Copy, Paste and Delete. **− +** zoom from 4 to 64 bars
  in view; the scrollbar, a sideways swipe or ⇧-wheel scrolls smoothly, and
  the view turns a page when the playhead leaves it. **↶ ↷** undo and redo (⌘Z, ⇧⌘Z) every change to the tracks:
  recordings, note edits from the note editor and the sheet, and deletes,
  moves, trims, copies and pastes.
- With no tracks yet, **Start with a beat** offers drum patterns (Pop, Hip-hop,
  House, Rock; `starterBeats.ts`). One click makes a drum track of that beat at
  its tempo in 4/4 and plays it round with Loop on, to play along to; one Undo
  takes it back. Each drum goes to the pad named for it, so changed pads are
  respected, and a kit with no clap claps on its snare.
- **Key** in the toolbar (Any, or one of the 24 major and minor keys;
  `scale.ts`) is the scale the song uses. The note editor dims the rows outside
  it and the keyboard gets a dot on each of its keys. It changes no note, and
  is saved with the project.
- **Select** (the dashed-box button in the ruler's tools and in the note
  editor) makes presses select as with ⇧ held: drag a box over bars or notes,
  or tap them one by one. It is how to select on a touch screen.
- Quantize keeps what you played: a note snapped to the grid, while recording
  or by a track's **Quantize**, remembers how far it was moved (`late` on the
  note). Quantize again snaps from where it was played, and **Original
  timing** in the track's menu puts it back. Moving a note in time by hand
  makes that its timing.
- **Swing** in the toolbar (Off, Light, Medium, Heavy) plays the off-beat
  eighths late, in Play and in exports (`swingDelay` in `loops.ts`); the notes
  stay where they are written, and 6/8 does not swing.
- Mute is the one way to silence a track; tracks have no play/stop of their own.
- Step grid (a drum track's editor): a row for each pad and a cell for each
  sixteenth. Click a cell to put a hit there or take it out; drag along a row
  to fill or clear a run, which is one Undo. **+ Drum track** opens it.
- Note editor (click a track's lane): click to add, drag to move or resize,
  ⇧-click or ⇧-drag to select several notes, which move, delete and take a
  **Velocity** together; a soft note is drawn fainter.
- The **note editor**, **Mixer** and **Sheet** share the place under the tracks:
  opening one closes the others. A new track opens in the note editor. A mixer
  strip has the track's fader beside its level meter, **Pan**,
  **Rev** (how much of it goes to the reverb), M, S and its sound; then the
  **Click** level and the **Master** fader with its meter. A fader is a gain on
  the track's channel (squared, `faderGain`), so it changes how loud a track is
  and not how hard its notes were struck; a limiter on the master keeps layered
  tracks from clipping, in exports too. A MIDI export writes a track's volume
  into its notes. Master is applied to exports too, and is back at full on the
  next visit.
- **Sheet** shows one track (chosen in its header; drum tracks have none) as a
  score from the start of its clip. Editing it edits the track's notes; a note
  the edit leaves alone keeps its recorded timing and strength. The main
  transport plays it, and a click on a bar plays from there.
- The **project bar** under the main menu: name, **Save**, **New**, **Open**
  (projects are kept in localStorage under `tonika.songs`), an **Edited** mark
  while changes are not saved, and export as **WAV**, **MP3** (192 kbps, encoded
  by `@breezystack/lamejs`, LGPL-3.0, fetched on first use) or **MIDI**. The
  tracks on the page are also kept across reloads, with the name of the open
  project (`tonika.project`). A song the Sheet once kept on its own
  (`tonika.sheet`) is adopted as a track named Sheet the first time the Studio
  opens.
- **Import MIDI…** in the project bar's Open menu opens a `.mid` file as a
  project named after it (`midiImport.ts`): its tempo and meter (4/4 when the
  meter is not one of ours), and a track for each instrument, with the sound
  nearest its General MIDI program. Channel 10 becomes drum tracks of the pads
  its drums match; other drums are left out. Tempo changes after the first
  are not followed.
- **Open in Studio** under More on a song's falling notes opens that song in
  the Studio as a project of one track, to add tracks to; it replaces the
  project open there after asking. The song's tempo is not known, so its bars
  are counted at 120 BPM and do not follow its beat.
- Drums: the **Drums** button in the top bar opens a side panel of eight pads,
  5–8 on top and 1–4 below. It opens to the right of the keyboard, which narrows
  to make room; under 720px wide it opens under the keyboard instead. It starts
  closed on each visit. Hit a pad by click, by its computer key (default A S D F
  bottom, Q W E R top; these work only while the panel is open), or by a MIDI pad
  (these work while it is closed too). Hits flash the pad; they are not drawn on
  the rising notes.
- **Kit** (TR-808, Casio-RZ1, LM-2, MFB-512, Roland CR-8000) fills all eight
  pads. Each pad's own sound can be changed from its menu to any sound of any kit.
- Samples come from smplr's DrumMachine, loaded from smpldsnds.github.io the
  first time a kit is used. Pads are silent while a kit loads; the status line
  shows **Loading drums…**, or **Drum samples failed to load**.
- **Set up keys & pads**: click a pad, then press a computer key or hit a MIDI
  pad to assign it. The key map shows each assignment. **Esc** cancels;
  **Reset keys & pads** restores the defaults. Saved in localStorage under
  `tonika.drums`.
- MIDI drums: notes on channel 10 are drums: 36 kick, 38 snare, 42 closed hat,
  46 open hat, 39 clap, 45 low tom, 50 high tom, 49 crash, for pads 1–8. A note
  learned in set-up plays its pad on any channel, and no longer plays piano.
- Loops: recording keeps drum hits with the piano notes. A take of only drum
  hits becomes a **Drums N** layer. Drum loops play each pad's current sound, so
  changing a pad's sound changes every loop that uses it.
- Needs Web MIDI: Chrome or Edge, on localhost or HTTPS (Safari has none).
  Browsers start sound only after a click or key press on the page, so a
  **Turn on sound** button shows until then.
- Code: `src/play/`. `Playground.tsx` is the page, `midi.ts` reads MIDI messages
  and inputs, `liveNotes.ts` keeps the notes played, `dampers.ts` the sustain
  pedal, `octaveShift.ts` the −8/+8 shift. `LoopBar.tsx` is the transport,
  `looper.ts` the tracks, transport, metronome, recording and undo, `loops.ts`
  the meters, quantize and turning a recording into a loop. `TrackView.tsx`
  is the tracks, `PianoRoll.tsx` the note editor, `DrumGrid.tsx` the step grid
  (both in the frame of `LoopEditor.tsx`), `Mixer.tsx` the mixer,
  `TrackSheet.tsx` and `trackSheet.ts` turn a track into the sheet
  `SheetPanel.tsx` edits, `ProjectBar.tsx` and `exportSong.ts` save and export.
  `src/clock/desk.ts` is the audio desk: a channel per track (pan, reverb
  send, meter) and the master meter; a sound's samples are shared by every
  channel that plays it. The drums: `DrumPanel.tsx` is the panel,
  `drumKits.ts` the kits and their sounds, `drumSetup.ts` the pads' sounds,
  keys and MIDI notes (saved), `drums.ts` the smplr drum machines.

## Layout of `src/`

| Folder | Holds |
|---|---|
| `library/`, `play/`, `player/`, `sheet/`, `transpose/` | one folder per page |
| `api/` | every backend call; `base.ts` builds each address from `API_URL` |
| `clock/` | playback: the recording, the loop; `piano.ts` is the sampled piano, shared by the player and Play |
| `shared/` | note and song types, key logic, MIDI export; `types.ts` and `key.ts` are copies of the backend's `shared/`, so change both together |
| `src/` itself | `App.tsx`, `router.ts`, `routes.ts`, and what several pages use: `AppNav`, `SongHeader`, `Menu`, `SeekBar`, `format.ts`, `styles.css` |

Verovio and the PDF library are in files of their own in `dist/assets/` and are
downloaded only when a score or a PDF is first needed.

## Setup and run

```sh
npm install
npm run dev        # Vite on port 5173, proxies /api to the backend on localhost:3001
npm test
npm run typecheck
npm run build      # static site in dist/
```

## Where the backend is: `VITE_API_URL`

By default the app calls `/api/…` on the address it was opened from, which is
right when the backend serves the site or sits behind the same address (and in
`npm run dev`, through the proxy).

When the backend is somewhere else, set `VITE_API_URL` to its origin, without a
trailing slash, **when building**:

```sh
VITE_API_URL=https://api.example.com npm run build
```

or put the line `VITE_API_URL=https://api.example.com` in `frontend/.env`. The
backend must then allow the site's origin: start it with `ALLOWED_ORIGIN` set
to the site's address (for example `ALLOWED_ORIGIN=https://tonika.example.com`).

## Deploy to Hostinger

1. `npm run build` (with `VITE_API_URL` set if the backend is at another
   address).
2. In hPanel's File Manager, upload **everything inside** `dist/` to
   `public_html/`, including the hidden `.htaccess` file. Turn on "show hidden
   files" to see that it arrived; an upload that skips dot-files leaves it
   behind, so upload it by hand if it is missing.

`.htaccess` (from `public/.htaccess`) sends every address that is not a file to
`index.html`, except under `/assets/`, where a missing file stays a 404. Without it, opening or reloading `/song/<id>` or `/transpose`
directly gives Hostinger's 404 page. The site must be at the root of its
domain or subdomain, not in a sub-folder.
