# Decisions: runs and reviews

What a run is and what ends it, what a take does to the run open on a task, and when a run is finished; then who judges a task, how a verdict is given, which tasks are a member's, and how a person is asked about a task under review.
A task's plan, its owner and its workers, and how a calendar marks a task are in [board.md](board.md).
Whom a decision is for, who is told of what and what wakes an agent account are in [decisions-and-notifications.md](decisions-and-notifications.md); what a take prints is in [agent-instructions.md](agent-instructions.md).
How these pages are kept is in [README.md](README.md).

## ADR-0020, ADR-0222: A run does not say that its agent is at work, and a take ends no run unasked

A run is the record of what an agent did on a task for a person, and it says when it was last heard from: an open run is one that has not ended, and no page and no count of open runs says that its agent is at work.
A run created on a task takes over the one open on it, which ends as abandoned, and the feed says who took over: an open run refuses nobody at the console's route.
The command asks before it creates one: a take goes on with the run its own sign-in left open, and is refused on a run begun otherwise until it is told to take the task over.
Why: the console learns of a run's agent only from what it sends, so whether it is still at work is a claim nobody can check, and the open run of an agent that is gone would refuse the next one; a take prints the task with nothing read before it, so a run it ended would be found only once it was ended.
Rejected: heartbeats from the command, since a process that is killed sends none and one that hangs sends them anyway; the refusal in the console's route, since a run created by other means has its own reasons and the takeover is how a stale run gives way; refusing a take of the sign-in's own run, since a conversation that lost its context would have to find its run's id first.
Spec: [rest/runs-and-files.md](../specs/rest/runs-and-files.md), "`POST /api/v1/projects/<key>/runs`"; [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "Commands for working a task".

## ADR-0041: The console ends a run it has not heard from, and never one that waits for an answer

A run that is open, not waiting for an answer and not heard from for `RUN_ENDED_AFTER_HOURS` is ended by the console as abandoned, on an event that names no actor and gives the reason.
A run that waits for the answer to a decision it raised is never ended so, however long the person takes, and its hours are counted anew from the answer.
The threshold is one number for the deployment, its operator's to set or to turn off, and never a project's or a task's.
Nothing is claimed of the agent (ADR-0020): the run is ended because the board has not heard from it.
Why: the runs left open are mostly of agents closed with their terminal or their session, whose tasks nobody takes over and nobody goes back to mark, so the moment a run was last heard from is there to judge by and nobody judges; the silence of a run that waits is the person's, not the agent's.
Rejected: a status of its own for a run that fell silent, another word for every page and command to know; a threshold for each project or task, a setting nobody would tune; ending a run that waits for a person, whose delay would end the agent's work.
Spec: [rest/runs-and-files.md](../specs/rest/runs-and-files.md), "`GET /api/v1/projects/<key>/runs?task=&open=&person=&mine=&limit=&offset=` and `GET .../runs/<id>`"; [deploy/README.md](../../deploy/README.md), "Environment contract".

## ADR-0114: The end of a run leaves no task at work behind it

The end of a run moves its task, where the task is still at work and no other run is open on it: a finished or a failed run puts it up for review, and an abandoned one puts it back in the state the take found it in, which the run keeps and a run that takes another over inherits.
The move is the ender's, and nobody's where the console ended the run (ADR-0041); a task a person moved meanwhile is theirs to place.
A task the console itself gave back wakes nobody, and the member whose run it was is told once, in news that begins no turn (ADR-0299).
Why: a run that fails, is given up or falls silent would leave its task at work with nobody at it; agents never move a task by hand around a run, and a run the console ends has no agent to do it; an account woken for a task the console gave back would take it, fall silent and be woken again.
Rejected: a failed run giving the task back as ready, which says it can be taken as written when the run has just said it cannot; a state of its own for a task whose run failed, another word for every page, filter and command; an abandoned run always giving the task back as ready, which makes ready an idea no person had made ready;
a failed run making its task an idea, out of sight of the person who must look at it.
Spec: [rest/runs-and-files.md](../specs/rest/runs-and-files.md), "`POST .../runs/<id>/end`"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0246: A run is finished at the end its task describes, a person's word where they shape the work

What puts a task up for review is the work reaching the end the task's body describes, never a request done.
Work a person shapes round by round ends on their word: a round is reported, the run stays open, and they are asked where the end is not plain.
It is said where an agent reads it, in a take's closing lines within their bound and in the skills, and a task written for such work says its end as that person's word.
A run left open so waits for no answer, and the console ends it for silence as any other (ADR-0041): only a decision holds a run as long as its person takes.
Why: a session that has done one round reads a line on how to end as how a session closes: the task goes up for review, and the person who meant to go on has a verdict to give in place of a next word.
Rejected: a rule of the board, which every take would print for a case of some tasks; a decision after every round, where the person's next word says as much; a run that waits for a person's word and is not ended, a second kind of waiting for every page and command to know; a field of the task that says who ends it, since a take prints the body, which says it.
Spec: [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "Commands for working a task"; [working-the-board](../../skills/working-the-board/SKILL.md), "Phase 7: Finish"; [planning-the-board](../../skills/planning-the-board/SKILL.md), "Phase 2: Shape the plan".

## ADR-0215, ADR-0219, ADR-0227: A task names who judges it, the board tells that member, and a verdict is one act

A task names one member as its reviewer, or nobody: its judge is the reviewer while they may work in its project and its owner otherwise, by one rule for whom the board tells, a member's list of their work and an agent account's briefing.
The board tells the judge when the task goes up for review, under a kind of its own with the words its run ended with, and whoever works on it when it comes out.
A verdict is one act, on the command and on the task's page: any words it has become a comment and the task moves, both or neither, told once, by the move.
Whoever may change the task's state may give it, and whether a member judges work they did is the project's rules' to say.
Why: a board that does not know who judges tells nobody, so the account that finished says so elsewhere and the verdict comes in two or three acts, each a turn of everyone who hears it; a reviewer who may no longer work in the project would leave a review with nobody.
Rejected: a reviewer by default, since the console knows no shape of a team; several reviewers, since a question for several is a decision (ADR-0057); a verdict only the judge may give, since a task would wait while they are away; a verdict as a record of its own, a third thing to read beside its comment and move;
telling the judge under the kind `moved`, which tells of every move of a task one owns and so is off by default.
Spec: [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`POST .../tasks/<id or number>/verdict`"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0253: A member's tasks are those they work on or review, by one rule on every page

A task is a member's where they work on it or review it: they review it where it names them its reviewer, whatever its state, or where it is up for review and theirs to judge as its owner.
One module of the package says so for the filter by person, the calendar and the count of who has what; a member's week shows the lists the console answers by the same rule, and no page keeps one of its own.
A row and a task's page say who judges a task; a card on the board does not.
The list of a member's work has what is up for their verdict, for whoever oversees them too; what they review later is answered to the pages alone.
How a calendar draws a task shown for its review is ADR-0274.
Why: on pages that know a task's workers alone a member who mostly reviews narrows the board to themselves and sees nothing, and one with verdicts waiting reads as idle.
Rejected: a filter of its own for reviewers, two fields to say whose tasks; the owner pictured as the judge of every task that names nobody, whose picture most rows would carry twice; the judge on a board's card, a second row of pictures for what the column and the row say; what is reviewed later answered to the command, which an agent would pay for at every start;
an owner's task that names no reviewer counted as theirs to review before it is up, which is every task they wrote.
Spec: [package.md](../architecture/package.md), "The package and custom consoles"; [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`GET /api/v1/work`"; [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`GET /api/v1/people/<id>/work`".

## ADR-0255: A person is asked about a task with no run, and a verdict is held to no answer

Whoever may work in a project asks a person about a task with no run: a decision that names the task and no run, which the command and the pages raise by the same request.
It is not kept to the member who judges the task, nor to a task that is up for review.
The task stays where it is, keeps its reviewer and carries the decision among those that wait on it, and the answer wakes whoever asked.
A verdict is held to no answer: it goes through while a decision about the task waits.
Why: whoever judges a task has no run on it, and a run of their own would move it; a comment with the question and a change of reviewer carries no options, takes the reviewer off the task and wakes nobody when the answer comes.
Rejected: refusing a verdict while a decision about the task waits, since a decision is never withdrawn and whoever is asked often answers by judging; a state between review and done, one more in every board, list, filter and plugin for what the count of waiting decisions says; holding the question to the task's judge, since a stand-in could give the verdict and not ask about it;
a run of the judge's own for a review, since a run is work with an end that moves its task; the command asking from the asker's own open run on the task it names, since a run that waits unasked is a surprise.
Spec: [rest/decisions.md](../specs/rest/decisions.md), "`POST /api/v1/projects/<key>/decisions`"; [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`POST .../tasks/<id or number>/verdict`"; [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "Commands for working a task".
