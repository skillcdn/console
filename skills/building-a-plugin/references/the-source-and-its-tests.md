# Phases 2 and 3: the source and its tests

## Start from the template

Produces the **plugin as source**.
`console-plugin init <dir> --key <key> --name "<Name>"` writes the smallest complete plugin: the manifest, a server module with one collection, one command and one query, a web bundle with one page and one widget, one skill with its `SKILLCDN.md`, the tests, the build and a README that says where things are;
`--console` names the version of `@skillcdn/console` it depends on, the command's own unless said, and for a plugin written for a deployed console, the version that console runs (`console whoami` says it), and the manifest's `console` is written from it, the line of that version (`>=0.4.3 <0.5.0`):
the consoles the plugin runs on, which the console checks when it reads the plugin and `console-plugin check` holds the dependency to; narrow it to the patch that brought what the plugin depends on, and widen it to the next line once the plugin is built against it;
`--package <name>` the package's name where it is not `console-plugin-<key>`, a scoped one (`@<scope>/console-plugin-<key>`) for a repository of several plugins, published as public; `--repository <url>` with `--directory <path>` where the plugin lives in a repository, which fill `repository`, `homepage` and `bugs` and the manifest's `store`;
and `--languages en,ko` the languages of its words, `en` first, which gives every language map and both manifests' translations the others as English words to translate, of which `console-plugin check` warns while they stay English.
Then, in `<dir>`: `npm install`, `npm run build`, `npm test`, `npm run check`, all green before a line is changed, and `git init`.

## The design goes in, file by file

The manifest `console-plugin.json` from the design, its `key`, names and descriptions per language (a name of a word or two, which a tab shows and stops short with an ellipsis past about 28 characters;
the description is what the plugin's settings page says of it, and what an agent reads in the rules where there is no `agentNote`), `agentNote`, `capabilities`, `roles` (a role for managers is `follows: "reports"`, held by whoever someone reports to and granted by nobody) and `defaultRole`, `board`, `settings`, `menu`, `pages`, `widgets`, `dataVersion`;
the server module `src/server/index.ts`, one `defineCollection` per collection, one `defineCommand` or `defineQuery` per row, `endpoints`, `on`, `jobs`, `api`, `onEnable` and `onDisable` where the design has them, exported by name for the tests and gathered in `definePlugin(...)` as the default export;
the web bundle `src/web/index.ts` and `index.css`, where `connect()` gives the page the context (who looks, at what, in which language), `command`, `query`, `records`, `files`, `navigate` (a path of the console's), `open` (a link to the web or to mail, which the frame opens in a new tab itself, from the press that asks), `download`, `setTitle` and the events, every class prefixed `pl-<key>-`,
the console's `sc-` classes and `--sc-*` tokens for the look, the classes being the parts of the console's catalogue (`src/styles/README.md` in the package) and never a class of one of the console's own pages, which `check` refuses, figures drawn with the console's charts (a figure, a list of bars, a chart over time, a share, a table of figures:
the package's README, "Charts", says which is for what;
their classes are in the frame's stylesheet, their measures are attributes from `@skillcdn/console/charts` and never a `style` attribute, which a frame refuses (what a script sets through `element.style` holds),
and a bundle of React takes the components from `@skillcdn/console`), an icon taken from the console's pack by its name and never from a set of the plugin's own (`iconElement` of `@skillcdn/console/icons`, or `Icon` in a bundle of React;
the README's "Icons"), and every word a person wrote put in as text; the skills under `skills/<name>/SKILL.md`, one per kind of work, in the SkillCDN Format, and the README of the package.
The server module imports only what the host allows and bundles everything it imports; it keeps no state between calls but in records, since its thread is started afresh after a fault.
Where the design has `storage:sql`, `migrations/0001-<words>.sql` makes the tables, and `manifest.migrations` names the directory.

## Test it as the console runs it

Produces the **tests**, green.
`src/server/index.test.ts` runs each command, query, hook and job against `createTestContext({ collections, plugin, caller, console, secrets, ... })` from `@skillcdn/console/plugin/testing`: the records in memory, checked against the schema and the indexes as the console checks them;
the console answering what the test provided (a person, a project, a task) and refusing the rest as `plugin.forbidden`; a project the test names as archived (`console: { archived: [<key>] }`) refusing every write that names it with `project.archived`, as a console does, so that such a refusal is never one the test wrote (an answer to a decision names no project:
provide `decisions.answer` to try that one); `emitted` and `logged` to assert on; `as(caller)` to run the same store as another person.
One test per row of the design: what it does, what it refuses (a schema it does not fit, a record another owns), and what it tells people.
The console refuses a caller who holds none of a command's `roles` before its code runs, so `run` in a test refuses nobody for a role: assert the `roles` the definition names.
A refusal of the plugin's own has the code the plugin gave it there (`not_yours`), and `plugin.<key>.not_yours` on a console.
Of the notices the test provides `show` and `clear` itself (`console: { notices: { show, clear } }`) and asserts what they were called with: how many stand at once, and what is told, is the console's.
The template's second test builds the package and runs `console-plugin check` on it, as a console or a store would, and fails on anything the console would refuse the plugin for:
an invalid manifest, a server module that does not load under the host's hardening or names what the manifest does not declare, a built-in the host refuses, a web bundle that is not self-contained, a license that is not permissive, `files` that leave out what runs.
`npm run typecheck`, `npm test` and `npm run check` are the three that pass before phase 4, and before every commit.
