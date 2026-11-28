export const LIBRARY_HREF = '#/';
export const songHref = (id: string) => `#/song/${encodeURIComponent(id)}`;

/** The song the URL hash points at, or null for the library. */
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
