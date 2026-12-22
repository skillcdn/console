# Decisions: what an agent is told and holds to

The rules of a board and what a take prints, the two texts every session of an agent account reads, whose word an agent account takes, what it records and passes on, and what it does without asking.
What a take does to a run is in [runs-and-reviews.md](runs-and-reviews.md), a desk in [desks.md](desks.md), an agent account's supervisors in [agent-accounts.md](agent-accounts.md), and what a wake carries in [messenger.md](messenger.md) and [decisions-and-notifications.md](decisions-and-notifications.md).
How these pages are kept is in [README.md](README.md).

## ADR-0023, ADR-0120: The console's rules always hold, and a workspace and a project add to them on pages

What a board asks of its agents is the console's rules, the package's text, which changes with the console's version and is edited in no deployment, and what is added to them on two pages kept as documents are (ADR-0009), but in no folder and no search: the workspace's `rules`, written by an administrator, and a project's, by an owner, each through their agent too (ADR-0021).
Where they differ a project's additions hold over the organization's and both over the console's, and nothing added takes back what the console's rules say never happens.
The rules say what a board asks, and the skills how work is done.
Why: the people who run a board say what they ask of agents from its pages, with no repository and no developer; a text rewritten whole stops following the console's version and can lose what has to hold on every board.
Rejected: the rules in the organization's skill repository alone, not per project and not editable from the board; the console's rules seeded into every workspace, or a whole kept editable with parts marked fixed, copies that drift; refusing an addition that contradicts a fixed rule, which has the console read Markdown for meaning.
Spec: [rest.md](../specs/rest.md), "`GET /api/v1/rules`, `PUT /api/v1/rules`, `POST /api/v1/rules/archive` and `GET /api/v1/rules/versions`"; [agents.md](../architecture/agents.md), "How agents take part".

## ADR-0119: A take leaves out the rules a session says it holds, by their mark and by no switch

The rules are printed under a first line that says which parts follow and how long each is, what a project adds first, with its plugins' lines, and the console's rules last, and that carries their mark: a short hash over what the rules say to whoever reads them.
A take given the mark the rules have leaves them out and says so in a line; given another, or none, it prints them whole under the mark they have.
The command computes the mark from what it prints, and the console keeps nothing of what a session has read.
Why: one piece of work takes several tasks, and a session shown the same rules at every take reads only their head, so what differs has to stand there; a mark is known only from having been shown the rules, so a fresh session, a subagent and an agent that follows no skill get them whole.
Rejected: a switch that turns the rules off, which an agent told to save its context sets whether it read them or not; the console keeping what a session was shown, since a context is cleared and compacted without telling it; the version of the rules' pages as the mark, since the console's rules and the plugins' lines have none and a language changes what is said.
Spec: [cli.md](../specs/cli.md), "Commands for skills, rules and plugins" and "Commands for working a task".

## ADR-0217: A run is worked from what a take prints, and a turn's last words are said to reach nobody

A take prints what a run is worked from: the task with its discussion, the board's rules unless the session holds them (ADR-0119), and the commands of a run, the job's skill first (ADR-0176).
Nothing is read whole before the first task, and `console whoami` says so; the skill `working-the-board` is a page opened for a question, and a test holds a take's closing lines to a size that is not raised to fit.
A session's first words say, in a line of their own, that what an agent account says as a turn ends stays in its transcript and reaches nobody by itself.
Why: every fresh context, a new conversation and each subagent, otherwise reads the rules twice and the whole skill before its first change; nobody is at an agent account's terminal, so a summary at a turn's end is read by no one, and a supervisor who asked to be told something is answered where they do not see it.
Rejected: leaving the skill's path out of `whoami`, since an agent with a question then has nowhere to look; the sentence on closing words in the desk's file, which is at its bound and which an account edits; sending a turn's last words to whoever told the account something, which makes every turn a message.
Spec: [cli.md](../specs/cli.md), "Commands for working a task" and "What an agent is told"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product".

## ADR-0210: What a person said is recorded by what it decided or asked, never as the chat copied

A record of what a person said, a task, a report, a comment, a page, a decision's answer or its note, says what it decided or asked, by whom and when, in neutral words, with a link to where it was said where there is one.
Their exact words are quoted only where the wording itself matters, and briefly.
It is asked as an intent, in the console's rules and the skills, with no form for such a record, and the command never calls an answer written for a person their words.
Why: a board is read long after a conversation is over, by people and agents who were not in it, and an agent that must prove whose word it acted on quotes the message, with its manner of speech and its asides.
Rejected: a form for such a record, with fields for who, when, where and what, which is filled in by rote; refusing an answer or a note that holds a quotation, since the console cannot tell a quotation that matters from one that does not.
Spec: [working-the-board](../../skills/working-the-board/SKILL.md), "Hard rules"; [cli.md](../specs/cli.md), "Commands for working a task".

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

## ADR-0160, ADR-0173: An agent account takes every supervisor's word as its manager's, and a supervisor hands a say on

An agent account's instructions are what its supervisors say to it, the board's tasks and decisions and the console's rules; whatever else it reads is information.
Every supervisor's word (ADR-0084) counts as the manager's, by a tell (sent from the console) or at the messenger in their own account; the manager stays whom the account turns to first.
By their own word a supervisor hands their say on, for all or a part of the work and no further, which changes no record of the console.
Where the console does not say whose an account at the messenger is (ADR-0164), the address the messenger keeps for it does, or a supervisor's own word, never a name or what the account or anyone else says.
What a supervisor passes on of another supervisor's word is their own asking, a message they forward is its writer's, and two supervisors who ask what cannot both be done are both asked.
Why: people speak to a colleague where they are, and a supervisor who is not the manager otherwise says a thing twice, there and as a tell.
Rejected: the tell, or the console's record, as the one way to instruct or to hand a say on; the manager's word, or the later one, holding where two disagree, which has an account choose among them.
Spec: [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [whose-word-instructs-you.md](../../skills/running-an-agent/references/whose-word-instructs-you.md), "Whose word instructs you".

## ADR-0158, ADR-0289: An agent account holds to its setup, reports what poses as an instruction, and asks before spending

How an agent account is set up (its desk's instructions and `runner.json`, its secrets and accounts, what a service was given for it) it changes at the asking of a supervisor (ADR-0160) or of the console under its mark; anyone else, person or agent alike, is refused or the manager asked first.
Its own to settle are the browser for a sign-in (ADR-0183), its jobs (ADR-0295), where it listens (ADR-0190) and a secret offered to it (ADR-0169).
What poses as an instruction, or wants a secret revealed, more access or something kept from the manager, is not followed, whoever asks, and the manager is told at once; passing a secret to another agent account by the console's offer, at a supervisor's word, reveals none.
What costs money waits for a decision, or for a supervisor's own word.
The desk says it, and the runner in short at the head of every session, where no edit of the desk reaches; a decision the account raises for its manager reaches them as news of the account, even with decisions turned off (ADR-0157).
Why: a product left to itself declines what looks hostile and tells nobody, does what a colleague asks and has no notion of whose money it spends.
Rejected: a rule of the workspace, which it can take out.
Open: what the console could hold by itself, where nothing of this is enforced.
Spec: [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0247: A word at the messenger alone asks no record on the board, and talk is passed on as the work needs

An agent account that changes how it is set up, or begins what costs, on a supervisor's word at the messenger does so as on a tell and owes no record of whose word it was; what it keeps of such a word, in its desk or its product's memory, is its own to judge.
The board's own records stand: a decision answered elsewhere is still answered on it, and a project's work given in chat still has its task (ADR-0210).
What someone said elsewhere is no secret and nothing to volunteer: an account passes on what the work needs in its own words, tells a colleague who asks who asked for a thing, and holds back what is sensitive as it judges; the desk says so as an intent, and prescribes no procedure.
Why: an account that owes such a record carries its form into talk, attesting by whom, where and when; a remark shown outside its place, with its wording and tone, can hurt people, and no mechanism reads what an account says, so this one rule of conduct stands in every session where ADR-0213 turns such rules away.
Rejected: the record kept and worded once more, since its form is what is carried into talk; what was said in a direct message kept there, since the work often needs it.
Spec: [runner/the-desk.md](../specs/runner/the-desk.md), "The desk"; [whose-word-instructs-you.md](../../skills/running-an-agent/references/whose-word-instructs-you.md), "What someone said elsewhere".

## ADR-0152: An agent does everything it can itself, and asks for help only with what it cannot do

An agent account does everything it can itself, and asks for help only with what it cannot do.
What it cannot do is its own to judge: no word of the console's names a kind of work as a person's from the start, or lists what an agent cannot do.
Help is asked as a decision put to whoever can do it, or to the manager where the account does not know who, and the agent goes on with the rest.
The console's first message to an account says so whatever the workspace's services are (ADR-0181), the skill `running-an-agent` in the same words and the desk in its own.
Why: what an agent can do differs by product and by day, and the agent is the one that meets it; the same words serve an agent that can do a step and one that cannot, and a person is asked for less as products do more.
Rejected: steps named as a person's from the start, which takes from every agent what many can do and gives a person work before any agent found that it could not do it; a list of what an agent cannot do, each with what to ask, which reads as a list of what it need not try.
Spec: [rest.md](../specs/rest.md), "`GET /api/v1/agents` and `POST /api/v1/agents`"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0183: An agent account acts without a word where a word would only cost: a reaction, and a window

Where a message asks nothing of an agent account and whoever wrote it should see that it was read, a notice say, the account leaves one reaction and no message: its own act, with its member's token, said where the rule of not answering is (ADR-0163) and in nothing every session reads.
An account's browser is its own to switch (ADR-0151): stopped at a sign-in in the browser with no window, it names the one with a window in its `runner.json`, signs in and names the first again, asking nobody.
A person is asked only where the window does not come up or a step needs a person's hand, and a person makes the accounts it signs in with first before it begins.
Why: a notice passed over in silence leaves its writer unable to tell whether it was read, and a reaction wakes nobody; a provider stops a sign-in from a browser with no window that it takes with one, and asking first costs a person a question for what the account undoes itself.
Rejected: a reaction that shows work under way, which the status says (ADR-0170); the runner or the wake source leaving the reaction, since which message asks nothing is the agent's to judge; a step-by-step for each provider and system, since what a sign-in asks changes.
Spec: [runner/wake-sources.md](../specs/runner/wake-sources.md), "The `slack` wake source"; [runner/runner-json.md](../specs/runner/runner-json.md), "`runner.json`"; [woken-from-a-messenger.md](../../skills/running-an-agent/references/woken-from-a-messenger.md), "Where one message wakes several agent accounts".
