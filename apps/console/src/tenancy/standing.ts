import { recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  findWorkspaceRow,
  moveWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { halfMade } from "./half-made.js";

// How a workspace stands, as its operator says it (ADR-0370): `admin workspace suspend` keeps one
// as it is, read and changed by nobody's word and woken by nothing, and `resume` serves it again.
// The row alone says it: every process is told as the row is written, and reads it again on its
// own timer where it was not.

export interface StandingOptions {
  readonly control: ControlDatabase;
  readonly now: Date;
}

const WORDS = {
  suspend: {
    from: "active",
    to: "suspended",
    already: (slug: string) => `${slug} is suspended already`,
    done: (slug: string) =>
      `${slug} is suspended: whoever is in it reads it, nothing in it is changed, no agent is woken and no job runs but the erasure of a member that was begun, once every process has read the registry again, within a minute. admin workspace resume ${slug} serves it again`,
  },
  resume: {
    from: "suspended",
    to: "active",
    already: (slug: string) => `${slug} is not suspended`,
    done: (slug: string) =>
      `${slug} is served again, once every process has read the registry again, within a minute`,
  },
} as const;

/**
 * `admin workspace suspend <slug>` and `resume <slug>`. One that stands so already is said so,
 * and refuses nothing: what was asked is so. One half made or being taken away is neither
 * suspended nor served by a word. `meant` is which workspace a page asked it of: another of the
 * same short name is left as it is.
 */
export async function changeStanding(
  options: StandingOptions,
  word: keyof typeof WORDS,
  slug: string,
  meant?: string,
): Promise<{ readonly said: string; readonly refused: boolean }> {
  const { control, now } = options;
  const words = WORDS[word];
  const act = `workspace ${word}`;
  const isMeant = (one: WorkspaceRow | undefined): one is WorkspaceRow =>
    one !== undefined && (meant === undefined || one.id === meant);
  const row = await findWorkspaceRow(control, { slug });
  if (
    isMeant(row) &&
    row.state === words.from &&
    (await moveWorkspaceState(
      control,
      row.id,
      { from: [words.from], to: words.to },
      { act, workspaceId: row.id, outcome: "done", detail: { slug }, now },
    ))
  ) {
    return { said: words.done(slug), refused: false };
  }
  // Read again: what refused the move is what is said.
  const stands = await findWorkspaceRow(control, { slug });
  const said =
    stands === undefined
      ? `no workspace is called ${slug}: admin workspace list says which there are`
      : !isMeant(stands)
        ? `${slug} is another workspace by now`
        : stands.state === words.to
          ? words.already(slug)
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
