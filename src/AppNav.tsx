import type { ReactNode } from 'react';
import { Logo } from './brand/Logo.tsx';
import { Link } from './router.ts';
import { LIBRARY_PATH, PLAY_PATH, SHEETS_PATH, TRANSPOSE_PATH } from './routes.ts';

interface Props {
  current: 'songs' | 'sheets' | 'transpose' | 'play' | null;
  /** what the page adds at the end of the row, such as the Play page's song controls */
  children?: ReactNode;
}

const PAGES = [
  { id: 'songs', href: LIBRARY_PATH, label: 'Songs' },
  { id: 'sheets', href: SHEETS_PATH, label: 'Sheets' },
  { id: 'transpose', href: TRANSPOSE_PATH, label: 'Transpose' },
  { id: 'play', href: PLAY_PATH, label: 'Studio' },
] as const;

/** The main menu, shown on every page outside a song. */
export function AppNav({ current, children }: Props) {
  return (
    <nav className="nav" aria-label="Main">
      <span className="brand">
        <Logo />
        TONIKA
      </span>
      {PAGES.map(({ id, href, label }) => (
        <Link key={id} href={href} aria-current={current === id ? 'page' : undefined}>
          {label}
        </Link>
      ))}
      {children}
    </nav>
  );
}
