# Decisions: the command and the REST API

The `console` command and the REST API behind it: why the console is no MCP server, how the command and the console go together by version, what holds the contract between them, the shape of the commands and of what they print, and a console of one's own served by the command.
How the command signs in, the logins it keeps and what a token may do are in [sign-in.md](sign-in.md); how the package is versioned and released in [repository.md](repository.md).
The command's reads of a pack are in [pack.md](pack.md), a plugin's own command in [plugins.md](plugins.md), a runner's update of its command in [runner.md](runner.md), and a desk's pages in [desks.md](desks.md).
How these pages are kept is in [README.md](README.md).

## ADR-0006: Agents work the board through the REST API and the `console` command, not an MCP server

The REST API is the one surface of the console: everything an agent does on the board is a route of it, and the pages, the command and a custom console are all its clients.
The package ships the `console` command as the agent's side: a thin client of the API with no logic of its own, learned from its help and the skills, which costs an agent nothing until it is used.
The console is not an MCP server, and waiting for a person's answer is a read the server holds for a bounded while.
A client without a shell would be served by the command over standard input and output, never by a second edge of the server.
Why: a tool's schema sits in an agent's context on every turn, so a tool surface costs more with every feature; a second edge describes every operation twice and drifts; and a server's tools cannot hand in a file from the agent's machine, be called from its hooks, or be what a person installs once where their agent runs.
Rejected: keeping both surfaces, two descriptions of every operation and a context cost that grows with the console; generating MCP tools from the command's table, an abstraction with no second use.
Spec: [agents.md](../architecture/agents.md), "How agents take part"; [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "Waiting for a decision".

## ADR-0025: The command names its version on every request, and the console holds it to the range it takes

The command names its version in the product token of its `user-agent`, and every answer of the API says the console's version and the range of commands it takes.
A command outside the range is refused and told the line that updates it where it is installed; a request that names no command is held to nothing.
An older runner still writes the record of the session it has open, and nothing else.
The rule, the floors and the parsing are one module, `compat`, which both sides read; ADR-0038 says the rule, and a policy may narrow it, never widen it.
The API stays at `/api/v1`: the package's version says what goes together, not a number in the path.
Why: nothing else tells a command that it no longer goes with its console, and no request is added.
What an agent did while its runner waited for its update belongs on the record; who may write it is decided as ever, the range guarding nothing.
Rejected: a floor with no common rule, which drifts from the contract; asking the registry for the latest version, which the console may not take; a version per route, since nothing says which a command uses; a policy that widens the rule.
Rejected for the record: a file on the runner's machine, sent by the runner started next, which leaves an agent's transcript on a disk and is lost with it.
Spec: [rest.md](../specs/rest.md), "Conventions"; [versions.md](../specs/versions.md), "What every answer says".

## ADR-0038: A command and a console of lines next to each other go together, and a floor moves at a line's first release

From 0.9.0 the common rule is two lines: a command and a console go together where their lines, SkillCDN's (ADR-0034), are the same or next to each other within one major, whatever the patch.
Neither takes anything before 0.9.0, and a version before it goes by its line alone, as it did.
Each side names the oldest version of the other it works with (`CLIENT_POLICY`, `CONSOLE_AT_LEAST`) and judges the other on every request: the console refuses a command below its floor or outside those lines (ADR-0025), and the command a console below its own.
A floor stays through the patches of a line and moves at a line's first release: with the rule, to the first version of the line before, and no mark; further, to a release of the line before, under an entry that begins `Breaking:`; sooner only with a mend that cannot wait (ADR-0339).
`pnpm check` holds each floor to the rule (ADR-0341).
Why: a console and the commands on its machines never move in one moment, so a console that refuses the line before makes every move of a line a sitting at every machine, and the way back another;
most releases change nothing the command reads or sends.
Rejected: the line alone, which held through alpha; every older command taken, which keeps what was taken away for ever; a number of patches of grace, wrong on exactly the release that breaks; features negotiated per request, too much for one command; a command that reads a missing field as nothing, which hides the break.
Spec: [versions.md](../specs/versions.md), "The line and the floors".

## ADR-0043, ADR-0130: The REST contract is held to the snapshot of the last release

The contract between the command and the console is every REST schema of the package, written as JSON Schema into a tracked, generated snapshot with the floors it was taken at (ADR-0038).
The step that versions a release takes it, so what a patch added is held from that release on.
`pnpm check` compares the schemas as built with it and fails on what breaks either way: what a command of before could no longer read or send, and what a console of before answers that this command no longer reads.
A field more passes; a word, a `null`, a wider bound or a key of a strict object that a request gains fails, since a console of before refuses it, unless `scripts/rest-gains.json` says who sends it and to which console.
What breaks is named with its changeset (ADR-0342), and from 0.9.0 on nobody takes the snapshot by hand.
What the check does not catch stays the author's care: a route or a field the command relies on, a rule a schema checks by a function, a change of meaning behind an unchanged shape.
Why: nothing else holds the contract, so a break nobody saw ships as a patch and fails an agent's command after the deploy, on an answer it can report and cannot mend; and a command meets older consoles as a matter of course.
Rejected: comparing TypeScript types, since what passes is JSON and the schemas are what both sides parse; a snapshot of example answers, one shape where a schema shows every one; failing on every change, additions included, which would be noise; a mark of the version each field came with, since the floors say the versions.
Spec: [versions.md](../specs/versions.md), "The contract, held to a snapshot".

## ADR-0340: The names a release keeps are recorded a line each, and a test holds each record to the code

What a program, an agent account, a plugin and an operator go by is written down in `surface/` of the workspace that declares it, one name a line: the command's words, forms, options and exit codes, the keys of what `--json` prints where the command composes it, the variables it reads, an account's settings and the keys of `runner.json`, with the modules and the skills,
the manifest, the capabilities, the parts, `ctx`, the bridge with its messages and the refusals of a plugin, the names `/api` and `/plugin` export, the routes with what each reads of its query and of a form and what its stream tells, the refusals each with its status,
and the roles, exit codes, variables with their defaults and least settings of the image; beside a key, the kind of its value, the words it takes and its bounds.
A test prints each record from what the code declares, a schema, the dispatch, the usage lines of the help, a registry, the router, and fails on a difference; a plain run writes nothing, and `pnpm surface:write` writes the records again.
A test holds each form's options to its own usage line, and the compiler each composed answer to one table of keys; a route reads the query and the form, and tells the events, it declared where it is registered, and a refusal's status is its code's.
Why: the REST snapshot (ADR-0043) holds what passes over the API and nothing else, so a command renamed, an option dropped or a variable no longer read failed no test; a record makes it a line of a diff, beside the changelog entry it asks for.
Rejected: one table of options the parser reads, since each command parsing its own is what refuses another's option (ADR-0167); records under `docs/`, which a pack serves as pages; failing on every line gone, since a line's first release takes some away: what was released is the baseline, and a line gone from it needs a mark (ADR-0342); recording what a name means, which its tests say.
Spec: [stability.md](../specs/stability.md), "How it is held".

## ADR-0167: The commands are one table, their help is in layers within bounds, and a mistake gets a sentence

The commands are one table, each with a page, and `console help` says who acts, where and in which project, then names every one of them: those most work is done with as typed, the rest by name; a test holds both.
A word in the plural lists, the same word in the singular reads one, and a word after it is a form: what does something to a thing, or makes one, is added as a form of that thing.
The words at the top that name no thing are a closed list, those of a run, of signing in, of what one is told and of a machine, and a new one is a decision of its own.
The help is in layers, the map, a command's page and a form's page, each within a bound in bytes a test holds (`HELP_BOUNDS`); a page that is clear only with more has a bound of its own by name, since a page that is short and unclear is opened and then guessed at.
A page says what running the command does not show, and no refusal: a refusal is said when it comes, with the way on under it, and a test holds every code to one or to a list of those that need none.
A command that was not understood is answered with a sentence and what to type, the line or the command's forms, never with a page, and what a command prints to be run next is a whole line.
Why: its readers are mostly agents, for whom every byte printed is context spent, and without a shape nothing says where the next command goes or what the help may cost.
A map of names alone has its reader open a page for each, and a page of help read for a refusal that never comes is most of what the page costs.
A command's page carries its forms' lines, since whoever opened one went on to a form's page for its flags.
Rejected: a thing for the words of a run (`run report`), which agents type most and every skill names; the page named after a mistake, one more request for what fits under the sentence, and the whole page there, whose reader asked for something else; one table of options for the parser, since each command parsing its own is what refuses another's option.
Spec: [cli.md](../specs/cli.md), "The commands" and "Output and exit codes".

## ADR-0218: A command answers with what its caller did not have, and says what it leaves out

A command that writes prints what its caller did not have, what the console decided and where the thing written stands now, and never a body or a comment's words again; `--json` stays the console's own answer, whole.
A command that reads prints as much as its question needs, and where it leaves something out, it says how much and the one line that prints it: a messenger's place is the latest few messages, a long one cut; a task is where it stands, its body, what waits on it and the newest comments that fit.
A thing is called what its readers call it, a run by its task's number, and by an id only where nothing shorter names it.
A refusal names what there is to choose from: the projects, or the tasks whose runs are open.
A task can be read in brief, where it stands alone, within a bound a test holds (`TASK_BRIEF_AT_MOST`): what is past it is cut and counted, never the bound raised.
Words the check at the messenger refused (ADR-0192) are kept by the command on the machine, beside the logins it keeps and never in the desk or a log, and sent by the line the refusal prints, under the same check taken again.
Why: whoever reads the command's words is mostly an agent, which pays for every character again with every turn; answers that print everything back teach agents to cut every answer by position, which loses the rules after a take and what a refusal is there to show.
A request costs an account that runs all day as much as some seven thousand printed characters, so an answer that is cut and asked for again is the dearest one.
A task is mostly read again, for what was said since, and an id is looked up before it is typed.
Rejected: a flag that makes a write quiet, since the answer every session meets is the one without a flag; a filter of the command's own, a cut by position still; the refused words kept in the desk, which is pushed to a git host;
printing nothing after a write, where the next step needs the number, the state the console chose or a page's address.
Spec: [cli/tasks-and-goals.md](../specs/cli/tasks-and-goals.md), "Commands for work, tasks and goals"; [cli/agent-signals.md](../specs/cli/agent-signals.md), "Commands for an agent account's signals and messages"; [packages/console/AGENTS.md](../../packages/console/AGENTS.md), "Rules".

## ADR-0415: A command on a run names the run by its task, and never falls to another run

`--task <number>` says which run a command means, with one meaning on every command that takes it: the asker's open run on that task, begun with this token.
On a plugin's command it is the run on that task of the plugin's board project, whose runs alone the console takes for it, wherever the command is typed.
With neither `--task` nor `--run`, a command means the one open run there is, and none where there are several.
A take prints its commands with the task's number, whether or not another run is open; a run is named by its id, `--run`, only where two are open on one task, or for one begun elsewhere.
Where the latest run on that task is over, the refusal says so and how it ended, and points to no other run.
Why: the number is what the session was given, what the pages show and what a person says, and an id is looked up before it is typed.
A command is said again where its answer was lost, and by then its run may be over: without a name it goes to whatever other run is open, and ends or reports on somebody else's work in silence.
Rejected: ids made shorter, which are still looked up; the latest run where several are open, a guess that ends the wrong one; the task named only where several runs are open, since the second of them may begin after the lines were printed; a word for the run kept in the folder, where two sessions share one.
Spec: [cli/runs-and-decisions.md](../specs/cli/runs-and-decisions.md), "The run a command means"; [cli/plugins.md](../specs/cli/plugins.md), "Commands for plugins".

## ADR-0416: The command prints a moment as the day and the minute of the workspace's clock

A moment stands on most lines the command prints, as `10-18 15:04`: the workspace's zone (ADR-0035), the year before it where it is another, the offset after it where the machine's own clock says another hour.
What a session passes on to a person elsewhere, when a code or an invitation ends, always has its offset.
What is late, and a day typed as `today` or `+7`, is counted by the same clock.
`--json` has every instant whole.
Why: an instant with its seconds and its offset is twenty-five characters, read again with every request of the conversation, and a session compares it with a clock that says the hour alone.
A clock of the machine's would put a day beside the one the pages show.
Rejected: how long ago it was, which is wrong once the line is read again an hour later; the offset on every line, which says nothing where both clocks agree.
Spec: [cli/signing-in.md](../specs/cli/signing-in.md).

## ADR-0194: A member is named by login, by `@handle` or by the handle alone wherever the command takes one

Wherever a command names a member or an agent account it takes one set of forms: a login, `@handle`, or the handle alone.
A sign-in's account, a person not signed in yet and one a plugin's command names (ADR-0185) go by login alone.
A bare word is read as its place always read one, a login first where a member is named and a handle first in an agent command, and the other way only where that names nobody; the `@` is a handle and never a login.
The command resolves the word with reads the console already answers, under the policy of who may see whom (ADR-0035).
It never guesses: a name is exact, and a word that names nobody is answered with the forms and the names near it from the asker's own listing.
Why: the pages call an agent account by its handle and a person by their login, and whoever types what they read there is otherwise refused in one place or the other; a line that worked must not change whom it names, and a refusal must not say who is in to someone who may not see them.
Rejected: a handle first everywhere, or a login first in an agent command, which passes a line that worked to another member; refusing a bare word that is one member's login and another's handle, since that login's member could then be named by nothing; the console resolving a login in the routes by handle, which an older console does not answer.
Spec: [cli.md](../specs/cli.md), "The commands".

## ADR-0186: A line printed to run is spelled by the `skillcdn` command's rule, from its entry point for a line

A line the command prints to be run is spelled by the `skillcdn` command's own rule (ADR-0179), taken from that package's entry point for the line, which one module of the command imports (`cli/line.ts`).
The library that reads a pack is loaded by the commands that read one and by nothing else: no command loads it to spell a word, and a test that reads the sources holds both.
Where a word has no spelling every shell takes, no line is printed and the `skillcdn` command's sentence stands in its place; a sentence stays the console's only where the line is not of a pack's read.
It goes where its command went: one function (`cli/to-run.ts`) adds the console, the account and the project at hand, each only where a command typed here without it would go elsewhere, and a test that reads the sources refuses a command printed without it.
A line for somebody else's machine, as one on a page of the console is, names the console every time and no account; a refusal made at the console carries no command, since what one needs is known on the machine alone.
Why: a take that names its project otherwise loads the whole library, the reads of a pack and what they depend on, to spell one word, and an agent account in its desk names it at every take; and two wordings of one thing is how two commands come to differ.
A line written by hand left a flag out, and run as printed it signed in at another console, bound a folder to that one's project, or made an account there.
Rejected: keeping the console's own sentences beside the exported ones; importing the entry point wherever a line is made, since one module keeps the rule in one place and the test reads one import;
every flag as it was typed on every line, since agents pay for each word they read; the flags handed from function to function, which is where they were left out.
Spec: [packages/console/AGENTS.md](../../packages/console/AGENTS.md), "Rules"; [cli/skills.md](../specs/cli/skills.md), "Commands for skills".

## ADR-0014, ADR-0083: A person's own console is served from their machine by the command, with the token it keeps

A person's own console is a build served on the loopback by `console serve`, which carries everything under `/api/` to the organization's console with the token the command keeps: the page and the API share one origin, the token never reaches the page, and the organization's console allows no other origin.
The command answers the loopback alone and refuses a request another site's page made, but for a plugin frame's public files, carried for any page with no token.
Nothing that names the page or a session travels on but the origin of a referrer on this machine, which tells the console which page may embed the frame (ADR-0054).
The API says with what a request acts, so that such a console offers what a token may do and no more (ADR-0021).
The serving of a build is the package's, one policy for the image's default UI and a person's build.
Why: a person's console then needs nothing of the organization's deployment, and what they build runs on their machine with their standing and no more.
Rejected: a build the person uploads, served under the console's origin, where their code would run with the session of whoever opens it; the page talking to the console from its own origin with the token in the browser, with every person's origin allowed; the command serving a plugin's frame itself, a second copy of its document and policy to keep alike.
Spec: [cli/serve-and-desk.md](../specs/cli/serve-and-desk.md), "A console of one's own"; [package.md](../architecture/package.md), "The package and custom consoles".
