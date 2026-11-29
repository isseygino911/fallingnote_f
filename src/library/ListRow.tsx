import type { FormEvent } from 'react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Menu } from '../Menu.tsx';
import { Link } from '../router.ts';

interface Props {
  /** what the row is, as its labels name it */
  noun: 'song' | 'sheet';
  /** the state the row is styled by, when it has one */
  status?: string;
  title: string;
  /** the line under the title */
  details: string;
  /** where the row opens; one without it opens nothing */
  href?: string;
  /** Saves a new title. A row without it takes its title from elsewhere, and has no Rename. */
  rename?: (title: string) => Promise<unknown>;
  /** A row with it has Download PDF. */
  savePdf?: () => Promise<void>;
  /** Deletes what the row shows; the list then drops the row. */
  remove: () => Promise<unknown>;
}

/** One row of a list of songs or sheets: a link to it, and a menu to rename it, download it or delete it. */
export function ListRow({ noun, status, title, details, href, rename, savePdf, remove }: Props) {
  const [mode, setMode] = useState<'view' | 'rename' | 'delete'>('view');
  const [newTitle, setNewTitle] = useState(title);
  const [makingPdf, setMakingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const row = useRef<HTMLLIElement>(null);

  const fail = (reason: Error) => setError(reason.message);

  /** Back to the plain row. The control that had focus goes with its form, so focus moves to the menu that returns. */
  const backToView = () => {
    flushSync(() => setMode('view'));
    row.current!.querySelector<HTMLElement>('.menu > summary')!.focus();
  };

  const submitRename = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    rename!(newTitle.trim()).then(backToView, fail);
  };

  const download = () => {
    setError(null);
    setMakingPdf(true);
    savePdf!()
      .catch(() => setError('Could not make the PDF.'))
      .finally(() => setMakingPdf(false));
  };

  const confirmDelete = () => {
    setError(null);
    remove().catch(fail);
  };

  const summary = (
    <>
      <span className="song-name">{title}</span>
      <span className="song-details">{makingPdf ? 'Making PDF…' : details}</span>
    </>
  );

  return (
    <li className={status ? `song ${status}` : 'song'} ref={row}>
      {mode === 'rename' ? (
        <form className="song-main" onSubmit={submitRename}>
          <input
            aria-label={`${noun === 'song' ? 'Song' : 'Sheet'} title`}
            autoFocus
            value={newTitle}
            onChange={(event) => setNewTitle(event.target.value)}
          />
          <button type="submit" className="primary" disabled={!newTitle.trim()}>
            Save
          </button>
          <button type="button" onClick={backToView}>
            Cancel
          </button>
        </form>
      ) : href ? (
        <Link className="song-main" href={href}>
          {summary}
        </Link>
      ) : (
        <div className="song-main">{summary}</div>
      )}

      {mode === 'view' && (
        <Menu label="…" ariaLabel={`Actions for ${title}`}>
          {rename && (
            <button
              type="button"
              onClick={() => {
                setNewTitle(title);
                setMode('rename');
              }}
            >
              Rename
            </button>
          )}
          {savePdf && (
            <button type="button" data-closes disabled={makingPdf} onClick={download}>
              Download PDF
            </button>
          )}
          <button type="button" onClick={() => setMode('delete')}>
            Delete
          </button>
        </Menu>
      )}
      {mode === 'delete' && (
        <div className="song-actions">
          <span>Delete this {noun}?</span>
          <button type="button" className="danger" onClick={confirmDelete}>
            Delete
          </button>
          <button type="button" autoFocus onClick={backToView}>
            Keep
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
