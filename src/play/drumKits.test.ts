import { describe, expect, it } from 'vitest';
import { isPadSound, KIT_NAMES, KITS, kitPads, PAD_COUNT, soundLabel } from './drumKits.ts';

describe('kitPads', () => {
  it.each(KIT_NAMES)('gives %s eight pads, all of that kit', (kit) => {
    const pads = kitPads(kit);
    expect(pads).toHaveLength(PAD_COUNT);
    expect(pads.every((pad) => pad.kit === kit)).toBe(true);
  });

  it.each(KIT_NAMES)('gives %s only sounds the kit holds', (kit) => {
    for (const pad of kitPads(kit)) expect(KITS[kit]).toContain(pad.sound);
  });
});

describe('isPadSound', () => {
  it('accepts a sound its kit holds', () => {
    expect(isPadSound({ kit: 'LM-2', sound: 'snare-m' })).toBe(true);
  });

  it('rejects an unknown kit', () => {
    expect(isPadSound({ kit: 'Nope', sound: 'kick' })).toBe(false);
  });

  it('rejects a sound the kit does not hold', () => {
    expect(isPadSound({ kit: 'TR-808', sound: 'tom-3' })).toBe(false);
  });

  it.each([null, undefined, 'kick', 5])('rejects %s', (value) => {
    expect(isPadSound(value)).toBe(false);
  });
});

describe('soundLabel', () => {
  it.each([
    ['kick', 'Kick'],
    ['hihat-close', 'Hi-hat closed'],
    ['hihat-closed', 'Hi-hat closed'],
    ['hhclosed', 'Hi-hat closed'],
    ['hhopen', 'Hi-hat open'],
    ['tom-ll', 'Tom lower'],
    ['tom-hh', 'Tom higher'],
    ['kick-alt', 'Kick 2'],
    ['cymball', 'Cymbal'],
    ['snare-m', 'Snare mid'],
    ['tom-3', 'Tom 3'],
  ])('writes %s as "%s"', (sound, label) => {
    expect(soundLabel(sound)).toBe(label);
  });
});
