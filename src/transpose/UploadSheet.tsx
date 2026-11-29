import { useEffect, useMemo, useState } from 'react';
import { HttpError } from '../api/base.ts';
import type { UploadMeta } from '../api/library.ts';
import { getUpload, getUploadScore, updateUpload } from '../api/library.ts';
import { StaffRingLoader } from '../loaders/Loader.tsx';
import { latestSaver } from '../player/latestSaver.ts';
import { Link, navigate } from '../router.ts';
import { SHEETS_PATH, TRANSPOSE_PATH } from '../routes.ts';
import type { TransposeSettings } from './arrange.ts';
import { Transposer } from './Transposer.tsx';

/** A sheet kept in Sheets, open in the transposer at the settings it was left at. They are saved as they change. */
export function UploadSheet({ id }: { id: string }) {
  const [sheet, setSheet] = useState<{ meta: UploadMeta; musicXml: string } | null>(null);
  // set when there is no sheet to show
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getUpload(id), getUploadScore(id)]).then(
      ([meta, musicXml]) => {
        if (!cancelled) setSheet({ meta, musicXml });
      },
      (reason: Error) => {
        if (cancelled) return;
        // 400: the backend has no use for this id
        const gone = reason instanceof HttpError && (reason.status === 404 || reason.status === 400);
        setNotice(gone ? 'This sheet no longer exists.' : `Could not open the sheet: ${reason.message}`);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  const save = useMemo(
    () =>
      latestSaver(
        (settings: TransposeSettings) => updateUpload(id, { settings }).then(() => setSaveError(null)),
        (reason) => setSaveError(reason.message),
      ),
    [id],
  );

  if (notice) {
    return (
      <main className="notice">
        <p>{notice}</p>
        <Link href={SHEETS_PATH}>Back to Sheets</Link>
      </main>
    );
  }
  if (!sheet) {
    return (
      <main className="loading">
        <StaffRingLoader progress={0} status="Opening the sheet" />
      </main>
    );
  }
  return (
    <Transposer
      musicXml={sheet.musicXml}
      initialSettings={sheet.meta.settings}
      fromMidi={sheet.meta.kind === 'midi'}
      unsaved={saveError ?? undefined}
      onSettingsChange={save}
      onNew={() => navigate(TRANSPOSE_PATH)}
    />
  );
}
