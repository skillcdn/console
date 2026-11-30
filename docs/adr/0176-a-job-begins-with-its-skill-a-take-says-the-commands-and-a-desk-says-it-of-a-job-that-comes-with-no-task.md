# ADR-0176: A job begins with its skill: a take says the commands, a desk says it of a job that comes with no task, and no search is run for the agent

- Status: Accepted
- Date: 2026-12-01

## Context

A pack holds the skills an organization's jobs are done with, and the console reads it for the agent ([ADR-0028](0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md)). That a skill is looked for before a job is done by hand was said in three places: a line of the rules a take prints, a sentence of the desk's `AGENTS.md`, under "Projects", and the Skills section of a repository's agreement.

Agent accounts at work on a live console passed it by. Of some thirty takes in ten days, the pack was searched before the work in two. A job that came in a message, a review the pack had a skill for, was handed to subagents and done by hand, and the skill's verdict and its criteria were what the result then lacked. What was seen of why:

- **The rule is not there when the job begins.** It is one line of some twenty, printed with the first take of a session; a later take leaves the rules out ([ADR-0119](0119-a-take-leaves-out-the-rules-a-session-says-it-holds.md)).
- **A command at the moment was followed, and a sentence read at the start was not.** The one search made unasked followed a line printed as the next step, with its words.
- **A job that comes in a message is under no take and in no repository.** Of the three places only the desk's sentence reaches it, and that stood among what is said of projects' repositories.
- **A subagent reads neither the conversation nor the rules.** It does by hand whatever its brief does not name a skill for.

## Decision

1. **A job begins with its skill, and the rules say so before the work**: the one the task names, else the one a search of the pack finds; where none fits, the work goes on. The line stands under "Before work", names no command, and takes the room of the line it replaces.
2. **A take says the two commands, first of what to do next, at every take**: `console skill <path>` for the skill the task names, else `console skills --search "<two or three nouns of the job>" --limit 5`, each with where the pack is read as the take was given it, since a desk reads the organization's pack without it. `task new --take` says the same, so work given in chat begins there too.
3. **Nothing searches for the agent.** A search answers with what is nearest and carries no measure of whether it fits: asked by a task's title, it put another skill first for a job the pack has a skill for, and named three for a job it has none for. The words are the agent's to choose, and what a take prints is the command.
4. **A desk says it of a job that comes with no task**, where the work arrives ("Where I work"; in a person's desk, "Where the work is"), in place of the sentence under "Projects": one search before the job is started or handed on, and none for what a line of chat answers. A task's skill is its take's to say, so a session that hands a task to a subagent searches nothing for it.
5. **The search is made once, and what it found goes on with the job.** A task written for another to take names the skill under "Read first"; a subagent is handed its path.
6. **Where none fits, the work goes on at once**: no second search, unless the result says it was ranked by words alone, and no skill stretched past what its description says. A job of a kind that will come again is named where the work is reported, in a line, as one the pack has no skill for, with the words searched. `skills/working-the-board/references/the-pack.md` is the one page that says what that line holds, so that whatever comes to collect such lines changes one sentence.

## Consequences

- **What every session reads.** A session's first words are as they were, 1,967 characters. The desk's `AGENTS.md` is 7,841 of its 8,000 for the account the test sets up, where it was 7,555 ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)): the sentence says more than the one it replaces, the path that goes on and the case of no skill. The rules are 3,595 characters, where they were 3,599. A take prints 189 characters more, at the moment they are for.
- **A desk written before keeps its sentence** until its account moves it. A take says the same of a task whatever the desk says.
- **A command of before at a console of now** is told the rule and not the commands; phase 1 of the skill `working-the-board` names them.
- **What the pack lacks leaves a trace only where an agent judged the job one that comes again.** Nothing counts the jobs done with no skill, and a decision that wants them counted starts from the line of point 6.
- **Rejected:**
  - a search run by the take, or by the runner on a wake, with what it finds printed: point 3; on a wake it is paid for by every message, and most are no job;
  - what the pack holds, its areas or its skills, in a session's first words or in the desk: every session pays for it, it grows with the pack, and it is no nearer when the job begins;
  - a line on every wake from the messenger: a wake cannot tell a job from a remark;
  - a skill or a hook of one agent product that sets the search off: a desk is read by whichever product runs there ([ADR-0088](0088-an-agent-account-has-a-desk-and-is-set-up-from-an-invitation-by-signing-in-as-itself.md));
  - a record on each run of the skills it read, or of every search: what is done with the gaps is a decision of its own;
  - the sentence left where it was and said more firmly: it was read in every session and passed by.
