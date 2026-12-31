# A decision, beyond asking and acting on it

`console ask "<question>" --option "<one>" --option "<another>" --body "<what they need to know>"` raises one, and the skill says the rest of the common case.
What comes up less often:

- **A picture of what is to be chosen between:** `--attach <file>`.
- **Whom it is for.**
  The person you work for, or an agent account's manager.
  `--to <member>`, a login or an agent account's `@handle`, addresses it to another member of the project when the task or the rules name who decides such things; given again, to several, any of whom may answer, the first answer ending it.
  A question that turns out to be someone else's to answer is passed on, never raised a second time: `console decision <id> --to <member>` addresses a waiting decision anew, and the run goes on waiting for the same decision.
- **About a task you hold no run on:** `--task <number>` in place of the run.
  The decision is about that task, no run waits, and the answer wakes, or is waited for, the same way.
  It is how whoever judges a task asks a person before the verdict ([a-review.md](a-review.md)).
- **Telling them, and waiting where a person is in the conversation:** [with-a-person-in-chat.md](with-a-person-in-chat.md), which also says how an answer that came in chat, in a meeting or by a change of the task is written on the decision.
  An agent account does not wait at all ([as-an-agent-account.md](as-an-agent-account.md)).
- **After the answer.**
  Act on it as given, which may be an answer of the person's own rather than one of the options, marked as theirs.
  What was answered is not asked again.
  Once it is acted on, `console decision <id> --outcome "<what followed>"` makes the decision read as a record.
