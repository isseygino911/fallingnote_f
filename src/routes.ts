export const LIBRARY_HREF = '#/';
export const songHref = (id: string) => `#/song/${encodeURIComponent(id)}`;

/** The sheet music app, which runs next to this one on its own port. */
const sheetUrl = (): string =>
  import.meta.env.VITE_SHEET_URL ?? `${location.protocol}//${location.hostname}:3011/`;

/** A song's page in the sheet music app. */
export const sheetHref = (id: string) => `${sheetUrl()}${songHref(id)}`;

/** The sheet music app's page that transposes an uploaded sheet. */
export const transposeSheetHref = () => `${sheetUrl()}#/transpose`;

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
