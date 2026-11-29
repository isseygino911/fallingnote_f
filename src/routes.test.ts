/*
 * Pins the "Routes" section of sheet-backend/docs/plans/ui-tonika.md.
 * Where the contract was open, these tests decide:
 * - A `t` that only starts with a number (`t=12abc`) is not a number: 0.
 * - `t=Infinity` is not finite: 0.
 * - A `?` inside a song id is escaped by the link, so it is still part of the id.
 * - A negative or sub-second time adds no `?t=` (its floor is not > 0).
 * - The sheet app's address comes from VITE_SHEET_URL, set before routes.ts loads,
 *   so the tests need no `location`. The fallback built from `location` is not tested.
 * Left open on purpose: `timeFromHash('#/song/?t=3')`, further parameters after `t`,
 * and links for a NaN or infinite time.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  LIBRARY_HREF,
  sheetHref,
  songHref,
  songIdFromHash,
  timeFromHash,
  transposeSheetHref,
} from './routes.ts';

const SHEET_URL = vi.hoisted(() => {
  const url = 'http://sheet.test/';
  vi.stubEnv('VITE_SHEET_URL', url);
  return url;
});

/** The part of a cross-app link that the other app reads as its hash. */
const hashOf = (href: string) => href.slice(href.indexOf('#'));

describe('routes', () => {
  it('reads the song id back out of its own link', () => {
    expect(songIdFromHash(songHref('abc123'))).toBe('abc123');
    expect(songIdFromHash(songHref('a b/c'))).toBe('a b/c');
  });

  it('treats anything else as the library', () => {
    expect(songIdFromHash('')).toBeNull();
    expect(songIdFromHash('#/')).toBeNull();
    expect(songIdFromHash(LIBRARY_HREF)).toBeNull();
    expect(songIdFromHash('#/song/')).toBeNull();
  });

  it('treats a malformed escape as the library', () => {
    expect(songIdFromHash('#/song/%')).toBeNull();
    expect(songIdFromHash('#/song/abc%E0%A4%A')).toBeNull();
    expect(songIdFromHash('#/song/%?t=3')).toBeNull();
  });

  it('ignores a ?… suffix when reading the song id', () => {
    expect(songIdFromHash('#/song/abc?t=12')).toBe('abc');
    expect(songIdFromHash('#/song/a%20b%2Fc?t=12.5')).toBe('a b/c');
    expect(songIdFromHash('#/song/abc?')).toBe('abc');
  });

  it('treats a song link with only a suffix as the library', () => {
    expect(songIdFromHash('#/song/?t=3')).toBeNull();
  });
});

describe('timeFromHash', () => {
  it('reads the position out of a song link', () => {
    expect(timeFromHash('#/song/abc?t=12')).toBe(12);
    expect(timeFromHash('#/song/a%20b%2Fc?t=7')).toBe(7);
  });

  it('keeps a fractional position', () => {
    expect(timeFromHash('#/song/abc?t=12.5')).toBe(12.5);
  });

  it('is 0 when the link carries no position', () => {
    expect(timeFromHash('#/song/abc')).toBe(0);
    expect(timeFromHash('#/song/abc?')).toBe(0);
    expect(timeFromHash('#/song/abc?t=')).toBe(0);
    expect(timeFromHash('#/song/abc?t=0')).toBe(0);
  });

  it('is 0 when the position is not a number', () => {
    expect(timeFromHash('#/song/abc?t=abc')).toBe(0);
    expect(timeFromHash('#/song/abc?t=12abc')).toBe(0);
    expect(timeFromHash('#/song/abc?t=Infinity')).toBe(0);
  });

  it('is 0 when the position is negative', () => {
    expect(timeFromHash('#/song/abc?t=-1')).toBe(0);
    expect(timeFromHash('#/song/abc?t=-0.5')).toBe(0);
  });

  it('is 0 for anything that is not a song link', () => {
    expect(timeFromHash('')).toBe(0);
    expect(timeFromHash('#/')).toBe(0);
    expect(timeFromHash('#/?t=12')).toBe(0);
    expect(timeFromHash('#/transpose?t=12')).toBe(0);
    expect(timeFromHash('?t=12')).toBe(0);
  });
});

describe('songHref', () => {
  it('links to the song without a position by default', () => {
    expect(songHref('abc123')).toBe('#/song/abc123');
    expect(songHref('a b/c')).toBe('#/song/a%20b%2Fc');
  });

  it('appends the position in whole seconds', () => {
    expect(songHref('abc', 12)).toBe('#/song/abc?t=12');
    expect(songHref('abc', 12.9)).toBe('#/song/abc?t=12');
    expect(songHref('abc', 1)).toBe('#/song/abc?t=1');
  });

  it('appends nothing when the whole seconds are not above 0', () => {
    expect(songHref('abc', 0)).toBe('#/song/abc');
    expect(songHref('abc', 0.9)).toBe('#/song/abc');
    expect(songHref('abc', -3)).toBe('#/song/abc');
  });

  it('reads the song id and the position back out of its own link', () => {
    const href = songHref('a b/c', 42.7);
    expect(songIdFromHash(href)).toBe('a b/c');
    expect(timeFromHash(href)).toBe(42);
  });

  it('keeps a ? in the song id apart from the position', () => {
    const href = songHref('what?t=9', 5);
    expect(songIdFromHash(href)).toBe('what?t=9');
    expect(timeFromHash(href)).toBe(5);
    expect(timeFromHash(songHref('what?t=9'))).toBe(0);
  });
});

describe('sheetHref', () => {
  it("links to the song's page in the sheet app", () => {
    expect(sheetHref('abc123')).toBe(`${SHEET_URL}#/song/abc123`);
    expect(sheetHref('a b/c')).toBe(`${SHEET_URL}#/song/a%20b%2Fc`);
  });

  it('appends the position in whole seconds', () => {
    expect(sheetHref('abc', 12)).toBe(`${SHEET_URL}#/song/abc?t=12`);
    expect(sheetHref('abc', 12.9)).toBe(`${SHEET_URL}#/song/abc?t=12`);
  });

  it('appends nothing when the whole seconds are not above 0', () => {
    expect(sheetHref('abc', 0)).toBe(`${SHEET_URL}#/song/abc`);
    expect(sheetHref('abc', 0.9)).toBe(`${SHEET_URL}#/song/abc`);
    expect(sheetHref('abc', -3)).toBe(`${SHEET_URL}#/song/abc`);
  });

  it('carries the song id and the position over to the sheet app', () => {
    const hash = hashOf(sheetHref('a b/c', 42.7));
    expect(songIdFromHash(hash)).toBe('a b/c');
    expect(timeFromHash(hash)).toBe(42);
  });
});

describe('transposeSheetHref', () => {
  it("links to the sheet app's transpose page", () => {
    expect(transposeSheetHref()).toBe(`${SHEET_URL}#/transpose`);
  });
});
