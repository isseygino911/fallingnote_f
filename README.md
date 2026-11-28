# Falling Note — frontend

The browser player: library, falling notes over an 88-key keyboard, speed,
loop, seek, transpose with a sampled piano, and MIDI export. Talks to the
backend's `/api`.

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
