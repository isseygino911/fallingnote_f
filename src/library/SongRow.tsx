import type { SongMeta } from '../shared/types.ts';
import { deleteSong, updateSong } from '../api/songs.ts';
import { formatTime } from '../format.ts';
import { transposedKeyLabel } from '../player/transposeLabel.ts';
import { songPath } from '../routes.ts';
import { ListRow } from './ListRow.tsx';

const STAGE = {
  queued: 'Waiting to start…',
  downloading: 'Downloading audio…',
  transcribing: 'Transcribing notes…',
};

interface Props {
  song: SongMeta;
  onChange: (song: SongMeta) => void;
  onDelete: (id: string) => void;
}

function details(song: SongMeta): string {
  if (song.status === 'error') return `Failed: ${song.error ?? 'unknown error'}`;
  if (song.status !== 'ready') return STAGE[song.status];
  const key = song.keyOverride ?? song.detectedKey;
  // the key the song opens in, with its saved transpose
  const opensIn = key && transposedKeyLabel(key, song.transpose ?? 0);
  return [song.duration !== undefined && formatTime(song.duration), opensIn]
    .filter(Boolean)
    .join(' · ');
}

export function SongRow({ song, onChange, onDelete }: Props) {
  return (
    <ListRow
      noun="song"
      status={song.status}
      title={song.title}
      details={details(song)}
      href={song.status !== 'error' ? songPath(song.id) : undefined}
      rename={(title) => updateSong(song.id, { title }).then(onChange)}
      remove={() => deleteSong(song.id).then(() => onDelete(song.id))}
    />
  );
}
