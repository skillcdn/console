/**
 * Base class for errors that cross a boundary. `code` is stable and safe to show; `message` is
 * for logs. Edges translate the code into an HTTP status and never forward the message blindly.
 */
export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { readonly cause?: unknown }) {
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
