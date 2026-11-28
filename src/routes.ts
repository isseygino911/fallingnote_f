/** A song's page in the player app, which runs next to this one on its own port; without a song, its library. */
export function playerHref(songId?: string): string {
  const playerUrl: string =
    import.meta.env.VITE_PLAYER_URL ?? `${location.protocol}//${location.hostname}:5173/`;
  return songId ? `${playerUrl}#/song/${encodeURIComponent(songId)}` : playerUrl;
}

export const NO_SONG = 'Open a song in the player and press Sheet music.';

/** The song the URL hash points at, or null when it names none. */
export function songIdFromHash(hash: string): string | null {
  const match = /^#\/song\/(.+)$/.exec(hash);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    // malformed escape, e.g. "#/song/%"
    return null;
  }
}

export const TRANSPOSE_HREF = '#/transpose';

export const isTransposeHash = (hash: string): boolean => hash === TRANSPOSE_HREF;
