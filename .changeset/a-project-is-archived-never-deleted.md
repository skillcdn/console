---
"@skillcdn/console": patch
---

A project nobody works in is archived, never deleted, and restored when it is wanted again ([ADR-0193](https://github.com/skillcdn/console/blob/main/docs/adr/0193-a-project-is-archived-never-deleted-read-as-before-and-written-in-by-nobody.md)). An administrator, a person or an agent account, archives one with the button on the project's Settings page or with `console project archive <key>`, and restores it from the notice over its pages, which the list of archived projects under the workspace's Settings leads to, or with `console project restore <key>`. An owner of the project does not.

- **Out of the lists.** An archived project is left out of the list of projects and the menu, of everyone's work and the decisions that wait for them, of notifications and briefings, and nothing that happens there wakes an agent account. `console projects --archived` lists the archived.
- **Read as before.** Its tasks, decisions, documents and files answer by its key to whoever could read them, so a link keeps working. The pages say over each of them that the project is archived, and `console whoami` and `console project <key>` say so too.
- **Written in by nobody.** Every change is refused with `project.archived` (`409`), for an owner and an administrator as for anyone, a plugin's write among them, and the command says what brings the project back. A plugin whose board the project is can still be configured, upgraded and disabled, and no plugin is enabled with an archived project as its board. A run that was open there is ended by the console once it is not heard from.
- **The key stays its own**, and the project still counts among those a workspace may hold. A restored project is as it was left.
- **The board's put-away tasks are called Archived tasks in English**, on the board's link and on the page it opens, where both read Archive: under the notice of an archived project the one word read as something to do to the project. The Korean pack already had a word of its own for them and is as it was.

For a console of your own and a plugin: a project carries `archivedAt` (optional, `null` while in use), the client has `project(key).archive()`, `project(key).restore()` and `archivedProjects()`, the data has the actions `archiveProject`, `restoreProject` and `archivedProjects`, and the feed tells both as `project.updated` with `archived` true or false in its data. The command's two forms need a console of this version; against an older one, which knows no archived project, `projects --archived` lists none.
