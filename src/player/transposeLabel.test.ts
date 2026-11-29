import { describe, expect, it } from 'vitest';
import { midiFilename, transposeLabel, transposedKeyLabel } from './transposeLabel.ts';

const fSharpMajor = { tonic: 6, mode: 'major' } as const;

describe('transposeLabel', () => {
  it('shows only the source key when not transposed', () => {
    expect(transposeLabel(fSharpMajor, 0)).toBe('F# major');
  });

  it('names source and target key with the signed offset', () => {
    expect(transposeLabel(fSharpMajor, -6)).toBe('F# major → C major (−6)');
    expect(transposeLabel(fSharpMajor, 1)).toBe('F# major → G major (+1)');
  });

  it('wraps around the octave and keeps the mode', () => {
    expect(transposeLabel({ tonic: 9, mode: 'minor' }, 5)).toBe('A minor → D minor (+5)');
    expect(transposeLabel({ tonic: 0, mode: 'minor' }, -3)).toBe('C minor → A minor (−3)');
  });
});

describe('transposedKeyLabel', () => {
  it('names the key the song sounds in with the signed offset', () => {
    expect(transposedKeyLabel({ tonic: 1, mode: 'major' }, -1)).toBe('C major (−1)');
    expect(transposedKeyLabel({ tonic: 9, mode: 'minor' }, 3)).toBe('C minor (+3)');
  });

  it('is the song key alone when not transposed', () => {
    expect(transposedKeyLabel(fSharpMajor, 0)).toBe('F# major');
  });

  it('spells the key with the given name', () => {
    const name = (key: { tonic: number }) => `key ${key.tonic}`;
    expect(transposedKeyLabel(fSharpMajor, 2, name)).toBe('key 8 (+2)');
    expect(transposedKeyLabel(fSharpMajor, 0, name)).toBe('key 6');
  });
});

describe('midiFilename', () => {
  it('uses the title alone at the original pitch', () => {
    expect(midiFilename('Clair de Lune', 0)).toBe('Clair de Lune.mid');
  });

  it('adds the signed transposition', () => {
    expect(midiFilename('Clair de Lune', 2)).toBe('Clair de Lune (+2).mid');
    expect(midiFilename('Clair de Lune', -1)).toBe('Clair de Lune (−1).mid');
  });

  it('replaces characters a filename cannot hold', () => {
    expect(midiFilename('AC/DC: "Live"?', 0)).toBe('AC_DC_ _Live__.mid');
  });
});
