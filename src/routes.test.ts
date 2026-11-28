import { describe, expect, it } from 'vitest';
import { songHref, songIdFromHash } from './routes.ts';

describe('routes', () => {
  it('reads the song id back out of its own link', () => {
    expect(songIdFromHash(songHref('abc123'))).toBe('abc123');
    expect(songIdFromHash(songHref('a b/c'))).toBe('a b/c');
  });

  it('treats anything else as the library', () => {
    expect(songIdFromHash('')).toBeNull();
    expect(songIdFromHash('#/')).toBeNull();
    expect(songIdFromHash('#/song/')).toBeNull();
  });

  it('treats a malformed escape as the library', () => {
    expect(songIdFromHash('#/song/%')).toBeNull();
    expect(songIdFromHash('#/song/abc%E0%A4%A')).toBeNull();
  });
});
