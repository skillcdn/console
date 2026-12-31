# The refusals

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.
A code has one status wherever it is answered, and a release keeps the two together ([what a release keeps](../stability.md#the-rest-api)).
Every one is recorded with its status in `surface/refusals.txt` of the app, printed from the table the server answers by (`src/refusals.ts`).
Below are those a project's board, its files and any route answers; those of one part, an agent account's secrets, a team or a plugin, stand on that part's page.

| Status | `code` | When |
|---|---|---|
| 400 | `request.invalid` | A query parameter or the body does not parse; the message names the first field at fault, and `character` which character of a text was not taken and where it stands ([rest.md](../rest.md)). |
| 400 | `project.invalid_address` | The skills address is not one, as the standard spells them. |
| 400 | `project.pack_token_refused` | The deployment does not serve the project's pack to the pack token given, or the project names no pack ([ADR-0028](../../adr/pack.md)). |
| 400 | `project.invalid_icon` | The image for the mark is not a PNG, a JPEG, a GIF or a WebP, by its first bytes. |
| 400 | `file.unreadable_picture` | A file handed in begins as a PNG, a JPEG, a GIF or a WebP and cannot be read to its end: cut short, without its end, or with a part longer than the file or than the frame it lies in. What is written beside its image cannot be taken out, so nothing sent in the request is kept ([ADR-0263](../../adr/documents-and-files.md)). The picture saved again is taken. |
| 400 | `project.pack_connect_refused` | The project names no pack to connect, the pack is on the console's machine, or the deployment refused to begin connecting it, in its own words ([ADR-0036](../../adr/pack.md)). |
| 404 | `project.no_icon` | The project has no image for its mark. |
| 400 | `member.invalid_person` | The person to list is not one of the workspace, or is deactivated. |
| 400 | `listing.unknown_host` | The login to let in names a provider nobody signs in through here. |
| 400 | `task.invalid_worker` | A person named as a worker is not one who may work in the project. |
| 400 | `task.invalid_reviewer` | The member named to judge a task is not one who may work in the project ([ADR-0215](../../adr/runs-and-reviews.md)). |
| 400 | `task.invalid_parent` | The parent is not a task of the project, is the task itself, or would make a loop. |
| 400 | `task.invalid_category` | No category of the workspace has that key. |
| 400 | `task.invalid_goal` | The goal is not one of the project's. |
| 400 | `task.invalid_dates` | The due day is before the start. |
| 400 | `goal.invalid_category` | No category of the workspace has that key. |
| 400 | `goal.invalid_dates` | The target day of the goal is before its start. |
| 400 | `decision.invalid_task` | The decision is about a task that is not one of the project's. |
| 400 | `decision.no_such_option` | The answer names an option the decision does not have. |
| 400 | `decision.invalid_run` | A decision raised from a run that is not the asker's, or is over. |
| 400 | `decision.too_many_files` | The decision carries more files than one may (`MAX_FILES_PER_DECISION`, [ADR-0055](../../adr/decisions-and-notifications.md)). |
| 400 | `decision.too_many_deciders` | More people were named to decide than one decision takes, `MAX_DECIDERS` ([ADR-0057](../../adr/decisions-and-notifications.md)) |
| 400 | `decision.invalid_decider` | A person named to decide may not work in the project ([ADR-0042](../../adr/decisions-and-notifications.md)). |
| 403 | `decision.for_supervisors` | An agent account asked for a cost, and whoever answers it, changes its context or is addressed is not one of [those who answer that](decisions.md#what-costs-money-or-cannot-be-undone): `error.decision`, where there is one, says whom it waits for ([ADR-0374](../../adr/agent-conduct.md)). |
| 403 | `decision.not_yours_to_relay` | `by` says whose answer it is where only the agent account that asked for a cost may ([ADR-0374](../../adr/agent-conduct.md)). |
| 400 | `token.expiry_at_most` | A token that would not expire, or would outlast `TOKEN_DAYS_AT_MOST`, where the organization requires an expiry. |
| 400 | `document.invalid_path` | The path a page is written at is not one: segments of lowercase letters, digits and hyphens, separated by slashes. |
| 400 | `run.too_many_reports`, `run.too_many_artifacts` | The run carries as many as one may (`MAX_REPORTS_PER_RUN`, `MAX_ARTIFACTS_PER_RUN`). |
| 400 | `comment.empty` | The comment says nothing and carries no file. |
| 400 | `comment.too_many`, `comment.too_many_files` | The task carries as many comments as one may (`MAX_COMMENTS_PER_TASK`), or the comment more files than one may (`MAX_FILES_PER_COMMENT`). |
| 401 | `auth.required` | Nobody is signed in, or the session has ended, or the token is nothing. The cookie is taken away when the operator no longer lists the login. |
| 401 | `auth.another_person` | A page of the console said whom it is shown to (`console-person`), and the browser's session is another person's by now ([ADR-0334](../../adr/sign-in.md)). Nothing is answered and nothing was done; the page asks `GET /api/v1/me` who is signed in, and opens anew for them. |
| 403 | `auth.forbidden_origin` | A request that changes something on a session did not come from the console's own pages. |
| 403 | `auth.forbidden` | A member asked for what only an administrator, or only an owner of the project, may do. |
| 403 | `auth.session_required` | A token, or a command's session, asked for what only a person signed in may do: the tokens themselves, the sessions, a member's own and an agent account's, the approval of an agent's connection, which makes one, and letting the Workspace's directory go. |
| 403 | `auth.deactivated` | A token the console knows, for a person deactivated: the token is kept, refused on every route while they are out, `GET /api/v1/me` included, and theirs again when they are taken back in ([ADR-0044](../../adr/sign-in.md)). |
| 403 | `auth.not_admitted` | A token the console knows, for a person no longer let in: what let them in, the domain or the organization, is no longer named. Kept and refused the same way, and theirs again when they are back in. |
| 403 | `connect.agent_account_only` | A person opened or approved the page of a command that asks to be an agent account itself (`as: "self"`, [ADR-0084](../../adr/agent-accounts.md)): the account opens it, and the request waits for it still. |
| 403 | `run.not_yours` | The run is another person's. |
| 404 | `project.not_found` | No project has that key, or it is not the asker's to see: the two are one answer. The key is checked before anything is asked. |
| 404 | `task.not_found`, `decision.not_found`, `goal.not_found`, `token.not_found`, `session.not_found`, `person.not_found`, `run.not_found`, `run.task_not_found`, `member.not_found` | No such id in the project (or in the workspace, for a token, a session, a person); for a token or a session, none of the asker's. An id that is not a UUID is not found either, except a task's number. |
| 404 | `category.not_found` | No category of the workspace has that key; a key that is not one is not found either. |
| 404 | `listing.not_found` | No login let in and not signed in with yet has that id; one somebody signed in with is the person's, and goes with their deactivation. |
| 404 | `file.not_found` | No file handed in, or attached to the page, has that id in the project; a link handed in is not a file. |
| 404 | `document.not_found`, `document.version_not_found` | No page has that path in the project, or the page has no such version. A path that is not one is not found either. |
| 404 | `connect.not_found` | No agent asks to connect under this code or secret: it was never asked, it expired, it made way for others, the person said no, or the token was handed over already. |
| 404 | `not_found` | Nothing at this path. |
| 409 | `project.key_taken` | A project of the workspace has that key already. |
| 409 | `project.archived` | The project is archived ([ADR-0193](../../adr/workspace.md)): it is read as before, and nothing is written in it until an administrator restores it. Answered by every route that changes something of a project, whoever asks, and by an answer to a decision of it. |
| 409 | `member.exists` | The person is listed in the project already. |
| 409 | `member.open_project` | The project is open to the workspace, so everyone of it is a member already; only an owner is listed there ([ADR-0035](../../adr/workspace.md)). |
| 409 | `category.key_taken`, `category.in_use`, `category.too_many` | A category of the workspace has that key already; tasks or goals are sorted into the category, so it stays until they are moved; the workspace has as many categories as one may (`MAX_CATEGORIES`). |
| 409 | `task.not_in_review` | A verdict is given on a task that is not up for review; nothing is written. |
| 409 | `project.too_many`, `task.too_many`, `goal.too_many`, `decision.too_many`, `document.too_many`, `run.too_many` | The workspace holds as many projects as one may (`MAX_PROJECTS_PER_WORKSPACE`); the project as many tasks, goals, decisions or pages (`MAX_TASKS_PER_PROJECT`, `MAX_GOALS_PER_PROJECT`, `MAX_DECISIONS_PER_PROJECT`, `MAX_DOCUMENTS_PER_PROJECT`), those put away counted; the task has been taken as many times as one may (`MAX_RUNS_PER_TASK`). |
| 409 | `project.too_many_bytes` | The files of the project, handed in by runs, put in comments and on decisions and attached to pages, hold as many bytes together as the deployment allows one project (`PROJECT_FILE_BYTES_AT_MOST`, [deploy/README.md](../../../deploy/README.md#a-shared-console)); no bound unless set. Asked before any byte is kept. |
| 409 | `workspace.changed_meanwhile` | A new name for the workspace was sent with the one it had when it was read, and it is called something else by now ([the workspace](workspace.md)): nothing of the change is kept. |
| 409 | `workspace.too_many_people` | The workspace holds as many people as its deployment lets it ([deploy/README.md](../../../deploy/README.md#what-a-workspace-may-hold)), and the request would take one more in: someone taken back in. A sign-in of someone new is refused as any sign-in is. No bound unless set. |
| 409 | `workspace.too_many_agents` | The same of its agent accounts: one more made, made of a member, or taken back in. |
| 409 | `workspace.too_many_bytes` | The files of the workspace hold as many bytes together as the deployment lets it: those of every project, those sent to an agent account with a message, the pictures of transcripts and the files of plugins. Asked before any byte is kept. |
| 409 | `workspace.too_many_plugins` | The workspace has as many plugins on as the deployment lets it, and the request would turn one more on. |
| 503 | `feed.unsettled` | A read of a feed, `GET .../events` or a plugin's `GET .../plugin-events`, by a process of the console that has not seen the feed settle since it began, while a change is still under way ([ADR-0125](../../adr/live-pages.md)): it cannot say where the feed stands, and an empty page would be taken for a feed in which nothing ever happened. `retry-after: 1`; the reader asks again, and never goes on from the beginning in its place. |
| 429 | `feed.too_many` | The person holds as many streams as one may at once (`MAX_STREAMS_PER_PERSON`), of the names of what changed, of an agent account's signals and of a session's transcript together, or the process does for everyone of the workspace (`MAX_STREAMS`); `retry-after` says when to try again. |
| 403 | `picture.refused` | The console fetches no picture from that address: one of its own network, the loopback, a private or a link-local range, or a redirect to one ([ADR-0048](../../adr/documents-and-files.md)). |
| 502 | `picture.unavailable` | The picture could not be fetched from where it is named: the origin answered an error or something that is not a picture, sent more than `MAX_FILE_BYTES`, or could not be reached in time. |
| 409 | `decision.answered` | The decision has an answer already: it is answered once, and stays as it was asked and addressed. |
| 409 | `decision.changed_meanwhile` | The answer names what the decision asked when it was read (`revision`), and it asks something else by now: `error.decision` is the decision as it stands ([ADR-0055](../../adr/decisions-and-notifications.md)). |
| 409 | `decision.plugin_addressed` | The decision is a plugin's, which says itself whom it is for: nobody addresses it anew ([ADR-0096](../../adr/decisions-and-notifications.md)). |
| 409 | `document.conflict` | The page has moved on since the version the write started from (`baseVersion`), or stands at that path where the write started from none (`baseVersion: 0`), or was written there first by another write under way. |
| 409 | `document.archived` | The page is archived: restore it before writing to it or attaching to it. |
| 409 | `document.too_many_versions`, `document.too_many_files` | The page carries as many versions, or files, as one may (`MAX_VERSIONS_PER_DOCUMENT`, `MAX_FILES_PER_DOCUMENT`). |
| 409 | `secret.in_words` | What an agent wrote holds a secret of its own store or a credential, which the message names and never shows; nothing was done with it ([A secret in what an agent writes](agent-secrets.md#a-secret-in-what-an-agent-writes)). |
| 409 | `token.too_many` | The person holds as many live tokens as one may (`MAX_TOKENS_PER_PERSON`). |
| 409 | `connect.approved` | The connection was approved already; the command claims its token. |
| 400 | `workspace.pack_token_refused` | The deployment does not serve the organization's pack to the SkillCDN token given, or the console names no address for the organization's skills. |
| 400 | `workspace.pack_connect_refused` | The console names no address for the organization's skills, the pack is on the console's machine, or the deployment refused to begin connecting, in its words. |
| 429 | `connect.too_many` | Ten connections the person approved wait for their commands to claim them; try again in a few minutes ([ADR-0047](../../adr/sign-in.md)). Beginning a connection is never refused so. |
| 503 | `skills.unavailable` | The SkillCDN deployment could not be reached to try a pack token against; try again later. |
| 409 | `person.last_admin` | The change would leave the board without an administrator in who has signed in ([ADR-0180](../../adr/agent-accounts.md)): `error.waiting` names who is one and never did. |
| 403 | `person.erase_now_forbidden` | The erasure was to begin at once, and the administrator who asks does not operate the deployment this workspace is one of, or asks with a sign-in somebody else made for them ([Erasing a member](erasing-a-member.md)). |
| 409 | `person.of_organization` | The organization the deployment names let the person in, and says whether they are in; an administrator lists their login to keep one who left ([ADR-0022](../../adr/workspace.md)). |
| 409 | `listing.exists` | The login is let in already, or is one an active person signs in as. |
| 409 | `run.over`, `run.task_closed` | The run has ended already; the task is done or dropped. A run open on a task is no refusal: a new run takes it over ([ADR-0020](../../adr/runs-and-reviews.md)). |
| 429 | `request.limited` | More was asked in a short time than the deployment lets a workspace, one member or one address take of a process ([ADR-0366](../../adr/workspaces.md)); `retry-after` says in how many seconds to ask again, and nothing of the request was done. |
| 503 | `request.too_slow` | A read, `GET` alone, took longer than the console lets one take, or waited that long behind others; the message says to ask for less at once or again in a moment. What is asked by page is asked with a smaller `limit` or a shorter stretch of time ([ADR-0233](../../adr/transcript-and-usage.md)). |
| 413 | `request.too_large` | The body is over the limit; for a file handed in or attached, the file is over `MAX_FILE_BYTES`. |
| 426 | `client.outdated`, `client.too_new` | The command named a version outside the range the console takes ([ADR-0025](../../adr/cli.md), [ADR-0038](../../adr/cli.md)): below the floor the console names, or of a line neither the console's own nor next to it. An older runner's open session is still written. The message names both versions and the range, as `console-version` and `console-client-range` do. `console.outdated` is the command's own refusal of an older console, in this form. |
| 403 | `workspace.suspended` | In a deployment that holds several workspaces, the workspace is suspended ([ADR-0361](../../adr/workspaces.md)): it is read as before, and every request that changes something, other than signing out, is refused, as are what would run a plugin's code, the stream a runner reads its signals from and an agent account's reading of a secret of its own; signing in is not, for whoever signed in to it before. Answered before anything of the workspace is asked. |
| 403 | `workspace.closed` | In a deployment that holds several workspaces, whoever runs the console has closed this one ([ADR-0370](../../adr/workspaces.md)): nothing at its address is answered, a read included, until they open it again, and everything in it is kept, sessions and tokens among it. |
| 503 | `workspace.unavailable` | In a deployment that holds several workspaces, the workspace cannot be served for now ([ADR-0361](../../adr/workspaces.md)); `retry-after` says when to try again, and the answer says nothing of why. |
| 503 | `file.store_unavailable` | The bytes of files are kept in a bucket, and it did not answer or refused the console; `retry-after` says when to try again. Nothing was written on the run or the page. |

One of these needs more than its row:

- `project.too_many`, `task.too_many`, `goal.too_many`, `decision.too_many`, `document.too_many`, `run.too_many`: Bounds a runaway script meets and real work does not.
