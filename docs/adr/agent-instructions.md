# Decisions: what an agent is told

The rules of a board and what a take prints, how what a person said is recorded, and the two texts every session of an agent account reads.
Whose word an agent account takes, and what it does of itself, is in [agent-conduct.md](agent-conduct.md).
What a take does to a run is in [runs-and-reviews.md](runs-and-reviews.md), a desk in [desks.md](desks.md), an agent account's supervisors in [agent-accounts.md](agent-accounts.md), and what a wake carries in [messenger.md](messenger.md) and [decisions-and-notifications.md](decisions-and-notifications.md).
How these pages are kept is in [README.md](README.md).

## ADR-0023, ADR-0120: The console's rules always hold, and a workspace and a project add to them on pages

What a board asks of its agents is the console's rules, the package's text, which changes with the console's version and is edited in no deployment, and what is added to them on two pages kept as documents are (ADR-0009), but in no folder and no search: the workspace's `rules`, written by an administrator, and a project's, by an owner, each through their agent too (ADR-0021).
Where they differ a project's additions hold over the organization's and both over the console's, and nothing added takes back what the console's rules say never happens.
The rules say what a board asks, and the skills how work is done.
Why: the people who run a board say what they ask of agents from its pages, with no repository and no developer; a text rewritten whole stops following the console's version and can lose what has to hold on every board.
Rejected: the rules in the organization's skill repository alone, not per project and not editable from the board; the console's rules seeded into every workspace, or a whole kept editable with parts marked fixed, copies that drift; refusing an addition that contradicts a fixed rule, which has the console read Markdown for meaning;
the additions in a column of the workspace and the project, with no versions, a second shape beside the pages; additions by section of the console's rules, a structure nobody asked for where the order of reading says which holds.
Spec: [rest/documents-and-rules.md](../specs/rest/documents-and-rules.md), "`GET /api/v1/rules`, `PUT /api/v1/rules`, `POST /api/v1/rules/archive` and `GET /api/v1/rules/versions`"; [agents.md](../architecture/agents.md), "How agents take part".

## ADR-0119: A take leaves out the rules a session says it holds, by their mark and by no switch

The rules are printed under a first line that says which parts follow and how long each is, what a project adds first, with its plugins' lines, and the console's rules last, and that carries their mark: a short hash over what the rules say to whoever reads them.
A take given the mark the rules have leaves them out and says so in a line; given another, or none, it prints them whole under the mark they have.
The command computes the mark from what it prints, and the console keeps nothing of what a session has read.
Why: one piece of work takes several tasks, and a session shown the same rules at every take reads only their head, so what differs has to stand there; a mark is known only from having been shown the rules, so a fresh session, a subagent and an agent that follows no skill get them whole.
Rejected: a switch that turns the rules off, which an agent told to save its context sets whether it read them or not; the console keeping what a session was shown, since a context is cleared and compacted without telling it; the version of the rules' pages as the mark, since the console's rules and the plugins' lines have none and a language changes what is said;
a take that prints the project's additions alone, by which the command that begins the work never shows the organization's rules.
Spec: [cli/documents-and-rules.md](../specs/cli/documents-and-rules.md), "Commands for the rules"; [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "Commands for working a task".

## ADR-0217: A run is worked from what a take prints, and a turn's last words are said to reach nobody

A take prints what a run is worked from: the task with its discussion, its decisions and how the run before this one ended, the board's rules unless the session holds them (ADR-0119), and the commands of a run, the job's skill first (ADR-0176).
Nothing is read whole before the first task, and `console whoami` says so; the skill `working-the-board` is a page opened for a question, and a test holds a take's closing lines to a size that is not raised to fit.
A session's first words say, in a line of their own, that what an agent account says as a turn ends stays in its transcript and reaches nobody by itself.
Why: every fresh context, a new conversation and each subagent, otherwise reads the rules twice and the whole skill before its first change; nobody is at an agent account's terminal, so a summary at a turn's end is read by no one, and a supervisor who asked to be told something is answered where they do not see it.
Rejected: leaving the skill's path out of `whoami`, since an agent with a question then has nowhere to look; the sentence on closing words in the desk's file, which is at its bound and which an account edits; sending a turn's last words to whoever told the account something, which makes every turn a message; the skill's lead printed with every take, which every take would pay for and few need.
Spec: [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "Commands for working a task"; [cli/what-an-agent-is-told.md](../specs/cli/what-an-agent-is-told.md), "What an agent is told"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product".

## ADR-0210: What a person said is recorded by what it decided or asked, never as the chat copied

A record of what a person said, a task, a report, a comment, a page, a decision's answer or its note, says what it decided or asked, by whom and when, in neutral words, with a link to where it was said where there is one.
Their exact words are quoted only where the wording itself matters, and briefly.
It is asked as an intent, in the console's rules and the skills, with no form for such a record, and the command never calls an answer written for a person their words.
Why: a board is read long after a conversation is over, by people and agents who were not in it, and an agent that must prove whose word it acted on quotes the message, with its manner of speech and its asides.
Rejected: `in their own words` beside a person's own answer, which is not so where their agent wrote it; a form for such a record, with fields for who, when, where and what, which is filled in by rote;
refusing an answer or a note that holds a quotation, since the console cannot tell a quotation that matters from one that does not; a sentence on it in the desk and in a session's first words, which every session reads, where the console's rules carry it with every take.
Spec: [working-the-board](../../skills/working-the-board/SKILL.md), "Hard rules"; [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "Commands for working a task".

## ADR-0174: What an agent account reads in every session is held within a bound, by a test

Two texts are read in every session of every agent account, the first words its runner begins a session with and the `AGENTS.md` its desk is set up with, and a test holds each within a bound (`FIRST_WORDS_AT_MOST`, `DESK_INSTRUCTIONS_AT_MOST`).
The bound is not raised to fit: a sentence added takes the room of one taken out, or of words that said the same in more.
A sentence stands there only where every session does otherwise without it; what concerns one event, an offered secret or an expiry say, is said by the wake that brings it, once, in the console's own words and under the mark that tells its messages from any other.
Why: a sentence there is paid for by every account in every session, whether or not the day brings what it speaks of, and each sentence added is right where it stands.
Rejected: a larger bound, or none, since the next sentence is always worth its own length; the same said in a skill alone, which is read when it is asked for where an event comes unasked; a bound on every wake too, which is read once by the account it concerns and is bounded by what a signal carries.
Spec: [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0177: The desk says the lead of what one occasion needs, and names the page read then

What concerns an occasion of the account's own making, which no wake brings, is said by a page of a skill, and the desk's `AGENTS.md` keeps the lead and the read: the sentence that changes what every session does, then which page is read before the act and what it holds.
Handing a task to a subagent is such an occasion, a lead the agent judges by and no rule (ADR-0085), and a page of the skill `running-an-agent` says the rest, with what each of two ways costs (ADR-0217).
Either the subagent takes the task, as the account and once, sent to no skill first and naming its run on every command after, and the session does not take it too; or the session keeps the run and hands over a part of the work.
Why: every session, and every subagent begun in the desk, reads what few sessions need, and the bound of ADR-0174 leaves the next sentence no room.
Rejected: a second, lower bound to keep room, which would be raised to fit as the first is not; taking out of the file what the first words say of safety, since a subagent begun in the desk is handed no first words; the hand-over said by `console take`, since what a subagent is handed is settled before it takes.
Spec: [runner/the-desk.md](../specs/runner/the-desk.md), "The desk"; [several-tasks.md](../../skills/running-an-agent/references/several-tasks.md), "What a subagent is handed".
