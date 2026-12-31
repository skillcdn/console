# Spec: the REST API of the board

- Status: **In force.**
  Version 1 serves the default UI, the `console` command ([cli.md](cli.md)), and a custom console built from `@skillcdn/console`.
  From 0.9.0 a release keeps it ([stability.md](stability.md#the-rest-api)): what is added stays an addition, and what goes is announced a line ahead in the package's changelog.
- The schemas live in `packages/console` (`@skillcdn/console/api`); the handlers in `apps/console/src/http/rest.ts`.
  The integration tests parse every answer with the package's schemas, which is what the pages and the command parse with.

The API is the board as its members see it: the people, the projects, and in each project the tasks, the runs, the decisions, the documents, and everything that happened.
It is the one surface of the console ([ADR-0006](../adr/cli.md)): the pages, the command and a custom console are all its clients.
Every route but `GET /api/v1/me` is for whoever is signed in, or for whoever presents a token a person made; nobody is answered with a refusal, never with less.
The workspace is implied: a deployment is one, or serves each at a host of its own, and no path names it ([ADR-0361](../adr/workspaces.md)).
The board is a project's ([ADR-0008](../adr/workspace.md)): what belongs to one is under `/api/v1/projects/<key>`, and a project the asker may not see is not found, whatever is asked under it.

## The pages

The routes are a page a resource, under [`rest/`](rest/).
Read the conventions below, then the page of the resource at hand.

| Page | What it answers |
|---|---|
| [The workspace](rest/workspace.md) | `/workspace`: the language, the week, the time zone, who sees whom, the services, the pack's keeper; what it holds against what it may (`/workspace/usage`); the directory who is in is read from (`/workspace/directory`), `/categories`, `/pictures` |
| [Erasing a member](rest/erasing-a-member.md) | A member who is out erased for good (`/people/<id>/erase`): what goes, what stays under `removed member`, who may, the feed and the transcript, what a plugin is told; and what is kept of someone outside the workspace removed by their account at a messenger (`/outsiders/erase`) |
| [People and teams](rest/people-and-teams.md) | Who is asking and what they may do (`/me`); a member found, their role, title, manager and email, deactivating (`/people`); a login let in (`/listings`); what a member works on (`/people/<id>/work`); `/teams` |
| [Signing in, tokens and sessions](rest/tokens-and-sessions.md) | Connecting an agent with a code (`/connect`); tokens and their expiry (`/tokens`, `/me/token`); sessions with their browser and place (`/sessions`) |
| [A project](rest/projects.md) | `/projects`: making one, its visibility, skills address and settings, archiving, `/glance`, `/icon`, its members and their roles (`/members`) |
| [Tasks and goals](rest/tasks-and-goals.md) | The work across projects (`/work`); a project's tasks with their filters, `/follow`, `/archive`, `/comments` and the `/verdict` of a review; `/goals` |
| [Runs and their files](rest/runs-and-files.md) | Taking a task (`/runs`), its reports, links and files handed in, how a file is sent, shown and bounded, ending a run |
| [Decisions](rest/decisions.md) | Asking one with options, files and deciders, waiting for the answer (`?wait=`), who may answer, addressing it anew, its outcome |
| [Events and notifications](rest/events-and-notifications.md) | The feeds, read by number (`/events`), and the one stream that names what changed (`/changes`); a member's notifications and what they chose to be told of (`/notifications`) |
| [Notices of the console's own](rest/notices.md) | What broke or is about to end for the asker, an agent account, a sign-in, a messenger, a plugin, and stands on their front page until it is mended (`/notices`): each kind, for whom it stands and when, and how it is told |
| [Documents and rules](rest/documents-and-rules.md) | A project's pages, their versions, search and files (`/docs`); the rules agents are given (`/rules`) |
| [The pack of skills](rest/pack.md) | What a pack holds, read through the console (`/skills`: a skill, a file, a search, tables as data); the token of a private one (`/pack-token`); the notes on it |
| [Agent accounts](rest/agent-accounts.md) | `/agents`: making an account, its avatar, hours, accounts elsewhere and supervisors, where it is signed in; its invitation and `/setup/<code>`; `/me/manager` |
| [An agent account's secrets](rest/agent-secrets.md) | The secret store: an account's own secrets, what a supervisor puts in, what a member offers (`/secret-offers`), the sign-ins a supervisor approves (`/secret-approvals`), a secret in what an agent writes (`secret.in_words`, `console-secret`, `/words`) |
| [An agent account's runner and its signals](rest/agent-runner.md) | The heartbeat (`/agents/me/runner`), how an agent stands, `/signals` (tell, stop, restart, set), `/wakes`, `/reset`, `/writers`, `/listens`, `/settings` (how an account runs), `/hosting` and `/product-sign-ins` (an account at the console) |
| [An agent account's sessions and transcript](rest/agent-transcript.md) | `/sessions` of a runner, reporting their events, who reads a transcript and how far back, sealing, the turns with their tokens (`/turns`) |
| [The refusals](rest/refusals.md) | Every status and `code` and when: `request.invalid`, `auth.*`, `project.*`, `task.*`, `decision.*`, `run.*`, `client.outdated`. An agent account's codes are at its routes, a plugin's in [plugins/security-and-limits.md](plugins/security-and-limits.md) |

## Conventions

- Base path `/api/v1`; UTF-8 JSON.
  Absent values are `null`, never missing keys.
  Instants are ISO 8601 strings.
- Every answer is `cache-control: no-store`: it is one person's, or it changes.
- A request that changes something (`POST`, `PATCH`, `DELETE`) on a session must carry the session cookie **and** come from the console's own pages: the browser's `origin` header must be `PUBLIC_URL`.
  The cookie is `SameSite=Lax`, so another site's request does not carry it in the first place; the origin is the second fence.
- A request on a session may name whom it is made for by their id, `console-person: <id>`, as the client of the console's own pages does with every request but the one that asks who is signed in ([ADR-0334](../adr/sign-in.md)).
  The two streams of events, and what a browser opens by its address, a picture or a file, carry no header of a page's and name nobody.
  Where the session is another person's by now, since a browser holds one for all of its windows, nothing is answered or done: `401`, `auth.another_person`.
  Without the header a request is whoever's the session is; beside a token it is not looked at.
- A token ([`POST /api/v1/tokens`](rest/tokens-and-sessions.md#get-apiv1tokens-and-post-apiv1tokens)) is presented as `Authorization: Bearer <secret>` on any route, by an agent, a script or a console of a person's own.
  It is then the credential: a cookie beside it is not looked at, and no origin is needed, since nothing attaches a token but whoever holds it.
  A token that is nothing is refused, whatever cookie travels with it.
  What a token does is attributed to its person, and the event names the agent: the token's name, or what the agent called itself on its run.
- The command signed in as the account itself ([ADR-0084](../adr/agent-accounts.md)) holds a session of its own in place of a token, and presents its secret (`cns_a_...`) the same way, as `Authorization: Bearer <secret>`.
  It is the account: what is done with it names no agent beside the member, since the member did it.
  Presented as a token is, it is held to what a token may ask, and whatever is said of a token's request holds for it, but for what is an agent account's own, the routes under `/api/v1/agents/me`:
  they take the command's session as they take a browser's, and the runner's among them take nothing else.
  Where a rule names "a session" and no kind of one, it means a browser's.
  Each kind is read only where it is presented: a command's secret in a cookie is nobody, and so is a browser's token in the header.
- A token configures as its person does ([ADR-0021](../adr/sign-in.md)):
  every request a session may make, a token may make, within the same roles, except the tokens themselves, the sessions, a member's own and an agent account's, the approval of a connection and the grant of the Workspace's directory ([ADR-0242](../adr/workspace.md)),
  which stay a person's own doing, signed in on the console's own pages (`auth.session_required`); the one thing a token does about the tokens is give itself up (`DELETE /api/v1/me/token`).
  A token an agent account made is refused what is the account's own as well, the routes under `/api/v1/agents/me`: its secret store (`secret.own_session`), and its runner's routes, its record of signals and what it says for itself (`agent.own_command`).
- What an agent writes, on any route that changes something, is looked through for a secret, and refused with `409 secret.in_words` where it holds one; `console-secret: <name>, ...` names what one request may hold ([A secret in what an agent writes](rest/agent-secrets.md#a-secret-in-what-an-agent-writes), [ADR-0398](../adr/agent-secrets.md)).
- An agent connects without anyone copying a token ([ADR-0011](../adr/sign-in.md)): [`POST /api/v1/connect`](rest/tokens-and-sessions.md#connecting-an-agent) is nobody's, the approval is a person's own doing on the console's own pages, and the claim is the command's, with the secret it was given.
- The command names its version on every request, as the product token of its `user-agent` (`skillcdn-console/0.1.18 (cli; node 24.11.0; linux)`), and every answer under `/api` says the console's version (`console-version`) and the range of command versions it takes (`console-client-range`, as npm spells one:
  `>=0.1.18 <0.2.0`) ([ADR-0025](../adr/cli.md)).
  The version the console says is the package's, read from its manifest when the process starts.
  From 0.9.0 the range is the console's line and the lines next to it, within its major and never before 0.9.0, from the floor the console names:
  the oldest command whose requests and answers still fit it, which moves only at a line's first release ([ADR-0038](../adr/cli.md), [versions.md](versions.md#the-line-and-the-floors)).
  A command outside the range is refused with `426` before anything else is asked of its request, `client.outdated` or `client.too_new`, the message naming both versions and the range.
  Of a command older than the range one thing is taken: the record of a session its runner has open, the four requests to `/api/v1/agents/me/sessions/<id>` its runner makes ([rest/agent-transcript.md](rest/agent-transcript.md)).
  The command holds the console to a floor of its own the same way, and refuses a console below it itself, as `console.outdated`, in this same form.
  A request that names no command, a browser's, a script's, is held to nothing.
- Where the deployment bounds how much of a process a workspace takes ([ADR-0366](../adr/workspaces.md)), any request may be answered `429` with `request.limited`, before anything is done for it, and `retry-after`: the seconds, 1 to 3600, until one like it is let in.
  Asked sooner it is refused again; asked then, it is the request it was, since nothing of it was done.
  A read costs one point, a write five and the few heavy routes twenty, of what [the deployment sets](../../deploy/README.md#how-much-of-a-process-a-workspace-may-take).
- Request bodies are JSON, at most 256 KiB, and parsed once with the package's input schema.
  Text is trimmed where it is a line, bounded everywhere (`MAX_TITLE_LENGTH` and the rest of `@skillcdn/console/api`), and refused where it holds a character the console takes in no text ([ADR-0358](../adr/documents-and-files.md)):
  a control character, half of a character, or one that is not shown, a space of no width, a mark of direction or a tag among them.
  Not shown and taken all the same are one variation selector directly after what Unicode gives it a meaning for (U+FE0E and U+FE0F after an emoji or a pictograph held for one, and after a digit, `#` or `*` where the keycap U+20E3 follows; U+FE00 to U+FE02 and U+E0100 to U+E011F, those that name a form of one, after a Han ideograph; Mongolian's own after its letters;
  U+FE00 and those after it where Unicode's StandardizedVariants names a form with one: a sign of mathematics, zero, a script capital, a comma and its like in Chinese and Japanese, a letter of Myanmar or Phags-pa, a hieroglyph),
  the tags of a region's flag (a black flag, three to six letters or digits, and the tag that ends them), one soft hyphen directly after a character one sees, and the fillers of Hangul.
  Words, a line of them (a title, a name, a label) as well as a text, take U+200B, U+200C, U+200D and U+180E where a language is written with one:
  either directly after a virama on a letter of its script, and U+200D directly before one (Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam, Sinhala);
  U+200C directly beside a letter of a script whose letters join (Arabic, which Persian and Urdu are written in, Syriac, N'Ko, Mongolian, Mandaic, Adlam, Hanifi Rohingya), so that a word of English, a number, or words in quotes, in brackets or in code take their Persian ending;
  U+200D directly after such a letter where no letter or digit follows, as the heh of a year has it;
  U+200B directly beside a character of a script that writes no space between words (Thai, Lao, Khmer, Myanmar, Javanese, Balinese and those of the Tai languages), whatever is on its other side: the space bar of a keyboard of Khmer writes it;
  U+180E between two letters of Mongolian; and U+200C or U+200D beside a sign of Khmer for the register of a letter.
  Of several of the first three in a run in such a place one is kept, and the rest go, as the space around a line does; in a run no language has, each is refused.
  At an end of a line that is trimmed U+200B goes with the space.
  A handle, a key, an address, a path, a file's name and what a program calls itself take none of the four.
  A text somebody reads, a body, a comment, a note, a report or a signal, takes line breaks and tabs too, and U+200D where it joins two emoji into one; a line takes none of these.
  What was kept before a rule is answered as it stands.
  Links are `https` URLs only, and hold no character that is not shown, one a word or an emoji is spelled with neither: a browser writes those in percents, and such a link is taken.
  What comes from elsewhere, where nobody is there to write it again, is cleaned of the characters that hide and never refused for one: what a messenger brings an agent account, a member's name as an identity provider has it, and what a pack calls itself and its skills.
- A text said to be Markdown is answered as it was written, and the pages draw it as elements, never as HTML.
  What Markdown leaves out of what it draws they draw as it was written, as plain text where it stands ([ADR-0359](../adr/documents-and-files.md)):
  a definition nothing uses, or whose label is several words no link shows; a footnote nothing refers to; a link or a picture with nothing seen in it;
  the words behind the language of a block of code, above the block; the cells of a row past the columns of its table, where they hold anything, in the last of them; and a character the console takes in no text, written by its number or its name (`&#x200B;`, `&zwj;`).
  A link says its title where the pointer rests on it, and its address where the page does not open that.
  A picture says all there is to say of it there, each once: its words where it is seen, its title and the title of the link it is in, then its own address where it is not seen and that of the link where the page does not open it, since a browser says the title nearest to the pointer and never a picture's words.
  A picture without words that cannot be had stands as it was written.
  Where a word of a text is still on the page nowhere, where a link within a picture's words leads say, or where what is said over a link or a picture is cut, past a thousand characters, a line under the text says so and shows the source once pressed;
  it says nothing of what a page may leave out: the address of a link or a picture that shows, a block of code's language, a label of one word, the number of an item, and marks of punctuation.
  A text stands as its source where drawing it would take longer than about a second, told by what is done over it and not by the clock, so that it is the same on every machine; where quotes, lists or marked words nest deeper than a hundred; and where it cannot be read as Markdown at all.
- Errors have `{ "error": { "code": "...", "message": "..." } }`.
  Every code and when it is answered is under [The refusals](rest/refusals.md), or beside its route where one subject alone answers it: an agent account with its runner, secrets and sessions, a team, a member's address and manager, the workspace's settings, a note on the pack.
  The code is stable; the message is in English, for whoever reads the API by hand or through the command.
  A text refused for a character says which and where, in the message (`body: holds a character that does not show, U+200B, at character 4 of line 2`) and as `character` beside it, `{ "codePoint": "U+200B", "line": 2, "at": 4, "field": "body" }`:
  the line and the character of it counted from one, each character once as a reader counts it and one that is taken and not shown not at all, in what was sent and with the space before it, though that is trimmed;
  and the field by its path (`options.1.label`), `file.name` for the name of a file.
  A call into a plugin that was ended with it says why as `ended` ([The host](plugins/host-and-lifecycle.md)).
  The pages never show the message: they say the `character`, the `ended` and who is `waiting` in their reader's language, and the field where the pack has a word for it, and read any other failure's code in the language pack, `errors`.
  A test holds every code the server can answer to having words in every pack, so that a person meets a failure in their own language ([ADR-0012](../adr/pages.md)).
- The plugins' routes, under `/api/v1/plugins`, are in [plugins.md](plugins.md) with their refusals; every event carries `plugin`, the key of the plugin that caused it, or `null` for the console's own doing.
- What belongs to a project is under `/api/v1/projects/<key>`, for whoever may see the project; what changes it needs a member (with a session from the console's own pages, or a token), what configures it an owner, the same way.
