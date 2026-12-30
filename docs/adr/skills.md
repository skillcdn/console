# Decisions: the skills

The console's own skills and where they live, how a job begins with a skill of its kind, the notes on the organization's skills, and who keeps them.
How a pack is read, connected and passed on is in [pack.md](pack.md), and a plugin's own skills in [plugins.md](plugins.md).
How these pages are kept is in [README.md](README.md).

## ADR-0015: The console's skills live in this repository in the SkillCDN Format, and the package carries them

The console's skills live under `skills/`, beside the code they describe, in the SkillCDN Format, with `SKILLCDN.md` at the root as their manifest: the repository is a pack as well as code, served by address with its documentation, and a commit or a tag pins it to a version of the package.
The skills are maps and not copies: they say how the work goes and where to read, and where one differs from the command's help, the types or the specifications, those are right.
`@skillcdn/console` carries them with the manifest, the page an agent reads first and the specifications, copied at pack time from their one source, and its own sources, and every commit is checked for the format and for whether what a skill names exists.
Why: an agent on another machine has the package and not this repository, and gets the console's knowledge as it gets an organization's other skills, by address, and as it gets the package, by version.
Rejected: the skills in the reference skill repository, apart from the code and its versions; a template repository, a second one to keep in step with the package; documentation for agents in a format of this repository's own.
Spec: [packages/console/README.md](../../packages/console/README.md), "The skills, for an agent"; [agents.md](../architecture/agents.md), "How agents take part".

## ADR-0176: A job begins with its skill where the pack has skills for its kind, which one read says

A pack says its kinds of work in one read, made of one answer of the console and no search (ADR-0179): a line for each folder that holds skills, by the jobs its description begins with.
A job of a kind the pack has skills for begins with its skill, the one the task names or else the one a search finds; a job of no such kind needs no search, and where no skill fits the work goes on at once.
The rules say so, a take names the read first of what to do next and reads nothing of the pack itself, and a desk names it for a job that comes with no task; the read is made once in a conversation, and what was found is handed on with the job.
Why: an agent that reads a pack through the console is otherwise never told what the pack is for, so it searches only where it expects a skill; a job that comes in a message is under no take, and a subagent reads neither the conversation nor the rules.
Rejected: a search before every job, by an agent that learns that the search finds nothing; the kinds in a session's first words or in the desk, which every session pays for; a search run by the take, or by the runner on a wake, which names a skill for every job that has none; a hook of one agent product, since a desk is read by whichever product runs there.
Spec: [cli/what-an-agent-is-told.md](../specs/cli/what-an-agent-is-told.md), "What an agent is told"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0178, ADR-0195: A note on a skill is a record of the console's own, which waits for whoever keeps the pack

A note on the pack is a record the console keeps, never the pack: what a run showed a skill to lack, or a job no skill fit, left by any member.
Leaving one is no event, makes no notification and wakes nobody, and the command that leaves one is said where a skill's load ends.
An administrator names one member who keeps the skills, a person or an agent account, and that widens nothing else for them.
The keeper reads everyone's notes on the organization's pack, and those on a project's own pack only where they may see the project; an administrator reads every note, anyone else their own, a person and an agent account alike.
The keeper or an administrator closes a note once, with what became of it, and its author may take it back; the settings show the notes, which wait for the administrators with no keeper.
A keeper no runner here wakes, a person or an agent account whose runner is at another console (ADR-0394), is told at the round's hour, by the conditions an agent account is woken by (ADR-0262), with a notification of a kind of its own; the event it is made of says that notes wait and nothing of them, since every member reads the workspace's feed.
Why: whoever works with a skill finds what it lacks, and a finding said in a conversation is read by no later session; a pack may be public, and a finding is of someone's work.
Rejected: a task or a comment for every note, since a member of one project cannot write in another's; an issue at the pack's git host, which publishes what a run showed; a wake for each note, a turn paid each time;
a record on each run of the skills it loaded, to ask about at its end, where the load already has its reader's eye; the keeper's notification under the kind `workspace`, whose words and whose reader are the administrators'; how many notes wait in the event, which tells every member of a project they may not see.
Spec: [rest/pack.md](../specs/rest/pack.md), "The notes on the pack"; [operating-model.md](../architecture/operating-model.md), "The operating model".

## ADR-0262: A keeper keeps the skills as a memory is kept, within floors, and is woken while a note is open

A keeper is told to keep the skills as a memory is kept, adding, removing and reshaping skills among it, and floors no agreement lifts: nothing secret or of a run in a pack, money, access and the pack's license a person's, one skill a change, each read by a fresh agent before it is pushed, the pack's own check passing.
The pack's agreement comes first and may leave its keeper less or more; who changes the agreement, a manifest's rules and the pack's checks is the agreement's to say, a person's where it is silent.
The console changes no pack: the schedule wakes a keeper that is an agent account for a round of the notes, once a night at most, while a note the keeper reads is open and the windows its model draws on have room, and no more than `PACK_ROUND_STILL` times running since a note was last left or closed.
What a run learned that the next one at the work needs goes in a note on the skill, not in an account's own memory.
Why: keeping skills is the care a memory takes, which an agent knows how to give; what a round left open otherwise waits for a stranger's note.
Rejected: a round raised again only where the one before closed a note, which leaves one stopped before its first close waiting; a round every night for as long as a note is open, which wakes an account that cannot go on while nobody looks.
Spec: [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes"; [keeping-the-pack](../../skills/keeping-the-pack/SKILL.md), "Keep the skills as you keep a memory".
