/*
 * Pins the "Paths, not hashes" decision of backend/docs/plans/merge.md.
 * Where the contract was open, these tests decide:
 * - Exports: songPath(id, time?), sheetPath(id, time?), songIdFromPath(pathname),
 *   pageFromPath(pathname), timeFromSearch(search) (the string `location.search`).
 * - A `t` that only starts with a number (`t=12abc`) is not a number: 0.
 * - `t=Infinity` is not finite: 0.
 * - A `?` inside a song id is escaped by the link, so it is still part of the id.
 * - A negative or sub-second time adds no `?t=` (its floor is not > 0).
 * - songIdFromPath ignores a `?…` suffix, as the old songIdFromHash did.
 * - The page of `/song/<id>` is 'song' and of `/song/<id>/sheet` is 'sheet'; `/` is 'library'
 *   and `/transpose` is 'transpose'. What any other path is, is left open.
 * Left open on purpose: further parameters next to `t`, and links for a NaN or infinite time.
 *
 * The sheet list (backend/docs/plans/sheet-list.md) adds SHEETS_PATH ('/sheets'), uploadPath(id)
 * ('/sheets/<encoded id>') and uploadIdFromPath(pathname); pages 'sheets' and 'upload'.
 */
import { describe, expect, it } from 'vitest';
import {
  PLAY_PATH,
  SHEETS_PATH,
  pageFromPath,
  sheetPath,
  songIdFromPath,
  songPath,
  timeFromSearch,
  uploadIdFromPath,
  uploadPath,
} from './routes.ts';

/** A link as the browser splits it: the pathname, and the search with its leading `?`. */
function split(href: string): { pathname: string; search: string } {
  const at = href.indexOf('?');
  return at === -1 ? { pathname: href, search: '' } : { pathname: href.slice(0, at), search: href.slice(at) };
}

describe('songIdFromPath', () => {
  it('reads the song id out of a song path and a sheet path', () => {
    expect(songIdFromPath('/song/abc123')).toBe('abc123');
    expect(songIdFromPath('/song/abc123/sheet')).toBe('abc123');
    expect(songIdFromPath('/song/a%20b%2Fc')).toBe('a b/c');
    expect(songIdFromPath('/song/a%20b%2Fc/sheet')).toBe('a b/c');
  });

  it('names no song for any other path', () => {
    expect(songIdFromPath('')).toBeNull();
    expect(songIdFromPath('/')).toBeNull();
    expect(songIdFromPath('/song')).toBeNull();
    expect(songIdFromPath('/song/')).toBeNull();
    expect(songIdFromPath('/transpose')).toBeNull();
  });

  it('names no song for a malformed escape', () => {
    expect(songIdFromPath('/song/%')).toBeNull();
    expect(songIdFromPath('/song/abc%E0%A4%A')).toBeNull();
    expect(songIdFromPath('/song/%/sheet')).toBeNull();
  });

  it('ignores a ?… suffix', () => {
    expect(songIdFromPath('/song/abc?t=12')).toBe('abc');
    expect(songIdFromPath('/song/a%20b%2Fc/sheet?t=12.5')).toBe('a b/c');
    expect(songIdFromPath('/song/abc?')).toBe('abc');
  });
});

describe('pageFromPath', () => {
  it('is the library for /', () => {
    expect(pageFromPath('/')).toBe('library');
  });

  it('is the falling-notes page for a song path', () => {
    expect(pageFromPath('/song/abc123')).toBe('song');
    expect(pageFromPath('/song/a%20b%2Fc')).toBe('song');
  });

  it('is the sheet music page for a song path ending in /sheet', () => {
    expect(pageFromPath('/song/abc123/sheet')).toBe('sheet');
    expect(pageFromPath('/song/a%20b%2Fc/sheet')).toBe('sheet');
  });

  it('is the transpose page for /transpose', () => {
    expect(pageFromPath('/transpose')).toBe('transpose');
  });

  it('is the sheet list for /sheets', () => {
    expect(pageFromPath('/sheets')).toBe('sheets');
    expect(pageFromPath(SHEETS_PATH)).toBe('sheets');
  });

  it('is the piano playground for /play', () => {
    expect(PLAY_PATH).toBe('/play');
    expect(pageFromPath('/play')).toBe('play');
  });

  it('is the upload page for the path of a saved upload', () => {
    expect(pageFromPath(uploadPath('abc123'))).toBe('upload');
    expect(pageFromPath(uploadPath('a b/c'))).toBe('upload');
  });
});

describe('SHEETS_PATH', () => {
  it('is /sheets', () => {
    expect(SHEETS_PATH).toBe('/sheets');
  });
});

describe('uploadPath', () => {
  it('links to the saved upload under /sheets, with the id escaped', () => {
    expect(uploadPath('abc123')).toBe('/sheets/abc123');
    expect(uploadPath('a b/c')).toBe('/sheets/a%20b%2Fc');
  });
});

describe('uploadIdFromPath', () => {
  it('reads the id back out of its own link', () => {
    expect(uploadIdFromPath(uploadPath('abc123'))).toBe('abc123');
    expect(uploadIdFromPath(uploadPath('a b/c'))).toBe('a b/c');
  });

  it('names no upload for the sheet list or any other path', () => {
    expect(uploadIdFromPath('/sheets')).toBeNull();
    expect(uploadIdFromPath('/sheets/')).toBeNull();
    expect(uploadIdFromPath('/')).toBeNull();
    expect(uploadIdFromPath('/transpose')).toBeNull();
    expect(uploadIdFromPath('/song/abc')).toBeNull();
  });

  it('names no upload for a malformed escape', () => {
    expect(uploadIdFromPath('/sheets/%')).toBeNull();
    expect(uploadIdFromPath('/sheets/abc%E0%A4%A')).toBeNull();
  });
});

describe('timeFromSearch', () => {
  it('reads the position out of the query string', () => {
    expect(timeFromSearch('?t=12')).toBe(12);
    expect(timeFromSearch('?t=7')).toBe(7);
  });

  it('keeps a fractional position', () => {
    expect(timeFromSearch('?t=12.5')).toBe(12.5);
  });

  it('is 0 when the query carries no position', () => {
    expect(timeFromSearch('')).toBe(0);
    expect(timeFromSearch('?')).toBe(0);
    expect(timeFromSearch('?t=')).toBe(0);
    expect(timeFromSearch('?t=0')).toBe(0);
    expect(timeFromSearch('?other=12')).toBe(0);
  });

  it('is 0 when the position is not a number', () => {
    expect(timeFromSearch('?t=abc')).toBe(0);
    expect(timeFromSearch('?t=12abc')).toBe(0);
    expect(timeFromSearch('?t=Infinity')).toBe(0);
  });

  it('is 0 when the position is negative', () => {
    expect(timeFromSearch('?t=-1')).toBe(0);
    expect(timeFromSearch('?t=-0.5')).toBe(0);
  });
});

describe('songPath', () => {
  it('links to the song without a position by default', () => {
    expect(songPath('abc123')).toBe('/song/abc123');
    expect(songPath('a b/c')).toBe('/song/a%20b%2Fc');
  });

  it('appends the position in whole seconds', () => {
    expect(songPath('abc', 12)).toBe('/song/abc?t=12');
    expect(songPath('abc', 12.9)).toBe('/song/abc?t=12');
    expect(songPath('abc', 1)).toBe('/song/abc?t=1');
  });

  it('appends nothing when the whole seconds are not above 0', () => {
    expect(songPath('abc', 0)).toBe('/song/abc');
    expect(songPath('abc', 0.9)).toBe('/song/abc');
    expect(songPath('abc', -3)).toBe('/song/abc');
  });

  it('reads the song id and the position back out of its own link', () => {
    const { pathname, search } = split(songPath('a b/c', 42.7));
    expect(songIdFromPath(pathname)).toBe('a b/c');
    expect(pageFromPath(pathname)).toBe('song');
    expect(timeFromSearch(search)).toBe(42);
  });

  it('keeps a ? in the song id apart from the position', () => {
    const { pathname, search } = split(songPath('what?t=9', 5));
    expect(songIdFromPath(pathname)).toBe('what?t=9');
    expect(timeFromSearch(search)).toBe(5);
    expect(timeFromSearch(split(songPath('what?t=9')).search)).toBe(0);
  });
});

describe('sheetPath', () => {
  it("links to the song's sheet music page", () => {
    expect(sheetPath('abc123')).toBe('/song/abc123/sheet');
    expect(sheetPath('a b/c')).toBe('/song/a%20b%2Fc/sheet');
  });

  it('appends the position in whole seconds', () => {
    expect(sheetPath('abc', 12)).toBe('/song/abc/sheet?t=12');
    expect(sheetPath('abc', 12.9)).toBe('/song/abc/sheet?t=12');
  });

  it('appends nothing when the whole seconds are not above 0', () => {
    expect(sheetPath('abc', 0)).toBe('/song/abc/sheet');
    expect(sheetPath('abc', 0.9)).toBe('/song/abc/sheet');
    expect(sheetPath('abc', -3)).toBe('/song/abc/sheet');
  });

  it('reads the song id, the page and the position back out of its own link', () => {
    const { pathname, search } = split(sheetPath('a b/c', 42.7));
    expect(songIdFromPath(pathname)).toBe('a b/c');
    expect(pageFromPath(pathname)).toBe('sheet');
    expect(timeFromSearch(search)).toBe(42);
  });
});
