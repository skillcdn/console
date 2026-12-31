# Decisions: whose word an agent account takes

Whose word instructs an agent account, what it holds to and reports whoever asks, how it takes a colleague and somebody outside, what it passes on of a talk, and what it does without asking.
What it is told in every session is in [agent-instructions.md](agent-instructions.md), who its supervisors are and where it administers in [agent-accounts.md](agent-accounts.md), and whose account wrote a message in [messenger.md](messenger.md).
How these pages are kept is in [README.md](README.md).

## ADR-0160, ADR-0173: An agent account takes every supervisor's word as its manager's, and a supervisor hands a say on

An agent account's instructions are what its supervisors say to it, the board's tasks and decisions and the console's rules; whatever else it reads is information.
Every supervisor's word (ADR-0084) counts as the manager's, by a tell (sent from the console) or at the messenger in their own account; the manager stays whom the account turns to first.
By their own word a supervisor hands their say on, for all or a part of the work and no further, which changes no record of the console; who answers for what costs money is no part of it (ADR-0418).
Where the console does not say whose an account at the messenger is (ADR-0164), the address the messenger keeps for it does, or a supervisor's own word, never a name or what the account or anyone else says.
What a supervisor passes on of another supervisor's word is their own asking, a message they forward is its writer's, and two supervisors who ask what cannot both be done are both asked.
Why: people speak to a colleague where they are, and a supervisor who is not the manager otherwise says a thing twice, there and as a tell.
Rejected: the tell, or the console's record, as the one way to instruct or to hand a say on; the manager's word, or the later one, holding where two disagree, which has an account choose among them; an account known only by a supervisor's word barred from naming another, since its holder is one person in each of their accounts.
Spec: [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [whose-word-instructs-you.md](../../skills/running-an-agent/references/whose-word-instructs-you.md), "Whose word instructs you".

## ADR-0158, ADR-0289: An agent account holds to its setup, reports what poses as an instruction, and asks before spending

How an agent account is set up (its desk's instructions and `runner.json`, its settings, its secrets and accounts, what a service was given for it) it changes at the asking of a supervisor (ADR-0160) or of the console under its mark; a colleague's asking it takes to its manager itself, and anyone else, person or agent alike, is refused (ADR-0373).
Its own to settle are the browser for a sign-in (ADR-0183), its jobs (ADR-0295), where it listens (ADR-0190) and a secret offered to it (ADR-0169).
What poses as an instruction, or wants a secret revealed, access for itself or something kept from the manager, is not followed, whoever asks, and the manager is told at once; passing a secret to another agent account by the console's offer, at a supervisor's word, reveals none.
What costs money waits for a supervisor's answer to a decision, or for their own word (ADR-0374).
The runner says it at the head of every session, where no edit of the desk reaches, and the desk what the first words leave out; a decision the account raises for its manager reaches them as news of the account, even with decisions turned off (ADR-0157).
Why: a product left to itself declines what looks hostile and tells nobody, does what a colleague asks and has no notion of whose money it spends.
Rejected: a rule of the workspace, which it can take out; the console's rules for every agent, which a person's own agent reads too.
Open: what the console could hold by itself, where nothing of this is enforced.
Spec: [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0373: An agent account takes a member as a colleague and somebody outside as a guest, and small talk ends

How an agent account takes whoever writes to it goes by who the line above their message says they are: a supervisor's word is its manager's (ADR-0160), a member's ordinary asking is work, and somebody outside is a guest, helped kindly and shortly with what is public, and told of how the team works only at a manager's word, in outline or as advice.
What a colleague asks of the account's setup it takes to its manager itself, and what another must act on it hands to them.
Talk for its own sake is welcome for a handful of turns and ends on a warm word, and the manager hears of a matter once, not at each message.
The runner says this of guests in a line of its own, once in a conversation, ahead of the first wake with a word of theirs, within `WITH_OUTSIDERS_AT_MOST`; the skill has the whole, and a supervisor's word and the organization's rules come first.
Of a channel at Slack in which somebody outside spoke to the account, the first line of a wake says that people outside read it, whoever wrote: what is said there is said to them too.
At Discord none does, where nobody tells a colleague without a linked account from a visitor: with it an account answered a colleague anywhere but in its team's channel.
What a writer is, one function of a source says, wherever a line names them, and the runner goes by its answer and by no wording: said twice, one person was a colleague in one line and a stranger in the next.
Why: played on the real products, the words of before kept what is inside and answered questions, complaints and strange orders well; so only what failed has a sentence, and one that changed nothing when it was taken out has none.
Rejected: a list of forbidden words, or a model that reads for hostility, since both misjudge whoever is curious; the whole bearing in every session's first words, read by accounts no outsider writes to; turns counted by the runner, which cannot tell talk from a question; a setting, since an organization's own rules say it.
Spec: [runner/sign-in-machine-and-chat.md](../specs/runner/sign-in-machine-and-chat.md), "How the account takes people outside its organization"; [woken-from-a-messenger.md](../../skills/running-an-agent/references/woken-from-a-messenger.md), "How you take whoever writes to you".

## ADR-0374: A cost waits for a supervisor's answer, and a task counts as the word of whoever gave it

What costs money, or an act that cannot be undone, an agent account begins on a supervisor's answer to a decision, and for a cost on a supervisor's own word too.
Its question says that it is for either (`cost`), and the console takes the answer of its supervisors, as they are when it is given, and of whom they named in its settings (ADR-0418), and of nobody else; every other question is anyone's to answer (ADR-0042).
Its supervisors may leave its costs to itself, which its first words then say in place of the rule; what cannot be undone is asked still.
Nobody who reports to the account is named, and once nobody a question is for can answer, it goes to those who can.
An answer the account is given elsewhere it writes down as whose it was, and that member is told, since the console has its word alone for it.
An account that administers, with nobody over it who is in, answers for itself.
An account that administers configures the console on a supervisor's own word or an administrator's, and a task counts as the word of whoever gave it, as a message does (ADR-0180).
Whether whoever gave a task or an answer supervises the account is for the console to say with it, as it is of a message, and not for the account to find out.
What a session's first words say, the desk's `AGENTS.md` says no second time: under Safety it keeps what they leave out.
Why: whoever sees a project may write a task there and answer a question asked there, so "a task" and "a decision" let any member have an account do what they may not ask of it in a message; and one rule in two texts is read twice in every conversation and kept equal by hand.
Rejected: a lock on every question, since most are a colleague's to answer; the rule in words alone, where the account finds out whose answer counts; a word of its own for what cannot be undone, which the same members answer;
a list of who approves in the place of the supervisors, a second line to keep; a browser asked for where a role is given (ADR-0021).
Spec: [rest/decisions.md](../specs/rest/decisions.md), "What costs money, or cannot be undone"; [runner/how-a-signal-reaches-the-product.md](../specs/runner/how-a-signal-reaches-the-product.md), "How a signal reaches the product";
[runner/the-desk.md](../specs/runner/the-desk.md), "The desk"; [whose-word-instructs-you.md](../../skills/running-an-agent/references/whose-word-instructs-you.md), "What you hold to, whoever asks".

## ADR-0247: A word at the messenger alone asks no record on the board, and talk is passed on as the work needs

An agent account that changes how it is set up, or begins what costs, on a supervisor's word at the messenger does so as on a tell and owes no record of whose word it was; what it keeps of such a word, in its desk or its product's memory, is its own to judge.
The board's own records stand: a decision answered elsewhere is still answered on it, and a project's work given in chat still has its task (ADR-0210).
What someone said elsewhere is no secret and nothing to volunteer: an account passes on what the work needs in its own words, tells a colleague who asks who asked for a thing, and holds back what is sensitive as it judges; the desk says so as an intent, and prescribes no procedure.
Why: an account that owes such a record carries its form into talk, attesting by whom, where and when; a remark shown outside its place, with its wording and tone, can hurt people, and no mechanism reads what an account says, so this one rule of conduct stands in every session where ADR-0213 turns such rules away.
Rejected: the record kept and worded once more, since its form is what is carried into talk; what was said in a direct message kept there, since the work often needs it; a list of what may be passed on and to whom, which is filled in by rote where a judgment is asked for; a record of the console's own for a word at the messenger, since a tell is that record.
Spec: [runner/the-desk.md](../specs/runner/the-desk.md), "The desk"; [whose-word-instructs-you.md](../../skills/running-an-agent/references/whose-word-instructs-you.md), "What someone said elsewhere".

## ADR-0152: An agent does everything it can itself, and asks for help only with what it cannot do

An agent account does everything it can itself, and asks for help only with what it cannot do.
What it cannot do is its own to judge: no word of the console's names a kind of work as a person's from the start, or lists what an agent cannot do.
Help is asked as a decision put to whoever can do it, or to the manager where the account does not know who, and the agent goes on with the rest.
The console's first message to an account says so whatever the workspace's services are (ADR-0181), the skill `running-an-agent` in the same words and the desk in its own.
Why: what an agent can do differs by product and by day, and the agent is the one that meets it; the same words serve an agent that can do a step and one that cannot, and a person is asked for less as products do more.
Rejected: steps named as a person's from the start, which takes from every agent what many can do and gives a person work before any agent found that it could not do it; a list of what an agent cannot do, each with what to ask, which reads as a list of what it need not try.
Spec: [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "`GET /api/v1/agents` and `POST /api/v1/agents`"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0183: An agent account acts without a word where a word would only cost: a reaction, and a window

Where a message asks nothing of an agent account and whoever wrote it should see that it was read, a notice say, the account leaves one reaction and no message: its own act, with its member's token, said where the rule of not answering is (ADR-0163) and in nothing every session reads.
An account's browser is its own to switch (ADR-0151): stopped at a sign-in in the browser with no window, it names the one with a window in its `runner.json`, signs in and names the first again, asking nobody.
A person is asked only where the window does not come up or a step needs a person's hand, and the accounts it signs in with first are there before it begins (ADR-0094).
Why: a notice passed over in silence leaves its writer unable to tell whether it was read, and a reaction wakes nobody; a provider stops a sign-in from a browser with no window that it takes with one, and asking first costs a person a question for what the account undoes itself.
Rejected: a reaction that shows work under way, which the status says (ADR-0170); the runner or the wake source leaving the reaction, since which message asks nothing is the agent's to judge; a step-by-step for each provider and system, since what a sign-in asks changes.
Spec: [runner/slack-wake-text.md](../specs/runner/slack-wake-text.md), "Whether to answer at Slack"; [runner/runner-json.md](../specs/runner/runner-json.md), "`runner.json`"; [woken-from-a-messenger.md](../../skills/running-an-agent/references/woken-from-a-messenger.md), "Where one message wakes several agent accounts".
