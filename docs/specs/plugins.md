# Spec: plugins

- Status: **Built.**
  The decisions are [ADR-0049](../adr/plugins.md) to [ADR-0054](../adr/plugin-frames.md), and what was built from them is the whole of it:
  the contract in the package, the authoring command, the example, the host, the installs with their consent, settings, secrets and grants, their routes and the events, the records with their versions, links and files, the record routes, export and purge, `storage:sql` with its migrations, the command's own routes with `invoke`, the endpoints, a plugin's skills as a pack of its own,
  `console plugins` and `console plugin <key>`, the plugins named after the rules, the board through `ctx.console`, a plugin's own events, hooks, jobs, outbound requests and calls between plugins, the frame and the bundle,
  the console's side of the bridge, the tabs, the sub-tabs, the widgets and the settings pages, the image's install ([deploy/README.md](../../deploy/README.md), "Plugins in the image") and the skill `building-a-plugin`.
  This document is the contract between a console and a plugin, and between the console and whoever installs or administers one; where the code and this document differ, the code is behind.
- Where things live: the contract in `@skillcdn/console/plugin` (the manifest's schema, `definePlugin` and its definers, the types of `ctx`, the capabilities, the bounds and the refusals), `@skillcdn/console/plugin/web` (the bridge client) and `@skillcdn/console/plugin/testing` (a context for a plugin's own tests);
  the host, the record store, the policy and the routes in `apps/console/src/plugins/`; the authoring command `console-plugin` as a second `bin` of the package, with its template in the package's `template/plugin`; an example plugin in `examples/plugin-hello`; the skill `skills/building-a-plugin`.
  The console's own words, limits and refusals are in [rest.md](rest.md) and [cli.md](cli.md); this document adds the plugins'.

## The pages

The contract is a page a subject, under [`plugins/`](plugins/).
Whoever writes a plugin reads the manifest and the server module first, and each other page when the plugin does what it is about.

| Page | What it answers |
|---|---|
| [Authoring](plugins/authoring.md) | What the npm package holds; `console-plugin init` and `check`; `createTestContext` for a plugin's tests; how the API's version moves |
| [The manifest](plugins/manifest.md) | Every field of `console-plugin.json`, its bounds and the reserved words |
| [Capabilities](plugins/capabilities.md) | Each capability, what it opens and what a malicious plugin reaches by it (`people:read`, `board:tasks`, `events:console`, `outbound:<host>`, `storage:sql`, `plugins:<key>`); required or optional |
| [Roles and settings](plugins/roles-and-settings.md) | The roles a plugin names and who is granted one; settings, secrets and keyed secrets; the pages an administrator enables and sets it on |
| [The server module](plugins/server-module.md) | `definePlugin`: collections, commands, queries, endpoints and webhooks, hooks, jobs, upgrades, `api`; the arguments (`arg.*`); `PluginError`; what one plugin asks of another |
| [The context](plugins/context.md) | `ctx.caller`, `ctx.records`, `ctx.sql`, `ctx.console` with people, tasks, decisions and documents, `ctx.events`, `ctx.plugins`, `ctx.log` |
| [Outbound requests and secrets](plugins/outbound-requests-and-secrets.md) | A call to an outside service: hosts, body, redirects, time, how a secret is put into a request and withheld from the answer |
| [Records and SQL](plugins/records-and-sql.md) | A plugin's data: collections, indexes, search, bounds and retention; a schema of its own (`storage:sql`), its migrations, role and limits |
| [The board](plugins/board.md) | Tasks, decisions, comments, documents and notifications a plugin leaves on the board, and in which project |
| [Notices](plugins/notices.md) | What a plugin has to say to a member on the front page, an account to link or a connection that broke: `notices` in the manifest, `ctx.console.notices`, whom one is for, the notification told once |
| [Events, hooks and jobs](plugins/events-hooks-and-jobs.md) | The events a plugin emits; hooks on the console's events and other plugins', their order and retries; jobs, their schedule and a failure |
| [The host and a plugin's lifecycle](plugins/host-and-lifecycle.md) | Installed, enabled, needs consent, orphaned, purged, upgrades; the process its code runs in with its memory and time; a deployment that holds several workspaces; the environment variables |
| [Security and limits](plugins/security-and-limits.md) | What a plugin can never do and what the frame is held to; every limit with its number and every refusal's code |
| [REST and the command](plugins/rest-and-command.md) | The routes under `/api/v1/plugins`, who asks each and what it refuses; what `console plugin <key>` prints |
| [The frame](plugins/the-frame.md) | The document a page or a widget is shown in: its headers, `sandbox`, `script-src`, fonts, links and pop-ups, its height |
| [The bridge](plugins/the-bridge.md) | Every message (`init`, `call`, `navigate`, `resize`, `subscribe`) and `@skillcdn/console/plugin/web`: `connect()`, `open(url)`, `usePlugin()` |
| [A plugin's pages: tabs, widgets and the look](plugins/tabs-widgets-and-look.md) | Tabs, sub-tabs and addresses, widgets on the front page and their sizes, the stylesheet and the tokens |

## Words

| Word | Meaning |
|---|---|
| plugin | One npm package that adds a feature to a console: commands and queries for agents, pages and widgets for people, records, jobs, hooks and skills; identified by its `key` |
| manifest | `console-plugin.json` at the package root: what the plugin is and asks, as data read without running anything |
| host | The console's child process that runs a plugin's code in a thread, one for each plugin in the `api` role and in the `worker` role |
| capability | Something a plugin asks of the console in its manifest, required or optional, and an administrator consents to when enabling it; the only way plugin code reaches the console |
| role | A name a plugin gives to what a person may do with it, granted by an administrator |
| board project | The project a plugin's decisions, tasks and documents go to, made or chosen when it is enabled |
| record, collection | A plugin's data, kept by the console: a collection is declared with a schema, a record is one document in it |
| command, query | Plugin code run as a person: a command writes, a query reads |
| endpoint | An inbound HTTP request a plugin accepts, by capability |
| hook, job | Plugin code the console runs itself: on an event, or on a schedule |
| frame, bridge | The sandboxed document a plugin's page runs in, and the messages between it and the console's page |
| widget | A small frame on the front page |
