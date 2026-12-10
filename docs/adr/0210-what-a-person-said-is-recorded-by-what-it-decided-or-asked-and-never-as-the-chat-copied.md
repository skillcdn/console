# ADR-0210: What a person said is recorded by what it decided or asked, and never as the chat copied

- Status: Accepted; the last item of point 3, the sentence of the skill `running-an-agent` and of the desk under Safety, is taken out by [ADR-0238](0238-an-agent-account-writes-on-no-board-for-a-supervisors-word-at-the-messenger-alone-and-passes-on-what-was-said-elsewhere-as-the-work-needs.md): no board is written for a supervisor's word at the messenger alone
- Date: 2026-12-06
- Adds to [ADR-0021](0021-a-token-configures-as-its-person-does.md) (a person's agent acts as its person, and so writes their answer on a decision), to [ADR-0023](0023-the-rules-of-a-board-are-pages-the-workspace-and-its-projects-keep-read-first-by-every-agent.md) (the console's rules) and to [ADR-0160](0160-an-agent-account-takes-every-supervisors-word-as-its-managers-by-a-tell-or-at-the-messenger.md), point 7 (what a supervisor's word at the messenger began is written on the board). The words are in the console's rules (`packages/console/src/rules.ts`), the skills `working-the-board`, `planning-the-board` and `running-an-agent`, the desk an agent account is set up with, and the help of `console answer`.

## Context

A board is read long after a conversation is over, by people and agents who were not in it. Agents were writing a person's instruction or answer onto it word for word: the manner of speech, the forms of address and the asides of a chat, in a task's body, a decision's answer and its note.

The sentences that asked for the record invited it. They said whose word it was, where and when, and nothing of what the record says: the rules had an answer "written on the decision in the person's name", the skills named the answer's own text as `<their words>` and a task's body as "what to make in their words", an agent account's desk had it write "whose word it was, where and when", and the command printed an answer of a person's own as "in their own words". An agent that must prove whose word it acted on quotes the message.

Tried on fresh sessions of an agent product, on its largest model: a person's own agent wrote a task and an answer by their point already; an agent account, handed its supervisor's chatty message at the messenger as its wakes carry one, quoted the message whole in a decision's note in one of the sessions and wrote the point in the others.

## Decision

1. **A record of what a person said says what it decided or asked, by whom and when, in neutral words**, with where it was said, as a link where there is one. A task, a report, a comment, a page, a decision's answer and its note are records of that kind; none is a transcript of a chat.
2. **Their exact words are quoted only where the wording itself matters**, and briefly: a name to be used as given, a sentence to be published, a word whose reading is in doubt.
3. **The intent is said, and no form.** A sentence each where a record of a person's word is asked for, and nothing of how such a record is laid out: the agent judges.
   - The console's rules: "Record what a person decided or asked, not the chat.", under Reporting. The rule of an answer given elsewhere is shortened to make its room, and no longer says "in the person's name": that is what the command does, and what the rule was read as asking for in the person's voice. The rules stay within their bound.
   - `working-the-board`: a hard rule that says points 1 and 2; the answer given elsewhere names its text as what the person chose, in a line, and the note as what else it settles, where and when; a task written from chat says what was asked as work to do, and so does a comment that keeps what a person answered a skill's questions or asked of a review.
   - `planning-the-board`: a task's body holds what the person asked, said as work to do, where it said "in their words".
   - `running-an-agent`, and the desk's sentence under Safety: what a supervisor's word at the messenger settled is written with whose word it was, where and when, and never the message itself. The desk's sentence is changed in place and stays within its bound ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)).
4. **The command does not call an agent's wording a person's words.** An answer of a person's own (`own`) is printed as "their own answer", on the pages in English too, and the help of `ask`, `answer` and `decision` says "an answer of their own". The field, the route and the Korean word stay as they are.

## Consequences

- **A record is shorter and reads the same to whoever was not there.** What is lost is the tone of the conversation, which the link keeps where there is one.
- **Who said it is still on the record**: the board names the person an answer is written for and the agent it came through ([ADR-0056](0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md)), and an agent account, whose answer the board records as its own, names the supervisor in the note.
- **An agent may still quote.** Nothing refuses a quotation, and nothing checks a record for one: whether the wording matters is a judgment, and a rule that forbade quoting would lose the phrase that had to be exact.
- **A desk written before keeps its old sentence** until its account writes the new one in, which the changeset asks of it.
- **Tried on fresh sessions**, after the change: an agent account wrote the point, who, where and when, with no quotation of the message, in English and in Korean; a person's own agent wrote as before. That is a handful of sessions on one product: it shows the wording is read as meant, not how often an agent of another product or a smaller model copies.
- **Rejected:**
  - a form for such a record (fields for who, when, where and what): the request was for an intent, and a form is filled in by rote;
  - refusing an answer or a note that holds a quotation: the console cannot tell a quotation that matters from one that does not;
  - a sentence more in the desk's `AGENTS.md` and in the session's first words: every session of every account reads them, and the console's rules, read with every take, carry the rule already;
  - leaving "in their own words" on an answer of a person's own: where an agent wrote it, it is not so, and it teaches every agent that reads a decision what such an answer is taken to be.
