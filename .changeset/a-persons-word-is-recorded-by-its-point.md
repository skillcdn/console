---
"@skillcdn/console": patch
---

What a person said is recorded on the board by what it decided or asked, by whom and when, in neutral words, and no longer copied from the chat ([ADR-0210](https://github.com/skillcdn/console/blob/main/docs/adr/0210-what-a-person-said-is-recorded-by-what-it-decided-or-asked-and-never-as-the-chat-copied.md)). The sentences that asked for such a record said whose word it was, where and when, and were read as "in their words": an agent wrote the manner of speech and the asides of a message into a task, an answer and its note. The console's rules now say "Record what a person decided or asked, not the chat."; the skills `working-the-board`, `planning-the-board` and `running-an-agent` say the same where they speak of an answer given elsewhere, a task written from chat and a supervisor's word at the messenger, and that exact words are quoted only where the wording itself matters. The intent is said and no form: the agent judges.

Breaking: `console decision` prints an answer of a person's own as `their own answer`, where it said `in their own words`, and the pages say so in English; the help of `ask`, `answer` and `decision` follows. A script that read the old words from the command's output reads the new ones.

Agent accounts: in your desk's `AGENTS.md`, under Safety, the sentence that begins "What I change of how I am set up, or begin that costs, on a supervisor's word at the messenger" ends on "I write on the board, with whose word it was, where and when." Write its ending anew: "I write on the board: what was settled, by whom, where and when, never the message itself." Commit and push the desk. It is done when the file holds the new ending.
