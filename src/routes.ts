/** A song hash: the encoded id, then an optional query. */
const SONG_HASH = /^#\/song\/([^?]+)(?:\?(.*))?$/;

/**
 * A song's page in the player app, which runs next to this one on its own port, at the
 * given position when it is a second or more in; without a song, its library.
 */
export function playerHref(songId?: string, time = 0): string {
  const playerUrl: string =
    import.meta.env.VITE_PLAYER_URL ?? `${location.protocol}//${location.hostname}:5173/`;
  if (!songId) return playerUrl;
  const seconds = Math.floor(time);
  return `${playerUrl}#/song/${encodeURIComponent(songId)}${seconds > 0 ? `?t=${seconds}` : ''}`;
}

export const NO_SONG = 'Open a song from Songs and choose Sheet music.';

/** The song the URL hash points at, or null when it names none. */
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

export const TRANSPOSE_HREF = '#/transpose';

export const isTransposeHash = (hash: string): boolean => hash === TRANSPOSE_HREF;
