import { LIBRARY_HREF, transposeSheetHref } from './routes.ts';

interface Props {
  current: 'songs' | 'transpose' | null;
}

/** The main menu, shown on every page outside a song. */
export function AppNav({ current }: Props) {
  return (
    <nav className="nav" aria-label="Main">
      <span className="brand">Tonika</span>
      <a href={LIBRARY_HREF} aria-current={current === 'songs' ? 'page' : undefined}>
        Songs
      </a>
      <a href={transposeSheetHref()} aria-current={current === 'transpose' ? 'page' : undefined}>
        Transpose a sheet
      </a>
    </nav>
  );
}
