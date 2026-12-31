# Decisions: an agent account's secrets

An agent account's secret store, an offer of a secret, the page a person puts one in at and how a secret changes hands.
The relay that types a secret into a page and keeps it at the host it belongs to is in [agent-browser.md](agent-browser.md); the account, its desk and its machine are in [agent-accounts.md](agent-accounts.md), what it is told in every session in [agent-instructions.md](agent-instructions.md), and a plugin's secrets in [plugin-outbound.md](plugin-outbound.md).
How these pages are kept is in [README.md](README.md).

## ADR-0087, ADR-0196: An agent account keeps its secrets in a store of its own that only it reads

The console keeps a store of named values for each agent account, each sealed for its account and its name, and sends none anywhere itself.
The account alone reads a value, on a session of its own and never with a token it made; a supervisor seeds one write-only and removes one, and the console wakes the account at once for either, never with the value.
Every access is on the account's record, which its supervisors read.
The runner hands a session the secrets the account's settings name (ADR-0385) and takes them back at its end, and a lost machine is recovered by signing in again.
Agents share a machine by OS accounts, and whether one administers it is for whoever prepares it to say.
Why: a secret kept on the agent's machine is lost with it or printed by a tool, and a key a manager holds is one to rotate when they leave and to answer for.
Rejected: a password manager of the agent's own, lost with the machine; secrets as files of the desk, which a tool prints and a push publishes; a supervisor reading a secret, which no record makes safe; a seeded secret told in the next briefing, a day's wait for what the account may wait for now;
a notice of a seeded secret as a kind the account may turn off, since how it is set up is not its own to stop hearing of; nothing said of a removal, which the account then learns from work that fails, with no word of whose decision it was.
Spec: [rest/agent-secrets.md](../specs/rest/agent-secrets.md), "The secret store: `/api/v1/agents/me/secrets` and `/api/v1/agents/<handle>/secrets`"; [runner/settings.md](../specs/runner/settings.md), "An agent account's settings"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0169: A member offers an agent account a secret, and the account takes it or leaves it

Any member who may see an agent account offers it a secret.
An offer is kept apart from the store, sealed for that account and that offer and bounded, and no route answers its value to anybody.
The account alone takes it into its store, under the name offered or another, and over a secret it keeps only where it says so itself, or leaves it; the offerer takes nothing back.
The console wakes the account at once, never with the value; what an account does with an offer, which is no asking to change how it is set up (ADR-0158), is said by that wake and in no text every session reads (ADR-0174).
What became of an offer stays on the account's record, whole for its supervisors, and for any other member the offers they made.
Why: whoever gives an agent account work is often no supervisor of it, and could only paste the value where a board or a channel reads it, hand it to a supervisor and wait, or leave the work undone.
Rejected: any member writing into the store, which replaces a credential the account works with at the word of someone who answers for none of its work; a supervisor approving each offer, blind, since none reads the value; the value in the wake, which supervisors read and a transcript keeps.
Spec: [rest/agent-secrets.md](../specs/rest/agent-secrets.md), "The secret store: `/api/v1/agents/me/secrets` and `/api/v1/agents/<handle>/secrets`"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0184: What a person must do has a page, which guidance names, and a secret is put in there

What a person must do in the console has a page, and whatever tells a person to do it, a skill, a task the console writes, a guide, a page's own words, names the page by its address, with at most the command after it.
The command is the way of developers, of automation and of agents; an act only a person may do ships with its page, or is not asked of a person yet.
A secret is put in at one address, the account's settings page, where a supervisor seeds it and whoever does not supervise the account is shown the way to offer one: an agent hands that address to whoever has the secret.
A value is typed there unseen or is the text of a file chosen there, read in the browser and sent as the value, never as a file.
Why: many who use a console are no developers and have no terminal, and the first thing a command handed to them costs is its install.
Rejected: the file sent to the console as a file, which puts a secret where files are kept, bounded and logged; a box of several lines to paste into, where the value stands in the clear; the command taken out of the guidance, since whoever sits at a terminal uses it.
Spec: [operating-model.md](../architecture/operating-model.md), "The operating model"; [rest/agent-secrets.md](../specs/rest/agent-secrets.md), "The secret store: `/api/v1/agents/me/secrets` and `/api/v1/agents/<handle>/secrets`".

## ADR-0198: A lasting secret changes hands by a page or an offer, a passing value as its person chose

A secret that lasts is kept in the account's store, or where a command-line tool keeps its own sign-in, and in no file, message, task or desk; a value used once or soon changed, a code or a temporary password, goes the way its person chose, a chat among them, which the agent does not refuse and, where its store keeps the value, names as it sends (ADR-0398).
The desk's `AGENTS.md` names the two ways a lasting secret changes hands: from a person at the account's settings page, whose address the agent sends whole with the name to use and no command (ADR-0184); to another agent account by an offer (ADR-0169), never in a message.
A tool that signs in as the account comes before a token, and a token the account makes is one for a service, not one for each task.
Why: an agent that finds no way where it looks says there is none, or hands a person a command; a rule that holds a code as it holds a key makes work wait for a store nobody needs; a token cut to each task reaches less far than the sign-in the account holds, and each is one more to keep, rotate and end.
Rejected: a rule by kind of value in more words, which is not read, where the agent can judge; the two ways said in the task and the skill alone, which no session reads at the moment it asks.
Spec: [runner/the-desk.md](../specs/runner/the-desk.md), "The desk"; [running-an-agent](../../skills/running-an-agent/SKILL.md), "How the person is involved".

## ADR-0398: What an agent writes is looked through for a secret before it leaves, and nothing in it is guessed

What an agent account writes, on the board, to a member, to a plugin or at a messenger, the console looks through once for the values of that account's store and for what is a credential by its form alone; what a person's agent writes, for such forms alone; what a person writes on the pages, for nothing.
Of a store only what hardly a sentence holds by chance is looked for, by how a value is mixed: one that could be a word, a name, a host, a path or a short id is missed rather than held.
Words with a secret in them are not taken, and the refusal names the secret and never shows it.
Where members alone read, the board or a direct conversation with one, the account sends them again with the secret named (`--secret`), for whoever asked for it there (ADR-0198), and that is on its record; where anybody else may read, nothing lets them through.
The API looks in one place, before a route does anything, so a new route is looked through unless it is named with why not; the command asks the console before it sends to a messenger itself.
Why: a secret said cannot be taken back, and a sentence on it in every session costs all and is forgotten.
Rejected: a list of words, a weighing of letters or a model, which hold up plain words, a turn each; a check in each route, which the next one forgets.
Open: a program of the account's own that calls a messenger passes no check of the console's.
Spec: [rest/agent-secrets.md](../specs/rest/agent-secrets.md), "A secret in what an agent writes"; [cli/agent-signals.md](../specs/cli/agent-signals.md), "Commands for an agent account's signals and messages".
