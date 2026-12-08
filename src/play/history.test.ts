import { describe, expect, it } from 'vitest';
import { History } from './history.ts';

describe('History', () => {
  it('starts at its value with nothing to undo or redo', () => {
    const history = new History({ n: 0 });
    expect(history.present).toEqual({ n: 0 });
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });

  it('pushes a new present that undo takes back and redo restores', () => {
    const history = new History('a');
    history.push('b');
    history.push('c');
    history.undo();
    expect(history.present).toBe('b');
    expect(history.canRedo).toBe(true);
    history.undo();
    expect(history.present).toBe('a');
    expect(history.canUndo).toBe(false);
    history.redo();
    history.redo();
    expect(history.present).toBe('c');
    expect(history.canRedo).toBe(false);
  });

  it('counts pushing the same value again as no step', () => {
    const value = { n: 1 };
    const history = new History(value);
    history.push(value);
    expect(history.canUndo).toBe(false);
    history.push({ n: 1 });
    expect(history.canUndo).toBe(true);
  });

  it('clears redo on a push', () => {
    const history = new History('a');
    history.push('b');
    history.undo();
    history.push('c');
    expect(history.canRedo).toBe(false);
    history.redo();
    expect(history.present).toBe('c');
  });

  it('does nothing when undo or redo has nowhere to go', () => {
    const history = new History('a');
    history.undo();
    history.redo();
    expect(history.present).toBe('a');
  });

  it('keeps only the last 100 steps', () => {
    const history = new History(0);
    for (let n = 1; n <= 101; n++) history.push(n);
    let undos = 0;
    while (history.canUndo) {
      history.undo();
      undos++;
    }
    expect(undos).toBe(100);
    expect(history.present).toBe(1);
  });
});
