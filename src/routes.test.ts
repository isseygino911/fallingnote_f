/*
 * Pins the "Routes" section of sheet-backend/docs/plans/ui-tonika.md.
 * Where the contract was open, these tests decide:
 * - A `t` that only starts with a number (`t=12abc`) is not a number: 0.
 * - `t=Infinity` is not finite: 0.
 * - A `?` inside a song id is escaped by the link, so it is still part of the id.
 * - A negative or sub-second time adds no `?t=` (its floor is not > 0).
 * - `playerHref(undefined, time)` is the plain library link: a position belongs to a song.
 * - The player's address comes from VITE_PLAYER_URL, set before routes.ts loads,
 *   so the tests need no `location`. The fallback built from `location` is not tested.
 * Left open on purpose: `timeFromHash('#/song/?t=3')`, further parameters after `t`,
 * and links for a NaN or infinite time.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  NO_SONG,
  TRANSPOSE_HREF,
  isTransposeHash,
  playerHref,
  songIdFromHash,
  timeFromHash,
} from './routes.ts';

const PLAYER_URL = vi.hoisted(() => {
  const url = 'http://player.test/';
  vi.stubEnv('VITE_PLAYER_URL', url);
  return url;
});

/** The part of a cross-app link that the other app reads as its hash. */
const hashOf = (href: string) => href.slice(href.indexOf('#'));

describe('songIdFromHash', () => {
  it('reads the song id out of a song link', () => {
    expect(songIdFromHash('#/song/abc123')).toBe('abc123');
    expect(songIdFromHash('#/song/a%20b%2Fc')).toBe('a b/c');
  });

  it('names no song for anything else', () => {
    expect(songIdFromHash('')).toBeNull();
    expect(songIdFromHash('#/')).toBeNull();
    expect(songIdFromHash('#/song/')).toBeNull();
  });

  it('names no song for a malformed escape', () => {
    expect(songIdFromHash('#/song/%')).toBeNull();
    expect(songIdFromHash('#/song/abc%E0%A4%A')).toBeNull();
    expect(songIdFromHash('#/song/%?t=3')).toBeNull();
  });

  it('ignores a ?… suffix', () => {
    expect(songIdFromHash('#/song/abc?t=12')).toBe('abc');
    expect(songIdFromHash('#/song/a%20b%2Fc?t=12.5')).toBe('a b/c');
    expect(songIdFromHash('#/song/abc?')).toBe('abc');
  });

  it('names no song for a song link with only a suffix', () => {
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
    expect(timeFromHash(`${TRANSPOSE_HREF}?t=12`)).toBe(0);
    expect(timeFromHash('?t=12')).toBe(0);
  });
});

describe('playerHref', () => {
  it("links to the player's library without a song", () => {
    expect(playerHref()).toBe(PLAYER_URL);
    expect(playerHref(undefined, 30)).toBe(PLAYER_URL);
  });

  it("links to the song's page in the player", () => {
    expect(playerHref('abc123')).toBe(`${PLAYER_URL}#/song/abc123`);
    expect(playerHref('a b/c')).toBe(`${PLAYER_URL}#/song/a%20b%2Fc`);
  });

  it('appends the position in whole seconds', () => {
    expect(playerHref('abc', 12)).toBe(`${PLAYER_URL}#/song/abc?t=12`);
    expect(playerHref('abc', 12.9)).toBe(`${PLAYER_URL}#/song/abc?t=12`);
    expect(playerHref('abc', 1)).toBe(`${PLAYER_URL}#/song/abc?t=1`);
  });

  it('appends nothing when the whole seconds are not above 0', () => {
    expect(playerHref('abc', 0)).toBe(`${PLAYER_URL}#/song/abc`);
    expect(playerHref('abc', 0.9)).toBe(`${PLAYER_URL}#/song/abc`);
    expect(playerHref('abc', -3)).toBe(`${PLAYER_URL}#/song/abc`);
  });

  it('carries the song id and the position over to the player', () => {
    const hash = hashOf(playerHref('a b/c', 42.7));
    expect(songIdFromHash(hash)).toBe('a b/c');
    expect(timeFromHash(hash)).toBe(42);
  });

  it('keeps a ? in the song id apart from the position', () => {
    const hash = hashOf(playerHref('what?t=9', 5));
    expect(songIdFromHash(hash)).toBe('what?t=9');
    expect(timeFromHash(hash)).toBe(5);
    expect(timeFromHash(hashOf(playerHref('what?t=9')))).toBe(0);
  });
});

describe('NO_SONG', () => {
  it('points at the Songs page and the Sheet music tab', () => {
    expect(NO_SONG).toBe('Open a song from Songs and choose Sheet music.');
  });
});

describe('isTransposeHash', () => {
  it('is the transpose page link', () => {
    expect(TRANSPOSE_HREF).toBe('#/transpose');
    expect(isTransposeHash(TRANSPOSE_HREF)).toBe(true);
  });

  it('is true for exactly #/transpose', () => {
    expect(isTransposeHash('#/transpose/')).toBe(false);
    expect(isTransposeHash('#/transpose/x')).toBe(false);
    expect(isTransposeHash('#/transposer')).toBe(false);
    expect(isTransposeHash('#/Transpose')).toBe(false);
    expect(isTransposeHash('/transpose')).toBe(false);
    expect(isTransposeHash('')).toBe(false);
    expect(isTransposeHash('#/song/abc123')).toBe(false);
  });
});
