/** How many steps back undo can go. */
const DEPTH = 100;

/** A value with undo and redo. */
export class History<T> {
  private past: T[] = [];
  private future: T[] = [];

  constructor(public present: T) {}

  /** Makes `next` the present; a step undo can take back. The same value again is no step. */
  push(next: T) {
    if (next === this.present) return;
    this.past.push(this.present);
    if (this.past.length > DEPTH) this.past.shift();
    this.present = next;
    this.future = [];
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  undo() {
    const previous = this.past.pop();
    if (previous === undefined) return;
    this.future.push(this.present);
    this.present = previous;
  }

  redo() {
    const next = this.future.pop();
    if (next === undefined) return;
    this.past.push(this.present);
    this.present = next;
  }
}
