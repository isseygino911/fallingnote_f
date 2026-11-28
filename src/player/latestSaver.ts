/**
 * Returns a function that saves one value at a time. Values handed over while
 * a save is under way collapse into the newest, which goes out as soon as that
 * save settles, so the last value given is always the last one saved. A failed
 * save is reported and does not stop later ones.
 */
export function latestSaver<T>(
  save: (value: T) => Promise<unknown>,
  onError: (reason: Error) => void,
): (value: T) => void {
  let saving = false;
  let waiting: { value: T } | null = null;

  const run = (value: T) => {
    saving = true;
    save(value)
      .catch(onError)
      .then(() => {
        saving = false;
        const next = waiting;
        waiting = null;
        if (next) run(next.value);
      });
  };

  return (value) => {
    if (saving) waiting = { value };
    else run(value);
  };
}
