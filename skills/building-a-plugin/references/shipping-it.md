# Phase 5: ship it, and hand the install to the deployment

Produces the **release** and the **hand-over**.
The version in `package.json` moves as semver says, `dataVersion` moves with an entry in `upgrades` whenever the shape of a record changed:
an upgrade reaches its records through `ctx` as a job does, and the code reads a record of the version before as well, since a plugin whose upgrade did not go through on a deployment is loaded all the same and said to be behind; `npm run build`, `npm test` and `npm run check` pass; a commit, and a push of the repository.
Then one of two, confirmed with its consequence: `npm publish` (`--access public` for a scoped name), which puts the package on the registry under that name for good, and is done by the person or with their word;
or a tag `v<version>` whose tree carries the built package (the template's `.gitignore` leaves `dist/` out of git, so a release commit adds it with `git add -f dist` before the tag), since the deployment installs with no scripts and runs no build.
The deployment then names the plugin as `"<name>": "<version>"` or, for a repository of one plugin alone, `"github:<owner>/<repo>#v<version>"`.

The hand-over is a task on the deployment's board, written as [planning-the-board](/skills/planning-the-board/SKILL.md) writes one, or the same words in chat where there is no board: the package and its version, the consoles it runs on (the manifest's `console`, which must admit the deployment's console:
`console whoami` says its version, and a console outside the range lists the plugin as failed with the reason), and how it is installed ([deploy/README.md, "Plugins in the image"](/deploy/README.md#plugins-in-the-image), a row of deploying-a-console's [running-it-again.md](/skills/deploying-a-console/references/running-it-again.md));
what the deployment must provide, where the plugin asks it (for `storage:sql`, a database user that holds `CREATEROLE` and owns the database, and a grant by name of the schema `public` to any other role that reads the console's tables, since its first provisioning takes from every role what it held through `PUBLIC`, as [deploy/README.md](/deploy/README.md#plugins-in-the-image) says;
the hosts of `outbound`; a bound on the files); what the administrator does when they enable it: the capabilities they consent to, the board project, the projects, the settings to fill and the secrets to set, the roles and who gets them; and where the plugin's skills are once it runs (`console plugin <key> skills`).
The deployment's agent installs it as a release of the deployment; the administrator enables it; the plugin is then proven on that console as phase 4 proved it locally, and that is the delivery.
