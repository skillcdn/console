# listing/

What the console is listed with in the directories of AI apps ([ADR-0175](../docs/adr/repository.md)): one plugin in the two formats those directories take, each format in a folder that holds what its directory takes and nothing else, and the words it is listed under.
Nothing here is part of the pack, the package or the image.

The plugin is a guide, and says so: a connection to the pack's public address, `https://skillcdn.ai/gh/skillcdn/console`, and one skill that sends an AI to the pack's first page.
It reads the console's public guides, asks for no sign-in, and cannot reach a live board, change a task or run a set-up command.

## The plugin's files

[`plugin/`](plugin/) is what Claude's directory is given, by this repository and that path.
Its directory reads and scans that folder alone, keeps the repository and the path a plugin was submitted with, and refuses a folder for a file that is not its own to take: the other format's connection was one.

| File | What it is |
|---|---|
| `.claude-plugin/plugin.json` | Claude's manifest: the name, the version and the words, with the links its directory shows and `icon`, a path from the plugin's folder. |
| `.claude-plugin/icon.png` | The picture its directory shows, where its portal looks for one: the `logo.png` of the portable files, a square of 1,024 pixels, under the name that place takes. |
| `.mcp.json` | The connection, in Claude's words (`http`). |
| `skills/get-started/SKILL.md` | The one skill: read `docs/start.md` through the connection, then follow the skill it names. The console's own skills are not copied here. It is kept here once, and the ZIP below takes it from here. |
| `README.md` | The plugin's own page, which a directory shows: what to ask, what comes of it, what it does and does not do, what it sends, and the line that installs it in Claude Code. |

[`chatgpt/`](chatgpt/) holds the portable files (Agent Plugins), what ChatGPT and Codex read, which go to their directory as one ZIP with the skill.

| File | What it is |
|---|---|
| `plugin.json` | The portable manifest: the plugin's name and version, and under `extensions.com.openai` the listing's words, its starter prompts, the cases a review runs and the words in other languages. A path in it is one from the ZIP's root. |
| `mcp.json` | The connection, in that format's words (`streamable-http`), with what ChatGPT's directory asks of a package: that the address asks for no sign-in (`extensions.com.openai.auth.type`: `none`). |
| `assets/` | The SkillCDN symbol from `@skillcdn/brand`, as that package gives it: `logo.png` (`avatar.png`), `logo-dark.png` (`icon-512.png`), `icon.png` (`symbol.png`). Copied again when the brand changes, never redrawn, and `logo.png` again to Claude's icon. |

`.claude-plugin/marketplace.json`, at the repository's root, is the repository as a marketplace of this one plugin, `skillcdn-console`, by its path: what the install line of the plugin's page names.
A directory reads none of it.

## The words

The name is the product's, SkillCDN Console, written as a name in every language and never translated ([ADR-0300](../docs/adr/repository.md)).
The listing is its guide and not the console itself, and its words say so, whatever their sentences ([ADR-0351](../docs/adr/repository.md)).
Every full description says that it is a guide that only reads, asks for no sign-in and reaches no live board: the description of a connection, Claude's manifest and its page, the marketplace's entry, ChatGPT's `longDescription` and each translation of it.
A short one says at the least that it is a guide: the one line of a connection, the marketplace's own line, a subtitle, and the few sentences of the portable `description`.
What the guide explains, trying a console, hiring an AI employee, opening one for a team, is a step a person carries out elsewhere, and no page here says it as work the listing does or as a thing it makes.

Each directory has words of its own, for what its app does with the connection, and what is one fact is the same in both.

| Word | Where it is written | A directory's limit |
|---|---|---|
| The name, `SkillCDN Console` | `displayName` in both manifests | 30 characters at ChatGPT, 100 at Claude |
| The publisher, KDX Labs | `author` in both manifests, `developerName`, and the marketplace's `owner` | |
| The links, the license and the keywords | both manifests | 25 keywords |
| The category | `category`: Productivity | one of the directory's own; one to five at Claude |
| Claude: the plugin's description | `description` of `plugin/.claude-plugin/plugin.json`, and [the plugin's page](plugin/README.md) | a page of 40 words at the least, a block of code not counted |
| Claude: the one line, the description and the use cases of a connection | "What is typed at Claude's portal", below | 200 characters; 2,000; three working examples at the least |
| ChatGPT: the subtitle, `Guide to hiring an AI team` | `shortDescription` of `chatgpt/plugin.json` | 30 characters |
| ChatGPT: the description | `longDescription`, and `description` | 4,000 characters; 1,024 |
| ChatGPT: the starter prompts | `defaultPrompt`, each the prompt of a case a review runs | three, 128 characters each |
| ChatGPT: the words in another language | `publication.translations` | as the words they translate |

They are written as skillcdn.ai writes, for a person who is no developer ([ADR-0297](../docs/adr/repository.md)): an AI employee is hired, takes the work, reports and asks only what is a person's to decide; the work is put on a board, and a person just decides.
The first paragraph says what the listing is, a guide, before anything else it could be taken for, and each thing it offers is said as what it explains, never as work it does.
A word a stranger would stop at is said in plain words where it first stands: a coding agent is an AI app that runs commands on a computer.
They name no price, compare with nothing, and claim nothing that a person who installs it cannot see: a directory refuses a listing that is there to advertise.
A word on what a step takes is no price, that the cost of a team's console is said before anything is made: a figure of money is one, however a language writes it, and so is a word that sells, a plan's name or a thing given away among them.
Claude's words name no app that is another directory's, a coding agent among them, and no paragraph of one description is copied into the other.

## What is typed at Claude's portal

The form of a connection takes words that no file of the plugin holds.
They are written here, each in a block the test reads by its name.

The one line:

```text claude-one-line
A read-only guide to SkillCDN Console. Learn how to prepare for an AI employee, answer decisions and review work on a shared board.
```

The description:

```text claude-description
Ask how an AI employee handles a weekly report, which accounts to prepare or how to request changes. This connector reads public SkillCDN Console guides. No SkillCDN sign-in is required. It cannot access your live board, change tasks or run setup commands.

SkillCDN Console is an open-source console where AI employees work beside a team's people on one shared board. An AI employee is an AI that joins the team with an account of its own. It takes a task from the board, reports as it works, hands in the result, and asks a person only what is theirs to decide.

What you can ask about:

- Sharing out the work: how a job such as a weekly report is written as tasks, how an AI employee takes one, and what stays yours to decide.
- Preparing for an AI employee: the computer it works on, the accounts it needs, and the order of the steps.
- Decisions and reviews: where a question waits for you, how you answer it, and how a request for changes sends the same task back to be worked again.
- Setting a console up: what it takes to try one on your own computer, and to open one for your whole team.

The guide explains each step, and you carry it out elsewhere: on the console's own pages, or with a coding agent, an AI app that runs commands on your computer, such as Claude Code. Nothing is installed, hired or changed from this connector.

Good to know:

- Read-only: four tools that search, list and read the guides.
- No account and no sign-in.
- It answers from the guides as they are published today.
- It sends the words of a search and the path of a page it asks for, and nothing else of your conversation.
- It makes no ad, deck or web page.
```

The use cases, each a question the guides answer, and the first three of the plugin's page:

```text claude-use-cases
How would an AI employee handle our weekly report, and what would I still decide?
What computer and which accounts do I prepare before I hire an AI employee?
I asked for changes on a task. How does the same work come back to me?
```

What a person needs before connecting is nothing, no account and no set-up; what the connection does with data is read it, and write nothing.
The form lists the address's tools and its one prompt as they are synced from the server: sync them again after the address changes, and see that the prompt is among them.

## Where it goes

- **Claude.**
  Two submissions at its directory's portal: the connection, by its address, with the words of "What is typed at Claude's portal" typed into the form; then the plugin, by this repository and the path `listing/plugin`.
  The directory reads the plugin's listing from `.claude-plugin/plugin.json` and its `README.md`.
  An approved connection is listed once someone publishes it at the portal; a plugin's later versions go live by themselves unless that is turned off there, and this repository is pushed to often.
  Each push that changes the folder is a version to its directory, which goes by the manifest's `version`: it is raised with every such change.
- **Claude Code, with no directory.**
  The line of the plugin's page installs it from this repository: `/plugin install skillcdn-console --marketplace skillcdn/console`.
- **ChatGPT and Codex.**
  One ZIP, uploaded at the portal, which reads everything from `plugin.json`:

  ```sh
  node scripts/pack-listing.mjs
  ```

  It writes `skillcdn-console-plugin.zip` at the repository's root, wherever it is run from, which git ignores: the tracked files of `chatgpt/` at the ZIP's root and the skill under `skills/`, in the order of their names, stored as they are under one fixed date.
  A file git does not track is not packed, and a tracked one that is missing stops the packing with nothing written.
  One commit gives the same bytes wherever it is packed, and `--list` says what the ZIP holds.

  The recording a review asks for is named at the portal alone: its address is never written in this repository.
  An address in a manifest, on the plugin's page or on this one is at the pack's host, the repository's, the publisher's or the portable format's own, and at no other.

## Checks

- `node --test scripts/listing.test.mjs`, part of `pnpm check`: each folder holds the files of its directory and no other;
  what is one fact is the same in both manifests and the marketplace;
  every full description says that the listing is a guide that only reads, asks for no sign-in and reaches no live board, each in a form of words the test knows, and not by a word in a sentence about something else;
  every short one says that it is a guide, and so does the first paragraph of a connection's description, of ChatGPT's long description and of each translation of it;
  the words are within the limits above, name no price and hold no address but the listing's own;
  Claude's words say no step as the listing's work and name no other app, and each of ChatGPT's `capabilities` begins with what a guide does;
  a review has its five cases and its three, each naming tools the address has;
  every picture named is there;
  and the ZIP holds what the portable manifest names and nothing git does not track, the same bytes each time, each member's own header saying what the ZIP's directory says of it.
- The checks of words in that test, of what a description says, of a price and of a promise of work, are a net of known forms and not a proof.
  An offer in a form it has not met passes, and so does a sentence that says a thing of something else in words near a form.
  A true sentence it refuses is reworded, or the test is changed, with a row for the sentence.
  `SAYS`, of a description, holds what is taken: its form is added there. `PRICES` and `PROMISES` hold what is refused: the form that refuses it is narrowed, and its row goes into the table of what names no price or of what is no promise.
  Each of the three says so where it refuses.
  So a person reads a listing's words before they are submitted.
- `claude plugin validate listing/plugin --profile directory`, where Claude Code is installed: its own reading of the manifest and the files, and a part of what its directory checks; `claude plugin validate .` reads the marketplace.
  It passes a folder the portal refuses, the other format's connection in it, and measures no picture: after a change of files the portal is asked again.
- A directory's portal validates what it is given, and has the last word.
  What it refuses that this page does not know is added here and to the test.

## When it changes

- **Claude's words:** in its manifest, the plugin's page, the marketplace and the words of the portal's form, with the manifest's version raised.
  Its directory follows the repository; the words of a connection are typed again at the portal.
- **ChatGPT's words:** in `chatgpt/plugin.json`, with its version raised, and a new ZIP uploaded, which is reviewed.
  A version under review is not changed in its words: the next words are the next version.
  At version 1.0.0 its `description` does not say that the listing reaches no live board. From the next version on it says so as well, and the test asks it.
  Each of the four statements is said in a form the test knows; a true sentence it refuses is reworded, or its form is added to `SAYS` in the test with a row in its table. The test finds forms of words, so a person reads the words too.
- **What both say,** the name, the publisher, the links, the license, the keywords: in both manifests, which the test holds equal.
- **The skill:** once, in `plugin/skills/`, with both versions raised, since both carry it.
- **The pack's address, a tool's name, the first page's path:** both connections, the skill and the review's cases name them.
- **A file added or moved:** into the folder of the directory that takes it, and the test's list of that folder.
  The path `listing/plugin` stays: a submission names it.
- **What the console's skills say** changes nothing here: they are read through the connection as they stand.

## What is not here

Who submits and under which account, what a directory asks of that account, the recording and its address, and the token a directory gives to prove the address's host are the organization's own and stay out of this repository.
What the address itself answers, its tools, their annotations and the proof of its host, is the main repository's.
