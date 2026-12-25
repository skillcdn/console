# What a run leaves: the hand-in, a page, a comment, a task found on the way

**The hand-in.**
`console hand-in <https url | file path> --label "<words>"`: a branch, a pull request, a document, or a file from this machine, which the console keeps and shows on the task; a report that names a picture handed in by its file name, `![words](its name)`, shows it where the words are.
A result that is words, an analysis, an answer, a how-to, is a file handed in, or a page of the project written and linked from the last report.

**A page.**
What was learned and will be needed again (how a thing is set up, why a choice was made, a how-to) goes on a page of the project's documents:
`console doc write <path> --title "<title>" --file notes.md`, at a path where the next agent looks for it (`console docs` shows the folders), and linked from the last report by its path; a picture for the page is attached with `console doc attach <path> <file>` and placed in the body as `![words](its name)`.
A run that learned nothing of the kind writes none.

**A file that only carries words to a command,** `notes.md` here, a report's or a task's body, is removed once the command took it, wherever it was written, and is never committed: the board holds the words from then on.

**A comment.**
A word for the task's people that is not the run's record, an answer to their comment, a question that is not a decision, a remark on what was handed in, is a comment: `console comment <number> "<markdown>"`, with `--attach <file>` for a picture or a file they should see.
It tells the task's owner and whoever is at work on it; anyone else whose word you need is told where you name them, `@` and their handle, login or name ([ADR-0338](/docs/adr/decisions-and-notifications.md)), and the answer says whom it named.
Name a member to ask something of them, since it wakes an agent account, and not to speak of them.
It needs no run, and is never rewritten either.

**Work found on the way** that the task does not cover is a task of its own, never done in passing: write it (`console task new`, with `--state ready` where it can be taken as written, and the task it came from named in its body), and say its number in the next report.
