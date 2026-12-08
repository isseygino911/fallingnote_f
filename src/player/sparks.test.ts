import { describe, expect, it } from 'vitest';
import { MAX_SPARKS, Sparks } from './sparks.ts';

const half = () => 0.5;

describe('Sparks.emit', () => {
  it('spawns nothing when no time has passed', () => {
    const sparks = new Sparks(() => 0.99);
    sparks.emit(10, 50, 20, '#fff', 0);
    expect(sparks.items).toHaveLength(0);
  });

  it('spawns floor(40 * dt + random) sparks across the given span, moving upward', () => {
    const sparks = new Sparks(half);
    sparks.emit(10, 50, 20, '#f0f', 0.05);
    expect(sparks.items).toHaveLength(2);
    for (const s of sparks.items) {
      expect(s.x).toBeGreaterThanOrEqual(10);
      expect(s.x).toBeLessThanOrEqual(30);
      expect(s.y).toBe(50);
      expect(s.vy).toBeLessThan(0);
      expect(s.color).toBe('#f0f');
      expect(s.life).toBeGreaterThan(0);
    }
  });

  it('never exceeds MAX_SPARKS', () => {
    const sparks = new Sparks(half);
    for (let i = 0; i < 100; i++) sparks.emit(0, 0, 10, '#fff', 0.5);
    expect(sparks.items.length).toBeLessThanOrEqual(MAX_SPARKS);
  });
});

describe('Sparks.step', () => {
  const fresh = () => {
    const sparks = new Sparks(half);
    sparks.emit(0, 100, 10, '#fff', 0.05);
    return sparks;
  };

  it('leaves positions unchanged for dt 0', () => {
    const sparks = fresh();
    const before = sparks.items.map((s) => [s.x, s.y]);
    sparks.step(0);
    expect(sparks.items.map((s) => [s.x, s.y])).toEqual(before);
  });

  it('rises first, then falls back under gravity', () => {
    const sparks = fresh();
    sparks.step(0.01);
    expect(sparks.items[0].y).toBeLessThan(100);
    for (let i = 0; i < 50 && sparks.items[0]?.vy <= 0; i++) sparks.step(0.01);
    expect(sparks.items[0].vy).toBeGreaterThan(0);
  });

  it('removes every spark once more than a second has passed', () => {
    const sparks = fresh();
    for (let i = 0; i < 11; i++) sparks.step(0.1);
    expect(sparks.items).toHaveLength(0);
  });
});
