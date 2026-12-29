import type { RefusalCode } from "./refusals.js";

/**
 * Base class for errors that cross a boundary. `code` is stable and safe to show; `message` is
 * for logs. Edges translate the code into an HTTP status and never forward the message blindly:
 * a code is one the API answers with, whose status is said once (`refusals.ts`), but for a
 * port's, which reaches nobody by its code.
 */
export class DomainError<Code extends string = RefusalCode> extends Error {
  readonly code: Code;

  constructor(code: Code, message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

/**
 * A write in a project that is archived (ADR-0193). Thrown where the board is told of a change,
 * so that it holds whichever way the write came: a route, a plugin, a job. Every edge answers it
 * with its code.
 */
export class ProjectArchivedError extends DomainError {
  constructor() {
    super("project.archived", "the project is archived, and nothing is written in it");
  }
}

/**
 * A write for a member who is out (ADR-0352): let go, or erased. Thrown by a writer that asks
 * again in its own transaction, since whoever asked was decided before their body was read and
 * may have been let go and erased since. Every edge answers it as it answers the next request
 * of the same caller. Where the member is the caller: `auth.deactivated` for one let go,
 * `auth.required` for one erased, whose token is gone. Where it is the agent account the caller
 * wrote to, there is no such account any more.
 */
export class MemberOutError extends DomainError {
  readonly erased: boolean;
  /** Whose write it was, or to whom. */
  readonly personId: string;

  constructor(how: "deactivated" | "erased", personId: string) {
    super(
      how === "erased" ? "auth.required" : "auth.deactivated",
      how === "erased" ? "the member was erased" : "the member is deactivated",
    );
    this.erased = how === "erased";
    this.personId = personId;
  }
}
