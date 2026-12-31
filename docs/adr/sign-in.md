# Decisions: sign-in

Who reaches the API and with what: the identity provider, sessions and the sign-ins that ended, tokens and what they may do, the token of a member who is out, connecting with a short code, and the logins the command keeps.
Who is in and who administers is in [workspace.md](workspace.md); how an agent account signs in as itself is in [agent-accounts.md](agent-accounts.md).
Why agents work through the command and the REST API, and the version a command names on every request, are in [cli.md](cli.md).
How these pages are kept is in [README.md](README.md).

## ADR-0004: People and agents reach the board only through the API, each with a credential of their own

Nobody but the console's own processes connects to the database: the roles of the image hold its one credential, and what a member may do is expressed in no database grant.
A member signed in holds a session (ADR-0005), and an agent, a script or a console of a person's own holds a console token: made by one person, scoped to them, revocable, expiring unless they chose otherwise, kept as a hash and presented to the REST API (ADR-0006).
A token is its person and acts for nobody else, an agent account's command, signed in as the account itself, holds a session in place of one (ADR-0084), and the console hands an agent no credential of another's, at a git host, an identity provider or a pack's deployment (ADR-0028): what an agent account keeps of its own is that account's alone (ADR-0087).
Every request is decided where it arrives: who asks, their membership and their role are checked each time, and what cannot be confirmed is denied.
Why: there is one credential to protect, rotated without touching anyone's access, and everything of who may do what lives in the console, where it is tested and shown.
Rejected: a database account for each person or agent, which splits the permission model in two and hands agents a credential the console can neither scope nor revoke.
Spec: [permissions.md](../architecture/permissions.md), "Sign-in and permissions"; [rest.md](../specs/rest.md), "Conventions".

## ADR-0005: Members sign in through an identity provider, and membership and roles are the console's own

The console keeps no password: signing in is a port, `IdentityProvider`, with an adapter for each provider a deployment offers, GitHub and Google, one or both.
The provider's credential is used once, to ask who signs in, and nothing of it is kept.
A member is known by the provider and its immutable id of the account, never by a name or an address that can change hands, so an account at a second provider is a second member.
Whether a member is in and what their role is are decided here, from the console's own record, on every request (ADR-0022): a provider says who someone is and may vouch for who is let in, and who administers is the console's alone to say; a role holds for a person's agents as for the person.
Why: what a person and the agent working for them may do on this board is the console's concern and not a provider's, and a deployment may span providers.
Rejected: membership and roles taken from the provider alone, whose groups do not say what an agent may do here; a password of the console's own, one more secret to keep for nothing the providers do not do better.
Open: linking an account at a second provider to the member it is at the first; signing in where the network reaches no identity provider.
Spec: [permissions.md](../architecture/permissions.md), "Sign-in and permissions"; [deploy/README.md](../../deploy/README.md), "Signing in".

## ADR-0021: A token configures as its person does

Every request a session may make, a token may make, within the same roles, configuring included: nothing is granted to an agent apart from its person.
The exception is what makes or ends a credential: the tokens themselves, the sessions, the approval of a connection (ADR-0011) and the grant to a directory (ADR-0242) are a member's own doing, signed in on the console's own pages, and the one thing a token does about the tokens is give itself up.
An agent account's secrets and runner records take a session of its own, never a token it made (ADR-0087, ADR-0085).
A command's session is held to the same (ADR-0084), what a token writes names the agent beside the person (ADR-0056), and a console served on a token offers what the pages offer on a session, those exceptions apart (ADR-0014).
Why: keeping configuration to a session protects nothing the roles do not protect, since a token is scoped to one person, revocable and refused what its person is refused, and leaves an agent unable to set up a project; a token that cannot make tokens cannot outlive its removal, which is what bounds a leak.
Rejected: a grant on the token to configure: a second system of roles, which every agent would ask for and every person would give.
Open: a token that works the board and never configures.
Spec: [rest.md](../specs/rest.md), "Conventions"; [cli/workspace-people-and-projects.md](../specs/cli/workspace-people-and-projects.md), "Configuring, as the person".

## ADR-0044: A token of a member who is out is kept, and refused with the reason, until they are back in

The tokens of a member who is out, deactivated or no longer let in by what the deployment names (ADR-0022), are neither revoked nor hidden: every request made with one is refused, on every route, with a code that says why, and an administrator sees and removes them as any other.
When the member is back in, the same tokens are theirs again from the next request, with nothing to connect anew.
A token the console does not know, revoked or expired, stays nothing and is answered as nobody is.
A command's session is refused and kept the same way, and nothing ends a session or a run because its member is out (ADR-0256, ADR-0041).
Why: answered as nothing, an agent is told to sign in again, which nobody can do for it, and neither it nor its person learns why; a person who returns finds their agents as they left them.
Rejected: revoking the tokens when a member goes out, which has every agent of a returning person connected again and takes from a person what is theirs to remove; ending their open runs at once, which the rule for a run not heard from does without a second rule.
Spec: [rest.md](../specs/rest.md), "Conventions"; [rest/tokens-and-sessions.md](../specs/rest/tokens-and-sessions.md), "`DELETE /api/v1/me/token`"; [cli/signing-in.md](../specs/cli/signing-in.md), "Signing in".

## ADR-0011, ADR-0047, ADR-0240: An agent connects with a short code a person approves, and no token is shown

The command asks to connect as nobody and is answered a short code, the console's page for it, and a secret of its own to claim with.
A person approves there, signed in and never with a token: they compare the code with the one their agent showed, and the page says where the request came from, and cautions where that is another address than their browser's.
The token, or a session where the command asks to be the account itself (ADR-0084), is made when the command claims it and handed over once: until then the console holds only the hash of that secret.
A request lasts `REQUEST_TTL_MS`, and the console holds a bounded number that nobody approved yet.
Whoever begins one is let in: where the room is full the oldest of the network that holds most makes way, looked for from the widest networks to the narrowest (`makingWay`).
One that is approved is never let go and takes nobody's room; a person holds a few of those.
A token made by hand stays for scripts; an administrator removes anyone's, and `TOKEN_DAYS_AT_MOST` has every token end.
Why: a token copied by hand is a secret on a screen, in a clipboard, sometimes in a chat; someone sent the link of a request they never made sees that it came from elsewhere; a route open to anyone must be filled by nobody, and one client may hold 48 bits of addresses.
Rejected: the token made at approval and kept until claimed, a secret at rest; the person typing the code, where comparing it is enough; refusing a request from another address, ordinary for a command on a remote server;
a long-lived code, which the wrong person has longer to approve; refusing whoever comes to a full room, left then to who filled it; a share for each network before it is full, by which an office of one address lost its own.
Known limits: whoever begins from as many unrelated wide networks as there is room for, or from a person's own address, faster than people approve, pushes theirs out: a flood the proxy is to hold, and nobody gains a connection by it.
Spec: [rest/tokens-and-sessions.md](../specs/rest/tokens-and-sessions.md), "Connecting an agent"; [cli/signing-in.md](../specs/cli/signing-in.md), "Signing in".

## ADR-0129: A login that no terminal shows says its code and ends, and the next call waits

Where no terminal shows the command's words as they are printed, the call that begins a connection (ADR-0011) prints the address and the code and ends at once; the next `console login` for that console begins no new code, claims the one kept and waits a bounded time a call.
At a terminal the command waits where it stands.
The connection that waits, its secret with it, is kept beside the logins in the credentials file (ADR-0027), under the mode a token is kept under, for as long as its code lasts and never printed.
Nothing new is asked of the console.
Why: an agent runs the command through a host that shows a command's output when the command ends, so a call that waits hands its person the code only when the host cuts it off; what rests on the machine is good for nothing until a person approves the code they were shown, and lies where the token it becomes will lie.
Rejected: telling agents to run the command in the background, since how a host runs a command is not the console's to say; printing the code to standard error or flushing sooner, which a host shows no earlier; a second command for the wait, where the same command twice is one thing to remember; a file of its own for the connection, one more file to give the mode of a secret;
waiting less than the host's limit in the one call and printing then, by which the person still waits as long.
Spec: [cli/signing-in.md](../specs/cli/signing-in.md), "Signing in".

## ADR-0027, ADR-0112: The command keeps a login per console, and a token goes only to the console that issued it

The command keeps its logins in one file of the person's configuration directory, one per console and account, readable by the person alone.
The console a command talks to is resolved first, and the token is the one kept for it alone: a console nobody is signed in to here gets no request, the environment's address and token are a pair or nothing, a token travels over https or to this machine, and a redirect is never followed.
A checkout's `.skillcdn-console.json` binds its directory to a project and, every time, to the console that has it, and to an account only where one was asked for; it holds no secret.
A runner hands its sessions its own console and its account's login, by two variables read in the default login's place, never a token.
`console whoami` asks the console for that project and fails where the member is not shown it.
Where none is named, a command on the board takes the only project its member has and says so of a change; what others work by, rules, goals, members, needs its name.
Why: a token is one console's credential, and an address and a token read apart send it wherever a flag points; a binding is read on other machines than the one that wrote it, where the default login is another console's, and a check that repeats the key it read holds nothing.
The console writes a wake's commands and knows no machine: typed at one whose default is another console, they went there.
Rejected: the project last worked in, or one that has the number typed, where a write would go unasked; a token in the directory's file, committed, shared and backed up; the system's keychain, absent in containers and jobs;
logins keyed by address alone, two accounts at one console being two people's standing; a `whoami` that warns and exits with success, which an agent reading the exit code passes; the console's address on every line of a wake, which every agent pays for;
the account written because a machine holds several logins, one person's in a file every clone reads.
Spec: [cli/signing-in.md](../specs/cli/signing-in.md), "Signing in" and "The project".

## ADR-0241, ADR-0290: A session says where it signed in and was seen, and on what, and none of it decides

A session in use has no absolute lifetime, and ends when left unused for `SESSION_TTL_DAYS`: what bounds it is its member, who sees each of their sessions and ends any.
A session keeps the address it signed in from and the one it was last seen at, each with its place, and what its browser said of itself, the user agent and the hints sent unasked, cut to a line each.
The place of an address is what a trusted proxy names in its headers, read as the address is.
What a browser said is kept, never a reading of it, and is read at every answer with `deviceFactsOf` of `@skillcdn/core`; only the reading leaves the server.
All of it names a row for the session's member and decides nothing.
Why: an address alone says little, and a session that signed in elsewhere than where it is used looks like any other; words kept as they were said are read better by a later release.
Rejected: a table of addresses in the console, to ship and keep current, where the proxy in front already has one; asking a browser for more hints, a header on every page to identify it further than a list of one member's sessions needs; a reader of the console's own, a second set of rules that drifts from the standard's.
Spec: [rest/tokens-and-sessions.md](../specs/rest/tokens-and-sessions.md), "`GET /api/v1/sessions`, `DELETE /api/v1/sessions/<id>` and `DELETE /api/v1/sessions/others`"; [deploy/README.md](../../deploy/README.md), "Behind a reverse proxy".

## ADR-0334: A page says whom it is shown to, and is answered as nobody else

A browser holds one session for all of its windows, so somebody else who signs in at one of them is who every other window's requests are made as from then on.
The pages' client names whoever they are shown to with every request (`console-person`, the person's id), which the browser's own, the two streams of events and what it opens by an address, cannot.
Where the session is another's by now the request is nobody's: it is refused, `auth.another_person`, a read and a write alike.
Who is signed in is asked without it, and a token, which is one person's for good, names nobody.
What was asked in time and answered once the pages are the other's, the client refuses the same way.
A window that learns who is signed in, or that nobody is, says so to the browser's others, which ask the console themselves and take no window's word for it.
Why: a window left open showed what it had read for one person beside what it went on to read for the other, for up to five minutes, and a form sent from it was written in the other's name; the word between windows makes that quick to end, and the name on the request makes it safe where no word came.
Rejected: naming who is signed in on every answer, which finds a write out once it is made; the word between windows alone, which a window that sleeps does not hear in time; a session for each window, which one cookie cannot hold.
Spec: [rest.md](../specs/rest.md), "Conventions"; [package.md](../architecture/package.md), "The package and custom consoles".

## ADR-0256: A session that ended is kept for a bounded time as a past sign-in, without its secret

A session that ended is kept for `SESSION_HISTORY_DAYS` as a past sign-in: the same row, with when and how it ended, and without the hash of its token, which the statement that ends it removes, so that what is kept signs nobody in.
A deployment may keep none.
A session says through which provider it signed in, and a command's names none, since a browser signed in already approved it.
A member reads their own past sign-ins on the console's own pages, never with a token, and a supervisor of an agent account sees and ends there its living sessions alone.
Why: a sign-in nobody recognizes is otherwise noticed while it lives or not at all, and a member who wonders afterwards whether someone was signed in as them has nothing to read.
Rejected: keeping the hash of an ended session, which names a secret that may still lie on a machine and is read by nothing; an ending of its own for a member taken out, which nothing would write, their sessions being refused and kept (ADR-0044);
showing a supervisor an agent account's past sign-ins, since a supervisor acts on what is signed in now; an absolute lifetime for a session (ADR-0241), which signs out on a schedule whoever uses a browser every day.
Spec: [rest/tokens-and-sessions.md](../specs/rest/tokens-and-sessions.md), "`GET /api/v1/sessions`, `DELETE /api/v1/sessions/<id>` and `DELETE /api/v1/sessions/others`"; [deploy/README.md](../../deploy/README.md), "Environment contract".
