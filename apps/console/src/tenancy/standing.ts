import { recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  closedOf,
  findWorkspaceRow,
  moveWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { halfMade } from "./half-made.js";

// How a workspace stands, as its operator says it (ADR-0370): `admin workspace suspend` has one
// read and changed by nobody's word, `close` keeps it whole and has it served to nobody, and
// `resume` serves it again from either, with every session, token and wake as it was. The row
// alone says it: nothing is written in the workspace, every process is told as the row is
// written, and reads it again on its own timer where it was not.

export interface StandingOptions {
  readonly control: ControlDatabase;
  readonly now: Date;
}

const ONCE_READ = "once every process has read the registry again, within a minute";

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
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { control, now } = options;
  const words = WORDS[word];
  const act = `workspace ${word}`;
  const isMeant = (one: WorkspaceRow | undefined): one is WorkspaceRow =>
    one !== undefined && (meant === undefined || one.id === meant.id);
  const row = await findWorkspaceRow(control, { slug });
  if (
    isMeant(row) &&
    words.from.some((state) => state === row.state) &&
    (meant === undefined || row.state === meant.state) &&
    (await moveWorkspaceState(control, row, words.to, now, {
      act,
      workspaceId: row.id,
      outcome: "done",
      detail: { slug },
      now,
    }))
  ) {
    return { said: words.done(row, now), refused: false };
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
              : `${slug} was changed meanwhile: run the same words again`;
  const asked = isMeant(stands) && stands.state === words.to;
  await recordOperatorAct(control, {
    act,
    workspaceId: stands?.id,
    outcome: asked ? "done" : "refused",
    detail: { slug, already: asked },
    now,
  });
  return { said, refused: !asked };
}
