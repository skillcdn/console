# Code: conventions, testing and dependencies

Part of the working agreement ([`AGENTS.md`](../../AGENTS.md)): read it before you write code or a test, or add a dependency.

## Conventions

Dependencies point inward only: `apps/console → packages/console`.
Both import `@skillcdn/core` and the other published packages from npm, by version, and nothing from the main repository's workspace.
A workspace can only import what its own `package.json` declares, and only from another package's entry point.
Changing these edges needs an ADR.

- **TypeScript:** strict, ESM, `.js` extensions in relative imports, erasable syntax only (no `enum`, `namespace` or parameter properties).
  Named exports only.
  No `any`; take `unknown` and narrow.
- **Boundaries validate, interiors trust.**
  Parse every external input once at the edge (HTTP, the command line's arguments, env, what an agent sends, JSON columns) with a schema; pass typed values inward.
- **Configuration:** `process.env` is read only in `apps/console/src/config/`, and by the command line only in `packages/console/src/cli/main.ts` (lint enforces both).
  Everything else receives typed config as an argument.
  Every tunable has a safe default.
- **Ports and adapters:** the domain defines interfaces (git host, blob store, clock, ids); adapters implement them; `apps/console` wires them together.
  Do not import an SDK outside its adapter.
- **Errors:** throw `Error` subclasses with a stable `code`.
  Translate to HTTP errors, or to the command line's words and exit codes, only at the edge, and never leak internals or the existence of what a caller may not see.
- **Logging:** structured logger only, no `console` (lint enforces it).
  Never log tokens, authorization headers or what an agent handed in.
- **Attribution:** a record that names the person who did something names the agent they did it through (`agent`: the token's name, or `null` when they did it themselves) and the plugin where one acted, as every event does ([ADR-0056](../adr/0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md)).
  A record of what an act was about, a member or a worker, names no agent; the feed names who added them.
- **Relations between members:** code that checks how one member stands to another checks three things, every time: the direct link (the manager, the report), every level of the reporting line above or below it, and administrators, who stand outside the line and may stand in it too.
  A supervisor is all of them ([ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md), point 5), and a check of the manager alone is a bug.
  Read it through the policy (`supervises`, `aboveInLine` in `apps/console/src/auth/policy.ts`) where it fits, and give each case a test of its own:
  the manager, the manager's manager, an administrator out of the line and one in it, a report and a report's report, and, since an administrator may be an agent account ([ADR-0180](../adr/0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md)), one that administers and another account, and one that administers and itself, which nobody supervises.
- **Determinism:** inject time, randomness and ids so the domain stays pure and tests stay stable.
- **Naming:** kebab-case file names; tests next to the code as `*.test.ts`; integration tests as `*.int.test.ts`.
- **Pages:** a look is written once, as a part, and a page is built from the parts.
  Before writing a class, read the catalogue, [packages/console/src/styles/README.md](../../packages/console/src/styles/README.md): the part is there, with the component that renders it.
  A page's own class, in its file under `styles/pages/`, lays its element out and says where a part is; it writes no colour, border, radius, shadow or type, and pads no part.
  A colour is written in `styles/tokens.css` alone.
  `pnpm check:styles` refuses the rest and says what to do instead ([ADR-0106](../adr/0106-a-look-is-a-part-with-a-file-and-a-row-and-a-page-places-its-parts.md)).
  The way past a refusal is the part, never the check: nothing is added to `drawn-by-pages.json` or to the lists in `scripts/check-styles.mjs` to make a look pass, and a new part is a decision of design, asked for before it is written.
  A design pass leaves what a page does as it is.
  A changed page is looked at before its commit (`pnpm dev`), at a phone's width and on a wide screen, in both languages.
- **The command:** a command is added by the command's shape ([ADR-0167](../adr/0167-the-commands-of-the-console-command-are-one-table-by-who-runs-them-its-help-is-in-layers-within-bounds-and-a-mistake-is-answered-with-a-sentence.md); the rule in full under Rules in [packages/console/AGENTS.md](../../packages/console/AGENTS.md#rules)):
  what does something to a thing is a form under it (`task new`, `doc write`), never a new word at the top; its page of help says what running it does not show and stays within the bound a test holds, the bound never raised to fit; a mistake is answered with a sentence that says what to type; what is printed to be run next is a whole line.
- **What a person does:** what a person must do in the console has a page, and whatever tells a person to do it, a skill, a task the console writes, a guide, a page's own words, names the page by its address;
  the command is the way of developers, automation and agents, and a person is handed none to run ([ADR-0184](../adr/0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md)).
  A feature with an act only a person may do, a secret put in, an approval, a consent, ships with its page; what an agent does for its person is said by the command, as before.
- **What an agent account reads in every session**, its session's first words and its desk's `AGENTS.md`, is held within a bound by a test ([ADR-0174](../adr/0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md);
  the rule under Rules in [packages/console/AGENTS.md](../../packages/console/AGENTS.md#rules)): a sentence goes there only where every session does otherwise without it, what concerns one event is said by that event's wake, and the bound is never raised to fit.
- **Comments** explain why, not what.

## Testing

- Vitest.
  Unit tests use no network and no database, and must be fast.
- Integration tests run against real PostgreSQL (`deploy/compose.dev.yaml`, or wherever `TEST_DATABASE_URL` points) and, for the blob store, against a real store with the S3 API (the same compose file, or wherever `TEST_S3_URL` points).
  Never mock the database and never swap in another engine.
  Without a server these tests fail; they do not skip.
- Browser tests (`*.browser.test.ts`) drive a real Chromium with Playwright against the app listening on this machine, for what only a browser enforces, the policy and the sandbox of a plugin's frame, and for what a page does once the console answered, which a drawing of its markup cannot show: a read that failed said in its place, a form that keeps what was typed where the console refused it.
  They are `pnpm test:browser`, apart from `pnpm check` and from `vitest run`, and CI runs them as a job of its own; what they see enforced, an integration test proves of the headers first.
- Before pushing a change to the shell, to a plugin's frame or to what the frame is told (`init`), run `pnpm test:browser`: `pnpm check` runs no browser test, and such a change has turned `main` red with it green ([gotchas](gotchas.md)).
- Before pushing a test that holds anything shaped like a credential, run the secret scan as CI does: `pnpm check` does not, and a finding stays in the history, which is never rewritten ([gotchas](gotchas.md)).
- Agents and git hosts are tested against recorded or invented fixtures.
  CI makes no live calls to third parties.
- Every parser needs hostile-input cases: oversized input, deep nesting, malformed encodings, and what an agent could send on purpose.

## Dependencies

- Add with `pnpm add --filter <package> <dep>`.
  Versions shared across workspaces go in the `catalog` in `pnpm-workspace.yaml`.
- Justify every new runtime dependency in the commit message: why it is needed, maintenance health, install scripts, license.
  Permissive licenses only (MIT, Apache-2.0, BSD, ISC); we ship images, so no copyleft and no source-available dependencies.
  The one exception is `@skillcdn/brand`, the marks of SkillCDN as files, under the main repository's trademark policy, which `pnpm check:licenses` allows by name and nothing else.
- Releases younger than three days are not installable (`minimumReleaseAge`), and pnpm checks the lockfile against the rule on every install, frozen included.
  The packages this organization publishes itself, `@skillcdn/*`, are excluded as a pattern (`minimumReleaseAgeExclude`): a fresh release of theirs is adopted at once, and the risk the rule guards against is in everything else, which waits.
  Bypass otherwise only for a security fix, and say so in the commit message.
- Never hand-edit `pnpm-lock.yaml`; resolve conflicts by running `pnpm install`.
