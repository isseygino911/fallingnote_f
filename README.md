# Tonika — sheet music frontend

Shows a song from the Tonika player as a two-staff piano score. It asks
the sheet backend to make the score (about half a minute the first time, with
progress on screen), draws every page with Verovio, plays the original
recording, highlights the notes sounding now and scrolls to keep them in view.
Speed, seek, tap a note to jump there, PDF download (A4, 300 dpi), and Remake score under More.

Opened from the player's "Sheet music" tab, at `#/song/<id>`. Talks to the
sheet backend's `/api/sheets/…`.

## Navigation

The player and this app share one layout, so they read as one app:

- Inside a song, the top row is the song header: back to Songs, the title, and
  the tabs Falling notes | Sheet music. The other tab opens the same song in the
  other app at the position you were at (`#/song/<id>?t=<seconds>`). The
  playback controls are the row below.
- Everywhere else, the top row is the main menu: Tonika | Songs | Transpose a
  sheet. Songs is the player's library.

`src/AppNav.tsx`, `src/SongHeader.tsx`, `src/Menu.tsx` and the block of
`src/styles.css` marked as shared are copies of the player's, apart from the
route imports.

## Transpose a sheet

`#/transpose` ("Transpose a sheet" in the main menu) changes the key of a sheet you upload and downloads it as a PDF. Nothing
is stored and there is no audio.

- Add a `.musicxml`/`.xml` file (read in the browser), an `.mxl`, a `.mid`/`.midi`
  (becomes a two-staff piano score), a `.pdf`, or pictures (`.png`, `.jpg`). The
  last three are read by Audiveris on the backend, which takes seconds to minutes;
  Cancel stops it. Several pictures are the pages of one sheet, in the order added
  (they are joined into a PDF of 300 dpi pages, never scaled).
- The panel beside the preview (above it on a narrow screen) shows the key it
  found. Correct it with From, pick To, or step in semitones; Nearest, Up and Down
  choose the octave. Edit the title if you like, and pick the parts and their clefs.
- The preview redraws in the new key. Download PDF (A4) or MEI (MuseScore 4.2+ opens
  it; Verovio cannot write MusicXML). New sheet starts over.

Needs the backend's `POST /api/convert` for everything except MusicXML.

`src/clock/` is a trimmed copy of the main frontend's `src/clock/` (no loop).

## Setup and run

```sh
npm install
npm run dev     # Vite on port 5174, proxies /api to the sheet backend on localhost:3011
npm test
npm run typecheck
npm run build   # static site in dist/
```

The sheet backend (3011) and the main backend (3001) must both be running.

## Deploy

Run `npm run build`, then either:

- start the sheet backend with `WEB_DIST` set to this repo's `dist/` folder, so
  it serves the page and the API from one address (the usual way), or
- upload the contents of `dist/` to a web host that forwards `/api` to the
  sheet backend.

Pages use `#/…` links, so no server rewrite rules are needed. Verovio is in its
own file in `dist/assets/` and is downloaded only once a score is ready.

## The links between the two apps

The player's "Sheet music" tab opens `<sheet url>#/song/<id>` in the same tab, and
its "Transpose a sheet" menu entry opens `<sheet url>#/transpose`.
This app's "Falling notes" tab returns to `<player url>#/song/<id>` and its Songs
links to `<player url>`; the player
URL defaults to this host on port 5173 and is set with `VITE_PLAYER_URL` (with
its trailing slash) when building this app.
The sheet URL defaults to port 3011 on the host the player was opened from. To
point it elsewhere, set `VITE_SHEET_URL` (with its trailing slash) when
building or running the main frontend, for example in `frontend/.env`:

```sh
VITE_SHEET_URL=http://localhost:5174/    # the sheet dev server
```
