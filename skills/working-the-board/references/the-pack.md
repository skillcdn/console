# The pack, read through the command

A project's pack is the organization's skills and documents: a repository in the SkillCDN Format, served by SkillCDN at the project's skills address, or at the organization's when the project names none.
The console reads it for the agent,
a private pack with the pack token the project or the workspace holds ([ADR-0028](/docs/adr/0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md)) and a pack on the console's own machine from its directory ([ADR-0031](/docs/adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)),
so that an agent needs nothing but the console's token and reads what it would read over MCP.
A task or the rules name a skill to load; this page says how it is found and read.
Whether a job is one for a skill is said by the pack's kinds of work; a skill is then found by words and loaded: the rows below stand in that order, and the listing of the whole pack, which is long, is for looking around.

Which pack a command reads follows the directory: where a project is named (`console whoami` says which, and what named it), the project's; where none is, in a desk or in a folder a repository is about to be made in, the organization's, and the first line of the answer says so.
`--project <key>` reads a project's own from anywhere.

| To | Command | What comes back |
|---|---|---|
| Know whether a job is one for a skill | `console skills --kinds` | The kinds of work the pack has skills for, a line a folder that holds skills (`design/`) with the jobs its description begins with, and a line a skill no such folder holds, the lines within 1,500 characters; then what a job of one of those kinds begins with, the search and the load. Read once in a conversation, before its first job: a job of none of those kinds needs no search. |
| Find a skill, or a page, by words | `console skills --search "<words>" --limit <n> [--path <folder>]` | What the words find, as the `skillcdn` command's `find` prints it: a result is its name, its path and the start of its description, a skill with the files of its that matched and a document with the sections that matched and the offset and limit that read each, and `--full` prints everything the search keeps of one; in the pack's language, and by meaning too where the deployment searches by it, which the result then says. |
| Read a skill | `console skill <path>` | The skill, as `load_skill` gives it to a model: the rules of the repository from its root to the nearest manifest, the instructions, the files it includes, then its supporting files and what it refers to. |
| Look into a folder | `console skills <folder>` (`.` for the root) | A page of what it holds, as `browse_repo` lays it out for a model: its skills, its folders with the README that introduces each, its files; 50 entries unless `--limit` says otherwise, and a page that ends before the folder does ends with the command that reads the next (`Next page: console skills <folder> --cursor <cursor>`). |
| Look around the pack | `console skills` | Where the pack is, at a deployment or on the console's machine, and how the read went; what a client is told of it on connect; every skill with the path of its `SKILL.md`, and how many documents stand outside the skills, which a folder (`console skills <folder>`) and a search read; where the console's own skills are on this machine. A long listing comes in pages, each ending with the command that lists the rest (`console skills --cursor <cursor>`): for getting to know a pack, never for finding one skill. |
| Read a file of it | `console skill --file <path>` | A page of the file, as `read_repo_file` does, or what a folder holds: 24,000 characters, ended at a line, unless `--limit` says otherwise, and a page that ends before the file does says the offset the next begins at, which `--offset` reads. |
| Read one section | `console skills <file>`, then `console skill --file <file> --offset <n> --limit <n>` | The file's outline, every heading with the offset and limit that read its section; then that section alone, as a search or the outline named it, with where the file continues. |
| Take a table or code whole | `console skills --rows [<folder\|file>]`, `console skills --code [<folder\|file>]`, with `--out <path>` for a file | The tables of a document, or of every document under a folder, as one CSV: a header of `path`, `heading` and every column name, then a line per row in reading order. Or the fenced code blocks as written, each under a line that says where it stands. `--heading <words>` keeps what stands under a heading, `--format json` gives the rows as an array, and `--grep <pattern>` keeps the blocks whose text matches. A document's outline says how many it has and names these commands. |
| Read a plugin's skills | `console plugin <key> skills`, `console plugin <key> skill <path>` | The same reads, of the pack a plugin ships in its package, when the rules name the plugin. |
| Say what a run showed a skill to lack | `console skill note <path> "<what the run showed>"`; `console skill note --none "<the job, and the words searched>"` for a job no skill fit | The note's id, and whom it waits for: the member who keeps the organization's skills, or, where nobody does, the administrators, which the answer says and the run's report passes on. The last part of a skill of the project's or the organization's pack ends with this command, the skill's folder in it. |
| Read the notes | `console skills --notes` | Your own notes, open and, with `--all`, closed with what became of each; everyone's for whoever keeps the skills, to whom the list ends with where a keeper's work is written, the skill [keeping-the-pack](/skills/keeping-the-pack/SKILL.md). A person reads and closes them on the page `/settings/skill-notes`. |

Some of these need more than their row:

- Find a skill, or a page, by words: A result that matches closely says so after its name, the loose ones follow the others on a line each, and where none matches closely the first sentence says `No close match`: the pack has no skill for the job.
  Where a skill was found, the results end with the command that loads it.
  Every bare word is of the query, and the words go in quotes all the same, which every version of the command reads so; `--path` keeps the search to a folder.
  Ten unless `--limit` says otherwise, up to 25, and where more matched the last line is the command that reads the next page: a `--limit` of three to five finds the skill a task needs.
- Read a skill: A long skill comes in parts: a part whose last line is `console skill <path> --cursor <cursor>` is not the whole skill, so run that command, and the one the next part ends with, until a part says `Skill context is complete: this was its last part.` Where the pack counts them, a part says how many pages of the skill follow it.
  The command is printed so that bash, zsh and PowerShell all run it as it is; for a path no one spelling keeps whole in them all, the line says to run the command you ran again with `--cursor <cursor>`, quoted for your shell.
  `<path>` is the `SKILL.md`'s path as `console skills` lists it, or the skill's folder, or the URI the pack names it by (`skill://<host>/<owner>/<name>/<path>`).

Each read is the `skillcdn` command's own, printed by the reads that command prints with, page for page and word for word, with the reads named as these commands ([ADR-0124](/docs/adr/0124-the-commands-reads-of-a-pack-are-the-skillcdn-commands-own.md)),
and asked for by what that command takes after its own word for the read ([ADR-0179](/docs/adr/0179-a-read-of-a-pack-is-asked-for-by-the-skillcdn-commands-own-arguments-its-search-and-its-kinds-are-that-commands-and-its-library-is-loaded-where-a-pack-is-read.md)):
a skill whole where a host shows it whole and in parts where it is longer, a folder and a file a page at a time, the tables and the code blocks whole as data.
`--json` on any of them answers with what the pack answered, in the shapes of the main repository's REST API.

What is refused ends the command with exit `1` and says why on standard error, so that nothing printed is ever a refusal.
Of one read, the pack's own code and words, as the `skillcdn` command prints them: `skill.not_found: No skill at "<path>". Use console skills <folder> or console skills --search for its exact SKILL.md path. Available: ...` names the skills there are, and `file.not_found` says that no file is at a path; the pack answered, so the path is what to mend.
Of the pack as a whole, a first line that says where it is and how it stands: `not_found`, the pack is not served to the console, a private one with no pack token on the project or the workspace, which an owner or an administrator connects with a code a person approves (planning-the-board, or the Settings page), the workspace's being the one the organization's pack is read with;
`token_invalid`, the token no longer works, and an owner or an administrator sets a new one; `unavailable` or `indexing`, ask again later.

A table a task needs whole, a list of codes to build into a program, a set of definitions to generate from, is taken with `--rows` into a file and read by a program: never copied out of a section row by row.

How the pack is used.
A job of a kind the pack has skills for begins with its skill.
Load the one the task names before anything is made.
With none named, read the kinds of work the pack has skills for (`console skills --kinds`), once in a conversation: a job of none of them is done without a skill and without a search.
For a job of one of them, find the skill whose description fits by two or three nouns of the job in the pack's language (`console skills --search "<words>" --limit 5 --path <the kind's folder>`, the words in quotes and `--path` keeping the search to the kind's folder), not by listing the pack; read it to its end, every part of it, before applying it.
A job that comes with no task, in a message or in chat, begins the same way.
The search is made once and what it found goes on with the job: a task written for another to take names the skill under "Read first", or says there that a search found none, and a subagent is handed the skill's path, or told that none fits, since it reads neither the conversation nor a search made before it.
The skill's questions and its checkpoints are kept, on the board as off it: what it asks before it begins is asked in chat where the person is in the conversation, and written on the task; what it has a person approve is a decision ([SKILL.md](../SKILL.md), "How the person is involved").
A host that lists skills through a connection of its own to the address loads them by their URI, which means nothing elsewhere for a pack on the console's machine; either way a skill is never fetched another way.
The rules those skills share arrive with each of them, from their repository's `SKILLCDN.md`, and hold within that work beside the board's rules, which come first where they differ.
What is read of a private pack is the project's: it stays in the work, and is not copied into a report, a page or a comment beyond what the work needs.

What the run showed the skill to lack.
Whoever works with a skill is the one who meets what is wrong with it: a step that had to be guessed or made up, a sentence the tool or the person contradicted, something the result needed that the skill never asks for, a result a person corrected, a way that did better than the skill's.
Once the work is done, say so in a note, a few sentences of what happened, as behavior and without the run's own material, no customer, product, person or secret: `console skill note <path> "<what the run showed>"`, the path the skill's folder or the page it concerns, or the name of a skill the console itself ships (`working-the-board`), which is in no pack.
The console keeps the note, never the pack, and tells nobody at once: whoever keeps the organization's skills works the notes in a round of their own ([ADR-0178](/docs/adr/0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md)).
A run that went as the skill says leaves none, and the skill is never mended in passing by whoever used it: the note is the whole of it.

Where no skill fits: the search's first sentence says `No close match`, or that no skill among its results matches closely, or what it found does not do the job by its description.
The work goes on at once, by the task and the repository's agreement: no second search, unless the result's last lines say it was ranked by words alone, and no skill stretched past what its description says, since its checkpoints are written for its own job.
A job of a kind that will come again, a report every month, a review of the same shape, is noted as one the pack has no skill for: `console skill note --none "a press release for a launch; searched press release launch"`, the job in a few words and the words that were searched.
It is noted with a task or without one, and the run's report need not say it again.
A job that will not come again, or that the repository's agreement already says how to do, a fix among its code, leaves no note.
Whoever keeps the pack finds there what it lacks, and puts a skill that is asked for often before a person; this paragraph is the one place that says what such a note holds.
