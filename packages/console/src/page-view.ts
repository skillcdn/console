/** Whether the console's page is in view, for whatever reads and listens only while it is: the document's own word, and in a test the test's. */
export interface PageView {
  readonly hidden: () => boolean;
  /** Tells each time it comes back into view, until what is answered is called. */
  readonly onVisible: (listener: () => void) => () => void;
  /** Tells each time it goes out of view, until what is answered is called. */
  readonly onHidden: (listener: () => void) => () => void;
}

/**
 * How long after a window went out of view a stream it holds is let go of: whoever looks
 * something up in another window comes back to one that never stopped hearing.
 */
export const STREAM_HIDDEN_MS = 30_000;

const onChangeTo =
  (state: DocumentVisibilityState) =>
  (listener: () => void): (() => void) => {
    if (typeof document === "undefined") {
      return () => undefined;
    }
    const onChange = () => {
      if (document.visibilityState === state) {
        listener();
      }
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  };

/** The document the console's page is: out of view while its tab is in the background. */
export const documentView: PageView = {
  hidden: () => typeof document !== "undefined" && document.visibilityState === "hidden",
  onVisible: onChangeTo("visible"),
  onHidden: onChangeTo("hidden"),
};
