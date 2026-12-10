import { useRef } from 'react';
import type { CSSProperties } from 'react';
import { barSteps, setStep, stepOf } from './loopEdit.ts';
import { editorPlayhead, LoopEditor, useLoopEdit } from './LoopEditor.tsx';
import type { Layer, Looper } from './looper.ts';
import { Playhead } from './TrackView.tsx';

/** How hard a hit clicked into the grid is. */
const STEP_VELOCITY = 0.8;

/**
 * A drum track as a step grid: a row for each pad, a cell for each sixteenth. Click a cell to
 * put a hit there or take it out; drag along cells to fill or clear a run of them. A drag is
 * one step of the tracks' Undo.
 */
export function DrumGrid({
  looper,
  layer,
  pads,
  onClose,
}: {
  looper: Looper;
  layer: Layer;
  /** the drum pads' names, pad 0 first */
  pads: string[];
  onClose: () => void;
}) {
  const { loop, apply, finish } = useLoopEdit(looper, layer);
  /** the drag under way: whether it fills cells or clears them, and the step it last reached; null when none is */
  const painting = useRef<{ to: boolean; step: number } | null>(null);
  const perBar = barSteps(looper.signature);
  const perBeat = perBar / Number(looper.signature.split('/')[0]);
  const stepTicks = looper.barTicks / perBar;
  const steps = loop.bars * perBar;
  const on = new Set(loop.notes.filter((note) => note.drum).map((note) => `${note.pitch}.${stepOf(note.tick, stepTicks)}`));

  /** Switches a cell and sounds a hit put there. */
  const set = (pad: number, step: number, to: boolean) => {
    // the track as it is now: a fast drag enters several cells between two renders
    const now = { bars: layer.bars, notes: layer.notes };
    const next = setStep(now, pad, step, stepTicks, to, STEP_VELOCITY);
    if (next === now) return;
    apply(next);
    if (to) looper.preview(layer, next.notes[next.notes.length - 1]);
  };
  /** The drag reaches a cell: it and the steps passed over since the last one take the drag's state, as a fast pointer skips cells. */
  const paint = (pad: number, step: number) => {
    const drag = painting.current;
    if (!drag) return;
    const by = step < drag.step ? -1 : 1;
    for (let at = drag.step; at !== step + by; at += by) set(pad, at, drag.to);
    drag.step = step;
  };
  const stop = () => {
    painting.current = null;
    finish();
  };

  return (
    <LoopEditor
      looper={looper}
      layer={layer}
      className="drum-grid"
      hint="Click a step to add a hit · click it again to remove it · drag to fill a run"
      onClose={onClose}
    >
      <div className="roll-body" onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}>
        <div className="steps" style={{ '--steps': steps } as CSSProperties}>
          {/* the pads as on the panel: the highest on top */}
          {pads
            .map((name, pad) => ({ name, pad }))
            .reverse()
            .map(({ name, pad }) => (
              <div key={pad} className="step-row" role="group" aria-label={name}>
                <span className="step-pad">{name}</span>
                {Array.from({ length: steps }, (_, step) => {
                  const lit = on.has(`${pad}.${step}`);
                  return (
                    <button
                      key={step}
                      type="button"
                      className={[
                        'step-cell',
                        step % perBar === 0 ? 'bar' : step % perBeat === 0 ? 'beat' : '',
                        // the beats shaded in turn, to count along
                        Math.floor(step / perBeat) % 2 ? 'odd' : '',
                      ].join(' ')}
                      aria-pressed={lit}
                      aria-label={`${name}, bar ${Math.floor(step / perBar) + 1}, step ${(step % perBar) + 1}`}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        // the pointer is free to enter the next cells of the drag
                        e.currentTarget.releasePointerCapture(e.pointerId);
                        painting.current = { to: !lit, step };
                        set(pad, step, !lit);
                      }}
                      onPointerEnter={() => paint(pad, step)}
                      // pointer presses are handled above; this is the keyboard's Enter or Space
                      onClick={(e) => {
                        if (e.detail !== 0) return;
                        set(pad, step, !lit);
                        finish();
                      }}
                    />
                  );
                })}
              </div>
            ))}
          <div className="steps-playhead">
            <Playhead looper={looper} at={editorPlayhead(looper, layer)} />
          </div>
        </div>
      </div>
    </LoopEditor>
  );
}
