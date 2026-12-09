# Tonika — frontend

One React app for the whole of Tonika. It talks to the backend's `/api`.

| Address | Page |
|---|---|
| `/` | **Songs**: the library. Add a song from a YouTube link or a file, rename, delete. |
| `/song/<id>` | **Falling notes** over an 88-key keyboard: speed, seek, loop A/B, transpose with a sampled piano, note names, MIDI export. |
| `/song/<id>/sheet` | **Sheet music**: the song as a two-staff piano score, drawn with Verovio. The notes sounding now are highlighted and kept in view; tap a note to jump there. Speed, seek, PDF download (A4, 300 dpi), and Remake score under More. The score takes about half a minute to make the first time. |
| `/transpose` | **Transpose a sheet**: upload a sheet, change its key, download a PDF or MEI. Nothing is stored and there is no audio. |
| `/play` | **Studio**: a USB MIDI keyboard and eight drum pads, live. Each key lights on the keyboard and its note rises while held. |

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

- Plays a USB MIDI keyboard live. Every MIDI input is used, including ones
  plugged in later.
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
- Loop bar: **Tempo** (− / number / +, 40–240 BPM, default 90; loops follow a
  change). **Time signature** (2/4, 3/4, 4/4, 6/8) is locked while any layer
  exists. **Quantize** (Off, 1/4, 1/8, 1/16; default 1/8) snaps where notes
  start and keeps how long they were held. **Metronome** (on by default)
  accents the downbeat, and beat 4 in 6/8. **Count-in** (on by default) is one
  bar. The beat counter shows bar.beat.
- **Record**: with nothing playing, a count-in (when on) then recording from
  bar 1. With loops playing, recording starts at the next bar line. The button
  reads **Cancel** during the count-in and **Done** while recording. Done rounds
  the length up to whole bars, and the new layer starts looping at the next bar
  line.
- What is recorded is what is heard: the octave shift and the sustain pedal are
  included. A note still sounding at the loop's end is cut there. A note struck
  up to a sixteenth early counts as the downbeat.
- Layers: as many as wanted, all in step. Each is a chip with play/stop (a
  stopped layer comes back in at the next bar line), its name **Loop N · K
  bars** or **Drums N · K bars** (click to rename), and **×** to delete. Loop
  notes rise in green; a drum-only layer is violet.
- The transport reads Play, Stop, Record, Loop. **Play all** restarts every
  layer from bar 1. **Stop all** stops everything, including the metronome and
  a recording. **Space** does either, unless a button or the sheet has the
  focus. **Loop** sends Play back to bar 1 at the song's end instead of
  stopping there; it is also lit while selected bars loop, and clicking it
  then ends that loop.
- **Mixer** and **Sheet** share the place under the tracks: opening one closes
  the other. The mixer ends with a **Master** fader for everything heard; it
  is applied to the WAV too, and is back at full on the next visit.
- Deleting a track can be undone with the tracks' **Undo**, or ⌘Z.
- **New** in the top bar clears the tracks for an empty song, after asking.
- Nothing is saved: layers are gone when the page is left.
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
  pedal, `octaveShift.ts` the −8/+8 shift. The loop bar: `LoopBar.tsx` is the
  bar, `looper.ts` the layers, transport, metronome and recording, `loops.ts`
  the meters, quantize and turning a recording into a loop. The drums:
  `DrumPanel.tsx` is the panel, `drumKits.ts` the kits and their sounds,
  `drumSetup.ts` the pads' sounds, keys and MIDI notes (saved), `drums.ts` the
  smplr drum machines.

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
