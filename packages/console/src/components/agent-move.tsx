import type { ReactNode } from "react";
import type { AgentMoveTo, RestAgentMove } from "../agent-move.js";
import { useWords } from "../i18n/index.js";
import { Badge, Button, Callout, Time } from "./ui.js";

// The move of an agent account between a machine and its product's cloud (ADR-0392), as whoever
// supervises it has it done: one press, and from then on how it stands with it, in the account's
// own words. The account gets ready by itself and moves by itself; what is asked of a person is
// what it says it cannot do, and its place there where that is not made yet.

export interface AgentMoveProps {
  readonly to: AgentMoveTo;
  /** The last move asked for of the account, wherever to; `null` where none is. */
  readonly move: RestAgentMove | null;
  /** Why it does not get ready now, where that is so: it is stopped, or nothing is heard of it where it works. */
  readonly idle: "stopped" | "unheard" | undefined;
  readonly busy?: boolean | undefined;
  /** Whether a sign-in made for an environment of its is good, which outlives a move back to a machine. */
  readonly environments: boolean;
  /** Why it cannot be moved there at all now, in place of the presses. */
  readonly held?: ReactNode;
  /** Asks it to get ready and to move; again where it was given the hand it asked for. */
  readonly onAsk: () => void;
  /** Moves it at once, however far it is. */
  readonly onNow: () => void;
  readonly onCallOff: () => void;
}

/** Lines the account wrote, under what they are. */
function Lines(props: { readonly title: string; readonly lines: readonly string[] }) {
  return props.lines.length === 0 ? null : (
    <div>
      <p>{props.title}</p>
      <ul className="sc-agent-move-lines">
        {props.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/** What it takes along and what stays, as the account said it; of one that moved, before that, what it had asked for and nobody saw to. */
export function AgentMoveSaid(props: {
  readonly move: Pick<RestAgentMove, "stands" | "brought" | "stays" | "needs">;
}) {
  const words = useWords().agents.page.move;
  const { brought, stays, needs } = props.move;
  const moved = props.move.stands === "moved";
  return (
    <>
      <Lines title={words.open} lines={moved ? needs : []} />
      {brought.length + stays.length > 0 && (
        <details>
          <summary className="sc-agent-hand-over-fold sc-note">{words.said(moved)}</summary>
          <div className="sc-agent-invitation">
            <Lines title={words.brought(moved)} lines={brought} />
            <Lines title={words.stays(moved)} lines={stays} />
          </div>
        </details>
      )}
    </>
  );
}

export function AgentMove(props: AgentMoveProps) {
  const words = useWords().agents.page.move;
  const { to, held } = props;
  const busy = props.busy === true;
  const move = props.move?.to === to && props.move.stands !== "moved" ? props.move : undefined;
  const waits: Readonly<Record<string, string>> = words.waits;
  // A machine that is not there yet holds up nobody who says so; without its place in the cloud,
  // or a login on a machine, the account would work nowhere.
  const lacks = (move?.waits ?? []).filter((need) => need !== "machine");
  const now = (
    <Button disabled={busy || lacks.length > 0} onClick={props.onNow}>
      {words.now}
    </Button>
  );
  const stays = to === "machine" && props.environments && (
    <p className="sc-field-hint">{words.environments}</p>
  );
  if (move === undefined) {
    return (
      <div className="sc-agent-invitation">
        <p>{words.about}</p>
        {held ?? (
          <>
            {props.idle && <Callout tone="warning">{words[props.idle][to]}</Callout>}
            <div className="sc-agent-invitation-actions">
              <Button variant="primary" disabled={busy} onClick={props.onAsk}>
                {words.ask[to]}
              </Button>
            </div>
          </>
        )}
        {stays}
      </div>
    );
  }
  const { stands, needs } = move;
  const helps = stands === "help";
  const ready = stands === "ready";
  // Ready once, it worked on until its place was there: nobody looked at what it did since.
  const preparing = move.saidAt === null ? words.preparing : words.again;
  const idle = ready ? undefined : props.idle;
  return (
    <div className="sc-agent-invitation" role="status">
      <p>
        <Badge tone={helps ? "warning" : ready ? "success" : "neutral"}>
          {helps ? words.stands.help : ready ? words.stands.ready : words.stands.preparing}
        </Badge>{" "}
        {helps
          ? words.helps
          : ready
            ? move.waits.length === 0
              ? words.soon
              : words.readyBut
            : preparing}{" "}
        <Time iso={move.saidAt ?? move.askedAt} />
      </p>
      {helps && (
        <ul className="sc-agent-move-lines">
          {needs.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {move.waits.length > 0 && (
        <div>
          <p>{words.lacks}</p>
          <ul className="sc-agent-move-lines">
            {move.waits.map((need) => (
              <li key={need}>{waits[need] ?? need}</li>
            ))}
          </ul>
        </div>
      )}
      <AgentMoveSaid move={move} />
      {idle && <Callout tone="warning">{words[idle][to]}</Callout>}
      <div className="sc-agent-invitation-actions">
        {helps && (
          <Button variant="primary" disabled={busy} onClick={props.onAsk}>
            {words.helped}
          </Button>
        )}
        {now}
        <Button variant="ghost" disabled={busy} onClick={props.onCallOff}>
          {words.callOff}
        </Button>
      </div>
      {!ready && idle === undefined && lacks.length === 0 && (
        <p className="sc-field-hint">{words.nowMeans}</p>
      )}
      {stays}
    </div>
  );
}
