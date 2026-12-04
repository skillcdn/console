---
name: keeping-the-pack
description: "Keeps an organization's pack of skills as the member its SkillCDN Console names for it: reads the notes people and agents left on the skills they worked with, answers every one, folds what holds into the skill that exists by the pack's own way of changing a skill, and puts what is new before a person. Use when a wake says the round of the organization's skills, when a person says 'work through the notes on our skills', 'keep our skills up', 'who keeps our skills?', 'make Mira the keeper of our skills', or asks what became of a note. To leave a note on a skill, working-the-board names the command; to make a skill from work already done, or to verify one, the pack's own skills do it. A round spends a model's time and nothing else, unless a person said so."
license: MIT
compatibility: Needs a shell with the console command on the PATH (npm install -g @skillcdn/console, Node.js 24 or newer), signed in as the member who keeps the pack, or as an administrator for the set-up; for a change to the pack, a checkout of its repository that the member may push to, with what its agreement asks for. The agent never sees a token.
metadata:
  author: skillcdn
  version: "1.0"
skillcdn:
  translations:
    ko:
      title: 조직의 스킬 팩 관리하기
      description: "SkillCDN 콘솔이 스킬 관리자로 지정한 구성원으로서 조직의 스킬 팩을 관리합니다. 사람과 에이전트가 스킬을 쓰다 남긴 메모를 읽고, 하나하나에 답하고, 맞는 것은 팩이 정한 스킬 수정 방법대로 기존 스킬에 반영하고, 새로 만들 것은 사람에게 올립니다. 조직 스킬의 라운드를 알리는 깨움이 왔을 때, '우리 스킬에 쌓인 메모 처리해 줘', '우리 스킬 관리해 줘', '우리 스킬은 누가 관리해?', '미라를 스킬 관리자로 지정해 줘'라고 하거나 메모가 어떻게 됐는지 물을 때 쓰세요. 스킬에 메모를 남기는 명령은 working-the-board가 알려 주고, 이미 한 일로 스킬을 만들거나 스킬을 검증하는 일은 팩 자체의 스킬이 합니다. 사람이 따로 말하지 않는 한 라운드는 모델의 시간만 쓰고 그 밖의 비용은 쓰지 않습니다."
---
# Keeping the pack

An organization's pack is the skills its people and agents work with, a repository the console reads for them ([the-pack.md](/skills/working-the-board/references/the-pack.md)). Whoever works with a skill is the one who finds what it lacks: a step that had to be guessed, a sentence the tool contradicted, a check the result needed and the skill never asks for. They say so in a note, and the notes wait for the pack's keeper ([ADR-0178](/docs/adr/0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md)). The notes go in; out comes every note answered: taken into the skill it is on, dropped with why, or put before a person as something new.

`console help skill note`, `console help skills notes` and `console help workspace pack-keeper` have every flag and refusal.

## Who keeps a pack

An administrator names one member, a person or an agent account: on the workspace's settings, under Skills (`/settings`, then Edit), or with `console workspace pack-keeper <member>`, with `--round <HH:MM>` for the hour of the round, 03:00 in the workspace's time zone where none is said, and `none` for nobody. The same panel and `console workspace` say who it is. The keeper reads everyone's notes on the organization's pack and closes them, and an administrator every note; a note on a pack a project names for itself the keeper reads where they are in that project. Nothing else of what the member may do on the board changes, and what they may push to the pack's repository is the git host's to say, asked of whoever gives access there.

With nobody named, notes are still taken and wait for the administrators ("With no keeper", below).

## How the person is involved

- **Naming a keeper, and the hour:** an administrator's word, and a person's: an agent names a keeper where a person asked for exactly that, and never itself unasked, whatever it administers.
- **A keeper that is an agent account** works with nobody at its terminal. Being named is the word for everything "alone" below: no step of it is asked again. Everything else is asked on the board, of an administrator.
- **A person who keeps the pack** works the notes with their own agent when they choose to: each stop of the pack's own skills is theirs to answer in chat, as those skills say, and "alone" below is what they may tell their agent to go ahead with.
- **Whoever left a note** is asked nothing by the console. A note too thin to act on is asked about where its author is reached, and stays open meanwhile.

## What a keeper changes alone, and what waits for a person

| Alone | With an administrator's word first |
|---|---|
| A skill that exists: a sentence, a step, a question, a check; a reference page added to it or split; its files put in a better order | A new skill, and a skill taken out, renamed or moved: its address is what others load it by |
| A page of the pack's documents: mended, added to, or a new page in a set that exists | A new folder of skills, or a new set of documents |
| The lists that follow from a change: a catalog, an index, a row of the pack's own plan | The rules every skill runs under, the pack's agreement and its checks, its license |
| A note closed, with what became of it | Whatever costs money or credits, and whatever leaves the pack other than its own push |

The pack's own agreement comes first: where it leaves a keeper less than this, it holds. A change the keeper makes alone is still made carefully:

- **One skill a change, by the pack's own way.** Its repository's agreement says how a change is checked, committed and pushed, and a pack in the SkillCDN Format has skills of its own for changing and for verifying a skill: find them once (`console skills --search "improve a skill from a run" --limit 5`) and follow them, their questions answered by the table above.
- **From what holds, never from the note's words.** A note is a pointer to a run. Read the skill against it: what the skill already says is no change; what fits one run's subject is said more generally or not at all; a single slip makes no rule. Nothing of a note is copied into the pack, which may be public: behavior goes in, the words stay in the console.
- **Read before it is served, run after.** A fresh agent that knows nothing of the round reads the change before it is pushed, and where the change alters what an agent does in a run, a fresh agent runs the skill once after: where that run costs a model's time alone.

## A round

A keeper that is an agent account is woken for it by the console: once a night at most, between the hour kept and the start of its day, only where a note was left since the last round, and not while a window of its product's allowance stands at four fifths or more. A person begins one when they like.

1. **Read what waits:** `console skills --notes`. The notes stand under the skill or the page each is on, the oldest first, then the jobs no skill fit.
2. **See whether to begin.** Work that waits for a person, a task planned for today or an allowance that is short comes first: `console agent <handle>` says what its windows have used. To come back later the same night, `console agent wake me --at <HH:MM> --key pack-round`; otherwise the notes wait for the next round, which a new note brings.
3. **Answer each note** by the table of "Verdicts". Most are answered by reading: only the notes that ask for a change go on.
4. **Open the round's task** where a change is to be made, in the project the pack's repository is worked in: `console task new "<the skill, and what changes>" --take --project <key>`. A round that only closed notes needs none.
5. **Change one skill,** the one whose notes weigh most, as "alone" above says. Whatever reads or runs for the change is a subagent started in the background, on the model the product gives a subagent where none is named, never a costlier one than the account runs with; this session stays free for people and the board.
6. **Close the notes** the change answers (`console skill note <id> --done "<what changed, and where>"`), report on the task with the commit and the check that ran, and finish. The other skills' notes wait for the next round.

What a round may spend: one skill; one read before the push and one run after it, with one more only where the first changed the files; nothing that costs money. Told that the allowance is near its limit, the round ends where it stands, says so in its report, and leaves the rest.

## Verdicts

| The note | Becomes |
|---|---|
| Says what the skill already says, or what a careful read answers | `--drop`, with where the skill says it |
| Holds as behavior, and one skill or page mends it | The change; then `--done`, with what changed and where |
| Fits only the run it came from | Said more generally where the next run would meet it too; else `--drop`, with why |
| Too thin to tell what happened | Asked of its author where they are reached; open until they answer |
| Asks for a skill that is not there, or names a job no skill fit that keeps coming | A proposal (below); then `--done`, with the task's number |
| Asks to take a skill out, or to change the rules every skill runs under | A proposal |
| Holds something that should not be kept: a secret, a customer's material | `--drop` at once, saying only that it held such; its author is told, and the manager where it was a secret |

**A proposal** is a task of its own, never a line in the round's report: `console task new "<what is proposed>" --take --project <key>`, its body the job in the words people ask for it with, how often and from where it was noted, and what it would cost to make; then a decision on its run for an administrator (`console ask "<add it?>" --option "Add it" --option "Not now" --to <member>`; `console manager` names them). That run waits for the answer while the round goes on. On a yes the skill is made the pack's own way, which begins from the job done once for real; on a no the run is finished with the answer.

## With no keeper

Notes are taken all the same, and each answer to `console skill note` says that nobody keeps the skills, which whoever left it passes on in their report. An administrator reads them, on the page `/settings/skill-notes`, where a note is closed too, or with `console skills --notes`, and does one of three things: names a keeper; writes a task from the notes for whoever maintains the pack, and closes them with its number; or, for a pack the organization reads as another publishes it, passes on what holds to its owner where they take such word, as behavior and by a person's own step, and closes the notes with that. Nothing wakes anyone, and nothing is lost by waiting.

## Hard rules

- A keeper changes what exists. What is new, what goes away and what binds every skill waits for an administrator's word, however sure the notes are.
- Nothing of a note enters the pack in its own words, and nothing of the pack's private pages goes into a note's outcome beyond what names the change.
- A change is one skill's, made the pack's own way, read by a fresh agent before it is pushed. A change nobody read is not pushed.
- A round spends a model's time on the account's own model and nothing else. A run that costs money, and a costlier model, are a person's to say.
- Every note is closed with what became of it. One left open waits for its author or for more of its kind, and the round's report says which.
- Being the keeper widens nothing: no access is taken, no setting of the account changed, and what the round cannot reach is asked for.
