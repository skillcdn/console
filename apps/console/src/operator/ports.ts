import type { ProviderKey, WorkspaceBound } from "@skillcdn/console/api";
import type { WorkspaceServed, WorkspaceTrouble } from "@skillcdn/console/front-door/api";
import type { WorkspaceRow } from "../db/control/workspaces.js";

// What the operator's code is handed of the workspaces it speaks of (ADR-0367). It holds the
// control database and nothing of any workspace's own: what a workspace is, in numbers, and the
// few things that are done inside one, come through here, so that no page of an operator's can
// be written with a workspace's board in its hands. A test reads the imports of this directory.

/** A workspace in numbers: counts and versions, and no word anybody wrote in it. */
export interface WorkspaceFigures {
  readonly readAt: Date;
  /** Whether it is served, or what stops it (ADR-0364). */
  readonly served: WorkspaceServed;
  /** What it holds, by the names of its bounds; nothing where it could not be read. */
  readonly held: Readonly<Record<WorkspaceBound, number>> | undefined;
  /** Its runners by the version each runs from, and how many of them were heard from lately. */
  readonly runners: readonly {
    readonly version: string;
    readonly count: number;
    readonly heard: number;
  }[];
  readonly troubles: readonly { readonly kind: WorkspaceTrouble; readonly count: number }[];
}

/** What a workspace is asked to be made with, each read already. */
export interface MakingAsked {
  readonly slug: string;
  readonly name: string;
  readonly host: string;
  readonly administrator: string;
  /** The half-made workspace it goes on with, by its id; `null` for a new one, which goes on with none. */
  readonly goesOnWith: string | null;
}

/**
 * Why nothing was taken away, where there is more to say of it than that the server refused: the
 * workspace is not the one that was seen, or stands otherwise since; or another was being made or
 * taken away for as long as this one waited.
 */
export type NotRemoved = "changed" | "busy";

/** Why none was begun: as with `NotRemoved`, of the workspace it was to go on with; or the short name or the host is another's. */
export type NotBegun = NotRemoved | "slug_taken" | "host_taken";

/** A making that began, and goes on whoever watches it; or why none did, in the server's words, and at which step. */
export type MakingBegun =
  | { readonly begun: WorkspaceRow }
  | { readonly refused: string; readonly step: string; readonly why?: NotBegun | undefined };

/** A workspace as whoever asks to have it taken away saw it: which one it was, and how it stood. */
export type WorkspaceSeen = Pick<WorkspaceRow, "id" | "state">;

/** What the operator's pages do that is done outside the control database, each in an operator's name. */
export interface OperatorPorts {
  /** Reads a workspace's numbers; answers what stops it where it is not served, and never rejects for that. */
  readonly figures: (workspace: WorkspaceRow) => Promise<WorkspaceFigures>;
  /** Begins to make a workspace, or goes on with one half made. */
  readonly make: (operatorId: string, asked: MakingAsked) => Promise<MakingBegun>;
  /**
   * Begins to take a workspace away for good, or goes on with one that stopped half-way; or says
   * why nothing was begun, in the server's words.
   */
  readonly remove: (
    operatorId: string,
    slug: string,
    seen: WorkspaceSeen,
  ) => Promise<
    { readonly begun: true } | { readonly refused: string; readonly why?: NotRemoved | undefined }
  >;
  /**
   * Makes a login an administrator of a workspace: at once where it is in already, else at its
   * first sign-in. Answers whether it is so, and never whether the login was known there.
   */
  readonly nameAdministrator: (
    operatorId: string,
    workspace: WorkspaceRow,
    login: string,
  ) => Promise<boolean>;
}

/** An account an identity provider said signed in. */
export interface SignedInAccount {
  readonly provider: ProviderKey;
  readonly accountId: string;
  readonly login: string;
}
