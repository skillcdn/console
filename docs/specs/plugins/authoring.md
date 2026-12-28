# Authoring

A page of [the specification of plugins](../plugins.md), whose words it uses.

- `console-plugin init <dir> --key <key> [--name <name>] [--console <dependency>] [--package <name>] [--repository <url> [--directory <path>]] [--languages <tags>]` writes a plugin from the template in the package (`template/plugin`, the words `__package__`, `__key__`, `__name__`, `__console__` and `__consoleRange__` replaced in its files and their names;
  `--console` is the `devDependency` on `@skillcdn/console`, `^<the command's version>` unless said, and the manifest's `console` is the line of the version it names, `>=0.4.3 <0.5.0` for `^0.4.3`, left out where the dependency names no version, as `workspace:*` does not):
  the manifest, a server module with one collection, one command and one query, the source of a web bundle with the bridge client, one page and one widget, one skill with `SKILLCDN.md`, tests against `@skillcdn/console/plugin/testing` and of the package as a console reads it, and the build with esbuild (`build.mjs`: the server module, the web bundle and its stylesheet, and whose code they hold).
  `examples/plugin-hello` in the repository is that result, built, and the check holds the two equal.
- `init` takes beside the key what a plugin bound for a repository or a registry would otherwise have adapted by hand: `--package <name>`, the package's name (`console-plugin-<key>` unless said; a scoped name, `@<scope>/console-plugin-<key>`, gets `publishConfig.access: "public"`);
  `--repository <url>` with `--directory <path>` in a repository of several, which fill `package.json`'s `repository`, `homepage` and `bugs` and the manifest's `store.homepage` and `store.repository`;
  and `--languages en,ko`, the languages of the plugin's words, `en` first, which gives every language map of the manifest and the `translations` of `SKILLCDN.md` and of the skill the other languages as the English words, for the author to translate.
  `check` warns of a translation left the same as English.
- `console-plugin check [<dir>]` reads the package as the console would and fails on: an invalid manifest; a reserved or malformed key; a `pluginApi` the command does not know; a `devDependency` on `@skillcdn/console` outside the consoles the manifest's `console` declares;
  a server module that does not load under the host's hardening, or yields a definition naming a role, a setting, a collection or a page that is not declared; a built-in the host refuses, imported anywhere in the server bundle;
  a server module that names `withhold`, read as text, so that one that computes the name is not told, where the manifest's `console` admits a console before 0.7.0, which reads past it, or names no console ([ADR-0273](../../adr/plugin-outbound.md)); a web bundle that is not self-contained (a script, a style or an import from elsewhere;
  `fetch`, `XMLHttpRequest`, `WebSocket` or `document.cookie` in it); a class of one of the console's own pages, which is no part, used in any script or stylesheet of the web bundle, the entry, its chunks and its styles (the parts are the rows of the catalogue the package ships, `src/styles/README.md`, which the command reads there, so that a part added is one a plugin may use;
  [ADR-0106](../../adr/look.md)); a class without the `pl-<key>-` prefix; skills that `skillcdn check` refuses; a license that is not permissive; a `files` field that leaves out what runs;
  a file of the package larger than 4 MiB, a manifest, the server module, a script or a stylesheet of the web bundle or a skill, which the check says by its size and does not read, since it reads a file whole and a plugin's files are a fraction of that (the example's server module, with what it bundles, is under 1 MiB).
  What it reads, it reads in a time that grows with the file's size, whatever the file holds.
  It is what a store would ask of a plugin.
  It needs Node.js 24 or newer, and exits `1` with every problem, `0` with a summary.
  It warns, and does not fail, on a private package, a package with no `THIRD-PARTY-NOTICES.txt` in `dist/` or at its root, a widget's `size` of before, a class without the prefix, a name in the console's prefix that nothing of the console styles, a capability no definition uses, skills left out, and a `console` range that leaves out the console the command belongs to.
- `createTestContext({ collections?, plugin?, caller?, console?, sql?, fetch?, secrets?, plugins?, publicUrl?, endpoints?, now?, language? })` from `@skillcdn/console/plugin/testing` is a `ctx` for a plugin's own tests (`publicUrl` and `endpoints`, the origin and the names `ctx.endpoints.url` answers from):
  records in memory, checked against the schema and the indexes as the console checks them, versions, links and files kept; the console answering what the test provided and refusing the rest as `plugin.forbidden`;
  the answer of the test's `fetch` handed over as the console hands one over where the request names `withhold`, refused as the console refuses it, `"[withheld]"` where each value stood and, for a string within a secret's 4,096 characters, wherever else the answer holds it as it stands or as JSON spells it, with `withheld`,
  no value looked for in a mark (the other encodings are the console's to take out, an answer its marks make too long is the console's to refuse, and `seal` is the test's own to answer);
  a project named in `console.archived` taking no write that names its project, each refused with `project.archived` as a console refuses it, whatever the test provided for the call (`decisions.answer` names a decision and no project: there the test provides the refusal); `emitted` and `logged` to assert on; `all(collection)` for every record; `as(caller)` for the same store as someone else.
- `writeNotices(root, metafiles)` from `@skillcdn/console/plugin/build` writes `dist/THIRD-PARTY-NOTICES.txt` from what the bundler says it put into the bundles (esbuild's `metafile: true`, its paths from `root` by `absWorkingDir: root`):
  each package once by name, version and declared license, with the license text and the notice it carries ([ADR-0003](../../adr/repository.md)).
  It fails where a build names a file that is not there from `root`, since whose that is cannot be told; what the bundler or a plugin of it made up is no file, and is passed over.
  The template's build calls it, so a plugin begun from it ships the file with `dist`; one begun before adds the call, with both options in each of its builds.
  It answers the packages that carry no license text, which the file says of them too.
- The skill `skills/building-a-plugin` is the map: what to ask, how to split a feature into commands, queries, decisions, tasks and jobs so that agents work and people decide, records or SQL, running a local console with the plugin linked into `PLUGINS_DIR`, the tests, `check`, publishing or tagging, and handing the install to the deployment as a task.
  It names this document for every field and bound, and repeats none.
- The contract of a plugin is kept from release to release ([what a release keeps](../stability.md#plugins)): through a line a plugin that ran keeps running, and what a line's first release takes away was announced in the line before.
  `pluginApi` is raised when the contract breaks, and the console names the majors it serves; a plugin names the consoles it runs on in `console`, which carries the patch floor a feature of the console's puts under it, where `pluginApi` cannot.
  That range ends with a line as `init` writes it, so a plugin is tried against the next line's first release and published with the range raised, its web bundle built with that line's package.
  The generic routes and the command are in the REST snapshot, so an addition stays an addition.

## The package

```
<package>/
  package.json              name, version, license, files (dist, skills, SKILLCDN.md); no install scripts
  console-plugin.json       the manifest
  dist/server/index.js      ESM; the default export is definePlugin({...})
  dist/web/index.js         ESM, self-contained, its assets beside it (index.css, images, fonts)
  dist/THIRD-PARTY-NOTICES.txt  whose code the bundles hold, with its licenses
  migrations/0001-*.sql     with storage:sql only
  skills/<name>/SKILL.md    the skills, in the SkillCDN Format
  SKILLCDN.md               the manifest of the skills, as any pack has one
  README.md, LICENSE
```

- A plugin is installed with its lockfile and no install scripts, so everything it runs is in the package: the server module and the web bundle are built before publishing, or before the tag when it is installed from a git host (`github:<owner>/<repo>#<tag>`).
- `@skillcdn/console` is a `devDependency` of a plugin, for the types and the authoring command.
  Nothing of it is imported at runtime: the server module receives everything through `ctx`, and the web bundle bundles the bridge client.
- A plugin's name on the registry is its own; the console knows it by `key`.
