# Decisions: the pack

How the console reads a pack: a project's and the organization's, a private one and how it is connected, its tables as data, and the command's own reads.
The skills themselves, the console's own, a job's by its kind and the notes on them with who keeps them, are in [skills.md](skills.md).
The `console` command and how a line printed to run is spelled are in [cli.md](cli.md), and a plugin's own skills in [plugins.md](plugins.md).
What a take, the rules and a desk say to an agent is in [agent-instructions.md](agent-instructions.md).
How these pages are kept is in [README.md](README.md).

## ADR-0028: The console reads a project's pack for the agent, a private one with a token it keeps sealed

The console reads a project's pack for whoever may see the project, at routes of its own that ask the SkillCDN deployment: an agent needs the console's token and nothing else, and a project has one pack, at the address it names or else the organization's.
A private pack is read with a SkillCDN token the console holds, a project's set by an owner or the workspace's set by an administrator: sealed with the deployment's secret, sent to the deployment alone and shown to nobody.
What a token reads is held for no one, so that the deployment's own check decides at every request; a read is logged with who read what, never with its content, and is no event of the board.
Why: a pack's content otherwise reaches an agent only through its own connection to the deployment, set up for every agent and, for a private pack, signed in as the person.
Rejected: the console as an MCP client of the deployment, a second client of a protocol made for models; handing the agent a credential of the deployment (ADR-0004); a token per person on the console, since the project is what the board shares; an event for every read, which fills the board with every page an agent turns.
Spec: [rest/pack.md](../specs/rest/pack.md), "`GET /api/v1/projects/<key>/skills`" and "`PUT /api/v1/projects/<key>/pack-token` and `DELETE .../pack-token`".

## ADR-0036, ADR-0046: A private pack is connected with a code a person approves, and the claim is a request of its own

The console connects a pack as the `skillcdn` command connects: it asks the deployment, as nobody, for a code and the page to approve it on, shows both to an owner of the project, or to an administrator for the workspace's token, and keeps the secret it claims with sealed.
The person approves on the deployment's own pages, signed in there, and the console claims the token and keeps it as ADR-0028 has it; a token made by hand is still pasted.
The claim is a request of its own, a change like any other; reading how a connection stands asks the deployment nothing and changes nothing.
Why: a token carried through a clipboard into a form is the step people stumble on; a session's cookie is sent on a navigation from anywhere, so a read that claims is a change a link followed elsewhere makes.
Rejected: connect pages of the console's own, since the approval is the deployment's, which knows who may open the repository; the secret kept in memory, since several replicas answer the polls; the claim kept on the read with the origin checked there, a change by another name;
the claim on a read made with a token and not on one made with a cookie, one route with two meanings and a read that still changes something.
Spec: [rest/pack.md](../specs/rest/pack.md), "`POST /api/v1/projects/<key>/pack-token/connect`, `GET .../pack-token/connect`, `POST .../pack-token/connect/claim` and `DELETE .../pack-token/connect`".

## ADR-0031: A pack is read as the `skillcdn` command reads one, from a directory too, and passed on as it is

A pack is opened for a request at its address through a port shaped like the `skillcdn` command's own, its reads answered in the shapes of `@skillcdn/core`: an address of a git host at the deployment through the published client, a `local` address from the directory `SKILLS_DIR` names, read as the indexer reads a commit and with the reader a deployment reads with.
The console's API passes a pack's answers on as they are, in an envelope of its own, and the command renders them with the functions a deployment's tools render with for a model.
The image carries the console's own skills as a `local` pack, an organization's mounted beside it, and a pack token never goes to a directory.
Why: shapes and words of the console's own imitate what the main repository publishes, and an organization in a closed network has no deployment to point the console at.
Rejected: the console's own shapes kept beside the published ones, two renderings to keep in step; a directory read only through a `skillcdn serve` sidecar, a second process for the smallest install; a directory watched for changes, where an index held for a short time serves; a directory for each project, since one laid out by owner and name holds any number of packs.
Spec: [rest/pack.md](../specs/rest/pack.md), "`GET /api/v1/projects/<key>/skills`"; [deploy/README.md](../../deploy/README.md), "Environment contract" and "An installation without internet".

## ADR-0113: The organization's pack is read where no project is named, by every member

The organization's pack, the one at the console's own address, has routes of its own beside a project's: the same reads, one for one, with the workspace's token where the pack is private.
Every member of the workspace reads it, a person and an agent account alike, whatever projects they are in: the standing the workspace's rules are read with.
The command reads it where no project is named, and says whose pack it is.
Why: the directories that name no project are the ones an agent starts in, a desk or a folder a repository is about to be made in, and the skill that sets a repository up and binds it is in the pack.
Rejected: the command picking a project the member is in, since which pack was read would depend on the order of a list; only those reading it who may see a project that reads it, a rule nobody can say in a sentence, kept as the way to narrow this; a setting per workspace for who reads it, a knob nobody asked for; the listing answered to anyone, a private pack's table of contents.
Spec: [rest/pack.md](../specs/rest/pack.md), "`GET /api/v1/workspace/skills`, `.../skills/one`, `.../skills/file`, `.../skills/browse`, `.../skills/find`, `.../skills/rows` and `.../skills/code`".

## ADR-0100: A pack's tables and code blocks are had as data through routes of the console's own

The tables and the fenced code blocks of a pack's documents are two more reads of the pack's port (ADR-0031), which the console answers at routes of its own for whoever may see the project, a plugin's pack at its own.
A document's outline names the console's routes, and the deployment's own address is never passed on.
The command takes them whole, the pages joined, and makes the CSV itself; a read that does not reach its end fails whole, since a CSV half written cannot be continued.
Why: a table a task needs whole must not pass through a model, which copies it out row by row, so a program takes it; whoever holds a console token alone reads nothing of a private pack at the deployment, and would read a public one past the console.
Rejected: passing the deployment's address on with a token to read it, since the pack's own token would leave the server; a CSV format on the console's route, a second body for the one consumer that holds the function already.
Spec: [rest/pack.md](../specs/rest/pack.md), "`GET /api/v1/projects/<key>/skills/rows?path=&heading=&cursor=&limit=` and `.../skills/code?path=&heading=&cursor=&limit=`"; [cli/skills.md](../specs/cli/skills.md), "Commands for skills".

## ADR-0118, ADR-0124: The command's reads of a pack are the `skillcdn` command's own, and a refused read ends as refused

The command prints a pack with the reads of `@skillcdn/cli`: it makes a pack of the console's answers and hands it to `readPack` with the reads named as the commands the pack is read with, a project's, the organization's or a plugin's.
So a read prints what the `skillcdn` command prints of the same pack, within what a host shows whole of one command's output, a longer skill in parts; a test reads one directory both ways and holds every read equal.
A read the pack refused ends the command as refused, in the pack's own words for one read and in the console's for a pack it could not read as a whole.
The shapes of the commands, the envelope of `--json`, the exit codes and the lines around a listing, which is made from the one answer the console has, stay the console's own, with a bound on the pages one command joins.
Why: an agent that learned one command meets another behaviour in the other, and a copy of that command's layer held equal by hand drifts; a host shows an agent only the head of a longer output.
Rejected: a long file's pages joined here, the dearer of two ways to read one pack; a route for a search without words to list a pack by, several requests for the answer one gives; bundling `@skillcdn/cli` into the package, a copy of the main repository's code (ADR-0001); the `skillcdn` command's exit codes, which mean nothing among those every other command here keeps.
Spec: [cli/skills.md](../specs/cli/skills.md), "Commands for skills"; [cli.md](../specs/cli.md), "Output and exit codes".

## ADR-0179, ADR-0197, ADR-0202: A read of a pack is asked for by the `skillcdn` command's own arguments, and the kinds are its read

What follows the flag that names a read is what the `skillcdn` command takes after its own word for that read: after `--search` every bare word is of the query, and a flag alone keeps a search to a folder.
A search prints what that command's prints, with nothing of the console's but the line that says the pack is the organization's (ADR-0113), and how a result matches is judged where the search runs, by no setting of the console.
The kinds of work (ADR-0176) are that command's read over the answer the console already has: the console hands the library its two lines to run, the search of a kind's folder and the load, and words nothing else.
In the console's other searches every bare word is of the search too, where the command has no word of its own.
One module imports the library that reads a pack, and only the commands that read one load it (ADR-0186).
Why: a search of two words read as one word in a folder nobody named finds nothing, and its reader concludes that the pack has no skill for the job; a library every command loads costs a report and a take what only a read of a pack needs.
Rejected: the examples quoted and the grammar left, since a line without quotes still asks another question than was typed; bounds for a model set at the console, which runs none; the kinds' line to search without its limit, by which a search prints more results than serve.
Spec: [cli/skills.md](../specs/cli/skills.md), "Commands for skills"; [cli/what-an-agent-is-told.md](../specs/cli/what-an-agent-is-told.md), "What an agent is told".
