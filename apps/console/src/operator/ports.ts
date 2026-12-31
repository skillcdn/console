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
 * Why none was begun, where there is more to say of it than that the server refused: the workspace
 * it was to go on with is not the one that was seen, or stands otherwise since; another was being
 * made or taken away for as long as this one waited; or the short name or the host is another's.
 */
export type NotBegun = "changed" | "busy" | "slug_taken" | "host_taken";

/** A making that began, and goes on whoever watches it; or why none did, in the server's words, and at which step. */
export type MakingBegun =
  | { readonly begun: WorkspaceRow }
  | { readonly refused: string; readonly step: string; readonly why?: NotBegun | undefined };

/**
 * What keeps a workspace that is not served from being opened again: its database does not
 * answer, or is not at this build's schema yet, or what its row keeps sealed of it does not open.
 */
export type NotOpened = "unreachable" | "schema" | "keys";

/** What the operator's pages do that is done outside the control database, each in an operator's name. */
export interface OperatorPorts {
  /** Reads a workspace's numbers; answers what stops it where it is not served, and never rejects for that. */
  readonly figures: (workspace: WorkspaceRow) => Promise<WorkspaceFigures>;
  /** Begins to make a workspace, or goes on with one half made. */
  readonly make: (operatorId: string, asked: MakingAsked) => Promise<MakingBegun>;
  /**
   * Takes the time a workspace was not served out of its dates (ADR-0407), before it is served
   * again. Answers what kept it from that, or nothing once it is so.
   */
  readonly takeStillnessOut: (
    workspace: WorkspaceRow,
    still: { readonly since: Date; readonly now: Date },
  ) => Promise<NotOpened | undefined>;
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
