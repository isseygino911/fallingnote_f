import { Logo } from './brand/Logo.tsx';
import { Link } from './router.ts';
import { LIBRARY_PATH, SHEETS_PATH, TRANSPOSE_PATH } from './routes.ts';

interface Props {
  current: 'songs' | 'sheets' | 'transpose' | null;
}

/** The main menu, shown on every page outside a song. */
export function AppNav({ current }: Props) {
  return (
    <nav className="nav" aria-label="Main">
      <span className="brand">
        <Logo />
        TONIKA
      </span>
      <Link href={LIBRARY_PATH} aria-current={current === 'songs' ? 'page' : undefined}>
        Songs
      </Link>
      <Link href={SHEETS_PATH} aria-current={current === 'sheets' ? 'page' : undefined}>
        Sheets
      </Link>
      <Link href={TRANSPOSE_PATH} aria-current={current === 'transpose' ? 'page' : undefined}>
        Transpose a sheet
      </Link>
    </nav>
  );
}
