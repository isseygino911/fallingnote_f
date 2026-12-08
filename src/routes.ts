export const LIBRARY_PATH = '/';
export const SHEETS_PATH = '/sheets';
export const TRANSPOSE_PATH = '/transpose';
export const PLAY_PATH = '/play';

export const NO_SONG = 'Open a song from Songs and choose Sheet music.';

export type Page = 'library' | 'song' | 'sheet' | 'sheets' | 'upload' | 'transpose' | 'play';

/** A song path: the encoded id, `/sheet` for its sheet music, then an optional query. */
const SONG_PATH = /^\/song\/([^/?]+)(\/sheet)?(?:\?.*)?$/;

/** An uploaded sheet's path: the encoded id, then an optional query. */
const UPLOAD_PATH = /^\/sheets\/([^/?]+)(?:\?.*)?$/;

const withTime = (path: string, time: number): string => {
  const seconds = Math.floor(time);
  return seconds > 0 ? `${path}?t=${seconds}` : path;
};

const songBase = (id: string) => `/song/${encodeURIComponent(id)}`;

/** A song's falling notes, opening at `time` seconds when that is a whole second or more. */
export const songPath = (id: string, time = 0) => withTime(songBase(id), time);

/** A song's sheet music, opening at `time` seconds when that is a whole second or more. */
export const sheetPath = (id: string, time = 0) => withTime(`${songBase(id)}/sheet`, time);

/** The id a path pattern captures, or null when the path does not match it. */
function idFromPath(pattern: RegExp, pathname: string): string | null {
  const match = pattern.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    // malformed escape, e.g. "/song/%"
    return null;
  }
}

/** The song the path points at, or null when it names none. */
export const songIdFromPath = (pathname: string) => idFromPath(SONG_PATH, pathname);

/** An uploaded sheet, open in the transposer. */
export const uploadPath = (id: string) => `${SHEETS_PATH}/${encodeURIComponent(id)}`;

/** The uploaded sheet the path points at, or null when it names none. */
export const uploadIdFromPath = (pathname: string) => idFromPath(UPLOAD_PATH, pathname);

/** The page a path shows; any path that names nothing else is the library. */
export function pageFromPath(pathname: string): Page {
  if (pathname === TRANSPOSE_PATH) return 'transpose';
  if (pathname === PLAY_PATH) return 'play';
  if (pathname === SHEETS_PATH) return 'sheets';
  if (uploadIdFromPath(pathname) !== null) return 'upload';
  if (songIdFromPath(pathname) === null) return 'library';
  return SONG_PATH.exec(pathname)![2] ? 'sheet' : 'song';
}

/** The playback position a query string carries, in seconds; 0 when it carries none. */
export function timeFromSearch(search: string): number {
  // Number(null) is 0, so a missing t must not reach it
  const time = Number(new URLSearchParams(search).get('t') ?? NaN);
  return Number.isFinite(time) && time >= 0 ? time : 0;
}
