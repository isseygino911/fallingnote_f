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
