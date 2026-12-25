# Phase 1: the design

What is asked, how the feature is split so that agents work and people decide, and what it keeps; read before the first message of a new plugin, or of a feature that an existing one gains.
It produces the **design**, shown at the checkpoint.

## Inputs

| Input | Source |
|---|---|
| The feature | What the person said, in chat or in a document they point to: what the organization does today by hand or in a spreadsheet, and what the console should carry of it. One feature is one plugin; two features that share nothing are two. |
| Who uses it | Asked: "Who uses this: everyone, or some people? What may each kind of person do?" Each kind is a role of the manifest; a role everyone holds is `defaultRole`; the rest are granted by the administrator. Up to the bound the specification names. |
| What people decide | Asked: "What must a person approve or choose here, and who?" Each is a decision the plugin raises on its board project, addressed to the person the setting or the record names; the plugin never decides it. A feature where nobody decides anything has `board.needs: "none"`. |
| What agents do, and read | Derived from the feature: each thing an agent does for a person is a command (it writes), each thing it looks up a query (it reads); named as verbs and nouns an agent would type after `console plugin <key>`, with arguments in the console's own forms (a text, a number, a day, a person by login, a project by key, a file, a record). |
| What happens on its own | Derived: what the console must tell the plugin (a decision answered, a task done, a member added) is a hook on the console's events; what another plugin tells it is a hook on that plugin's events; what time brings (a balance renewed, a reminder) is a job on a schedule; what an outside service sends is a webhook endpoint; what the plugin must fetch is an outbound request to a host the manifest names, with a secret the administrator sets. |
| Where it reaches | Asked when the feature does not say: "Does it belong to one project, to some, or to every project of the workspace?" Pages at the workspace level, at the project level, or both; the projects the plugin is on named by the administrator at enable. |
| What it keeps | Derived: the collections, each with its fields, what is filtered and ordered by (`indexes`), searched (`search`), who owns a record (`owner`, a field that holds the person's id, never a login or a name), whether a record belongs to a project, whether history is kept, who may read; or a schema of its own with `storage:sql`, by the rule of phase 1. |
| The key and the name | The key from the feature's one word, lowercase, as the specification's rule and reserved words allow (`leave`, `crm`, `finance`); the name and the description per language; the agent note, one sentence an agent reads with the rules: what the plugin is for and when to use it. Shown at the design checkpoint and changed on request. |
| Where the code lives, and how it ships | Asked: "A repository of its own on GitHub, under which account? Published to npm, or installed from the repository's tag?" Default: a repository `console-plugin-<key>`, and publishing when the person has an npm account, a tag otherwise. |
| The deployment | Asked: "Which console is this for, and who runs its deployment?" The install is a task for them (phase 5). |
| Everything else | Derived and shown in the design: the capabilities from the split, the settings (a number the organization chooses, a person who approves, a secret for an outside service), the board project's defaults (its key, name and description, and its mark where the console's icon pack has an icon for the feature: `glyph`, one of the pack's names, and `color`), the menu group, the pages and the widgets with their roles, `dataVersion: 1`. |

One of these needs more than its row:

- Where the code lives, and how it ships: The other shape: a repository of several plugins, one workspace each, published to the registry as `@<scope>/console-plugin-<key>`, since a tag installs a repository whole and carries no build; [`skillcdn/console-plugins`](https://github.com/skillcdn/console-plugins), the reference plugin repository, is of that shape.

## The split

Produces the **design**: one table, a row per thing the feature does, saying who starts it and what it becomes in the plugin.
The questions to ask of each row, in this order:

| The row | What it becomes |
|---|---|
| An agent does it for a person, and something changes | A **command**: `defineCommand({ about, args, roles, run })`. Its `text` answer is for people, its `data` for agents (`--json`); it does one thing and does it again safely where it can. |
| An agent, or a page, looks something up | A **query**: `defineQuery(...)`, which writes nothing; a query may answer a file. |
| A person must approve, choose or confirm | A **decision** the command raises with `ctx.console.decisions.ask`, with options, addressed to the person a setting or the record names (`deciderId`), or to several of them (`deciderIds`, any of whom may answer), anyone active of the workspace, in the board project or not. |
| Someone must do something later | A **task** on the board project with `ctx.console.tasks.create`, marked as the plugin's, worked by whoever takes it; its title and body, and a comment on it, one text each, written as a decision's words are, in the language of whoever it is for. |
| The console must tell the plugin something happened | A **hook**, `on["console:<kind>"]` (`events:console`): the plugin's board project, the projects it is on and the items it made are what it hears of. |
| Another plugin must tell it | A **hook** on `plugin:<key>:<kind>` (`events:plugins`), or a call on the other's `api` (`plugins:<key>`). |
| Time passes | A **job** (`jobs`), `every` or `at` in the workspace's time zone, never two at once; what it did goes into records and, where people should know, a task or a decision. |
| An outside service calls in | An **endpoint** (`endpoints`): a `person` endpoint for whoever holds a role, a `webhook` for nobody, verified with `ctx.secrets.verify` against a secret setting. |
| The plugin must call out | `ctx.fetch` to a host the manifest names (`outbound:<host>`), with `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` or `OPTIONS`, the secrets put in by the console from `secret` settings (`secret` or `secrets`, each `as` a header, `bearer`, `authorization:<Scheme>`, a query parameter, `basic` or `body:<field>`), never read by the plugin, nor in an answer that sends them back. |
| It acts for a person who did something elsewhere, or reads another plugin as itself | `people:act`, then `ctx.plugins.get(key).for(personId)` for the other plugin's api as the person, or `ctx.console.decisions.answer(id, answer, { for })` for a decision the person answered elsewhere, with an option (`optionKey`) or in their own words (`own`, one line), one on their own plate (addressed to them, or a plugin's addressed to someone they manage) |
| People look at it, or fill a form (a calendar starts its week on `frame.context.workspace.firstDay`, any day from 1 for Monday to 7 for Sunday, and reads `timeZone` beside it; faces come from `frame.people.picture(id)`, since a frame loads no image from elsewhere, an agent account's shown as a soft square, `sc-avatar-drawn`, where its `kind` is `agent`) | A **page** (level `workspace` or `project`) or a **widget** on the front page. |
| A member must do something once before the plugin is of use to them (link an account, choose a time), something of it broke, or it has a word for one of them | A **notice** (`notices` in the manifest), with whom it is for, a person's page and an agent account's command to see to it; the plugin shows and clears it (`ctx.console.notices`), an `item` for each of several things, and the console shows it on the front page and tells each member once ([notices](/docs/specs/plugins/notices.md)). |
| An agent must know how | A **skill** in the package, one per kind of work, naming the commands as `console plugin <key> <command>`, with the rules of that work; `SKILLCDN.md` at the root. The agent note of the manifest is the one line that sends an agent to them. |

One of these needs more than its row:

- It acts for a person who did something elsewhere, or reads another plugin as itself: the person's standing as a member decides, never their administration, and the record is theirs through the plugin.

What a decision, a hook, a call out, another plugin's api, a page or a widget needs beyond its row is in [what-a-row-needs.md](what-a-row-needs.md), a part each: read the parts of the rows you have, before the design is shown.

## The data

Records, unless the feature needs what records do not give: joins across many collections, more rows than a plugin's records may hold, or figures beyond counting, summing, the least and the most;
then `storage:sql`, a schema and a role of the plugin's own with migrations under `migrations/`, which needs the deployment's database user to hold `CREATEROLE` and to own the database, closes the console's schemas to every other role not granted them by name, and is said in the hand-over.
The role reaches its own schema alone: a statement that names a table of the console's is refused.
Records are the default: the console keeps them with versions, files, links, search and aggregates, exports and purges them, and shows them to people by role; a schema is the plugin's to keep.

## The capabilities

The list the split needs, each read as the sentence the administrator will consent to (the specification's catalogue says what each opens and what a malicious plugin could do with it).
A capability no row needs is dropped; `people:read:all`, `people:read:email` (the work email, to match a person to an account elsewhere), `people:accounts` (telling the console which account at a messenger is whose,
by which an agent account takes a supervisor's word there), `projects:read:all`, `storage:sql` and every `outbound:<host>` are asked for only where the design shows the row that needs them.
A plugin that reads or names people of the whole directory reads what-a-row-needs.md "It reads or names people of the whole workspace".

## The checkpoint

Write the design: the table, the collections with their fields, the roles, the settings, the board (`needs`, the defaults), the menu group, the pages and the widgets, and the capabilities with their sentences; stop for the checkpoint.
