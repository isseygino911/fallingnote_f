# Tonika — player frontend

The browser player: the song library, falling notes over an 88-key keyboard,
speed, loop, seek, transpose with a sampled piano, and MIDI export. Talks to
the backend's `/api`.

## Navigation

- Outside a song, the main menu: **Tonika | Songs | Transpose a sheet**.
  Songs is this app's library (`#/`); Transpose a sheet opens the sheet app
  (`sheet-frontend`, port 3011, or `VITE_SHEET_URL`).
- Inside a song (`#/song/<id>`), a song header replaces the main menu: back to
  Songs, the title, and the tabs **Falling notes | Sheet music**. Sheet music
  is the same song in the sheet app. Switching tabs keeps the playback
  position: the link carries it as `#/song/<id>?t=<seconds>`.
- The row under the header holds the playback controls; **More** holds MIDI
  export, the Left/Right colour legend and the sound status.

`AppNav.tsx`, `SongHeader.tsx`, `Menu.tsx` and the shared block in
`styles.css` are copies of the sheet app's, apart from the route imports, so
change both together.

`src/shared/` holds the note/song types and key logic; `types.ts` and
`key.ts` are copies of the backend's `shared/`, so change both together.

## Setup and run

```sh
npm install
npm run dev     # Vite on port 5173, proxies /api to localhost:3001
npm test
npm run build   # static site in dist/
```

## Deploy

Run `npm run build`, then upload the contents of `dist/` to the website's
file manager. Pages use `#/…` links, so no server rewrite rules are needed.
