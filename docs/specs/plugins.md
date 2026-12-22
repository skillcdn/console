# Spec: plugins

- Status: **Built.**
  The decisions are [ADR-0049](../adr/0049-a-plugin-is-an-npm-package-installed-into-the-image-and-enabled-by-an-administrator.md) to [ADR-0054](../adr/0054-a-plugins-pages-run-in-a-sandboxed-frame-and-speak-only-to-their-plugin.md), and what was built from them is the whole of it:
  the contract in the package, the authoring command, the example, the host, the installs with their consent, settings, secrets and grants, their routes and the events, the records with their versions, links and files, the record routes, export and purge, `storage:sql` with its migrations, the command's own routes with `invoke`, the endpoints, a plugin's skills as a pack of its own,
  `console plugins` and `console plugin <key>`, the plugins named after the rules, the board through `ctx.console`, a plugin's own events, hooks, jobs, outbound requests and calls between plugins, the frame and the bundle,
  the console's side of the bridge, the tabs, the sub-tabs, the widgets and the settings pages, the image's install ([deploy/README.md](../../deploy/README.md), "Plugins in the image") and the skill `building-a-plugin`.
  This document is the contract between a console and a plugin, and between the console and whoever installs or administers one; where the code and this document differ, the code is behind.
- Where things live: the contract in `@skillcdn/console/plugin` (the manifest's schema, `definePlugin` and its definers, the types of `ctx`, the capabilities, the bounds and the refusals), `@skillcdn/console/plugin/web` (the bridge client) and `@skillcdn/console/plugin/testing` (a context for a plugin's own tests);
  the host, the record store, the policy and the routes in `apps/console/src/plugins/`; the authoring command `console-plugin` as a second `bin` of the package, with its template in the package's `template/plugin`; an example plugin in `examples/plugin-hello`; the skill `skills/building-a-plugin`.
  The console's own words, limits and refusals are in [rest.md](rest.md) and [cli.md](cli.md); this document adds the plugins'.

## Words

| Word | Meaning |
|---|---|
| plugin | One npm package that adds a feature to a console: commands and queries for agents, pages and widgets for people, records, jobs, hooks and skills; identified by its `key` |
| manifest | `console-plugin.json` at the package root: what the plugin is and asks, as data read without running anything |
| host | The console's child process that runs plugin code, one per `api` and `worker` role, with a thread per plugin |
| capability | Something a plugin asks of the console in its manifest, required or optional, and an administrator consents to when enabling it; the only way plugin code reaches the console |
| role | A name a plugin gives to what a person may do with it, granted by an administrator |
| board project | The project a plugin's decisions, tasks and documents go to, made or chosen when it is enabled |
| record, collection | A plugin's data, kept by the console: a collection is declared with a schema, a record is one document in it |
| command, query | Plugin code run as a person: a command writes, a query reads |
| endpoint | An inbound HTTP request a plugin accepts, by capability |
| hook, job | Plugin code the console runs itself: on an event, or on a schedule |
| frame, bridge | The sandboxed document a plugin's page runs in, and the messages between it and the console's page |
| widget | A small frame on the front page |

## The package

```
<package>/
  package.json              name, version, license, files (dist, skills, SKILLCDN.md); no install scripts
  console-plugin.json       the manifest
  dist/server/index.js      ESM; the default export is definePlugin({...})
  dist/web/index.js         ESM, self-contained, its assets beside it (index.css, images, fonts)
  migrations/0001-*.sql     with storage:sql only
  skills/<name>/SKILL.md    the skills, in the SkillCDN Format
  SKILLCDN.md               the manifest of the skills, as any pack has one
  README.md, LICENSE
```

- A plugin is installed with its lockfile and no install scripts, so everything it runs is in the package: the server module and the web bundle are built before publishing, or before the tag when it is installed from a git host (`github:<owner>/<repo>#<tag>`).
- `@skillcdn/console` is a `devDependency` of a plugin, for the types and the authoring command.
  Nothing of it is imported at runtime: the server module receives everything through `ctx`, and the web bundle bundles the bridge client.
- A plugin's name on the registry is its own; the console knows it by `key`.

## The manifest

| Field | Type | Rule |
|---|---|---|
| `key` | string | `^[a-z][a-z0-9-]{1,31}$`; unique in a console; not one of the reserved words below |
| `name`, `description` | `{ [language]: string }` | `en` required; a name up to 40 characters, a description up to 200 |
| `agentNote` | `{ [language]: string }` | one sentence for agents, up to 200 characters: what the plugin is for and when to use it; printed with the rules |
| `pluginApi` | integer | the major of the plugin API the plugin was written against; `1` |
| `console` | range | the consoles the plugin runs on, a semver range of the console's version as `requires` spells one (`>=0.4.3 <0.6`; a partial version is read with zeros filled in); left out, any console that serves `pluginApi`. A console outside it fails the plugin at discovery, saying the range and its own version, and answers the range on `GET /api/v1/plugins`; `console-plugin init` writes the line of the version the plugin is written against |
| `server` | path | the server module, relative to the package root; this and every path of the manifest is within the package, with no `.` or `..` segment, and the console finds no plugin whose path or a link along it leads out |
| `web` | path | the directory of the web bundle, with `index.js`; required where `pages` or `widgets` are declared |
| `skills` | path | the directory of the skills; `SKILLCDN.md` is then at the package root |
| `migrations` | path | the directory of SQL migrations; with `storage:sql` only |
| `capabilities` | string[] | what the plugin requires, from the catalogue below; `outbound:<host>` and `plugins:<key>` carry their parameter, `outbound:webrtc` is a word of its own; `plugins:<key>` never names the plugin itself, here or among the optional ones |
| `optionalCapabilities` | string[] | what it can go without ([ADR-0060](../adr/0060-what-a-plugin-asks-is-required-or-optional-and-the-optional-are-the-administrators-to-choose.md)): the same catalogue, never `storage:sql`, each named once across the two lists, at most 50 together; an administrator turns each on when enabling the plugin or later, off until then |
| `roles` | `{ [role]: { name, description, follows? } }` | role keys as `key`; up to 10; names and descriptions per language; `follows: "reports"` makes the role one held by what a person is in the directory, whoever someone active reports to, granted by nobody ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md)) |
| `defaultRole` | string | a role every member of the workspace holds without a grant; optional |
| `requires` | `{ [key]: range }` | other plugins this one needs, by a semver range of their version; they are enabled first and cannot be disabled while this one is |
| `grants` | `{ [key]: { roles, why } }` | the roles of other plugins the plugin asks to hold as itself ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)): up to 10 plugins, each with `why`, localized, for the administrator who grants them when enabling or on the plugin's page; never of itself |
| `board` | `{ needs, defaults? }` | `needs` is `required`, `optional` or `none`; `defaults` the `key`, `name` and `description` per language of the project an administrator may make for it, and its mark where the plugin names one ([ADR-0155](../adr/0155-a-plugin-names-the-mark-of-the-project-made-for-it-an-icon-of-the-pack-and-a-colour.md)): `glyph`, an icon of the console's pack by its name (`leave`, `finance`, `customer`; the pack is `@skillcdn/console/icons`), and `color`, one of `gray`, `blue`, `green`, `orange`, `pink`, `purple`, `teal`, `yellow` |
| `settings` | Setting[] | up to 50, each `{ key, type, name, description?, required?, default?, min?, max?, options?, of? }` |
| `settingGroups` | Group[] | up to 10, each `{ key, name, description? }`, in the order the form shows them; the settings without a `group` come above them |
| `menu` | `{ group, order?, name? }` | the tab the plugin is under: a group of the console's (`people`, `customers`, `money`, `operations`, `marketing`, `engineering`, `reports`), or one the plugin declares with a `name` per language; `order` within the row, default 100 |
| `pages` | Page[] | up to 12, each `{ key, name, level, roles?, wide? }`; `level` is `workspace` or `project`; page keys as `key`, and not `frame`, `web` or `x` |
| `widgets` | Widget[] | up to 4, each `{ key, name, place, sizes, defaultSize?, roles? }`; `place` is `home:top` or `home:bottom`; `sizes` the sizes the widget comes in, each once, among `small` (2×2 cells of the front page's grid), `medium` (4×2), `large` (4×4), `wide` (8×2) and `full` (8×4), at least one of them `small`, `medium` or `large`, since a phone's grid is four cells across ([ADR-0062](../adr/0062-a-widget-comes-in-a-size-a-phone-can-hold.md)), and `defaultSize` the one it starts at, on the page of someone who has arranged nothing too (ADR-0147), the first of them when left out ([ADR-0061](../adr/0061-the-front-page-is-one-grid-of-tiles-a-person-arranges-by-hand.md)); the one `size` of before, `third`, `half` or `full`, still reads, as `small`, `medium` or `wide` |
| `dataVersion` | integer | the version of the plugin's record shapes, from 1; raised with an entry in `upgrades` |
| `store` | object | `homepage`, `repository`, `keywords`, `icon`; the license is `package.json`'s |

Some fields need more than their row:

- `board`: An icon the pack of a console does not have, or a colour it does not know, is none there: the manifest holds each to how a name is spelled.
  A manifest that names either runs on consoles from 0.6.1 and says so in `console`: one before refuses a key of `defaults` it does not know.
- `settings`: `key` a lowercase letter followed by letters and digits (`daysPerYear`), as code and `--set` name it; types `text`, `markdown`, `number`, `boolean`, `enum` (with `options`, each `{ value, name }`), `day`, `time` (`HH:MM`, read in the workspace's time zone), `person`, `project`, `secret`, `list` (with `of`, any type but `secret` and `list`);
  `min` and `max` bound a number, the length of a text or the items of a list; `default` fits the type, and `person`, `project` and `secret` have none; `group` names one of `settingGroups`, under which the form shows the setting;
  a `secret` may name `hosts`, the hosts it goes into a request to, and is sealed from the answers of, and no other (`slack.com`, `*.example.com`, as `outbound:<host>` names them), and `use: "verify"`, a secret that verifies signatures and signs nothing ([ADR-0070](../adr/0070-a-secret-is-sealed-by-the-console-from-an-answer-and-goes-where-its-setting-says.md));
  and `keyed: { max }`, a secret that keeps one value per key, up to `max` keys (1 to 1,000), a key being letters, digits, `_` and `-` up to 64 and no secret, never `required` and taking no `use` ([ADR-0111](../adr/0111-a-secret-setting-may-keep-one-value-per-key.md)).

Reserved words, which no `key` may be: the console's own paths and commands (`api`, `auth`, `plugins`, `plugin`, `settings`, `people`, `person`, `projects`, `project`, `work`, `decisions`, `decision`, `agents`, `categories`, `category`, `pages`, `connect`, `docs`, `doc`, `tasks`,
`task`, `runs`, `run`, `skills`, `skill`, `members`, `member`, `rules`, `goals`, `goal`, `feed`, `files`, `file`, `events`, `frame`, `web`, `console`, `skillcdn`, `runtime`, `new`, `me`, `help`, `records`, `enable`, `disable`, `grant`, `revoke`, `secret`, `export`, `purge`).
The list is `RESERVED_PLUGIN_KEYS` in `@skillcdn/console/plugin`.

An example, a plugin for leave:

```json
{
  "key": "leave",
  "name": { "en": "Leave", "ko": "연차" },
  "description": { "en": "Leave requests, approvals and balances.", "ko": "연차 신청, 승인, 잔여 일수." },
  "agentNote": { "en": "Records leave requests and raises their approval as decisions; balances per person.", "ko": "연차 신청을 기록하고 승인을 결정으로 올립니다. 사람별 잔여 일수." },
  "pluginApi": 1,
  "server": "dist/server/index.js",
  "web": "dist/web",
  "skills": "skills",
  "capabilities": ["people:read", "board:decisions", "events:console", "jobs"],
  "roles": {
    "employee": { "name": { "en": "Employee", "ko": "구성원" }, "description": { "en": "Requests leave and sees their own balance.", "ko": "연차를 신청하고 자기 잔여를 봅니다." } },
    "approver": { "name": { "en": "Approver", "ko": "승인자" }, "description": { "en": "Sees every request.", "ko": "모든 신청을 봅니다." } }
  },
  "defaultRole": "employee",
  "board": { "needs": "required", "defaults": { "key": "people-ops", "name": { "en": "People", "ko": "인사" }, "description": { "en": "Leave and the people's matters.", "ko": "연차와 인사 업무." }, "glyph": "leave", "color": "green" } },
  "settings": [
    { "key": "daysPerYear", "type": "number", "name": { "en": "Days per year", "ko": "연간 일수" }, "default": 15, "min": 0, "max": 365 },
    { "key": "approver", "type": "person", "name": { "en": "Approver", "ko": "승인자" }, "required": true }
  ],
  "menu": { "group": "people", "order": 10 },
  "pages": [
    { "key": "mine", "name": { "en": "My leave", "ko": "내 연차" }, "level": "workspace", "roles": ["employee"] },
    { "key": "requests", "name": { "en": "Requests", "ko": "신청" }, "level": "workspace", "roles": ["approver"], "wide": true }
  ],
  "widgets": [{ "key": "balance", "name": { "en": "Leave left", "ko": "남은 연차" }, "place": "home:top", "size": "third", "roles": ["employee"] }],
  "dataVersion": 1
}
```

## The server module

The default export of `server` is `definePlugin({...})` from `@skillcdn/console/plugin`.
Every definer yields a description the host can serialize (names, arguments, roles, schedules) beside the functions it runs; the console parses command lines, writes help and draws forms from the description, never from the code.

```ts
import { definePlugin, defineCollection, defineCommand, defineQuery, defineEndpoint, arg, z } from "@skillcdn/console/plugin";

const requests = defineCollection("requests", {
  schema: z.object({ personId: z.string(), from: z.string(), to: z.string(), reason: z.string().max(2000), state: z.enum(["requested", "approved", "rejected", "cancelled"]), decisionId: z.string().nullable() }),
  indexes: ["personId", "state", "from"],
  search: ["reason"],
  owner: "personId",
  project: "none",
  read: ["approver"],
  readOwn: ["employee"],
});

export default definePlugin({
  collections: [requests],
  commands: {
    request: defineCommand({
      about: "Requests leave for the person the command acts as; the approval is a decision.",
      args: { from: arg.day({ about: "the first day" }), to: arg.day({ about: "the last day" }), reason: arg.text({ optional: true, max: 2000 }) },
      roles: ["employee"],
      async run(ctx, args) {
        const request = await ctx.records(requests).create({ personId: ctx.caller.kind === "person" ? ctx.caller.person.id : "", from: args.from, to: args.to, reason: args.reason ?? "", state: "requested", decisionId: null });
        /* ... */
        return { text: "Requested; the decision waits for the approver.", data: request, waiting: decision.id };
      },
    }),
  },
  queries: {
    balance: defineQuery({ about: "The days left this year.", args: { person: arg.person({ optional: true }) }, roles: ["employee"], async run(ctx, args) { /* ... */ } }),
  },
  endpoints: {},
  on: {
    "console:decision.answered": async (ctx, event) => { /* event.data.optionKey says which option; about maps it to the request */ },
  },
  jobs: {
    accrue: { about: "Adds the year's days on its first day.", every: "P1D", at: "02:00", async run(ctx) { /* ... */ } },
  },
  upgrades: [],
  api: {},
  async onEnable(ctx) {},
  async onDisable(ctx) {},
});
```

| Part | Shape | Notes |
|---|---|---|
| `collections` | `[defineCollection(name, { schema, indexes?, search?, owner?, project?, read?, readOwn?, history?, retention? })]` | a list |
| `commands` | `defineCommand({ about, args, roles?, run })` | `about` one line; `args` named definers, positional where `positional: true`, in declaration order; `run(ctx, args)` returns `{ text, data?, waiting? }`: `text` is what the command prints, `data` what `--json` prints, `waiting` the id of a decision the caller waits for; up to 100 commands and queries together, named as `key` and not as a subcommand of the command (`help`, `records`, `events`, `skills`, `skill`, `enable`, `disable`, `capabilities`, `settings`, `secret`, `grant`, `revoke`) |
| `queries` | `defineQuery({ about, args, roles?, run })` | reads only; `run` returns JSON up to 4 MiB, or `{ file: { name, type, bytes } }` for an export, its bytes counted as bytes within the same 4 MiB |
| `endpoints` | `defineEndpoint({ auth, roles?, secret?, methods?, run })` | with the `endpoints` capability; `auth` is `person` (a session or a token, with `roles`) or `webhook` (nobody; `secret` names the setting the plugin verifies the signature with); `run(ctx, request)`, the request `{ method, path, query, headers, body }` with the headers `content-type` and those the definition names, never a credential of the console's (the cookie, `proxy-authorization`, and an `authorization` that holds a token or a command's session of the console's), and the body text up to 1 MiB, returns `{ status, headers?, body? }`, the headers among `content-type`, `location` and `cache-control`, the body a string or JSON up to 4 MiB |
| `on` | `{ "console:<kind>": handler, "plugin:<key>:<name>": handler }` | hooks; `console:` kinds need `events:console`, `plugin:` ones `events:plugins`; `handler(ctx, event)`, the event `{ id, attempt, source, kind, at, plugin, project, data }`; idempotent, since delivery is at least once: `id` names the event once across both streams (`console:<number>`, `plugin:<number>`) and `attempt` which delivery this is, so that a handler that must not act twice keeps the ids it acted on and passes over one it has seen |
| `jobs` | `{ [name]: { about, every, at?, run } }` | `every` an ISO 8601 duration of five minutes or more; `at` a time of day (`HH:MM`) in the workspace's time zone, for a daily or longer `every`; one run of a job at a time |
| `upgrades` | `[{ to, about, run }]` | run in order by the `migrate` role from the installed `dataVersion` to the manifest's, each with `ctx` as a job has it ([Lifecycle](#lifecycle)) |
| `api` | `{ [name]: { about, input, run } }` | what other plugins may call with `plugins:<key>`; `input` a zod schema; `run(ctx, input)` with the caller passed through |
| `onEnable`, `onDisable` | `(ctx) => Promise<void>` | optional; run when an administrator enables or disables |

One part needs more than its row:

- `collections`: `name` as `key`; `schema` is a zod object (any schema that follows Standard Schema), checked in the plugin's thread on every write; `indexes` (up to 8) are the fields `where`, `order` and `aggregate` may name, beside `id`, `owner` and `project`, which always may; `search` the fields searched as words; `owner` an indexed field holding a person's id, for `readOwn`:
  `ctx.caller.person.id`, and never a login or a name, which names nobody, so that a record whose field holds one is kept with no owner, as one whose field is empty is; `project` is `none` (unless said), `optional` or `required`; `read` and `readOwn` name roles; `history` keeps a version per write, `true` unless said otherwise;
  `retention: { days, by? }` forgets a record `days` (1 to 3650) after the moment `by` names, `createdAt` unless said, `updatedAt`, or an indexed field holding a day or an instant as ISO 8601 text, which with `history: false` makes a light collection for logs and deliveries; up to 50 collections.
  The definition is what `ctx.records(requests)` takes, and types the records from the schema.

The argument definers: `arg.text({ max?, optional?, secret? })`, `arg.markdown()`, `arg.day()` (`YYYY-MM-DD`, a day the calendar has:
February 30 is refused), `arg.number({ min?, max?, integer? })`, `arg.boolean()`, `arg.enum([...])`, `arg.person({ anyone? })` (a login or `me`, resolved by the console to a person the caller may see, handed to `run` as `{ id, login, name }`, and refused in the same words whether nobody has the login or the caller may not see who has;
with `anyone: true`, to anyone of the workspace for a caller who holds a role the command names apart from what every member holds, in a plugin that holds `people:read:all`, as said under "Roles and grants"), `arg.project()` (a key the caller may see, handed as `{ id, key, name }`),
`arg.record("<collection>")` (an id of that collection), `arg.list(inner, { max? })` (a flag repeated, or commas between), `arg.file()` (what `--file <path>` or `-` carried; the command uploads it first and hands a handle, and help prints the argument as `--file <path>`, since the flag is the command's and not the argument's name).
Every definer takes `about` (one line, shown in help), `optional` and `positional`; a positional argument comes before the flags, in declaration order, and no required one follows an optional one.
Each yields a plain description, and `run`'s `args` is typed from them: optional ones may be `undefined`.
An argument marked `secret` is hidden in the event the command leaves.
An argument is not named `json`, `url`, `account`, `project`, `file` or `run`, the flags the command keeps for itself (`RESERVED_ARG_NAMES`).
A plugin refuses in its own words by throwing `PluginError(code, message)`, which the console answers as `plugin.<key>.<code>`; a definition the console cannot hold is refused when the module loads, as a `PluginDefinitionError` naming every problem.

## The context

Everything a plugin does to the console is a call on `ctx`, which is a message to the parent process; arguments and results are JSON, files are handles, nothing else crosses.
The parent decides each call by the capabilities consented to and, for a person's call, by the person's roles and the console's own policy, and refuses what is not allowed with `plugin.forbidden`.

| Member | What it is | Needs |
|---|---|---|
| `ctx.plugin` | `{ key, version, dataVersion, settings, board, projects, grants }`: the settings without the secrets; `board` the board project's `{ id, key }` or `null`; `projects` `"all"` or the keys of the projects the plugin is on; `grants` the roles of other plugins granted to this one, each `{ plugin, role }` ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)) | nothing |
| `ctx.caller` | `{ kind: "person" \| "console" \| "plugin", person?, agent?, plugin?, for?, roles, run?, project? }` | nothing |
| `ctx.records(collection)` | the records of a collection, by its definition (typed from the schema) or by name: `create(data, { project?, owner? })`, `get(id)` (`null` when there is none), `update(id, patch, { baseVersion? })`, `archive(id)`, `restore(id)`, `list({ where?, order?, limit?, after?, project?, archived? })`, `search(words, { where?, limit?, project? })`, `aggregate({ where?, groupBy?, count?, sum?, min?, max? })`, `versions(id)`, `link(id, target)`, `unlink(id, target)`, `links(id)`, and `files(id)` with `attach(handle, { name?, type? })`, `list()` and `remove(fileId)`; `order` is `{ field, descending? }`; a refusal is thrown as a `PluginRefusal` with the console's code | nothing; `files` for the files |
| `ctx.sql` | `query(text, params)` and `transaction(async (tx) => ...)`, on the plugin's own role | `storage:sql` |
| `ctx.console.workspace()` | the workspace's name, its language (`language`, the one an administrator set for whoever has none of their own, else `en`, and `languageSet`, whether one was set, [ADR-0081](../adr/0081-a-workspace-has-a-language-for-whoever-has-none-of-their-own.md)), the languages the console speaks (`languages`, `language` first), time zone (`timeZone`, `UTC` where none is set, and `timeZoneSet`, whether an administrator set one, so that a plugin that reads a time of day says so instead of taking UTC for a choice), the day its week begins on (`weekStart`: `auto`, `monday` or `sunday`) | nothing |
| `ctx.console.people` | `list({ q? })` and `get(id)`: the people the caller may see, each with `managerId`, whom they report to in the directory or `null`, for a plugin to take as its default where it needs someone's manager, `language`, what they read in or `null` until the pages have seen them, and `teams`, the keys of the teams they are in ([ADR-0073](../adr/0073-a-team-is-a-name-and-its-members-a-unit-to-call-people-by-and-to-grant-a-plugins-role-to.md), [ADR-0074](../adr/0074-a-team-is-called-by-a-key-that-never-changes-one-name-among-the-projects-keys.md)); everyone for a `console` caller, or with `people:read:all`; their work `email` with `people:read:email` | `people:read` |
| `ctx.console.accounts` | `put({ personId, messenger, workspace, account })`, `remove({ personId, messenger, workspace })` and `list({ messenger, workspace, after?, limit? })`: which account at a messenger is a member's ([ADR-0164](../adr/0164-a-plugin-says-which-account-at-a-messenger-is-a-members-and-a-wake-says-by-it-whether-a-supervisor-wrote.md)), said by a plugin that matched the two by something neither lets its holder set freely, an address say, and never by a name | `people:accounts` |
| `ctx.console.notifications` | `settings()`: what the caller chose to be told of, as `GET /api/v1/notifications/settings` answers it ([ADR-0165](../adr/0165-a-plugin-reads-what-its-caller-chose-to-be-told-of-and-nobody-elses.md)): `kinds`, `defaults`, `projectsOff`, of those the plugin is on, and `ownAgents`. A member's own call alone, a person's, their agent's or an agent account's; `plugin.forbidden` for a hook, a job, a plugin as itself and a call a plugin makes for a person. From 0.6.2; left out by a console of before | `notifications:read` |
| `ctx.console.teams` | `list()` and `get(key)`: the teams of the workspace ([ADR-0073](../adr/0073-a-team-is-a-name-and-its-members-a-unit-to-call-people-by-and-to-grant-a-plugins-role-to.md)), each `{ id, key, name, memberIds, createdAt }`, the members among the people the caller may see, among everyone with `people:read:all` unless `seenByCaller: true` asks for the caller's own view (`list({ seenByCaller? })`, `get(key, { seenByCaller? })`, as the reads of people take it, [ADR-0168](../adr/0168-a-plugin-that-holds-the-whole-directory-reads-the-people-its-caller-may-see-where-it-asks.md)); a team is called by its `key`, which never changes | `people:read` |
| `ctx.console.projects` | `list()`, `get(key)`, `members(key)`: the projects the caller may see; all with `projects:read:all`, but in a call for a person, the person's ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)) | `projects:read` |
| `ctx.console.tasks` | `list(project, filters)`, `get(project, number)`, `create(project, task)`, `update(project, number, patch)`, `comment(project, number, body)`: reading in the plugin's projects, creating there, changing and commenting its own | `board:read`; `board:tasks` |
| `ctx.console.decisions` | `list(project)`, `get(id)`, `ask(project, { question, body?, options, deciderId?, deciderIds?, taskId?, about })`: `options` each `{ label, key? }`, the `key` spelled as a plugin's key is and given once, answered back as `optionKey` on `console:decision.answered`; `about` names the record the decision is for | `board:read`; `board:decisions`; `people:act` for `answer` |
| `ctx.console.documents` | `list(project, folder)`, `read(project, path)`, `write(project, path, { title, body })` under `plugins/<key>/` | `board:read`; `board:documents` |
| `ctx.console.runs` | `list(project)`, `get(id)` | `board:read` |
| `ctx.console.comments` | `get(id)`: one comment of a task by its id, which a `task.commented` and the `task.moved` of a verdict given with words name as `data.commentId`: the words whole (`body`), who wrote them (`author`, `agent`) and the files put in it by name; `null` for one of a project the plugin is not on, and in a person's call of one they may not see ([ADR-0251](../adr/0251-an-event-names-the-comment-or-the-run-it-is-about-and-a-plugin-reads-that-one.md)); from 0.7.0, left out by a console of before | `board:read` |
| `ctx.events.emit(kind, data)` | an event of the plugin's own, for its frames and for other plugins' hooks; `kind` as `key`, `data` JSON up to 16 KiB | nothing |
| `ctx.fetch(url, init)` | an outbound request, its `method` `GET` (the default), `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` or `OPTIONS` and no other (`TRACE`, which has a server send the request back, is `plugin.invalid_args`), its `body` a string, sent as UTF-8, or a `Uint8Array`, sent as it is, 10 MiB at most (`plugin.too_many` past it, before anything is sent; [ADR-0284](../adr/0284-a-call-on-ctx-carries-its-bytes-as-bytes-up-to-what-an-answer-may-be-and-its-host-writes-no-frame-over-the-bound.md)), answered `{ status, headers, bytes, sealed?, withheld?, text(), json() }`, a redirect as it came, never followed | `outbound:<host>` for the URL's host |
| `ctx.secrets` | `has(name, key?)`, whether it is set and not past its expiry; `status(name, key?)`, `{ set, setAt, expiresAt, source }`, `source` being `administrator` or the host of the answer it was sealed from | nothing |
| `ctx.plugins.get(key)` | `{ version, api: { [name]: (input) => Promise<unknown> }, for(personId) }` of another plugin, never of itself (`plugin.forbidden`): a person's call passed through as the person; the console's own call as this plugin, with the roles granted to it there; `for(personId)` the same api for a person who did something elsewhere, with the roles both hold, in their language ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)) | `plugins:<key>`; `people:act` for `for` |
| `ctx.endpoints.url(name)` | the full address of an endpoint the plugin defines, under the console's public origin (`<PUBLIC_URL>/api/v1/plugins/<key>/x/<name>`), to register a callback or a webhook with a service elsewhere; `plugin.not_found` for a name it does not define, `plugin.unavailable` where the console has no public address | nothing |
| `ctx.log` | `info`, `warn` and `error` lines, written to the console's log with the plugin's key and the caller; up to 100 lines a minute | nothing |
| `ctx.now()`, `ctx.language`, `ctx.signal` | the time; the caller's language, `en` for `console` and for a person the pages have not seen; the `AbortSignal` that fires at the bound | nothing |

Some members need more than their row:

- `ctx.caller`: in a command, a query or a person's endpoint, the person (`id`, `login`, `name`, `language`, `admin`), the agent's name where a token acts, their roles in this plugin, their open run in the board project if any, and the project the call is on,
  one the plugin acts in only where it is placed on it ([ADR-0080](../adr/0080-a-plugin-reaches-the-projects-it-is-placed-on-and-whoever-may-use-it-is-a-requester-in-its-board-project.md)); in a job, a hook, an upgrade or a webhook, `console`, with every role;
  in an `api` call another plugin made from its own job, hook or webhook, `plugin`, with that plugin's key and the roles granted to it here, and, where it acts for a person, `for` the person (`id`, `login`, `name`, `language`,
  `admin: false`) and the roles the plugin and the person both hold ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)); a plugin that knows only the first two kinds refuses the third, which fails safe.
- `ctx.console.workspace()`: whether the console shows every member to every member (`peopleVisibility`: `everyone`, or `shared_projects`, where a member sees those of the projects they are in, [ADR-0035](../adr/0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md);
  from 0.6.3, by which a plugin says to an administrator whom its "everyone" reaches, and decides nothing: whom a caller sees is asked with `seenByCaller`), categories, and `url`, the console's public origin (`PUBLIC_URL`) for a link to the console in what the plugin writes elsewhere, `null` where the deployment names none.
- `ctx.console.people`: With `seenByCaller: true` among the options (`list({ q?, seenByCaller? })`, `get(id, { seenByCaller? })`, `granted(role, { seenByCaller? })`), the people the caller may see whatever the plugin holds ([ADR-0168](../adr/0168-a-plugin-that-holds-the-whole-directory-reads-the-people-its-caller-may-see-where-it-asks.md)):
  what a plugin with `people:read:all` shows a member is then whom the console's own page of people shows them, where the console keeps its people apart.
  The view is a person's, the caller's own, their agent's, an agent account's, or that of the person a plugin acts for, as a member; a hook, a job and a plugin as itself have no caller and are refused (`plugin.forbidden`), never answered everyone; what is neither `true` nor `false` is `plugin.invalid_args`.
  From 0.6.3: a console of before reads past the option and answers everyone, so a plugin that relies on it names 0.6.3 as the oldest console it runs on.
- `ctx.console.accounts`: `messenger` is its name as a wake source is named (`slack`), `workspace` and `account` the messenger's ids for them, each letters, digits, `.`, `_` and `-`, `MAX_MESSENGER_ID_LENGTH` at most (`plugin.invalid_args`).
  One member for an account and one account of a member in a workspace: what this plugin said before of either gives way, what another plugin said of either stands while that plugin is in the image, enabled, and holds the capability (`plugin.conflict`); the person is active (`plugin.not_found`); a workspace keeps `MAX_MESSENGER_ACCOUNTS` (`plugin.too_many`).
  `list` answers `{ items, after }`, what this plugin said, each `{ id, personId, messenger, workspace, account, since }`, a page at a time; `remove` whether there was one.
  Whoever calls, a person's command or a job, the capability is what opens it, and the event of a change a person's call made names the person.
  Purged, the plugin has said nothing.
  Left out by a console older than the capability: a plugin that runs on both asks whether it is there.
- `ctx.console.decisions`: `file(decisionId, fileId)` answers one file put on the decision with its bytes, `{ id, name, contentType, size, sha256, bytes }`, by the id `get` lists it with, for a call that may read the decision and `null` otherwise,
  as for a file that is not that decision's ([ADR-0259](../adr/0259-a-plugin-reads-a-file-put-on-a-decision-it-may-read-and-no-capability-is-added-for-it.md); a file is within `MAX_FILE_BYTES`, its type is what whoever put it there said; from 0.7.0);
  `file(decisionId, fileId, { preview })` answers instead a picture's preview at a size of `PREVIEW_EDGES` (512, 1024, 1600, 2048), `{ contentType, width, height, bytes }`, a PNG or a JPEG drawn by the console, its longer side the size at most and within `previewBytesAtMost`, upright, with its colour profile and nothing else, for a message or a page that shows the picture;
  `null` as for the file, and for a file no preview is drawn of: no PNG or JPEG by its bytes, too large to draw, or a console drawing too many others just now, which a later call may find otherwise; a size outside the list is `plugin.invalid_args` ([ADR-0287](../adr/0287-a-pictures-preview-is-drawn-by-the-console-in-a-thread-of-its-own-within-bounds-read-off-its-header.md);
  from 0.7.1, a console of before answering the file itself); `answer(id, { optionKey | option | own, note? }, { for: personId })` answers for a person who answered elsewhere, with one of the options by its key or its label or with their `own` words in a line, held as `POST .../decisions/<id>/answer` holds them (within `MAX_OPTION_LABEL_LENGTH`;
  from 0.7.0, a console of before refusing such an answer as naming no option), a decision on their own plate, addressed to them or a plugin's addressed to someone they manage, up the reporting line ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md)),
  and none they could answer only as a member of its project or as an administrator, `plugin.forbidden` otherwise; as theirs through the plugin ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)); a plugin answers no decision itself.
- `ctx.fetch(url, init)`: `init` may carry `secret: { name, key?, as }` or `secrets: [...]`, five at most, `key` the key of a keyed secret and of no other ([ADR-0111](../adr/0111-a-secret-setting-may-keep-one-value-per-key.md)), `as` one of `header:<name>`, `bearer` (`Authorization: Bearer`), `query:<name>`, `basic` (`user:password`) and `body:<field>` (a field of a JSON object or a form body),
  and the console puts each secret there, within the `hosts` its setting names and before its expiry, and takes it out of the answer's headers and body in every form it knows (as placed, escaped as JSON, URL-encoded with the hex digits big or small, each with its slashes escaped or not, and in base64, a header's alphabet or a URL's, whole or inside a longer run of it,
  of the value and of what the request carried for it, a query's, a form's or a JSON body's spelling, for a value of 8 bytes or more;
  for `basic`, the base64 of the pair and the password alone too, [ADR-0079](../adr/0079-a-secret-is-taken-out-of-an-answer-in-the-encodings-a-service-sends-it-back-in.md)), `"[withheld]"` in its place, so that a server that echoes the request, or a redirect that carries its URL, hands the plugin none;
  and `seal: { <setting>: "$.path" | { path, expiresIn?, key? } }`, five at most, values of the answer's JSON the console seals as the plugin's secret settings before the plugin reads the answer, which says `"[sealed]"` in their place, `expiresIn` the seconds they last or a path to them,
  `key` for a keyed secret and no other the key it is sealed under, a path into the same answer (`$.team.id`) or the key itself, a setting with `hosts` sealed from their answers alone (`plugin.forbidden` before the request goes out otherwise).
  Sealing fails closed, and `sealed` says what became of each value named, by its setting: `sealed`; `absent`, nothing at the path (no such key, `null` or an empty string), nothing taken out, so that a service's error stays readable;
  `not_a_string`, `too_long` (over 4,096 characters), `echoed` (holding a secret the request carried from another setting, or from another key of the same), `no_key` (for a keyed secret, a key the answer does not hold at the path, or holds not spelled as one) or `too_many` (a key the keyed secret does not keep yet, where it keeps `max`), never sealed, `"[withheld]"` in its place;
  `not_json`, an answer that is no JSON object or array, whose body is withheld whole, the plugin reading its status and headers alone (a token endpoint that answers a form unless asked otherwise is asked with `accept: application/json`).
  A value sealed or withheld is taken out of the rest of the answer too ([ADR-0070](../adr/0070-a-secret-is-sealed-by-the-console-from-an-answer-and-goes-where-its-setting-says.md)), but one that is `too_long`:
  a value over 4,096 characters is replaced where it stood and looked for nowhere else, so a second place the answer holds it at, as it is or encoded, stays, and a plugin that wants it gone names that path too ([ADR-0269](../adr/0269-a-value-longer-than-a-secret-may-be-is-replaced-where-it-stood-and-looked-for-nowhere-else.md)).
  What is taken out is looked for in the answer as it came, never in a mark, one written for another value or the words `"[sealed]"` and `"[withheld]"` where they stand already;
  and since a value shorter than its mark makes the answer longer, an answer that its marks would make longer than an answer may be, 10 MiB, is refused as `plugin.too_many` with none of it built, what the request sealed staying sealed ([ADR-0267](../adr/0267-an-outbound-answer-is-no-longer-than-an-answer-may-be-with-its-marks-in-it-and-no-value-is-looked-for-in-a-mark.md)).
  And `withhold: ["$.path", ...]`, five paths at most, each spelled as `seal` spells one, names values of the answer's JSON the plugin is never to read and the console keeps nowhere, a credential a service hands out beside the one the plugin uses:
  `"[withheld]"` stands in the place of each before the plugin reads the answer, and a string among them of 4,096 characters at most is taken out of the rest of the answer, its headers and its body, in the forms above.
  `withheld` says what became of each, by its path: `withheld`; `not_a_string`, a value that is no string, replaced where it stood and looked for nowhere else; `too_long`, a string over 4,096 characters, the same; `absent`, nothing at the path, nothing taken out; `not_json`, the body withheld whole, as for a seal.
  The console reads what `seal` names first, a seal's `key` and `expiresIn` among it, so that either may be withheld from the plugin after it; a path named as the value to seal and to withhold is `plugin.invalid_args` before the request goes out, as a path spelled otherwise or a sixth is.
  A console of before 0.7.0 hands the answer over whole ([ADR-0264](../adr/0264-a-plugin-names-values-of-an-answer-the-console-withholds-and-keeps-nowhere.md)),
  so `console-plugin check` refuses a server module that names `withhold` where the manifest's `console` admits such a console or names none ([ADR-0273](../adr/0273-a-plugin-that-names-withhold-runs-on-no-console-that-reads-past-it-and-the-check-refuses-a-range-that-admits-one.md)).
- `ctx.secrets`: for a keyed secret ([ADR-0111](../adr/0111-a-secret-setting-may-keep-one-value-per-key.md)), `key` names the value, and without one they answer for the value it kept from before it was keyed; `keys(name)`, each key a keyed secret keeps with how its value stands, `{ key, set, setAt, expiresAt, source }`;
  `forget(name, key)`, the value under a key removed where what it stood for is gone, answering whether there was one; `move(name, key)`, the value kept from before the setting was keyed put under a key as it was sealed, for an upgrade, answering whether there was one, a new key past `max` refused (`plugin.too_many`) and the value left where it was;
  `sign(name, payload, algorithm)` and `verify(name, payload, signature, algorithm)` with `hmac-sha256`; a secret declared `use: "verify"` signs nothing and goes into no request, and a keyed one is used in requests alone; never the value.

What `ctx` never has, whatever the manifest asks: the environment, a connection of the console's to the database, a session or a token, a secret's value, another plugin's records or secrets, a way to answer a decision, to change a person, a role, a membership or a setting of the workspace, or to make a request a person could not make themselves.

A read of the console in a person's call is the person's: `people.list` is the people they may see, `projects.list` the projects they may see, a task they may not see is not found.
In a call a plugin makes for a person, it is the person's as a member's, whatever they administer: acting for a person never carries their administration, nor the view of the administrator who enabled the plugin ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)).
A `console` caller (a job, a hook) sees what the plugin's capabilities open: `people:read` alone shows a job nobody, `people:read:all` everyone; so does a plugin another calls as itself.
A plugin that wants a person to see more than they may must not; the capability for the whole directory is declared and consented to as such.
With it, a read of people in a person's call answers everyone as well, which is more than that person sees where the console keeps its people apart (`peopleVisibility` of `ctx.console.workspace()`):
what such a plugin shows its caller, a calendar of who is away, a list, a picker, it reads with `seenByCaller: true`, the caller's own view ([ADR-0168](../adr/0168-a-plugin-that-holds-the-whole-directory-reads-the-people-its-caller-may-see-where-it-asks.md)), and keeps the whole directory for what is its own to decide, as whom a request goes to.
An id plugin code names that is none, a decision's, a run's, a person's or a goal's, is refused before the database is asked: as nothing found where a call answers `null` or `plugin.not_found` for one missing, else as `plugin.invalid_args`.

## Capabilities

Declared in the manifest, consented to by an administrator when enabling, enforced by the parent on every call.
Without a capability, the call is `plugin.forbidden`.
The last column is the reach of a plugin that turns out malicious and holds the capability; what no capability opens is under "Security model".

| Capability | Opens | Reach, if malicious |
|---|---|---|
| (none) | its own records, versions, links and events; its settings; its log | its own data, spoiled; the versions restore it |
| `files` | files on its records, within `PLUGIN_FILE_BYTES_AT_MOST` | storage filled to the bound |
| `people:read` | the people the caller may see, as the person, and among them who was granted a role of the plugin (`ctx.console.people.granted(role)`, an administrator listed only where granted it) and, for a frame, their pictures | the names, logins and pictures its role holders may see anyway |
| `people:read:all` | everyone, for `console` callers too, and in a person's call unless the read asks for the caller's own view (`seenByCaller`); and the workspace's people events (`person.joined`, `person.deactivated`, `person.reactivated`, `person.role_changed`, `person.manager_changed`, `person.email_changed`, `person.updated`, `person.listed`, `person.unlisted`, and the teams' `team.created`, `team.renamed`, `team.removed`, `team.member_added`, `team.member_removed`, and the agent accounts' `agent.state_changed`) to its hooks, with their content | the directory, and when people come and go |
| `people:read:email` | the work email of the people it may read (`email` on `ctx.console.people.list` and `get`, `null` until known; left out without it): the address a person signs in with at Google, else what an administrator wrote, by which the plugin matches them to an account elsewhere; `person.email_changed` says that one changed, never what it is | the addresses of the people its role holders may see |
| `people:accounts` | saying which account at a messenger is which member's (`ctx.console.accounts`, [ADR-0164](../adr/0164-a-plugin-says-which-account-at-a-messenger-is-a-members-and-a-wake-says-by-it-whether-a-supervisor-wrote.md)): an agent account's wake from that messenger says by it who wrote, and whether a supervisor of the account did, whose own word there the account takes as an instruction ([ADR-0160](../adr/0160-an-agent-account-takes-every-supervisors-word-as-its-managers-by-a-tell-or-at-the-messenger.md)) | anyone's account at a messenger said to be a supervisor's, and so that person's word there taken as an instruction by the agent accounts the supervisor supervises; each change on the workspace's feed, under the plugin's name |
| `people:act` | acting for a person who did something elsewhere ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)): `ctx.plugins.get(key).for(personId)` and `ctx.console.decisions.answer(id, answer, { for })`, within what the person may do as a member, whatever they administer, and what the plugin was granted, both; a decision only where it is on their plate, a person's own only while they are in its project ([ADR-0077](../adr/0077-a-persons-own-decision-is-its-projects-and-reaches-nobody-out-of-it.md)); recorded as the person's through the plugin | what its role holders may do as members, done in their name from elsewhere; the decisions on their plates answered |
| `projects:read` | the projects and members the caller may see | what the person sees |
| `projects:read:all` | every project and its members | the projects and who is in them |
| `board:read` | the tasks, a task's comment by its id, the decisions with the files put on them, the runs, documents and events of its board project and the projects it is placed on, for a person those among them the person may see | the content of those boards, to its role holders |
| `board:tasks` | tasks created in its projects; its own changed, closed, commented | tasks that mislead; each marked as the plugin's, put away by anyone |
| `board:decisions` | decisions raised in its projects; the answers to its own read | questions that mislead; never an answer of its own (an answer for a person is `people:act`) |
| `board:documents` | pages written under `plugins/<key>/` in its projects | pages that mislead, in its folder |
| `events:console` | hooks on the console's events of its board projects: the kind, the ids and the time, the content with `board:read` | when things happen on those boards |
| `notifications:read` | with a console event it hears, whom the console told of it ([ADR-0157](../adr/0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md)): `data.told`, each `{ personId, kind, woken, followed }`, the kind one of the console's kinds of notification, `woken` where the console told the member itself, by a wake of its agent account, so that whoever carries notifications elsewhere carries that one to nobody, and `followed` where they are told because they turned that task's notifications on themselves, whatever their kinds; an empty list where nobody was told | who is told of what on those boards, and so what each member chose to be told of |
| `events:plugins` | hooks on the events other plugins emit | what they publish |
| `jobs` | runs on a schedule | time, within the bound |
| `outbound:<host>` | `ctx.fetch` to that host, a public address, over https | what it may read, sent to that host; a cost there |
| `outbound:webrtc` | WebRTC on its pages: connections from each person's browser to any address ([ADR-0066](../adr/0066-webrtc-is-a-way-out-a-plugin-asks-for-and-how-a-frame-is-held-stays-in-one-place.md)) | what its pages are shown, sent anywhere from the person's browser; their address |
| `endpoints` | inbound requests under its path, a person's or a webhook's | input it accepts without verifying; the rate limit holds |
| `plugins:<key>` | that plugin's `api`, as the caller: a person passed through, or this plugin as itself with the roles granted to it ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)); and that plugin's `plugin.enabled`, `plugin.disabled` and `plugin.upgraded` to its hooks | what that API gives the caller, or this plugin's own roles in it |
| `storage:sql` | a schema and a login role of its own | statements up to the timeout, within its schema |

Some capabilities need more than their row:

- `people:accounts`: It counts while the plugin is enabled and holds the capability, and every change is an event of the workspace under the plugin's name (`person.updated` with the field `account`, which a plugin that reads everyone hears as it hears any change of a member).
  It reads nobody and opens nothing else.
- `notifications:read`: The list is the same for every plugin, and the most a plugin sends on: a kind a member turned off in the console makes no notification, but of a task they turned on themselves (`followed`), and so names them in no other list.
  Which of it the plugin sends, and how, is the plugin's own to let a member choose:
  it offers the choice on a page of its own and by a command of its own, since an agent account chooses from the command as a person does from a page, and keeps it in its own records or tables, by the member's `personId` and the kind, and the console's settings, which are of everything a member is told, name no plugin and keep nothing of one.
  The event itself reaches the plugin as it did, whoever was told of it and whoever was not, so that what the plugin does with an event besides carrying it goes on.
  A plugin that holds it hears an event once the board's pass has read it, a few seconds after it happened.
  And in a member's own call, what that member chose to be told of (`ctx.console.notifications.settings`), so that it shows as off what is off in the console.

`outbound:<host>` names a host exactly or as `*.example.com`; the console resolves the host before connecting and refuses its own networks, as it does for a picture ([ADR-0048](../adr/0048-a-picture-from-elsewhere-is-read-through-the-console-from-a-public-address-and-kept-a-while.md)).
A new version of a plugin that requires a capability its install was not consented to waits, disabled, as `needs consent`, until an administrator consents again; a new optional capability waits for nothing, and stays off until one is turned on.
`ctx.plugin.capabilities` says what the plugin holds, so that it offers what it can do; a page asks its own server.

## Roles and grants

- A plugin declares roles; what each means is the plugin's to say in its description and to enforce where it reads, since the console knows a role by its name alone.
- A grant is an administrator's: a role to a person, to the members of a project (a grant that follows the membership), to a team ([ADR-0073](../adr/0073-a-team-is-a-name-and-its-members-a-unit-to-call-people-by-and-to-grant-a-plugins-role-to.md)),
  whose members hold it as the membership stands, to everyone, or to another plugin, which holds it as itself ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)).
  `defaultRole` is everyone's without a grant.
  A role with `follows: "reports"` is held by whoever someone active reports to, read from the directory on every call, so that it comes and goes with the reporting line ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md));
  `ctx.console.people.granted(role)` lists them, with whoever was granted the role besides, and the settings page says so.
  An administrator holds every role of every plugin.
- A command, query, page, widget or endpoint names the roles that may use it (any of them); without `roles`, every member may.
  A collection names the roles that read it, and those that read their own records in it.
- **A person argument that may be anyone** ([ADR-0185](../adr/0185-a-person-a-plugins-command-names-may-be-anyone-of-the-workspace-for-a-role-that-opens-the-directory.md)).
  `arg.person()` is one the caller may see, which on a console that keeps its people apart is whom they share a project with, themselves, the administrators and their line.
  A command a role works the whole directory with, an enrolment say, marks its argument `arg.person({ anyone: true })`, and the console then resolves the login among everyone of the workspace where the plugin holds `people:read:all` now, the command or the query names roles, and the caller holds one of them apart from what every member holds:
  granted to them by name, to a team they are in or to the members of a private project that lists them, held by the reporting line, or as an administrator.
  Whoever runs it by the default role, by a grant to everyone or to a project open to the workspace, or where it names no roles, names whom they may see, whatever the option says: a refusal then tells no member whether a login they may not see exists, and reads the same for one nobody has (`<argument>: no person <login> you may see`).
  A console older than 0.6.4 reads past the option and resolves in the caller's view, so a plugin that relies on it names 0.6.4 as the oldest console it runs on.
  `console-plugin check` says where the option does nothing: a manifest that does not declare `people:read:all`, an operation that names no roles.
- A token acts with its person's roles; nothing is granted to an agent ([ADR-0021](../adr/0021-a-token-configures-as-its-person-does.md)).
- A plugin asks roles of other plugins in its manifest (`grants: { <key>: { roles, why } }`, [ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)):
  the enable form offers to grant each whose plugin is enabled, the plugin's page lists them with how they stand, `GET /api/v1/plugins/<key>` answers them as `asks` to an administrator, a role the plugin holds as the callee's `defaultRole` standing as granted, and the plugin reads what it holds as `ctx.plugin.grants`.
  A plugin holds the roles granted to it by key and the callee's `defaultRole`, as a member does; never an administrator's standing, never a grant to everyone.
  What it does for a person is the person's act, within what both may do.
- A person without a role in a plugin sees none of its tabs or widgets, and its pages and commands are `plugin.forbidden`; the plugin itself is listed, so that the person knows what to ask for.

## Settings

The form on `/settings/plugins/<key>` and `console plugin <key> settings --set` come from the manifest's `settings`.
A `secret` is sealed with the deployment's secret (`AUTH_SECRET`, with the purpose `plugin-secret`), never returned by any route or shown in any form (only whether and when it was set), and used by the console where the plugin names it: `ctx.fetch`'s `secret` and `secrets`, `ctx.secrets.sign` and `verify`, a webhook's `secret`.
A secret is set by an administrator, or sealed by the console from an answer the plugin received (`ctx.fetch`'s `seal`, [ADR-0070](../adr/0070-a-secret-is-sealed-by-the-console-from-an-answer-and-goes-where-its-setting-says.md));
the page and `console plugin <key> settings` say which, with the host it came from and when it expires, and a secret past its expiry stands unset until it is set or sealed again.
A secret declared `keyed` keeps a value per key, a workspace of a service say, each sealed, placed, listed and removed by its key; the page and `console plugin <key> settings` list its keys with how each value stands, and an administrator sets or removes one key at a time ([ADR-0111](../adr/0111-a-secret-setting-may-keep-one-value-per-key.md)).
A deployment without `AUTH_SECRET` refuses settings of type `secret`.
`person` and `project` settings hold ids and are shown as names, chosen on the page among the workspace's people and projects; a person who left or a project put away makes the setting invalid, which the pages show.
A `time` is `HH:MM`, read in the workspace's time zone, which the form says beside it; where the workspace has none, a plugin with a `time` setting or a job at a time of day runs on UTC, and the plugin's settings page and `console plugin <key> enable` tell the administrator so (`needsTimeZone` on `GET /api/v1/plugins/<key>`), with the way to set one.
A job's next time follows the zone: set or changed, the next run is computed again at the job's time of day in the new zone.
A `list` has a control for its kind of item: a list of an `enum` is a pill per choice (a column of boxes past eight), a list of `person` or `project` the chips of those chosen with one choice to add another, a list of anything else the items as chips with a field that adds one, `min` and `max` bounding how many; `--set` takes a list with commas between, as before.
The form is divided into the `settingGroups` the manifest declares, a titled block each in the manifest's order, the settings without a group above them.
Settings are the workspace's; a plugin that needs a value per project keeps a record linked to the project.

## Records

The console keeps a plugin's records in `plugin_records` (id UUIDv7, plugin, collection, project, owner, data, version, created and updated by whom and through what, archived), `plugin_record_versions`, `plugin_record_files` (a file in the blob store, by content hash) and `plugin_links` (a record to a task, a decision, a document, a project, a run, or a record of any plugin;
and the board's items a plugin made, with no record).

- `where` is `{ field: value | { in: [...] } | { gte, gt, lte, lt } | { exists } }` on `indexes` fields, several combined with and; `order` one `indexes` field, ascending or descending, the id as the tie; pages by `limit` (up to 200) and `after` (the cursor the last page returned).
  `search` is the database's text search over the `search` fields, as documents are searched.
  `aggregate` groups by up to two `indexes` fields and counts, sums, takes the least and the most of numeric fields.
- A write checks the schema, bounds the record to 64 KiB and the collection to the plugin's quota, and keeps the version before it where `history` is on; `update` with `baseVersion` is `plugin.conflict` when the record moved on.
  `archive` keeps a record out of lists; nothing is deleted but by purge, and by a collection's `retention`: every hour the worker removes the records past it, archived or not, with their versions, links and files, so that a collection of deliveries or log lines never reaches the quota, which counts a record while it is kept.
  It looks at a hundred records at a time in the order they were made, each step a statement within the statement timeout whatever history the records carry, for a minute an hour at most, the rest left to the next hour; each collection is swept apart, and one that fails is a line in the log while the others are swept all the same.
  `GET /api/v1/plugins/<key>` answers what the plugin forgets and when (`keeps`), and the settings page says it, for the administrator who turns it on.
- Who reads a record through the console's generic routes and the bridge: a person with a `read` role of the collection, or a `readOwn` role where the record's `owner` is them; and, where the record is linked to a project, only if they may see the project.
  Plugin code reads its own records whole; what it shows is its own responsibility, `ctx.caller` saying who asks.
- Files: `POST .../files` takes bytes from a person's page or from the command and answers a handle good for an hour, a picture kept without what its camera or its editor wrote beside the image, whoever sent it, the handle's `bytes` those kept, and one that cannot be read to its end refused (`file.unreadable_picture`, `400`;
  [ADR-0263](../adr/0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md)); a command attaches the handle to a record, and the console counts the bytes to the plugin's bound.
  `GET .../files/<id>` is read under the record's rule.
- Export: `GET .../export` is JSON Lines, a line per record, version, link, grant and setting, then the list of the files with their hashes; an administrator's.

## SQL

With `storage:sql` consented to, enabling creates the schema `plugin_<key>` and the login role `plugin_<key>`, grants the role `USAGE` and `CREATE` on that schema, which `PUBLIC` is left nothing on, sets its `search_path` to the schema, its `statement_timeout` to ten seconds and its connection limit to four, which is the role's across every process of the deployment, and gives it its password.
The password is drawn by nobody and kept nowhere:
it is a keyed hash of the role's name (HMAC-SHA-256 under a label of its own), keyed with the password the console's own database address carries, so that every process of a deployment, the `api`, the `worker` and the `migrate` role alike,
arrives at the same one by itself, and a process that provisions takes the role from no other ([ADR-0148](../adr/0148-a-plugins-role-has-one-password-every-process-arrives-at-and-the-consoles-user-holds-what-the-role-holds.md)).
The statement that gives the role its password carries what the server keeps of one, its salt and its two keys (SCRAM-SHA-256), and never the password, so a server that logs its statements (`log_statement` of `ddl` or more) writes down nothing a login can be made with.
Where the database refuses to make the role or to change it, provisioning is refused (`plugin.unavailable`) in words that name the role and give the database's code and words, and never the statement: enabling is refused so, and a plugin enabled before is held failed with those words as its problem.
The plugin's `migrations/*.sql`, in the order of their names, are applied as the plugin's role by the `migrate` role under the console's migration lock, those applied recorded in `plugin_<key>._migrations`.
`ctx.sql.query` and `transaction` run on a pool of the plugin's role in the parent, and a result is bounded to 10,000 rows and 4 MiB.

Between the processes of a deployment the role is one.
Each process provisions the plugins it finds enabled at its start, and the `api` when an administrator enables one: provisioning brings the schema and the role to what they must be, whoever ran it last, and where the database refuses a statement because another process changed the same role, schema or grant at that moment, the one refused goes round again.
A process that provisioned nothing, a `worker` started before the plugin was enabled, uses the role once it sees it as provisioning leaves it: able to sign in, holding no power, a member of no role, with its schema, and using no schema of the console's.
It makes and changes nothing on a statement's way, and until then the plugin's statements are refused there (`plugin.unavailable`).
The processes of a deployment reach the database with one address: a role that answers another password than the one a process arrives at is refused in words that say so (`plugin.unavailable`), which is what a process still on the old password is told of the role's new sessions, between a change of the database's password and its own restart.

Provisioning also gives the console's database user what the role holds (`GRANT "plugin_<key>" TO <the console's user> WITH INHERIT TRUE, SET FALSE`), which whoever made a role may give itself.
Only so may a user that is no superuser end the role's sessions and drop what the role owns; the role is a member of nothing, and the console's user may not become it.
Purge keeps the role from signing in, ends its sessions, another process's among them, drops what it owns (`DROP OWNED`), then the schema with everything in it, and the role.
What a role owns outside its schema, a large object, which any role may make, and the privileges it set for what it makes later, would each keep it from being dropped.

The role may use no schema of the console's, `public` (its tables), `drizzle` (the record of its migrations), `transcript` and `feed_order` (the feeds' order), nor another plugin's:
a role that may use a schema can name a table in it, and naming one can hold it up before any right on it is asked for, the board's writes and reads,
its feeds and the console's migrations with it ([ADR-0125](../adr/0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md), [ADR-0133](../adr/0133-the-consoles-schemas-are-closed-to-every-role-when-a-plugin-first-gets-a-schema-of-its-own.md)).
Every role of a new database may use `public` through `PUBLIC`, so provisioning (at enabling, at every boot and in the `migrate` role) first takes from `PUBLIC` whatever it holds on those schemas and says so in the log (`PUBLIC may no longer use these schemas`); from then on every other role of the database uses them only by a grant of its own.
Only a schema's owner may take that from `PUBLIC`: where the console's user does not own `public`, provisioning is refused (`plugin.unavailable`) with nothing made, in words that give the statement the database's owner runs once, `GRANT USAGE, CREATE ON SCHEMA "public" TO "<the console's user>"; REVOKE ALL ON SCHEMA "public" FROM PUBLIC;`.
Enabling the plugin is refused so, and a plugin enabled before is held failed at the next boot with those words as its problem, its statements refused.
A right on those schemas given to the plugin's role by name is taken back, and refused the same way where the console's user may not: the role is then kept from signing in (`NOLOGIN`) and its sessions are ended, so that its statements are refused in every process of the deployment until it is provisioned again.
A role the plugin's was made a member of is taken from it the same way, and refused the same way where the console's user may not (`REVOKE "<role>" FROM "plugin_<key>";`, by the database's owner): a plugin's role is a member of none.
Provisioning lets the role sign in with its last statement, once it is seen to be fit, so that a role shut after a refusal is not opened again by the start of a process that will refuse it too.

A statement of `ctx.sql` is one statement: it is sent with its parameters whether it has any or not, so the server takes a text that holds several for none of them and runs nothing of it (`plugin.invalid_args`); a migration's file is the one text that holds several.
A connection goes back to the role's pool as a new one would be (`DISCARD ALL`), after a statement and after a transaction: what a statement set for its session, its timeout among it, is the role's own again, and what it took for its session, an advisory lock, a temporary table, a listen, is let go.
A connection that cannot be reset, inside a transaction a statement opened and left, is ended.

A transaction answers the plugin that opened it: its name comes from the plugin's own thread, and one another plugin opened is not found (`plugin.not_found`), as one that never was.
A commit or a rollback ends it for its plugin at once: it takes no statement and no second end from then on (`plugin.not_found`), and it stays under its minute until the database answered, since a commit waits behind whatever statement of the transaction still runs, which its plugin may have sent and not waited for.
A transaction its plugin does not end is ended after a minute.
Where it runs nothing, it is rolled back and its connection kept.
Where a statement of it is with the database, which may have set itself any timeout, a rollback would wait behind that statement: the session is ended at the server instead, which rolls back and lets go of every lock at once, and the statement is refused (`plugin.timeout`).
A transaction is ended the same way when its process stops or its plugin is purged (`plugin.unavailable`).

The role's four connections are the deployment's, and each process may open as many.
A process gives a session back two seconds after it is done with it, so that the statements of one command share a session and a process that is only done with its sessions keeps no other from them.
A statement that finds every one taken, which the server says of any process's, waits for one, some five seconds in all, and is then refused (`plugin.unavailable`) in words that say every connection of the plugin's role is taken, and not in the database's, which name the role's limit; a transaction holds its connection until it ends, so four open at once leave none.

A migration is the plugin's own text, may set itself any timeout, and runs under the lock every migration of the console's waits for.
One that runs past the time a step of a plugin's life has, ten minutes, is ended at the server as a transaction past its time is: what it changed is rolled back, the lock goes on to the next, the migrations before it stand, and the plugin is held failed (`plugin.timeout`, `the migration <name> ran past its time`).

What the role can still do beyond its schema, since no right keeps a role that may sign in from it, and what bounds each:

- **Take an advisory lock by number**: the one the migrations run under, the ones a transcript's writes take, and the ones the console tries before a plugin's hooks and jobs, which pass over a round where theirs is held.
  A lock is held no longer than the statement that took it, or the transaction of `ctx.sql` it was taken in, since the connection is reset when either ends.
  That is ten seconds a statement by the role's own setting, and a minute for a transaction, whatever timeout a statement in it set for itself: at the minute its session is ended with the statement it runs.
  The role has four connections, and whoever holds a lock is seen in `pg_locks` beside `pg_stat_activity`, whose `application_name` is `console-plugin_<key>`.
  The feeds' order is not held this way for that reason ([ADR-0125](../adr/0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md)).
- **Notify a channel the console listens on.**
  A notification there says only that something may be new, and whoever hears it reads from where they stood: one from a plugin costs a read that finds nothing.
- **Read the catalogue**, which names the console's tables and says how many rows each is thought to hold, and never a row of them; and call a catalogue function that takes an object's number, which holds that object's lock for the length of the call and conflicts with no read or write of the board's.
- **Make a temporary table**, which the database lets every role do: it goes when its connection is reset.

None of them reads or changes anything of the console's.
A plugin is code an administrator built into the image and consented to; what would end these too is a database of the plugin's own, which nothing has asked for.

What the deployment must allow: the console's database user holds `CREATEROLE`, owns the database or the schema `public`, and is the same user with the same password in every role of the image, in an address that carries the user and the password before the host and neither among its parameters ([deploy/README.md](../../deploy/README.md#plugins-in-the-image)).
Without `CREATEROLE`, or with an address that carries no password or names a user or a password as a parameter, `GET /api/v1/plugins` says `storage:sql` is unavailable in this deployment, and a plugin that declares it cannot be enabled (`plugin.unavailable`).

## The board

- `board.needs` says whether the plugin puts things on a board.
  Enabling one with `required` or `optional`, the administrator makes a project from `board.defaults` (the key, name and description in the workspace's languages, and the mark where the plugin names one, an icon of the pack on a colour, each edited as they like; private; they are its owner) or chooses one that exists, which keeps its own mark; several plugins may bind to one project.
  The install keeps the project's id, and the project's settings page shows the plugins bound to it.
- A plugin is on the projects the administrator names, all or a list, whatever pages and collections it has: one with no `level: project` page hears the events of those projects and reads there all the same.
  A project page is shown in those projects alone.
  Owners do not enable plugins in their projects.
  The projects it is on, with its board project, are the projects it reaches, as itself and for anyone, and no other ([ADR-0080](../adr/0080-a-plugin-reaches-the-projects-it-is-placed-on-and-whoever-may-use-it-is-a-requester-in-its-board-project.md)): a person's call takes it nowhere it is not placed.
- What a plugin makes on a board carries its name: the console writes the link (`plugin_links`: plugin, kind, id) when `ctx.console.tasks.create`, `decisions.ask` or `documents.write` runs, the event carries `plugin = <key>` beside `actor` and `agent`, and the pages and the feed say "through <plugin>" (`plugin` on a task, a decision and a document as the API answers them).
  A person's call acts as the person, in the projects of the plugin's the person may see; a call a plugin makes for a person acts as the person, a member whatever they administer, and the event names the plugin that acted for them as `via`;
  a `console` caller, a job or a hook, and a plugin another calls as itself act as the administrator who enabled the plugin, who owns what it makes, within the plugin's projects alone, through no one.
  A plugin changes, closes, comments or reads the answer of its own items only; it reads every item of its board projects with `board:read`, and by id, for a person, only what the person may see, as a listing shows them.
  Its documents go under `plugins/<key>/`; a write elsewhere is `plugin.forbidden`.
- A decision a plugin raises stays addressed as the plugin addressed it: no person addresses it anew (`decision.plugin_addressed`, [ADR-0096](../adr/0096-a-decision-that-waits-may-be-addressed-anew-by-whoever-may-answer-it.md)), and a hook with `board:read` hears `console:decision.addressed` for the others.
- A decision a plugin raises is a decision as any ([ADR-0042](../adr/0042-a-decision-is-addressed-to-a-person-its-raiser-unless-another-is-named.md)):
  addressed to the person named in `deciderId`, or to the several named in `deciderIds`, any of whom may answer and the first answer ending it ([ADR-0057](../adr/0057-a-decision-may-be-addressed-to-several-people-and-the-first-answer-ends-it.md)), each an active person of the workspace,
  in the board project or not ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md)), else to the administrator who enabled the plugin; answered by anyone of the project, by those it is addressed to wherever they are, and by whoever manages one of them, up the reporting line;
  shown among each person's decisions and in `console work`, read and answered at `/decisions/<id>` and `GET /api/v1/decisions/<id>` by a person who may not see the project, which is where a plugin's page sends them (`frame.navigate("/decisions/<id>")`).
  The command that raised it returns `waiting` and exits with `3`, and the agent waits as it does for `ask`.
  The plugin learns of the answer through `on["console:decision.answered"]`, which `about` lets it map to its record, and whose `data` names the chosen option by its label (`option`) and by the key the plugin gave it (`optionKey`), for its own decisions with `board:decisions` alone, so that it reads the answer without comparing labels or asking again; the person's own answer has no key.
  A plugin never answers of itself; with `people:act` it answers for a person a decision on their plate (`ctx.console.decisions.answer`), with an option or with the words the person typed elsewhere (`own`), which the answer adds as one more option, marked as theirs.
- What a plugin writes for people, a decision's question, body and labels, a task's title and body, a comment's body, is one text, in the language of whoever it is for ([ADR-0065](../adr/0065-a-plugin-writes-one-text-and-a-persons-language-is-kept-from-the-first-time-the-pages-see-them.md)).
  `ctx.console.people.get(id)` says a person's `language`: the one they chose, else the one the pages first saw them in, `null` until then, where the plugin decides, `ctx.console.workspace().language` by default, the workspace's language, which is the first of `languages` too ([ADR-0081](../adr/0081-a-workspace-has-a-language-for-whoever-has-none-of-their-own.md)).
  Where several may answer, it chooses one of them.
  Whoever else reads the text reads it as written, as with what a person writes.
  A Korean sentence that carries a name, a title or a field writes its particle in the one form the word takes, as the console's own Korean does ([ADR-0137](../adr/0137-the-korean-pack-writes-a-particle-in-the-form-its-word-takes-and-a-label-as-it-is-written.md)):
  `asObject`, `asSubject` and `asWay` of `@skillcdn/console/plugin`, and of `@skillcdn/console/plugin/web` for a page's words, are the functions the console writes its own with, and take the word and answer it with its particle.
- Whoever may use the plugin is a requester in its board project ([ADR-0080](../adr/0080-a-plugin-reaches-the-projects-it-is-placed-on-and-whoever-may-use-it-is-a-requester-in-its-board-project.md)):
  a person's call, or a call a plugin makes for a person, raises a decision there with `ask` whether the person may see the project or not, and the decision reaches them as its raiser, at its own address and among the decisions they raised;
  nothing else of the project opens to them, and `tasks.create` and `documents.write` there are refused as for any project the person may not see (`plugin.not_found`).
- Where a record is linked to a project the plugin is placed on and the caller may work there, `ask` and `tasks.create` may name that project instead of the board project.
- While a plugin's board project is archived ([ADR-0193](../adr/0193-a-project-is-archived-never-deleted-read-as-before-and-written-in-by-nobody.md)), what the plugin makes or changes there is refused with `project.archived`, as anyone's is:
  the call on `ctx.console` throws a `PluginRefusal` whose `code` is that one, the console's own, which the plugin reads to say it in its own words, or lets through ("Limits and refusals").
  What the console records of the plugin itself in that project, the `plugin.*` kinds, is kept as before, so the plugin is configured, upgraded by a new image, said to fail and disabled all the same.
  A plugin is enabled with no archived project as its board (`project.archived`).
- Two plugins on one project do not collide: each edits its own, reads all, writes in its own folder; one refers to another's work by reading, or through the other's `api`.

## Events, hooks and jobs

- New kinds of the console's events: `plugin.enabled`, `plugin.disabled`, `plugin.configured`, `plugin.granted`, `plugin.revoked`, `plugin.upgraded`, `plugin.command`, `plugin.failed`, `plugin.purged`.
  `events.plugin` names the plugin on every event a plugin caused, its own kinds and the board's.
  `plugin.configured` names the fields that changed and, for a secret, its `source`: `administrator`, or the host of the answer the console sealed it from.
  `plugin.granted` and `plugin.revoked` name a `grantee` where the role went to a plugin.
  An event a plugin caused for a person names the person as its actor and that plugin as `via`, beside `plugin` ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md)).
  `plugin.command` records the plugin, the command, the arguments (the secret ones as `[hidden]`), the outcome (`ok`, `refused` with its code, `waiting`, `failed`), the duration and the caller's run.
  They are in the board project's feed where there is one, and always at `GET /api/v1/plugins/<key>/events`, for whoever may read them there ("REST").
- A plugin's own events (`ctx.events.emit`, the kind named as a `key`, the data JSON up to 16 KiB) go to `plugin_events` (plugin, kind, data, at; 100,000 kept, for ninety days, the janitor sweeping the rest), reach the frames of that plugin that subscribed, read at `GET .../plugin-events?after=&limit=` by its role holders, and the hooks of plugins with `events:plugins` on `plugin:<key>:<kind>`.
  They are not the board's feed.
- Hooks run in the `worker` role's host.
  A dispatcher reads the console's events and `plugin_events` from a cursor per plugin (`plugin_cursors`, begun at the end of both streams when the plugin is enabled, so that it is not told of everything that ever happened), each plugin under an advisory lock of its own, so that one process dispatches to a plugin at a time and two processes to two plugins at once.
  The lock is held by a transaction the server lets idle for as long as a pass may take on the plugin, its time, the hook begun last and a minute more, in place of the thirty seconds an idle transaction has otherwise, and it is taken with two keys, which no job's lock of one key can be.
  A process delivers to a few plugins side by side, a quarter as many as it has database connections, at least one and four at most (one at a time in the `worker` role, whose pool has four), since each holds a connection for its lock and takes more for its queries and its hook's calls on `ctx`:
  a plugin whose hook waits on a slow service, or waits out its backoff, holds up no plugin delivered to beside it, and the pool keeps room for the rest, the API's requests where the `api` role carries the worker.
  A plugin that has had twenty seconds of a pass leaves the rest of its events to the next.
  It delivers each event to the handler that named its kind; a console event is delivered for the plugin's board project, the projects it is on, the items it made and what it caused, and, for a plugin with `people:read:all`, the workspace's people events (`person.*`), teams' events (`team.*`) and agent accounts' events (`agent.*`:
  how one stands now, `agent.state_changed`, [ADR-0085](../adr/0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md), and that its sign-in to its product ends within days, `agent.sign_in_ending`,
  [ADR-0261](../adr/0261-a-runner-knows-when-its-products-sign-in-ends-and-says-so-ahead-the-account-renews-it-and-whom-it-reports-to-is-told-when-the-end-is-close.md)), with the kind, the ids and the time, and the content and the actor with `board:read`, or with `people:read:all` for a people event, since the directory is its to read.
  Delivery is at least once and in order: a handler that fails is retried five times with doubling backoff, then the event is skipped with a `plugin.failed` event; a handler has thirty seconds.
  A try in which the console itself could not make the event ready, or could not call the hook, counts as a try the hook failed, so that an event it can never deliver is skipped the same way and does not hold the plugin at it.
  Each stream is read no further than its settled end, the highest number below which no change is still under way ([ADR-0125](../adr/0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md)), and a cursor begins there: an event numbered before another and committed after it is delivered once it is there, in the order of the numbers, and never passed over.
  Every delivery carries the event's `id` and the `attempt`, 1 the first time, so that a hook keeps from acting twice by the id alone, where before it had to make a key of the kind, the record and the time.
  A hook told to come back later by the service it called, a rate limit or an outage, says so with `retryAfterMs` in the data of its refusal (`throw new PluginError("rate_limited", message, { retryAfterMs })`), and the next try waits that long, within an hour, in place of the backoff; the try still counts.
- Jobs run in the `worker` role's host, with the `jobs` capability, each under an advisory lock, never two at once nor twice for one time it was due, its row read again under the lock, the lock held by a transaction the server lets idle for the job's five minutes and a minute more, in place of the thirty seconds an idle transaction has otherwise;
  `plugin_jobs` keeps the last run, its outcome and the next time, the first run one period after the scheduler first sees the job, a job without `at` due next a period after the time it was due, however long its run took, and the periods the console was away for skipped, not run one after another, `at` read in the workspace's time zone;
  a failed job is a `plugin.failed` event, at most one an hour per job, and a line in the log every time.
  A job has five minutes.
  The jobs are seen ([ADR-0128](../adr/0128-a-plugins-jobs-are-seen-and-one-that-keeps-failing-is-a-problem-of-its-plugin.md)): `plugin_jobs` keeps since when a job has failed, run after run, its first failure after it went well, cleared when it goes well again;
  `GET /api/v1/plugins/<key>` answers each job the module declares with how often it runs, its last run and outcome, its next time and that moment (`jobs`), and a job that failed twice running is a problem of its plugin, `the job <name> has failed since <moment>`, among `problems` on both routes until its next run goes well, for whoever lists the plugins and on the settings pages.
  The problem says where the reason is, the `plugin.failed` event among the plugin's events, and never the reason itself, which is what the plugin's code said about a project's work;
  that event is written in the plugin's board project where it has one, so a reader the project is closed to is told that the reason is in that project and that a member of it or an administrator reads it, in place of being sent to an event they may not read.
  One failure is not said there: a host away for a moment fails a run and the next goes well.
  A job the code no longer declares, and a plugin that is not enabled with `jobs`, have no such problem, and no next time.
- What a console event tells a hook with `board:read` is its `data` as the feed has it ([rest.md](rest.md), the events of a project), beside the ids of what it is about (`taskId`, `decisionId`, `runId`, `documentId`, `goalId`), so that a plugin that tells of an event elsewhere says what happened without sending its reader to the console.
  A `task.moved` that the end of a run made names the run (`runId`), and where it put the task up for review and the run ended with words, their first words (`excerpt`), as a move out of review carries the first words of its verdict; `ctx.console.runs.get(runId)` answers the words whole (`summary`).
  A move a person made by hand names no run and quotes nothing.
  A `task.commented` names its comment (`commentId`), and so does the `task.moved` of a verdict given with words, whose words are that comment: `ctx.console.comments.get(commentId)` answers it whole, where `excerpt` is its first line with the marks taken out ([ADR-0251](../adr/0251-an-event-names-the-comment-or-the-run-it-is-about-and-a-plugin-reads-that-one.md)).
  From 0.7.0: an event of a console of before names neither, and a plugin told by one quotes the excerpt.
  A `task.updated` says what changed, beside the names in `fields` ([ADR-0257](../adr/0257-a-change-to-a-task-says-what-each-field-was-and-became-and-its-event-keeps-a-bounded-diff-of-the-body.md)): `changes` holds `{ from, to }` for each short field (`title`, `priority`, `startsOn`, `dueOn`, `category` by key, `goalId`, `parentId`, `reviewer` by the member's id;
  `null` for none), `{ added, removed }` of ids for `workers`, and for `body` the lines that changed as a unified diff (`diff`), with how many were put in and taken out (`added`, `removed`) and `cut: true` where the bound, `MAX_BODY_DIFF_LENGTH` characters, cut it.
  They are the values of that change, read where it was made, where `ctx.console.tasks.get` answers the task as it is now.
  The diff is what a person wrote: shown as text, in a block of code, never as markup.
  From 0.7.0 too: without `changes`, name the fields.
- `WORKER_IN_PROCESS` puts hooks and jobs in the `api` role's host.

## Between plugins

- `requires` is enabled first and stays enabled: enabling a plugin whose requirement is not enabled, or not in range, is `plugin.requires`; disabling one that another enabled plugin requires is `plugin.required_by`.
- `plugins:<key>` lets a plugin call `ctx.plugins.get(key).api.<name>(input)`; the callee checks `input` with its schema and runs with the caller passed through: a person as themselves, so that the callee's roles decide again;
  the console's own call (a job, a hook, a webhook) as the calling plugin, `{ kind: "plugin", plugin, roles, for: null }`, with the roles granted to it in the callee and no more ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md));
  and `.for(personId)`, with `people:act`, as the plugin for that person, `for` the person and the roles those the plugin and the person both hold, in the person's language.
  A callee that is disabled is `plugin.disabled` to the caller; a callee may refuse `kind: "plugin"` where its rules need a person.
  A plugin calls no api of its own: its code runs directly, and through `ctx.plugins` it would be called as another plugin, for anyone with `people:act`; a manifest that asks `plugins:<its key>` is refused, and so is the call.
- `events:plugins` is the loose coupling: a plugin emits, another listens; a payload is the emitter's to define and document.

## Lifecycle

| State | How it comes about | What works |
|---|---|---|
| installed | the package is in `PLUGINS_DIR` with a manifest, and loads | listed in the settings; nothing else |
| failed | the manifest is invalid, the key is taken, `pluginApi` is not served, the console is outside `console`, `requires` names a plugin that is missing, the server module does not load, or the installed `dataVersion` is newer than the code's | listed with its reasons; a `plugin.failed` event; the console boots on |
| enabled | an administrator consented to the capabilities, bound the board, named the projects and filled the required settings, and `onEnable` ran | everything |
| needs consent | a new version asks capabilities the install lacks | nothing but the settings, until consented |
| disabled | an administrator disabled it and `onDisable` ran, or a required plugin is gone | nothing; the data kept; the tabs gone; commands `plugin.disabled` |
| orphaned | the package left the directory while the install stays | nothing; the settings offer export and purge |
| purged | an administrator purged it, naming the key again | nothing remains but the board's items, marked |

Upgrades: the `migrate` role, before the `api` and `worker` roles start on a new image, runs each enabled plugin's SQL migrations and `upgrades` from the installed versions to the manifest's, in a host of its own, under the console's migration lock.
An upgrade runs as the plugin itself, with every role of its own, and reaches through `ctx` what a job reaches: its records, its SQL, the board within its capabilities, its events and its outbound requests; its secrets only where the role is given the sign-in configuration the `api` role has, which a deployment need not give it.
Each step that went through moves the install one data version on and leaves `plugin.upgraded`; a step that fails stops that plugin there with `plugin.failed` and its reason, and the other plugins go on.
The role's last line, `plugin upgrades applied`, says how many steps ran and how many plugins are left behind their code (`failed`, with their keys in `behind`), and is an error where there is one; the role ends well either way, since the console's own migrations went through.

A plugin whose records are behind its code, because the role did not run or a step failed, stays enabled and is loaded: a plugin is written to read the records of the version before.
It is said, though: `problems` on `GET /api/v1/plugins` names the data version of the records and of the code, to an administrator on the settings page and to whoever runs `console plugins`.
`GET /readyz` is the console's; a plugin's state is on `GET /api/v1/plugins`.

## The host

- The `api` and `worker` roles each spawn a child process for each plugin from the console's own code (`dist/plugin-host.js`), as `node --permission --allow-fs-read=<PLUGINS_DIR>,<each plugin's directory>,<the host's own directory> --allow-worker dist/plugin-host.js`, with an environment of nothing but what Node needs, no database credentials, and no configuration but what the parent sends it:
  the plugin to load and its limits ([ADR-0238](../adr/0238-each-plugin-runs-in-a-host-process-of-its-own-and-the-console-reads-what-it-says-in-frames-under-a-bound.md)).
  The parent writes to the host's standard input and reads from its fourth descriptor frames of a length in four bytes and a value in V8's serialization, not Node's IPC channel: a plugin's thread can write into its host's descriptors, so a frame over its bound, one that does not read as a value, or a value that is no host's message ends that host, which is started again as one that died.
  A frame holds 11 MiB at most: the longest of twice the bound of a message, the longest answer the console hands a plugin whole, a file or an outbound answer of 10 MiB, and the bytes a call on `ctx` carries, a request's body of 10 MiB, and a mebibyte for what stands around the bytes.
  The console writes none longer, since a host ends on one as the console ends a host:
  an answer to a call on `ctx` that no frame holds is refused to the plugin as `plugin.too_many`, a call into a plugin that none holds is not made, and the host stays up ([ADR-0266](../adr/0266-a-frame-holds-the-longest-answer-the-console-hands-a-plugin-whole-and-an-answer-over-it-is-refused-and-never-written.md)).
  Nor does the host: a call on `ctx` that no frame holds is refused to the plugin as `plugin.too_many`, and an answer that none holds fails its call so ([ADR-0284](../adr/0284-a-call-on-ctx-carries-its-bytes-as-bytes-up-to-what-an-answer-may-be-and-its-host-writes-no-frame-over-the-bound.md)).
  Every value read is walked first, each place it stands counted, a shared reference and a cycle each time they are met: past a million places, 256 levels, or twice a frame's bytes in characters and binary bytes, or of a kind V8 does not read back, it is no message; a call on `ctx` carries 32 arguments at most.
  An answer over the bound of a message fails its call, and a line a plugin logs is cut to 2,000 characters, its fields left out past 16 KiB, wherever in the host it was written.
  A message is the plugin's whose host it came from, whatever it names; what a host writes to its standard output and error is logged under its plugin, within its lines a minute.
  A plugin's directory is its real path, so a package linked into `PLUGINS_DIR` from a checkout, as it is while a plugin is written, is read where it is.
  No `--allow-fs-write`, `--allow-child-process`, `--allow-addons` or `--allow-wasi`.
- The host loads its plugin's server module in a worker thread, with `resourceLimits` from `PLUGIN_MEMORY_MB_AT_MOST`, after hardening the thread:
  a module hook refuses `node:net`, `node:http`, `node:https`, `node:http2`, `node:tls`, `node:dgram`, `node:dns`, `node:child_process`, `node:cluster`, `node:worker_threads`, `node:vm`, `node:inspector`, `node:repl`, `node:wasi` and `node:v8`, as well as the names Node keeps for compatibility that reach the same network (`node:_http_client` and its kin, `node:_tls_wrap`),
  by whichever way they are asked for, `process.getBuiltinModule` too, and whatever name a resolver the plugin patched turns into one of them; the thread registers no module hook of its own (`module.registerHooks` and `module.register` are refused);
  `globalThis.fetch`, `WebSocket`, `EventSource` and `process.binding` are removed; `process.kill`, a socket's `connect` and a server's `listen` are refused, whatever built-in reaches them; `process.env` is emptied.
  Reading files is the plugin's own directory, by the permission model; writing is nowhere.
- The parent runs four calls on `ctx` of a plugin at once; the rest wait their turn in order, each within its own call's time, and a plugin keeps a thousand waiting at most, carrying 64 MiB of arguments together at most.
  Across the plugins of a role, at most half of `DATABASE_POOL_MAX`, one at least, run at once; a call on `ctx.fetch` or `ctx.plugins` takes its plugin's turn alone ([ADR-0239](../adr/0239-a-plugin-runs-four-calls-on-ctx-at-once-and-the-plugins-of-a-process-hold-half-its-pool.md)).
- The host's main thread is the broker: a call on `ctx` is a message from the thread to the broker to the parent, which decides and performs it and answers; a message is JSON up to 4 MiB, its bytes counted as bytes:
  a call's bytes, a request's body or a payload to sign, up to 10 MiB beside its JSON, and an answer's, a query's export, with its JSON ([ADR-0284](../adr/0284-a-call-on-ctx-carries-its-bytes-as-bytes-up-to-what-an-answer-may-be-and-its-host-writes-no-frame-over-the-bound.md)); files a person sends travel as handles the parent resolves.
- A thread that runs past its time (`ctx.signal` fires first, then the broker ends it), grows past its memory or crashes is ended alone; the broker starts it afresh, and the call that was running fails as `plugin.timeout` or `plugin.unavailable`.
  Module-level state does not survive; state is in records.
- A host that dies is restarted by its parent, after a wait that doubles to thirty seconds; while it is away, its plugin's calls are `plugin.unavailable`, and every other plugin and the console answer on.
- The `migrate` role spawns the hosts to run upgrades and stops them.
  `WORKER_IN_PROCESS` means one set of hosts.
  Each host is a Node process of about 49 MiB beside its plugin's thread (Node 24, under the permission model).

## REST

Under `/api/v1/plugins`.
Who may call: *anyone* signed in or on a token, *roles* a person holding a role the thing names, *admin* an administrator.
The shapes of these routes are in `@skillcdn/console/api` and in the REST snapshot ([ADR-0043](../adr/0043-the-rest-contract-is-held-to-a-snapshot-taken-at-the-floors.md)); what a plugin's command or query carries is the plugin's.

| Route | Who | What |
|---|---|---|
| `GET /api/v1/plugins` | anyone | the plugins a member may know of (the enabled ones; every state for an administrator): key, name, description, version, the consoles it declares it runs on (`console`, or `null`), state and reasons, the caller's roles, the menu, the pages and widgets the caller may see, the board project's key; and whether `storage:sql` is available in this deployment |
| `GET /api/v1/plugins/<key>` | anyone | one plugin: the above, its commands and queries (name, about, args), its skills address, its settings without the secrets (whether each is set, and for a secret `setAt`, `expiresAt`, `source`, `hosts` and `use`; for a keyed one `keyed` and `keys`, each `{ key, setAt, expiresAt, source }`) |
| `POST .../enable` | admin | `{ consent: [...], board: { create: { key, name, description, color?, glyph? } } \| { project: "<key>" } \| null, projects: "all" \| [...], settings: {...} }`; `color` and `glyph` are the mark of the project made, held as a project's own are, an icon the pack lacks refused |
| `POST .../disable` | admin | |
| `PATCH .../consent` | admin | `{ consent: [...] }`: what an enabled plugin holds from now on, every capability it requires named again and the optional ones to keep on; a `plugin.configured` event with `capabilities` |
| `PATCH .../settings` | admin | `{ values }`, without secrets |
| `PUT .../secrets/<name>`, `DELETE .../secrets/<name>` | admin | `{ value }`; never read |
| `PUT .../secrets/<name>/keys/<key>`, `DELETE .../secrets/<name>/keys/<key>` | admin | the value of a keyed secret under one key ([ADR-0111](../adr/0111-a-secret-setting-may-keep-one-value-per-key.md)): `{ value }`, never read; a new key past `max` is `plugin.too_many` |
| `GET .../grants`, `POST .../grants`, `DELETE .../grants/<id>` | admin | `{ role, person?: id, project?: key, plugin?: key, team?: key, everyone?: true }`, one of the five; a grant answers `plugin`, or `team` as `{ key, name }`, where the role went to one |
| `POST .../invoke` | roles | `{ argv: [...], files?: [handles], project?: key, run?: id }`: the words as typed, the command's or the query's name first; the handles of the files uploaded for its `file` arguments, in declaration order; the project the call is on; the run it is for, one of the caller's open in the board project, where several are. `{ kind: "command" \| "query", text, data, waiting, project }`, `project` the key of the project the decision named in `waiting` waits in, the one it was raised in, its board or another, where the caller reaches the decision and `null` where they do not; with nothing waiting, the key of the plugin's board project, or `null`; a query's file as `data.file` with `name`, `type`, `bytes` and `base64`; or the refusal |
| `POST .../commands/<name>` | roles | `{ args, project?, run? }`, the arguments as JSON by name, for the pages; the same answer |
| `GET .../queries/<name>?args=<json>&project=` | roles | the query's JSON, or its file as bytes with `content-disposition` |
| `GET .../records/<collection>?where=&order=&limit=&after=&q=&project=` | roles | the records the caller may read |
| `GET .../records/<collection>/<id>[?version=]`, `GET .../records/<collection>/<id>/versions` | roles | one record, a version of it, its versions |
| `POST .../files`, `GET .../files/<id>` | roles | a file for a command (a handle, good for an hour); a record's file |
| `GET .../people/<id>/picture` | roles, `people:read` | the picture of a person the asker may see, or of anyone with `people:read:all`; it names the person, never an address ([ADR-0063](../adr/0063-a-frame-reads-a-persons-picture-by-the-person-and-a-plugin-reads-who-it-granted-a-role.md)) |
| `GET .../events?limit=&offset=&kind=` | *admin*, every event of the plugin; anyone else who may know of the plugin, only the events of a project they may see, as that project's own feed shows them, and of the events that belong to no project only those that tell nothing of another person's doing | the plugin's events the caller may read, newest first, whether or not it has a board project |
| `GET .../plugin-events?after=&limit=` | roles | the events the plugin emitted (`ctx.events.emit`), after a number, oldest first: `{ items: [{ id, kind, data, at }], more, newest }`, `newest` the number of the plugin's newest event, 0 where it has none, so that a frame reads the stream from where it stands; both within the stream's settled end ([ADR-0125](../adr/0125-a-feed-is-read-no-further-than-its-settled-end-which-its-writers-hold-a-lock-for.md)), so that a frame that comes back with a number has passed over nothing; `503` with `feed.unsettled` and `retry-after: 1` from a process that has not seen the stream settle while an event is being written, where `newest` would be the stream's beginning: a frame asks again at its next tick |
| `GET .../skills`, `.../skills/one?path=&cursor=`, `.../skills/file?path=&offset=&limit=`, `.../skills/browse?path=&cursor=&limit=`, `.../skills/find?query=&path=&cursor=&limit=`, `.../skills/rows?path=&heading=&cursor=&limit=`, `.../skills/code?path=&heading=&cursor=&limit=` | anyone who may know of the plugin | the plugin's skills, a pack of its own at `/local/plugins/<key>`, read from its package on the console's machine as a `local` pack is ([ADR-0031](../adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)) |
| `ANY .../x/<name>[/<rest>]` | a person, or nobody | an endpoint, with `endpoints`: a `person` endpoint for whoever is signed in or presents a token and holds a role it names (a browser's session asking for what is not a read, from elsewhere than the console's own pages, counts for nobody; the session of a command signed in as the account itself is presented as a token is and taken as one), a `webhook` endpoint for nobody, run as the console with every role and held to 600 requests a minute per plugin (`plugin.rate_limited`) |
| `GET .../export` | admin | JSON Lines, and the list of the files |
| `POST .../purge` | admin | `{ confirm: "<key>" }` |
| `GET .../frame?page=<key>\|widget=<key>&project=<key>` | anyone, no session | the frame document |
| `GET .../web/<version>/<path>` | anyone, no session | a file of the bundle, immutable; a script of a plugin that lists `outbound:webrtc` as optional is kept nowhere |
| `GET /api/v1/plugin-runtime/console.css` | anyone, no session | the console's stylesheet, for frames |
| `GET /api/v1/plugin-runtime/fonts.css` | anyone, no session | the faces of the console's own build, for frames; empty where the server has no build |
| `GET /api/v1/plugin-runtime/assets/<file>` | anyone, no session | a font of the console's build, immutable |

Some routes need more than their row:

- `GET /api/v1/plugins/<key>`: `boardDefaults`, the project its manifest proposes, `{ key, name, description, color, glyph }` or `null`, the mark `null` where it names none and the icon one of this console's pack (`color` and `glyph` answered from 0.6.1), `needsTimeZone`, whether the plugin reads a time of day while the workspace has no time zone, `keeps`,
  the collections it forgets after a while with their days, and `jobs`, each job its module declares as the scheduler keeps it, `{ name, every, at, lastRunAt, lastOutcome, nextAt, failedSince }` ([ADR-0128](../adr/0128-a-plugins-jobs-are-seen-and-one-that-keeps-failing-is-a-problem-of-its-plugin.md));
  for an administrator the consent, the grants, the projects and `asks`, how the roles it asks of other plugins stand.
- `POST .../invoke`: the words as typed, parsed by the console against the definition (`parseArgv`: the positionals in declaration order, `--name value` or `--name=value`, a boolean flag alone, a list as the flag repeated or with commas between, `--` ending the flags;
  a person by login or `me`, a project by key and a file by its handle resolved to what the caller may see or uploaded, a person who may be anyone among everyone where the caller's role opens the directory ([ADR-0185](../adr/0185-a-person-a-plugins-command-names-may-be-anyone-of-the-workspace-for-a-role-that-opens-the-directory.md))).
- `GET .../events?limit=&offset=&kind=`: Of the events that belong to no project, someone who is no administrator reads their own doing, a `plugin.command` they ran among it, and what the console says of the plugin with nobody in it, `plugin.failed` and `plugin.upgraded`; never another person's command, which carries who ran it and its arguments, whom a role went to, or an administrator's act.
  A token reads as its person.
  What the caller may not read takes no place in a page and is not counted in `more`, with no word that it is there.
  Of one kind where `kind` names one, `plugin.failed` for what went wrong in it, a word that is no kind of event refused (`invalid`).
- `GET .../skills`, `.../skills/one?path=&cursor=`, `.../skills/file?path=&offset=&limit=`, `.../skills/browse?path=&cursor=&limit=`, `.../skills/find?query=&path=&cursor=&limit=`, `.../skills/rows?path=&heading=&cursor=&limit=`, `.../skills/code?path=&heading=&cursor=&limit=`:
  answered as a project's reads are, the tables and the code blocks of its documents as data among them ([ADR-0100](../adr/0100-a-packs-tables-and-code-blocks-are-had-as-data-through-the-console.md)); `status: none` for a plugin that ships none.
- `ANY .../x/<name>[/<rest>]`: The request's body up to 1 MiB, its headers cut to `content-type` and those the definition names, the console's credentials never among them (the cookie, `proxy-authorization`, and an `authorization` that holds a token or a command's session of the console's;
  a service's own authorization is handed over where it is named); the answer's status, its `content-type`, `location` and `cache-control`, and its body, under the console's own `nosniff`, `no-store` and a sandboxing policy.
  A method the definition does not name is `plugin.invalid_args`.

## The command

`console plugins` and `console plugin <key> …` are two entries of the command's table; the command sends words and renders the generic shapes, and knows nothing of any plugin.
`console help` gains one line: the plugins of this console, if any, are `console plugins`, and one of them `console plugin <key>`.

| Command | Asks | Says |
|---|---|---|
| `plugins` | `GET /api/v1/plugins` | a line per plugin: key, name, version, state, the caller's roles |
| `plugin <key>` | `GET /api/v1/plugins/<key>` | the description and the agent note; its problems, a job that keeps failing among them; a line per command and query, its usage in brief, the positionals and the required flags, the rest as `[options]`, since an agent reads this whole at every first use; the skills (`console plugin <key> skills`); the board project, or while it has none the one `enable --board new` would make, with the mark the plugin names for it; a line per job, how often it runs, how its last run went and since when it has failed, and when it runs next, where the console names them; the settings an agent should know |
| `plugin <key> help [<command>]` | the same | one command whole, in the form of `console help <command>`: the forms, every argument, the limits, the refusals; without a command, every one in the brief form |
| `plugin <key> <command> [args] [--<flag> <value>]... [--file <path> \| -] [--run <id>] [--json]` | `POST .../files` where `--file` or `-`, then `POST .../invoke` with the words as typed, the handle, the project the command works in and the run named | the command's `text`, or its `data` with `--json`; a query's answer as JSON, a file it answers saved under its name; exit `0`; `3` with `waiting`, printing the decision's id, the project it waits in and `console decision <id> --wait`, which reads the decision wherever it is, from a checkout bound to another project or none; `1` on a refusal, in the console's form. `--json`, `--url`, `--account`, `--project`, `--file` and `--run` are the command's own wherever they stand; every other word is the plugin's |
| `plugin <key> records <collection> [<id>] [--where <field>=<value>]... [--search "<words>"] [--project <key>] [--order <field>[:desc]] [--limit <n>] [--after <cursor>] [--archived] [--versions]` | `GET .../records/...` | the records, one a line, or one whole, or its versions |
| `plugin <key> events [--kind <kind>] [--limit <n>] [--offset <n>]` | `GET .../events` | the plugin's events the caller may read ("REST": every one for an administrator; for anyone else those of the projects they may see, their own commands, and the console's word of the plugin), newest first, one a line: its number, when, its kind, who did it and through what, and what it says, the problem of a `plugin.failed`, the command and how it ended of a `plugin.command`; `--kind plugin.failed` for the failures alone, which is where a job's failure says why; a page of up to 100, 50 unless said; where the console answers none, `No event of <key> that you may read`, which says nothing of whether the plugin has others |
| `plugin <key> skills [--search "<words>"]`, `plugin <key> skill <path>` | `GET .../skills...` | as `console skills` and `console skill` |
| `plugin <key> enable [--consent <capability>,...] [--board new\|<key>] [--projects all\|<key>,...] [--set <key>=<value>]...`, `plugin <key> disable`, `plugin <key> capabilities [--consent <capability>,...|none]`, `plugin <key> settings [--set ...]`, `plugin <key> secret <name> [--key <key>]` (the value typed unseen at the terminal, or piped in; never an argument; `--key` for a keyed secret, one key at a time), `plugin <key> grant <role> --person <member>\|--project <key>\|--everyone`, `plugin <key> revoke <grant>` | the administrator's routes | what changed |

One command needs more than its row:

- `plugin <key> enable [--consent <capability>,...] [--board new|<key>] [--projects all|<key>,...] [--set <key>=<value>]...`, `plugin <key> disable`, `plugin <key> capabilities [--consent <capability>,...|none]`, `plugin <key> settings [--set ...]`, `plugin <key> secret <name> [--key <key>]` (the value typed unseen at the terminal, or piped in; never an argument;
  `--key` for a keyed secret, one key at a time), `plugin <key> grant <role> --person <member>|--project <key>|--everyone`, `plugin <key> revoke <grant>`:
  `enable` prints what each capability opens before asking the console, and refuses without `--consent` naming every capability the manifest requires; `capabilities` says what the plugin holds, and with `--consent` which of the optional ones it holds from now on.

The rules an agent reads carry the plugins:
`GET /api/v1/rules` and `GET /api/v1/projects/<key>/rules` answer `plugins`, each with its `key`, `name`, `agentNote` and `description` by language and the caller's `roles` in it, and `console take` and `console rules` print, after what the project adds to the rules and before the rest,
a section `## Plugins` with a line per plugin bound to the project (as its board project, or on it) that the caller holds a role in, `- <key> (<name>): <agentNote> Start with console plugin <key>.`, the note in the caller's language where the manifest has it, the description where it has no note; `console rules` at the workspace lists every plugin the caller may use.
Nothing else of a plugin reaches an agent unasked.
`console help` names the two commands in a section of their own, and `console skills` ends with where a plugin's skills are.
The skill `working-the-board` says: when the rules name a plugin, read `console plugin <key>` and its skills before its first command.

## Pages

### The frame

`GET /api/v1/plugins/<key>/frame?page=<key>` (or `widget=<key>`), with `&project=<key>` on a project, answers a document the console writes, with no session needed and nothing a session would add:

```html
<!doctype html>
<html lang="<language>" data-console="<origin>" data-plugin="<key>" data-page="<key>">
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="<origin>/api/v1/plugin-runtime/fonts.css">
  <link rel="stylesheet" href="<origin>/api/v1/plugin-runtime/console.css">
  <link rel="stylesheet" href="<origin>/api/v1/plugins/<key>/web/<version>/index.css">
</head>
<body><div id="root"></div><script type="module" src="<origin>/api/v1/plugins/<key>/web/<version>/index.js"></script></body>
</html>
```

with the headers `content-security-policy: default-src 'none'; script-src <origin>/api/v1/plugins/<key>/web/<version>/; style-src <origin>/api/v1/plugins/<key>/web/ <origin>/api/v1/plugin-runtime/; img-src <origin>/api/v1/plugins/<key>/web/ data: blob:;
font-src <origin>/api/v1/plugins/<key>/web/ <origin>/api/v1/plugin-runtime/; connect-src 'none'; frame-ancestors <origin>; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox`,
`referrer-policy: no-referrer`, `x-content-type-options: nosniff` and `cache-control: no-store`.
`<origin>` is the origin of the page that embeds the frame, read from the request's `referer`: `PUBLIC_URL`'s, or the loopback a person's own console is served on by `console serve` ([ADR-0014](../adr/0014-a-persons-own-console-is-served-from-their-machine-by-the-command.md)); any other, or none, is not found.
A plugin that is not enabled, or a page or a widget it does not declare, is answered 404 with a blank document under `default-src 'none'; script-src 'sha256-<its one script>'; frame-ancestors <origin>; base-uri 'none'; form-action 'none'; sandbox allow-scripts`, whose one script tells the page `unavailable`, so that a frame never shows an answer meant for a program.
The console's page embeds the frame as `<iframe sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox" referrerpolicy="origin" src=...>`, a page's with `scrolling="no"` as well (below).
The document's origin is opaque: no cookie travels, the API is out of reach, and its scripts are the bundle's alone.
`allow-forms` is there so that a page's form fires its `submit` event, which a browser drops with the submission otherwise; `form-action 'none'` keeps a submission from going anywhere, so a page handles the event itself and speaks over the bridge.
`allow-popups` and `allow-popups-to-escape-sandbox` are there so that a link a person presses opens in a new tab:
the browser lets the frame open a window for a press in it alone, one a press, and the window is a page as any, out of the sandbox, with no opener and no referrer as `frame.open` opens it ([ADR-0078](../adr/0078-a-frame-opens-its-links-itself-and-the-browser-holds-it-to-a-press-in-it.md));
the console's page admits no frame but its own under `frame-src 'self'`, so a window a plugin opened with an opener could send the frame nowhere.
The headers are proven by an integration test, and a browser is seen to enforce them by `pnpm test:browser`, a real Chromium against the console listening on this machine, apart from `pnpm check` (`apps/console/src/http/plugin-frame.browser.test.ts`).
The files of the bundle, `GET .../web/<version>/<path>`, are served from the package's `web` directory with `cache-control: public, max-age=31536000, immutable` (`no-store` on the preview console of `pnpm dev:plugins`, where a plugin is rebuilt under one version and a browser that kept a build would run it against a server that answers something else),
`cross-origin-resource-policy: cross-origin` and `access-control-allow-origin: *`, since the frame's origin is not the console's and a module script, as a font, is fetched with CORS; the console's stylesheet for frames carries the same two.
The document links `fonts.css` before the stylesheet: the `@font-face` rules of the console's own build, their files served at `GET /api/v1/plugin-runtime/assets/<file>`, fonts alone, so that a frame reads in the console's faces; empty where the server has no build.
In a frame document the stylesheet paints no background and lets the document be as tall as its content (`html[data-console]`), so that the box the console draws shows through and the frame shrinks as well as grows.
A page's frame never scrolls itself: it is as tall as its page, the console's page scrolls it, and the console embeds it with `scrolling="no"`, which the HTML standard has a browser keep from scrolling whatever the document's `overflow`, so that a wheel over a page moves the console's page,
also where the frame is a fraction of a pixel shorter than its page or its height has yet to catch up with a page that grew (Firefox scrolls a frame by that much and holds the wheel to it); a page at the most a frame grows to, 20,000 pixels, scrolls the rest of itself inside, and a widget's frame is as its document has it.
Until the page has drawn, the console shows a spinner in the frame's place and the frame not at all: until the page grows past the height it had before it drew anything, which its first `resize` says, or five seconds after the frame loaded or said `ready`, whichever is first, so that a page that draws nothing is shown as it is.
A bundle holds no secret, since anyone may fetch it.
The console's own pages gain `frame-src 'self'` in their policy and nothing else.

### The bridge

The console's page and the frame speak over `postMessage`, every message `{ v: 1, t, ... }`; the page accepts messages from the frame's `contentWindow` alone, the frame from the origin in `data-console` alone.

| From | `t` | Carries |
|---|---|---|
| the page | `init` | `plugin: { key, version }`, `page` or `widget` (with `size`, the size the widget has, [ADR-0059](../adr/0059-a-person-arranges-the-front-pages-widgets-from-the-sizes-each-comes-in.md)), `project?: { key, name }`, `person: { id, login, name, language, admin }`, `workspace: { name, language, languages, timeZone, weekStart, firstDay }` (`language` the workspace's language, `en` where none is set, first in `languages`; none from a console older than it; `firstDay` the day a week begins on with the workspace's setting applied, 1 for Monday, 7 for Sunday, for a calendar to start from; none from a console older than it), `roles`, `path` (what follows the page in the address), `language`, `theme: { [token]: value }` |
| the page | `result` | `id`, `ok`, `value` or `error: { code, message }` |
| the page | `event` | `kind: "records" \| "command" \| "plugin"`, `data`: something of this plugin changed. `command` and `records` come from the project's feed, on every `plugin.command` of the plugin on the project the page is on; `plugin` from `GET .../plugin-events`, asked for every few seconds while a frame of the plugin listens and the page is in view, once for all the plugin's frames on the page, from where the stream stood when the first of them listened |
| the page | `theme` | the tokens, when the console's look changes |
| the page | `path` | `path`, when the console navigated within this page's address |
| the page | `size` | `size`, when the widget has another of the sizes it comes in: the person chose it, or the page's width changed the grid |
| the frame | `ready` | nothing; the page answers with `init` |
| the frame | `unavailable` | nothing; the page shows a line of its own in place of the frame. The document the console serves when there is nothing to show says it: a plugin that is off, a page or a widget it has not |
| the frame | `call` | `id`, `method`, `params`: `command` (`name`, `args`), `query` (`name`, `args`), `records.list`, `records.get`, `records.versions`, `files.get` (`id`; the bytes come back transferred), `files.put` (`bytes`, `name`, `type`; a handle comes back), `people.picture` (`id` of a person; the bytes and their type come back transferred) |
| the frame | `navigate` | `path`: a path of the console's, which the page follows in place; a URL is refused |
| the frame | `resize` | `height`, which the page gives a page's frame; a widget fills the cells its size gives it, and its height is not read |
| the frame | `title` | `text`, for the document's title |
| the frame | `download` | `id` of a file, which the page downloads |
| the frame | `open` | `url`, a web or a mail address (`https:`, `http:`, `mailto:`) a person pressed, from a bundle built before 0.4.6, whose sandbox opened no window |
| the frame | `subscribe` | `kinds`, to receive `event` |

One message needs more than its row:

- `open`: the page opens it in a new tab with no opener and no referrer, as far as it can tell of a press in that frame, while a press is recent and the frame holds the page's focus, one tab a press, the page taking the focus back as it opens one ([ADR-0067](../adr/0067-a-link-a-person-presses-in-a-frame-opens-in-a-new-tab-through-the-bridge.md),
  [ADR-0078](../adr/0078-a-frame-opens-its-links-itself-and-the-browser-holds-it-to-a-press-in-it.md)); a frame since opens its links itself, and the message goes at the next line; anything else is dropped unread, an address of the console's own origin among it, since a path of the console's is `navigate`'s.

The page performs every `call` with the person's session under `/api/v1/plugins/<key>/` only; a method or a path outside it is refused before any request, as `plugin.forbidden`.
A page thus holds exactly the authority of its plugin's server module, as the person using it.

`@skillcdn/console/plugin/web` is the frame's side:
`connect()` says `ready`, waits for `init`, and resolves to `{ context, call, command, query, records, files, people, navigate, open, download, setTitle, onEvent, onTheme, onPath, close }`, applies the tokens to `:root` and the language to the document,
and watches the body's height, said as the body is drawn and rounded up to a whole pixel, so that the frame of a page is never shorter than the page; it depends on nothing, and a refusal arrives as a `PluginBridgeError` with the console's code.
`open(url)` opens a web or a mail address in a new tab from the frame itself, with no opener and no referrer, for a link a person pressed:
the browser holds the frame to a press in it, as it holds any page that opens a window, so that no window opens on the frame's own time or for a press elsewhere on the page, and the call is refused with no recent press where the browser can say so ([ADR-0078](../adr/0078-a-frame-opens-its-links-itself-and-the-browser-holds-it-to-a-press-in-it.md));
it needs a console from 0.4.6, which a plugin that calls it says in its manifest's `console`.
`@skillcdn/console/plugin/web/react` adds `usePlugin()` for a plugin that chooses React.
`people.picture(id)` answers a `blob:` address for an image, or `null` for a person with no picture to show.
A page renders nothing a person wrote as HTML, as the console's own pages do not.

### Tabs, sub-tabs and addresses

- At the workspace, after the console's own tabs and the organization's pages, and before Settings, which is last, come the groups that hold a plugin the person has a role in; in a project the same, before the project's settings.
  A group with one plugin is a tab with the plugin's name, leading to its first page; a group with several is a tab with the group's name that opens the list of its plugins, each leading to its first page (a button whose list is a popover in the top layer, placed under the tab, so that the row of tabs, which scrolls sideways and clips what hangs out of it, clips nothing of the list;
  `NavItem.children`; a mouse resting on the tab opens the list, leaving the tab and the list closes it, and the mouse's click on the tab leads where the tab leads, the group's first page, while a finger, a pen or a key opens and closes the list by a press), and the person's menu lists the group's plugins one by one under the group's name.
  The groups the console knows have names in every language pack; a group a plugin declares has the plugin's.
  Groups and plugins are ordered by `menu.order`, then by key.
- A group's list names each plugin alone.
  A tab's name longer than about 28 characters, a group's or a plugin's, may stop with an ellipsis where the row has no room for it, and the tab's title says it whole;
  a plugin's `name` is at most 40 characters, and one of a word or two reads best in a tab, in English as in the other languages; its `description` is read on its settings page, and by an agent in the rules where it has no `agentNote`.
- A plugin with several pages at a level has a row of sub-tabs the console draws above the frame, in the manifest's order, joined to the header's tabs; a page's `wide` widens the frame as `CustomPage.wide` does.
  Views within a page are the plugin's own: `sc-subtabs` around `sc-tab`s, links or buttons, with `sc-tab-current` on the one shown, is the console's view switch.
- Addresses: `/plugins/<key>` is the first page, `/plugins/<key>/<page>` a page, `/plugins/<key>/<page>/<rest>` a page with `<rest>` handed to the frame as `path`; on a project, `/projects/<pkey>/plugins/<key>[/<page>[/<rest>]]`.
  The custom pages of a console keep `/pages/<key>` ([ADR-0010](../adr/0010-the-default-uis-addresses-name-what-they-show-and-every-page-and-form-has-one.md)).
- On a project, the tab row gains the same, for the plugins on that project with `level: project` pages, to the members who hold a role.
- A person without a role sees no tab, and a plugin's address answers not found, as a project they may not see does.

### Widgets

The front page (`/`) is one grid of square cells on which the projects and the widgets stand as tiles ([ADR-0061](../adr/0061-the-front-page-is-one-grid-of-tiles-a-person-arranges-by-hand.md)): the widgets the person holds a role for, of the plugins that are enabled.
The grid has 12 columns where the page is at least 1520 pixels wide, 8 from 900, 6 from 560 and 4 below, and a cell is as wide as that leaves it.
A project is an `icon` of 1×1 cells or `small` of 2×2, or a glance at its board at `medium` 4×2, `large` 4×4 or `wide` 8×2, never `full` ([ADR-0105](../adr/0105-a-project-at-a-larger-size-is-a-glance-at-its-board.md)).
A widget is at its size, `small` 2×2, `medium` 4×2, `large` 4×4, `wide` 8×2, `full` 8×4, filling the cells it has; the height it says is not read.
A grid offers a tile the sizes that fit it, and one kept or started at a size too wide takes the largest it comes in that fits, each width being arranged for itself; every widget has a size at most four cells across, so that a phone has one to show ([ADR-0062](../adr/0062-a-widget-comes-in-a-size-a-phone-can-hold.md)).
Each widget is a frame with the same document and bridge, `widget=<key>` in place of `page`, its name above it; `init` carries `size`, the size the widget has on this grid, and a `size` message follows when the person changes it or the page narrows past it, so that the bundle lays itself out for the cells (`frame.context.size`, `frame.onSize`).

There is no default layout.
On a width the person arranged, what they have not seen yet takes the first room reading from the top, at the size it starts at: a project made since, the widgets of a plugin as soon as it is enabled.
For someone who has arranged nothing, every tile they may see stands in the page's order, the widgets placed `home:top`, the projects, the widgets placed `home:bottom`, each at the size it starts at, at the first room reading from the top ([ADR-0147](../adr/0147-the-page-nobody-arranged-stands-as-arranging-shows-it-and-no-size-is-chosen-for-a-person.md)):
a widget at its `defaultSize` where the grid fits it, else at the largest of its `sizes` that fits, a project an icon on one cell.
The page is the same looked at and being arranged, and no size is chosen for the person: no widget is drawn larger or smaller than that to lead the page or to close a row, and a frame is told the size of the cells it has.
While arranging, a button closes the page up where it has gaps, each tile in the order they are read moved to the first room from the top that the others leave it, each at the size it has, until none moves, so that no tile goes further down and the page grows no longer,
and another puts the page back as nobody arranged it, every width unarranged and every tile taken off back on it, which Done keeps as `{ hidden: [], layouts: {} }` and Cancel lets go ([ADR-0109](../adr/0109-arranging-can-put-the-page-back-as-composed.md)).
`GET /api/v1/me` answers `home`, `{ hidden: [<tile>, ...], layouts: { "12"?, "8"?, "6"?, "4"?: [{ tile, x, y, size }, ...] } }`, or `null` while they have arranged nothing: the tiles they took off, which stay off, and what they arranged at each width, a tile being `project:<id>` or `widget:<plugin>:<widget>`; `PATCH /api/v1/me` with `home` keeps it.
A width nobody arranged, when another was, reads the same order packed from the top, each tile at the size kept at the other width where this grid has it, else at the size it starts at.

Edit layout opens nothing on the page.
A tile is taken in hand with the mouse, or with a finger that rests on it a moment first, and put down on any cell; empty cells stay empty.
Where it would land shows the tile, faint, and those in the way slide aside as it comes, the nearest first.
On a tile of its own shape, the tiles of that shape between the two places each move one place towards the one it left; a smaller tile gives way to the nearest room, and a larger one stays, the tile landing beside it.
The arrow keys move the tile with the focus a cell, and Delete takes it off.
Each tile carries the way off the page and the sizes it comes in; a tile one cell wide, narrower than a row of them, carries one button, the icon pack's "more", labelled with the size it has, that opens the list of its sizes over the tiles, under it or, where the window has no room below, over it.
What was taken off is listed to add back, Done keeps it all and Cancel lets it go.
A tile the person may no longer see, for a role gone or a plugin disabled, is out of sight and comes back where it stood.

### The look

The console's page reads its computed `--sc-*` tokens (the list is `CONSOLE_TOKENS` in the package) and sends them in `init.theme` and in `theme`; the frame's SDK sets them on `:root`, so that a custom console's look reaches its plugins' pages.
`GET /api/v1/plugin-runtime/console.css` is the package's `console.css`, so that the `sc-*` classes work in a frame.
Tokens added to the console's set for plugins: `--sc-color-info` and `--sc-color-info-subtle`; `--sc-color-neutral` and `--sc-color-neutral-subtle`, a state neither good nor bad; `--sc-series-1` to `--sc-series-6`, the colours a series of a chart is drawn in; `--sc-numeric`, the font features for tabular numerals.
A plugin's pages write a moment as the console's do, the day and the time of day, the year only where it is another than this one's, the hour as the language writes one ([ADR-0135](../adr/0135-a-moment-is-written-one-way-with-the-year-only-where-it-is-another.md)); a plugin formats its own, and the console does not do it for a frame.
A bar a plugin draws on the progress track (`sc-progress-bar`) takes the series' colours, as the console's own does ([ADR-0138](../adr/0138-a-progress-bar-is-drawn-as-a-share-is-in-the-series-green-and-blue.md)).
Figures are drawn with the console's charts, parts like the others (the rows `series` to `figures` of the package's catalogue, `src/styles/README.md`; [ADR-0123](../adr/0123-charts-are-parts-placed-by-measures-and-drawn-by-the-stylesheet.md)):
the frame's `console.css` carries their classes, every measure of a chart is an attribute of an SVG, since the frame's policy lets no style be set on an element, and `@skillcdn/console/charts` computes the measures for a plain bundle, where a bundle of React takes the components from `@skillcdn/console`.
A plugin's own classes begin with `pl-<key>-`; `console-plugin check` warns of others, and holds the `sc-*` classes a bundle uses to the parts of the catalogue: a class of one of the console's own pages lays that page out, is that page's alone and changes with it, and is refused in a plugin's.
A page pads itself by `--sc-space-4` on every side, for the shadows of what is in it, which the frame would cut; the frame of a page stands that far outside the page's column, so that the page's first words line up with the tabs above it.
A widget pads nothing: the box the console draws around it does.
The frame's `lang` is the person's language, and the console shows the manifest's names in it; the words inside the frame are the plugin's, from `init.language`.

### The settings pages

The Settings page lists the plugins with their state, for an administrator, one that runs with a problem marked beside it, each leading to its own page, and `/settings/plugins` is that list alone; `/settings/plugins/<key>` is one, read at a glance and with as few words as it takes: its name, key, version and state in the head, with the way to disable it;
why it cannot run, where it cannot, and its problems where it runs with one, a job that keeps failing ([ADR-0128](../adr/0128-a-plugins-jobs-are-seen-and-one-that-keeps-failing-is-a-problem-of-its-plugin.md));
a row each for its board project, the projects it is on, the capabilities it holds, those it can go without each with a box to turn it on or off, its jobs, each with how its last run went, since when it has failed and when it runs next, its commands and queries, and what agents read of it; where it is not enabled, the form that enables it, in three parts:
the capabilities, each by the name the pages give it in the person's language with one sentence of what it opens (the packs' `plugins.capability`; the catalogue above is what they say), in two lists: those it requires, on and not the administrator's to turn off, one a new version asks marked as new, and those it can go without, off until turned on, those consented to before on already;
the board project, to make (the form filled from `board.defaults`, with the mark as it will be beside the icon and the colour, to keep or change) or to choose; the projects, all or some; the settings form from the manifest, and each secret with when it was set, never its value, a keyed one with each of its keys, how its value stands and the way to remove it, and a key and a value to set one;
the roles the plugin declares, each with what it is for and who holds it, every member for `defaultRole`, each grant (a person, a project's members, everyone) a chip with the way to revoke it, and one choice to grant the role to someone not holding it yet; the plugin's events; export and purge, the latter offered once the plugin is disabled and asking for the key to be typed.
Administrators only; no plugin code runs on these pages.

## Security model

The install path is the first line (a release of the deployment, from a lockfile, under review); the host is the second; the capabilities and the roles the third; the record the last.
What follows holds for a plugin that is malicious.

**The ceiling.**
Whatever its manifest asks and whatever was consented to, a plugin cannot:

| | Held by |
|---|---|
| read a secret, a credential or the environment | the host's empty environment; secrets used by the parent, never sent, and taken out of what an answer sends back; what an answer is to give up, withheld where it cannot be sealed; what the plugin names to withhold, kept nowhere |
| reach the database | no connection in the host; `ctx.sql` on the plugin's own role, which may use its own schema and no other of the console's or the plugins' (["SQL"](#sql)) |
| read a file outside its own directory, or write any file | the permission model |
| start a process, load an addon, open a socket | the permission model, the module hook, the removed globals |
| answer a decision, or act as a person it is not | no such call; every call is the caller's or the console's |
| change a person, a role, a membership, a project's settings or the workspace's | no such call |
| read another plugin's records or secrets, or write outside its collections, its schema and its folder | the parent's checks on every call |
| make a request a person could not make | the person's own policy on every read |
| hold the console: run past its time, grow past its memory, send more than fits | the bounds; the thread ended alone |
| hide: run a command, change the board or fail without a trace | the events and the log |

**The reach, by capability,** is the last column of the catalogue above.
In sum: a plugin reaches what its role holders may see through it and what its consented capabilities open; sending anything out needs an `outbound` capability the administrator consented to; what it does on a board is marked and reversible.

**Who may do what on the board** is one model ([ADR-0080](../adr/0080-a-plugin-reaches-the-projects-it-is-placed-on-and-whoever-may-use-it-is-a-requester-in-its-board-project.md)), each rule the shape of one in wide use, and a new rule is weighed against them:

| Rule | On the board |
|---|---|
| A principal's own permission is what was granted to it | a person: their standing in the workspace and in each project; a plugin: the capabilities an administrator consented to, the roles granted to it, its board project and the projects it is placed on, read on every call |
| A plugin reaches its board project and the projects it is placed on, and no other | as itself and for anyone; a person's call takes it nowhere else |
| Acting for a person is the intersection, recorded with the actor | what the plugin may do and what the person may do as a member, both, never the person's administration; the event names the person, the plugin whose code acted and the plugin that acted for them, `via` ([ADR-0072](../adr/0072-a-plugin-is-a-principal-it-holds-roles-granted-to-it-calls-as-itself-and-acts-for-a-person-within-what-both-may-do.md), [ADR-0076](../adr/0076-a-plugin-acting-for-a-person-stands-as-a-member-and-answers-only-what-is-on-their-plate.md)) |
| A decision reaches its parties | whoever may work in its project; whom it is addressed to and who raised it; the managers above a decider, for a plugin's; a person's own within its project alone ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md), [ADR-0077](../adr/0077-a-persons-own-decision-is-its-projects-and-reaches-nobody-out-of-it.md)) |
| Whoever may use a plugin is a requester in its board project | they raise a decision there through the plugin, themselves or through a plugin acting for them, and read it as its raiser; nothing else of the project opens to them |
| A plugin's own acts are the console's, through no one | recorded as the administrator who enabled it, with the plugin's key beside; an identity of the plugin's own on the board is an open question ([architecture.md](../architecture.md)) |

**Whose account at a messenger is whose** is said by a plugin and by nothing else ([ADR-0164](../adr/0164-a-plugin-says-which-account-at-a-messenger-is-a-members-and-a-wake-says-by-it-whether-a-supervisor-wrote.md)), and it is the one thing a plugin says that an agent account acts on as a person's standing: a supervisor's own word at the messenger instructs the accounts they supervise.
So it has a capability to itself, which no other implies; the console reads what was said only while the plugin that said it is enabled and holds the capability; no plugin says over another; and the record of every change is the workspace's own, under the plugin's name.
What a plugin's page, a person's argument or a message says of an account reaches the console's answer only through the plugin's own call, so a plugin that holds the capability matches by what its design says, and its tests hold it to that.

**What is checked, not enforced.**
The hardening of a thread is defence in depth: a sandbox of its own would be a host container without egress, left to later.
`console-plugin check` scans a plugin for what the host refuses, so that an author learns before an administrator does.

**The pages.**
A frame's code runs in an opaque origin and reaches the console through the bridge alone, which performs its plugin's own routes and nothing else; it holds the person's authority within its plugin, exactly as the plugin's server does.
A file of its bundle, which a frame may go to, carries a policy of its own and runs nothing as a document.
A frame holds no WebRTC either, which `connect-src` does not govern and no policy a browser honours closes: every script of a bundle is served beginning with a line that takes it out of wherever the script runs, the frame or a frame made inside it ([ADR-0064](../adr/0064-a-frame-holds-no-webrtc-every-script-of-a-bundle-begins-by-taking-it-out.md)).
A plugin that holds `outbound:webrtc` is served its scripts without that line; no host opens it, and it opens no host.
One that lists it as optional is served its scripts uncached, so that it is gone from the next time a frame loads once it is withdrawn; a consent a new version no longer asks opens nothing, and a frame runs its own version's scripts alone ([ADR-0066](../adr/0066-webrtc-is-a-way-out-a-plugin-asks-for-and-how-a-frame-is-held-stays-in-one-place.md)).
Nothing a plugin writes is rendered as HTML by the console's pages: a tab, a sub-tab and a widget's name are text.

**The record.**
Who did what, through which plugin, is on the board: `plugin.command` for every command, the board's own events with the plugin's key for every change, `plugin.enabled` and its kin for every administrative act.
The settings page shows a plugin's events, and a feed is filtered by plugin.
What was read, queried, received and run on schedule is in the operational log, a line each, with the plugin, the person, the name, the duration and the outcome.

## Limits and refusals

| Bound | Value |
|---|---|
| a command; a query or an endpoint; a hook; a job; `onEnable`, `onDisable`, an upgrade | 30 s; 10 s; 30 s; 5 min; 10 min |
| a message between host and parent, as JSON with its bytes counted as bytes; the bytes a call on `ctx` carries beside it; a query's answer, its export among it; an endpoint's body and answer | 4 MiB; 10 MiB; 4 MiB; 1 MiB and 4 MiB |
| a command line sent to `invoke`; one word of it; the files of one command | 200 words; 50,000 characters; 20 |
| a plugin's memory | `PLUGIN_MEMORY_MB_AT_MOST`, 256 unless set |
| records in a plugin; a record; versions of a record; the files' bytes in a plugin | 100,000; 64 KiB; 100; `PLUGIN_FILE_BYTES_AT_MOST`, none unless set |
| a plugin's own events | 100,000 kept, 90 days |
| a collection's retention | 1 to 3650 days; swept hourly |
| outbound requests; a request's body; an answer, as it came and with its marks in it; its time | 60 a minute per plugin; 10 MiB; 10 MiB; 10 s |
| webhook requests | 600 a minute per plugin |
| `ctx.log` | 100 lines a minute |
| calls on `ctx` | 4 at once per plugin, the rest waiting in order within their call's time; 1,000 waiting per plugin, their arguments 64 MiB together; 32 arguments a call; half of `DATABASE_POOL_MAX`, 1 at least, at once across the plugins of a role, `ctx.fetch` and `ctx.plugins` apart |
| collections; commands and queries; endpoints; pages; widgets; roles; settings; groups of settings; indexes of a collection | 50; 100; 20; 12; 4; 10; 50; 10; 8 |
| SQL: a statement; a transaction; a migration; a result; connections | 10 s; 1 min; 10 min; 10,000 rows and 4 MiB; 4 for the role, in every process together, an idle one given back after 2 s |
| a page of a list | 200 |
| a file of a plugin's package as `console-plugin check` reads it | 4 MiB; one larger is refused by its size and not read |

| Status | `code` | When |
|---|---|---|
| 404 | `plugin.not_found` | no plugin has the key |
| 409 | `plugin.disabled` | the plugin is installed and not enabled |
| 503 | `plugin.unavailable` | the plugin failed to load, its host is away, or this deployment lacks what it needs |
| 403 | `plugin.forbidden` | the caller lacks the role, the plugin lacks the capability, or the item is another's |
| 400 | `plugin.invalid_args` | the words or the arguments do not fit the definition; the message names the first at fault |
| 504 | `plugin.timeout` | the plugin's code ran past its bound |
| 409 | `plugin.too_many` | a quota of the plugin is reached, a thousand calls on `ctx` waiting among them |
| 409 | `plugin.conflict` | the record moved on since `baseVersion` |
| 409 | `plugin.needs_consent` | enabling, or a call, before the capabilities are consented to |
| 409 | `plugin.requires` | a required plugin is not enabled or not in range |
| 409 | `plugin.required_by` | another enabled plugin requires this one |
| 429 | `plugin.rate_limited` | more webhook or outbound requests than the bound |
| 500 | `plugin.failed` | the plugin's code threw what is not its own refusal, or the console could not perform a call on `ctx`; what was said is in the log, never in the answer |
| 409 | `project.archived` | a write on `ctx.console` in a project that is archived ([ADR-0193](../adr/0193-a-project-is-archived-never-deleted-read-as-before-and-written-in-by-nobody.md)): the one refusal of the console's own that reaches the call under its own code, as it answers anyone's write there (`CONSOLE_REFUSALS` of the package names those that do); a console of 0.6.5 threw `plugin.invalid_args` there, the code first in its message, so a plugin that runs on that one too reads both. Whatever else the board refuses of what the plugin asked for, a decider who may not decide, a category nobody has, a page that moved on, reaches the call as `plugin.invalid_args`, the board's code first in its message (`decision.invalid_decider: ...`) |
| 400 | `plugin.<key>.<code>` | the plugin's own refusal, `code` as the plugin says, the message its own |

## Authoring

- `console-plugin init <dir> --key <key> [--name <name>] [--console <dependency>] [--package <name>] [--repository <url> [--directory <path>]] [--languages <tags>]` writes a plugin from the template in the package (`template/plugin`, the words `__package__`, `__key__`, `__name__`, `__console__` and `__consoleRange__` replaced in its files and their names;
  `--console` is the `devDependency` on `@skillcdn/console`, `^<the command's version>` unless said, and the manifest's `console` is the line of the version it names, `>=0.4.3 <0.5.0` for `^0.4.3`, left out where the dependency names no version, as `workspace:*` does not):
  the manifest, a server module with one collection, one command and one query, the source of a web bundle with the bridge client, one page and one widget, one skill with `SKILLCDN.md`, tests against `@skillcdn/console/plugin/testing` and of the package as a console reads it, and the build with esbuild (`build.mjs`: the server module, the web bundle and its stylesheet).
  `examples/plugin-hello` in the repository is that result, built, and the check holds the two equal.
- `init` takes beside the key what a plugin bound for a repository or a registry would otherwise have adapted by hand: `--package <name>`, the package's name (`console-plugin-<key>` unless said; a scoped name, `@<scope>/console-plugin-<key>`, gets `publishConfig.access: "public"`);
  `--repository <url>` with `--directory <path>` in a repository of several, which fill `package.json`'s `repository`, `homepage` and `bugs` and the manifest's `store.homepage` and `store.repository`;
  and `--languages en,ko`, the languages of the plugin's words, `en` first, which gives every language map of the manifest and the `translations` of `SKILLCDN.md` and of the skill the other languages as the English words, for the author to translate.
  `check` warns of a translation left the same as English.
- `console-plugin check [<dir>]` reads the package as the console would and fails on: an invalid manifest; a reserved or malformed key; a `pluginApi` the command does not know; a `devDependency` on `@skillcdn/console` outside the consoles the manifest's `console` declares;
  a server module that does not load under the host's hardening, or yields a definition naming a role, a setting, a collection or a page that is not declared; a built-in the host refuses, imported anywhere in the server bundle;
  a server module that names `withhold` where the manifest's `console` admits a console before 0.7.0, which reads past it, or names no console ([ADR-0273](../adr/0273-a-plugin-that-names-withhold-runs-on-no-console-that-reads-past-it-and-the-check-refuses-a-range-that-admits-one.md)); a web bundle that is not self-contained (a script, a style or an import from elsewhere;
  `fetch`, `XMLHttpRequest`, `WebSocket` or `document.cookie` in it); a class of one of the console's own pages, which is no part, used in any script or stylesheet of the web bundle, the entry, its chunks and its styles (the parts are the rows of the catalogue the package ships, `src/styles/README.md`, which the command reads there, so that a part added is one a plugin may use;
  [ADR-0106](../adr/0106-a-look-is-a-part-with-a-file-and-a-row-and-a-page-places-its-parts.md)); a class without the `pl-<key>-` prefix; skills that `skillcdn check` refuses; a license that is not permissive; a `files` field that leaves out what runs;
  a file of the package larger than 4 MiB, a manifest, the server module, a script or a stylesheet of the web bundle or a skill, which the check says by its size and does not read, since it reads a file whole and a plugin's files are a fraction of that (the example's server module, with what it bundles, is under 1 MiB).
  What it reads, it reads in a time that grows with the file's size, whatever the file holds.
  It is what a store would ask of a plugin.
  It needs Node.js 24 or newer; it warns, and does not fail, on a private package, a class without the prefix, a name in the console's prefix that nothing of the console styles, a capability no definition uses, skills left out, and a `console` range that leaves out the console the command belongs to; it exits `1` with every problem, `0` with a summary.
- `createTestContext({ collections?, plugin?, caller?, console?, sql?, fetch?, secrets?, plugins?, publicUrl?, endpoints?, now?, language? })` from `@skillcdn/console/plugin/testing` is a `ctx` for a plugin's own tests (`publicUrl` and `endpoints`, the origin and the names `ctx.endpoints.url` answers from):
  records in memory, checked against the schema and the indexes as the console checks them, versions, links and files kept; the console answering what the test provided and refusing the rest as `plugin.forbidden`;
  the answer of the test's `fetch` handed over as the console hands one over where the request names `withhold`, refused as the console refuses it, `"[withheld]"` where each value stood and, for a string within a secret's 4,096 characters, wherever else the answer holds it as it stands or as JSON spells it, with `withheld`,
  no value looked for in a mark (the other encodings are the console's to take out, an answer its marks make too long is the console's to refuse, and `seal` is the test's own to answer);
  a project named in `console.archived` taking no write that names its project, each refused with `project.archived` as a console refuses it, whatever the test provided for the call (`decisions.answer` names a decision and no project: there the test provides the refusal); `emitted` and `logged` to assert on; `all(collection)` for every record; `as(caller)` for the same store as someone else.
- The skill `skills/building-a-plugin` is the map: what to ask, how to split a feature into commands, queries, decisions, tasks and jobs so that agents work and people decide, records or SQL, running a local console with the plugin linked into `PLUGINS_DIR`, the tests, `check`, publishing or tagging, and handing the install to the deployment as a task.
  It names this document for every field and bound, and repeats none.
- Before 1.0 the plugin API moves with the console's line; `pluginApi` is raised when the contract breaks, and the console names the majors it serves; a plugin is rebuilt against the console it runs on, and names the consoles it runs on in `console`, which carries the patch floor a feature of the console's puts under it (an option's `key`, say, which 0.4.3 brought), where `pluginApi` cannot.
  The generic routes and the command are in the REST snapshot, so an addition stays an addition.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PLUGINS_DIR` | unset | the directory of the installed plugins; unset, the console has no plugins, spawns no host and answers `GET /api/v1/plugins` with none |
| `PLUGIN_FILE_BYTES_AT_MOST` | unset | the bytes a plugin's files may hold together; unset, no bound |
| `PLUGIN_MEMORY_MB_AT_MOST` | 256 | the memory a plugin's thread may hold |

Plugin pages need `PUBLIC_URL`, as signing in does; `ctx.console.workspace().url` and `ctx.endpoints.url` read it too.
The preview console (`pnpm dev:plugins`) answers as the console's own version, so that the real `console` command signs in to it (`console login --url <its address>`) and runs a plugin's commands as an agent would, and serves the bundles uncached.
A deployment installs its plugins by building them into its image from a list and a lockfile, with no install scripts, and names the directory ([deploy/README.md](../../deploy/README.md), "Plugins in the image", which says the rest: the list, the git installs, `CREATEROLE` for `storage:sql`, the bounds):

```dockerfile
FROM node:24-bookworm-slim AS plugins
WORKDIR /plugins
COPY plugins/package.json plugins/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM <the console image>
COPY --from=plugins --chown=node:node /plugins/ /app/plugins/
ENV PLUGINS_DIR=/app/plugins
```
