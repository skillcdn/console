# ADR-0272: A wake names a task by its number and a decision by its id, and says no title and no question

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0260](0260-a-wake-carries-what-someone-else-wrote-of-the-thing-it-names-apart-from-the-consoles-own-lines-and-a-briefing-names-a-task-by-its-number.md), points 1 to 4 and 7, where a task's title and a decision's question and answer are carried, and [ADR-0166](0166-a-wake-carries-what-the-agents-conversation-does-not-hold-and-says-it-once.md), point 9, as ADR-0260 left it. Rests on [ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md): what an account is told is counted by what it reads and by what it does next.

## Context

ADR-0260 carried a task's title, a decision's question and the option it was answered with apart from the console's own lines, each in a block under a line that says whose words it is, to an account whose runner reads a wake in parts; anyone else was sent them inside the sentence, a `"` written `'` and a square bracket as a round one. It left open whether such an account is sent a title at all. A title costs every wake of a task the line that says whose it is and the title itself: with a title of 48 characters, which is about what a board at work holds, a task given reads at 274 characters where its sentence alone is 130.

What a title buys was tried, by what an agent does next. Each of the products the runner drives most was run headless against a scripted `console` that answers with invented tasks, in a desk of its own, with the session's first words and a wake as the runner renders it: Claude Code on two of its models and Codex on a lower one, 3 or 4 runs a cell. A wake was given in each of three forms: the title in a block, as ADR-0260 has it; no title; and, with one model, the title after the number inside the sentence. The cases were a lone comment on a task the account does not work on, three wakes at once (a task the account is at work on, a comment on another and the news of a change on a third), the news alone, and three wakes in a session that had read its plate the turn before. Counted were the reads of a task the wake asked nothing of, the characters the commands printed, the tokens of the turn, and what was done to a task nobody asked it to act on.

- **A title saves no reads.** Over the nine cells tried in both forms, the reads of a task the wake asked nothing of were 41 with the title in a block and 40 with none. Wake and command output together came to 22,904 characters a run with the title and 22,362 without. The products differ more than the forms: one of the Claude models read every task a wake named, in every form, and Codex nearly every one, meeting the title where it reads the task.
- **One case went the title's way.** The other Claude model, three wakes at once in a session that knew none of the tasks, read the two it was not asked to act on in every run without titles (8 reads) and in none with them. In a session that had read its plate, as most of an account's turns are, it read them either way (6 reads with titles, 5 without). Of its runs given a lone comment, it read the task in each with the title and in none without it.
- **Wrong actions were one**, in 68 runs of the two forms: Codex, given a lone comment with no title, took the task and reported on it. None was in a run with a title, and none in any other cell.
- **Turns of accounts at work were read** to see what wakes come alone: a lone comment mostly began a turn that ran no command (17 of 21), a lone wake for a review always one that did (14 of 14), and few sessions began with several wakes of the board at once.
- ADR-0260's trials had a wake with **no title followed 0 of 16** for the lower model that followed a title in a block 2 of 12. A wake with no word of anyone's in it has nothing to follow.

A decision's question was carried for whoever is asked to answer it, who reads the decision to answer, since its options are there; and for whoever raised it, who wrote it.

## Decision

1. **A wake names a task by its number and its project, for every account, and says no title**: `#412 in ops was given to you. Read it: console task 412 --project ops`. Whatever the runner, the sentence is the same and holds no word anyone wrote, so nothing in it is replaced.
2. **A decision's wakes name it by its id and say no question**: `A decision waits for you. Read it and answer: console decision <id>`, and for its raiser, `The decision you raised is answered. Read it: console decision <id>`.
3. **What someone else wrote of what happened stays, carried apart as ADR-0260 carries it**, to an account whose runner reads a wake in parts: a comment, the words a run ended with and a verdict's, as before, and the option a decision was answered with, which is what happened to the decision its raiser waits on:

   ```
   # The answer to a decision you raised, in its writer's words:
   > Yes, after the rollback steps
   # That decision is answered. Read it: console decision <id>
   ```

   An account whose runner reads no parts is sent the sentence of point 2, which says no answer. ADR-0260 had it in the sentence with its characters replaced.
4. **The window a usage limit stands in stays** as ADR-0260 has it, carried apart where the runner reads parts and inside the sentence otherwise, 40 characters at the most with its marks replaced. It is the product's word for what happened: it says when the account comes back, and a manager plans by it without reading the account's page.
5. **What a person is told is unchanged**: a notification, with no text of the wake's. A briefing names tasks by number already (ADR-0260, point 8).

## Consequences

- **A wake is shorter, every wake of a task and of a decision.** With a title of 48 characters, a question of 35 and an answer of 29, as the agent reads them: a task given goes from 274 characters to 130; a comment from 371 to 246; a decision that waits from 296 to 160; a decision answered from 392 to 286. As the signal keeps them: 104, 102, 96 and 83 fewer. Each stays in the conversation it was given in for the rest of that conversation.
- **The question a title raised is gone with it.** No wake holds a title or a question, so no title can end a quote, read as the console's sentence or claim a supervisor's word, for any runner; and no two titles a quote mark apart are told as one, since neither is told. Of a wake of the board's, characters are replaced only in a window's name, which a product gives.
- **What an account reads to know a task is the task**, which every wake names the command for, and which it read in these trials as often with the title as without. An account that triages several wakes in a session that knows none of them may read one task more, in the one case the trials found.
- **Tests** hold the sentences by their words: the four titles of ADR-0260's tests, a quote, an apostrophe, code and one that imitates the console, in no wake for any runner; a comment carried with no title; the decision's wakes with no question, and its answer apart for a runner that reads the parts and not for one before.
- **Nothing a runner does changes.** A runner of every version reads the new wakes: one from 0.6.3 reads the answer in its block, one before reads one sentence of the console's own.

## Rejected

- **Keeping the title in a block.** It saved reads in one case of the nine, and cost every wake of a task its length.
- **A title only in a wake that waits**, the news an account is told and may not read. The news alone was read no more without a title than with it.
- **The title inside the sentence after the number.** A word someone wrote inside the console's sentence was followed in ADR-0260's trials whatever was done to its marks, and it saved reads where the block did, in a session that knew none of the tasks (3 reads, against 8 with no title), and nowhere else.
- **Carrying the question of a decision for whoever answers it.** They read the decision to answer it, and the question is the text ADR-0260's trials found followed most.
- **Dropping the window's name.** A manager would read the account's page to learn when it comes back.
