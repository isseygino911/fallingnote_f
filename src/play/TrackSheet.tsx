import { useMemo, useState } from 'react';
import type { Looper } from './looper.ts';
import { gridSixteenths } from './notation.ts';
import type { Sheet } from './sheet.ts';
import { barLength } from './sheet.ts';
import type { SheetTransport } from './SheetPanel.tsx';
import { SheetPanel } from './SheetPanel.tsx';
import { sheetLoop, trackSheet } from './trackSheet.ts';

/** How hard a note tried out on the sheet sounds. */
const AUDITION_VELOCITY = 0.8;

/**
 * One track as sheet music, from the start of its clip: the track chosen here, else the armed
 * one, else the first that is not drums. Editing the sheet edits the track's notes, a step of the
 * tracks' Undo, and the main transport plays it.
 */
export function TrackSheet({ looper }: { looper: Looper }) {
  const [picked, setPicked] = useState<number | null>(null);
  const tracks = looper.layers.filter((layer) => !layer.drums);
  const layer = tracks.find((l) => l.id === picked) ?? tracks.find((l) => l.id === looper.armed) ?? tracks[0];
  const { barTicks, bpm, signature } = looper;
  /** a sixteenth, in ticks */
  const unit = barTicks / barLength(signature);
  const notes = layer?.notes;
  const sheet = useMemo(() => trackSheet(notes ?? [], bpm, signature, unit), [notes, bpm, signature, unit]);
  const id = layer?.id;
  const player = useMemo((): SheetTransport => {
    const track = () => looper.layers.find((l) => l.id === id);
    /** Where timeline tick `tick` falls in the track's clip, in sixteenths; null outside it. */
    const inClip = (tick: number) => {
      const layer = track();
      const bar = layer ? looper.loopBar(layer, looper.sourceBar(Math.floor(tick / barTicks))) : null;
      return bar === null ? null : (bar * barTicks + (tick % barTicks)) / unit;
    };
    return {
      from: () => inClip(looper.startBar * barTicks) ?? 0,
      position: () => {
        const tick = looper.heardTick();
        return tick === null ? null : inClip(tick);
      },
      seek: (at) => {
        const layer = track();
        if (layer) looper.setStart(looper.timelineBar(layer.from / barTicks + Math.floor((at * unit) / barTicks)));
      },
      audition: (pitch, length) => {
        const layer = track();
        if (layer) looper.preview(layer, { tick: 0, duration: length * unit, pitch, drum: false, velocity: AUDITION_VELOCITY });
      },
    };
  }, [looper, id, barTicks, unit]);

  if (!layer)
    return (
      <section className="sheet" id="sheet-panel" aria-label="Sheet music of a track">
        <div className="sheet-head">
          <h2>Sheet</h2>
          <p className="sheet-hint">No track to write yet: record one, or press + Track.</p>
        </div>
      </section>
    );
  const loop = { bars: layer.bars, notes: layer.notes };
  const edit = (next: Sheet) => {
    const made = sheetLoop(loop, next, unit, barTicks);
    // an edit that changes nothing, such as a length the note already has, is no step to undo
    const unchanged = made.bars === loop.bars && made.notes.length === loop.notes.length && made.notes.every((note) => loop.notes.includes(note));
    if (!unchanged) looper.setLoop(layer.id, made, true);
  };
  return (
    <SheetPanel
      heading={
        <select aria-label="Track shown as sheet music" data-tip="The track shown as sheet music" value={layer.id} onChange={(e) => setPicked(Number(e.target.value))}>
          {tracks.map((track) => (
            <option key={track.id} value={track.id}>
              {track.name}
            </option>
          ))}
        </select>
      }
      sheet={sheet}
      minBars={layer.bars}
      player={player}
      playing={looper.beat !== null}
      grid={gridSixteenths(looper.quantize)}
      onEdit={edit}
      canUndo={looper.canRevert}
      canRedo={looper.canRedo}
      onUndo={() => looper.revert()}
      onRedo={() => looper.redo()}
      onClear={() => edit({ ...sheet, notes: [] })}
    />
  );
}
