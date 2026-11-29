/*
 * The pure part of src/router.ts (the project has no DOM test environment): which clicks a
 * <Link> handles itself. Pins the "Paths, not hashes" decision of backend/docs/plans/merge.md.
 * `shouldHandleClick(event)` takes the fields it reads off a MouseEvent and is true only for a
 * plain left click. Whether a click on a link with a `target` or `download` is handled is left open.
 */
import { describe, expect, it } from 'vitest';
import { shouldHandleClick } from './router.ts';

const plain = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };

describe('shouldHandleClick', () => {
  it('handles a plain left click', () => {
    expect(shouldHandleClick(plain)).toBe(true);
  });

  it.each(['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const)('leaves a click with %s held to the browser', (key) => {
    expect(shouldHandleClick({ ...plain, [key]: true })).toBe(false);
  });

  it.each([1, 2])('leaves a click of mouse button %i to the browser', (button) => {
    expect(shouldHandleClick({ ...plain, button })).toBe(false);
  });

  it('leaves a click that something else already handled', () => {
    expect(shouldHandleClick({ ...plain, defaultPrevented: true })).toBe(false);
  });
});
