# Documentation

The map of the documents: what each one is for and when it changes.
The rules for when to update them are in [`agreement/docs.md`](agreement/docs.md).

| Document | Purpose | Lifecycle |
|---|---|---|
| [`../README.md`](../README.md) | What the console is, for someone who has never seen it: a team of people and agent accounts on one board, and how it is installed. | Overview only. Details live below. |
| [`architecture.md`](architecture.md), [`architecture/`](architecture/) | How the console is built. The first is the index, the overview and a few lines for each area | Living. Always describes the current design. The index keeps its headings, which other documents link to. |
| [`roadmap.md`](roadmap.md) | What exists, area by area, what is being built now, what comes next and what is undecided; an entry is a few sentences and links the document that says the rest. | Living. Updated in the change that starts, finishes or drops an item. No history: git, the package's changelog and the ADRs keep it. |
| [`start.md`](start.md) | The page an agent reads first when it connects to this repository as a pack, named by the manifest as `start`: which skill a request leads to, the two ways the pack is read, and the documents the skills stand on. | Living. A skill added, renamed or changed in what it is for changes its row. |
| [`a-persons-guide.md`](a-persons-guide.md) | What a person has ready and does at each step, in plain words, for an AI that answers someone who is no developer and runs no commands for them: a coding agent first, trying the console, hiring an AI employee, a console for the team, the pages every day, a feature of the organization's own. | Living. What a step takes, or a label of the pages it names, changed changes its section. |
| [`specs/`](specs/) | The contracts: the REST API of the board ([`rest.md`](specs/rest.md)), the command line ([`cli.md`](specs/cli.md)), plugins ([`plugins.md`](specs/plugins.md)), the runner of an agent account ([`runner.md`](specs/runner.md)); a desk's records ([`records.md`](specs/records.md)), how the console and the commands go together by version and what moves each in a deployment ([`versions.md`](specs/versions.md)). | Living and normative. |
| [`specs/stability.md`](specs/stability.md) | What a release keeps from one version to the next, for whoever uses the command, runs an agent account, writes a plugin, calls the API or runs an installation; how something kept is changed, and what stays free to change. | Living and normative. A sentence there is a promise: it changes with the code that keeps it, or not at all. |
| [`adr/`](adr/) | Decisions with lasting consequences, and why, a page an area; [`adr/README.md`](adr/README.md) names the pages and says what gets an entry and how one is written. | Living. An entry says what holds today and is edited where it stands when its decision changes; its number stays. |
| [`../skills/`](../skills/) | The console's skills in the SkillCDN Format: how an agent works the board, plans it, builds a console or a plugin, tries a console on one computer, deploys one, runs an agent account, keeps a desk, keeps an organization's pack. [`SKILLCDN.md`](../skills/SKILLCDN.md) there describes the folder. The package carries them as they are. | Living. Read again by hand when what they name changes. |
| [`../SKILLCDN.md`](../SKILLCDN.md) | This repository as a pack: the name and the description an agent is told, the folders served (the skills and these documents), and the rules for every skill. | Living. |
| [`../deploy/README.md`](../deploy/README.md) | Installing and configuring the console; the contract with whoever operates it. | Living. |
| [`../deploy/workspaces.md`](../deploy/workspaces.md) | For whoever operates several workspaces from one deployment: how it is set up, what keeps them apart, the words and the pages they are looked after with. | Living. |
| [`../deploy/releasing.md`](../deploy/releasing.md) | For whoever maintains this repository: building, testing and releasing the image, and what is set at the host and the registry. | Living. |
| [`../deploy/upgrading.md`](../deploy/upgrading.md) | For whoever keeps an installation: what it holds and what is lost with each part, the backup, the way to a newer release and the way back, restoring a backup, a new host. | Living. A command there was run as written; one changed is run again. |
| [`../deploy/moving.md`](../deploy/moving.md) | For whoever operates a deployment of several workspaces, whoever leaves one and whoever joins one: how a workspace becomes a console of its own, and a console of its own a workspace, with everything in it. | Living. A command there was run as written; one changed is run again. |
| `listing/README.md` | What the console is listed with in the directories of AI apps: the files of each directory, the words of each listing and their limits, what is typed at a portal, where each goes, how it is checked. | Living. A word of a listing changed changes it, with that listing's version. |
| `apps/console/README.md`, `packages/console/README.md` | What the workspace is for and how to work on it; the app's with its layout and the data model, the package's with its entry points and what each is for. Not a list of every export: those are described where they are declared. | Living. |
| `<workspace>/AGENTS.md` | The rules for changing a workspace and the gotchas learned in it, read before editing there: `apps/console/AGENTS.md`, `packages/console/AGENTS.md`, `packages/console/src/styles/AGENTS.md` for how a page looks, and `deploy/AGENTS.md` for `deploy/` and `.github/`. A part that would take a file past its size is a page beside it, which the file names with when to read it. | Living. Held to the same size as the root's. |
| [`../packages/console/src/styles/README.md`](../packages/console/src/styles/README.md) | The catalogue of the parts the pages are built from, and what the pages still draw themselves; the rules for the pages are the `AGENTS.md` beside it. | Living. A part added, changed or taken out changes its row. |
| [`../packages/console/icons/README.md`](../packages/console/icons/README.md) | For whoever draws the icon pack: the grid's rules, how a glyph is changed or added, and where it is looked at. | Living. A rule of the grid changed changes it. |
| [`../AGENTS.md`](../AGENTS.md) | The working agreement, for agents and people: what every session needs, and what to read when the work calls for it. | Living. Under 200 lines and 8 KiB with `CLAUDE.md`, which imports it: `pnpm check` names it as growing long above 8 KiB and fails above 12 KiB or 200 lines ([ADR-0212](adr/repository.md)). |
| [`agreement/`](agreement/) | The rest of the working agreement, a page by when it is read: conventions, testing and dependencies ([`code.md`](agreement/code.md)); which document changes with what ([`docs.md`](agreement/docs.md)); changesets, other agents, Dependabot's pull requests and releases ([`sharing-main.md`](agreement/sharing-main.md)) | Living. A rule has one home, and `AGENTS.md` names each page with when to read it. |
| `CLAUDE.md` at the root | Imports `AGENTS.md` for Claude Code, and holds nothing else; `.claude/rules/` points it at the `AGENTS.md` of a workspace and of the pages when it opens a file there, and [`CONTRIBUTING.md`](../CONTRIBUTING.md#claude-codes-own-files) says what else of `.claude/` is Claude Code's. | Fixed. |
| [`../CONTRIBUTING.md`](../CONTRIBUTING.md), [`../SECURITY.md`](../SECURITY.md), `SUPPORT.md` | How to contribute, with the setup and the commands; how to report a vulnerability, and which releases are mended; where to ask a question or report a defect, and what to bring. | Living. |
| `<workspace>/surface/*.txt` | The names a release keeps, one a line, as the code declares them: `packages/console/surface/` and `apps/console/surface/` ([`specs/stability.md`](specs/stability.md#how-it-is-held)). | Written by `pnpm surface:write`, never by hand; a test holds each to the code. |
| `packages/console/CHANGELOG.md` | What each release of the package changed, from the changesets, for whoever installs it. The package carries it, and a runner reads from it what an update asks of an agent account, the items a changeset begins with `Agent accounts:` ([ADR-0187](adr/runner.md)). | Written by the release workflow, never by hand. |

Some of these need more than their row:

- [`architecture.md`](architecture.md), [`architecture/`](architecture/): the pages say the rest: the operating model, the vocabulary, how agents take part, sign-in and permissions, the runtime with the data, the deployment and the stack, the package with custom consoles and plugins, the security model, and what is still open.
- [`specs/`](specs/): each of the four large ones is what every reader of it needs and a table of its pages, which are in the folder of its name, a page a subject.
  Where the README and a spec disagree, the spec wins and the README is fixed.
- [`agreement/`](agreement/): the binding to a console and a job's skill ([`console.md`](agreement/console.md)); the repository's gotchas ([`gotchas.md`](agreement/gotchas.md)).

## Principles

- **Write for a reader with no context.**
  The next contributor, a person or an agent, starts from the repository alone.
- **Facts and decisions, not history or essays.**
  Git history is the changelog.
- **One home per fact.**
  Link instead of repeating.
- **This repository is public.**
  Operations details, business reasoning and comparisons with other products do not belong here.
