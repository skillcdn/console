# Phase 4: run it on a local console

Produces the **plugin running**, enabled, with its commands tried and its pages shown.
The console from its checkout, as the console's README's "Install" says, with one difference:
before the api starts, `.env` sets `PLUGINS_DIR` to a directory made for the purpose, whose `package.json` is `{ "private": true, "dependencies": {} }` and in which `npm install --ignore-scripts <path to the plugin>` writes the plugin as a `file:` dependency and links `node_modules/<its name>` to the checkout, built;
the console reads the link where it points, so the checkout is the plugin, and `npm run build` in it followed by a restart of the api is a new version.
The person signs in on the local console as its administrator (a GitHub OAuth app registered for the local address, and `pnpm --filter @skillcdn/console-app start admin grant <their login>` once, as `apps/console/README.md` of the console says), opens the plugins' settings page, where the plugin is listed as installed with any reason it failed to load, and enables it:
the consent to each capability, the board project made from the manifest's defaults or chosen, the projects it is on, the settings; or their agent does the same with `console plugin <key> enable` ([setting-up.md](/skills/planning-the-board/references/setting-up.md), "A plugin's board project"), signed in there with `console login`.
The compose database's user owns the database, so `storage:sql` is available locally.
Then the tabs appear where the manifest put them, and the plugin is worked as an agent works it ([working-the-board](/skills/working-the-board/SKILL.md)): `console plugin <key>` lists the commands, `console plugin <key> <command> ...` runs one, a decision raised is answered on the pages, a hook runs, a job runs at its time (the worker inside the api, locally;
`console plugin <key>` says how each job's last run went and when it runs next, and `console plugin <key> events --kind plugin.failed` why one failed), and the pages are looked at with a browser the agent can drive, else by the person.
What is seen is shown at the checkpoint; what could not run is reported as not run.
Without a provider to register: in the console's checkout, `pnpm dev:plugins --plugin <path to the built plugin>` runs the console on this machine with the fixture's people signing in from the browser at the addresses it prints, the plugin installed beside the fixtures and not enabled,
and the plugin's hooks and jobs running in that process, so that a decision answered there reaches the hook within seconds and a job runs at its time; the administrator among them enables it on the settings page, and the pages and `console plugin <key>` are looked at as above.
The directory is read as the image lays a plugin out, so a checkout is built first (`npm run build`), and a directory that is not a built plugin stops the console with the reason.
