import { useState } from "react";
import {
  MAX_PACK_NOTE_OUTCOME_LENGTH,
  type RestPackNote,
  type RestPackNoteCloseInput,
  type RestPerson,
  type RestSkills,
  shownAgent,
  shownAgentName,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { Badge, Button, Callout, EmptyState, PersonChip, Spinner, shownName, Time } from "./ui.js";

// A project's skills, as the pack lists them: at a SkillCDN deployment, where a person reads
// each and what an agent loads it by; or from a directory on the console's machine (ADR-0031),
// with nothing to link to. And the notes on the skills (ADR-0178): what a run showed one to
// lack, as whoever keeps the pack reads and closes them. Takes its data as props and nothing
// from the network; what the console answered is shown as text, never as HTML.

export interface SkillListProps {
  /** What the console answered, or nothing while it has not yet. */
  readonly skills: RestSkills | undefined;
}

export function SkillList(props: SkillListProps) {
  const words = useWords().skills;
  const { skills } = props;
  if (skills === undefined) {
    return <Spinner label={words.loading} />;
  }
  // The console could not answer for the deployment at all: said as such, not as no address.
  if (skills.status === "unavailable" && skills.address === null) {
    return <Callout tone="warning">{words.status.unavailable}</Callout>;
  }
  if (skills.status === "none" || skills.address === null) {
    return <EmptyState title={words.noAddress.title} body={words.noAddress.body} />;
  }
  const deployment =
    skills.source !== null && skills.page !== null
      ? { source: skills.source, page: skills.page }
      : undefined;
  const local = deployment === undefined;
  const where =
    deployment === undefined ? (
      <>
        <p className="sc-lead">
          {words.fromMachine} <code>{skills.address}</code>
        </p>
        <p className="sc-muted">{words.connectLocal}</p>
      </>
    ) : (
      <>
        <p className="sc-lead">
          {words.servedBy}{" "}
          <a href={deployment.source} target="_blank" rel="noopener noreferrer">
            SkillCDN
          </a>{" "}
          {words.at}{" "}
          <a href={deployment.page} target="_blank" rel="noopener noreferrer">
            <code>{skills.address}</code>
          </a>
        </p>
        <p className="sc-muted">
          {words.connect}{" "}
          <a href={deployment.page} target="_blank" rel="noopener noreferrer">
            {words.connectLink}
          </a>
        </p>
      </>
    );
  if (skills.status !== "ready") {
    return (
      <>
        {where}
        <Callout tone={skills.status === "indexing" ? "info" : "warning"}>
          {(local ? words.localStatus[skills.status] : undefined) ?? words.status[skills.status]}
        </Callout>
      </>
    );
  }
  if (skills.items.length === 0) {
    return (
      <>
        {where}
        <EmptyState title={words.none.title} body={words.none.body} />
      </>
    );
  }
  return (
    <>
      {where}
      <ul className="sc-skills" aria-label={words.list}>
        {skills.items.map((skill) => (
          <li key={skill.path} className="sc-sheet sc-sheet-large sc-sheet-raised sc-skill">
            <p className="sc-skill-head">
              {skill.page === null ? (
                <span className="sc-skill-name">{skill.name}</span>
              ) : (
                <a
                  className="sc-skill-name"
                  href={skill.page}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                >
                  {skill.name}
                </a>
              )}
              <span className="sc-muted">{skill.directory === "" ? "/" : skill.directory}</span>
            </p>
            <p className="sc-skill-description sc-note">{skill.description}</p>
            {skill.uri !== null && (
              <code className="sc-divider sc-fine-faint sc-skill-uri">{skill.uri}</code>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** How a note stands, in the tone a badge says it in: one that waits stands out. */
const NOTE_TONES = {
  open: "accent",
  done: "success",
  dropped: "neutral",
} as const;

export interface SkillKeeperLineProps {
  /** Whether a member keeps the skills, as the console answers it to whoever asks. */
  readonly kept: boolean;
  /** Who keeps them; `null` for nobody, and for a keeper the reader may not see. */
  readonly keeper: RestPerson | null;
}

/**
 * Who keeps the organization's skills (ADR-0178), in a line: the member by name, that a member
 * does where the reader may not see who, or that nobody does and the administrators read the
 * notes.
 */
export function SkillKeeperLine(props: SkillKeeperLineProps) {
  const words = useWords().skills.notes;
  if (!props.kept) {
    return <>{words.keptByNobody}</>;
  }
  if (props.keeper === null) {
    return <>{words.keptUnseen}</>;
  }
  return (
    <>
      {words.keptBy} <PersonChip person={props.keeper} />
    </>
  );
}

/**
 * The way an open note is closed, on the note: what became of it, in a sentence or two, and
 * the ends it has for whoever reads it. Whoever keeps the skills says which of the two it is,
 * done or dropped; anyone else takes their own note back, which the console keeps as dropped
 * whatever end is named, so that one is all they are offered. None is the form's own act, so
 * that a press of Enter in the field closes nothing.
 */
function SkillNoteClose(props: {
  readonly busy: boolean;
  readonly keeps: boolean;
  readonly onClose: (input: RestPackNoteCloseInput) => void;
}) {
  const words = useWords().skills.notes;
  const [outcome, setOutcome] = useState("");
  const said = outcome.trim();
  const close = (state: RestPackNoteCloseInput["state"]) => {
    if (said.length > 0 && !props.busy) {
      props.onClose({ state, outcome: said });
    }
  };
  return (
    <form
      className="sc-form sc-member-form"
      aria-label={words.closeAria}
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="sc-field-row">
        <label className="sc-field">
          <span className="sc-field-label">{words.outcome}</span>
          <input
            className="sc-input"
            value={outcome}
            maxLength={MAX_PACK_NOTE_OUTCOME_LENGTH}
            placeholder={words.outcomePlaceholder}
            onChange={(event) => setOutcome(event.target.value)}
          />
        </label>
        <div className="sc-form-actions">
          {props.keeps ? (
            <>
              <Button
                size="sm"
                disabled={props.busy || said.length === 0}
                onClick={() => close("done")}
              >
                {words.done}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={props.busy || said.length === 0}
                onClick={() => close("dropped")}
              >
                {words.drop}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              disabled={props.busy || said.length === 0}
              onClick={() => close("dropped")}
            >
              {words.takeBack}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

export interface SkillNoteListProps {
  /** The notes the console answered the reader, in its order: the oldest first. */
  readonly notes: readonly RestPackNote[];
  readonly busy?: boolean | undefined;
  /**
   * Whether the reader keeps the skills, an administrator among those who do: what the console
   * says of them with the notes (`everyones` of a `RestPackNotes` asked for whole). Whoever
   * does closes a note as done or as dropped. Anyone else reads their own and takes one back,
   * which is the one end the console gives a note of theirs; left out, the reader is taken not
   * to keep them.
   */
  readonly keeps?: boolean | undefined;
  /**
   * Closes an open note with what became of it, as `console skill note <id> --done` and
   * `--drop` do. Left out, the notes are read and none is closed.
   */
  readonly onClose?: ((id: string, input: RestPackNoteCloseInput) => void) | undefined;
}

/**
 * The notes on the skills (ADR-0178), a sheet each: the skill or the page a note is on, or that
 * no skill fit the job; who left it, through which agent, when, from which project and on
 * which pack, as far as the console says them to the reader; what it says, as text with its
 * line breaks; and how it stands, with what became of a closed one. An open one carries the
 * way to close it where the page gives one.
 */
export function SkillNoteList(props: SkillNoteListProps) {
  const all = useWords();
  const words = all.skills.notes;
  const { onClose } = props;
  return (
    <ul className="sc-skill-notes" aria-label={words.title}>
      {props.notes.map((note) => (
        <li key={note.id} className="sc-sheet sc-skill-note">
          <p className="sc-skill-note-head">
            {note.path === null ? (
              <span className="sc-name">{words.noSkill}</span>
            ) : (
              <code className="sc-name">{note.path}</code>
            )}
            <Badge tone={NOTE_TONES[note.state]} kind="state">
              {words.state[note.state]}
            </Badge>
          </p>
          <p className="sc-fine sc-skill-note-from">
            {note.by === null ? words.someone : shownName(note.by, all.people.removed)}
            {note.agent !== null && (
              <>
                {" "}
                <span
                  className="sc-feed-agent"
                  title={shownAgentName(note.agent, all.people.anAgent)}
                >
                  {all.feed.as(shownAgent(note.agent, all.people.anAgent))}
                </span>
              </>
            )}
            {" · "}
            <Time iso={note.at} />
            {note.project !== null && ` · ${words.project(note.project)}`}
            {note.pack !== null && (
              <>
                {" · "}
                <code>{note.pack}</code>
              </>
            )}
          </p>
          <p className="sc-skill-note-body">{note.body}</p>
          {note.state !== "open" && note.outcome !== null && (
            <p className="sc-note sc-skill-note-outcome">
              {note.outcome}
              {" · "}
              {note.closedBy !== null &&
                words.closedBy(shownName(note.closedBy, all.people.removed))}
              {note.closedAgent !== null && (
                <>
                  {" "}
                  <span
                    className="sc-feed-agent"
                    title={shownAgentName(note.closedAgent, all.people.anAgent)}
                  >
                    {all.feed.as(shownAgent(note.closedAgent, all.people.anAgent))}
                  </span>
                </>
              )}
              {note.closedBy !== null && " · "}
              {note.closedAt !== null && <Time iso={note.closedAt} />}
            </p>
          )}
          {note.state === "open" && onClose !== undefined && (
            <SkillNoteClose
              busy={props.busy === true}
              keeps={props.keeps === true}
              onClose={(input) => onClose(note.id, input)}
            />
          )}
        </li>
      ))}
    </ul>
  );
}
