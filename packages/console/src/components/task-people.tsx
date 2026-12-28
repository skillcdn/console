import type { RestPerson, RestTaskBrief } from "../api.js";
import { useWords } from "../i18n/index.js";
import { judgeShownOf } from "../judge.js";
import { Icon } from "./icon.js";
import { Avatar, shownName, Workers } from "./ui.js";

// The people of a task where a row has room for pictures alone (ADR-0253): who works on it, and
// apart from them who judges it. Takes its data as props and nothing from the
// network.

/** Who judges a task, apart from who works on it: the pack's stamp before their picture, with their name on hover and as what the stamp says to a screen reader, which hears no picture. */
export function JudgeMark(props: { readonly judge: RestPerson; readonly size?: "xs" | "sm" }) {
  const words = useWords();
  const { judge } = props;
  const mark = judge.kind === "agent" ? ` (${words.people.kindMark.agent})` : "";
  const said = `${words.task.reviewer}: ${shownName(judge, words.people.removed)}${mark}`;
  return (
    <span className="sc-workers-judge" title={said}>
      <Icon name="approval" size="sm" label={said} />
      <Avatar person={judge} size={props.size ?? "sm"} />
    </span>
  );
}

/**
 * A task's people as pictures: its workers side by side, then who judges it where the task
 * names a reviewer or is up for review (`judgeShownOf`), the two in one piece so that they stay
 * together where a row wraps. Nothing while it has neither.
 */
export function TaskPeople(props: {
  readonly task: Pick<RestTaskBrief, "workers" | "owner" | "reviewer" | "state">;
  readonly size?: "xs" | "sm";
  /** Whether who judges is shown; left out, they are. Not where every task listed is one member's to judge. */
  readonly judge?: boolean | undefined;
}) {
  const { task } = props;
  const judge = props.judge === false ? undefined : judgeShownOf(task);
  if (task.workers.length === 0 && judge === undefined) {
    return null;
  }
  return (
    <span className="sc-workers-and-judge">
      <Workers workers={task.workers} size={props.size ?? "sm"} />
      {judge !== undefined && <JudgeMark judge={judge} size={props.size ?? "sm"} />}
    </span>
  );
}
