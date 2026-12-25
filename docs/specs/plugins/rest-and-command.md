# REST and the command

A page of [the specification of plugins](../plugins.md), whose words it uses.

## REST

Under `/api/v1/plugins`.
Who may call: *anyone* signed in or on a token, *roles* a person holding a role the thing names, *admin* an administrator.
The shapes of these routes are in `@skillcdn/console/api` and in the REST snapshot ([ADR-0043](../../adr/cli.md)); what a plugin's command or query carries is the plugin's.

| Route | Who | What |
|---|---|---|
| `GET /api/v1/plugins` | anyone | the plugins a member may know of (the enabled ones; every state for an administrator): key, name, description, version, the consoles it declares it runs on (`console`, or `null`), state and reasons, the caller's roles, the menu, the pages and widgets the caller may see, the [notices](notices.md) that stand for the caller (`notices`), the board project's key; and whether `storage:sql` is available in this deployment |
| `GET /api/v1/plugins/<key>` | anyone | one plugin: the above, its commands and queries (name, about, args), its skills address, its settings without the secrets (whether each is set, and for a secret `setAt`, `expiresAt`, `source`, `hosts` and `use`; for a keyed one `keyed` and `keys`, each `{ key, setAt, expiresAt, source }`) |
| `POST .../enable` | admin | `{ consent: [...], board: { create: { key, name, description, color?, glyph? } } \| { project: "<key>" } \| null, projects: "all" \| [...], settings: {...} }`; `color` and `glyph` are the mark of the project made, held as a project's own are, an icon the pack lacks refused |
| `POST .../disable` | admin | |
| `PATCH .../consent` | admin | `{ consent: [...] }`: what an enabled plugin holds from now on, every capability it requires named again and the optional ones to keep on; or `{ optional: { "<capability>": true \| false } }`: the optional ones that change, laid on what the plugin holds as it is written, whatever another administrator turned at the same moment; a `plugin.configured` event with `capabilities`, all it holds from then on |
| `PATCH .../settings` | admin | `{ values }`, without secrets: the settings that change, `null` for no value any more; one left out stays as it is, whatever else is saved at the same moment |
| `PUT .../secrets/<name>`, `DELETE .../secrets/<name>` | admin | `{ value }`; never read |
| `PUT .../secrets/<name>/keys/<key>`, `DELETE .../secrets/<name>/keys/<key>` | admin | the value of a keyed secret under one key ([ADR-0111](../../adr/plugin-outbound.md)): `{ value }`, never read; a new key past `max` is `plugin.too_many` |
| `GET .../grants`, `POST .../grants`, `DELETE .../grants/<id>` | admin | `{ role, person?: id, project?: key, plugin?: key, team?: key, everyone?: true }`, one of the five; a grant answers `plugin`, or `team` as `{ key, name }`, where the role went to one |
| `POST .../notices/<notice>/close` | anyone who may know of the plugin | `{ item, occasion }`, as the [notice](notices.md) they were shown has them: the caller closes it for themselves; `204`, a second time too, and where it stands for another occasion by now, which stays; `plugin.not_found` where the plugin is not enabled or declares no such notice |
| `POST .../invoke` | roles | `{ argv: [...], files?: [handles], project?: key, run?: id }`: the words as typed, the command's or the query's name first; the handles of the files uploaded for its `file` arguments, in declaration order; the project the call is on; the run it is for, one of the caller's open in the board project, where several are. |
| `POST .../commands/<name>` | roles | `{ args, project?, run? }`, the arguments as JSON by name, for the pages; the same answer |
| `GET .../queries/<name>?args=<json>&project=` | roles | the query's JSON, or its file as bytes with `content-disposition` |
| `GET .../records/<collection>?where=&order=&limit=&after=&q=&project=` | roles | the records the caller may read |
| `GET .../records/<collection>/<id>[?version=]`, `GET .../records/<collection>/<id>/versions` | roles | one record, a version of it, its versions |
| `POST .../files`, `GET .../files/<id>` | roles | a file for a command (a handle, good for an hour); a record's file |
| `GET .../people/<id>/picture` | roles, `people:read` | the picture of a member the asker may see, or of anyone with `people:read:all`; it names the member, never an address ([ADR-0063](../../adr/plugin-frames.md)) |
| `GET .../events?limit=&offset=&kind=` | *admin*, every event of the plugin; anyone else who may know of the plugin, only the events of a project they may see, as that project's own feed shows them, and of the events that belong to no project only those that tell nothing of another person's doing | the plugin's events the caller may read, newest first, whether or not it has a board project |
| `GET .../plugin-events?after=&limit=` | roles | the events the plugin emitted (`ctx.events.emit`), after a number, oldest first: `{ items: [{ id, kind, data, at }], more, newest }`, `newest` the number of the plugin's newest event, 0 where it has none, so that a frame reads the stream from where it stands |
| `GET .../skills`, `.../skills/one?path=&cursor=`, `.../skills/file?path=&offset=&limit=`, `.../skills/browse?path=&cursor=&limit=`, `.../skills/find?query=&path=&cursor=&limit=`, `.../skills/rows?path=&heading=&cursor=&limit=`, `.../skills/code?path=&heading=&cursor=&limit=` | anyone who may know of the plugin | the plugin's skills, a pack of its own at `/local/plugins/<key>`, read from its package on the console's machine as a `local` pack is ([ADR-0031](../../adr/pack.md)) |
| `ANY .../x/<name>[/<rest>]` | a person, or nobody | an endpoint, with `endpoints`: a `person` endpoint for whoever is signed in or presents a token and holds a role it names (a browser's session asking for what is not a read, from elsewhere than the console's own pages, counts for nobody; the session of a command signed in as the account itself is presented as a token is and taken as one), a `webhook` endpoint for nobody |
| `GET .../export` | admin | JSON Lines, and the list of the files |
| `POST .../purge` | admin | `{ confirm: "<key>" }` |
| `GET .../frame?page=<key>\|widget=<key>&project=<key>` | anyone, no session | the frame document |
| `GET .../web/<version>/<path>` | anyone, no session | a file of the bundle, immutable; a script of a plugin that lists `outbound:webrtc` as optional is kept nowhere |
| `GET /api/v1/plugin-runtime/console.css` | anyone, no session | the console's stylesheet, for frames |
| `GET /api/v1/plugin-runtime/fonts.css` | anyone, no session | the faces of the console's own build, for frames; empty where the server has no build |
| `GET /api/v1/plugin-runtime/assets/<file>` | anyone, no session | a font of the console's build, immutable |

Some routes need more than their row:

- `GET /api/v1/plugins/<key>`: `boardDefaults`, the project its manifest proposes, `{ key, name, description, color, glyph }` or `null`, the mark `null` where it names none and the icon one of this console's pack, `needsTimeZone`, whether the plugin reads a time of day while the workspace has no time zone, `keeps`,
  the collections it forgets after a while with their days, and `jobs`, each job its module declares as the scheduler keeps it, `{ name, every, at, lastRunAt, lastOutcome, nextAt, failedSince }` ([ADR-0128](../../adr/plugins.md));
  for an administrator the consent, the grants, the projects and `asks`, how the roles it asks of other plugins stand.
- `.../grants`: the `person` of a grant is `{ id, login, name, handle }`, the handle an agent account's, by which the pages and the command name it, and `null` for a person.
- `POST .../invoke`: it answers `{ kind: "command" | "query", text, data, waiting, project }`, `project` the key of the project the decision named in `waiting` waits in, the one it was raised in, its board or another, where the caller reaches the decision and `null` where they do not;
  with nothing waiting, the key of the plugin's board project, or `null`; a query's file as `data.file` with `name`, `type`, `bytes` and `base64`; or the refusal;
  the words as typed, parsed by the console against the definition (`parseArgv`: the positionals in declaration order, `--name value` or `--name=value`, a boolean flag alone, a list as the flag repeated or with commas between, `--` ending the flags;
  a person by login or `me`, a project by key and a file by its handle resolved to what the caller may see or uploaded, a person who may be anyone among everyone where the caller's role opens the directory ([ADR-0185](../../adr/plugin-permissions.md))).
- `GET .../people/<id>/picture`: a person's as bytes, served through the cache and under the guard of `GET /api/v1/pictures`; for an agent account, which has no picture kept anywhere, JSON, `{ "avatarParts": {...} }`, what whoever shows it draws it from ([rest/agent-accounts.md](../rest/agent-accounts.md)); `plugin.not_found` for a person with no picture.
  The JSON goes only to a request whose `accept` names `application/json` (`image/*, application/json`); any other, `*/*` among them, is answered `plugin.not_found` for such an account, since it would take the parts for a picture. Every answer carries `vary: accept`.
- `GET .../events?limit=&offset=&kind=`: Of the events that belong to no project, someone who is no administrator reads their own doing, a `plugin.command` they ran among it, and what the console says of the plugin with nobody in it, `plugin.failed` and `plugin.upgraded`; never another person's command, which carries who ran it and its arguments, whom a role went to, or an administrator's act.
  A token reads as its person.
  What the caller may not read takes no place in a page and is not counted in `more`, with no word that it is there.
  Of one kind where `kind` names one, `plugin.failed` for what went wrong in it, a word that is no kind of event refused (`invalid`).
- `GET .../plugin-events?after=&limit=`: both within the stream's settled end ([ADR-0125](../../adr/live-pages.md)), so that whoever comes back with a number has passed over nothing, and `behind: true` where the plugin emitted more than this process can tell yet, which is asked for again;
  `503` with `feed.unsettled` and `retry-after: 1` from a process that has not seen the stream settle while an event is being written, where `newest` would be the stream's beginning: the console's page, which reads them for every frame of the plugin, asks again a few seconds later.
- `GET .../skills`, `.../skills/one?path=&cursor=`, `.../skills/file?path=&offset=&limit=`, `.../skills/browse?path=&cursor=&limit=`, `.../skills/find?query=&path=&cursor=&limit=`, `.../skills/rows?path=&heading=&cursor=&limit=`, `.../skills/code?path=&heading=&cursor=&limit=`:
  answered as a project's reads are, the tables and the code blocks of its documents as data among them ([ADR-0100](../../adr/pack.md)); `status: none` for a plugin that ships none.
- `ANY .../x/<name>[/<rest>]`: a `webhook` endpoint is run as the console with every role and held to 600 requests a minute per plugin (`plugin.rate_limited`).
  The request's body up to 1 MiB, its headers cut to `content-type` and those the definition names, the console's credentials never among them (the cookie, `proxy-authorization`, and an `authorization` that holds a token or a command's session of the console's;
  a service's own authorization is handed over where it is named); the answer's status, its `content-type`, `location` and `cache-control`, and its body, under the console's own `nosniff`, `no-store` and a sandboxing policy.
  A method the definition does not name is `plugin.invalid_args`.

## The command

`console plugins` and `console plugin <key> …` are two entries of the command's table; the command sends words and renders the generic shapes, and knows nothing of any plugin.
`console help` gains one line: the plugins of this console, if any, are `console plugins`, and one of them `console plugin <key>`.

| Command | Asks | Says |
|---|---|---|
| `plugins` | `GET /api/v1/plugins` | a line per plugin: key, name, version, state, the caller's roles, what the caller has to do in it first |
| `plugin <key>` | `GET /api/v1/plugins/<key>` | the description and the agent note; its problems, a job that keeps failing among them; a line per command and query, its usage in brief, the positionals and the required flags, the rest as `[options]`, since an agent reads this whole at every first use; the skills (`console plugin <key> skills`); the board project, or while it has none the one `enable --board new` would make, with the mark the plugin names for it |
| `plugin <key> help [<command>]` | the same | one command whole, in the form of `console help <command>`: the forms, every argument, the limits, the refusals; without a command, every one in the brief form |
| `plugin <key> <command> [args] [--<flag> <value>]... [--file <path> \| -] [--run <id>] [--json]` | `POST .../files` where `--file` or `-`, then `POST .../invoke` with the words as typed, the handle, the project the command works in and the run named | the command's `text`, or its `data` with `--json`; a query's answer as JSON, a file it answers saved under its name; exit `0` |
| `plugin <key> close-notice <notice>` | `GET /api/v1/plugins/<key>`, then `POST .../notices/<notice>/close` | that the [notice](notices.md) is closed for the caller, each item for the occasion it stands for, and what each said |
| `plugin <key> records <collection> [<id>] [--where <field>=<value>]... [--search "<words>"] [--project <key>] [--order <field>[:desc]] [--limit <n>] [--after <cursor>] [--archived] [--versions]` | `GET .../records/...` | the records, one a line, or one whole, or its versions |
| `plugin <key> events [--kind <kind>] [--limit <n>] [--offset <n>]` | `GET .../events` | the plugin's events the caller may read ("REST": every one for an administrator; for anyone else those of the projects they may see, their own commands, and the console's word of the plugin), newest first, one a line: its number, when, its kind, who did it and through what, and what it says, the problem of a `plugin.failed`, the command and how it ended of a `plugin.command` |
| `plugin <key> skills [--search "<words>"]`, `plugin <key> skill <path>` | `GET .../skills...` | as `console skills` and `console skill` |
| `plugin <key> enable`, `disable`, `capabilities`, `settings`, `secret`, `grant`, `revoke` | the administrator's routes | what changed; [cli/plugins.md](../cli/plugins.md), "Commands for plugins", holds their forms and what each asks and prints |

Some of these need more than their row:

- `plugin <key>`: a line per job, how often it runs, how its last run went and since when it has failed, and when it runs next, where the console names them; the settings an agent should know.
- `plugin <key> <command> [args] [--<flag> <value>]... [--file <path> | -] [--run <id>] [--json]`: it exits with `3` with `waiting`, printing the decision's id, the project it waits in and `console decision <id> --wait`, which reads the decision wherever it is, from a checkout bound to another project or none; `1` on a refusal, in the console's form.
  `--json`, `--url`, `--account`, `--project`, `--file` and `--run` are the command's own wherever they stand; every other word is the plugin's.
- `plugin <key> events [--kind <kind>] [--limit <n>] [--offset <n>]`: `--kind plugin.failed` for the failures alone, which is where a job's failure says why; a page of up to 100, 50 unless said; where the console answers none, `No event of <key> that you may read`, which says nothing of whether the plugin has others.

The rules an agent reads carry the plugins:
`GET /api/v1/rules` and `GET /api/v1/projects/<key>/rules` answer `plugins`, each with its `key`, `name`, `agentNote` and `description` by language and the caller's `roles` in it, and `console take` and `console rules` print, after what the project adds to the rules and before the rest,
a section `## Plugins` with a line per plugin bound to the project (as its board project, or on it) that the caller holds a role in, `- <key> (<name>): <agentNote> Start with console plugin <key>.`, the note in the caller's language where the manifest has it, the description where it has no note; `console rules` at the workspace lists every plugin the caller may use.
Nothing else of a plugin reaches an agent unasked.
`console help` names the two commands in a section of their own, and `console skills` ends with where a plugin's skills are.
The skill `working-the-board` says: when the rules name a plugin, read `console plugin <key>` and its skills before its first command.
