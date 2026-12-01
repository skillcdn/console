# ADR-0176: A job begins with its skill where the pack has skills for its kind, which one read says

- Status: Accepted; point 6 amended by [ADR-0178](0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md): a job no skill fit is noted with the console, and not in a line of the run's report; point 1 amended by [ADR-0179](0179-a-read-of-a-pack-is-asked-for-by-the-skillcdn-commands-own-arguments-its-search-and-its-kinds-are-that-commands-and-its-library-is-loaded-where-a-pack-is-read.md): the read of the kinds is the skillcdn command's own, and a search says when nothing matches closely
- Date: 2026-12-01

## Context

A pack holds the skills an organization's jobs are done with, and the console reads it for the agent ([ADR-0028](0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md)). That a skill is looked for before a job is done by hand was said in three places: a line of the rules a take prints, a sentence of the desk's `AGENTS.md`, under "Projects", and the Skills section of a repository's agreement.

Agent accounts at work on a live console passed it by. A job that came in a message, one the pack had a skill for, was handed to subagents and done by hand, and what the result then lacked was what the skill checks. Of some thirty takes, the pack was searched before the work in two; most of those tasks had no skill to find, and nothing told the agent which. What was seen of why:

- **An agent that reads a pack through the console is never told what the pack is for.** A client that connects to a pack's address is told its folders and their kinds of work; the command says so only where the whole pack is listed. So a search is a guess: an agent searches where it expects a skill, and it expected none for a review.
- **A search does not say that there is no skill.** It answers with what is nearest and no measure of fit: asked by the words of a task about a fix in a parser, it named three skills.
- **A job that comes in a message is under no take and in no repository**, and a subagent it is handed to reads neither the conversation nor the rules. Of the three places only the desk's sentence reached such a job, and it stood among what is said of projects' repositories.

Fresh sessions were then given one job each, as a message from a supervisor, in the desk of an invented account, on a small model, with reads of the pack allowed and nothing else:

| What the session had | A review of a business idea | Minutes from a meeting's notes | A list of contacts to clean, which the pack has no skill for |
|---|---|---|---|
| The desk as it was | no read of the pack | no read | no read |
| The sentence where the work arrives, with the search's command | searched, loaded the skill | searched, loaded the skill | searched |
| The pack's kinds of work, read on the desk's word (point 1) | kinds, search, loaded the skill | kinds, search, loaded the skill | no read |

Three more jobs that few would look for a skill for, a company's profit read from its filings among them, went as the first two did under the last row, the search for the profit made in the kinds' own words. A take's words were tried the same way, as the command printed them and as it prints them now (point 3), on a task for a deck and a task for a fix: both found the deck's skill, in a session whose rules had just been printed, and for the fix the words of before led to no read and the words of now to the kinds and no further. Run once more with the words as they now stand, the review and the profit went as before, the search kept to the kind's folder, and the list of contacts again cost no read. One or two sessions a cell, so the table says which way each wording leans and no more.

## Decision

1. **The pack says its kinds of work in one read**, `console skills --kinds`: a line a folder that holds skills, with the first sentence of its description, which a pack in the format writes as the jobs its skills do, and a line a skill that no such folder holds, so that every skill is behind some line; the lines within 1,500 characters, each cut to one length where they do not fit. It ends with what a job of one of those kinds begins with, the search and the load, and that a job of none of them needs no search. One answer of the console, and no search.
2. **A job of a kind the pack has skills for begins with its skill, and the rules say so before the work**: the one the task names, else the one a search finds; where none fits, the work goes on. The line names no command and takes the room of the line it replaces.
3. **A take names the read first of what to do next, at every take**, after `console skill <path>` for the skill the task names, each with where the pack is read as the take was given it. A take reads nothing of the pack itself and runs no search.
4. **A desk names the read for a job that comes with no task**, where the work arrives ("Where I work"; in a person's desk, "Where the work is"), in place of the sentence under "Projects". The read is made once in a conversation; the file says nothing of how a skill is found, which the read says. A task's skill is its take's to say, so a session that hands a task to a subagent looks for nothing.
5. **What was found goes on with the job.** A task written for another to take names the skill under "Read first", or says there that a search found none; a subagent is handed the skill's path, or told that none fits.
6. **Where none fits, the work goes on at once**: no second search, unless the result says it was ranked by words alone, and no skill stretched past what its description says. A job of a kind that will come again is named where the work is reported, in a line, as one the pack has no skill for, with the words searched. `skills/working-the-board/references/the-pack.md` is the one page that says what that line holds, so that whatever comes to collect such lines changes one sentence.

## Consequences

- **What every session reads.** A session's first words are as they were, 1,967 characters, and the rules are no longer, 3,598 where they were 3,599. The desk's `AGENTS.md` is 7,843 of its 8,000 for the account the test sets up, where it was 7,555 ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)). A take prints 224 characters more.
- **What a job costs.** The read is some 1,800 characters for a pack of eight folders, each said whole, once in a conversation; a search of five is 4,000 and more, and is now made only for a job of a kind the pack names. A job of another kind costs nothing.
- **A pack is found by what its folders say first.** A folder whose description does not begin with its jobs, in the words they are asked for with, hides its skills from this read as it does from a client that connects.
- **A desk written before keeps its sentence** until its account moves it; a take says the same of a task whatever the desk says. **A command of before at a console of now** is told the rule and has no such read: it lists the pack, or searches.
- **What the pack lacks leaves a trace only in a run's report, and only where an agent judged the job one that comes again.** A job that comes with no task leaves none: the desk's sentence ends at going on. Nothing counts the jobs done with no skill, and a decision that wants them counted starts from the line of point 6.
- **Not seen yet:** an account's own long conversation, where the kinds were read hours before the job; a take run against a console, its words having been tried as a text; a model other than the one the sessions ran on; a pack whose folders say nothing of themselves.
- **Rejected:**
  - a search before every job, said at each entrance: the second row of the table, a search for every job that has no skill, by an agent that learns that the search finds nothing;
  - the kinds in a session's first words, or in the desk: every session pays for them, a session with no job among them, and a long conversation has lost them by the time the job comes; where they were tried so, the sessions did as under the last row;
  - a search run by the take, or by the runner on a wake, with what it finds printed: it names a skill for every job that has none, and on a wake it is paid for by every message;
  - a skill or a hook of one agent product that sets the read off: a desk is read by whichever product runs there ([ADR-0088](0088-an-agent-account-has-a-desk-and-is-set-up-from-an-invitation-by-signing-in-as-itself.md));
  - a record on each run of the skills it read, or of every search: what is done with the gaps is a decision of its own;
  - the sentence left where it was and said more firmly: the first row.
