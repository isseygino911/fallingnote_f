import { describe, expect, it } from 'vitest';
import { TRANSPOSE_HREF, isTransposeHash, songIdFromHash } from './routes.ts';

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
