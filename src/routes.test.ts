import { describe, expect, it } from 'vitest';
import { songIdFromHash } from './routes.ts';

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
  });
});
