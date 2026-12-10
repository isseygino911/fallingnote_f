import type { KeyboardEvent, ReactNode } from 'react';
import { useRef } from 'react';
import { Icon } from '../Icon.tsx';
import { setBars } from './loopEdit.ts';
import { trackColor } from './LoopBar.tsx';
import type { Layer, Looper } from './looper.ts';
import type { Baked } from './loops.ts';

/**
 * A track's notes as an editor changes them: `apply` shows and plays a change still being made
 * (a drag), `finish` makes all of it since one step of Undo, and `commit` is a change made at once.
 */
export function useLoopEdit(looper: Looper, layer: Layer) {
  /** the loop before an edit still being made */
  const before = useRef<Baked | null>(null);
  const loop: Baked = { bars: layer.bars, notes: layer.notes };
  const apply = (next: Baked) => {
    before.current ??= loop;
    looper.setLoop(layer.id, next);
  };
  const finish = () => {
    const from = before.current;
    before.current = null;
    const made: Baked = { bars: layer.bars, notes: layer.notes };
    if (!from || (from.bars === made.bars && from.notes === made.notes)) return;
    looper.setLoop(layer.id, from);
    looper.setLoop(layer.id, made, true);
  };
  const commit = (next: Baked) => {
    if (next !== loop) looper.setLoop(layer.id, next, true);
  };
  return { loop, apply, finish, commit };
}

/** Where the transport is across a track's editor, 0–1; null while the track is not being played there. */
export const editorPlayhead = (looper: Looper, layer: Layer) => (tick: number) => {
  const { barTicks } = looper;
  const loopBar = looper.loopBar(layer, looper.sourceBar(Math.floor(tick / barTicks)));
  return !layer.playing || loopBar === null ? null : (loopBar * barTicks + (tick % barTicks)) / (layer.bars * barTicks);
};

/**
 * The frame of a track's editor under the tracks: its name, its length in bars, undo and redo,
 * the editor's own tools (`tools`), a hint and Close, over the editor itself. ⌘Z, ⇧⌘Z and Esc
 * act while it has the focus; `onKey` gets the other keys and says whether it took one.
 */
export function LoopEditor({
  looper,
  layer,
  className,
  tools,
  hint,
  onStep,
  onKey,
  onClose,
  children,
}: {
  looper: Looper;
  layer: Layer;
  className: string;
  tools?: ReactNode;
  hint: string;
  /** after an undo or a redo, which may have taken away what was selected */
  onStep?: () => void;
  onKey?: (e: KeyboardEvent) => boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const step = (go: 'revert' | 'redo') => {
    looper[go]();
    onStep?.();
  };
  const resize = (bars: number) => {
    const loop: Baked = { bars: layer.bars, notes: layer.notes };
    looper.setLoop(layer.id, setBars(loop, bars, looper.barTicks), true);
  };
  return (
    <section
      className={`piano-roll ${className}`}
      aria-label={`Edit ${layer.name}`}
      style={trackColor(layer)}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement) return;
        const command = e.metaKey || e.ctrlKey;
        if (command && e.key.toLowerCase() === 'z') step(e.shiftKey ? 'redo' : 'revert');
        else if (e.key === 'Escape') onClose();
        else if (!onKey?.(e)) return;
        e.preventDefault();
      }}
    >
      <header>
        <strong className="roll-title">{layer.name}</strong>
        <span className="roll-label">Length</span>
        <div className="group" role="group" aria-label="Length">
          <button
            type="button"
            aria-label="One bar shorter"
            data-tip="One bar shorter: the last bar and its notes go"
            disabled={layer.bars <= 1}
            onClick={() => resize(layer.bars - 1)}
          >
            −
          </button>
          <span className="roll-bars">
            {layer.bars} {layer.bars === 1 ? 'bar' : 'bars'}
          </span>
          <button type="button" aria-label="One bar longer" data-tip="One bar longer: an empty bar at the end" onClick={() => resize(layer.bars + 1)}>
            +
          </button>
        </div>
        <button
          type="button"
          aria-label="Undo"
          data-tip="Undo the last edit"
          data-key="⌘Z"
          disabled={!looper.canRevert}
          onClick={() => step('revert')}
        >
          <Icon name="undo" />
        </button>
        <button type="button" aria-label="Redo" data-tip="Redo" data-key="⇧⌘Z" disabled={!looper.canRedo} onClick={() => step('redo')}>
          <Icon name="redo" />
        </button>
        {tools}
        <p className="hint">{hint}</p>
        <button type="button" aria-label="Close editor" data-tip="Close the editor" data-key="Esc" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </section>
  );
}
