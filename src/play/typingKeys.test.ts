import { describe, expect, it } from 'vitest';
import {
  loadTyping,
  MAX_TYPED_OCTAVE,
  MIN_TYPED_OCTAVE,
  OCTAVE_KEYS,
  saveTyping,
  TYPED_CODES,
  typedOctave,
  typedPitch,
} from './typingKeys.ts';

/** A tiny in-memory Storage holding only what the typing code uses. */
function memoryStorage(initial?: string): Storage {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  } as Storage;
  if (initial !== undefined) storage.setItem('tonika.typing', initial);
  return storage;
}

describe('typedPitch', () => {
  it.each([
    ['KeyA', 60],
    ['KeyW', 61],
    ['KeyK', 72],
    ['Semicolon', 76],
  ])('plays %s as %i at octave 4', (code, pitch) => {
    expect(typedPitch(code, 4)).toBe(pitch);
  });

  it('moves by 12 per octave', () => {
    expect(typedPitch('KeyA', 3)).toBe(48);
    expect(typedPitch('KeyA', 5)).toBe(72);
  });

  it.each(['KeyZ', 'KeyR', 'Digit1'])('is null for %s, which is not a piano key', (code) => {
    expect(typedPitch(code, 4)).toBeNull();
  });
});

describe('TYPED_CODES', () => {
  it('lists the 17 piano keys', () => {
    expect(TYPED_CODES).toHaveLength(17);
  });

  it('gives each key a distinct pitch, ascending from the first', () => {
    const pitches = TYPED_CODES.map((code) => typedPitch(code, 4));
    expect(pitches[0]).toBe(60);
    expect(pitches).toEqual([...pitches].sort((a, b) => a! - b!));
    expect(new Set(pitches).size).toBe(17);
  });
});

describe('OCTAVE_KEYS', () => {
  it('moves down on Z and up on X', () => {
    expect(OCTAVE_KEYS).toEqual({ KeyZ: -1, KeyX: 1 });
  });
});

describe('typedOctave', () => {
  it('steps down and up', () => {
    expect(typedOctave(4, -1)).toBe(3);
    expect(typedOctave(4, 1)).toBe(5);
  });

  it('stops at the lowest octave', () => {
    expect(typedOctave(MIN_TYPED_OCTAVE, -1)).toBe(MIN_TYPED_OCTAVE);
  });

  it('stops at the highest octave', () => {
    expect(typedOctave(MAX_TYPED_OCTAVE, 1)).toBe(MAX_TYPED_OCTAVE);
  });
});

describe('loadTyping', () => {
  it('is null when never saved', () => {
    expect(loadTyping(memoryStorage())).toBeNull();
  });

  it('is null for an unknown stored value', () => {
    expect(loadTyping(memoryStorage('maybe'))).toBeNull();
  });
});

describe('saveTyping', () => {
  it.each([true, false])('can be loaded back as %s', (on) => {
    const storage = memoryStorage();
    saveTyping(storage, on);
    expect(loadTyping(storage)).toBe(on);
  });

  it("stores under 'tonika.typing'", () => {
    const storage = memoryStorage();
    saveTyping(storage, true);
    expect(storage.getItem('tonika.typing')).not.toBeNull();
  });
});
