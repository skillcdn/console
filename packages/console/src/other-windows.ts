// Who is signed in, said between the windows of one browser (ADR-0334). They hold one session
// between them, so whoever signs in or out in one does it for all; a window that is told asks
// the console who it is, and takes no other window's word for it.

/** The channel's name: of the console's own origin, where nothing else says anything on it. */
const CHANNEL = "skillcdn-console:signed-in";

/** What of a browser's `BroadcastChannel` is used here, so that a test brings its own. */
export interface WindowChannel {
  onmessage: ((message: { readonly data: unknown }) => void) | null;
  postMessage(said: string | null): void;
  close(): void;
}

export interface OtherWindows {
  /** Tells the other windows who is signed in, by their id, or that nobody is. */
  say(personId: string | null): void;
  close(): void;
}

/** The browser's other windows of this console, heard until closed; nothing where the browser joins none. */
export function otherWindows(
  heard: (personId: string | null) => void,
  open: ((name: string) => WindowChannel) | undefined = typeof BroadcastChannel === "undefined"
    ? undefined
    : (name) => new BroadcastChannel(name) as WindowChannel,
): OtherWindows | undefined {
  if (open === undefined) {
    return undefined;
  }
  const channel = open(CHANNEL);
  channel.onmessage = ({ data }) => {
    if (data === null || typeof data === "string") {
      heard(data);
    }
  };
  return {
    say: (personId) => channel.postMessage(personId),
    close: () => channel.close(),
  };
}
