/** Turns at something only so many may do at once, handed on in the order they were asked for. */
export class SoManyAtOnce {
  readonly #most: number;
  readonly #waitingAtMost: number;
  #running = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(most: number, waitingAtMost = Number.POSITIVE_INFINITY) {
    this.#most = most;
    this.#waitingAtMost = waitingAtMost;
  }

  /** Whether nobody has a turn or waits for one. */
  get idle(): boolean {
    return this.#running === 0 && this.#waiting.length === 0;
  }

  /** A turn, waited for; nothing where as many wait already as may. What it answers ends it. */
  async take(): Promise<(() => void) | undefined> {
    if (this.#running < this.#most) {
      this.#running += 1;
    } else if (this.#waiting.length < this.#waitingAtMost) {
      // The turn is handed over as it ends, so nobody takes it in between.
      await new Promise<void>((resolve) => {
        this.#waiting.push(resolve);
      });
    } else {
      return undefined;
    }
    let ended = false;
    return () => {
      if (ended) {
        return;
      }
      ended = true;
      const next = this.#waiting.shift();
      if (next === undefined) {
        this.#running -= 1;
      } else {
        next();
      }
    };
  }
}
