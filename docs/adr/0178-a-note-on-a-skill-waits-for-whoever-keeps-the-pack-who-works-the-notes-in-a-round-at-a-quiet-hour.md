# ADR-0178: A note on a skill waits for whoever keeps the pack, who works the notes in a round at a quiet hour

- Status: Accepted
- Date: 2026-12-01
- Amends [ADR-0176](0176-a-job-begins-with-its-skill-where-the-pack-has-skills-for-its-kind-which-one-read-says.md), point 6: a job of a kind that comes again and that no skill fit is noted with the console, with a task or without one, and no longer in a line of the run's report.

## Context

Whoever works with a skill is the one who finds what it lacks. An agent account compared a result it had made by hand with the skill the job has, and found nine things the skill does not ask for. They stood in a conversation at a messenger, which no later session reads, and nothing said whose work it was to mend the skill.

- **Nothing took such a finding.** ADR-0176 left one line in a run's report for a job the pack has no skill for; nothing collects those lines, a job that comes with no task leaves none, and for a skill that fell short there was not even a line.
- **A pack may be public, and a finding is of someone's work.** What a run showed cannot be written into the pack's repository as it was seen: the reference pack is served to anyone.
- **A pack in the SkillCDN Format can already change a skill carefully**, by skills of its own that fold a run's findings into the sentence each bears on and have a fresh agent read and run the change. They stop for a person at every push, so that with nobody at the terminal nothing moves; and nothing says who does it, when, or what it may spend of an agent account's allowance.
- **An organization may have nobody to keep its pack**: it reads one another publishes, or nobody was named.
- **Every session's texts are full.** A session's first words, the desk's `AGENTS.md` and the rules stand at their bounds ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)): whatever is said of this is said at the moment it matters, or in a skill.

## Decision

1. **A note on the pack is a record of the console's own.** `console skill note <path> "<what the run showed>"` leaves one on a skill or a page of the pack, by anyone who works through the console, a person's agent or an agent account: a few sentences, at most 1,200 characters, with who left it, through which agent, when, on which pack and from which project. It is kept by the console and never in the pack. It is no event of the feed, makes no notification and wakes nobody, so that leaving one costs nobody else anything. A member has fifty open at the most.
2. **A job no skill fit is a note with no path**, `console skill note --none "<the job, and the words searched>"`, left with a task or without one. `skills/working-the-board/references/the-pack.md` stays the one page that says what it holds.
3. **The command is said where a skill is loaded.** The last part of a skill of the project's or the organization's pack, and a skill that came whole, ends with one line of the console's own: the command that leaves a note, the skill's folder in it and the pack named as the load named it. The skill working-the-board says it once more where a run finishes. No word of it stands in a session's first words, a desk or the rules, and a take prints nothing more.
4. **A workspace names who keeps its skills**: one member, a person or an agent account, by an administrator (`console workspace pack-keeper <login|none>`). The keeper reads everyone's notes (`console skills --notes`), as an administrator does, who stands in; anyone else reads their own. Naming a keeper changes what the member reads and closes and nothing else of what they may do.
5. **A note is closed once, with what became of it**: `--done` where what it asked for is in the pack, was there already, or is before a person as a proposal; `--drop` where nothing follows. The keeper and an administrator close any; an author takes back their own.
6. **A keeper that is an agent account is woken for a round by the schedule**, and by nothing else: once a night at the most, at the hour the workspace keeps for it (`--round`, 03:00 in its time zone where none is said, `none` for no round), between that hour and the start of the account's day, only where a note was left since the last round's wake, and not while a window of its product's allowance stands at four fifths or more ([ADR-0156](0156-an-agent-account-shows-what-its-products-allowance-has-used-and-when-it-resets.md)). The wake says how many notes wait and the one command that lists them; the list ends, for whoever keeps the skills, with where a keeper's work is written. A person who keeps the pack is woken by nothing.
7. **What a keeper does is a skill of the console's, `keeping-the-pack`, read when a round begins.** Being named is the word for what it lists as done alone: a change to a skill or a page that exists, a page added to one, its files put in order, the lists that follow, each made the pack's own way, one skill a change, read by a fresh agent before it is pushed and run by one after where that costs a model's time alone, on the model the account runs with, in the background, one skill a round. An administrator's word comes first for a new skill, a skill taken out, renamed or moved, a new folder, the rules every skill runs under, and whatever costs money: each is a task of its own with a decision. The pack's own agreement holds over all of it.
8. **With no keeper the notes are taken all the same.** The answer to a note says that nobody keeps the skills, for the run's report to pass on; the administrators read and close them, and nothing wakes anyone.

## Consequences

- **What every session reads is no longer**: the first words 1,967 characters and the desk's `AGENTS.md` 7,843 for the account the test sets up, as they were; the rules 3,585, where they were 3,598, since a job no skill fit is noted where the report said it. The load of a skill prints some 180 characters and the skill's folder more, once, after its last part.
- **A round is paid for only when there is something to read.** A night with no new note raises no wake; a keeper whose allowance is short is left alone until the window resets, within the same hours. The worker reads one row a pass for it, and counts the notes only inside the round's hours on a night not yet raised.
- **A pack has to say how a skill in it is changed.** The skill sends the keeper to the pack's own agreement and skills; where a pack has none, a keeper changes nothing alone and proposes.
- **A note says what its author chose to say.** Whoever keeps the pack reads a note from a project they are not in, though not which project; the command asks for behavior and no material of the run, and nothing checks it.
- **The path of a note is taken as written**, a skill by its folder: one that names nothing in the pack is still a note, which its reader closes.
- **A command of now at a console of before** is told that nothing is at the address, and a command of before has no such form; a console of now reads a workspace of before as one nobody keeps.
- **The pages show none of it yet**: a keeper is named and the notes are read through the command.
- **Not seen yet:** whether an agent leaves a note unprompted from the line a load ends with, which was not tried on fresh sessions; a round run by an account woken for it; a keeper that is a person.
- **Rejected:**
  - a task, or a comment on one standing task, for every note: a member of one project cannot write in another's, and a board fills with what one reader works through in a sitting;
  - an issue at the pack's git host: a public pack would publish what a run showed, each host has its own, and every agent would need a credential there;
  - a page of the board that everyone rewrites: a version each note, and two agents writing at once;
  - reading the lines out of runs' reports: prose is parsed, and a job with no task has no report;
  - a notification or a wake for each note: a keeper would pay a turn for every sentence left;
  - a wake the keeper keeps for itself every night: paid for on the nights with nothing to read, and gone the first time a round ends without keeping the next;
  - a record on each run of the skills it loaded, to ask at the finish: a second thing kept for every run, where the load already has the reader's eye;
  - a plugin: the pack is read by the console itself, and its notes belong beside its reads;
  - a keeper with an administrator's reach, or the round as a job of the console's own that changes the pack: the console pushes to nobody's repository, and an agent account is never an administrator ([ADR-0084](0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md)).
- **Not decided here:** telling a person who keeps the pack that notes wait, and a count of them on their plate; several keepers, or one for a project's own pack; a note on a plugin's pack; telling an author what became of their note; a page for any of it.
