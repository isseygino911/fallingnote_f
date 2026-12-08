import { describe, expect, it } from 'vitest';
import { kitPads } from './drumKits.ts';
import {
  DEFAULT_SETUP,
  DRUM_CHANNEL,
  type DrumSetup,
  GM_NOTES,
  isDrumNote,
  keyLabel,
  loadSetup,
  padForKey,
  padForMidi,
  saveSetup,
  withKey,
  withKit,
  withNote,
  withSound,
} from './drumSetup.ts';

/** A tiny in-memory Storage holding only what the setup code uses. */
function memoryStorage(initial?: string): Storage {
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  } as Storage;
  if (initial !== undefined) storage.setItem('tonika.drums', initial);
  return storage;
}

const customSetup: DrumSetup = {
  kit: 'LM-2',
  pads: kitPads('LM-2'),
  keys: ['KeyZ', null, 'KeyX', null, null, null, null, 'Slash'],
  notes: [40, null, 41, null, null, null, null, 127],
};

describe('keyLabel', () => {
  it.each([
    ['KeyA', 'A'],
    ['Digit1', '1'],
    ['Semicolon', ';'],
    ['Comma', ','],
    ['Period', '.'],
    ['Slash', '/'],
  ])('writes %s as %s', (code, label) => {
    expect(keyLabel(code)).toBe(label);
  });
});

describe('withKit', () => {
  it('replaces every pad and the kit but keeps keys and notes', () => {
    const setup = withKit(customSetup, 'Casio-RZ1');
    expect(setup.kit).toBe('Casio-RZ1');
    expect(setup.pads).toEqual(kitPads('Casio-RZ1'));
    expect(setup.keys).toEqual(customSetup.keys);
    expect(setup.notes).toEqual(customSetup.notes);
  });
});

describe('withSound', () => {
  it('changes one pad only', () => {
    const sound = { kit: 'MFB-512', sound: 'clap' } as const;
    const setup = withSound(DEFAULT_SETUP, 2, sound);
    expect(setup.pads[2]).toEqual(sound);
    expect(setup.pads.filter((_, i) => i !== 2)).toEqual(DEFAULT_SETUP.pads.filter((_, i) => i !== 2));
  });
});

describe('withKey', () => {
  it('gives a pad a key', () => {
    expect(withKey(DEFAULT_SETUP, 7, 'KeyM').keys[7]).toBe('KeyM');
  });

  it('takes the key from the pad that had it', () => {
    const setup = withKey(DEFAULT_SETUP, 5, 'KeyA');
    expect(setup.keys[5]).toBe('KeyA');
    expect(setup.keys[0]).toBeNull();
  });
});

describe('withNote', () => {
  it('gives a pad a note', () => {
    expect(withNote(DEFAULT_SETUP, 3, 60).notes[3]).toBe(60);
  });

  it('takes the note from the pad that had it', () => {
    const setup = withNote(customSetup, 1, 40);
    expect(setup.notes[1]).toBe(40);
    expect(setup.notes[0]).toBeNull();
  });
});

describe('padForKey', () => {
  it('finds the pad a key plays', () => {
    expect(padForKey(DEFAULT_SETUP, 'KeyS')).toBe(1);
  });

  it('is null for a key no pad has', () => {
    expect(padForKey(DEFAULT_SETUP, 'KeyZ')).toBeNull();
  });
});

describe('padForMidi', () => {
  it('plays the pad a note was learned for, on any channel', () => {
    expect(padForMidi(customSetup, 0, 41)).toBe(2);
    expect(padForMidi(customSetup, DRUM_CHANNEL, 41)).toBe(2);
    expect(padForMidi(customSetup, 15, 127)).toBe(7);
  });

  it('lets a learned note win over the General MIDI note on the drum channel', () => {
    const setup = withNote(DEFAULT_SETUP, 3, GM_NOTES[0]);
    expect(padForMidi(setup, DRUM_CHANNEL, GM_NOTES[0])).toBe(3);
  });

  it('maps the General MIDI drum notes on channel 9 to pads 0–7', () => {
    expect(GM_NOTES).toEqual([36, 38, 42, 46, 39, 45, 50, 49]);
    expect(GM_NOTES.map((note) => padForMidi(DEFAULT_SETUP, DRUM_CHANNEL, note))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('is null for a General MIDI note on another channel (a piano note)', () => {
    expect(padForMidi(DEFAULT_SETUP, 0, 36)).toBeNull();
  });

  it('is null for an unknown note on the drum channel', () => {
    expect(padForMidi(DEFAULT_SETUP, DRUM_CHANNEL, 60)).toBeNull();
  });
});

describe('isDrumNote', () => {
  it('counts any note on the drum channel, even one no pad plays', () => {
    expect(isDrumNote(DEFAULT_SETUP, DRUM_CHANNEL, 60)).toBe(true);
  });

  it('counts a learned note on another channel', () => {
    expect(isDrumNote(customSetup, 0, 40)).toBe(true);
  });

  it('does not count an unlearned note on another channel', () => {
    expect(isDrumNote(DEFAULT_SETUP, 0, 40)).toBe(false);
  });
});

describe('loadSetup', () => {
  const valid = JSON.parse(JSON.stringify(customSetup)) as DrumSetup;
  const broken: Record<string, unknown> = {
    'an unknown kit': { ...valid, kit: 'Nope' },
    'seven pads': { ...valid, pads: valid.pads.slice(0, 7) },
    'a pad with an unknown sound': { ...valid, pads: [{ kit: 'LM-2', sound: 'nope' }, ...valid.pads.slice(1)] },
    'a key code not on the keyboard': { ...valid, keys: ['F13', ...valid.keys.slice(1)] },
    'a note above 127': { ...valid, notes: [200, ...valid.notes.slice(1)] },
    'a fractional note': { ...valid, notes: [40.5, ...valid.notes.slice(1)] },
    'a missing field': { kit: 'LM-2', pads: valid.pads },
    'a non-object': 5,
  };

  it('is the default when nothing was saved', () => {
    expect(loadSetup(memoryStorage())).toEqual(DEFAULT_SETUP);
  });

  it('is the default when the saved text is not JSON', () => {
    expect(loadSetup(memoryStorage('{not json'))).toEqual(DEFAULT_SETUP);
  });

  it.each(Object.entries(broken))('is the default for %s', (_, saved) => {
    expect(loadSetup(memoryStorage(JSON.stringify(saved)))).toEqual(DEFAULT_SETUP);
  });

  it('is the saved setup when it is valid', () => {
    expect(loadSetup(memoryStorage(JSON.stringify(valid)))).toEqual(valid);
  });
});

describe('saveSetup', () => {
  it('can be loaded back', () => {
    const storage = memoryStorage();
    saveSetup(storage, customSetup);
    expect(loadSetup(storage)).toEqual(customSetup);
  });
});
