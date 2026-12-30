import type { ServerResponse } from "node:http";
import type { Socket } from "node:net";

// How far an answer has gone, as far as the server can say: an answer is made in a moment, and
// may be minutes on its way, or for ever where nobody reads it. What is held for one until then
// asks here.

/** What the server hands over of a request's answer, as far as it is asked. */
export type Outgoing = Pick<ServerResponse, "once" | "closed" | "socket">;

/** The answer of a request, or nothing where it came over no connection. */
export function outgoingOf(env: unknown): Outgoing | undefined {
  const { outgoing } = (env ?? {}) as { readonly outgoing?: Outgoing | null };
  return typeof outgoing?.once === "function" ? outgoing : undefined;
}

/**
 * The bytes the system took by now of what was written on a connection. Of one long write Node
 * says no more than that it is not through, and only its handle how much still waits.
 */
export function takenOf(socket: Socket): number {
  const { _handle: handle } = socket as Socket & {
    readonly _handle?: { readonly bytesWritten: number; readonly writeQueueSize: number } | null;
  };
  return handle == null ? 0 : handle.bytesWritten - handle.writeQueueSize;
}

/** Whether an answer is a stream of events, which stays open and is held by the bound on streams. */
export const isEventStream = ({ headers }: Response): boolean =>
  headers.get("content-type")?.startsWith("text/event-stream") === true;
