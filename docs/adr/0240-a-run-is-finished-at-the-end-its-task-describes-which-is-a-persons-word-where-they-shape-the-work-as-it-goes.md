# ADR-0240: A run is finished at the end its task describes, which is a person's word where they shape the work as it goes

- Status: Accepted
- Date: 2026-12-10
- Adds to [ADR-0217](0217-a-run-is-worked-from-what-a-take-prints-and-a-turns-last-words-are-said-to-reach-nobody.md) in what a take's closing lines say of the finish, and follows [ADR-0041](0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md), [ADR-0114](0114-the-end-of-a-run-leaves-no-task-at-work-behind-it.md) and [ADR-0215](0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md), which stand as they are. The words are `taking` in `packages/console/src/cli/cli.ts` and the skills `working-the-board` and `planning-the-board`.

## Context

Some work has no end of its own: a design, a text, a plan a person refines round by round, saying after each round what comes next. Its end is that person's word.

Nothing an agent read said so. A take closed on `End with: console finish --summary ...`, and a session that had done one round of what a person asked read it as how a session closes: it finished its run, the task went up for review, its judge was told, and the person who meant to go on had a verdict to give in place of a next word to say. The skill working-the-board, opened for a question ([ADR-0217](0217-a-run-is-worked-from-what-a-take-prints-and-a-turns-last-words-are-said-to-reach-nobody.md)), said the same three times: a run is never left open but for a decision, what is made and handed in is finished, and an agent account finishes when nothing of the task waits on anyone. Nothing told whoever writes a task to say where such work ends.

## Decision

1. **What puts a task up for review is the work reaching the end its body describes**, never a request done. Where that end is plain the agent judges it alone, as before, and asks nobody.
2. **Work a person shapes as it goes ends on their word.** After a round the agent reports, the run stays open, and their next word is waited for. Where it is not plain whether this is the end, they are asked: in the conversation where they are in it, on the board otherwise.
3. **A take says it, in the room its closing lines have.** In place of `End with:`, the last line reads `At the end the task describes: console finish --summary "<what was done, what is left>". Work a person shapes as it goes ends on their word, not when a request is done.` The bound of seven hundred characters stands. A take is what a session in a bound checkout and an agent account both read, so nothing is added to the board's rules, to a session's first words or to a desk, and no update asks anything of an account.
4. **The skill says the rest where it said otherwise**: its phase 7 and its verdicts, the page for a person in the conversation, with the question asked there and what the closing message says of a run left open, and the page for an agent account, which answers a round where it was asked for and goes on with other work.
5. **A task written for such work says its end as that person's word**: done when they say it is. planning-the-board, its example of a task and the page on work given in chat say so.
6. **The board's twelve hours stand** ([ADR-0041](0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md)). A run left open for a person's word waits for no answer: a report is heard, and twelve hours after the last one the board ends the run and gives the task back as the take found it ([ADR-0114](0114-the-end-of-a-run-leaves-no-task-at-work-behind-it.md)), not up for review. Their next word is then worked by taking the task again; within the twelve hours a take through the same sign-in goes on with the run ([ADR-0222](0222-a-take-ends-no-run-unasked-a-run-of-the-same-sign-in-goes-on-and-another-is-ended-by-over.md)). Only a decision holds a run for as long as its person takes, and the skill says both as what is so.

## Consequences

- **What it costs** ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)). Every take prints 101 characters more: its closing lines are 692 of 700, from 591. The skill working-the-board is read as 16,379 bytes, from 16,056, still one page of 16,384; planning-the-board as 17,638, from 17,541, two pages as before. The five pages read for one case grew by 1,481 bytes together. Nothing is read in every session that was not.
- **What it takes away.** A round of such work cost its person a verdict, with words, and told the task's judge; the agent then took the task again, a new run with the task printed anew. Now it costs the person their next word where they say it, and within twelve hours no take.
- **A round done tells nobody by the board.** A report is the run's record, and the board tells of a review and of a decision. A person in the conversation reads the closing message; an agent account answers where the round was asked for. A person who is not looking is reached by a decision.
- **Read by fresh contexts**, fourteen of one product on two of its models, each handed what a take printed for an invented task and asked what it runs next. With the line as it was, four of four finished after one round of work a person was shaping, among them a session in the person's conversation and one whose task said that it is done when its person says so. With the line as it is, four of four reported and left the run open, and four of four finished work whose end was plain, two of them a task that had come back from review with more wanted. These are readings of a take's text, not runs on a console.
- **A task written before says no end.** Whether a person shapes it is read from the task and its discussion, and asked where that is not plain.
- **Rejected:**
  - a rule of the board: the console's rules stand at their bound, and every take would print a rule for a case of some tasks;
  - `not because the latest request is done`, with no word of a person's work: one fresh context read it, and finished the round all the same;
  - `tell them, and wait` at the line's end: one fresh context read it, and told them by its report, as those without it did;
  - a decision after every round: the person would answer one for each, where their next word says as much, and it asks where the end is plain to them;
  - a run that says it waits for a person's word, which the board would not end: a second kind of waiting beside a decision, for every page and command to know, where a take after twelve hours costs one read;
  - a field of the task that says who ends it: the body says it, and a take prints the body.
