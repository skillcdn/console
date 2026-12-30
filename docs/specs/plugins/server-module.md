# The server module

A page of [the specification of plugins](../plugins.md), whose words it uses.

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
| `commands` | `defineCommand({ about, args, roles?, run })` | `about` one line; `args` named definers, positional where `positional: true`, in declaration order; `run(ctx, args)` returns `{ text, data?, waiting? }`: `text` is what the command prints, `data` what `--json` prints, `waiting` the id of a decision the caller waits for |
| `queries` | `defineQuery({ about, args, roles?, run })` | reads only; `run` returns JSON up to 4 MiB, or `{ file: { name, type, bytes } }` for an export, its bytes counted as bytes within the same 4 MiB |
| `endpoints` | `defineEndpoint({ auth, roles?, secret?, methods?, run })` | with the `endpoints` capability; `auth` is `person` (a session or a token, with `roles`) or `webhook` (nobody; `secret` names the setting the plugin verifies the signature with) |
| `on` | `{ "console:<kind>": handler, "plugin:<key>:<name>": handler }` | hooks; `console:` kinds need `events:console`, `plugin:` ones `events:plugins`; `handler(ctx, event)`, the event `{ id, attempt, source, kind, at, plugin, project, data }` |
| `jobs` | `{ [name]: { about, every, at?, run } }` | `every` an ISO 8601 duration of five minutes or more; `at` a time of day (`HH:MM`) in the workspace's time zone, for a daily or longer `every`; one run of a job at a time |
| `upgrades` | `[{ to, about, run }]` | run in order by the `migrate` role from the installed `dataVersion` to the manifest's, each with `ctx` as a job has it ([Lifecycle](host-and-lifecycle.md#lifecycle)) |
| `api` | `{ [name]: { about, input, run } }` | what other plugins may call with `plugins:<key>`; `input` a zod schema; `run(ctx, input)` with the caller passed through |
| `onEnable`, `onDisable` | `(ctx) => Promise<void>` | optional; run when an administrator enables or disables; once `onDisable` is over, however it went, the plugin's host is ended |

One part needs more than its row:

- `collections`: `name` as `key`; `schema` is a zod object (any schema that follows Standard Schema), checked in the plugin's thread on every write; `indexes` (up to 8) are the fields `where`, `order` and `aggregate` may name, beside `id`, `owner` and `project`, which always may; `search` the fields searched as words; `owner` an indexed field holding a person's id, for `readOwn`:
  `ctx.caller.person.id`, and never a login or a name, which names nobody, so that a record whose field holds one is kept with no owner, as one whose field is empty is; `project` is `none` (unless said), `optional` or `required`; `read` and `readOwn` name roles; `history` keeps a version per write, `true` unless said otherwise;
  `retention: { days, by? }` forgets a record `days` (1 to 3650) after the moment `by` names, `createdAt` unless said, `updatedAt`, or an indexed field holding a day or an instant as ISO 8601 text, which with `history: false` makes a light collection for logs and deliveries; up to 50 collections.
  The definition is what `ctx.records(requests)` takes, and types the records from the schema.
- `commands`: up to 100 commands and queries together, named as `key` and not as a subcommand of the command (`help`, `close-notice`, `records`, `events`, `skills`, `skill`, `enable`, `disable`, `capabilities`, `settings`, `secret`, `grant`, `revoke`).
- `endpoints`: `run(ctx, request)`, the request `{ method, path, query, headers, body }` with the headers `content-type` and those the definition names, never a credential of the console's (the cookie, `proxy-authorization`,
  and an `authorization` that holds a token or a command's session of the console's), and the body text up to 1 MiB, returns `{ status, headers?, body? }`, the headers among `content-type`, `location` and `cache-control`, the body a string or JSON up to 4 MiB.
- `on`: idempotent, since delivery is at least once: `id` names the event once across both streams (`console:<number>`, `plugin:<number>`) and `attempt` which delivery this is, so that a handler that must not act twice keeps the ids it acted on and passes over one it has seen.

The argument definers: `arg.text({ max?, optional?, secret? })`, `arg.markdown()`, `arg.day()` (`YYYY-MM-DD`, a day the calendar has:
February 30 is refused), `arg.number({ min?, max?, integer? })`, `arg.boolean()`, `arg.enum([...])`, `arg.person({ anyone? })` (a login or `me`, resolved by the console to a person the caller may see, handed to `run` as `{ id, login, name }`, and refused in the same words whether nobody has the login or the caller may not see who has;
with `anyone: true`, to anyone of the workspace for a caller who holds a role the command names apart from what every member holds, in a plugin that holds `people:read:all`, as said under [Roles and grants](roles-and-settings.md#roles-and-grants)), `arg.project()` (a key the caller may see, handed as `{ id, key, name }`),
`arg.record("<collection>")` (an id of that collection), `arg.list(inner, { max? })` (a flag repeated, or commas between), `arg.file()` (what `--file <path>` or `-` carried; the command uploads it first and hands a handle, and help prints the argument as `--file <path>`, since the flag is the command's and not the argument's name).
Where no `max` is said, a text takes 2,000 characters, `arg.markdown()` 20,000 and a list 100 values, and more is refused: a command that names people by the hundred says how many.
Every definer takes `about` (one line, shown in help), `optional` and `positional`; a positional argument comes before the flags, in declaration order, and no required one follows an optional one.
Each yields a plain description, and `run`'s `args` is typed from them: optional ones may be `undefined`.
An argument marked `secret` is hidden in the event the command leaves.
A text is held to the characters the console takes in a text ([Conventions](../rest.md#conventions)), a tab and an emoji joined from several among them, `arg.text()` on one line; a secret is taken as it is.
One refused for a character is `plugin.invalid_args` with the argument's name, the character and its place in the message, and as `error.character`, whose `field` is the argument (`names.1` in a list), as every other route has it: a page of the plugin's is told in the words of its reader's language.
A title or a name the plugin writes on the board is a line, which takes neither a tab nor a joined emoji.
What `about` says is shown and answered without the characters that hide.
An argument is not named `json`, `url`, `account`, `project`, `file` or `run`, the flags the command keeps for itself (`RESERVED_ARG_NAMES`).
A plugin refuses in its own words by throwing `PluginError(code, message)`, which the console answers as `plugin.<key>.<code>`; a definition the console cannot hold is refused when the module loads, as a `PluginDefinitionError` naming every problem.

## Between plugins

- `requires` is enabled first and stays enabled: enabling a plugin whose requirement is not enabled, or not in range, is `plugin.requires`; disabling one that another enabled plugin requires is `plugin.required_by`.
- `plugins:<key>` lets a plugin call `ctx.plugins.get(key).api.<name>(input)`; the callee checks `input` with its schema and runs with the caller passed through: a person as themselves, so that the callee's roles decide again;
  the console's own call (a job, a hook, a webhook) as the calling plugin, `{ kind: "plugin", plugin, roles, for: null }`, with the roles granted to it in the callee and no more ([ADR-0072](../../adr/plugin-permissions.md));
  and `.for(personId)`, with `people:act`, as the plugin for that person, an active person of the workspace (`plugin.not_found` otherwise), `for` the person and the roles those the plugin and the person both hold, in the person's language.
  A callee that is disabled is `plugin.disabled` to the caller, and one that waits for consent to its new version `plugin.needs_consent`; a callee may refuse `kind: "plugin"` where its rules need a person.
  A plugin calls no api of its own: its code runs directly, and through `ctx.plugins` it would be called as another plugin, for anyone with `people:act`; a manifest that asks `plugins:<its key>` is refused, and so is the call.
- `events:plugins` is the loose coupling: a plugin emits, another listens; a payload is the emitter's to define and document.
