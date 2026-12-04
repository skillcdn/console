# ADR-0193: A project is archived, never deleted, read as before and written in by nobody

- Status: Accepted
- Date: 2026-12-04
- Builds on [ADR-0008](0008-a-workspace-holds-projects-and-what-a-person-may-see-and-change-is-decided-per-project.md), under which a workspace holds projects, [ADR-0045](0045-a-project-is-made-by-an-administrator.md), under which an administrator makes one, and [ADR-0029](0029-a-task-done-or-dropped-is-put-away-out-of-the-board-and-open-by-its-number.md), which puts a task away and never deletes it. The contract is in [specs/rest.md](../specs/rest.md#post-apiv1projectskeyarchive-and-post-apiv1projectskeyrestore) and [specs/cli.md](../specs/cli.md).

## Context

A workspace kept every project it ever had in front of everyone: one tried for a week, or finished a year ago, stayed in the list of projects, in the menu that switches between them, in everyone's work and in what an agent account is briefed of. Nothing takes a project out: a board is the record of what was decided and done, and a project is not deleted.

The like exists for everything else. A member who is gone is deactivated and kept; a task and a page are archived and restored. A project had no such state.

## Decision

1. **A project is archived, and restored when it is wanted again.** Archiving is a moment kept on the project (`archived_at`), no state of its own: its tasks, runs, decisions, documents, files, members and settings stay as they are, and a restored project is as it was left.
2. **The words are archive and restore**, `console project archive <key>` and `console project restore <key>`, as the command and the pages already say of a task and of a page. An archived page is the nearest like: out of the folders and the search, and not written to. Deactivating is said of a member, who signs in no more, and of a project whose notifications a member turned off; a project is neither.
3. **An administrator archives and restores, and nobody else** (`archivesProjects` in the policy): a person or an agent account that administers ([ADR-0180](0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)), on the project's settings page or through their agent ([ADR-0021](0021-a-token-configures-as-its-person-does.md)). An owner does not: which projects a workspace has is an administrator's to shape, as making one is; an owner says what a project is.
4. **An archived project is out of what is read across projects:** the list of projects and the menu, a member's work and another's read by whoever oversees them, the decisions that wait for someone and their count, the notifications and their count, the briefings of an agent account, and what wakes one: nobody is told of what happens there. `GET /api/v1/projects?archived=true` lists the archived alone, to whoever could see them, and the workspace's settings page lists them, where a restore begins. A notification made before stays kept, and is read again once the project is restored.
5. **Its record is read as before, by its key, by whoever could read it.** Every read under `/api/v1/projects/<key>` answers as it did, so a link to a task, a decision or a page of it keeps working. The project says when it was archived (`archivedAt`), the pages say so over each of them, and `console whoami` says so of a directory bound to it.
6. **Nothing is written in it, by anyone.** A change is answered `409` `project.archived`, for an owner and an administrator as for a member, in words that say what brings the project back. It is refused twice: at the routes of a project, and where the board is told of a change, which every write of a project passes, so a write that comes another way, a plugin's or an answer to a decision, is refused too. The one change an archived project takes is its restoring. What the console does of its own accord, with nobody acting, goes on: a run not heard from is ended ([ADR-0041](0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md)), a task done long ago is put away.
7. **Its key stays its own.** The row stays, so the key is taken as before, for a project and for a team, and the project still counts among those a workspace may hold.
8. **Archiving and restoring are told as a change of the project:** `project.updated` with `fields: ["archived"]` and `archived` true or false, which the feed says in words. No kind of event is added: the kinds are a closed list that a reader of before refuses a new word of ([ADR-0130](0130-the-rest-check-holds-an-answer-to-what-a-console-of-before-sends.md)), and an optional field is read past.

## Consequences

- A run open in a project when it is archived can report no more, and is ended by the console once it is not heard from. An agent bound to the project reads `project.archived` with the line that restores it, and its person or an administrator decides.
- An archived project is never an agent account's work, so an account whose only project is archived has an empty plate and is woken by nothing of it.
- A plugin that keeps its board in a project is refused there while that project is archived, as anyone is; no rule of its own was added.
- The pages take away what an owner changes and the writing of a new task on an archived project. What else a member may try there is refused in the same words; hiding each control is left for when one is found in the way.
- Seeing a project and its being in use are two questions in the policy (`projectVisibleTo`, `projectInUse`): a query across projects asks both, a read by key the first alone. A new listing that forgets the second shows archived work, which the tests of each listing hold.
- **Rejected:**
  - deleting a project: the board is the record, and a key freed would let old links open another project's work;
  - a state among others (`active`, `archived`): there are two, and the moment says since when;
  - an owner archiving their own project: an owner could then take a project of the workspace out of everyone's sight, and nobody but an administrator could find it again;
  - hiding the record while it is archived: what was decided there is asked about later, which is what keeping it is for;
  - leaving it out of the lists and writable still: an agent bound to it would go on working where nobody looks;
  - an event kind of its own: it breaks the contract a command of before reads the feed by;
  - archiving by itself after a time without change: a quiet project is not an unused one, and an administrator knows the difference.
