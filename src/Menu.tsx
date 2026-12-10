import type { FocusEvent, MouseEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

interface Props {
  label: ReactNode;
  ariaLabel?: string;
  /** what the button's tooltip says */
  tip?: string;
  children: ReactNode;
}

/**
 * A button that opens a small panel of items under it. It closes on Escape, on
 * a press outside it, when focus moves out of it, and after a click on a link
 * or a `<button data-closes>` inside it; a button that swaps the panel's
 * content leaves `data-closes` off.
 */
export function Menu({ label, ariaLabel, tip, children }: Props) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  /** Closes the menu, keeping focus that was inside it on the summary rather than losing it with the panel. */
  const close = () => {
    const menu = ref.current!;
    if (menu.contains(document.activeElement)) menu.querySelector('summary')!.focus();
    menu.open = false;
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      // not close(): the press is about to move focus to where it landed
      if (!ref.current!.contains(event.target as Node)) ref.current!.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const closeAfterItem = (event: MouseEvent) => {
    if ((event.target as Element).closest('a, button[data-closes]')) close();
  };

  // a press on plain content inside the panel blurs to nothing, and must not close it
  const closeOnFocusOut = (event: FocusEvent<HTMLDetailsElement>) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
      event.currentTarget.open = false;
    }
  };

  return (
    <details
      className="menu"
      ref={ref}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      onBlur={closeOnFocusOut}
    >
      <summary className="button" aria-label={ariaLabel} data-tip={tip}>
        {label}
      </summary>
      <div className="menu-items" onClick={closeAfterItem}>
        {children}
      </div>
    </details>
  );
}
