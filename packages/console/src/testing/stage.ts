import type { PageView } from "../page-view.js";

// Test support, left out of what is built: a clock a test moves and a view it hides and shows,
// for what reads and listens by both (`kept.ts`, `changes-stream.ts`).

/** Lets what was answered be taken: the promises of this turn, and those they began. */
export const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export interface Stage {
  readonly view: PageView;
  readonly now: () => number;
  readonly later: (run: () => void, ms: number) => () => void;
  /** Lets time pass, running what waited for it in its order. */
  pass(ms: number): Promise<void>;
  hide(): void;
  show(): Promise<void>;
}

export function createStage(): Stage {
  let now = 0;
  let hidden = false;
  const waiting: { readonly at: number; readonly run: () => void }[] = [];
  const back = new Set<() => void>();
  const gone = new Set<() => void>();
  const heardBy = (listeners: Set<() => void>) => (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    view: { hidden: () => hidden, onVisible: heardBy(back), onHidden: heardBy(gone) },
    now: () => now,
    later: (run, ms) => {
      const one = { at: now + ms, run };
      waiting.push(one);
      return () => {
        const at = waiting.indexOf(one);
        if (at >= 0) {
          waiting.splice(at, 1);
        }
      };
    },
    async pass(ms) {
      const until = now + ms;
      for (;;) {
        const next = waiting
          .filter((one) => one.at <= until)
          .sort((a, b) => a.at - b.at)
          .at(0);
        if (next === undefined) {
          break;
        }
        waiting.splice(waiting.indexOf(next), 1);
        now = next.at;
        next.run();
        await settled();
      }
      now = until;
      await settled();
    },
    hide() {
      hidden = true;
      for (const listener of [...gone]) {
        listener();
      }
    },
    async show() {
      hidden = false;
      for (const listener of [...back]) {
        listener();
      }
      await settled();
    },
  };
}
