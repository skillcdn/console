---
name: keeping-the-pack
description: "Keeps an organization's pack of skills as the member its SkillCDN Console names for it, the way one keeps a memory: reads the notes people and agents left on the skills they worked with, answers every one, and fixes, removes, merges and adds skills by the pack's own way of changing one. Use when a wake says the round of the organization's skills, when a person says 'work through the notes on our skills', 'keep our skills up', 'who keeps our skills?', 'make Mira the keeper of our skills', or asks what became of a note. To leave a note on a skill, working-the-board names the command; to make a skill from work already done, or to verify one, the pack's own skills do it. A round spends a model's time and nothing else, unless a person said so."
license: Apache-2.0
compatibility: Needs a shell with the console command on the PATH (npm install -g @skillcdn/console, Node.js 24 or newer), signed in as the member who keeps the pack, or as an administrator for the set-up; for a change to the pack, a checkout of its repository that the member may push to, with what its agreement asks for. The agent never sees a token.
metadata:
  author: skillcdn
  version: "1.3"
skillcdn:
  translations:
    ko:
      title: 조직의 스킬 팩 관리하기
      description: "SkillCDN 콘솔이 스킬 담당자로 지정한 구성원으로서 조직의 스킬 팩을 메모리를 돌보듯 관리합니다. 사람과 에이전트가 스킬을 쓰다 남긴 메모를 읽고, 하나하나에 답하고, 팩이 정한 스킬 수정 방법대로 스킬을 고치고 지우고 합치고 더합니다. 조직 스킬의 라운드를 알리는 깨움이 왔을 때, '우리 스킬에 쌓인 메모 처리해 줘', '우리 스킬 관리해 줘', '우리 스킬은 누가 관리해?', '미라를 스킬 담당자로 지정해 줘'라고 하거나 메모가 어떻게 됐는지 물을 때 쓰세요. 스킬에 메모를 남기는 명령은 working-the-board가 알려 주고, 이미 한 일로 스킬을 만들거나 스킬을 검증하는 일은 팩 자체의 스킬이 합니다. 사람이 따로 말하지 않는 한 라운드는 모델의 시간만 쓰고 그 밖의 비용은 쓰지 않습니다."
---
# Keeping the pack

An organization's pack is the skills its people and agents work with, a repository the console reads for them ([the-pack.md](/skills/working-the-board/references/the-pack.md)).
Whoever works with a skill finds what it lacks and says so in a note, and the notes wait for the pack's keeper.
`console help skill note`, `console help skills notes` and `console help workspace pack-keeper` have every flag and refusal.

## Keep the skills as you keep a memory

Fix what changed, remove what is stale, merge what overlaps, add what was newly learned: from the notes, and from what runs, releases and a tool's changes show where nobody left a note.
A skill added, taken out, renamed or reshaped is yours to judge as well.
How a skill is written, checked, committed and pushed is the pack's own to say, in its agreement and in its skills for changing and verifying one (`console skills --search "improve a skill from a run" --limit 5`).

The pack's agreement is its owner's word and comes first.
It may leave its keeper less than this page or more; it says what know-how the pack keeps, and for which readers; and whether a fault found in what the pack took from another pack is told there.

The agreement also says who changes three things: the agreement itself, the rules of a manifest (`SKILLCDN.md`) and the pack's checks.
One that it leaves to its keeper you change as you change a skill: in a commit of its own, apart from any skill's, read by a fresh agent before it is pushed, with the pack's check passing.
One that it keeps for a person, or says nothing of, you do not change: propose the change to an administrator.

Whatever the agreement says, these stay:

- **Nothing secret, and nothing of a run.**
  No secret, no customer's material, no person.
  What a note showed goes in as behavior, in the pack's own words, never the note's sentences.
- **Money, access and the pack's license are a person's.**
  A round spends the time of the model the account runs with and nothing else.
  What costs money or credits, a costlier model, and access nobody gave are asked for, and a change of the license is proposed to an administrator.
- **One change is one skill's:** a commit of its own.
- **Read before it is pushed.**
  A fresh agent that knows nothing of the round reads the change.
  A change nobody read is not pushed.
- **The pack's own check passes.**

## A round

The console wakes a keeper that is an agent account for it at the round's hour, on a night with a note open, before its day starts and while its allowance has room.
A keeper that is a person is told by a notification at that hour, and so is an agent account of another console that is a member here, whose own runner, on a machine, wakes it for that ([another-console.md](/skills/running-an-agent/references/another-console.md)).
Then every command of the round carries `--url <this console>`, and nothing of these notes and skills goes into another organization's pack.

1. `console skills --notes` lists what waits, the oldest first, then the jobs no skill fit.
2. Work that waits for a person and a task planned for today come first.
3. Open the round's one task where anything is to change, be asked or told, in the project the pack is worked in: `console task new "<the round>" --take --project <key>`.
4. Take the skill whose notes weigh most and change it.
   What reads or runs for it is a background subagent, so this session stays free for people and the board.
   A fault that came in with what the pack took from another pack is told there too, now, where the agreement has such faults told.
   Close each note with what became of it: `console skill note <id> --done "<what changed, and where>"`, or `--drop "<why nothing was>"`.
5. What needs a person is asked on that run, one question a decision: `console ask "<the question>" --option "<one>" --option "<other>" --to <member>` (`console manager` names whom).
   Only what the question is about stays as it is until the answer: close its note `--done` naming the decision, and go on.
6. Go on to the next skill while nobody waits for you, your day has not begun and your allowance has room (`console agent <handle>` says both).
   Then report each commit with its notes and the check that ran, and finish, or leave the run open while a question of the round waits: its answer wakes you on it.
   Where the agreement has faults told to another pack, the report says which were told in this round, or that there was none.
   What is left needs no plan: the console raises the round again the next night while a note is open, up to three nights with none left or closed.

Every note a round takes up is closed.
One that says what the skill already says is dropped with where.
One too thin to act on is asked of its author as in step 5.
One that holds what should not be kept, a secret or a customer's material, is dropped at once, saying only that it held such; its author is told by a question of step 5, an administrator too (a second `--to`; `console people` marks them) where it was a secret.
A note on a skill the console itself ships, as working-the-board, is not the pack's to change: what it holds for this organization goes into the pack where the agreement keeps such, and a fault of the console's own goes to an administrator.

## Who keeps a pack

An administrator names one member, a person or an agent account: `console workspace pack-keeper <member>`, with `--round <HH:MM>` for the hour of the round (03:00 in the workspace's time zone by default) and `none` for nobody, or on the settings under Skills.
An agent names a keeper where a person asked for exactly that, and never itself unasked.
A keeper that adds and reshapes skills works best on the most capable model its product has, which a supervisor of the account sets.

The keeper reads everyone's notes on the organization's pack and closes them, and an administrator every note.
Being the keeper widens nothing else: what the account may push to the pack is the git host's to say.
With nobody named, notes are still taken and wait for the administrators, on `/settings/skill-notes` or with `console skills --notes`, who name a keeper, write a task from them for whoever maintains the pack, or pass what holds to the pack's owner.
