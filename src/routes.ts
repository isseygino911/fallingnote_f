export const LIBRARY_HREF = '#/';

/** A song hash: the encoded id, then an optional query. */
const SONG_HASH = /^#\/song\/([^?]+)(?:\?(.*))?$/;

/** A song's page, opening at `time` seconds when that is a whole second or more. */
export function songHref(id: string, time = 0): string {
  const seconds = Math.floor(time);
  return `#/song/${encodeURIComponent(id)}${seconds > 0 ? `?t=${seconds}` : ''}`;
}

/** The sheet music app, which runs next to this one on its own port. */
const sheetUrl = (): string =>
  import.meta.env.VITE_SHEET_URL ?? `${location.protocol}//${location.hostname}:3011/`;

/** A song's page in the sheet music app. */
export const sheetHref = (id: string, time?: number) => `${sheetUrl()}${songHref(id, time)}`;

/** The sheet music app's page that transposes an uploaded sheet. */
export const transposeSheetHref = () => `${sheetUrl()}#/transpose`;

/** The song the URL hash points at, or null for the library. */
export function songIdFromHash(hash: string): string | null {
  const match = SONG_HASH.exec(hash);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    // malformed escape, e.g. "#/song/%"
    return null;
  }
}

/** The playback position a song hash carries, in seconds; 0 when it carries none. */
export function timeFromHash(hash: string): number {
  const query = SONG_HASH.exec(hash)?.[2];
  // Number(null) is 0, so a missing t must not reach it
  const time = Number(new URLSearchParams(query).get('t') ?? NaN);
  return Number.isFinite(time) && time >= 0 ? time : 0;
}
