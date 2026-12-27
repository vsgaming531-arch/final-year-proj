/** Lets only so many runs work at the same time. The others wait in the order they came. */
export function createLine(limit: () => number) {
  const working = new Set<string>();
  let waiting: { id: string; start: () => void }[] = [];
  /** Starts whoever may start now. Also call it after the limit changes. */
  const move = () => {
    while (waiting.length && (limit() === 0 || working.size < limit())) {
      const next = waiting.shift()!;
      working.add(next.id);
      next.start();
    }
  };
  return {
    move,
    isFull: () => limit() !== 0 && working.size + waiting.length >= limit(),
    /** Resolves when it is this run's turn. */
    enter: (id: string) => new Promise<void>((start) => {
      waiting.push({ id, start });
      move();
    }),
    /** Gives the place to the next one. Also for a run that was stopped while it waited. */
    leave: (id: string) => {
      working.delete(id);
      waiting = waiting.filter((w) => w.id !== id);
      move();
    },
  };
}
