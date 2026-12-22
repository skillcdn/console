# Spec: the REST API of the board

- Status: **Draft.**
  Version 1 serves the default UI, the `console` command ([cli.md](cli.md)), and a custom console built from `@skillcdn/console`.
  It changes until 1.0; the package's changelog says when.
- The schemas live in `packages/console` (`@skillcdn/console/api`); the handlers in `apps/console/src/http/rest.ts`.
  The integration tests parse every answer with the package's schemas, which is what the pages and the command parse with.

The API is the board as its members see it: the people, the projects, and in each project the tasks, the runs, the decisions, the documents, and everything that happened.
It is the one surface of the console ([ADR-0006](../adr/0006-agents-work-the-board-through-the-rest-api-and-the-command-line-not-an-mcp-server.md)): the pages, the command and a custom console are all its clients.
Every route but `GET /api/v1/me` is for whoever is signed in, or for whoever presents a token a person made; nobody is answered with a refusal, never with less.
The one workspace of the deployment is implied: there is no workspace in any path until a second one exists.
The board is a project's ([ADR-0008](../adr/0008-a-workspace-holds-projects-and-what-a-person-may-see-and-change-is-decided-per-project.md)): what belongs to one is under `/api/v1/projects/<key>`, and a project the asker may not see is not found, whatever is asked under it.

## Conventions

- Base path `/api/v1`; UTF-8 JSON.
  Absent values are `null`, never missing keys.
  Instants are ISO 8601 strings.
- Every answer is `cache-control: no-store`: it is one person's, or it changes.
- A request that changes something (`POST`, `PATCH`, `DELETE`) on a session must carry the session cookie **and** come from the console's own pages: the browser's `origin` header must be `PUBLIC_URL`.
  The cookie is `SameSite=Lax`, so another site's request does not carry it in the first place; the origin is the second fence.
- A token ([`POST /api/v1/tokens`](#get-apiv1tokens-and-post-apiv1tokens)) is presented as `Authorization: Bearer <secret>` on any route, by an agent, a script or a console of a person's own.
  It is then the credential: a cookie beside it is not looked at, and no origin is needed, since nothing attaches a token but whoever holds it.
  A token that is nothing is refused, whatever cookie travels with it.
  What a token does is attributed to its person, and the event names the agent: the token's name, or what the agent called itself on its run.
- The command signed in as the account itself ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md), point 9) holds a session of its own in place of a token, and presents its secret (`cns_a_...`) the same way, as `Authorization: Bearer <secret>`.
  It is the account: what is done with it names no agent beside the member, since the member did it.
  Presented as a token is, it is held to what a token may ask, and whatever is said below of a token's request holds for it; where a rule names "a session", it means a browser's.
  Each kind is read only where it is presented: a command's secret in a cookie is nobody, and so is a browser's token in the header.
- A token configures as its person does ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)):
  every request a session may make, a token may make, within the same roles, except the tokens themselves, the sessions and the approval of a connection, which stay a person's own doing, signed in on the console's own pages; the one thing a token does about the tokens is give itself up (`DELETE /api/v1/me/token`).
- An agent connects without anyone copying a token ([ADR-0011](../adr/0011-an-agent-connects-with-a-short-code-a-person-approves-and-the-token-is-never-shown.md)): [`POST /api/v1/connect`](#connecting-an-agent) is nobody's, the approval is a person's own doing on the console's own pages, and the claim is the command's, with the secret it was given.
- The command names its version on every request, as the product token of its `user-agent` (`skillcdn-console/0.1.18 (cli; node 24.11.0; linux)`), and every answer under `/api` says the console's version (`console-version`) and the range of command versions it takes (`console-client-range`, as npm spells one:
  `>=0.1.18 <0.2.0`) ([ADR-0025](../adr/0025-the-command-names-its-version-on-every-request-and-the-console-holds-it-to-the-range-it-takes.md)).
  Before 1.0 the range is the console's line, every patch of its major.minor, from the floor the console names where a release raised one:
  the oldest command whose requests and answers still fit it, raised only by a release that changed what passes between them ([ADR-0038](../adr/0038-the-command-and-the-console-go-together-within-a-line-and-a-release-that-changes-what-passes-between-them-raises-the-floors.md)); from 1.0, the console's major and a minor within one, either way.
  A command outside the range is refused with `426` before anything else is asked of its request, `client.outdated` or `client.too_new`, the message naming both versions and the range.
  The command holds the console to a floor of its own the same way, and refuses a console below it itself, as `console.outdated`, in this same form.
  A request that names no command, a browser's, a script's, is held to nothing.
- Request bodies are JSON, at most 256 KiB, and parsed once with the package's input schema.
  Text is trimmed where it is a line, bounded everywhere (`MAX_TITLE_LENGTH` and the rest of `@skillcdn/console/api`), and refused when it carries control or invisible characters.
  Links are `https` URLs only.
- Errors have `{ "error": { "code": "...", "message": "..." } }`.
  The code is stable; the message is in English, for whoever reads the API by hand or through the command.
  The pages never show it: they read the code in the language pack, `errors`, and a test holds every code the server can answer to having words in every pack, so that a person meets a failure in their own language ([ADR-0012](../adr/0012-the-pages-speak-the-persons-language-from-packs-that-ship-with-the-package.md)).
- The plugins' routes, under `/api/v1/plugins`, are in [plugins.md](plugins.md) with their refusals; every event carries `plugin`, the key of the plugin that caused it, or `null` for the console's own doing.

| Status | `code` | When |
|---|---|---|
| 400 | `request.invalid` | A query parameter or the body does not parse; the message names the first field at fault. |
| 400 | `project.invalid_address` | The skills address is not one, as the standard spells them. |
| 400 | `project.pack_token_refused` | The deployment does not serve the project's pack to the pack token given, or the project names no pack ([ADR-0028](../adr/0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md)). |
| 400 | `project.invalid_icon` | The image for the mark is not a PNG, a JPEG, a GIF or a WebP, by its first bytes. |
| 400 | `file.unreadable_picture` | A file handed in begins as a PNG, a JPEG, a GIF or a WebP and cannot be read to its end: cut short, without its end, or with a part longer than the file or than the frame it lies in. What is written beside its image cannot be taken out, so nothing sent in the request is kept ([ADR-0263](../adr/0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md)). The picture saved again is taken. |
| 400 | `project.pack_connect_refused` | The project names no pack to connect, the pack is on the console's machine, or the deployment refused to begin connecting it, in its own words ([ADR-0036](../adr/0036-a-private-pack-is-connected-with-a-code-a-person-approves-from-the-projects-settings.md)). |
| 409 | `project.pack_connect_unsupported` | The console reaches no deployment it could connect a pack at, or keeps no secret to seal a token with. |
| 404 | `project.no_icon` | The project has no image for its mark. |
| 400 | `member.invalid_person` | The person to list is not one of the workspace, or is deactivated. |
| 400 | `listing.unknown_host` | The login to let in names a provider nobody signs in through here. |
| 400 | `task.invalid_worker` | A person named as a worker is not one who may work in the project. |
| 400 | `task.invalid_reviewer` | The member named to judge a task is not one who may work in the project ([ADR-0215](../adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md)). |
| 400 | `task.invalid_parent` | The parent is not a task of the project, is the task itself, or would make a loop. |
| 400 | `task.invalid_category` | No category of the workspace has that key. |
| 400 | `task.invalid_goal` | The goal is not one of the project's. |
| 400 | `task.invalid_dates` | The due day is before the start. |
| 400 | `goal.invalid_category` | No category of the workspace has that key. |
| 400 | `goal.invalid_dates` | The target day of the goal is before its start. |
| 400 | `decision.invalid_task` | The decision is about a task that is not one of the project's. |
| 400 | `decision.no_such_option` | The answer names an option the decision does not have. |
| 400 | `decision.invalid_run` | A decision raised from a run that is not the asker's, or is over. |
| 400 | `decision.too_many_files` | The decision carries more files than one may (`MAX_FILES_PER_DECISION`, [ADR-0055](../adr/0055-a-decision-carries-the-files-put-on-it-when-it-is-raised.md)). |
| 400 | `decision.too_many_deciders` | More people were named to decide than one decision takes, `MAX_DECIDERS` ([ADR-0057](../adr/0057-a-decision-may-be-addressed-to-several-people-and-the-first-answer-ends-it.md)) |
| 400 | `decision.invalid_decider` | A person named to decide may not work in the project ([ADR-0042](../adr/0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md)). |
| 400 | `token.expiry_at_most` | A token that would not expire, or would outlast `TOKEN_DAYS_AT_MOST`, where the organization requires an expiry. |
| 400 | `document.invalid_path` | The path a page is written at is not one: segments of lowercase letters, digits and hyphens, separated by slashes. |
| 400 | `run.too_many_reports`, `run.too_many_artifacts` | The run carries as many as one may (`MAX_REPORTS_PER_RUN`, `MAX_ARTIFACTS_PER_RUN`). |
| 400 | `comment.too_many`, `comment.too_many_files` | The task carries as many comments as one may (`MAX_COMMENTS_PER_TASK`), or the comment more files than one may (`MAX_FILES_PER_COMMENT`). |
| 401 | `auth.required` | Nobody is signed in, or the session has ended, or the token is nothing. The cookie is taken away when the operator no longer lists the login. |
| 403 | `auth.forbidden_origin` | A request that changes something on a session did not come from the console's own pages. |
| 403 | `auth.forbidden` | A member asked for what only an administrator, or only an owner of the project, may do. |
| 403 | `auth.session_required` | A token asked for what only a person signed in may do: the tokens themselves, the sessions, and the approval of an agent's connection, which makes one. |
| 403 | `auth.deactivated` | A token the console knows, for a person deactivated: the token is kept, refused on every route while they are out, `GET /api/v1/me` included, and theirs again when they are taken back in ([ADR-0044](../adr/0044-a-token-of-a-person-who-is-out-is-kept-and-refused-with-the-reason-until-they-are-back-in.md)). |
| 403 | `auth.not_admitted` | A token the console knows, for a person no longer let in: what let them in, the domain or the organization, is no longer named. Kept and refused the same way, and theirs again when they are back in. |
| 403 | `run.not_yours` | The run is another person's. |
| 404 | `project.not_found` | No project has that key, or it is not the asker's to see: the two are one answer. The key is checked before anything is asked. |
| 404 | `task.not_found`, `decision.not_found`, `goal.not_found`, `token.not_found`, `session.not_found`, `person.not_found`, `run.not_found`, `run.task_not_found`, `member.not_found` | No such id in the project (or in the workspace, for a token, a session, a person); for a token or a session, none of the asker's. An id that is not a UUID is not found either, except a task's number. |
| 404 | `category.not_found` | No category of the workspace has that key; a key that is not one is not found either. |
| 404 | `listing.not_found` | No login let in and not signed in with yet has that id; one somebody signed in with is the person's, and goes with their deactivation. |
| 404 | `file.not_found` | No file handed in, or attached to the page, has that id in the project; a link handed in is not a file. |
| 404 | `document.not_found`, `document.version_not_found` | No page has that path in the project, or the page has no such version. A path that is not one is not found either. |
| 404 | `connect.not_found` | No agent asks to connect under this code or secret: it was never asked, it expired, the person said no, or the token was handed over already. |
| 404 | `not_found` | Nothing at this path. |
| 409 | `project.key_taken` | A project of the workspace has that key already. |
| 409 | `project.archived` | The project is archived ([ADR-0193](../adr/0193-a-project-is-archived-never-deleted-read-as-before-and-written-in-by-nobody.md)): it is read as before, and nothing is written in it until an administrator restores it. Answered by every route that changes something of a project, whoever asks, and by an answer to a decision of it. |
| 409 | `member.exists` | The person is listed in the project already. |
| 409 | `member.open_project` | The project is open to the workspace, so everyone of it is a member already; only an owner is listed there ([ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)). |
| 409 | `category.key_taken`, `category.in_use`, `category.too_many` | A category of the workspace has that key already; tasks or goals are sorted into the category, so it stays until they are moved; the workspace has as many categories as one may (`MAX_CATEGORIES`). |
| 409 | `task.not_in_review` | A verdict is given on a task that is not up for review; nothing is written. |
| 409 | `project.too_many`, `task.too_many`, `goal.too_many`, `decision.too_many`, `document.too_many`, `run.too_many` | The workspace holds as many projects as one may (`MAX_PROJECTS_PER_WORKSPACE`); the project as many tasks, goals, decisions or pages (`MAX_TASKS_PER_PROJECT`, `MAX_GOALS_PER_PROJECT`, `MAX_DECISIONS_PER_PROJECT`, `MAX_DOCUMENTS_PER_PROJECT`), those put away counted; the task has been taken as many times as one may (`MAX_RUNS_PER_TASK`). Bounds a runaway script meets and real work does not. |
| 409 | `project.too_many_bytes` | The files of the project, handed in by runs, put in comments and on decisions and attached to pages, hold as many bytes together as the deployment allows one project (`PROJECT_FILE_BYTES_AT_MOST`, [deploy/README.md](../../deploy/README.md#a-shared-console)); no bound unless set. Asked before any byte is kept. |
| 503 | `feed.unsettled` | A read of a feed, `GET .../events` or a plugin's `GET .../plugin-events`, by a process of the console that has not seen the feed settle since it began, while a change is still under way ([ADR-0125](../adr/0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md)): it cannot say where the feed stands, and an empty page would be taken for a feed in which nothing ever happened. `retry-after: 1`; the reader asks again, and never goes on from the beginning in its place. |
| 429 | `feed.too_many` | The person holds as many streams as one may at once (`MAX_STREAMS_PER_PERSON`), of the feed, of an agent account's signals and of a session's transcript together, or the process does for everyone (`MAX_STREAMS`); `retry-after` says when to try again. |
| 403 | `picture.refused` | The console fetches no picture from that address: one of its own network, the loopback, a private or a link-local range, or a redirect to one ([ADR-0048](../adr/0048-a-picture-from-elsewhere-is-read-through-the-console-from-a-public-address-and-kept-a-while.md)). |
| 502 | `picture.unavailable` | The picture could not be fetched from where it is named: the origin answered an error or something that is not a picture, sent more than `MAX_FILE_BYTES`, or could not be reached in time. |
| 409 | `decision.answered` | The decision has an answer already: it is answered once, and stays as it was addressed. |
| 409 | `decision.plugin_addressed` | The decision is a plugin's, which says itself whom it is for: nobody addresses it anew ([ADR-0096](../adr/0096-a-decision-that-waits-may-be-addressed-anew-by-whoever-may-answer-it.md)). |
| 409 | `document.conflict` | The page has moved on since the version the write started from (`baseVersion`), or was written at that path by someone else first. |
| 409 | `document.archived` | The page is archived: restore it before writing to it or attaching to it. |
| 409 | `document.too_many_versions`, `document.too_many_files` | The page carries as many versions, or files, as one may (`MAX_VERSIONS_PER_DOCUMENT`, `MAX_FILES_PER_DOCUMENT`). |
| 409 | `token.too_many` | The person holds as many live tokens as one may (`MAX_TOKENS_PER_PERSON`). |
| 409 | `connect.approved` | The connection was approved already; the command claims its token. |
| 400 | `workspace.pack_token_refused` | The deployment does not serve the organization's pack to the SkillCDN token given, or the console names no address for the organization's skills. |
| 400 | `workspace.pack_connect_refused` | The console names no address for the organization's skills, the pack is on the console's machine, or the deployment refused to begin connecting, in its words. |
| 409 | `project.pack_token_unsupported` | The console keeps no secret to seal a pack token with: nobody signs in here (`AUTH_SECRET`). |
| 429 | `connect.too_many` | As many agents ask to connect as the console holds at once; try again in a few minutes. |
| 409 | `workspace.pack_token_unsupported` | The console keeps no secret to seal a SkillCDN token with: nobody signs in here (`AUTH_SECRET`). |
| 409 | `workspace.pack_connect_unsupported` | The console reaches no deployment it could connect the organization's pack at, or keeps no secret to seal with. |
| 503 | `skills.unavailable` | The SkillCDN deployment could not be reached to try a pack token against; try again later. |
| 409 | `person.last_admin` | The change would leave the board without an administrator in who is a person ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)). |
| 409 | `person.of_organization` | The organization let the person in, and says whether they are in; an administrator lists their login to keep one who left ([ADR-0022](../adr/0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md)). |
| 409 | `listing.exists` | The login is let in already, or is one an active person signs in as. |
| 409 | `run.over`, `run.task_closed` | The run has ended already; the task is done or dropped. A run open on a task is no refusal: a new run takes it over ([ADR-0020](../adr/0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md)). |
| 413 | `request.too_large` | The body is over the limit; for a file handed in or attached, the file is over `MAX_FILE_BYTES`. |
| 426 | `client.outdated`, `client.too_new` | The command named a version outside the range the console takes ([ADR-0025](../adr/0025-the-command-names-its-version-on-every-request-and-the-console-holds-it-to-the-range-it-takes.md), [ADR-0038](../adr/0038-the-command-and-the-console-go-together-within-a-line-and-a-release-that-changes-what-passes-between-them-raises-the-floors.md)): below the floor the console names, of an older line, or of a line it does not take yet. The message names both versions and the range; `console-version` and `console-client-range` say them too. `console.outdated` is the command's own refusal of a console older than it works with, in this form. |
| 503 | `file.store_unavailable` | The bytes of files are kept in a bucket, and it did not answer or refused the console; `retry-after` says when to try again. Nothing was written on the run or the page. |

## The workspace

### `GET /api/v1/me`

`{ "workspace": { "name", "tokenDaysAtMost", "skills": { "source", "address", "packToken", "keeperId", "roundAt" }, "peopleVisibility", "weekStart", "timeZone", "language" },
"person": ... | null, "agent": "..." | null, "session": { "kind", "name" } | null, "language": "..." | null, "signIn": [{ "key", "label", "admits": { "organization", "domains" } }, ...], "console": { "version", "clientRange" }, "decisions": { "waiting" } | null, "notifications": { "unread" } | null }`:
what the board is called, the most days a token may be good for here (or `null` where a person chooses), where the organization's skills come from (`source`, the origin of the SkillCDN deployment they are read through, and `address`, the organization's, canonical, which a project without one of its own reads, or `null`;
and `packToken`, when the SkillCDN token the organization's pack is read with was set, `{ setAt }`, or `null`;
`keeperId`, the id of the member who keeps the organization's skills, or `null` for nobody, left out for a member who may not see them, as the notes name them, and `roundAt`, the hour of their round as `HH:MM`, or `null` for none, [ADR-0178](../adr/0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md), both read as optional,
for a console from before them), who sees whom on the People page (`peopleVisibility`: `everyone`, or `shared_projects`, where a member sees only the people they share a project with and an administrator everyone; [ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md);
read as optional, for a console from before the setting), the day the calendars begin a week on and this week is counted by (`weekStart`: `auto`, as the language of the pages has it, or `monday`, `sunday`; [ADR-0039](../adr/0039-this-week-is-the-plans-unit-and-the-week-begins-as-the-workspace-says.md)) and the workspace's time zone (`timeZone`:
an IANA name, in which the command prints moments, or `null` for none; `language`: the workspace's language, the tag of one the console speaks, for whoever has none of their own, the pages after the browser's languages and the plugins' calls ([ADR-0081](../adr/0081-a-workspace-has-a-language-for-whoever-has-none-of-their-own.md)), or `null` for none, English then;
both optional the same way), who the session cookie or the token says is asking (`id`, `login`, `name` or `null`, `avatar` or `null`, `role`), with what (`agent`: the name of the token when a token asks, as its person called it, so that a console of a person's own knows it holds one and offers nothing a token cannot do; `null` on a session), the language the person reads in (`language`, a tag:
the one they chose, else the one the pages first saw them in, [ADR-0065](../adr/0065-a-plugin-writes-one-text-and-a-persons-language-is-kept-from-the-first-time-the-pages-see-them.md); `null` until then), their own arrangement of the front page's widgets (`home`, [ADR-0059](../adr/0059-a-person-arranges-the-front-pages-widgets-from-the-sizes-each-comes-in.md):
`[{ plugin, widget, size, place? }]` in order, or `null` for the manifests'; answered from 0.4.4 and read as optional), and the identity providers people sign in through (`gh`, `google`, each with the label of its button and, in `admits`, who gets in through it:
the organization at the git host whose members are in, or `null`, and the Workspace domains whose accounts are, which a sign-in page says under the button; answered from 0.4.1 and read as optional), none where nobody can;
and the console's own version with the range of command versions it takes (`console`, [ADR-0025](../adr/0025-the-command-names-its-version-on-every-request-and-the-console-holds-it-to-the-range-it-takes.md)), for a console built on the package to compare itself with;
and how many decisions wait for the person's answer across the projects they may see (`decisions.waiting`, [ADR-0042](../adr/0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md); `null` for nobody;
answered from 0.4.3 and read as optional), which the pages say beside My decisions and keep current with the list on that page, as they keep everything they show ([architecture/package.md](../architecture/package.md), ADR-0304).
Nobody is an answer, not an error; the pages ask this once to decide what to show, and the command once, at `login`, to see that the console knows the token.
Nobody is told what the sign-in page shows and no more: of the workspace its `name` and its `language`, with `tokenDaysAtMost` as `null` and `skills` as `{ "source": "", "address": null }`, the two keys every answer has, saying nothing;
its short name, its domain, its services, who sees whom, the week's first day, the time zone and where the skills are read are its members' to read, and are left out; then the ways in and the console's version.
A token the console knows whose person is out is refused here as on every route, `auth.deactivated` or `auth.not_admitted`, so that the agent learns why ([ADR-0044](../adr/0044-a-token-of-a-person-who-is-out-is-kept-and-refused-with-the-reason-until-they-are-back-in.md)).

### `GET /api/v1/people?login=`

`{ "items": [person, ...], "listed": [listing, ...] }`: the people the asker may see, those in first and by login, and the logins an administrator let in that nobody has signed in with yet ([ADR-0022](../adr/0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md)).
Who sees whom is the workspace's setting, decided by the one policy of the server on every request ([ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)): with `everyone`, everyone who has signed in;
with `shared_projects`, a member sees the active people who are in a project they are in, themselves, the administrators, and their own reporting line, whom they report to and whoever is below them, whatever the projects say ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md)), while an administrator sees everyone whatever the setting;
a project open to the workspace has everyone in it, so a member of one sees everyone.
The logins let in (`listed`) and the organization's reading (`organization`) go only to whom the policy shows everyone, `[]` and `null` otherwise.
With `login`, one person by their exact login, compared without regard to case, or one agent account by its handle, written with its `@` (`?login=@mira`, [ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md)), or none:
whom the asker sees, and, for an owner of a project, anyone active of the workspace, so that an owner lists someone the list does not show, learning that the login is one of the workspace and nothing more; `listed` is `[]` and `organization` `null` then; an empty or overlong login is `request.invalid`.
A person carries their `role` in the workspace (`admin`, who configures it, or `member`, who works in the projects they are in), their `status` (`active`, or `deactivated`: kept with everything they did, refused on every request, and offered to no picker), their `source` (what let them in at their last sign-in: `organization`, the git host's organization the deployment names;
`domain`, the Workspace domain it names; or `listed`, an administrator's listing), `deactivatedAt` (or `null`) and `managerId`, the id of the person they report to, the reporting line of the directory an administrator keeps, or `null` for nobody (answered from 0.4.4 and read as optional):
what a plugin that reads people takes as the default where it needs someone's manager, the approver of their leave, say, in place of a line of its own.
A person also carries `language`, the language they read in: the one they chose, else the one the pages first saw them in, or `null` until then (answered from 0.4.4 and read as optional): what a plugin or an agent writes for them in ([ADR-0065](../adr/0065-a-plugin-writes-one-text-and-a-persons-language-is-kept-from-the-first-time-the-pages-see-them.md)).
To an administrator, and to each person for themselves, a person carries `email`, their work email, lowercase, or `null` until known ([ADR-0069](../adr/0069-the-directory-keeps-a-work-email-read-by-an-administrator-the-person-and-a-plugin-allowed-to.md)):
the address they sign in with at Google, kept at every sign-in, else what an administrator wrote; everyone else reads a person without it, here and wherever a person is named (answered from 0.4.5 and read as optional).
A listing carries its `id`, the `host` (`gh`, `google`), the `login` as the administrator spelled it, and `createdAt`.
`organization` is the organization at the git host whose members are in, where the deployment names one (`host`, `name`, and `syncedAt`, when the worker last read it whole, or `null` until it has), or `null`.
What a picker of workers and of members is made of, the active people.
A token reads it as its person does: what the command's `--worker`, `member` and `person` take a login from, through `login`.

### `PATCH /api/v1/people/<id>`

Takes `role`, `status`, `managerId`, `email`, `title`, one or more, and answers the person, with their `email`.
For an administrator, signed in or through their agent's token ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)).
`title` says what the member does, in a line up to `MAX_PERSON_TITLE_LENGTH`, or `null` for none ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md)): every member's, a person's as an agent account's;
a patch that names a title alone is taken from a supervisor of an agent account too, an administrator or whoever is above it in the reporting line, who is answered the person without an `email`.
It writes `person.updated` with `login`, `fields: ["title"]`, and the `handle` of an agent account.
The board keeps at least one administrator in who is a person, whoever else administers (`person.last_admin`, [ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)):
the role of the last active person who administers is not taken away, and they are not taken out; where no person administers any more, the last administrator of any kind stays.
A change of role writes `person.role_changed` with `login` and `role`.
`managerId` names whom the person reports to: another active person of the workspace who does not report to them, directly or through others, so that the line never loops, or `null` for nobody (`person.invalid_manager` otherwise);
it writes `person.manager_changed` with `login` and `manager`, the manager's login or `null`, which reaches the hooks of a plugin that reads the directory as every people event does ([specs/plugins.md](plugins.md#capabilities)).
`email` writes the person's work email, lowercase and one per workspace (`person.email_taken`), or `null` for none ([ADR-0069](../adr/0069-the-directory-keeps-a-work-email-read-by-an-administrator-the-person-and-a-plugin-allowed-to.md));
it writes `person.email_changed` with `login` and `set`, whether an address is set now, and never the address, so that the feed tells nobody what only an administrator, the person and a plugin with `people:read:email` read.
A person who signs in at Google has theirs from the sign-in, written again at each:
the address Google vouches for is theirs over an administrator's word, and whoever else of the workspace held it gives it up, their `email` becoming `null`, whether an administrator wrote it on them or they are the person of an account Google has since made again under another id, so that the sign-in never fails on it.
Each address a sign-in changes, the other person's and the signing-in person's own, writes `person.email_changed` the same way, by nobody; a person's first sign-in writes `person.joined` alone.
`status: "deactivated"` takes the person out: refused on every request from the next one, their agents' tokens with them, listed nowhere and offered to no picker, kept with everything they did; the listing they came in on goes with it, so that signing in again admits nobody.
`status: "active"` takes them back in, and lists them again where a listing let them in.
Each writes `person.deactivated` or `person.reactivated` with `login`; what is already so writes nothing.
A person the organization let in is neither (`person.of_organization`): the organization says, on the schedule the worker reads it on.

### `POST /api/v1/listings` and `DELETE /api/v1/listings/<id>`

Who may sign in, by login ([ADR-0022](../adr/0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md)): for an administrator, signed in or through their agent's token.
`POST` takes `host` (one the deployment signs people in through; `listing.unknown_host` otherwise) and `login` (a login at the git host, or an address at Google, as the host spells one; trimmed, compared without regard to case), answers `201` with the listing, and writes `person.listed` with `login`.
Whoever signs in with that account at that host is a person from then on, and the listing is theirs: bound to the account, so that a rename changes nothing and no other account can take the login.
A login listed already, or one an active person signs in as, is `listing.exists`; a deactivated person's login may be listed, and they are back in, as listed, when they next sign in.
`DELETE` takes a listing away that nobody has signed in with yet, answers `204` and writes `person.unlisted`; one somebody signed in with is `listing.not_found`, since it goes with the person's deactivation.

### `GET /api/v1/teams`

`{ "items": [team, ...] }`: the teams of the workspace ([ADR-0073](../adr/0073-a-team-is-a-name-and-its-members-a-unit-to-call-people-by-and-to-grant-a-plugins-role-to.md)), by name, each `{ "id", "key", "name", "memberIds", "createdAt" }`, `memberIds` being the members the asker may see, under the same policy as the people.
A team is a key, a name and its members, a person in any number of them: a unit to call people by, and to grant a plugin's role to; no head, no team above a team.
The key ([ADR-0074](../adr/0074-a-team-is-called-by-a-key-that-never-changes-one-name-among-the-projects-keys.md)) is what the team is called by, in these paths, in a grant and to a plugin: a project key's shape (lowercase letters, digits and hyphens, at most `MAX_TEAM_KEY_LENGTH`, not `new`), one among the teams' keys and the projects' keys of the workspace, and it never changes.
The people listing names each person's teams by key, as `teams`.

### `POST /api/v1/teams`, `PATCH /api/v1/teams/<key>`, `DELETE /api/v1/teams/<key>`, `POST /api/v1/teams/<key>/members` and `DELETE /api/v1/teams/<key>/members/<person id>`

For an administrator, signed in or through their agent's token.
`POST` takes `{ "key", "name" }`: the key one that no team and no project of the workspace has (`team.key_taken`; a project is likewise refused a team's key, `project.key_taken`), the name one per workspace without regard to case (`team.name_taken`), up to `MAX_TEAMS` of them (`team.too_many`), and answers the team with `201`;
`PATCH` takes `{ "name" }` and renames it, the key staying; `DELETE` removes it with its memberships and the plugin roles granted to it, and answers `204`.
`POST .../members` takes `{ "personId" }`, an active person of the workspace (`team.invalid_member`), and answers the team; `DELETE .../members/<person id>` takes them out (`team.not_a_member` where they were not in) and answers the team.
Each writes an event of the workspace's own, with the team's `key` beside its name in `team`: `team.created`, `team.renamed` (`team` the name now, `name` the name before), `team.removed`, `team.member_added` and `team.member_removed` (with `login`).
A path whose key no team has is `team.not_found`.


### `GET /api/v1/projects`

`{ "items": [project, ...] }`: the projects the asker may see, by name.
A project carries its `key` (what paths and the command say; lowercase letters, digits and hyphens; immutable), `name`, `description`, `visibility` (`workspace`: everyone of the workspace is a member; `private`:
only those listed), `skillsAddress` (canonical, or `null` for the organization's), `packToken` (`{ setAt }` while the project holds a token for a private pack, never the token itself, or `null`, [ADR-0028](../adr/0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md)), its mark, `color` (one of `COLOR_NAMES`,
or `null`) and `symbol` (up to `MAX_PROJECT_SYMBOL_LENGTH` characters with no whitespace, or `null`; where either is `null` the pages choose one from the key and the name, `projectColorOf` and `projectSymbolOf`, so that projects are told apart either way), `glyph` (the name of an icon of the console's pack, shown on the colour in the symbol's place, or `null`;
left out by a console older than it, and a name the reader's pack lacks is read as none: `projectGlyphOf`; [ADR-0142](../adr/0142-the-console-has-one-icon-pack-drawn-on-one-grid-and-used-by-name.md)), `icon` (the project's own image for its mark, shown in place of the symbol and of the icon: its `sha256` and its `contentType`, one of `PROJECT_ICON_TYPES`;
or `null`), `role` (what the asker is in it: `owner`, who configures it, or `member`, who works in it), `openDecisions` (the decisions waiting in it) and `openRuns` (the runs open in it:
begun and not ended, which says nothing of whether an agent is still at them, [ADR-0020](../adr/0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md)), `createdAt` and `updatedAt`.
A workspace administrator sees every project, as its owner; a member sees those open to the workspace, as a member, and those they are listed in, as what they are listed.

Those in use.
With `?archived=true`, the archived ones the asker may see, alone ([ADR-0193](../adr/0193-a-project-is-archived-never-deleted-read-as-before-and-written-in-by-nobody.md)); anything but `true` or `false` there is `request.invalid`.
A project carries `archivedAt`, when it was archived, or `null` while it is in use; answered from 0.6.5 and read as optional, so that a console older than the archive, which ignores the question and answers every project, names none archived.

### `POST /api/v1/projects`

Takes `key` and `name`, and optionally `description`, `visibility` (default `private`), `skillsAddress` (checked as the standard spells one, kept canonical; `project.invalid_address`), `color`, `symbol` and `glyph` (a name of the console's own pack, `ICON_NAMES`, and nothing else: `request.invalid`).
For an administrator, signed in or through their agent with their token ([ADR-0045](../adr/0045-a-project-is-made-by-an-administrator.md)); they become the project's owner, and list another as owner from there.
A member is refused with `auth.forbidden`.
Answers `201` with the project and writes a `project.created` event in it, with `key` and `name`.
A key taken is `project.key_taken`.

### `GET /api/v1/events?after=&limit=`

The workspace's own events, the ones about no project:
who joined (`person.joined`), who was made what (`person.role_changed`), who was let in, taken off the list, taken out and taken back in (`person.listed`, `person.unlisted`, `person.deactivated`, `person.reactivated`, each with the `login`), whom someone reports to now (`person.manager_changed`, with the `login` and the `manager`'s login, or `null`), what changed of a member,
a title or what an agent account is (`person.updated`, with the `login`, the `fields` and an agent account's `handle`), which account at a messenger a plugin said is a member's, or is no longer (`person.updated` too, its `fields` being `account`, with the `login`, the `messenger`, the `workspace` and the `account` by the messenger's ids, `set` for whether the account is theirs now,
and the plugin that said it as the event's `plugin`;
[ADR-0164](../adr/0164-a-plugin-says-which-account-at-a-messenger-is-a-members-and-a-wake-says-by-it-whether-a-supervisor-wrote.md)), what became of the categories (`category.created`, `category.updated`, `category.removed`, each with the `key` and the `name`), which of the workspace's settings an administrator changed (`workspace.updated`, with `fields`),
and how a directory of who is in is read (`workspace.directory_changed`, with the `host`, `directory` one of `unconnected`, `connected`, `failing` and `read`, and the reason of a failure as `detail`; by the administrator who connected or let it go, by nobody otherwise; [ADR-0243](../adr/0243-a-reading-of-who-is-in-that-fails-for-hours-is-told-to-the-administrators.md)).
The same shape and parameters as a project's feed below, without the filters.
They say who is in, so they go to whom the policy shows everyone ([ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)): `auth.forbidden` for a member while the people are narrowed to those they share a project with.

### `PATCH /api/v1/me`

Keeps the language the person reads in ([ADR-0012](../adr/0012-the-pages-speak-the-persons-language-from-packs-that-ship-with-the-package.md), [ADR-0065](../adr/0065-a-plugin-writes-one-text-and-a-persons-language-is-kept-from-the-first-time-the-pages-see-them.md)):
`{ "language": "ko" }`, a language tag as a browser sends one, sent by the menu of the pages and by the pages themselves the first time they see a person who has none, where the browser asks for a language they speak; `null` leaves none, which the pages fill again; and their front page ([ADR-0061](../adr/0061-the-front-page-is-one-grid-of-tiles-a-person-arranges-by-hand.md)):
`{ "home": { "hidden": [<tile>, ...], "layouts": { "8": [{ "tile", "x", "y", "size" }, ...], ... } } }`, the tiles taken off and what they arranged at each width of 12, 8, 6 or 4 columns, up to `MAX_HOME_TILES` in each, a tile being `project:<id>` or `widget:<plugin>:<widget>`, `x` from 0 to 11, `size` one of `icon`, `small`, `medium`, `large`, `wide`, `full`, or `null` for nothing kept;
either or both, `request.invalid` with neither.
Answers what `GET` answers.
From the console's own pages, or with a token: a console of a person's own keeps the choice on the person too.

### `PATCH /api/v1/workspace`

The workspace's settings, which an administrator keeps on the Settings page ([ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)), from the console's own pages or through their agent's token ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)):
`{ "peopleVisibility": "everyone" | "shared_projects", "weekStart": "auto" | "monday" | "sunday", "timeZone": "Asia/Seoul" | null, "language": "en" | "ko" | null }`, which of the settings to change, at least one, a time zone being a name the console knows and a language one it speaks (`request.invalid` otherwise, as for a patch that names nothing);
answers the `workspace` as `GET /api/v1/me` describes it, and writes `workspace.updated` with the `fields` that changed; what is already so writes nothing.
`auth.forbidden` for a member.
The setting holds from the next request on, for everyone: nothing of it is kept in memory.

The same route keeps what the workspace's agents work with ([ADR-0089](../adr/0089-a-workspace-names-the-services-its-agents-work-with.md)): `handle`, the organization's short name, spelled as an agent account's handle is (`acme`);
`domain`, its mail and web domain in small letters (`acme.example`); `null` takes either away; and `services`, by role, `identity`, `git` and `messenger`, each `{ "kind", ...parameters }` or `null` to take it away, a role left out staying as it is.
A kind the package knows takes its own parameters and is named for a role it may have: `github` for `identity` or `git`, with `organization` and `account`; `gitlab` for `git`, with `group` (a group as the host nests them, `acme/platform`), `host` (the domain of one an organization runs itself;
`gitlab.com` where it names none), `form` (`user`, a person's account, which is the one where it names none, or `service`, the account the host has for a machine, which signs in at no page and holds a token alone) and `account`; `google-workspace` for `identity`, with `account`; `slack` for `messenger`, with `workspace`.
`account` is the template an agent's name there is put together from, of letters, digits, `.`, `_`, `-`, `@` and the places `{workspace}`, `{agent}` and `{domain}`; left out, the kind's own (`{agent}@{domain}` at a service of mailboxes, `{workspace}-{agent}` at a git host).
Any other kind is kept as it came, with up to `MAX_SERVICE_PARAMETERS` parameters, each a word and a line of up to `MAX_SERVICE_VALUE_LENGTH`; no secret belongs among them.
A service that does not read is `request.invalid`, and the message says which and why (`services.git: takes no org.`), naming a parameter at most.
The service named for `identity` is one the deployment signs people in through, since an agent account signs in to the console with it (`workspace.identity_unavailable`).
The workspace answers them, `handle` and `domain` `null` for none and `services` with the roles that are named, on `GET /api/v1/me` for every member, and leaves the three out for nobody signed in, who is told the board's name, its language and the ways in and not what its accounts are named from; `workspace.updated` says which changed, a service by its role (`services.git`).
The console derives nothing from them by itself: whoever makes an agent account puts its login together from them (`agentLoginOf` in the package), and the console takes it as any login.

And who keeps the organization's skills ([ADR-0178](../adr/0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md)):
`packKeeperId`, the id of a member who is in, a person or an agent account, or `null` for nobody (`workspace.keeper_not_found` for an id that is no such member's); and `packRoundAt`, the hour of the keeper's round as `HH:MM`, in the workspace's time zone, or `null` for no round; `03:00` on a workspace where nobody said.
The keeper reads and closes every note on the pack ([below](#the-notes-on-the-pack)), as an administrator does, and holds nothing else by it.
The workspace answers them as `skills.keeperId` and `skills.roundAt`, and `workspace.updated` names the field that changed.
The hour means something only for a keeper that is an agent account, which the worker wakes for a round ([runner.md](runner.md#the-boards-wakes)).

### `PUT /api/v1/workspace/pack-token` and `DELETE .../pack-token`

The SkillCDN token the organization's pack is read with ([ADR-0036](../adr/0036-a-private-pack-is-connected-with-a-code-a-person-approves-from-the-projects-settings.md)), for an administrator, signed in from the console's own pages or through their agent's token: every project that names no address of its own and holds no token of its own reads the organization's pack (`SKILLS_ADDRESS`) with it.
`PUT` takes `{ "token" }` as the project's route does, tries it against the organization's pack once (`workspace.pack_token_refused` when the pack is not served to it or the console names no address for the organization's skills;
`skills.unavailable` when the deployment could not be reached), seals it with the console's secret (`workspace.pack_token_unsupported` where the console has none) and keeps it on the workspace, answering the workspace as `me` carries it, with `skills.packToken: { setAt }`, and writing a `workspace.updated` event naming the field `packToken`.
The token is answered nowhere and logged nowhere.
`DELETE` takes it away the same way; taking away what is not there writes nothing.

### `POST /api/v1/workspace/pack-token/connect`, `GET .../pack-token/connect`, `POST .../pack-token/connect/claim` and `DELETE .../pack-token/connect`

The workspace's token connected with a code a person approves ([ADR-0036](../adr/0036-a-private-pack-is-connected-with-a-code-a-person-approves-from-the-projects-settings.md)), for an administrator, as a project's is:
`POST .../connect` asks the deployment to connect the organization's address and answers `201` with `{ "code", "url", "expiresAt", "intervalSeconds" }`, with `workspace.pack_connect_unsupported`, `workspace.pack_connect_refused` and `skills.unavailable` where a project's route has its own, the refusal naming a console with no address for the organization's skills;
`GET` reads how it stands and changes nothing: `{ "status": "none" }`, `pending` with what the person is shown, or `ended` with `reason` `expired`;
`POST .../connect/claim` asks the deployment whether the person approved ([ADR-0046](../adr/0046-the-claim-of-a-pack-token-is-a-request-of-its-own-and-reading-how-the-connection-stands-changes-nothing.md)) and answers `pending` still, `connected` with `workspace` as `me` carries it once the token is kept, or `ended` with `reason`; `DELETE` gives the request up.
One request for the workspace at a time.

### `GET /api/v1/workspace/directory`, `POST .../directory/read` and `DELETE .../directory`

How who is in is read ([ADR-0242](../adr/0242-the-workspaces-directory-at-google-is-read-with-a-grant-an-administrator-connects.md), [ADR-0243](../adr/0243-a-reading-of-who-is-in-that-fails-for-hours-is-told-to-the-administrators.md)), for an administrator, signed in or through their agent's token:
`{ "organization": { "name", "readAt", "members", "failingSince", "failure" } | null, "google": { "domain", "connected", "account", "connectedAt", "connectedById", "readAt", "members", "failingSince", "failure" } | null }`.
`organization` is the organization at the git host the deployment names, `null` where it names none; `google` the Workspace's directory, `null` where no Workspace domain is named.
`readAt` is when a reading last went through and `members` how many it listed in, `null` until one has.
`failingSince` is when every reading since began to fail, and `failure` why, a word of `DIRECTORY_FAILURES` (`unreachable`, `refused`, `revoked`, `api_off`, `not_admin`, `domain`, `empty`, `invalid`, and for an attempt to connect `denied`, `scope`, `no_refresh`, `expired`), `null` while readings go through.
`connected` says whether an administrator connected the directory; `account` is the address of the Google account that granted the reading, `connectedById` the member who connected it, each `null` while it is not.
The grant itself is answered nowhere.

`POST .../read` reads both now, as the worker's passes do, and answers the same; from the console's own pages or with a token.
`DELETE` lets the Workspace's directory go and takes its grant back at Google: by a person signed in, on the console's own pages (`auth.session_required` for a token), and answers the same; it writes `workspace.directory_changed` with `directory: "unconnected"` by them.

Connecting it is a navigation, not a call: `GET /auth/google/directory` (`AUTH_ROUTES.directory`) from the settings sends an administrator's browser to Google's page, and Google sends it back to `/auth/google/callback`, the address registered for signing in, which tells the answer apart by the cookie the attempt left.
It comes back to `/settings?directory=connected`, or `?directory=<failure>` with `&google_project=<number>` for `api_off` where Google named the project (not `project`, which the pages read as a project of the console's own).
A navigation from anywhere else, a token, or a member who is no administrator is sent to `/settings` and begins nothing.

### `GET /api/v1/workspace/skills`, `.../skills/one`, `.../skills/file`, `.../skills/browse`, `.../skills/find`, `.../skills/rows` and `.../skills/code`

The organization's pack, read where no project is named ([ADR-0113](../adr/0113-the-organizations-pack-is-read-where-no-project-is-named-by-every-member.md)): the pack at the console's own address (`SKILLS_ADDRESS`), which a project that names no address reads too, by the seven reads of [a project's pack](#get-apiv1projectskeyskills), one for one:
the same queries, the same bounds, the same envelope and the same bodies, with the workspace's SkillCDN token where the pack is private ([above](#put-apiv1workspacepack-token-and-delete-pack-token)) and no project's.
For every member of the workspace, signed in or through their agent's token, an agent account as a person, whatever projects they are in, as the workspace's rules are read; whoever is out, deactivated or no longer let in, and whoever is not signed in, read none of it.
`status` is `none`, with `address: null`, where the console names no address for the organization's skills.
An outline names `/api/v1/workspace/skills/rows` and `.../code` for a document's tables and code blocks.
Each read is logged with who read which path of which pack, with no project, never with what was read.
What the command reads in a directory that names no project: a desk, or a folder a repository is about to be made in.
From 0.5.1.

### The notes on the pack

`POST /api/v1/pack-notes`, `GET /api/v1/pack-notes?state=&mine=&path=&limit=&offset=` and `POST /api/v1/pack-notes/<id>/close` ([ADR-0178](../adr/0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md)):
what a run showed a skill, or a page of the pack, to lack or to say wrong, and the jobs no skill fit, left by whoever met them for whoever keeps the pack.
A note is a record of the console's own, kept beside the pack and never in it: it is no event of any feed, makes no notification and wakes nobody.

A note is `{ "id", "pack", "path", "body", "state", "by", "agent", "project", "at", "outcome", "closedBy", "closedAgent", "closedAt" }`: the address of the pack it is on, as the console read it when the note was left, or `null` where it names none; the path of the skill or the page, or `null` for a job no skill fit; what it says; `open`, `done` or `dropped`;
who left it and the agent they left it through, `null` when they did it themselves; the key of the project it was left from, `null` where none was named and for an asker who may not see that project, who reads a note on the organization's pack all the same; and, once closed, what became of it, who said so, through which agent and when.
A member a note names, whoever left it or closed it, is named to whoever may see them ([ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)): where people see those they share a project with, `by` and `closedBy` are `null` for a member the asker may not see, and the agent they acted through with them.

- **`POST`** takes `{ "body", "path"?, "project"? }` and answers `201` with `{ "note", "kept", "keeper" }`: `kept` whether a member who is in keeps the organization's skills, and `keeper` who, `null` for nobody and for a keeper the asker may not see.
  From any member, on a session from the console's own pages or with a token.
  `body` is 1 to `MAX_PACK_NOTE_LENGTH` characters once its edges are trimmed, with its line breaks;
  `path` a path of the pack from its root, of up to `MAX_PACK_NOTE_PATH_LENGTH`, with no slash at either end, no backslash, no control character and no `.` or `..` among its parts, or `.` alone for a pack that is one skill at its root (`request.invalid` otherwise), and left out or `null` for a job no skill fit;
  `project` the key of a project the asker may see (`project.not_found` otherwise), whose pack the note is then on, the organization's where the project names no address of its own.
  A member has `MAX_PACK_NOTES_OPEN_BY_ONE` open at the most, and leaves `MAX_PACK_NOTES_PER_HOUR` within an hour at the most, whatever became of them, which is the bound a script that leaves and takes back in a loop meets (`note.too_many`, `409`, for either).
- **`GET`** answers `{ "items", "open", "total", "everyones", "kept", "keeper", "roundAt" }`: a page of notes, the oldest first, `limit` 1 to `MAX_PACK_NOTES_PAGE_LIMIT` and `PACK_NOTES_PAGE_LIMIT` where none is said, from `offset`; how many of all the notes the asker reads are open;
  how many the listing holds, every page of it (`total`, [ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md); read as optional, for a console from before it); whether those are everyone's; and `kept` and `keeper` as leaving a note answers them.
  An administrator reads every note.
  Whoever keeps the skills reads every note on the organization's pack, whichever project it was left from, and a note on a pack a project names for itself only where they may see that project: such a note waits for the administrators and for a keeper who is in the project, and is counted in no round of a keeper who is not.
  Either reads their own alone with `mine=true`; anyone else is answered their own whatever they ask.
  `state=all` adds the closed ones; `path` keeps to the notes on that path or under that folder.
- **`POST .../<id>/close`** takes `{ "state": "done" | "dropped", "outcome" }`, `outcome` 1 to `MAX_PACK_NOTE_OUTCOME_LENGTH` characters, and answers the note.
  An administrator closes any, and the keeper any they read; an author closes their own, which is then `dropped` whatever was sent, since it takes the note back; a note the asker does not read is `note.not_found` (`404`), as one that is not there.
  A note is closed once (`note.closed`, `409`).

### `GET /api/v1/categories`

`{ "items": [category, ...] }`: the kinds of work tasks are sorted into ([ADR-0019](../adr/0019-a-task-is-planned-in-days-the-board-keeps-its-moments-and-goals-and-categories-give-the-work-its-shape.md)), by name, for whoever is signed in or presents a token.
A category carries its `key` (what the command and the filters say; lowercase letters, digits and hyphens; immutable), `name`, `color` (one of `CATEGORY_COLORS`, a name the pages paint and never a value typed), `createdAt` and `updatedAt`.
Every workspace starts with `engineering`, `product`, `design`, `marketing` and `operations`.

### `POST /api/v1/categories`, `PATCH /api/v1/categories/<key>` and `DELETE /api/v1/categories/<key>`

Kept by an administrator, signed in or through their agent's token.
`POST` takes `key`, `name` and optionally `color` (default `gray`), answers `201` with the category and writes a `category.created` event in the workspace's own feed with `key` and `name`; a key taken is `category.key_taken`, and the workspace holds at most `MAX_CATEGORIES` (`category.too_many`).
`PATCH` takes any of `name` and `color`, answers the category and writes `category.updated` naming the `fields`; what is already so writes nothing; the key does not change.
`DELETE` answers `204` and writes `category.removed`; a category tasks are sorted into is `category.in_use` until they are moved out of it.

### `GET /api/v1/rules`, `PUT /api/v1/rules`, `POST /api/v1/rules/archive` and `GET /api/v1/rules/versions`

The rules of the board ([ADR-0023](../adr/0023-the-rules-of-a-board-are-pages-the-workspace-and-its-projects-keep-read-first-by-every-agent.md), [ADR-0120](../adr/0120-the-consoles-rules-always-hold-and-a-workspace-and-a-project-add-to-them.md)):
the console's rules, which always hold, and what the organization adds to them; read by whoever is signed in or presents a token, and added to by an administrator, signed in or through their agent's token.
`GET` answers `{ "source", "body", "page", "own", "added" }`.
`body` is what holds at the workspace, whole: the console's rules as this version of the console carries them, then what the organization adds under a heading of its own (`# What this organization adds`).
`source` is `reference` while the organization adds nothing, with `page: null`; once something is added, `source` is `written` and `page` is the additions' page without its body (as a folder lists one: `path` `rules`, `title` `Rules`, `version`, `updatedBy`, `agent`, `createdAt`, `updatedAt`).
The two parts come apart as well, from 0.5.1 and read as optional: `own`, the console's rules by themselves, and `added`, `{ "body", "page" }` for what the organization adds, or `null`.
`PUT` takes `body` (Markdown, `MAX_RULES_LENGTH`) and optionally `baseVersion`, writes it as the next version of what the organization adds, bringing the page back when it was put away, and answers what `GET` answers.
The console's rules are never written: a body that carries them whole, as a command or a page of before read them and sends them back, is written as what stands before them and after them, without the heading, and with nothing beside them it puts what was added away, as `POST .../archive` does.
The whole is known as it was read: with `{language}` as it stands or filled with any words, as `console rules` prints it, and with lines that end in a line feed or in a carriage return and one; a body that quotes a sentence of the rules, or a part of them, is written as it is.
A write from a version the additions have moved on from is `document.conflict`.
The write is a `document.written` event in the workspace's own feed, with `path`, `title` and `version`.
`POST .../archive` puts what the organization adds away, so that the console's rules stand alone (`document.archived`); what is put away already changes nothing.
`.../versions` answers `{ "items": [version, ...] }` as a page's versions are answered, newest first, and `{ "items": [] }` while nothing is added.
A body may say `{language}` for the language of the person an agent works for: the API answers the text as written, and the pages and the command fill it (`fillRules`), with the name of the language the person reads in (`GET /api/v1/me`, `language`) or with the task's while they have none.
The answer also carries `plugins` ([plugins.md](plugins.md), "The command"): every enabled plugin the asker may use, by key, each with its `name`, `agentNote` and `description` by language and the asker's `roles` in it; empty where the console has none.

### `GET /api/v1/work`

`{ "tasks": [{ "project": { "key", "name", "color", "symbol", "glyph", "icon" }, "task" }, ...], "closed": [{ "project", "task" }, ...], "reviews": [{ "project", "task" }, ...], "decisions": [{ "project", "decision" }, ...] }`:
what is on the asker's plate across the projects they may see ([ADR-0019](../adr/0019-a-task-is-planned-in-days-the-board-keeps-its-moments-and-goals-and-categories-give-the-work-its-shape.md)): the open tasks they are at work on, the sooner due first and those with no day last;
`closed`, the tasks they are at work on that are done or dropped and not yet put away, the last closed first, so that the week on the plate's page shows them on their days as a project's calendar does;
`reviews`, the tasks that are up for the asker's verdict ([ADR-0215](../adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md)), in review and theirs to judge as the reviewer a task names or, where it names none who may work in the project, as its owner, the longest in review first,
a task they worked on themselves among them where it is theirs to judge;
and the decisions that wait for the asker's answer ([ADR-0042](../adr/0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md)), a plugin's wherever it is and a person's own while the asker is in its project ([ADR-0077](../adr/0077-a-persons-own-decision-is-its-projects-and-reaches-nobody-out-of-it.md)), the longest waiting first;
each with the project it belongs to, so that a page says and links it.
A console of before answers no `reviews`.
With `?brief=true` the answer carries `reviewing` too ([ADR-0253](../adr/0253-who-judges-a-task-is-shown-wherever-its-people-are-and-a-members-tasks-are-those-they-work-on-or-review.md)):
the open tasks that name the asker their reviewer and are not up for review yet, the sooner due first, for the week on the plate's page, which shows on its days what will ask for their verdict; the plate read whole carries none, since it is what waits now.
A task put away is in none of the lists ([ADR-0030](../adr/0030-a-task-is-put-away-from-any-state.md)).
At most `LIST_LIMIT` of each.
With `?brief=true`, what the pages ask for, the tasks and the decisions come without their bodies, which the plate's page does not show and which weigh more than the rest of the plate together; the command reads the plate whole.

### `GET /api/v1/decisions?open=&raised=&limit=&offset=`

`{ "items": [{ "project": { "key", "name", "color", "symbol", "glyph", "icon" }, "decision" }, ...], "more": boolean, "total": number }`:
the decisions addressed to the asker ([ADR-0042](../adr/0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md)), alone or among others ([ADR-0057](../adr/0057-a-decision-may-be-addressed-to-several-people-and-the-first-answer-ends-it.md)), a plugin's wherever it is,
in a project the asker may see or not ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md);
the project's key, name and mark come with one from elsewhere, and nothing else of it), and a person's own while the asker is in its project ([ADR-0077](../adr/0077-a-persons-own-decision-is-its-projects-and-reaches-nobody-out-of-it.md)), a page at a time as the tasks are (`limit`, `offset`, `more`, and `total`, how many the filter keeps, every page of it:
[ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md), read as optional, for a console from before it): the ones that wait first, the longest waiting first among them, then the answered, newest first, as the record;
`open=true` keeps only those that wait, and `open=false` only the answered, the last answered first, as a project's listing keeps them, each counted by itself in `total` ([ADR-0291](../adr/0291-a-members-decisions-are-read-as-lists-of-their-own-each-counted-and-read-on-by-itself-and-open-false-answers-the-answered-alone.md);
a console of before 0.7.4 answered both for `open=false`); and `raised=true` answers instead the decisions the asker raised, through their agent or themselves, for someone else, held to the same.
Each decision comes with the project it belongs to, as the plate's things do, so that a page says and links it.
What a person's own page of decisions reads, each part as a list of its own, what waits of each kind with `open=true` and the record as the answered of both with `open=false`; and `console decisions --mine` and `--raised`, which read the one list, or with `--open` what waits.

### `GET /api/v1/decisions/<id>?wait=` and `POST /api/v1/decisions/<id>/answer`

One decision by its id, wherever it is ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md)): `{ "project": { "key", "name", "color", "symbol", "glyph", "icon" }, "decision", "mayAnswer" }`, for whoever it reaches: anyone who may see its project;
and, for a decision a plugin raised, from outside its project, the people it is addressed to, the person who raised it,
a requester who raised it through the plugin's command in a board project they may not see as much as anyone ([ADR-0080](../adr/0080-a-plugin-reaches-the-projects-it-is-placed-on-and-whoever-may-use-it-is-a-requester-in-its-board-project.md)), and whoever manages one of the people it is addressed to, directly or up the reporting line.
A person's own decision is its project's: out of the project, those it is addressed to and the person who raised it reach it no more ([ADR-0077](../adr/0077-a-persons-own-decision-is-its-projects-and-reaches-nobody-out-of-it.md)).
`wait` holds the request as the project's route does.
`mayAnswer` says whether the asker may answer it: anyone who may work in the project, and for a plugin's, those it is addressed to and the managers above them; the raiser reads alone.
`POST .../answer` takes what the project's route takes and writes the answer for whoever `mayAnswer` is true for (`auth.forbidden` otherwise).
A decision out of the asker's reach is `decision.not_found`, not told apart from one that is not there; nothing else of a project the asker may not see opens through it.

### `GET /api/v1/decisions/<id>/files/<file id>`

The bytes of a file put on a decision ([ADR-0055](../adr/0055-a-decision-carries-the-files-put-on-it-when-it-is-raised.md)) at the decision's own address, for whoever the decision reaches as `GET /api/v1/decisions/<id>` has it, in a project they may see or not ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md)),
with a session or a token: what the pages read a decision's attachments and the pictures its context names at, on the person's own decisions and at `/decisions/<id>`, where the decision may be of a project the person may not see.
Answered as the project's address for files answers: the same `content-length`, `content-disposition`, types and policy.
Only a file of that decision: another file of its project, a decision out of the asker's reach, one that is not there and an id that is no id are each `file.not_found`, told apart by nothing.

### `GET /api/v1/notifications?unread=&limit=&offset=` and `POST /api/v1/notifications/read`

What the asker is told of what happens on the board ([ADR-0157](../adr/0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md)):
`{ "items": [{ "id", "kind", "followed", "readAt", "createdAt", "event", "project": { "key", "name", "color", "symbol", "glyph", "icon" } | null }, ...], "more": boolean, "total": count, "unread": count }`, the newest first, 50 unless `limit` says otherwise and 200 at most, from `offset` on; `unread=true` answers those not read alone.
`total` is how many the listing holds, every page of it, counted among those the asker may still read, up to `COUNT_LIMIT` and one:
`COUNT_LIMIT` reads as that many or more ([ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md), [ADR-0279](../adr/0279-the-notifications-are-counted-among-those-the-member-may-still-read.md); read as optional, for a console from before it).
`kind` says why they are told: `assigned`, `ready`, `review`, `moved`, `changed`, `commented`, `archived`, `decision`, `answered`, `agent` or `workspace` (for an administrator, how who is in is read, [ADR-0243](../adr/0243-a-reading-of-who-is-in-that-fails-for-hours-is-told-to-the-administrators.md)), read as a word, since a later console may add one.
`followed` is true where they are told because they turned the task's notifications on themselves, whatever their settings say.
`readAt` is when they read it, `null` while they have not.
`event` is the feed's own event, as `GET .../events` answers one, and `project` the project it happened in, `null` for what happened to the workspace itself, an agent account's standing say.
A notification of an agent account is sent it as a signal, one that wakes it or, for news that asks nothing of it, one that waits for what wakes it next ([ADR-0214](../adr/0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md), [runner.md](runner.md#the-boards-wakes)), and is read as it is made, since the signal says it.
A notification is the asker's own, a person's or an agent account's alike, and their agent's with their token; it is answered only while the asker may still see what it is of: a task of a project they may see, a decision that reaches them, an agent account they supervise.
`/api/v1/me` counts those not read (`notifications.unread`).
Notifications are kept ninety days.

`POST /api/v1/notifications/read` takes `{ "ids": [...] }`, up to 200 of the asker's notifications, or `{ "all": true }`, and answers `{ "read", "unread", "at" }`: how many were marked, how many are still not read, and the moment those marked were read at, which is their `readAt` from then on.
One that is another member's, read already, or of a thing the asker may no longer see is none of them.
The pages read the whole list at one moment, when a member opens it under the bell: they mark all, list after, and show as new whatever was read at `at` or later, or is not read yet.

### `GET` and `PUT /api/v1/notifications/settings`

What the asker is told of: `{ "kinds": { "<kind>": boolean, ... }, "defaults": { ... }, "projectsOff": [{ "key", "name" }, ...], "ownAgents": boolean }`.
`kinds` is each kind on or off, and `defaults` what it would be had they chosen nothing: for a person `review`, `decision`, `agent` and `workspace`, what waits for them and for nobody else:
a task up for their verdict or back from one, a decision addressed to them, and how the agent accounts that report to them stand, with a decision one of them raises for them where they turned `decision` off ([ADR-0158](../adr/0158-an-agent-account-holds-to-how-its-manager-set-it-up-tells-its-manager-of-what-tries-to-instruct-it-and-waits-for-a-word-before-it-spends.md));
for an agent account `ready`, `review`, `commented`, `decision`, `answered` and `agent`.
`review` is a task up for the member's verdict, as its reviewer or, where it names none who may work in the project, as its owner, and a task they are at work on, or own and do not judge, come out of review ([ADR-0215](../adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md)).
A notification is made only under a kind that is on.
`projectsOff` are the projects they are told nothing of, and `ownAgents` whether they are told of what an agent of their own did as them, which they are not unless they say so.
The settings are of everything a member is told and name no plugin:
a kind that is off makes no notification, but of a task whose bell the asker turned on themselves, and so is sent on by nobody, and which of the kinds that are on a plugin that carries notifications out of the console sends, to a messenger say, is that plugin's own setting, offered and kept by the plugin ([plugins](plugins.md#capabilities)).
`PUT` takes `{ "kinds"?, "projectsOff"?, "ownAgents"? }`: the kinds named are changed and the others stay; `projectsOff` is the whole list, by the projects' keys, of projects the asker may see; or `{ "reset": true }`, alone, for the defaults again.
A kind that is none is `request.invalid`, a project that is not there or not theirs to see `project.not_found`, and nothing is changed by a request that is refused.

### `GET /api/v1/tokens` and `POST /api/v1/tokens`

The tokens of whoever is signed in, for their agents, scripts and consoles of their own: managed by a person signed in on the console's own pages, never with a token, so that a token which leaks cannot outlive its removal through tokens of its own.
`GET` answers `{ "items": [token, ...] }`, the live ones newest first: `id`, `name`, `createdAt`, `expiresAt` (or `null` for a token that does not expire), `lastUsedAt` (or `null`; noted at most hourly), `client` (the version of the command that last presented it, `0.1.18`, noted with its last use and whenever it changes;
or `null` when the last to present it named none, [ADR-0025](../adr/0025-the-command-names-its-version-on-every-request-and-the-console-holds-it-to-the-range-it-takes.md)), and never a secret.
`POST` takes `name` (what the person calls it: the agent it is for, where it runs; what the board shows at work unless the agent says otherwise, and what an event names as the agent) and optionally `expiresInDays` (`1` to `MAX_TOKEN_DAYS`;
`DEFAULT_TOKEN_DAYS` when left out; `null` for a token that does not expire, where the organization allows one; `token.expiry_at_most` otherwise) and answers `201` with `{ "token": token, "secret": "cns_t_..." }`: the secret this once, which the server keeps only as a hash.

### `DELETE /api/v1/tokens/<id>`

Takes one of the asker's tokens away, whoever holds it, and answers `204`.
A token that is not the asker's is `token.not_found`.

### `DELETE /api/v1/me/token`

The token the request is made with gives itself up, so that it is good for nothing from now on, and the answer is `204`: what `console logout` does, so that a token forgotten on a machine does not outlive it.
The one thing a token does about the tokens; with a browser's session, which has none to give, it is `request.invalid`.
A command signed in as the account itself gives its session up the same way, and that session is good for nothing from then on.
A token whose person is out is refused here as everywhere ([ADR-0044](../adr/0044-a-token-of-a-person-who-is-out-is-kept-and-refused-with-the-reason-until-they-are-back-in.md)): the console keeps it for when they are back in, and the command forgets it on the machine.

### `GET /api/v1/sessions`, `DELETE /api/v1/sessions/<id>` and `DELETE /api/v1/sessions/others`

Where whoever is signed in is signed in:
their browsers, and any command signed in as the account itself ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md)), each a session with its `kind`, `browser` or `command`, and for a command's its `name`, what the command called itself when it signed in (`null` for a browser's, as `browser` and `platform` are `null` for a command's).
For a person signed in on the console's own pages, never with a token or a command's session (`auth.session_required`), so that a credential which leaks reaches no session of its member's.
`GET` answers `{ "items": [session, ...], "idleDays": 30, "past": [past sign-in, ...], "historyDays": 90 }`, the current session first and then the last used first: `id`, `current` (whether it is the session this request was made on), `createdAt`, `lastSeenAt` (noted at most hourly), `expiresAt` (the idle limit from the last use;
`idleDays` says it in days, the deployment's `SESSION_TTL_DAYS`), `browser` and `platform` (what the browser called itself when the session began, read as families, `Chrome` on `Windows`, or `null` for either the console does not know), `address` (where the browser last came from, as the server saw it behind a trusted proxy or not, noted with the last use, or `null`), and never the cookie's token.
Answered from 0.7.0 and read as optional ([ADR-0241](../adr/0241-a-session-says-where-it-signed-in-and-was-seen-and-on-what-and-a-trusted-proxy-names-the-place.md)):
`browserVersion` (the browser's major version, as what it called itself states it, or `null`), `device` (`desktop`, `phone` or `tablet`, or `null` where it does not say), and `seenFrom` and `signedInFrom`, each `{ "address", "country", "region", "city" }`: where it was last seen, the address above with its place, and where it signed in from;
a place as the trusted proxy named it (`CLIENT_COUNTRY_HEADER` and the like, deploy/README.md), a country by its ISO 3166-1 alpha-2 code, each part `null` when unknown, and every part of `signedInFrom` `null` for a session begun before 0.7.0;
and `signedInWith`, the key of the provider its person signed in through (`gh`, `google`), `null` for a command's session, which a browser signed in already approved, and for a session begun before 0.7.0 ([ADR-0256](../adr/0256-a-session-that-ended-is-kept-as-a-past-sign-in-for-a-bounded-time-without-its-secret-and-a-session-says-how-it-signed-in.md)).
Answered from 0.7.4 and read as optional ([ADR-0290](../adr/0290-a-session-keeps-the-hints-its-browser-sent-unasked-and-is-read-by-skillcdns-reading-of-a-browser.md)):
`platformVersion`, the system's version where the browser stated one that is not known to be frozen (`14`, `18.1`), and `model`, the device's model where it stated one, each `null` otherwise, as the model is for most browsers of today.
A session is read from its user agent and from the three hints a browser sends unasked, `sec-ch-ua`, `sec-ch-ua-mobile` and `sec-ch-ua-platform`, kept when it began and cut to a line each, with `deviceFactsOf` of `@skillcdn/core`: the hints first, the user agent for what they leave out, and a session begun before 0.7.4 from its user agent alone.
Nothing a browser sent is answered as it was sent.
`past`, answered from 0.7.0 and read as optional, is the asker's sessions that ended, the last ended first and fifty at most, each kept for `historyDays` after its end, the deployment's `SESSION_HISTORY_DAYS` (`0`: none is kept, and `past` is empty).
A past sign-in says what a living session says of itself, `id`, `kind`, `name`, `browser`, `browserVersion`, `platform`, `platformVersion`, `device`, `model`, `createdAt`, `lastSeenAt`, `seenFrom`, `signedInFrom` and `signedInWith`, each `null` where it is not known, with `endedAt` and `endedBy`:
`sign_out` (its holder signed out there: a browser that signed out or ended its own row, a command that ran `console logout`), `ended` (its member ended it from another session of theirs), `supervisor` (a supervisor of an agent account ended it) or `expired` (left unused for `SESSION_TTL_DAYS`, at the moment its time ran out).
The hash of a session's token is removed the moment it ends: a past sign-in signs nobody in, and is never found by a token.
`DELETE .../<id>` ends one of the asker's sessions and answers `204`; the current one ends with its cookie, which the answer takes away; another person's, or one already ended, is `session.not_found`.
`DELETE .../others` ends every session of the asker but the one the request is made on, and answers `204`.
A session not used for `SESSION_TTL_DAYS` ends on its own, which is the one policy for a session left alone.

### `GET /api/v1/people/<id>/tokens` and `DELETE /api/v1/people/<id>/tokens/<token id>`

An administrator's sight of everyone's agents ([ADR-0011](../adr/0011-an-agent-connects-with-a-short-code-a-person-approves-and-the-token-is-never-shown.md)):
the live tokens of any person, as `GET /api/v1/tokens` lists one's own, and the way to take one away, from the console's own pages; `auth.forbidden` for a member, `person.not_found` for an id that is nobody's, `token.not_found` for a token that is not that person's.

### `GET /api/v1/people/<id>/work`

`{ "tasks": [{ "project", "task" }, ...], "closed": [{ "project", "task" }, ...], "reviews": [{ "project", "task" }, ...] }`: what is on another person's plate, for whoever oversees them: an administrator, or an owner of a project the person is in (everyone of the workspace is in a project open to it; a private one holds those listed), signed in or through their agent.
The open tasks the person is at work on, the sooner due first and those with no day last, and as `closed` those of them done or dropped and not yet put away;
and as `reviews` the tasks that are up for the person's verdict ([ADR-0253](../adr/0253-who-judges-a-task-is-shown-wherever-its-people-are-and-a-members-tasks-are-those-they-work-on-or-review.md)), as the asker's own plate has them, so that whoever oversees a member sees what waits on them;
all within the projects the asker may see and no other, each with its project; the decisions are left out, since they wait for anyone.
A console of before answers no `reviews`.
`auth.forbidden` for anyone else; `person.not_found` for an id that is nobody's.
`?brief=true` leaves the tasks' bodies out, as it does on the asker's own plate, and carries `reviewing` as that plate does.

### `GET /api/v1/pictures?src=`

A picture from elsewhere, for a page that shows one ([ADR-0048](../adr/0048-a-picture-from-elsewhere-is-read-through-the-console-from-a-public-address-and-kept-a-while.md)): the console fetches it and hands it over, so that the person's browser reaches nobody's server.
`src` is the https URL that names it, up to `MAX_URL_LENGTH`, on its default port and with no credentials in it; anything else is `request.invalid`.
For whoever is signed in, with a session or a token.
Fetched from a public address only, the host resolved first: an address of the console's own network, the loopback, a private or a link-local range, is `picture.refused` (`403`), and so is a redirect to one.
What comes back must say it is a picture (`image/*`) and be at most `MAX_FILE_BYTES`; the origin's error, its silence or anything else is `picture.unavailable` (`502`).
Answered with the picture's bytes and type, an `etag` of the bytes, `cache-control: private, max-age=86400`, so that a browser keeps it a day and asks with `if-none-match` after (`304`), and the headers a file is served with, under a policy that runs nothing.
The console keeps what it fetched in memory, within a bounded room, for an hour before it asks the origin again with what the origin said the picture was; keeps serving it for a day when the origin cannot be reached; and keeps a refusal five minutes, so that a dead link costs one try in a while.
The pages read every picture from elsewhere through here, a person's picture from the git host included, and load nothing from elsewhere themselves.

### Connecting an agent

`POST /api/v1/connect`, `GET /api/v1/connect/<code>`, `POST /api/v1/connect/<code>/approve`, `POST /api/v1/connect/<code>/deny` and `POST /api/v1/connect/claim`: how an agent gets its token without anyone copying one ([ADR-0011](../adr/0011-an-agent-connects-with-a-short-code-a-person-approves-and-the-token-is-never-shown.md)).

`POST /api/v1/connect` is nobody's: the command sends `{ "agent" }` (what the agent calls itself and where it runs, a line up to `MAX_TOKEN_NAME_LENGTH`) and is answered `201` with `{ "code", "url", "secret", "expiresAt", "interval" }`:
a code of eight characters in two groups (`ABCD-EFGH`, from an alphabet without look-alikes) for a person to approve, the console's own page for it, a secret (`cns_c_...`) the command claims with and shows nowhere,
when the request expires (fifteen minutes after it began, [ADR-0240](../adr/0240-a-request-to-connect-lasts-fifteen-minutes-and-says-where-it-came-from.md)), and how many seconds the command waits between claims.
The answer is read within bounds (`restConnectionSchema`):
the code up to 64 characters, the page's address up to `MAX_URL_LENGTH`, the secret up to `MAX_SECRET_LENGTH`, the instant up to 40 characters and the wait up to 600 seconds, none empty, each no wider than the command's credentials file reads back,
since the route answers nobody and the command keeps the answer while it waits ([ADR-0129](../adr/0129-a-login-under-an-agent-says-its-code-and-ends-and-the-next-call-waits.md)); an answer beyond them is not a console's, and is refused.
A deployment holds a bounded number of requests at once (`connect.too_many`), and a bounded number from one address, as the trusted proxies resolve it: at that bound the oldest request of the address not yet approved makes way for the new one, and its claim is `connect.not_found`;
an address whose requests are all approved is `connect.too_many` ([ADR-0047](../adr/0047-a-connection-request-is-bounded-per-address-and-the-oldest-not-yet-approved-makes-way.md)).

`GET /api/v1/connect/<code>`, for a person signed in, answers what asks: `{ "code", "agent", "createdAt", "expiresAt", "approved", "as", "from", "command", "sameAddress" }`.
A code is read as a person types it: any case, with or without the hyphen.
Where the request came from ([ADR-0240](../adr/0240-a-request-to-connect-lasts-fifteen-minutes-and-says-where-it-came-from.md); answered from 0.7.0 and read as optional): `from`, `{ "address", "country", "region", "city" }` as a session's `seenFrom` is, each part `null` when unknown;
`command`, `{ "version", "platform" }` when the request's user agent is the console command's (`platform` `null` for a system it does not name), `null` for anything else that asked; and `sameAddress`, whether the request came from the address this request is made from, `null` when either is not known.
The request keeps its address, its place and its user agent, cut to 200 characters, until it is claimed, refused or out of time.
`POST .../approve`, from the console's own pages, takes what `POST /api/v1/tokens` takes (`name`, `expiresInDays`) and answers the request, approved, as `GET` does; `POST .../deny` takes the request away and answers `204`.

`POST /api/v1/connect/claim` takes `{ "secret" }` and answers `202` with `{ "status": "pending", "expiresAt" }` while nobody approved, or `200` with `{ "status": "connected", "token", "secret" }` once: the token is made then, for the approver, as any token of theirs is, and the request goes with it, so that a second claim is `connect.not_found`.
Nothing secret rests in the database meanwhile: the hash of the command's secret, and never a token.

A connection may ask to be the account itself ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md), point 9): the command sends `as: "self"` beside `agent` (`"agent"`, or nothing, is an agent's connection as above), which is how an agent account's own command signs in, and a person's where they work at it themselves.
`GET /api/v1/connect/<code>` then answers `as: "self"`, and the page asks whoever is signed in whether the command is them: `POST .../approve` takes no name and no days for it, and whoever approves says "this is me".
The claim answers `200` with `{ "status": "signed_in", "session", "secret" }`: a session of the command's, begun then from where the claim comes, called what the command called itself, kept for as long as it is used and ended when left unused for `SESSION_TTL_DAYS`, as a browser's is; and its secret, this once, which the command presents as a token is presented.
A request that is refused because the member is out is no use of the session: it is refused with the reason, as a token is ([ADR-0044](../adr/0044-a-token-of-a-person-who-is-out-is-kept-and-refused-with-the-reason-until-they-are-back-in.md)), and works again when they are back within the days it had left; out for longer, the account signs its command in again.
The session is listed among the member's own ([`GET /api/v1/sessions`](#get-apiv1sessions-delete-apiv1sessionsid-and-delete-apiv1sessionsothers)) and ended there, or by a supervisor of an agent account ([`.../sign-ins`](#get-apiv1agentshandlesign-ins-and-delete-sign-insid)).

## A project

Everything below is under `/api/v1/projects/<key>`, for whoever may see the project; what changes it needs a member (with a session from the console's own pages, or a token), what configures it an owner signed in.

### `GET /api/v1/projects/<key>` and `PATCH /api/v1/projects/<key>`

The project, as the asker sees it.
A patch, for an owner, signed in or with a token, takes any of `name`, `description`, `visibility`, `skillsAddress` (`null` for the organization's), `color`, `symbol` and `glyph` (`null` for none), and writes a `project.updated` event naming the `fields`; what is already so writes nothing.
The key does not change.
A `skillsAddress` that has the project read its pack from another repository (another host, owner or name, the organization's address counting where the project names none;
another ref or path of the same one does not) lets go of the project's pack token and of a connection begun for it ([below](#put-apiv1projectskeypack-token-and-delete-pack-token)), so that no token is sent for a repository it was not given for; the event names `packToken` too where there was one.

### `POST /api/v1/projects/<key>/archive` and `POST /api/v1/projects/<key>/restore`

Archive a project nobody uses, and restore it ([ADR-0193](../adr/0193-a-project-is-archived-never-deleted-read-as-before-and-written-in-by-nobody.md)): nothing is deleted.
For an administrator, a person or an agent account, signed in or through their agent with their token; anyone else is refused with `auth.forbidden`, an owner of the project among them, since which projects a workspace has is an administrator's to shape ([ADR-0045](../adr/0045-a-project-is-made-by-an-administrator.md)).
Each answers the project, with `archivedAt`, and writes a `project.updated` event in the project's own feed whose `fields` are `archived` and whose `archived` says which of the two it was; what stands so already is answered as it is and writes nothing.

An archived project:

- **is out of what is read across projects**: `GET /api/v1/projects`, which lists it under `archived=true` alone; `GET /api/v1/work` and `GET /api/v1/people/<id>/work`; `GET /api/v1/decisions` and the count of those waiting in `GET /api/v1/me`;
  `GET /api/v1/notifications`, whose list and count leave its notifications out until it is restored; the projects a member's notification settings name; a briefing of an agent account; and what a plugin lists as the projects.
- **tells nobody of anything**: what happened in it makes no notification and wakes no agent account, what was written a moment before it was archived included.
- **is read as before by whoever could see it**, by its key: the project itself, its tasks, decisions, documents, goals, runs, members, files, rules and feed, and a decision of it by its id.
  Archiving opens it to nobody.
- **takes no change**: every route under `/api/v1/projects/<key>` that changes something answers `409` `project.archived`, for an owner and an administrator as for anyone, and so does `POST /api/v1/decisions/<id>/answer` for a decision of it.
  The board refuses the same where it is told of a change, so a write that comes another way, a plugin's among them, is refused too, and a change under way in the moment the project is archived waits for the archiving and is refused.
  The one change it takes is its restoring.
  What is said of a plugin whose board the project is, that it was configured, upgraded, said to fail or disabled, is kept as before: it is a record of the workspace's install and no change of the project.
  What the console does of its own accord, with nobody acting, goes on: a run it does not hear from is ended ([ADR-0041](../adr/0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md)), and a task done or dropped is put away by its days ([ADR-0029](../adr/0029-a-task-done-or-dropped-is-put-away-out-of-the-board-and-open-by-its-number.md)).
- **keeps its key**, which no other project and no team is given (`project.key_taken`, `team.key_taken`), and counts among the projects a workspace may hold.

Restored, it is as it was left.

### `GET /api/v1/projects/<key>/glance`

What the project's tile at a glance shows on the front page ([ADR-0105](../adr/0105-a-project-at-a-larger-size-is-a-glance-at-its-board.md)), in one answer read at one moment, so that its figures and its rows agree ([ADR-0107](../adr/0107-a-glance-is-read-in-one-request.md)); for whoever may see the project.
`{ "taskCounts", "openDecisions", "inProgress": { "items", "total" }, "inReview": { "items", "total" }, "goals": { "items", "total" } }`: `taskCounts` is the tasks of its board by state, `idea`, `ready`, `in_progress`, `in_review`, `done` and `dropped`, those put away left out; `openDecisions` the decisions waiting in it.
`inProgress` and `inReview` are its tasks in those states, the sooner due first, those due on no day after them and the newer first within a day, each as `id`, `number`, `title`, `state`, `dueOn` and `workers` and nothing else of a task;
`goals` its goals ahead, the active before the planned and the sooner due first as the roadmap lists them, each as `id`, `title`, `state`, `dueOn` and `taskCounts`.
A list carries 20 rows at most, ordered and cut by the console, and `total` says how many there are in all.
From 0.5.0.

### `POST /api/v1/projects/<key>/icon`, `DELETE .../icon` and `GET .../icon`

The project's own image for its mark, in place of the symbol on the colour.
`POST`, for an owner, takes a form with a part called `file`: a PNG, a JPEG, a GIF or a WebP of at most `MAX_PROJECT_ICON_BYTES`, known by its first bytes and never by what the form says of it (`project.invalid_icon`;
`request.too_large`), and kept as a picture handed in is, without what is written in it beside the image (`file.unreadable_picture`; [ADR-0263](../adr/0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md)).
The bytes are kept by their hash, the project is answered with its `icon`, and the board hears `project.updated` with `fields: ["icon"]`; the same image again writes nothing.
`DELETE` takes the image away and answers the project.
`GET`, for whoever may see the project, answers the bytes with their type, the hash as `ETag` and `Cache-Control: private, max-age=86400, immutable`, since the address the pages read it at carries the hash, or `304` to a matching `If-None-Match`; a project without an image is `project.no_icon`.
The pages read it at `projectIconPath(key, icon)`, which carries the hash as a version.

### `GET /api/v1/projects/<key>/members` and `POST /api/v1/projects/<key>/members`

`{ "items": [member, ...] }`: the members of the project, by login, each a `person`, their `role` in it (`owner`, `member`), `addedAt` and `listed` ([ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)).
In a private project, those listed.
In a project open to the workspace everyone active of it is a member, so the list is everyone: an owner where a listing says so or the person is an administrator, a member otherwise; `listed` says whether a listing holds them, and `addedAt` is the listing's day or, for a member without one, the later of the project's making and their joining.
An administrator is an owner of every project, listed or not.
`POST`, for an owner, takes `personId` (a person of the workspace; `member.invalid_person`) and optionally `role` (default `member`), answers `201` with the member and writes `project.member_added` with `login` and `role`.
A person listed already is `member.exists`; in a project open to the workspace everyone is a member already, so a `role` of `member` is `member.open_project` and only an owner is listed.

### `PATCH /api/v1/projects/<key>/members/<person id>` and `DELETE .../members/<person id>`

For an owner, signed in or with a token.
The patch takes `role` and writes `project.member_changed`; in a private project the person must be listed (`member.not_found`).
In a project open to the workspace anyone active of it may be made an `owner`, which lists them, and an owner made a `member` again loses the listing and stays the member everyone is, answered with `listed: false`; an administrator owns every project whatever is asked, and nothing is written for them.
The removal takes a listing away, answers `204` and writes `project.member_removed`; a person not listed is `member.not_found`, and in a project open to the workspace the person stays a member.
A project may be left without an owner listed; the administrators own it then.

### `GET /api/v1/projects/<key>/tasks?state=&open=&archived=&category=&goal=&worker=&unassigned=&dueBy=&q=&limit=&offset=`

`{ "items": [task, ...], "more": boolean, "total": number }`: the project's board, newest first, a page at a time;
`brief=true` answers the same page with every task without its `body`, for what lists tasks and shows no body, a listing of the command or a desk's pages, where the bodies weigh more than the rest of a page together (a console from before 0.5.1 ignores the word and answers the tasks whole, which reads the same, so whoever asks for the brief form reads `body` as optional).
`limit` (1 to `LIST_LIMIT`, the default) and `offset` (from 0) say which page, `more` whether there is one after it, and `total` how many the filter keeps, every page of it, for a page that grows the list by a press and says how many are left ([ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md);
read as optional, for a console from before it); a `limit` or an `offset` that is not a number in range is `request.invalid`.
`state` keeps one state of it; `open=true` the tasks not done or dropped, `open=false` the rest; `category=<key>` those sorted into a category; `goal=<id>` those that work towards a goal; `worker=<person id>` those one person is at work on, `unassigned=true` those nobody is at work on (with `worker`, nothing); `dueBy=<day>` (`2026-10-24`) those due on that day or before it;
`q=<words>` (1 to `MAX_SEARCH_LENGTH` characters) those whose title holds every word, whatever the case and in any order, and the task of that number for a number (`12`, `#12`), which is how a picker or a command finds a task by its title ([ADR-0037](../adr/0037-a-task-has-one-owner-and-any-number-of-workers-and-a-parent-or-a-goal-is-found-by-search.md)).
The tasks put away ([ADR-0029](../adr/0029-a-task-done-or-dropped-is-put-away-out-of-the-board-and-open-by-its-number.md)) are left out; `archived=true` answers them alone, newest first: the archive and the board are two listings, never one.
A task carries its `number` (the one people say out loud, numbered per project), `title`, `body` (Markdown, to be shown as text or rendered to elements, never as HTML), `state`, `priority`, `owner` (one person, whoever wrote it), `agent` (the agent the task was written through, or `null` when a person wrote it themselves, the owner may have changed since;
[ADR-0056](../adr/0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md); from 0.4.4, read as optional), `workers` (the people at work on it, in the order they came to it, `[]` while nobody is;
[ADR-0037](../adr/0037-a-task-has-one-owner-and-any-number-of-workers-and-a-parent-or-a-goal-is-found-by-search.md)), `parentId`, `category` (its `key`, `name` and `color` as the workspace keeps it, or `null`), `goalId` (or `null`), its plan ([ADR-0019](../adr/0019-a-task-is-planned-in-days-the-board-keeps-its-moments-and-goals-and-categories-give-the-work-its-shape.md)):
`startsOn` and `dueOn`, each a day (`2026-10-24`) or `null`; its moments, which the board keeps itself: `startedAt`, when it was first moved past `ready`, and `doneAt`, when it was moved to `done`, each an instant or `null`;
`lastRunEndedAt`, when the last of its runs to end ended, read from the runs, an instant or `null` where none has ([ADR-0159](../adr/0159-a-task-with-no-day-of-its-plan-lies-on-the-calendar-where-it-was-worked.md); from 0.6.2, read as optional); `archivedAt`, when it was put away, an instant or `null` while it is current;
`links` (`url` and `label`), `openDecisions` (how many decisions about it wait for a person), `openRuns` (how many runs on it are open: begun and not ended, which says nothing of whether an agent is still at it, [ADR-0020](../adr/0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md)), `createdAt` and `updatedAt`.

### `POST /api/v1/projects/<key>/tasks`

Takes `title`, and optionally `body`, `state` (default `idea`), `priority` (default `normal`), `workerIds` (the people to be at work on it, each one who may work in the project: everyone of the workspace for a project open to it, those listed for a private one, an administrator anywhere; each once however often named, up to `MAX_WORKERS`;
`task.invalid_worker`), `reviewerId` (the member who judges it once it is up for review, one who may work in the project as a worker must, or `null` for its owner, who judges where nobody is named, [ADR-0215](../adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md);
`task.invalid_reviewer`), `parentId` (a task of the project), `category` (the key of a category of the workspace, or `null`; `task.invalid_category`), `goalId` (a goal of the project, or `null`; `task.invalid_goal`), `startsOn` and `dueOn` (days; the due day not before the start, `task.invalid_dates`) and `links`.
The owner is whoever writes it.
Answers `201` with the task, numbered after the project's last, and writes a `task.created` event.
A task written past `ready` has its `startedAt`; one written `done` has its `doneAt` too.
One written `in_review` asks whoever judges it for a verdict, as one that went there.

### `GET /api/v1/projects/<key>/tasks/<id or number>` and `PATCH .../tasks/<id>`

One task, by its id or by its number in the project (`/tasks/7`): the pages hold ids, people and their agents say numbers.
A task is read with `reviewer`, the member who judges it when it is up for review, or `null` where its owner does; a console of before answers no such field.
A member named who may no longer work in the project, deactivated or taken off a private one, is read as `null`, and its owner judges it until they may work there again.
A patch takes the id and names only what changes, with the same fields as a creation; a field set to `null` clears it, and `workerIds` names the workers whole, in place of those there were, only the newcomers being checked, `[]` leaving nobody on it.
A change of `state` is a `task.moved` event with `from` and `to`; any other change is one `task.updated` event naming the `fields` (`workers`, `reviewer`, `category`, `goalId`, `startsOn` and `dueOn` among them, as the input names them), and, where the change put anyone to work on it, their ids (`workersAdded`).
From 0.7.0 the event says what each field named was and became, in `changes` ([ADR-0257](../adr/0257-a-change-to-a-task-says-what-each-field-was-and-became-and-its-event-keeps-a-bounded-diff-of-the-body.md)): `{ from, to }` for `title`, `priority`, `startsOn`, `dueOn`, `category` (the key), `goalId`, `parentId` and `reviewer` (the member's id), `null` for none;
`{ added, removed }`, ids, for `workers`; nothing for `links`; and for `body`, `{ diff, added, removed, cut? }`:
the lines that changed as a unified diff spells them (a head `@@ -<line>,<lines> +<line>,<lines> @@`, then each line after a space where it stayed, `-` where it was taken out, `+` where it was put in, a line of context around a change),
within `MAX_BODY_DIFF_LENGTH` characters and ended at the end of a line, a line past `MAX_BODY_DIFF_LINE_LENGTH` ended in `…`, `cut: true` where either bound cut it, and `added` and `removed` the lines of the whole change.
What was taken out of a title or a body is kept by the event, for whoever reads the feed.
A reviewer is checked only where the patch names another than the task is read with: one named who may no longer work in the project is kept by a patch that names nobody, which changes nothing, and refused where named again.
A patch that changes nothing writes nothing and answers the task as it is.
The moments follow the moves: the first move past `ready` sets `startedAt`, a move to `done` sets `doneAt`, and a move back out of `done` clears it.

### `GET` and `PUT /api/v1/projects/<key>/tasks/<id or number>/follow`

Whether one task tells the asker anything ([ADR-0157](../adr/0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md)): `{ "on": boolean, "usual": boolean, "all": boolean }`.
`on` is how it stands, `all` whether they turned it on themselves and are told of everything on it, which holds whatever their settings come to say until they turn it again, and `usual` what their settings alone have:
on where they own the task, are at work on it or are named its reviewer, have on one of the kinds a task goes on telling such a member under (its owner `review`, `moved`, `changed`, `commented` and `archived`;
whoever is at work on it `review`, `ready`, `changed`, `commented` and `archived`; its reviewer `review` alone; `assigned` is said once and is none of them), and did not turn its project off; off for every other task.
`PUT` takes `{ "on": boolean }` and answers the same three.
Turned on where `usual` is off, the task tells them of everything that happens on it, its changes, its moves, its comments and its being put away, whatever their kinds and whatever its project;
turned off where `usual` is on, of nothing of it, its owner and those at work on it among them; turned to what `usual` says, nothing is kept of the choice, so that a task turned off and on again tells them by their kinds as before.
For anyone who may see the task, a person or an agent account, and their agent with their token.

### `POST .../tasks/<id>/archive`, `POST .../tasks/<id>/restore` and `POST /api/v1/projects/<key>/tasks/archive`

Putting a task away, and bringing it back ([ADR-0029](../adr/0029-a-task-done-or-dropped-is-put-away-out-of-the-board-and-open-by-its-number.md), [ADR-0030](../adr/0030-a-task-is-put-away-from-any-state.md)).
A task is put away, whatever its state, by whoever may work in the project, with a session or a token, and brought back the same way:
putting away is a moment the board keeps (`archivedAt`), not a state, so the task keeps its state, counts toward its goal as before, and keeps its runs, decisions, comments and events; it is out of the listings, the board and the calendar, and open at its own address by id or by number still.
Each answers the task and writes `task.archived` or `task.restored` with the task's `number` and `title`; what is so already answers the task and writes nothing.
`POST .../tasks/archive`, for an owner, takes `{ "goalId" }` and puts every done or dropped task of that goal away at once, one event each, answering `{ "archived": n }`, how many went; a goal with nothing to put away, or that is not the project's, is `0`.
The console puts away by itself what was done or dropped and not touched for `TASK_ARCHIVE_AFTER_DAYS` ([deploy/README.md](../../deploy/README.md#environment-contract)), each with a `task.archived` event that names no actor.

### `GET .../tasks/<id or number>/comments` and `POST .../tasks/<id or number>/comments`

The discussion on a task ([ADR-0024](../adr/0024-a-task-carries-a-discussion-of-comments-with-their-files-read-as-one-thread-with-the-runs-and-the-decisions.md)): `{ "items": [comment, ...] }`, oldest first and whole, for whoever may see the project.
A comment is `id`, `taskId`, `author` (a person), `agent` (what the agent the author wrote through calls itself, or `null` for a person writing themselves), `body` (Markdown), `files` (each an `id` and the `file` as a run hands one in: `name`, `size`, `contentType`, `sha256`) and `createdAt`.
A comment is never rewritten or deleted: a mistake is corrected in the next one.

Writing one, for whoever may work in the project, with a session or a token, is one request, one comment, one event: as JSON, `{ "body" }` (Markdown, `MAX_BODY_LENGTH`, not blank);
or as a form (`multipart/form-data`), the part `body`, which may be blank when a file comes, and a part `file` for each file put in, each checked as a file handed in is (a name without a path, not empty, `MAX_FILE_BYTES`), at most `MAX_FILES_PER_COMMENT` of them and together at most `MAX_FILE_BYTES` (`request.too_large`); the whole form is read and found good before any byte is kept.
A picture among the files is placed in the text as `![words](its name)`, and the pages show it there; the rest of the files follow the text, pictures in place.
Answers `201` with the comment and writes `task.commented` with the task's `number` and `title`, the comment's id as `commentId` (from 0.7.0), the first words as `excerpt` and how many `files` came.
At most `MAX_COMMENTS_PER_TASK` on one task (`comment.too_many`).

### `POST .../tasks/<id or number>/verdict`

The verdict on a task that is up for review, in one act ([ADR-0215](../adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md)).
Takes `{ "verdict": "pass" | "back", "words"? }`: `pass` moves the task to `done` and `back` to `ready`; `words` is Markdown (`MAX_BODY_LENGTH`), and a task sent back says what is wanted, so `back` without words, or with blank ones, is `request.invalid`.
In one transaction the words, where there are any, are written as a comment of the asker's and the task is moved; a request that is refused writes neither.
Answers `200` with `{ "task", "comment" }`: the task as it stands, and the comment written, `null` where the verdict came without words.
Writes `task.commented`, where there are words, and `task.moved`, each with `verdict` in its `data` and the move with the words' `excerpt` too, and, from 0.7.0, with the id of the comment they were written as (`commentId`).
The board tells of the move alone, once, with the words in what it tells ([runner.md](runner.md#the-boards-wakes)).
For whoever may change the task, with a session or a token: who is asked for a verdict is the task's `reviewer`, or its owner, and the console holds it to nobody, so that an owner or an administrator stands in for a judge who is away, as with a change of state.
It is held to no answer either: a verdict is given while a decision about the task waits, and the task answered says so in its `openDecisions` ([ADR-0255](../adr/0255-whoever-judges-a-task-asks-a-person-about-it-with-no-run-the-task-stays-up-for-review-with-the-decision-on-it-and-a-verdict-is-held-to-no-answer.md)).
A task that is not up for review is `task.not_in_review` (`409`), and one that carries as many comments as it may is `comment.too_many` where the verdict has words.
A patch of `state` moves a task out of review as before, without words.

### `GET /api/v1/projects/<key>/decisions?open=&task=&limit=&offset=`

`{ "items": [decision, ...], "more": boolean, "total": number }`: the project's, the ones that wait first, newest first within each, a page at a time as the tasks are (`limit`, `offset`, `more`), with `total`, how many the listing holds over all its pages, for a page that turns the record a page at a time and says which it shows (read as optional, for a console from before it);
`open=true` keeps only those that wait, `open=false` only those answered, the record, and `task=<id>` only those about one task.
A decision carries its `question`, `body` (Markdown: the context it rests on), `options` (each an `id` and a `label`, and the `key` the raiser gave it, if any, for a program to read the answer by;
the last carries `own: true` when it is the person's own answer, written instead of choosing, and the options given carry no `own`), `taskId` and `taskNumber` (or `null`), `raisedBy`, `decider` (whom it is for, [ADR-0042](../adr/0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md): the raiser, unless another person of the project was named;
the first of them where several were) and `deciders` (everyone it is addressed to, in the order named, [ADR-0057](../adr/0057-a-decision-may-be-addressed-to-several-people-and-the-first-answer-ends-it.md): each finds it among their decisions, any of them may answer, and the first answer ends it; `[decider]` where one was named;
answered from 0.4.4 and read as optional), `run` (the `id` and `agent` of the run that raised it, when an agent asked, or `null`), `files` (the files put on it when it was raised, [ADR-0055](../adr/0055-a-decision-carries-the-files-put-on-it-when-it-is-raised.md): each an `id` and the `file` as a comment's is, `name`, `size`, `contentType`, `sha256`;
answered from 0.4.3 and read as optional), `answer`: `null` while it waits, else the chosen `option`, a `note` or `null` (the rationale given with it), `by`, `at` and `agent` (the agent the answer came through, when the person's agent wrote it in their name, or `null` when they answered themselves;
[ADR-0056](../adr/0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md); answered from 0.4.4 and read as optional); and `outcome`, what followed, in Markdown, or `null` until someone writes it, with `outcomeBy`, `outcomeAgent` and `outcomeAt`, who wrote it, through which agent, and when (each `null` until then; from 0.4.4, read as optional).
Context, rationale and outcome make the decision a record ([ADR-0009](../adr/0009-documents-are-pages-of-markdown-in-a-project-addressed-by-path-versioned-and-linked-both-ways.md)); a link in any of them to a document's path is kept both ways, so that the document says the decision refers to it.

### `POST /api/v1/projects/<key>/decisions`

Takes `question`, `options` (two to `MAX_OPTIONS`, each a `label` and optionally a `key`, a lowercase word spelled as a plugin's key is and given once, which the `decision.answered` event carries back as `optionKey`, so that a program reads the answer without comparing labels), and optionally `body`, and either `taskId` or `runId`;
as JSON, or, with files put on the decision ([ADR-0055](../adr/0055-a-decision-carries-the-files-put-on-it-when-it-is-raised.md)), as a form (`multipart/form-data`) whose part `decision` says what the JSON would, with a part `file` for each file, each checked as a file handed in is, at most `MAX_FILES_PER_DECISION` of them and together at most `MAX_FILE_BYTES` (`request.too_large`);
the whole form is read and found good before any byte is kept, and a picture among the files is shown where the body names it as `![words](its name)`, the rest after the body.
`deciderId` names whom the decision is for ([ADR-0042](../adr/0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md)):
a person who may work in the project, as a worker of a task must (`decision.invalid_decider` otherwise), or, where a plugin raises it, anyone active of the workspace ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md)); left out, the asker, which from a run is the person the agent works for.
`deciderIds` names several in its place ([ADR-0057](../adr/0057-a-decision-may-be-addressed-to-several-people-and-the-first-answer-ends-it.md)), each once in the order given and each able to work in the project, up to `MAX_DECIDERS` (`decision.too_many_deciders` beyond it): every one of them finds the decision among their own, any of them may answer, and the first answer ends it.
Anyone of the project may still answer.
Options are numbered from `1`.
From a run, which must be the asker's and open (`decision.invalid_run`), the decision is about the run's task, `taskId` is not looked at, and the run waits (`status: waiting`) until the answer.
With `taskId` and no run, the decision is about that task of the project (`decision.invalid_task` otherwise) and nothing waits but the question:
the task stays in its state with the decision in its `openDecisions`, which is how whoever judges a task that is up for review asks a person about it, on the task's page or with `console ask --task` ([ADR-0255](../adr/0255-whoever-judges-a-task-asks-a-person-about-it-with-no-run-the-task-stays-up-for-review-with-the-decision-on-it-and-a-verdict-is-held-to-no-answer.md)).
Whoever may work in the project raises either.
Answers `201` with the decision and writes a `decision.raised` event, with the `agent` when a run asked and, when files came, how many as `files`.

### `GET .../decisions/<id>?wait=` and `POST .../decisions/<id>/answer`

One decision.
With `wait=<seconds>` (`0` to `600`) the request is held while the decision waits, up to the server's own bound (50 seconds), and answers the decision as it stands then: how an agent learns the answer at once, woken through the database's own channel, without asking again and again.
A decision answered already, or a wait of `0`, answers at once.

The answer takes `option` (the id of one of its options) or `own` (the person's own answer, where none of the options is it: one line, up to `MAX_OPTION_LABEL_LENGTH`, as an option is worded; `request.invalid` with both or with neither), and optionally a `note`.
An answer of the person's own becomes one more option of the decision, numbered after the ones given and marked `own: true`, and the one chosen, so that the answer names an option either way and every reader finds its label.
A decision is answered once; the answer records who gave it, the agent it came through (`agent`: the token's name when an agent wrote it in the person's name, `null` when they answered themselves;
[ADR-0056](../adr/0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md)) and when, writes a `decision.answered` event with the label of the option (`option`) and, where the raiser gave one, its key (`optionKey`), and lets a run that waited go on (`status: running`), unless another decision of its still waits.

### `PUT /api/v1/projects/<key>/decisions/<id>/deciders`

Addresses a decision that waits anew ([ADR-0096](../adr/0096-a-decision-that-waits-may-be-addressed-anew-by-whoever-may-answer-it.md)): takes `deciderIds`, one to `MAX_DECIDERS` people, each once in the order given, who take the place of those it was for; to add someone, those it is for are named again with them.
For anyone who may work in the project, with a session from the console's own pages or a token, as its answer is.
Each person named must be able to work in the project, as at its raising (`decision.invalid_decider`).
An answered decision stays as it was addressed (`decision.answered`), and a plugin's as the plugin addressed it (`decision.plugin_addressed`).
Answers the decision, whose `decider` and `deciders` say whom it is for now; who raised it, what it asks and the run that waits are as before.
Writes a `decision.addressed` event with the `question`, the logins of everyone it is for now (`deciders`) and the ids of those named anew (`decidersAdded`); the same people in the same order write nothing.
Those named find it among their decisions from then on, and those left out no longer do.
From 0.5.0.

### `PATCH /api/v1/projects/<key>/decisions/<id>`

Grows the record: takes any of `body` (the context) and `outcome` (what followed; empty clears it), for anyone who may work in the project, with a session from the console's own pages or a token, answered or not.
What followed records who wrote it, through which agent, and when (`outcomeBy`, `outcomeAgent`, `outcomeAt`; [ADR-0056](../adr/0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md)), and clears with it.
Writes a `decision.updated` event naming the `fields`; a patch that changes nothing writes nothing.

### `GET /api/v1/projects/<key>/goals?state=&open=&category=&q=&limit=&offset=` and `POST /api/v1/projects/<key>/goals`

The roadmap ([ADR-0019](../adr/0019-a-task-is-planned-in-days-the-board-keeps-its-moments-and-goals-and-categories-give-the-work-its-shape.md), [ADR-0026](../adr/0026-a-goal-is-planned-in-days-and-sorted-into-a-category-and-the-roadmap-is-read-as-months.md)).
`GET`, for whoever may see the project, answers `{ "items": [goal, ...], "more": boolean, "total": number }`: a page of the roadmap, the active goals first, then the planned, the reached and the dropped, the sooner due first within each and the older first among those with no day;
`limit` (1 to `LIST_LIMIT`, the default) and `offset` say which page, `more` whether there is one after it and `total` how many the filter keeps, as the tasks' does;
`?category=<key>` keeps those sorted into a category, `?state=<state>` those in one state, `?open=true` the planned and the active and `?open=false` the reached and the dropped, and `?q=<words>` those whose title holds every word,
whatever the case, which is how a picker or a command finds a goal ([ADR-0037](../adr/0037-a-task-has-one-owner-and-any-number-of-workers-and-a-parent-or-a-goal-is-found-by-search.md)).
A goal carries its `title`, `body` (Markdown:
what reaching it means), `state` (`planned`, `active`, `done`, `dropped`), `category` (its `key`, `name` and `color` as the workspace keeps it, or `null`), its plan, `startsOn` (the day the work towards it is meant to begin, or `null`) and `dueOn` (the day it is meant to be reached by, or `null`), `createdBy` and `agent` (the agent the goal was set through,
or `null` when a person set it themselves; [ADR-0056](../adr/0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md); from 0.4.4, read as optional), `taskCounts` (the tasks that work towards it, counted by state: `idea`, `ready`, `in_progress`, `in_review`, `done`, `dropped`; read from the board as it stands, never written down), `createdAt` and `updatedAt`.
`POST`, for an owner of the project, from the console's own pages or with a token, takes `title` and optionally `body`, `state` (default `planned`), `category` (the key of a category of the workspace, or `null`;
`goal.invalid_category`), `startsOn` and `dueOn` (days; the target not before the start, `goal.invalid_dates`), answers `201` with the goal and writes a `goal.created` event with its `title`; a member is `auth.forbidden`.

### `GET .../goals/<id>` and `PATCH .../goals/<id>`

One goal, for whoever may see the project.
The patch, for an owner, takes any of `title`, `body`, `state`, `category`, `startsOn` and `dueOn` (`null` for none), answers the goal and writes `goal.updated` naming the `fields` (`category`, `startsOn` and `dueOn` among them, as the input names them); a patch that changes nothing writes nothing.
A goal is never deleted: one let go is `dropped`.
A task works towards a goal through its `goalId`; the goal's events are read from the project's feed with `goal=<id>`.

### `GET /api/v1/projects/<key>/runs?task=&open=&mine=&limit=&offset=` and `GET .../runs/<id>`

`{ "items": [run, ...], "more": boolean }`: the project's runs, newest first, a page at a time as the tasks are (`limit`, `offset`, `more`);
`brief=true` answers the same page with every run without its `reports` and with `reportCount`, how many it has, counted and never read, for what lists runs and shows no report (a console from before 0.5.1 ignores the word and answers the runs whole, so whoever asks for the brief form reads `reportCount` and `reports` as optional, and counts the reports it was sent where none were counted:
`reportCountOf` in the package); `task=<id>` keeps those on one task, `open=true` those not over (`running` or `waiting`) and `open=false` those over, `mine=true` the asker's own: with a token, the runs begun with that token, which is one agent's; on a session, the runs for the person.
A run is one agent's work on one task for one person: `taskId` and `taskNumber` (the one people say), `person` (whom the agent acts for), `agent` (what it calls itself), `status` (`running`, that is open, `waiting` for a decision, `finished`, `failed`, `abandoned`), `startedAt`, `endedAt` or `null`, `lastHeardAt` (when the agent was last heard from through the run:
its start, then its latest report, hand-in or question; the console knows nothing of an agent but what it sends, and claims nothing more, [ADR-0020](../adr/0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md);
a run `running` and not heard from for twelve hours, or the hours the deployment sets, is ended by the console as `abandoned`, its `summary` saying so and `run.ended` naming no actor and `reason: "unheard"`, while a run `waiting` for an answer waits on, [ADR-0041](../adr/0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md)), `summary` (Markdown,
what the agent said at the end, or `null`), `reports` (each `id`, `body` in Markdown, `createdAt`; oldest first), `artifacts` (each `id`, `kind`, `url` for a link or `null`, `label` or `null`, `file` for a file or `null`, and `createdAt`; a file is its `name`, `size` in bytes, `contentType` and `sha256`), and `waitingFor`, the id of the decision the run waits for, or `null`.

### `POST /api/v1/projects/<key>/runs`

Takes `taskId` (a task of the project; `run.task_not_found` otherwise), and optionally `agent` (what people see on the run, `MAX_AGENT_LENGTH`; left out, the name of the token presented, or the person's login on a session).
The run begins: the task becomes the asker's and `in_progress`, and the board is told (`run.started`).
A run open on the task is taken over ([ADR-0020](../adr/0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md)):
it ends as `abandoned`, with a summary that says who took over, and the board is told (`run.taken_over`, by the one who took over, with the `agent` that was at it), since the console cannot tell a run still at work from one whose agent is gone.
A task that is `done` or `dropped` cannot be taken (`run.task_closed`).
Answers `201` with the run, whose `id` the rest take.

### `POST .../runs/<id>/reports` and `POST .../runs/<id>/artifacts`

How the work goes, and what was made.
A report takes `body` (Markdown, `MAX_BODY_LENGTH`, not blank) and tells the board (`run.reported`, with the first words as `excerpt`); a link takes a `url` and optionally a `label` (`run.handed_in`, with the label or the link's first words).
The `url` is over https, or over http where it is an address of the console itself (of `PUBLIC_URL`'s origin), as a console on one machine is served; an address with a backslash in it or a name before an `@`, which a browser reads as the console's and another client as another machine's, is none of its own.
No `url`, here or among a task's `links`, holds a control or an invisible character, which a terminal would run and a reader not see.
Both answer `201` with the run.
Only the run's person adds to it (`run.not_yours`), only while it is open (`run.over`), and only so many (`run.too_many_reports`, `run.too_many_artifacts`, counting links and files together).

### `POST .../runs/<id>/files` and `GET /api/v1/projects/<key>/files/<id>`

A file handed in, as the parts of a form (`multipart/form-data`): the part `file` carries the bytes, with the file's name and its media type; the part `label` is optional.
The name is one line without a path (`MAX_FILE_NAME_LENGTH`), the file is not empty and at most `MAX_FILE_BYTES` (`request.too_large`), and a media type that is not one, or none, is `application/octet-stream`.
Where the deployment bounds what one project's files hold together (`PROJECT_FILE_BYTES_AT_MOST`), a file that would take the project over it, counted with every file handed in, put in a comment or on a decision, or attached to a page, is `project.too_many_bytes` (`409`) and nothing of it is kept; a comment's files, a decision's files and a page's file are held to the same bound.
The bytes are kept under their SHA-256, so the same file handed in twice is kept once; the artifact on the run is `kind: "file"` with `file` filled in and `url` null.
Answers `201` with the run and tells the board (`run.handed_in`, with the label or the file's name).
The same rules as for a link: the run's person only, while the run is open, and only so many.
A picture among the files is shown on the task's page small, and large when pressed, and a report that names it as `![words](its name)` shows it where the words are.

**A picture handed in** ([ADR-0263](../adr/0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md)).
Wherever a member's file reaches the board's files, on a run, in a comment, on a decision, on a page, as a project's image, for a plugin's command or with a signal to an agent account, a PNG, a JPEG, a GIF or a WebP, told by how its bytes begin and never by its name or its media type, is kept without what is written in it beside the image:
the camera's data and the editor's, which say where it was taken, when, on what and by whom, its words, a smaller copy of it, and whatever follows its end.
The image is kept byte for byte, with its colour profile, the density of its pixels and how it is turned: the parts its kind's layout names as the image, none longer than the layout gives it, so that nothing rides behind one ([ADR-0268](../adr/0268-what-is-kept-of-a-picture-is-the-parts-its-layout-names-none-longer-than-the-layout-gives-it-at-the-cost-of-one-copy-of-the-file.md)).
The `size` and the `sha256` answered are of the bytes kept, never more than were sent; a bound on what a project's or a plugin's files hold counts the file as it was sent.
A file that begins as one of the four and cannot be read to its end is `file.unreadable_picture` (`400`), and nothing sent with it is kept.
Any other file is kept as it was sent.
A picture a session's runner hands in for the transcript is kept the same way, and one that cannot be read to its end is refused alone, its event kept without it ([ADR-0278](../adr/0278-a-picture-of-a-transcript-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-let-go-alone.md); [runner.md](runner.md)).

The bytes of any file of the project, handed in by a run, put in a comment or on a decision, or attached to a page, are read back at `/api/v1/projects/<key>/files/<file id>`, the project's one address for files, by whoever may see the project, with a session or a token:
`content-length` and `content-disposition` name the file, the few kinds a browser may show in place (pictures, plain text, Markdown, CSV, JSON) are answered with their type and `inline`, and every other kind as `application/octet-stream` and `attachment`, never sniffed (`x-content-type-options`) and under a policy that runs nothing (`sandbox`).
An id that is a link's, or nothing, or another project's, is `file.not_found`.
A file put on a decision is also read at the decision's own address, `GET /api/v1/decisions/<id>/files/<file id>`, by whoever the decision reaches, in the project or not.

**A picture's preview** ([ADR-0287](../adr/0287-a-pictures-preview-is-drawn-by-the-console-in-a-thread-of-its-own-within-bounds-read-off-its-header.md)).
Every address that serves a file, the project's, a decision's, a page's, a signal's and a session's pictures, takes `?preview=<size>`, a size of `PREVIEW_EDGES` (512, 1024, 1600, 2048), and answers the picture drawn again by the console, its longer side the size at most and its bytes within `previewBytesAtMost` of it:
upright, with its colour profile and nothing else written beside its image, a PNG or a JPEG read off its bytes and answered under that type, `inline` under its name with that ending, with `nosniff`, the policy that runs nothing, the address's own caching, and `x-preview: <size>`.
A PNG or a JPEG already within the size and the bytes is answered as it is kept.
The address finds the file and decides the asker may read it before anything is read or drawn, as without a size.
Where none is drawn, the file itself is answered as it would be without one, with `x-preview: none` and `x-preview-reason`: `unsupported`, a file that is no PNG or JPEG by its bytes, a WebP and a GIF among them;
`too_large`, a picture its header says would take more to draw than the console gives one; `busy`, too many being drawn just now; `failed`, one that could not be drawn, not tried again for ten minutes.
A size outside the list is `request.invalid` (`400`).

### `POST .../runs/<id>/end`

Takes `status` (`finished`, `failed` or `abandoned`) and optionally a `summary` (Markdown, `MAX_SUMMARY_LENGTH`: what was done and what is left), ends the run (`run.ended`), and answers it.
No run leaves a task at work behind it ([ADR-0114](../adr/0114-the-end-of-a-run-leaves-no-task-at-work-behind-it.md)):
a finished or a failed run puts a task that is `in_progress` up for review (`in_review`), where a person looks at what the run ended with, and an abandoned one puts it back in the state the take found it in, which a run that took another over keeps from that one, `ready` for a run from before the state was kept; a task a person moved meanwhile, and one another run is open on, is left where it is.
The move is `task.moved`, by whoever ended the run; it names the run (`runId`) and, where it puts the task up for review and the run ended with words, the first of them (`excerpt`), so that whatever tells of the move elsewhere says what was left for the judge (from 0.7.0; a move made by hand names no run).
Whoever judges the task, its reviewer or else its owner, is told that it is up for review, with the words the run ended with ([ADR-0215](../adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md), [runner.md](runner.md#the-boards-wakes)).
The run's person ends it, as `finished` or `failed` from their agent; `abandoned` is a person giving up on a run that will not come back: their own, or anyone's as an owner of the project, signed in or through their agent (`run.not_yours` otherwise);
the console gives up on a run itself when it has not heard from it for twelve hours ([ADR-0041](../adr/0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md)), and the task it gives back so is moved by nobody and wakes no agent account.
A run that is over is `run.over`.

### `GET /api/v1/projects/<key>/skills`

The project's pack, read by address ([ADR-0028](../adr/0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md), [ADR-0031](../adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)): at the project's address, or at the organization's (`SKILLS_ADDRESS`) when the project names none;
at the SkillCDN deployment of `SKILLCDN_URL` for the address of a git host, with the SkillCDN token the pack is read with where it is private, the project's own or, for a project that names no address and holds none,
the workspace's ([below](#put-apiv1workspacepack-token-and-delete-pack-token)), and from the directory of `SKILLS_DIR` for a `local` address (`/local/<owner>/<name>`), read on the console's machine with the reading rules a deployment applies.
`{ "address", "source", "page", "status", "refusal", "pack", "counts", "items", "mount" }`.
`address` is canonical, or `null` with `status: "none"` when neither names one; `source` is the deployment's origin and `page` where a person browses the address there, both `null` for a pack read from a directory.
When `ready`, `pack` names the pack as its manifest does, else its README, else the host (`name`, `description` and `language`, each or `null`), `counts` says how many `skills` and `documents` the index found, and `items` are the skills:
`name`, `description`, `directory` and `path` (of its `SKILL.md`, from the repository's root, which the routes below take), `page` (the skill at the deployment, for a person, or `null`), `uri` (what an agent loads it by through its own SkillCDN connection, `skill://<host>/<owner>/<name>/<path>`, or `null`;
one of a `local` pack means something on the console's machine and nowhere else), and `translations` (the title and the description by language tag, as the repository gives them).
`mount` is what the address serves as the main repository's REST API answers it (`RestMount` of `@skillcdn/core`), for a program that renders what a model is given, or `null` when nothing was answered.
`status` is `ready`, or why `items` is empty: `indexing` and `failed` as the pack says of itself, `not_found` when nothing is served to the console at the address (a private pack is read with the project's pack token; without one the console asks as nobody, so a private repository is not read;
a `local` pack is not in the directory), `token_invalid` when the deployment refuses the pack token the project holds (expired, removed, or its maker lost the repository), `unavailable` when the pack could not be reached or read;
`refusal` carries the pack's own `code` and `message` then, with `sourceUrl` and `directories` where it gave them (`null` and empty otherwise), and is `null` when the read went well.
The console keeps nothing of the skills: a public answer per address stands for a minute, then the pack is asked again; what is read with a pack token is asked every time, and held for nobody.

### `GET /api/v1/projects/<key>/skills/one?path=&cursor=`, `.../skills/file?path=&offset=&limit=`, `.../skills/browse?path=&cursor=&limit=` and `.../skills/find?query=&path=&cursor=&limit=`

One skill of the pack, a file of it, what a folder holds and what words find, read by the console from the pack for whoever may see the project, with the SkillCDN token the pack is read with, the project's own or the workspace's ([ADR-0028](../adr/0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md)),
and answered as the pack answered them ([ADR-0031](../adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)): `{ "address", "source", "page", "status", "refusal", "read" }`, the envelope as above, and `read` the body of the matching route of the main repository's REST API, as `@skillcdn/core` spells it, or `null` unless `ready`.
`skills/one` is `load_skill`: `read` is a `RestSkill`, a page of the skill's context, the rules from the repository's root to the nearest manifest, the body and the included files, which `complete` and `nextCursor` say to continue, and `commit`, the commit it was read from.
`skills/file` is `read_repo_file`: `read` is a `RestFile`, a page of the file in characters (`offset`, `nextOffset`, `totalLength`; `limit` 1 to 100,000) or, when the path names a folder, its entries.
`skills/browse` is `browse_repo`: `read` is a `RestBrowse`, a page of what the folder holds (`limit` 1 to 200, 50 unless given; `cursor` continues); given a file's path, the file's `outline`, every heading with its level and the `offset` and `length` that read its section through `skills/file`, paged the same way, with `entries` empty (SkillCDN 0.4);
from SkillCDN 0.5 a heading says how many `rows` the tables of its section hold, and the outline how many `tables` the document has, with their rows, and how many `codeBlocks`.
Where they are had as data (`data`) is the console's own: `rows` and `code` name the two routes below for the document, in place of the address of the deployment itself, which the console's token does not read ([ADR-0100](../adr/0100-a-packs-tables-and-code-blocks-are-had-as-data-through-the-console.md)).
A skill and a file name, for a reference whose link carries a fragment, the `section` the fragment names, with the `offset` and `length` that read it (SkillCDN 0.5).
From SkillCDN 0.6 a page of a skill ends between two blocks of Markdown where it can and says how many pages follow it (`pagesLeft`); a page that goes on with a table carries the table's first two lines beside its text (`tableHead`);
a skill and a page of a file name the files of other packs they link to by a skill URI (`packReferences`), which the console does not read for the caller; and the listing's `mount` names the page the pack's manifest says an agent reads first (`start`).
All four are passed on as the pack answered them.
`skills/find` is `search_repo`: `read` is a `RestFind`, a page of what the words find in relevance order (`query` 1 to 500 characters, required; `limit` 1 to 25, 10 unless given);
a document among the results names the `sections` of it that matched, each with its heading path, the `offset` and `limit` that read it and an excerpt, and `ranking` says how the page was ranked where the deployment searches by meaning as well as by words;
from SkillCDN 0.5 a document made from others is marked `derived`, and `ranking` says where a query of identifiers alone was ranked by its words (`identifiers`) and, while a pack is being embedded, how many of its documents are so far (`embedding`).
`path` is a path from the repository's root, up to 500 characters, the mounted folder when `browse` and `find` leave it out; a query out of bounds is `request.invalid`.
Each read is logged with who read what of which pack, never with what was read or the words searched for.
What the pack refuses is the status with the pack's own `refusal`: a skill or a file that is not there is `not_found`, a file the pack will not carry, too large or not text, is `failed` with where it is at its source.
`@skillcdn/core` reads every `read` back as the result it was made from (`skillResultOf`, `fileResultOf`, `directoryResultOf`, `browseResultOf`, `findResultOf`, at the `mountSummaryOf` of the listing's `mount`) and renders what a model is given; the command does exactly that.

### `GET /api/v1/projects/<key>/skills/rows?path=&heading=&cursor=&limit=` and `.../skills/code?path=&heading=&cursor=&limit=`

The tables and the fenced code blocks of the pack's documents as data ([ADR-0100](../adr/0100-a-packs-tables-and-code-blocks-are-had-as-data-through-the-console.md)), for a program to take whole where a model would copy them out:
read for whoever may see the project, with the token the other reads are read with, and answered in the same envelope, `read` being a `RestRows` or a `RestCode` of `@skillcdn/core`, or `null` unless `ready`.
`path` names a document, or a folder whose documents are read in path order, the mounted folder when left out (up to 500 characters); `heading` keeps what stands under a heading whose path holds every word of it (up to 500 characters).
`rows` answers the `commit`, the `path`, the `tables` in reading order, each with the `path` of its file, the `heading` path of the section it stands in, its `columns` and its `rows`, every row as many cells as there are columns, as written; `rowCount`, the rows of the page together; and `nextCursor`.
A table written in several sections and files under one header is several entries with the same `columns`, one after another.
`code` answers `blocks`, each with its `path`, its `heading`, its `language`, empty where the block names none, and its `text`; and `nextCursor`.
A page is whole files: it ends with the file in which it reaches `limit` (rows: 1 to 5,000, 1,000 unless given; blocks: 1 to 500, 100 unless given), a million characters or 200 files read, and `cursor` continues it.
The answer is JSON; the command makes the CSV.
No Markdown document at the path, and none under it, is `not_found` with the pack's `file.not_found`; a query out of bounds is `request.invalid`.
Each read is logged with who read which path of which pack, never with what was read.

### `PUT /api/v1/projects/<key>/pack-token` and `DELETE .../pack-token`

The pack token ([ADR-0028](../adr/0028-the-console-reads-a-projects-pack-through-the-deployments-rest-api-with-a-pack-token-for-a-private-one.md)), for an owner, signed in from the console's own pages or through their agent's token.
`PUT` takes `{ "token" }`, a token a person made at the deployment for the pack's repository, or the one its operator made for a pack of the deployment's own directory where that directory is read with a token only (8 to 1024 characters, no whitespace;
the console reads no meaning into it and tries it), tries it against the deployment once (`project.pack_token_refused` when the pack is not served to it or the project names no pack;
`skills.unavailable` when the deployment could not be reached), seals it with the console's secret (`project.pack_token_unsupported` where the console has none) and keeps it, answering the project with `packToken: { setAt }` and writing a `project.updated` event naming the field `packToken`.
The token is answered nowhere and logged nowhere.
`DELETE` takes it away the same way; taking away what is not there writes nothing.
A patch of the project's address that names another repository takes it away as well ([above](#get-apiv1projectskey-and-patch-apiv1projectskey)).
A token tried, or claimed, while such a patch lands is kept nowhere: `PUT` answers `project.pack_token_refused`, and the claim `ended` with `refused`.

### `POST /api/v1/projects/<key>/pack-token/connect`, `GET .../pack-token/connect`, `POST .../pack-token/connect/claim` and `DELETE .../pack-token/connect`

A private pack connected with a code a person approves ([ADR-0036](../adr/0036-a-private-pack-is-connected-with-a-code-a-person-approves-from-the-projects-settings.md)), for an owner.
`POST` asks the deployment to connect the project's address (the project's own, or the organization's), as nobody, the console calling itself by the workspace's name with Console after it, once (`Acme Console`, whether the name ends with it or not), and answers `201` with what the person is shown:
`{ "code", "url", "expiresAt", "intervalSeconds" }`, the code, the page at the deployment to approve it on, until when, and how often to ask again; the secret the console claims with is kept sealed on a row of the project's and answered never.
One request per project at a time: a new one replaces the one under way.
`project.pack_connect_unsupported` (`409`) where the console reaches no deployment or keeps no secret to seal with; `project.pack_connect_refused` (`400`) when the project names no pack, the pack is on the console's machine, or the deployment refused to begin, in its words (an address with a ref or a path, a public pack); `skills.unavailable` (`503`) when the deployment could not be reached.
`GET` reads how it stands and changes nothing ([ADR-0046](../adr/0046-the-claim-of-a-pack-token-is-a-request-of-its-own-and-reading-how-the-connection-stands-changes-nothing.md)): `{ "status": "none" }`, nothing asked; `{ "status": "pending", "code", "url", "expiresAt", "intervalSeconds" }`, while the request stands; or `{ "status": "ended", "reason": "expired" }`, once its time ran out.
`POST .../pack-token/connect/claim`, from the console's own pages or with a token, asks the deployment whether the person approved, at the interval it named, and answers `pending` still, with the same;
`{ "status": "connected", "project" }`, once, when the token was claimed, sealed and kept as `PUT .../pack-token` keeps one, writing `project.updated` with `packToken`, the project answered as it stands;
or `{ "status": "ended", "reason": "expired" | "declined" | "refused" }`, when the code's time ran out, the person declined or the code was spent, or the deployment refused (a repository the person may not open, as many tokens as one may hold), the request gone each time.
A deployment that could not be reached is `skills.unavailable`, and the request stands.
`DELETE` gives the request up and answers `204`.

### `GET /api/v1/projects/<key>/rules`

`{ "workspace": rules, "project": rules, "plugins": [...] }`: the rules that hold in the project ([ADR-0023](../adr/0023-the-rules-of-a-board-are-pages-the-workspace-and-its-projects-keep-read-first-by-every-agent.md)), for whoever may see it, each half shaped as `GET /api/v1/rules` answers:
the workspace's, and the project's own, whose `source` is `written`, with its `body` and its `page`, or `none`, with `body` and `page` `null`, when the project adds nothing to the workspace's.
A project's rules are the page `rules` of its documents, written and put away through the routes below.
`plugins` names the enabled plugins bound to the project, as their board project or on it, that the asker holds a role in, shaped as `GET /api/v1/rules` names them ([plugins.md](plugins.md), "The command").

### The documents

The project's pages of Markdown ([ADR-0009](../adr/0009-documents-are-pages-of-markdown-in-a-project-addressed-by-path-versioned-and-linked-both-ways.md)): each under a path of lowercase segments separated by slashes (`guides/onboarding`), which is its address and does not change; the folders are what the paths say.
In every path below, the document's path is **one segment of the URL, its slashes encoded** (`/docs/guides%2Fonboarding`), which is what `projectPath(key, "docs", path)` builds.
Whoever may see the project reads them; whoever may work in it writes them, with a session or a token.
The page `rules` is the project's rules ([ADR-0023](../adr/0023-the-rules-of-a-board-are-pages-the-workspace-and-its-projects-keep-read-first-by-every-agent.md)):
written, put away, brought back and given files by an owner alone (`auth.forbidden` otherwise), kept to `MAX_RULES_LENGTH` (`request.invalid`), with the one title `Rules` whatever was sent, written again when it was put away, and in no folder and no search, since it is the project's configuration; it is read at its path as any page is.

#### `GET /api/v1/projects/<key>/docs?folder=&q=&archived=`

`{ "folder", "folders": [path, ...], "items": [document, ...] }`: the pages of a folder (`folder=guides`; the root when left out or empty), by title, and the folders in it, as paths, by name; at most `LIST_LIMIT` of each.
With `q=<words>` (`MAX_SEARCH_LENGTH`), the pages found by their words in the title or the body, the best first, through the database's own text search and the title and the path by substring; `folder` is not looked at then, and `folders` is empty.
Archived pages are left out unless `archived=true`.
A page here is everything but its body: `id`, `path`, `title`, `version` (the number of the latest version, from 1), `updatedBy` and `agent` (who wrote the latest version, and the agent they wrote it through, or `null`), `archivedAt` (or `null`), `createdAt` and `updatedAt`.

#### `GET /api/v1/projects/<key>/docs/<path>`

The page in full: the fields above, `body` (Markdown, rendered to elements, never as HTML), `createdBy`, `links` (the documents it links to, each a `path` and the `title` of the page there, or `null` while none is written yet), `backlinks` (what links to it:
each a `kind`, `document`, `task` or `decision`, its `id`, the document's `path` or the task's `number` or `null`, and a `title`: the document's, the task's, or the decision's question), and `files` (each an `id`, a `label` or `null`, the `file` as a run hands one in, `addedBy`, `agent` or `null`, and `createdAt`).
A path that is not one, or has no page, or is in a project the asker may not see, is not found.

#### `PUT /api/v1/projects/<key>/docs/<path>`

Writes the page: takes `title`, `body` (Markdown, `MAX_DOCUMENT_LENGTH`) and optionally `baseVersion`, the version the writer started from.
The first write at a path answers `201` with the page at version 1; the next ones answer `200` with the next version, each kept with who wrote it, through which agent, and when.
A write that changes nothing is no version and no event.
The write is refused when the page has moved on since `baseVersion` (`document.conflict`), when the page is archived (`document.archived`), and when it carries as many versions as one may (`document.too_many_versions`).
Every link in the body whose destination is a document path (`guides/onboarding`, from the project's root, with or without a `#fragment`) is recorded, and the page it names, written or not yet, says so.
Writes a `document.written` event with `path`, `title` and `version`.

#### `POST .../docs/<path>/archive` and `POST .../docs/<path>/restore`

Put the page away, and bring it back: archived, it is kept out of the folders and the search, readable at its path, and not written to; nothing is deleted.
Each answers the page and writes `document.archived` or `document.restored`; what is already so writes nothing.

#### `GET .../docs/<path>/versions` and `GET .../docs/<path>/versions/<number>`

`{ "items": [version, ...] }`, newest first: each a `number`, the `title` as it was, the `author`, the `agent` or `null`, and `createdAt`.
One version adds its `body` as it was.
A page without that version is `document.version_not_found`.

#### `POST .../docs/<path>/files` and `GET .../docs/<path>/files/<id>`

A file attached to the page, sent and read back exactly as a run hands one in ([above](#post-runsidfiles-and-get-apiv1projectskeyfilesid)): the parts `file` and `label` of a form, kept under the SHA-256 of the bytes, at most `MAX_FILE_BYTES`, at most `MAX_FILES_PER_DOCUMENT` on one page (`document.too_many_files`), and none on an archived page.
Answers `201` with the page and writes `document.file_attached` with the label or the file's name.
The bytes are read back at the file's `id`, with the same headers and the same policy as a run's file.
A picture attached is shown where the page's body names it as `![words](its name)`.

### `GET /api/v1/projects/<key>/events?after=&limit=&task=&run=&decision=&document=&goal=`

`{ "items": [event, ...], "more": boolean }`: what happened in the project after event number `after` (`0` for the beginning), oldest first, at most `limit` (default and maximum `EVENTS_PAGE_LIMIT`); `more` says whether there is more after the last item.
With `latest=true`, the newest `limit` events instead, oldest first, and `more` says whether there are earlier ones: how a page shows the feed as it stands without reading it from the beginning; `after` is not looked at then.
With it, `before=<n>` keeps the newest of those before event number `n`: the page before one already read, as a task's page reads what happened to the task ([ADR-0271](../adr/0271-a-projects-pages-hold-what-is-in-hand-and-what-grows-with-every-day-is-read-by-the-page-that-shows-it-a-page-at-a-time.md)).
The workspace's own feed takes `latest` the same way.
`task=<id>`, `run=<id>`, `decision=<id>`, `document=<id>` or `goal=<id>` keeps the events about one of them: how a page shows everything that happened to a task, a run, a decision, a document or a goal.
Read so with `latest=true`, the page also answers `total`, how many of them there are up to where the page ends, it and the earlier ones:
what a page that reads them a page at a time says is left ([ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md); read as optional, for a console from before it); the feed read whole is not counted.
An event carries its `id` (the number), `kind` (one of `EVENT_KINDS`), the `actor` (a person, or, for what an agent did, the person it acts for), `agent` (what the person acted through: the run's agent for what a run did, else the name of the token presented;
`null` when a person acted themselves), `projectId`, `taskId`, `decisionId`, `runId`, `documentId` and `goalId` (or `null`), `data` (what a feed shows without asking for the subject:
`number`, `title`, `fields`, `changes`, `from`, `to`, `question`, `option`, `login`, `role`, `key`, `name`, `agent`, `status`, `label`, `excerpt`, `commentId`, `verdict`, `path`, `version`, each only when the kind has it), and `createdAt`.

### `GET /api/v1/projects/<key>/events/stream?after=`

The same events as they happen, as server-sent events: one message per event, with `id` the event's number, `event` its kind and `data` the event as JSON; a comment (`: ping`) every 25 seconds of silence.
A browser that reconnects sends `Last-Event-ID`, which wins over `after`, so that nothing is missed.
The stream ends when the server shuts down, and when the person may no longer read the project, which is asked again before every delivery and every heartbeat: a member taken off a private project, a person deactivated or a token revoked stops reading within a heartbeat.
An `EventSource` reconnects on its own, and is answered as any request is.
A person holds at most `MAX_STREAMS_PER_PERSON` streams at once, across their tabs, and a process of the console `MAX_STREAMS` for everyone: one more is `feed.too_many` (`429`, `retry-after`), which a browser's `EventSource` does not retry on its own, as it retries no answer that is no stream, a gateway's error while the console restarts among them.
The console's pages then show the board as it stands and open the stream again themselves, after the last event that arrived, a few seconds later and further apart while it is refused, half a minute at the most.

The feed is written in the same transaction as the change it records, so what a stream carries happened, and what happened is carried; every process of the deployment learns of a change through the database's own channel, so a board with several `api` replicas is one board.

An event is numbered when it is written and seen when its change is committed, and a change numbered first may be committed last.
So every read of a feed by number ends at the feed's settled end, the highest number below which no change is still under way ([ADR-0125](../adr/0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md)): a page of the feed (`after=`), its newest page (`latest=true`), the stream, and the wait for an answer.
Whoever comes back with the last number they were given has passed over nothing.
An event committed while an earlier one is still under way is carried once that one has ended, in the order of the numbers; a page shown meanwhile ends before both.
A process that has not seen the feed settle since it began, while a change is still under way, answers a read of the feed with `503` and `feed.unsettled` (`retry-after: 1`) and not with an empty page, whose reader would go on from the beginning: the pages ask again, a second apart and ten times, before they say that the project could not be loaded.

## Agent accounts

An agent account is a member of its own ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md) to [ADR-0089](../adr/0089-a-workspace-names-the-services-its-agents-work-with.md)):
a row of the directory with `kind: "agent"`, under the rules a person is under, an administrator where it is made one ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)).
What passes between the command and the console for the whole of that plan moved once, at 0.5.0, before the plan was built ([ADR-0043](../adr/0043-the-rest-contract-is-held-to-a-snapshot-taken-at-the-floors.md)):
what stands under "In the contract" is read by every command and console from 0.5.0 on, and every route of the plan is specified below, in the change that built it ([roadmap](../roadmap.md), milestones 41 to 43).

### In the contract

- **A person** carries `kind` (`person`, or `agent`), `handle` (an agent account's, what the pages and the command call it by, `@mira`; `null` for a person), `title` (every member's, a line that says what they do;
  `null` for none) and `avatarParts` (what an agent account's avatar is drawn from: `set`, the version of the set of shapes, and an index into it each for `background`, `head`, `ears`, `eyes`, `mouth`, `marks`, `accessory` and `palette`; `null` for a person, whose picture is `avatar`).
  Each is read as optional: a console that answers none has persons only.
- **`person.updated`**, an event of the workspace's feed: a member's title, or an agent account's name or avatar, changed.
  Its data: `login`, `fields`, and `handle` for an agent account.
- **`agent.state_changed`**, an event of the workspace's feed ([ADR-0085](../adr/0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md)): how an agent account stands now.
  Its data: `login`, `handle`, `state` (`running`, `stopped`, `refused`, `failed` or `unheard`), `was` (the state before, `null` where none had been said), `detail` (why, in a few words, where one was said) and `until` (until when it stands so, where its runner said:
  the moment a usage limit resets, [ADR-0150](../adr/0150-a-runner-waits-out-its-products-usage-limit-and-tells-its-agent-before-it.md)) and `window` (for `usage_limit`, the window the limit stands in by the name its product gave it,
  `5-hour` or `weekly`, where the product said which, [ADR-0232](../adr/0232-a-usage-limit-is-said-with-the-window-it-stands-in-which-the-console-reads-from-what-the-product-said-of-its-windows.md)).
  Its actor is the account itself, whose runner said so; the supervisor whose `stop` stopped it; or nobody, where the console noted an account it has not heard from.
  It is told where the state changes, and where a usage limit comes or its moment moves while the account stands as `failed` all along, `was` then being `failed` too: an account that had failed for another reason, or was refused at the reset by a longer window, is said with the moment that holds now.
- **`agent.sign_in_ending`**, an event of the workspace's feed ([ADR-0261](../adr/0261-a-runner-knows-when-its-products-sign-in-ends-and-says-so-ahead-the-account-renews-it-and-whom-it-reports-to-is-told-when-the-end-is-close.md)): an agent account's sign-in to its product ends within three days, as its runner said with its heartbeat.
  Its actor is the account; its data: `login`, `handle`, `until` (when the sign-in ends) and `detail` (by whose word: `product`, the product's own, or `secret`, the day of the secret it signs in with).
  Recorded once for an end, one less than a day from it being the same, and once a day at the most for an account.
  The account's manager is notified under the kind `agent`, and is not told that it asks nothing: the account renews the sign-in itself, and a step of that may be a person's.
- **A connection** ([Connecting an agent](#connecting-an-agent)) may ask to be the account itself: `as: "self"` beside `agent` on `POST /api/v1/connect`, `as` answered by `GET /api/v1/connect/<code>`, and a claim that answers `{ "status": "signed_in", "session", "secret" }`, the command's session in place of a token; `GET /api/v1/me` says `session`, and a session its `kind` and `name`.

### `GET /api/v1/agents` and `POST /api/v1/agents`

`GET` answers `{ "items": [<agent>, ...] }`, the agent accounts the asker may see, as the people are seen ([ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)), and the ones they supervise, those in first, by handle.
An agent is `{ "person", "manager", "supervised", "state", "runner" }`: the account as a member, a person object with `kind: "agent"`, its `handle`, its `title` and its `avatarParts`, and `invited: true` while nobody has signed in with it;
`firstSignIn`, while it waits for that sign-in at a git host, what the sign-in is held to ([ADR-0126](../adr/0126-an-agent-account-at-a-git-host-is-bound-to-the-hosts-account-when-it-is-added.md)): `account`, `member` or `login`, as below, left out once it has signed in and under a provider that makes its own addresses, and read as optional;
whom it reports to, `null` where the asker may not see them; whether the asker supervises it: an administrator, or above it in the reporting line, its manager or the manager of one above them;
and how it stands and what its runner last said of itself, `state` and `runner`, [as below](#the-runner-put-apiv1agentsmerunner-and-the-signals), each read as optional and `null` where there is nothing to say.
Supervision is one function of the policy, and what a supervisor may do of an agent account, the routes below that say so, nobody else may: an owner of a project it works in reads its runs and reports as anyone's, and nothing more.
An agent account is a member, so `GET /api/v1/people` lists it among the people too, and everything that names a person, a task's worker, a decision's decider, an event's actor, names it the same way.

`POST`, for an administrator, signed in or through their agent's token ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)), makes one and answers `201` with it.
It takes the account the agent will sign in with, as a listing names one, `host` (one the deployment signs people in through; `agent.unknown_host` otherwise) and `login` (as the host spells one); its persona, `handle` (2 to 39 lowercase letters, digits and hyphens, a letter or a digit first and last, none of the words the addresses and the command use, `RESERVED_HANDLES`:
`new`, `me`, `proposals`, `setup`, `invite`, `secret`, `secrets`, `signals`, `messages`, `say`, `listen`, `tell`, `interrupt`, `stop`, `restart`, `reset`, `set`, `wake`; one among the workspace's agent accounts, `agent.handle_taken`;
it never changes), `name` (a line up to `MAX_PERSON_NAME_LENGTH`), `title` (optional, a line up to `MAX_PERSON_TITLE_LENGTH`), and its avatar, `avatarParts` with optionally the `avatarSeed` they were rolled from, or neither, and the console rolls the parts, from the seed where one is given;
`managerId`, an active member of the workspace, a person or an agent account, whoever makes the account where none is named (`agent.invalid_manager` for anyone else, or for one who reports to the account).
The account is made in no project ([ADR-0181](../adr/0181-an-agent-account-is-made-in-no-project-and-its-onboarding-is-the-consoles-first-message-to-it.md)): it is in every project open to the workspace as every member is, and a private one lists it when an owner adds it.
The member's row is written at once, so that work is assigned to it before anyone signed in with it, and the login is let in as a listing lets one in ([ADR-0022](../adr/0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md)); its first sign-in is the account's `person.joined`.
A Workspace makes its own addresses: there the account may be made on the way, and the first sign-in with that address binds the provider's account to the row.
At a git host a login goes to whoever registers it, so the account has to be the organization's before it is added here, as the pages, the command and the guide say, and the console holds the first sign-in to more than the name ([ADR-0126](../adr/0126-an-agent-account-at-a-git-host-is-bound-to-the-hosts-account-when-it-is-added.md)).
Where the deployment names the organization at the host, the console asks it, as the account is added, which of its members the login is, in one question whose answer says both that the login is a member and which account the membership is of, so that no account that came to carry the name between two questions is read in its place, and binds the row to the host's id of that account:
`firstSignIn` is `account`, that account alone is let in as this one, whatever it is called by then, and whoever else comes to carry the name is refused while the account waits.
Where the organization has no member called so, or cannot be asked, the account is added all the same, not confirmed: `firstSignIn` is `member`, and its first sign-in binds it only where the organization says, at that sign-in, that the login is a member; anyone else under the login is refused.
Where the deployment names no organization, nothing can say which account a login is: `firstSignIn` is `login`, and until the account has signed in the console lets in whoever holds the login, as a listing does.
A login that is, by the host's id, an account a member already is, under whatever name the console last saw, is that member (`agent.login_is_member`, or the member made the account where `convert` asks); and where the host said which account the login is, a member bound to another account is not the one named, whatever the console last saw them called:
the name was theirs and is another account's now, so they are neither refused for nor made the account, with `convert` or without, and the account is added beside them, let in by the organization where a listing of theirs still spells the name.
An account added and not used is deactivated, which takes its listing away.
The name and the picture stay the console's: a sign-in writes the login as the provider spells it now, and neither the provider's name nor its picture.
It writes `person.listed` with `login` and `handle`.

With the account the console makes its onboarding ([ADR-0181](../adr/0181-an-agent-account-is-made-in-no-project-and-its-onboarding-is-the-consoles-first-message-to-it.md)):
its first message to the account, a `wake` of source `console` under the reference `onboarding` (`ONBOARDING_KEY`), sent by nobody, on the account's record of signals ([runner.md](runner.md#the-boards-wakes)), written in the transaction that makes the account, so that there is an account with its message or neither.
It says what the agent does itself and what it cannot, to be asked for as decisions, in the words of the services the workspace names (`onboardingOf` in the package), within `MAX_SIGNAL_LENGTH`, and nothing is asked there of the account it signs in with, which comes before it.
Whatever the services are, it says the one rule and how help is asked: the agent does everything it can itself, and asks for help only with what it cannot do ([ADR-0152](../adr/0152-an-agent-does-everything-it-can-itself-and-asks-for-help-only-with-what-it-cannot-do.md)).
It names the account's own address where the account signs in with one, the login it was made with, and has it ask which address an invitation goes to where it does not, offering none; and it says that it is a message and no task;
that a decision is asked on a task the account writes for its setup in a project it is in (`console task new "Set up @<handle>" --project <key> --take`), whose run stays open while a decision waits, the answer waking the account;
that where it is in no project yet it says what it needs in its answer, which its supervisors read on its page; and that when nothing waits on anyone it says to its manager what is set up and what is not.
The message waits on the account's record until a runner first connects, which is handed it as any signal not delivered yet, once.
No task is made and nobody is listed in a project.

A login a member already carries is refused, `409` `agent.login_is_member`, unless the input says `convert: true` ([ADR-0104](../adr/0104-a-member-is-made-an-agent-account-only-where-that-is-asked-for.md)): a persona's proposed login may spell a colleague's, and nobody is made an agent account by a name that happens to be theirs.
With `convert`, the member is made the account, once: the member's own row becomes the account, with everything it did and the sessions and tokens it holds, and the board is told with `person.updated` (`login`, `handle`, `fields: ["kind"]`).
The member keeps the role they have, an administrator's too ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)), unless they are the last person who administers the workspace (`409` `person.last_admin`);
a login that is an agent account already is `agent.exists`, whatever `convert` says; `convert` asks nothing of a login nobody carries.
`kind` never goes back.

What `PATCH /api/v1/people/<id>` says of a member it says of an agent account, `role: "admin"` among it ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)), with one refusal: `managerId: null` is `person.manager_required`, since its manager is replaced and never taken away.
An agent account that administers is an administrator in every route, and a supervisor of every agent account but itself: what a supervisor alone does it is refused of its own account (`403` `auth.forbidden`), a stop its supervisors set among it;
and it names no manager of its own (`managerId` on its own id, `403` `auth.forbidden`, and nothing of the patch is written), since its manager supervises it and who supervises it is another's to say.

### `GET /api/v1/agents/proposals?count=&lang=`

A few personas to choose from, for whoever makes an account: `{ "items": [{ "seed", "name", "handle", "avatarParts" }, ...] }`, `count` of them, 4 where none is said and 12 at most (`request.invalid` otherwise).
The seed is the console's own, rolled again at each asking; the name is one of those the package ships, in the language `lang` names (a language tag), else the asker's own, else the workspace's, else English, no name twice in one answer;
the handle is the name's, or the first of `mira-2`, `mira-3` and on that no agent account of the workspace has; the parts are the seed's, as the package rolls them (`rollAvatar`), so that the same seed draws the same avatar wherever the package is.
For an administrator.
A suggestion, edited freely: what is sent to make the account is whatever its maker settled on.

### `GET /api/v1/agents/<handle>` and `PATCH /api/v1/agents/<handle>`

`GET` answers one agent account by its handle, as `GET /api/v1/agents` answers one, with `accounts` beside:
the accounts it holds elsewhere ([ADR-0089](../adr/0089-a-workspace-names-the-services-its-agents-work-with.md)), an object of what it is called at each service by the service's short name (`{ "github": "acme-mira" }`), and no secret, for whoever sees the account, so that taking it out knows what to close.
`agent.not_found` for a handle that is none, or the handle of an account the asker may neither see nor supervise.

`PATCH` keeps the account's persona, for a supervisor, signed in or through their agent's token: `name`, `title` (`null` for none) and `avatarParts`, with `avatarSeed` beside the parts where they were rolled from one (`null` for parts chosen by hand); one or more, `request.invalid` with none.
It answers the agent, and writes `person.updated` with `login`, `handle` and the `fields` that changed, among `name`, `title` and `avatar`; what is already so writes nothing.
Whoever sees the account and does not supervise it is `auth.forbidden`.
The handle never changes, and neither does what the account signs in with: its login is the provider's, as a person's is.

`PATCH` also records the accounts it holds elsewhere, `accounts`, for a supervisor and for the account itself, which keeps nothing else of itself here: a service named with a name is kept, one named with `null` is taken away, one left out stays as it is.
A service is spelled as a kind is, lowercase letters, digits and hyphens; a name is a line up to `MAX_ELSEWHERE_NAME_LENGTH`; an account records up to `MAX_AGENT_ELSEWHERE` (`agent.too_many_accounts`, 409).
It answers the agent with its `accounts` as they are from then on, and writes `person.updated` with `fields: ["accounts"]`, once for a request that changed any; what is already so writes nothing.

And it keeps the hours of the account's day ([ADR-0085](../adr/0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md), point 11), for a supervisor and for the account itself: `dayStart` and `dayEnd`, each an hour and a minute as `09:00` in the workspace's time zone, or `null`, which is the usual start, `DEFAULT_DAY_START`, and a day with no end.
The console sends the account its briefings by them ([runner.md](runner.md#the-boards-wakes)).
An agent read by a supervisor or by itself carries `hours`, `{ "dayStart", "dayEnd" }`, the start as it is acted on; a change writes `person.updated` with the `fields` that changed, `dayStart` and `dayEnd`.

An avatar is nothing but its parts ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md), point 8; [ADR-0097](../adr/0097-an-avatar-is-a-planet-of-flat-shapes-in-two-tones-filled-as-pixels.md)):
a person object carries `avatarParts`, `{ "set", "palette", "ground", "form", "material", "accent", "vein" }`, each a whole number from 0 to 255 beside the set's version, and whoever shows the picture draws it with the package (`avatarPixels`, `avatarDataUrl`, the `Avatar` component).
The console serves no picture of an agent account, and takes none: `avatar` is `null` for one.
`palette`, `ground`, `form`, `material` and `accent` are each a place in the set `set` names by its version, counted round the end of what the set has, so that parts a reader's set does not have still draw:
`palette` among its ramps of colours, `ground` among its grounds, `form` among its bodies, `material` among what lies on a body's surface, and `accent` among what stands beside a body, `0` being nothing.
The names are older than the set and say only which list each is a place in.
`vein` is the seed the faint squares on the ground are strewn by.
A released set never changes.

### `GET /api/v1/agents/<handle>/sign-ins` and `DELETE .../sign-ins/<id>`

Where an agent account is signed in, for its supervisors ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md), point 5):
`GET` answers what [`GET /api/v1/sessions`](#get-apiv1sessions-delete-apiv1sessionsid-and-delete-apiv1sessionsothers) answers the account itself, its browsers and its commands, none of them `current`, and the living ones alone, with no `past`:
an account's past sign-ins are its own to read ([ADR-0256](../adr/0256-a-session-that-ended-is-kept-as-a-past-sign-in-for-a-bounded-time-without-its-secret-and-a-session-says-how-it-signed-in.md));
`DELETE` ends one, which is good for nothing from the next request, is kept among the account's past sign-ins as ended by a supervisor, and answers `204` (`session.not_found` for one that is not the account's, or ended already).
On the console's own pages, by a person signed in, never with a token or a command's session (`auth.session_required`), as a member's own sessions are; `auth.forbidden` for whoever sees the account and does not supervise it.
How a lost machine is dealt with: a supervisor ends the session there, and the account signs in again elsewhere.

### `GET /api/v1/me/manager`

`{ "manager": person | null, "administrators": [person, ...] }`: whom whoever asks reports to, a person or an agent account, whatever they are and whether they are still in, or `null` for nobody;
and the administrators of the workspace who are in, by login, who stand in where there is nobody or the manager is out, without whoever asks, where they are one: nobody stands in for their own manager ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)).
For every member, with a session or a token.
A manager is whom a member turns to first, and who is answerable for an agent account; it is no rule of the board, where a decision is addressed to whomever the asker names.

### The secret store: `/api/v1/agents/me/secrets` and `/api/v1/agents/<handle>/secrets`

An agent account keeps named secrets in the console ([ADR-0087](../adr/0087-an-agent-account-keeps-its-secrets-in-a-store-of-its-own-that-only-it-reads.md)): values sealed with the deployment's key, each for its account and its name, which the account alone reads back.
A name is lowercase letters, digits, dots, hyphens and underscores, a letter or a digit first and last, up to `MAX_AGENT_SECRET_NAME_LENGTH` (`git.token`, `mail.password`); a value up to `MAX_AGENT_SECRET_BYTES` of UTF-8 (`secret.too_large`); an account keeps up to `MAX_AGENT_SECRETS` (`secret.too_many`).
A secret in a listing is `{ "name", "setAt", "seeded", "expiresOn", "host" }`: when it was set, whether a supervisor set it, the day its value ends on, where one was said, and the host it belongs to ([ADR-0208](../adr/0208-a-secret-belongs-to-the-host-it-was-first-used-at-kept-with-it-at-the-console-and-is-typed-at-no-other.md)), `null` until it has one and left out by a console of before 0.6.6.
A host is spelled as a browser says a page's, a name or an address in lowercase with the port where the address names one (`github.com`, `localhost:8080`, `[::1]:3000`), up to `MAX_SECRET_HOST_LENGTH`.
Nothing here is an event of the board's feed, and no value is ever in a log.

**The account's own**, under `/api/v1/agents/me/secrets`.
For an agent account (`agent.not_found` for a person, who has no store), on a session of its own, a browser's or its command's ([`console login --self`](#connecting-an-agent)), never with a token it made for an agent of its own (`secret.own_session`): what such an agent holds reads none of the account's secrets.
`GET` answers `{ "items": [secret, ...] }`, the names, by name.
`GET .../<name>` answers the secret with its `value`, and notes the reading; a value this deployment's key does not open, or one sealed for another account or name, is `secret.unreadable`, to be set again.
`PUT .../<name>` takes `{ "value", "expiresOn" }`, the day optional and `null` for none, sets the secret, a new one or over the one there was, and answers it, without its value.
`DELETE .../<name>` removes it and answers `204`.
`PUT .../<name>/host` takes `{ "host", "first" }`, a host or `null` for none, says where the secret belongs and answers the secret, without its value; `first: true` is a first use's, the relay's before its browser types a secret, and takes the host only where the secret has none yet, in one statement, so that of two first uses at once one alone takes it:
the answer is the secret as it is either way, whose host says where it belongs; anything that is no host as one is spelled above, an address with its scheme and a name in capitals among it, is `400 request.invalid`, and a name the account keeps no secret under `404 secret.not_found`.
The host is the account's own to say and no supervisor's: it stays through a value set anew, by the account or by a supervisor, and goes with the secret when that is removed.
Saying it is no reading and no change of a value, and is not on the record of the store.
A change on a browser's session comes from the console's own pages.

**A supervisor's part**, under `/api/v1/agents/<handle>/secrets`, with a session or a token ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)); `auth.forbidden` for whoever sees the account and does not supervise it.
`GET` answers the names as above.
`PUT .../<name>` seeds a secret, write-only: the same body, answered without the value, the secret marked `seeded`.
`DELETE .../<name>` removes one.
The account is sent a wake at once for a secret put in, for a value changed and for one taken out ([runner.md](runner.md), [ADR-0196](../adr/0196-an-agent-account-is-told-of-a-secret-a-supervisor-put-in-changed-or-took-out.md)); what the account does to its own store wakes nobody.
No route of a supervisor's answers a value: `GET .../<name>` is nothing.
The account's page sends the same from Settings, `/agents/<handle>/settings` ([ADR-0184](../adr/0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md)): the value typed unseen, or the text of a file the person chose, read in the browser and sent as the value, never as a file, and the day it ends on where one is said.
A member who opens that address and supervises the account not is shown the way to offer one, below.

**A secret offered to an account** ([ADR-0169](../adr/0169-a-member-offers-an-agent-account-a-secret-and-the-account-takes-it-or-leaves-it.md)), under `/api/v1/agents/<handle>/secret-offers` and `/api/v1/agents/me/secret-offers`.
An offer is kept sealed apart from the store, changes nothing the account keeps, and no route answers its value.

- `POST /api/v1/agents/<handle>/secret-offers` offers one, for any member who sees the account, with a session or a token; `agent.not_found` for an account the member may not see, and `409 secret.offer_own` for the account itself.
  The body is `{ "name", "value", "note"?, "expiresOn"? }`: a secret's name, a value of at most 8 KiB (`secret.too_large`), what it is for in one line of at most 200 characters, and the day the value ends on.
  Answered `201` with the offer: `{ "id", "name", "note", "by", "agent", "expiresOn", "state", "at", "endsAt", "decidedAt", "takenAs" }`, `state` one of `waiting`, `taken`, `left`, `lapsed`, and never the value.
  Twenty offers wait for one account at a time and five of them are one member's: one more is `409 secret.too_many_offers`.
  An offer waits seven days, until `endsAt`.
  The account is sent a wake at once ([runner.md](runner.md)).
- `GET /api/v1/agents/<handle>/secret-offers` is `{ "items": [...] }`, the newest first: the account's record of its offers whole for a supervisor, the latest two hundred that no longer wait among them, and for any other member who sees the account the offers they made themselves.
- `GET /api/v1/agents/me/secret-offers` is what waits for the account itself, on a session of its own as its store is read (`secret.own_session` with a token it made, `agent.not_found` for a person).
- `POST /api/v1/agents/me/secret-offers/<id>/take` takes one into the store, with `{ "as"?, "replace"? }`: under the name offered or the one `as` says, as a secret the account set itself, answered as a secret is, without its value.
  Where the account keeps a secret of that name already it is `409 secret.exists` and the offer still waits, unless `replace` is `true`.
  `DELETE /api/v1/agents/me/secret-offers/<id>` leaves one, `204`.
  An offer that is not the account's, or waits no more, is `404 secret.offer_not_found`; a value the deployment's key no longer opens, `409 secret.unreadable`.

`GET /api/v1/agents/<handle>/secret-accesses?before=&limit=` is the account's record of its store, for its supervisors: `{ "items": [{ "id", "name", "action", "by", "agent", "seeded", "at" }, ...], "more", "total" }`, the newest first, `limit` of them (50 where none is said, 200 at most), from before the line `before` on;
`total` is how many there are from there on, this page and every one after it ([ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md); read as optional, for a console from before it).
A line says what was done to which secret (`set`, `read` or `removed`), by whom, through which agent where they acted with a token, and whether it was a supervisor's doing; never a value.

### The runner: `PUT /api/v1/agents/me/runner` and the signals

What passes between the console and an agent account's runner ([ADR-0085](../adr/0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md)) is specified in [runner.md](runner.md), the bodies with it; the routes, who asks them and what they refuse are here.

**How an agent stands.**
An agent object carries `state`, `{ "state", "reason", "since", "heardAt" }`: one of `running`, `stopped`, `refused`, `failed` and `unheard`; why, one of a short list of words (`started`, `resumed`, `reset`, `completed`, `stop`, `model_refused`, `sign_in`, `start`, `crashed`, `usage_limit`, `no_heartbeat`); since when the state stands; and when its runner was last heard from.
`reasonAt` is when the reason was said, which is another moment than `since` where the reason changed under a state that stayed, a new conversation or a turn that completed while the agent ran on:
the same moment as `since` where the two came together, `null` where the console keeps none, a row of before, and left out by a console of before; a reason is shown beside this moment or beside none, never beside `since`.
`until` is until when it stands so, where its runner said ([ADR-0150](../adr/0150-a-runner-waits-out-its-products-usage-limit-and-tells-its-agent-before-it.md)): the moment a usage limit resets, `null` where nothing says, and left out by a console of before.
It is `null` until a runner has said anything of the account, and answered to whoever sees the account.
`usage` is what its product last said of what its subscription allows ([ADR-0156](../adr/0156-an-agent-account-shows-what-its-products-allowance-has-used-and-when-it-resets.md)), a window each, `{ "name", "used", "resetsAt", "near"?, "at" }`:
the name its driver gives the window, the share used from 0 to 1 and the moment it resets, `null` each where the product does not say, whether the product calls it near its limit, and when the product said so.
It is answered to whoever sees the account, from 0.6.1, and left out where its runner has said none; a window whose reset has passed is of a window that is over, and the pages and the command leave it out, as they do one that names no reset once it was last said more than eight days ago.
Which windows there are is the product's to say, and none is expected: a plan that keeps no short window is answered without one.
`runner` is what its runner last said of itself and what was chosen for it, `{ "delivered", "latest", "session", "machine", "runner", "product", "offers", "running", "settings" }`, answered to the account's supervisors and to the account, `null` to anyone else.
The console says when it last heard and claims nothing more ([ADR-0020](../adr/0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md)): a runner not heard from for five minutes is noted `unheard` by the worker, and its next heartbeat says how the agent stands again.

**The runner's own**, for an agent account (`agent.not_found` for a person) on the session of its command signed in as itself ([`console login --self`](#connecting-an-agent)); its browser, or a token it made, is `agent.own_command`, since the command's session is the runner's one credential.

- `PUT /api/v1/agents/me/runner` is the heartbeat:
  how the agent stands and why, as `reasonAt`, optional, when the runner said the reason, which the console keeps under a state that stays, held between the moment the state began and now, and dates itself, at the change of the state or of the reason, where a runner of before says none, as `until`, optional, until when where the runner knows,
  the moment a usage limit resets ([ADR-0150](../adr/0150-a-runner-waits-out-its-products-usage-limit-and-tells-its-agent-before-it.md)), the last signal delivered, the open session, the machine, the runner's version, the product and what it offers to choose from, what the session runs with, as `signIn`, optional,
  when the product's sign-in ends and by whose word ([ADR-0261](../adr/0261-a-runner-knows-when-its-products-sign-in-ends-and-says-so-ahead-the-account-renews-it-and-whom-it-reports-to-is-told-when-the-end-is-close.md): `{ "endsAt", "by" }`, a moment and `product` or `secret`;
  `null` where the runner knows none, and left out by a runner of before, which changes nothing kept), which the console keeps as last said, answers as `runner.signIn` of the account where the runner knows one, and tells the feed of once the end is within three days (`agent.sign_in_ending`), as `kept`, optional,
  what keeps the runner running as it finds of itself ([ADR-0292](../adr/0292-a-runner-says-what-keeps-it-and-whether-that-ends-with-a-login-and-the-skill-says-a-systems-own-on-a-page-of-its-own.md):
  `{ "by", "login" }`, the service's name on one line or `null` for none of the command's, and whether it ends with a login session of the OS account, `true`, `false` or `null` where nothing says), which the console keeps with where the runner runs as the last heartbeat said, none where it said none, and answers as `runner.kept` of the account to whoever reads its runner, as `load`, optional,
  what the runner last measured of its machine ([ADR-0293](../adr/0293-a-runner-measures-its-accounts-share-of-its-machine-and-the-machines-room-and-tells-its-agent-of-a-process-that-passed-a-day.md):
  `{ "at", "account", "machine" }`, when it was measured, the OS account's `processes`, their `memory` in bytes and their `cpu` in hundredths of one core, with `lasting`, how many of them have run for more than a day outside the runner's tree, their memory, and `MAX_RUNNER_LASTING` at the most `named` by the program alone within `MAX_RUNNER_PROGRAM_LENGTH`, with its memory and whole days,
  and the machine's `cores`, `cpu`, the work of all of them in hundredths of one core ([ADR-0298](../adr/0298-an-accounts-page-says-what-its-machine-uses-in-two-parts-the-whole-machine-and-the-accounts-share-and-a-runner-measures-the-work-of-all-the-cores.md)), `load`, `memory`, `free` and `swap`, each figure a count or `null` where the system gives none),
  which the console keeps while the runner is on the same machine, none once the machine's name is another, and answers as `runner.load` of the account to whoever reads its runner, its `machine` part to whoever administers the workspace alone, as `usage`, optional,
  what the product last said of its allowance ([ADR-0156](../adr/0156-an-agent-account-shows-what-its-products-allowance-has-used-and-when-it-resets.md):
  up to eight windows, a name of forty characters on one line, a share from 0 to 1 or `null`, moments), which the console keeps a window at a time until each resets and answers as `usage` of the account, and as `sources`, optional,
  how each wake source the runner keeps beside the console's own stands ([ADR-0144](../adr/0144-a-runner-takes-its-runner-json-as-it-changes-and-says-how-its-wake-sources-stand.md): `{ "name", "state", "since", "why"?, "gathering"? }`, the state one of `connected`, `waiting` and `failing`, up to ten;
  `gathering`, where the source gathers and listens ([ADR-0216](../adr/0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md)), is `{ "token", "waiting", "refused", "at" }`:
  whether the account's store keeps the token the source reads a conversation with, how many conversations hold something that waits to be read and how many the messenger refused it, 9999 each at most, and when it last gathered or began to, `null` where it has not), which the console keeps as last said and answers as `runner.sources` of the account where a runner said any, and as `jobs`, optional,
  the jobs the runner runs by itself ([ADR-0295](../adr/0295-a-runner-runs-the-jobs-its-desk-names-by-itself-with-no-turn-and-wakes-its-agent-only-where-one-fails-or-writes.md):
  `{ "name", "every", "command", "wake", "ranAt", "ended", "code"?, "since", "skipped" }`, up to ten, a name of up to 32 lowercase letters, digits and hyphens, the minutes between two runs from 1 to 1440, the command in a line of 200 characters at the most, what it wakes for one of `failure`, `output` and `either`, when its last run ended and how, `ok`, `failed`, `timeout` or `unstarted`,
  `null` each where it has not run, the exit code where it ended by itself, since when what it wakes for holds or `null`, and the runs skipped, 9999 at most), which the console keeps as last said, none where a heartbeat names none or leaves them out, and answers as `runner.jobs` of the account to whoever reads its runner, the two words read as words there;
  never a word a job wrote, and a key the console does not know is not kept; every line bounded and read by schema (`request.invalid`), the body up to 64 KiB (`request.too_large`).
  It answers `{ "latest", "delivered", "settings", "state", "listens" }`: the number of the account's newest signal; the most the console was ever told was delivered, where a runner that lost its own count goes on from;
  the model and the effort chosen for it, `null` each for the product's own, and a choice this heartbeat's `offers` do not list, where they list any, is `null` from then on, since what is chosen is kept among what the product offers;
  how the console has the agent, which is `stopped` whatever the runner says while a supervisor's `stop` stands; and, from 0.6.5, how many times the account said anew where it listens at a messenger, by which its runner reads the places again only when they changed.
  A state that changed is `agent.state_changed`, by the account.
- `GET /api/v1/agents/me/signals/stream?after=<number>` is a stream of server-sent events, each `signal` with a signal as its data and its number as its id, from the number after `after` on, in order, with a comment in the silences.
  `Last-Event-ID` is read in place of `after` where it is further on.
  The stream ends when the command's session does, and when the process closes.
  It counts among the streams the account holds (`feed.too_many`).

**The record.**
`GET /api/v1/agents/<handle>/signals?before=&limit=` answers `{ "items": [signal, ...], "more", "delivered" }`, the newest first, `limit` of them (50 where none is said, 200 at most), from before the number `before` on, to the account's supervisors (`auth.forbidden` for whoever sees the account and does not supervise it),
within the transcript's window ([ADR-0245](../adr/0245-a-supervisor-reads-an-agent-accounts-signals-within-the-transcripts-window-and-what-waits-undelivered-whatever-its-age.md)): the signals the console received within the last week, the last thirty days for an administrator, and every one past `delivered` whatever its age; `more` says nothing of what lies past the window.
`delivered` is the number of the last signal delivered, every one before it too ([ADR-0131](../adr/0131-a-signal-is-delivered-when-the-product-took-it-and-an-event-says-which-sub-agent-made-it.md)), as the account's runner last said, `0` for none: a signal of the record is delivered where its number is no more than that, and waits otherwise.
It follows the runner's heartbeat, so a signal the product has just taken reads as waiting for a moment.
A console before 0.5.2 leaves it out.
A signal that waits says `"waits": true` ([ADR-0214](../adr/0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)), and one that wakes leaves the field out, as a console of before does of every signal: it begins no turn, and is not delivered until what wakes the account next carries it.
`GET /api/v1/agents/me/signals` answers the same to the account itself, on a session of its own, a browser's or its command's, the whole of what it was sent.
A signal is no event of the board's feed.

**A wake the runner raises itself.**
`POST /api/v1/agents/me/signals`, for an agent account on its command's session, as the heartbeat is (`agent.own_command`, `agent.not_found`): `{ "kind": "wake", "source": "messenger", "key", "text", "waits" }`, what one of its wake sources heard on the machine ([runner.md](runner.md#wake-sources)).
`key` is a line up to `MAX_SIGNAL_KEY_LENGTH` saying what it is about, a thread say; `text`, optional, is someone else's words, bounded as a signal's are;
`waits`, optional, is `true` where the source says that the wake begins no turn ([ADR-0214](../adr/0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)), which a console of before drops unread, recording a wake that wakes.
It answers `201` with the signal, recorded under the next number of the account's record, by nobody, and sent on the account's stream in its order.
Nothing else is raised this way, any other `kind` or `source` being `request.invalid`: a runner tells its own agent nothing in a supervisor's name, the board's or the console's.
A `kind` of a supervisor's, a tell, an interruption, a stop, a start, a reset or a setting, is `auth.forbidden` (`403`) in words, since the account's own command reaches this route with it too: nobody supervises themselves ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)).
A runner raises 600 wakes within an hour at most ([ADR-0132](../adr/0132-what-a-runner-writes-is-bounded-by-the-hour-and-its-log-by-its-size.md)): one more is `signal.too_many` (`429`), with `retry-after`, the seconds until the hour has room, and nothing recorded.
What a supervisor, the board and the schedule send is not counted.

**Who wrote at a messenger** ([ADR-0164](../adr/0164-a-plugin-says-which-account-at-a-messenger-is-a-members-and-a-wake-says-by-it-whether-a-supervisor-wrote.md)).
`POST /api/v1/agents/me/writers`, for an agent account on a session of its own (`agent.not_found` for a person, `agent.own_command` for a token the account made):
`{ "messenger", "accounts": [{ "workspace", "account" }, ...] }`, the messenger by its name as a wake source is named (`slack`) and up to `MAX_WRITERS_ASKED` accounts, each by the messenger's ids for its workspace and for itself, letters, digits, `.`, `_` and `-`, 64 at most (`request.invalid` otherwise).
It answers `{ "items": [{ "workspace", "account", "told", "member" }, ...] }` in the order asked: `told`, whether the console is told the accounts of that workspace at all, by a plugin that is enabled and holds `people:accounts`;
and `member`, `{ "login", "kind", "supervisor", "administrator", "line" }` for the active member whose account it is, `login` being `null` for one the account may not see and has not in its reporting line, `supervisor` being whether they supervise the account that asks, an administrator or above it in the reporting line at any level,
`administrator` whether they administer the workspace, and `line` where they stand in the asker's reporting line, `"manager"` whom it reports to, `"above"` anyone further up, `"report"` whoever reports to it, `"below"` anyone further down, `null` nowhere in it, or `null` for an account that is no member's as far as the console is told.
It changes nothing.
A runner asks it for its wake sources, and `console agent messages` for the lines it prints.

**Where an account listens at a messenger** ([ADR-0190](../adr/0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md), [ADR-0216](../adr/0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md)).
`POST /api/v1/agents/me/listens`, for an agent account on a session of its own, its command's or a browser's, and never a token it made (`agent.own_command`; `agent.not_found` for anyone else, a supervisor among them: the record is the account's own to say): `{ "listens": [{ "source", "place", "off"? }, ...], "moved"? }`, one to fifty of them, all taken or none.
`source` is a wake source by its name, as `runner.json` names one (`slack`); `place` is `<conversation>` or `<conversation>:<thread>`, each part a letter or a digit first, then letters, digits, `.`, `_` and `-`, 64 at most (`request.invalid` otherwise), which the console keeps as a name and reads nothing in but whether it is a thread's.
A conversation said with `off` is kept, as one left out of what the account's runner hands it gathered; said without, it is kept no more, and nothing is kept of one that was not: no conversation is heard whole.
An account leaves 50 out: one more is `agent.too_many_listens` (`409`), with nothing of the request kept.
The rows a console of before 0.6.6 kept of a conversation without `off`, one the account then heard whole, are taken away by a migration of 0.6.6.
A thread is kept as followed or, with `off`, as let go, a word of its own since the account's runner may follow a thread by itself; each saying of a thread counts from then, and the word of 100 threads is kept, the oldest let go of where one more is said.
It answers `{ "items": [{ "source", "place", "off", "at" }, ...], "revision" }`, by source and place, a conversation before its threads: `revision` counts the sayings that changed something, and is what the heartbeat answers as `listens`.
`GET /api/v1/agents/<handle>/listens` answers the same to the account, as `me` or by its handle, and to its supervisors (`auth.forbidden` for anyone else who sees the account).
The account's page shows what it answers on Settings, to those it answers and to nobody else, read there and changed by the account's command alone ([ADR-0209](../adr/0209-an-agent-accounts-page-shows-where-it-listens-read-there-and-changed-by-the-accounts-command-alone.md)).
A browser's session says from the console's own pages alone (`auth.forbidden_origin`).
Nothing is written to the feed.

**A wake an account raises for itself** ([ADR-0145](../adr/0145-an-agent-account-wakes-itself-now-or-at-a-moment-to-come.md)).
`POST /api/v1/agents/me/wakes`, for an agent account on a session of its own, its command's or a browser's, and never a token it made (`agent.not_found` for anyone else): `{ "text"?, "at"?, "key"? }`.
With no `at` it answers `201` with `{ "signal": { "number" }, "kept": null }`: a `wake` of the account's record, `source: "person"`, sent by the account.
An account raises 30 within an hour, counted apart from its runner's and together with those kept for later as they are raised: one more is `signal.too_many` (`429`), with `retry-after`.
A browser's session asks from the console's own pages alone (`auth.forbidden_origin`), as wherever something is changed.
With `at`, a moment to come within 31 days (`request.invalid` otherwise), the wake is kept under `key`, `wake` where none is said, up to 40 lowercase letters, digits and hyphens, a second under a key taking the first one's place: `201` with `{ "signal": null, "kept": { "key", "at", "text", "createdAt" } }`; an account keeps 20 (`wake.too_many`, `409`).
`GET /api/v1/agents/me/wakes` answers `{ "items": [...] }`, the soonest first, as `GET /api/v1/agents/<handle>/wakes` does to the account's supervisors; `DELETE /api/v1/agents/me/wakes/<key>` takes one away and answers what is left (`wake.not_found`, `404`).
The worker raises a wake kept when its moment has come ([runner.md](runner.md#an-accounts-own-wakes)).

**A new conversation an account begins for itself** ([ADR-0154](../adr/0154-an-agent-account-begins-a-new-conversation-for-itself-when-its-turn-is-over.md)).
`POST /api/v1/agents/me/reset`, for an agent account on a session of its own, its command's or a browser's, and never a token it made (`agent.own_command`; `agent.not_found` for anyone else): `{ "text" }`, why, which is needed, up to `MAX_SIGNAL_LENGTH` characters and not blank (`request.invalid`); nothing else it sends is read.
It answers `201` with the signal: a `reset` of the account's record, `source: "person"`, sent by the account, which its runner takes when the turn under way is over, the next session beginning with a new conversation and these words ([runner.md](runner.md#an-accounts-own-reset)).
It changes nothing of how the agent stands: while a supervisor's stop stands it is `agent.stopped` (`409`), with nothing recorded, and it takes no stop away.
An account begins 6 within an hour, counted apart from what a supervisor sends: one more is `signal.too_many` (`429`), with `retry-after`.
A browser's session asks from the console's own pages alone (`auth.forbidden_origin`).

**Sending one.**
`POST /api/v1/agents/<handle>/signals`, for a supervisor, signed in on the console's own pages or through their agent's token ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)), takes `{ "kind", "text", "set", "waits" }` and answers `201` with the signal, numbered next on the account's record and naming who sent it and the agent they sent it through.
A `tell` or an `interrupt` carries files as a form in place of the JSON ([ADR-0095](../adr/0095-a-tell-carries-files-of-any-kind-handed-to-the-agent-in-its-desk.md)):
the part `signal` with what the JSON would say, and a part `file` for each, up to `MAX_SIGNAL_ATTACHMENTS`, of any kind, each with a name that is one line and no path and not empty, within `MAX_FILE_BYTES` together (`request.too_large`); the signal's `attachments` name them, `{ "id", "name", "size", "contentType" }` each.
A picture is one by its bytes, a PNG, a JPEG, a GIF or a WebP, whatever the form calls it; any other file is kept as the media type its part names, and one whose part calls it a picture while its bytes are none is kept as `application/octet-stream`.
A picture is kept without what is written in it beside the image, and one that cannot be read to its end refuses the signal with every file sent beside it (`file.unreadable_picture`; [ADR-0263](../adr/0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md)).
`GET /api/v1/agents/<handle>/signals/<number>/files/<id>` answers the bytes of one to the account's supervisors, of a signal they read of the record, and `GET /api/v1/agents/me/signals/<number>/files/<id>` to the account, whose runner hands them to the agent:
a picture shown in place under its kind, any other file as `application/octet-stream` with `content-disposition: attachment` and its name, both with `nosniff` and a policy that runs nothing; `file.not_found` for an id that is not that signal's.
`kind` is one of `wake`, `tell`, `interrupt`, `stop`, `restart`, `reset` and `set`; `text` is up to `MAX_SIGNAL_LENGTH` characters, which a `tell` needs and an `interrupt` takes:
with none, an `interrupt` stops the turn under way so that what the agent was sent and has not taken is read now ([ADR-0098](../adr/0098-a-message-is-on-the-record-where-the-agent-took-it-and-an-interrupt-may-carry-no-words.md));
`set` is `{ "model", "effort" }` for the kind `set`, one or both, a field left out staying as it is and `null` meaning the product's own again, each one of those the runner last offered where it offered any (`signal.not_offered`);
`waits`, optional, is `true` for a `tell` that changes nothing of what the account does now ([ADR-0214](../adr/0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)): it begins no turn, and is read with what wakes the account next; said of another kind it is `request.invalid`.
A `stop` makes the agent `stopped` at once, by whoever sent it, and it stays so until a supervisor sends a `restart` or a `reset`; a `set` is kept with the account, and its runner applies it.
The account's stream is woken in every process, on a channel of the accounts' own, which wakes no reader of the board's feed.

### The sessions and the transcript

A session is the lifetime of one process of an agent account's product, and leaves a transcript that the console keeps for good ([ADR-0086](../adr/0086-a-session-leaves-a-transcript-that-is-kept-for-good.md)).
The bodies and their bounds are in [runner.md](runner.md#the-transcript); the routes, who asks them and what they refuse are here.
Nothing of it is an event of the board's feed.

A session is `{ "id", "month", "startedAt", "endedAt", "ended", "product", "model", "effort", "resumed", "machine", "events", "lastEventAt", "away", "older" }`: the month it began in (`2026-11`), under which everything of it is kept; when and how it ended (`stopped`, `restarted`, `reset`, `crashed`, `exited`, or `taken_over` by a session begun after it), `null` each while it is open;
what it ran, with which model and effort, whether it went on with the conversation before, and where; the number of its last event and when that came; `away`, whether its month is not with the database now, put away by the worker or by whoever keeps it, or every event of it is past thirty days;
and `older`, what of its events the asker does not read ([ADR-0230](../adr/0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md)):
`{ "upTo", "kept" }`, the event `upTo` and those before it, which arrived over a week ago and an administrator alone reads (`kept: "administrators"`), or over thirty days ago and nobody reads through the console (`kept: "away"`), or `null` where the asker reads every one (answered from 0.6.6 and read as optional).

**The runner's own**, under `/api/v1/agents/me/sessions`, for an agent account on its command's session, as the heartbeat is (`agent.own_command`, `agent.not_found`).

- `POST` begins a session and answers `201` with it.
  One session of an account is open at a time: the one that was open ends as `taken_over`.
  An account begins 60 sessions within an hour at most ([ADR-0132](../adr/0132-what-a-runner-writes-is-bounded-by-the-hour-and-its-log-by-its-size.md)): one more is `transcript.too_many_sessions` (`429`), with `retry-after`, and the session that is open stays open.
- `POST .../<id>/events` takes `{ "events": [...] }`, a batch in order, and answers `{ "last" }`, the number of the session's last event now.
  A number the session has already changes nothing;
  `transcript.out_of_order` (`400`) for a batch not in order, `transcript.gap` (`409`) for one that would leave a gap, `transcript.unknown_file` (`400`) for a picture that is not the session's,
  `transcript.session_over` (`409`) for a session that ended, `transcript.away` (`409`) for one whose month is put away, `request.too_large` beyond 2 MiB, and `transcript.session_not_found` for a session that is not the account's.
  A session takes 60,000 events within an hour at most ([ADR-0132](../adr/0132-what-a-runner-writes-is-bounded-by-the-hour-and-its-log-by-its-size.md)): a batch that would take it past that is `transcript.too_many` (`429`), refused whole with `retry-after`, the seconds until it fits, and taken when it is sent again then; a batch sent again that holds nothing new is answered as ever.
- `POST .../<id>/files` takes a form with one part `file`, a picture (`image/png`, `image/jpeg`, `image/gif`, `image/webp`) up to `MAX_FILE_BYTES`, and answers `201` with `{ "id", "name", "size", "contentType" }`, what an event names it by.
  The picture is kept without what is written beside its image, and `size` is of the bytes kept; one that cannot be read to its end is `file.unreadable_picture` (`400`), and nothing of it is kept ([ADR-0278](../adr/0278-a-picture-of-a-transcript-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-let-go-alone.md)).
  `transcript.too_fast` (`429`) beyond 60 a minute for one session.
- `POST .../<id>/end` takes `{ "how" }` and answers the session; ended already, it stays as it ended.

**Reading**, under `/api/v1/agents/<handle>/sessions`, for the account's supervisors, with a session or a token, and for the account itself, as `me` or by its handle, on a session of its own (`auth.forbidden` for whoever sees the account and does not supervise it; `agent.own_command` for a token the account made).
An event is read for as long as its age allows, by the console's clock from when it arrived ([ADR-0230](../adr/0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md)):
seven days by whoever does not administer the workspace, the account itself among them, thirty by an administrator, and past thirty days by nobody, whose reads answer it as one of a month put away; the session's `older` says how far.

- `GET ?before=&limit=` answers `{ "items": [session, ...], "more", "total" }`, the newest first, `limit` of them (50 where none is said, 200 at most), from before the moment `before` on, which is a session's `startedAt`;
  `total` is how many there are from there on, this page and every one after it ([ADR-0275](../adr/0275-a-list-a-press-grows-says-how-many-a-press-shows-of-how-many-are-left-and-the-listing-counts-them.md); read as optional, for a console from before it).
- `GET .../<id>` answers one; `transcript.session_not_found` for a session that is not that account's.
- `GET .../<id>/events?after=&limit=` answers `{ "items": [event, ...], "more" }`, the events after the number `after`, and after `older.upTo`, in order, `limit` of them (100 where none is said, 500 at most).
  An event is `{ "n", "kind", "at", "text", "whole", "data", "files", "sealed" }`: `text` is the whole text, or its beginning where `whole` says how many bytes the whole is; `files` its pictures; `sealed` is `null`, or `{ "by", "at", "reason" }` for an event whose content was sealed, which then has no text, no facts and no pictures.
- `GET .../<id>/events/stream?after=` is the same as server-sent events: each `event` with an event as its data and its number as its id, a comment in the silences, and an `end` with the session as its data once it is over and everything of it was sent, after which the stream ends.
  `Last-Event-ID` is read in place of `after` where it is further on.
  Whoever watches is woken on the agent accounts' own channel, by the session, and the stream counts among those the reader holds (`feed.too_many`).
- `GET .../<id>/events/<n>/text` answers `{ "n", "text" }`, the whole text of one event; `transcript.event_not_found` for a number the session has not, or the asker does not read.
**Turns**, `GET /api/v1/agents/<handle>/turns?since=&before=&limit=`, read off the transcript without its content ([ADR-0233](../adr/0233-the-console-reads-what-an-agent-accounts-turns-cost-from-its-transcript-and-shows-the-size-of-its-conversation.md)), for whoever reads the account's sessions, as far back as they read its events:
  `{ "items": [turn, ...], "more", "since", "conversation" }`, the turns whose first event the console received from `since` on and before `before`, the newest first, `limit` of them (50 where none is said, 200 at most).
  `since` is as far back as the asker reads where it is left out or earlier, and the answer says which moment it read from; `before` is a turn's `received`, which reads on from it.
  A page ends between two moments: the turns the console received in the same moment as the last of the `limit` come with it, since a runner sends the events of several turns in one batch and the console receives a batch at one moment, so a page may hold more than `limit`, by the turns of one batch at most, and the next page, which begins before that moment, passes none.
  A turn runs from what the account was handed, or from what the product began by itself, to the `status` that says it completed (`turn: "completed"`), and is `{ "session", "n", "begun", "last", "received", "how", "woke", "tools", "subagentTools", "read", "cached", "written", "context" }`: its session and its first event's number;
  the runner's moments of its first and last events, and when the console received the first; `how` it ended, `completed`, `failed` (an error of the product's with no completion after it), `ended` (its session ended first) or `under_way`;
  `woke`, the signals it was handed, each `{ "number", "source", "kind", "key", "waited" }` as the transcript names it and whether it waited ([ADR-0214](../adr/0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)), first among them the runner's own word where a `status` of the runner's began the turn,
  `{ "number": null, "source": "runner", "kind", "key": null, "waited": false }`, `kind` being `newer`, `product`, `back` or, ahead of the end of its product's sign-in ([ADR-0261](../adr/0261-a-runner-knows-when-its-products-sign-in-ends-and-says-so-ahead-the-account-renews-it-and-whom-it-reports-to-is-told-when-the-end-is-close.md)),
  `sign_in` ([ADR-0237](../adr/0237-a-turn-an-agent-accounts-runner-began-with-a-word-of-its-own-is-said-as-the-runners.md)), none where the product began it; the tools the account called and those its sub-agents called, a sub-agent's counted to the turn its call was made in;
  and its tokens, each the product's own count, read from the facts its `status` carries and `null` where it carries none ([ADR-0265](../adr/0265-an-agent-accounts-turns-are-said-in-tokens-what-they-read-wrote-and-held-and-the-bytes-of-its-conversation-are-no-longer-counted.md)):
  `read`, what its requests read over the turn, each reading the conversation whole; `cached`, how many of those were read from the product's cache, never answered above `read`; `written`, what its requests wrote; and `context`, the conversation as the last of them read it.
  A turn written by a runner before 0.7.0 says `read` and `context` alone.
  `conversation` is the account's as it stands, `null` before any session:
  `{ "since", "from", "sessions", "last" }`, since when it is counted, `begun`, `compacted` or `kept` (from the oldest of it the database keeps), through how many sessions, the one that began it and those that went on with it (`resumed`), and the last turn the product counted, `{ "at", "read", "context" }`, `null` where none was or none the asker reads.
  How large the conversation is is that turn's `context`, answered where the turn is of the conversation as it stands and `null` where it lies before the session that began the conversation or before its last compaction:
  the console tells which by the turn's place in the transcript, and a reader compares no `at` with `since`, which are two clocks, the runner's and, for a conversation that began, the console's ([ADR-0270](../adr/0270-which-counted-turn-says-how-large-a-conversation-is-is-told-by-its-place-in-the-transcript-and-the-console-says-it.md)).
  The bytes of its text are not counted.
  The account's page reads it for its Turns, a page after another from the stretch's start ([ADR-0236](../adr/0236-an-agent-accounts-turns-are-shown-on-its-page-as-figures-over-a-stretch-its-reader-chooses.md)), and `console agent turns` a page at a time.
- `GET .../<id>/files/<file id>` answers the bytes of a picture, shown in place under its kind, with `nosniff` and a policy that runs nothing; `file.not_found` for an id that is not that session's, or of a picture that arrived before what the asker reads.

**Sealing.**
`POST /api/v1/agents/<handle>/sessions/<id>/events/<n>/seal`, for an administrator, signed in on the console's own pages or through their agent's token ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)), takes `{ "reason" }`, a line up to `MAX_SEAL_REASON_LENGTH`, and answers the event as it is from then on: its content replaced by who sealed it, when and why.
A supervisor who is no administrator is `auth.forbidden`, and so is an agent account that administers, of its own transcript: what it did stays for its supervisors to read, and another administrator seals it ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)).
An event sealed already stays as it was sealed, and one past thirty days is `transcript.event_not_found`, sealed in the database alone, as one of a month put away.
The bytes it held go with the seal: where the store refuses to let them go, nothing is sealed and the answer is `file.store_unavailable` (`503`, with `retry-after`), for the seal to be asked again.
The one way anything leaves a transcript, and on the record.

A run carries `sessionId`, the session of an agent account's runner it was begun in, or `null`: set by the console for a run the account's command begins while a session of the account is open.

### The invitation: `/api/v1/agents/<handle>/invitation` and `GET /api/v1/setup/<code>`

The invitation that leads a machine to an agent account ([ADR-0088](../adr/0088-an-agent-account-has-a-desk-and-is-set-up-from-an-invitation-by-signing-in-as-itself.md), point 4), and what its code opens.
Both exist where the deployment signs people in, and nowhere else.

`GET`, `POST` and `DELETE /api/v1/agents/<handle>/invitation` are a supervisor's, an administrator or whoever is above the account on its reporting line, with a session or a token ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)): `auth.forbidden` for a member who sees the account and supervises nothing of it, `agent.not_found` for a handle that is none.
`GET` answers `{ "invitation": { "createdAt", "expiresAt", "by": person | null } | null }`, the invitation as it stands, or `null` where none was made or its day has passed; never the code.
`POST` makes one, in place of the one there was, and answers `201` with `{ "invitation", "code", "command" }`: the code, eight characters of the alphabet of connection codes in two groups (`ABCD-EFGH`), which is answered this once and of which the console keeps the hash alone; and the command that sets a machine up with it, `console agent setup --console <the console's origin> --code <code>`.
An account has one invitation, good for `INVITATION_DAYS` (7) days or until the account's command has signed in, whichever is first: a connection approved `as: "self"` for the account ends it.
`DELETE` takes it away and answers `204`, whether there was one.
An invitation is on no feed; the console logs who invited which account, and never the code.

`GET /api/v1/setup/<code>` is read without a sign-in, by whoever holds the code, typed in any case and with or without its hyphen.
It answers `{ "account": { "handle", "name", "title", "login", "host", "avatarParts" }, "workspace": { "name", "handle", "domain", "services" }, "console": { "url" }, "expiresAt" }`:
which account the setup is for, the login it signs in with and the provider it signs in through, the names and the services of its workspace ([ADR-0089](../adr/0089-a-workspace-names-the-services-its-agents-work-with.md)), and the console to come back to.
Nothing secret is among them, nothing by which the account or anyone is entered, and nobody else of the workspace.
A code that opens nothing is `setup.not_found` (404), one answer whatever the reason: no invitation was made with it, its day has passed, it was taken away or made again, the account's command has signed in, or the account is out.
It is answered with `cache-control: no-store`.
The code is an invitation and no credential: it says which account a setup is for, and gives nobody the account.

The guide is made from that answer by the package (`setupGuideOf`, `setupGuideText`), for that account and those services, in the order a setup is done and by whom:
what has to be there before the line, what the agent asks the person at the machine for and how the account signs the command in as itself, what the agent does when it starts, how it signs in elsewhere in a browser, and what it asks for where it cannot.
It says what has to be there at a service and never who makes an account there ([ADR-0094](../adr/0094-the-account-an-agent-signs-in-with-is-named-and-who-makes-it-is-the-organizations-to-say.md)).
`console agent setup --console <origin> --code <code>` prints it for the agent and the page `/setup/<code>` shows it to a person, who is asked for no sign-in there ([cli.md](cli.md#agent-accounts)).

## Signing in

Not part of the REST API, and described in [`deploy/README.md`](../../deploy/README.md#signing-in): `GET /auth/<provider>/login?return_to=` and `GET /auth/<provider>/callback` for each provider the deployment has (`gh`, `google`; any other is nothing), and `POST /auth/logout` from the console's own pages.
A page learns why a sign-in did not complete from `?sign_in=denied|expired|failed|refused` on the page it was for.
