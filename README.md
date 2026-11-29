# Tonika — frontend

One React app for the whole of Tonika. It talks to the backend's `/api`.

| Address | Page |
|---|---|
| `/` | **Songs**: the library. Add a song from a YouTube link or a file, rename, delete. |
| `/song/<id>` | **Falling notes** over an 88-key keyboard: speed, seek, loop A/B, transpose with a sampled piano, note names, MIDI export. |
| `/song/<id>/sheet` | **Sheet music**: the song as a two-staff piano score, drawn with Verovio. The notes sounding now are highlighted and kept in view; tap a note to jump there. Speed, seek, PDF download (A4, 300 dpi), and Remake score under More. The score takes about half a minute to make the first time. |
| `/transpose` | **Transpose a sheet**: upload a sheet, change its key, download a PDF or MEI. Nothing is stored and there is no audio. |

`?t=<seconds>` on a song address opens it at that position.

## Navigation

- Outside a song, the main menu: **Tonika | Songs | Transpose a sheet**.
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

## Layout of `src/`

| Folder | Holds |
|---|---|
| `library/`, `player/`, `sheet/`, `transpose/` | one folder per page |
| `api/` | every backend call; `base.ts` builds each address from `API_URL` |
| `clock/` | playback: the recording, the sampled piano, the loop |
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
