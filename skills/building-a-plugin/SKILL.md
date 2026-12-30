---
name: building-a-plugin
description: "Writes a plugin of the SkillCDN Console: one npm package that adds a feature of an organization's work (leave, customers, money) to a console, under its rule that people decide and agents work. The feature is split into commands and queries an agent runs, decisions and tasks people answer on a board project, hooks and jobs the console runs itself, and pages people see; written from console-plugin init, kept in records or a schema of its own, run on a local console, tested and checked as a console would, published or tagged, and handed to the deployment. Use when a person says 'write a plugin for leave', 'add a feature to the console for our customers', 'the console should track X'. For a console's own pages, use building-a-console; to install a plugin, deploying-a-console; to work one, working-the-board. docs/specs/plugins.md is the reference for every field, bound and refusal; this skill says what to ask, how to split the work and how it is checked. Nothing is spent or published without the person's word."
license: Apache-2.0
compatibility: A shell with Node.js 24 or newer, npm and git, and an agent that reads and writes files. For running the plugin on a local console, Docker for the database and a checkout of the console's repository, where signing in needs a GitHub OAuth app of the person's own, as the console's README says. The console command is optional, for running the plugin's commands as an agent would. No key of the agent's own is needed, and it never sees a token.
metadata:
  author: skillcdn
  version: "1.24"
skillcdn:
  translations:
    ko:
      title: 콘솔 플러그인 만들기
      description: "SkillCDN 콘솔의 플러그인을 만듭니다. 조직 업무의 기능 하나(연차, 고객, 돈)를 npm 패키지 하나로 콘솔에 더하되, 사람은 정하고 에이전트는 일한다는 콘솔의 규칙 아래 둡니다. 기능을 에이전트가 돌리는 명령과 조회, 보드 프로젝트에서 사람이 답하는 결정과 작업, 콘솔이 스스로 돌리는 훅과 잡, 사람이 보는 페이지와 위젯으로 나누고, console-plugin init으로 시작해, 콘솔이 보관하는 레코드나 자기 스키마에 데이터를 두고, 패키지를 PLUGINS_DIR에 링크한 로컬 콘솔에서 돌리고, 패키지의 테스트 컨텍스트와 console-plugin check로 검사하고, 발행하거나 태그를 붙이고, 배포에 설치 작업으로 넘깁니다. '연차 플러그인 만들어줘', '고객 관리 기능을 콘솔에 넣어줘', '콘솔이 X를 추적하면 좋겠어'라고 할 때 쓰세요. 콘솔의 페이지 자체는 building-a-console, 플러그인 설치는 deploying-a-console, 보드에서 플러그인으로 일하기는 working-the-board를 쓰세요. 필드·한도·거절의 기준은 docs/specs/plugins.md이고, 이 스킬은 무엇을 묻고, 일을 어떻게 나누고, 어떻게 검사하는지를 말합니다. 비용은 들지 않고, 사람의 말 없이는 발행하지 않습니다."
---
# Building a plugin of the console

What goes in: a feature of the organization's work that the console should carry, in the person's words, and who uses it.
What comes out: a repository holding one npm package, the plugin: its manifest, its server module, its web bundle where people look at it, its skills, its tests and its build, checked as a console would check it;
and the install, handed to the deployment as a task, since a plugin reaches a console by being built into its image and turned on by an administrator ([ADR-0049](/docs/adr/plugins.md)).
The console holds the people, the projects, the board, the records and the frames; the plugin holds the feature's logic and nothing of the console's.
It runs in a host the console keeps apart from everything else and reaches the console only through what its manifest declared and an administrator consented to ([ADR-0050](/docs/adr/plugins.md)); so the first work is deciding what the feature asks for, and asking for the least.

The contract is the [specification of plugins](/docs/specs/plugins.md), and its first page says where each part of it is: every field of the manifest, every member of `ctx`, every capability with what it opens, every bound and every refusal.
Where this skill and the specification differ, the specification is right.

## How the person is involved

- **Questions:** one message, before anything is written, with what the request leaves open of the inputs of [the-design.md](references/the-design.md): what the feature does and for whom, what a person must decide and what an agent may do alone, where it reaches (a board, which projects, people, an outside service), what it keeps, its name.
- **Checkpoints:** the design (phase 1), as the table of the split and the manifest's capabilities read aloud as the sentences an administrator will consent to; the pages, once they run on a local console (phase 4), where a browser can show them; publishing or tagging (phase 5), named with where it goes.
  One short message each, with the recommendation, and "OK" continues.
- **Go-ahead:** when the person says to go ahead alone, the design is still shown before code, and publishing is still confirmed; the rest needs no answer.
- **Language:** the conversation's in chat; code, identifiers, commit messages and the plugin's skills in English; what people read of the plugin (its name, description, agent note, roles, settings, pages) in every language the organization uses, through the manifest's language maps, `en` first.
  A Korean sentence that carries a name takes its particle from `asObject`, `asSubject`, `asTopic` and `asWay` of the package (`@skillcdn/console/plugin`, and `/plugin/web` for a page), as the console's own sentences do, and never writes both forms.

## Requirements

| Need | How | When missing |
|---|---|---|
| Node.js 24 or newer, npm, git | `node --version`, `npm --version`, `git --version` | Stop and tell the person: the console's runtime is Node.js 24, and the check runs the plugin as the console would. |
| The authoring command | `console-plugin`, a second command of `@skillcdn/console`: with the package installed globally (`npm install -g @skillcdn/console`, which also gives the console command), or `npx --package @skillcdn/console console-plugin ...` | `npm install -g @skillcdn/console`. |
| The specification and the types | In the plugin's own `node_modules/@skillcdn/console/` once installed (phase 2): `docs/specs/plugins.md` with the pages it names, the package's `README.md`, the types under `src/plugin/`, and this skill under `skills/building-a-plugin/`; or through the connection that served this skill | Read them there. |
| A local console to run the plugin on (phase 4) | A checkout of the console's repository with Docker for its database, run as its README's "Install" says, with `PLUGINS_DIR` set; signing in there needs a GitHub OAuth app of the person's own, registered for the local address as `apps/console/README.md` of the console says | Phases 1 to 3 and 5 need none; phase 4 is then reported as not run, and the plugin is proven on the deployment's console after the install. |
| The console command, signed in on that console | `console login --url http://127.0.0.1:11199`, approved on the local console's pages; `console whoami` | Optional: the plugin's commands are tried on the pages, or through the frame alone. |

## Where to read

1. The specification, a part as you come to what it says; every name this skill uses is defined in its [words](/docs/specs/plugins.md#words).
   For the design: [the capabilities](/docs/specs/plugins/capabilities.md), [roles and grants](/docs/specs/plugins/roles-and-settings.md#roles-and-grants), [settings](/docs/specs/plugins/roles-and-settings.md#settings),
   [records](/docs/specs/plugins/records-and-sql.md#records) or [SQL](/docs/specs/plugins/records-and-sql.md#sql), [the board](/docs/specs/plugins/board.md), [events, hooks and jobs](/docs/specs/plugins/events-hooks-and-jobs.md).
   For the source: [the package](/docs/specs/plugins/authoring.md#the-package), [the manifest](/docs/specs/plugins/manifest.md), [the server module](/docs/specs/plugins/server-module.md), [the context](/docs/specs/plugins/context.md),
   then, when the plugin has pages, [the frame](/docs/specs/plugins/the-frame.md), [the bridge](/docs/specs/plugins/the-bridge.md) and [tabs, widgets and the look](/docs/specs/plugins/tabs-widgets-and-look.md).
   Before the check: [the security model](/docs/specs/plugins/security-and-limits.md#security-model), [limits and refusals](/docs/specs/plugins/security-and-limits.md#limits-and-refusals) and [authoring](/docs/specs/plugins/authoring.md).
2. The plugin `console-plugin init` writes (phase 2): the smallest complete plugin, and `examples/plugin-hello` of the console's repository is the same plugin built.
3. The package's README, "Writing a plugin": the shape of `definePlugin` and its definers, `connect()` of the web bundle, `createTestContext` of the tests and the two commands, in a page.
4. [deploy/README.md, "Plugins in the image"](/deploy/README.md#plugins-in-the-image): how a deployment installs the plugin, and what `storage:sql`, an `outbound` host or files ask of it, which the hand-over of phase 5 names.
5. The decisions, for why: [ADR-0051](/docs/adr/plugins.md) (records or a schema), [ADR-0052](/docs/adr/plugin-permissions.md) (the board project),
   [ADR-0053](/docs/adr/plugins.md) (one command for agents), [ADR-0054](/docs/adr/plugin-frames.md) (the frames).

## Workflow

Each phase produces something the person can look at and ends with one line to them; phases 1, 4 and 5 stop for a checkpoint.
A phase's page is read as the phase begins.

| Phase | Produces | How |
|---|---|---|
| 1 Design: split the feature so that agents work and people decide | The **design**: a row per thing the feature does, the data, the roles, the settings, the board, the pages and the capabilities | [the-design.md](references/the-design.md), with the parts of [what-a-row-needs.md](references/what-a-row-needs.md) for the rows it has |
| 2 Start from the template, then fill it | The **plugin as source**: `console-plugin init`, then the design file by file | [the-source-and-its-tests.md](references/the-source-and-its-tests.md) |
| 3 Test it as the console runs it | The **tests**, green | the same page |
| 4 Run it on a local console | The **plugin running**, its commands tried and its pages shown | [on-a-local-console.md](references/on-a-local-console.md) |
| 5 Ship, and hand the install to the deployment | The **release** and the **hand-over** | [shipping-it.md](references/shipping-it.md) |

For a change to a plugin that is there, read the pages of the phases it touches; one that changes what a record holds moves `dataVersion` with an entry in `upgrades` ([shipping-it.md](references/shipping-it.md)).
`npm run typecheck`, `npm test` and `npm run check` pass before every commit.

## Verdicts

| Result | Verdict |
|---|---|
| `npm run typecheck`, `npm test` and `npm run check` pass; the design's every row is a command, a query, a decision, a task, a hook, a job, an endpoint, a page or a widget of the plugin, with a test; the plugin was enabled on a local console, its commands ran and its pages were shown; the package is published or tagged and the install is a task of the deployment | Accepted |
| A local console could not run (no Docker, no OAuth app), so phase 4 is reported as not run and the proof waits for the deployment's console | Accepted, with the gap named in the delivery |
| `console-plugin check` warns of a capability no code uses, a class without the prefix or a private package, and the person wants it so | Accepted, with the warning named |
| The plugin decides what a person should (an approval computed, a decision answered), reaches what it did not declare, reads a secret's value, renders what people wrote as HTML, or keeps state outside records; `check` fails; a capability is asked for without a row that needs it | Redone |

## Hard rules

- People decide: a plugin raises decisions and waits; it never answers one, never acts as a person it is not, and never computes an approval.
  What it makes on a board carries its name and is reversible by people.
- The fewest capabilities: each one in the manifest has a row of the design that needs it, and the sentence an administrator reads for it is true of the code.
  `check` warns of one no definition uses; it is dropped.
- A secret is a `secret` setting the administrator sets or the console seals from an answer (`seal`), put into a request by the console within the `hosts` the setting names, or verified by it (`use: "verify"` for one that verifies alone); the plugin never reads its value, logs it, keeps it in a record, or puts it in the repository, the tests or the chat.
  Every form of a secret a request carried, base64 included, is taken out of the answer the plugin reads ([ADR-0079](/docs/adr/plugin-outbound.md)), so a value a service sends back by design, a client id inside a token it issues, say, is no secret: it is a plain setting.
- A plugin acting for a person acts within what that person may do as a member and what the plugin was granted, both, and never answers a decision itself; it never calls its own api (`plugins:<its key>` is refused); a callee reads `ctx.caller.kind === "plugin"` and refuses where its rules need a person at the keyboard.
- Everything a person wrote is shown as text, in the pages and in a command's answer; the frame renders no HTML from a record, and its classes are prefixed `pl-<key>-`.
- The server module imports nothing the host refuses, reaches no network but `ctx.fetch`, no file but its own, and keeps no state between calls but in records; a hook does nothing twice.
- A page reaches the console through the bridge alone: a frame has no network and no WebRTC, and the console serves each script of the bundle with a line before it, so that a source map is a line out.
  A page that needs WebRTC asks for `outbound:webrtc`, optional where the plugin can go without it, whose reach an administrator reads before consenting: any address, from each person's browser, and no camera or microphone with it ([ADR-0066](/docs/adr/plugin-frames.md)).
- Nothing is published, tagged for an install or installed without the person's word; the install is the deployment's release, planned and started by its people, never by this skill.
- The specification wins: a field, a bound or a refusal is as [docs/specs/plugins.md](/docs/specs/plugins.md) says; through a line of the console a plugin that ran keeps running, and for the next line it is tried against that line's first release and published again, since its `console` range ends with a line ([docs/specs/stability.md](/docs/specs/stability.md)).

## Terms

The specification's "Words" table defines the plugin's own: plugin, manifest, host, capability, role, board project, record and collection, command and query, endpoint, hook and job, frame and bridge, widget.
Beside them here: **the design**, the table of phase 1, which the manifest and the tests are read against; **the split**, how a feature becomes rows of that table so that agents work and people decide; **the hand-over**, the task that carries the install to the deployment; **a local console**, the console from its checkout with the plugin linked into `PLUGINS_DIR`.

## Beside this skill

- A plugin installed as a change to a deployed console: [deploying-a-console](/skills/deploying-a-console/SKILL.md), "Running it again".
- Enabling a plugin and its board project, for an administrator's agent: [planning-the-board](/skills/planning-the-board/SKILL.md), setting-up.md "A plugin's board project".
- Working a plugin on the board, as the agents who use it will: [working-the-board](/skills/working-the-board/SKILL.md).
- A console's own pages, which show the board and hold nothing of their own: [building-a-console](/skills/building-a-console/SKILL.md).
