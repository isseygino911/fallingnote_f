import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { UploadKind, UploadMeta } from '../api/library.ts';
import { deleteUpload, getUploadScore, listUploads, updateUpload } from '../api/library.ts';
import type { SheetSummary } from '../api/sheets.ts';
import { deleteSheet, getScore, listSheets } from '../api/sheets.ts';
import { formatDateTime } from '../format.ts';
import { transposedKeyLabel } from '../player/transposeLabel.ts';
import { sheetPath, uploadPath } from '../routes.ts';
import { downloadPdf } from '../sheet/pdf.ts';
import { loadVerovio } from '../sheet/verovio.ts';
import { arrange } from '../transpose/arrange.ts';
import { keyName, signatureOf } from '../transpose/key.ts';
import { ListRow } from './ListRow.tsx';

const KIND_LABELS: Record<UploadKind, string> = {
  pdf: 'PDF',
  picture: 'Picture',
  musicxml: 'MusicXML',
  mxl: 'MXL',
  midi: 'MIDI',
};

/** A song's key, spelled as the uploads' keys are: "A♭ major". */
const songKeyName = (key: NonNullable<SheetSummary['key']>) => keyName(signatureOf(key));

/** Saves a song's sheet as it was made; the song's transpose is for the player. */
async function saveSheetPdf(sheet: SheetSummary): Promise<void> {
  const [createToolkit, musicXml] = await Promise.all([loadVerovio(), getScore(sheet.songId)]);
  return downloadPdf(createToolkit, musicXml, sheet.title);
}

/** Saves an uploaded sheet the way its transposer would, at the settings it was left at. */
async function saveUploadPdf(upload: UploadMeta): Promise<void> {
  const [createToolkit, musicXml] = await Promise.all([loadVerovio(), getUploadScore(upload.id)]);
  const { source, interval, fileTitle } = arrange(musicXml, upload.settings);
  return downloadPdf(createToolkit, source, fileTitle, { transpose: interval });
}

interface SectionProps {
  title: string;
  /** what to say when there are no rows */
  empty: string;
  /** null until the list has loaded */
  rows: ReactNode[] | null;
}

function Section({ title, empty, rows }: SectionProps) {
  return (
    <section className="sheets" aria-label={title}>
      <h2>{title}</h2>
      {rows?.length === 0 && <p className="empty">{empty}</p>}
      {rows && rows.length > 0 && <ul className="songs">{rows}</ul>}
    </section>
  );
}

/** Every sheet there is: the ones made from songs, then the ones uploaded to be transposed. Newest first. */
export function SheetList() {
  const [sheets, setSheets] = useState<SheetSummary[] | null>(null);
  const [uploads, setUploads] = useState<UploadMeta[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const fail = (reason: Error) => setLoadError(reason.message);
    listSheets().then(setSheets, fail);
    listUploads().then(setUploads, fail);
  }, []);

  const renameUpload = (id: string, title: string) =>
    updateUpload(id, { title }).then((updated) =>
      setUploads((current) => current && current.map((other) => (other.id === updated.id ? updated : other))),
    );

  return (
    <main className="library">
      <h1>Sheets</h1>
      {loadError && (
        <p className="error" role="alert">
          Could not load the sheets: {loadError}
        </p>
      )}

      <Section
        title="With audio"
        empty="No sheets yet. Open a song and choose Sheet music to make one."
        rows={
          sheets &&
          sheets.map((sheet) => (
            <ListRow
              noun="sheet"
              key={sheet.songId}
              title={sheet.title}
              details={[sheet.key && transposedKeyLabel(sheet.key, sheet.transpose, songKeyName), formatDateTime(sheet.madeAt)]
                .filter(Boolean)
                .join(' · ')}
              href={sheetPath(sheet.songId)}
              savePdf={() => saveSheetPdf(sheet)}
              // only the sheet: the song stays
              remove={() =>
                deleteSheet(sheet.songId).then(() =>
                  setSheets((current) => current && current.filter((other) => other.songId !== sheet.songId)),
                )
              }
            />
          ))
        }
      />

      <Section
        title="Without audio"
        empty="No sheets yet. Add one under Transpose a sheet and it is kept here."
        rows={
          uploads &&
          uploads.map((upload) => (
            <ListRow
              noun="sheet"
              key={upload.id}
              title={upload.title}
              details={[keyName(upload.settings.to), formatDateTime(upload.createdAt), KIND_LABELS[upload.kind]].join(
                ' · ',
              )}
              href={uploadPath(upload.id)}
              rename={(title) => renameUpload(upload.id, title)}
              savePdf={() => saveUploadPdf(upload)}
              remove={() =>
                deleteUpload(upload.id).then(() =>
                  setUploads((current) => current && current.filter((other) => other.id !== upload.id)),
                )
              }
            />
          ))
        }
      />
    </main>
  );
}
