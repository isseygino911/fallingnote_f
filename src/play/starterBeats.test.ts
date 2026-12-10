import { describe, expect, it } from 'vitest';
import { beatLoop, STARTER_BEATS } from './starterBeats.ts';
import type { StarterBeat } from './starterBeats.ts';

const STEP = 48;

const DEFAULT_PADS = ['Kick', 'Snare', 'Hi-hat closed', 'Hi-hat open', 'Clap', 'Tom low', 'Tom high', 'Cymbal'];

/** One hit per drum, each on its own step, so a note's pitch says which pad its drum landed on. */
const ONE_EACH: StarterBeat = {
  name: 'One each',
  bpm: 100,
  hits: { kick: [0], snare: [1], hat: [2], openHat: [3], clap: [4] },
};

/** The pad each drum of ONE_EACH is played on in a kit with these pad names, in drum order. */
function padsOf(pads: string[]): number[] {
  return beatLoop(ONE_EACH, STEP, pads).notes.map((note) => note.pitch);
}

describe('STARTER_BEATS', () => {
  it('has distinct, named beats', () => {
    const names = STARTER_BEATS.map((beat) => beat.name);
    expect(names.every((name) => name.length > 0)).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it.each(STARTER_BEATS.map((beat) => [beat.name, beat] as const))('%s has a sane tempo and hits on the bar\'s sixteenths', (_name, beat) => {
    expect(beat.bpm).toBeGreaterThanOrEqual(40);
    expect(beat.bpm).toBeLessThanOrEqual(240);
    const steps = Object.values(beat.hits).flat();
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(Number.isInteger(step)).toBe(true);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThanOrEqual(15);
    }
  });
});

describe('beatLoop', () => {
  it.each(STARTER_BEATS.map((beat) => [beat.name, beat] as const))('%s is one bar with one drum hit per listed step', (_name, beat) => {
    const loop = beatLoop(beat, STEP, DEFAULT_PADS);
    const listed = Object.values(beat.hits).flat();
    expect(loop.bars).toBe(1);
    expect(loop.notes).toHaveLength(listed.length);
    for (const note of loop.notes) {
      expect(note.drum).toBe(true);
      expect(note.duration).toBe(1);
    }
    expect(loop.notes.map((note) => note.tick)).toEqual(listed.map((step) => step * STEP).sort((a, b) => a - b));
  });

  it('puts ticks at step * stepTicks, sorted', () => {
    const beat: StarterBeat = { name: 'Mixed', bpm: 100, hits: { kick: [12, 0], snare: [4] } };
    expect(beatLoop(beat, 10, DEFAULT_PADS).notes.map((note) => note.tick)).toEqual([0, 40, 120]);
  });

  it('plays each drum on its pad in a kit as it comes', () => {
    expect(padsOf(DEFAULT_PADS)).toEqual([0, 1, 2, 3, 4]);
  });

  it('finds pads by name, not position', () => {
    const reordered = ['Tom low', 'Cymbal', 'Clap', 'Hi-hat open', 'Hi-hat closed', 'Tom high', 'Snare', 'Kick'];
    expect(padsOf(reordered)).toEqual([7, 6, 4, 3, 2]);
  });

  it('matches kick and snare by prefix', () => {
    const pads = ['Snare mid', 'Kick deep', 'Hi-hat closed', 'Hi-hat open', 'Clap'];
    expect(padsOf(pads).slice(0, 2)).toEqual([1, 0]);
  });

  it('matches a closed hat whose name goes on after "Hi-hat closed"', () => {
    const pads = ['Kick', 'Snare', 'Cowbell', 'Hi-hat open', 'Hi-hat closed short'];
    expect(padsOf(pads)[2]).toBe(4);
  });

  it('claps on the snare in a kit with no clap', () => {
    const pads = ['Kick', 'Rim', 'Hi-hat closed', 'Hi-hat open', 'Snare'];
    const [, snare, , , clap] = padsOf(pads);
    expect(snare).toBe(4);
    expect(clap).toBe(4);
  });

  it('falls back to each drum\'s default pad when no pad is named so', () => {
    const cowbells = Array<string>(8).fill('Cowbell');
    expect(padsOf(cowbells)).toEqual([0, 1, 2, 3, 1]);
  });

  it('hits the hats softer than the other drums', () => {
    const velocity = beatLoop(ONE_EACH, STEP, DEFAULT_PADS).notes.map((note) => note.velocity);
    const [kick, snare, hat, openHat, clap] = velocity;
    for (const soft of [hat, openHat]) {
      for (const hard of [kick, snare, clap]) expect(soft).toBeLessThan(hard);
    }
  });
});
