import type { CSSProperties } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** How long the pointer rests on a control before its tip shows, ms. */
const DELAY = 450;
/** After a tip closes, the next one shows at once for this long, ms: reading along a row of buttons. */
const WARM = 600;
/** The gap between a control and its tip, and the least between a tip and the window's edge, px. */
const GAP = 8;

/** What a control's tip says: its `data-tip`, and the key that does the same in `data-key`. */
interface Tip {
  target: HTMLElement;
  text: string;
  shortcut?: string;
}

const tipOf = (from: EventTarget | null): Tip | null => {
  const target = from instanceof Element ? from.closest<HTMLElement>('[data-tip]') : null;
  const text = target?.dataset.tip;
  return target && text ? { target, text, shortcut: target.dataset.key } : null;
};

/**
 * The page's tooltips. Any element with `data-tip` shows that text in a small
 * panel once the pointer rests on it or the keyboard focuses it, with the key
 * in `data-key` beside it. Mount it once.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const [place, setPlace] = useState<CSSProperties>();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer = 0;
    let closed = -Infinity;
    let shown: Tip | null = null;
    const show = (next: Tip | null) => {
      clearTimeout(timer);
      if (shown && !next) closed = performance.now();
      shown = next;
      setTip(next);
    };
    const over = (e: PointerEvent) => {
      // a finger has no hover: its tips would stay up after the tap
      if (e.pointerType === 'touch') return;
      const next = tipOf(e.target);
      if (next?.target === shown?.target) return;
      if (!next) return show(null);
      clearTimeout(timer);
      const warm = shown !== null || performance.now() - closed < WARM;
      if (warm) show(next);
      else timer = window.setTimeout(() => show(next), DELAY);
    };
    const focus = (e: FocusEvent) => {
      const next = tipOf(e.target);
      if (next?.target.matches(':focus-visible')) show(next);
    };
    const hide = () => show(null);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerdown', hide);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', key);
    document.addEventListener('scroll', hide, true);
    document.documentElement.addEventListener('pointerleave', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', key);
      document.removeEventListener('scroll', hide, true);
      document.documentElement.removeEventListener('pointerleave', hide);
    };
  }, []);

  // under the control and centred on it, kept inside the window; above it when there is no room under
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    if (!tip || !tip.target.isConnected) {
      if (el.matches(':popover-open')) el.hidePopover();
      return;
    }
    // the top layer, so a tip shows over an open menu
    if (!el.matches(':popover-open')) el.showPopover();
    const at = tip.target.getBoundingClientRect();
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(GAP, Math.min(window.innerWidth - width - GAP, at.left + at.width / 2 - width / 2));
    const under = at.bottom + GAP;
    setPlace({ left, top: under + height + GAP > window.innerHeight ? at.top - GAP - height : under });
  }, [tip]);

  return (
    <div ref={panel} className="tooltip" role="tooltip" popover="manual" style={place}>
      {tip?.text}
      {tip?.shortcut && <kbd>{tip.shortcut}</kbd>}
    </div>
  );
}
