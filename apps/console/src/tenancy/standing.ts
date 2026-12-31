import { recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  BeingOpened,
  closedOf,
  findWorkspaceRow,
  moveWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import type { NotOpened } from "../operator/ports.js";
import { halfMade } from "./half-made.js";
import type { TakeStillnessOut } from "./opening.js";

// How a workspace stands, as its operator says it (ADR-0370): `admin workspace suspend` has one
// read and changed by nobody's word, `close` keeps it whole and has it served to nobody, and
// `resume` serves it again from either. The row alone says it: every process is told as the row
// is written, and reads it again on its own timer where it was not. Nothing is written in the
// workspace but by `resume`, before the row says that it is served: the time it stood still is
// taken out of its dates (ADR-0407), so that its sessions, its tokens, its runs and whoever waits
// to be erased have the time they had left.

export interface StandingOptions {
  readonly control: ControlDatabase;
  readonly now: Date;
  /** What is done in a workspace that is opened again, before it is served. */
  readonly takeStillnessOut: TakeStillnessOut;
}

/** Why a workspace stays as it is that was to be opened, in the words said to whoever asked. */
const NOT_OPENED = {
  unreachable: "its database does not answer: run the same words again once it does",
  schema: "its database is not at this build's schema: run migrate first",
  keys: "what the control database keeps sealed of it does not open under the deployment's secret",
} as const satisfies Record<NotOpened, string>;

const ONCE_READ = "once every process has read the registry again, within a minute";

/** What is said of the dates of one that is opened again: taken on, or left where it is not known by how much. */
const MOVED_ON =
  ": its sign-ins, its open runs and whoever waits to be erased have the time they had left";
const LEFT_AS_THEY_ARE =
  ": since when it was not served is not known, so its dates are left as they are";

const WORDS = {
  suspend: {
    from: ["active", "closed"],
    to: "suspended",
    already: "is suspended already",
    done: ({ slug }: WorkspaceRow) =>
      `${slug} is suspended: whoever is in it reads it, nothing in it is changed, no agent is woken and no job runs but the erasure of a member that was begun, ${ONCE_READ}. admin workspace resume ${slug} serves it again`,
  },
  close: {
    from: ["active", "suspended"],
    to: "closed",
    already: "is closed already",
    done: ({ slug }: WorkspaceRow, now: Date) =>
      `${slug} is closed: it is opened by nobody, no agent is woken and no job runs but the erasure of a member that was begun, ${ONCE_READ}. Everything in it is kept, and its short name and its host stay its own. admin workspace resume ${slug} serves it again as it was; admin workspace delete takes it away for good, from ${closedOf({ state: "closed", closedAt: now }, now)?.deletableAt.toISOString()} on, and nothing does by itself`,
  },
  resume: {
    from: ["suspended", "closed"],
    to: "active",
    already: "is served already",
    done: ({ slug }: WorkspaceRow) => `${slug} is served again, ${ONCE_READ}`,
  },
} as const satisfies Record<
  string,
  {
    readonly from: readonly WorkspaceRow["state"][];
    readonly to: WorkspaceRow["state"];
    readonly already: string;
    readonly done: (row: WorkspaceRow, now: Date) => string;
  }
>;

/** A word that says how a workspace stands from now on. */
export type StandingWord = keyof typeof WORDS;

/** Which word has a workspace stand so. */
export const STANDING_WORDS = {
  active: "resume",
  suspended: "suspend",
  closed: "close",
} as const satisfies Partial<Record<WorkspaceRow["state"], StandingWord>>;

/**
 * `admin workspace suspend <slug>`, `close <slug>` and `resume <slug>`. One that stands so already
 * is said so, and refuses nothing: what was asked is so. One half made or being taken away is
 * neither suspended, closed nor served by a word. `meant` is the workspace as the page it is asked
 * from showed it: another of the same short name is left as it is, and so is one that stands
 * otherwise by now.
 */
export async function changeStanding(
  options: StandingOptions,
  word: StandingWord,
  slug: string,
  meant?: Pick<WorkspaceRow, "id" | "state">,
): Promise<{
  readonly said: string;
  readonly refused: boolean;
  /** What kept one from being opened again that was to be; it stands as it did. */
  readonly notOpened?: NotOpened | undefined;
  /** Whether somebody else is opening it just now, and it is not known yet how that ends. */
  readonly beingOpened?: true | undefined;
}> {
  const { control, now } = options;
  const words = WORDS[word];
  const act = `workspace ${word}`;
  const isMeant = (one: WorkspaceRow | undefined): one is WorkspaceRow =>
    one !== undefined && (meant === undefined || one.id === meant.id);
  const row = await findWorkspaceRow(control, { slug });
  let notOpened: NotOpened | undefined;
  let beingOpened = false;
  let dates = "";
  if (
    isMeant(row) &&
    words.from.some((state) => state === row.state) &&
    (meant === undefined || row.state === meant.state) &&
    (await moveWorkspaceState(
      control,
      row,
      words.to,
      now,
      { act, workspaceId: row.id, outcome: "done", detail: { slug }, now },
      word !== "resume"
        ? undefined
        : async (since) => {
            // An image of before suspended it, and wrote no moment.
            if (since === null) {
              dates = LEFT_AS_THEY_ARE;
              return true;
            }
            notOpened = await options.takeStillnessOut(row, { since, now });
            dates = MOVED_ON;
            return notOpened === undefined;
          },
    ).catch((error: unknown) => {
      if (error instanceof BeingOpened) {
        beingOpened = true;
        return false;
      }
      throw error;
    }))
  ) {
    return { said: `${words.done(row, now)}${dates}`, refused: false };
  }
  if (notOpened !== undefined) {
    await recordOperatorAct(control, {
      act,
      workspaceId: row?.id,
      outcome: "refused",
      detail: { slug, not_opened: notOpened },
      now,
    });
    return {
      said: `${slug} is not opened, and stands as it did: ${NOT_OPENED[notOpened]}`,
      refused: true,
      notOpened,
    };
  }
  // Read again: what refused the move is what is said.
  const stands = await findWorkspaceRow(control, { slug });
  const said =
    stands === undefined
      ? `no workspace is called ${slug}: admin workspace list says which there are`
      : !isMeant(stands)
        ? `${slug} is another workspace by now`
        : stands.state === words.to
          ? `${slug} ${words.already}`
          : stands.state === "making"
            ? `${halfMade(stands)}, or take it away with admin workspace delete ${slug} --confirm ${slug}`
            : stands.state === "deleting"
              ? `${slug} is being taken away: admin workspace delete ${slug} --confirm ${slug} goes on with it`
              : beingOpened
                ? `${slug} is being opened already, and its database is asked for that: run the same words again in a moment`
                : `${slug} was changed meanwhile: run the same words again`;
  const asked = isMeant(stands) && stands.state === words.to;
  await recordOperatorAct(control, {
    act,
    workspaceId: stands?.id,
    outcome: asked ? "done" : "refused",
    detail: { slug, already: asked },
    now,
  });
  return {
    said,
    refused: !asked,
    ...(beingOpened && stands?.state === row?.state ? { beingOpened } : {}),
  };
}
