import { TRANSPOSE_HREF, playerHref } from './routes.ts';

interface Props {
  current: 'songs' | 'transpose' | null;
}

/** The main menu, shown on every page outside a song. */
export function AppNav({ current }: Props) {
  return (
    <nav className="nav" aria-label="Main">
      <span className="brand">Tonika</span>
      <a href={playerHref()} aria-current={current === 'songs' ? 'page' : undefined}>
        Songs
      </a>
      <a href={TRANSPOSE_HREF} aria-current={current === 'transpose' ? 'page' : undefined}>
        Transpose a sheet
      </a>
    </nav>
  );
}
