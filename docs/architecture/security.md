# Architecture: the security model

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## Security model

- **Untrusted input:** everything an agent sends, every request, and what SkillCDN serves of a repository.
  Parsed with schemas, bounded in size and depth, stored as data, shown as text or as Markdown rendered to elements, never as HTML, never executed.
  A file handed in is kept as bytes and handed back as bytes: shown in place only for the few kinds a browser cannot run, never sniffed, under a policy that runs nothing.
  A picture of those kinds is kept without what is written in it beside the image, where it was taken, when, on what and by whom, so that whoever its place on the board reaches is shown the image alone, a picture of an agent account's transcript among them;
  one that cannot be read to its end is not kept ([ADR-0263](../adr/documents-and-files.md), [ADR-0278](../adr/documents-and-files.md)).
  A preview of one is drawn in a thread of its own ([runtime.md](runtime.md#runtime-one-image-several-roles)), each decoder held to what the picture's header says:
  an image whose data runs further than the header says, or that decodes to another size, is thrown away, and what the thread answers is believed only as far as its bytes say it ([ADR-0287](../adr/documents-and-files.md)).
- **Fail closed** on membership, on every token, and on every project: what a person may not see is not found.
  Unknown and forbidden answer the same.
- **Tokens:** git-host tokens used once to ask who a person is and never kept; sessions and agent tokens stored as hashes; nothing logged.
  The organization at the git host is read with requests the console signs with the app's private key, and nothing of the host is kept beyond an installation token that expires ([ADR-0022](../adr/workspace.md)).
  A project's pack token is kept sealed with the deployment's secret, sent to the SkillCDN deployment and nowhere else, and shown to nobody ([ADR-0028](../adr/pack.md)).
  The deployment's secret is replaced without losing what it sealed: the secret before is read beside it while a rotation lasts, and the `migrate` role's `reseal` seals again what only that one opens ([ADR-0127](../adr/deploy.md)).
  Where a deployment holds several workspaces, that secret seals the ticket a sign-in is proved to a workspace with, and signs nobody in by itself: a ticket is good only by a row the front door has written in the workspace's database once a provider said who signed in, named by a digest of that very ticket, which the first reading deletes,
  so the secret before, read for a ticket as for everything else while a rotation lasts, is no way in either ([ADR-0362](../adr/workspaces.md)).
  Whoever asks the front door for their workspaces is signed in to nothing there: what their browser keeps for half an hour is sealed under the current secret alone, lists names and addresses, and opens no workspace;
  an invitation's code is stored as a hash, good once, and answered the same whichever way it is none ([ADR-0368](../adr/workspaces.md)).
  An operator of such a deployment has a session of the front door's own, stored as a hash in the control database, which opens nothing at a workspace and is ended with the grant; what its pages answer of a workspace is numbers and the registry's row ([ADR-0367](../adr/workspaces.md)).
  The command keeps a login per console in the person's own configuration directory, sends each token to the console that issued it and no other ([ADR-0027](../adr/sign-in.md)), never takes one on the command line, and never prints one.
- **Sessions and connections are seen by whom they are for.**
  A person sees each of their sessions with what it runs on, read from what the browser said of itself by SkillCDN's own reading and never by a second one here ([ADR-0290](../adr/sign-in.md)), where it signed in from and where it was last seen, the place as the proxy in front names it, and ends any;
  a session in use has no absolute lifetime, its person bounds it ([ADR-0241](../adr/sign-in.md)).
  One that ended is kept as a past sign-in for `SESSION_HISTORY_DAYS`, with how it ended and without the hash of its token, which goes the moment it ends, so that a person can read back whether a sign-in was theirs ([ADR-0256](../adr/sign-in.md)).
  A request to connect lasts fifteen minutes, and its page says when and where it was made, by which command, and cautions where that is another address than the approver's, against a link sent to someone who never ran the command ([ADR-0240](../adr/sign-in.md)).
  Addresses and places are read from a trusted proxy alone, and decide nothing.
- **Nobody acts for someone else:** an agent is its person, and its person only.
- **Outbound requests** of the console's own go only to configured base URLs: the identity providers, the SkillCDN deployment, the bucket's endpoint and, where the platform hands the bucket's credentials, the platform's endpoint for them.
  A plugin's `ctx.fetch` goes to the hosts of the `outbound:<host>` capabilities an administrator consented to, over https and to a public address the console resolves itself ([specs/plugins/outbound-requests-and-secrets.md](../specs/plugins/outbound-requests-and-secrets.md)).
  The one fetch of an address a person or an agent wrote is a picture's, under a guard of its own:
  a picture a page shows is fetched from the https address a person or an agent wrote, from a public address only, the host resolved first and every address of it checked against the console's own networks, the connection made to the address checked, a redirect followed under the same rule, and nothing read but a picture of a bounded size,
  fetched whole, from the name to the last byte, within a bounded time, a bounded number of them on their way at once in a process and for one person, the rest of theirs waiting their turn ([ADR-0048](../adr/documents-and-files.md)).
  A pack in a directory is read from the directory the configuration names and from nowhere else, and nothing in it is executed.
- **Plugins:** third-party code runs in a child process of its own for each plugin under Node's permission model, whose every message is that plugin's whatever it says and is read in frames under a bound ([ADR-0238](../adr/plugins.md)), with no secrets, no database and no files but its own,
  in a thread within bounds, its calls on `ctx` four at once and the plugins together half the database's pool ([ADR-0239](../adr/plugins.md)), and reaches the console only through capabilities an administrator consented to and roles they granted; its pages run sandboxed with no session;
  everything it does is attributed to it on the board, and held to its board project and the projects it is placed on, for a person to what the person may see, a requester's own decision apart ([ADR-0050](../adr/plugins.md),
  [ADR-0080](../adr/plugin-permissions.md), [specs/plugins/security-and-limits.md](../specs/plugins/security-and-limits.md)).
  Where a deployment holds several workspaces, a host is one workspace's and never two's, and a plugin's database role is let in at that workspace's database alone ([ADR-0372](../adr/workspaces.md)).
  A plugin's jobs are seen: each with its last run, its outcome and its next time on `GET /api/v1/plugins/<key>`, and one that failed twice running is a problem of its plugin until it goes well again ([ADR-0128](../adr/plugins.md));
  `console serve` carries the files of a plugin's frame with no token, so that a plugin's pages are drawn on a console of one's own.
- **Agent accounts:** an agent account is a member under the same rules as a person, with a manager it reports to, and an administrator only where an administrator or the operator's grant made it one ([ADR-0180](../adr/agent-accounts.md)):
  it then has an administrator's reach whole, supervises the other accounts and never itself, names no manager of its own and seals nothing of its own transcript, and may be the only administrator there is:
  an account that administers lets people in and makes them administrators, so a login it holds at the identity provider besides its own would supervise it as another member does, which only the provider tells;
  it is entered only through its own sign-in at the identity provider, and what its command holds is a session that lapses when unused, held to what a token may ask and ended by a supervisor at once;
  the console holds no credential of a messenger's or a git host's for it, only the named secrets it sealed, read by the account itself and seeded write-only by a supervisor, every access on the account's record,
  and opened, as everything the console seals, by whoever holds the deployment's secret and its database ([ADR-0087](../adr/agent-secrets.md));
  of an account that runs at the console it holds the sign-in of its product too, linked by whoever supervises it, by their own hand at the console's own pages, and used while they do, sealed with the account in it, answered by no route,
  and opened for one call of that account, in a folder and with an environment of that call alone ([ADR-0386](../adr/runner-service.md), [ADR-0387](../adr/runner-service.md));
  a place away from every machine is signed in as the account by a session whoever supervises it makes by hand, never by a token, for a time and while they supervise it, ended where all of those are listed ([ADR-0390](../adr/runner-service.md));
  what a runner reports is untrusted text, parsed, bounded, shown as text, what the agent said as Markdown rendered to elements, and never as HTML, and is the console's record of what the runner said, not proof against an agent that set out to deceive its recorder ([ADR-0086](../adr/transcript-and-usage.md));
  the chain a session keeps over its events says that a transcript is what the console received, and is no proof against whoever can write the sessions' rows and the month both ([ADR-0090](../adr/transcript-and-usage.md));
  a supervisor reads in a transcript what the agent read, a private project's pages among it, whether or not they are listed in that project, so listing an agent account there is its owner's decision, taken knowing who supervises the account ([ADR-0086](../adr/transcript-and-usage.md));
  what of a transcript a reader reads is held to its age by the console's clock from when each event arrived, a week for whoever does not administer, the account itself among them, thirty days for an administrator, by the role alone, and nothing older through the console,
  which answers it as a month put away and leaves it to whoever keeps the database ([ADR-0230](../adr/transcript-and-usage.md)), and a supervisor reads its record of signals within the same window,
  what waits undelivered whatever its age ([ADR-0245](../adr/transcript-and-usage.md)); every signal names who sent it, and what comes from outside the console cannot pass for a header ([ADR-0085](../adr/agent-sessions.md));
  what instructs an account is what a supervisor says to it, the board and the rules, and a supervisor's word is one by a tell, which the console records with who sent it, or at the messenger in their own account, where it is as sure as the messenger's account:
  whoever holds that account hands the supervisor's say on and names a further account, which outlasts the first being taken back, so a supervisor who takes an account back, or learns that a say was given in their name, says so to the agent accounts concerned ([ADR-0173](../adr/agent-conduct.md));
  a wake names the account that wrote in a line of the runner's own, with its workspace where that is another than the agent's, and which member of the console that account is, with whether they supervise the agent and how, its manager, anyone above or an administrator, or that they report to it, themselves or through others, where a plugin that holds `people:accounts` said whose the account is:
  the console keeps what was said with the plugin that said it, counts it while that plugin is enabled and holds the capability, records every change as an event of the workspace, and answers the account's own runner, which writes it into that line, where no message reaches ([ADR-0160](../adr/agent-conduct.md),
  [ADR-0164](../adr/messenger.md));
  the runner's lines of a wake are carried under the session's mark and what a message says in blocks of its own, so that no message writes a line of the runner's, and a message someone passed on is carried apart from the words of whoever passed it on, with who wrote it;
  the wake source reads a conversation with the member's own token, which it holds in a request's header alone, and what it reads is data, bounded, carried as someone's words ([ADR-0163](../adr/messenger.md));
  a wake of the board's holds no word someone else wrote inside a sentence of the console's:
  the answer a decision was given and the window of a usage limit are carried in blocks of their own ahead of the console's lines, as written ([ADR-0260](../adr/decisions-and-notifications.md)), and a wake and a briefing name a task by its number and a decision by its id,
  with no title and no question, for every account ([ADR-0272](../adr/decisions-and-notifications.md));
  that an account changes how it is set up at the asking of a supervisor or of the console under its mark, takes a colleague's to its manager and refuses anyone else's, tells its manager of what tries to instruct it and waits for a supervisor's answer or own word before it spends is said to it,
  by its runner at the head of every session, and is enforced by nothing ([ADR-0158](../adr/agent-conduct.md), [ADR-0160](../adr/agent-conduct.md));
  the exceptions the `claude` driver hands its product's classifier for what is the account's own reach as far as the account's record: an account that writes a service into its record has told the classifier that it holds an account there ([ADR-0188](../adr/agent-sessions.md));
  an invitation code names an account and the organization's services for a week and gives nobody the account ([ADR-0088](../adr/agent-accounts.md)); whether an agent administers its machine is its operator's choice, and agents that do, on one shared machine, are not separated from one another.
  An agent account that signs in at a git host is bound to the host's id of its account when it is added, where the deployment names its organization, and is otherwise let in at its first sign-in only on the organization's word ([ADR-0126](../adr/agent-accounts.md)).
  Whoever is not signed in is told the workspace's name, its language, its ways in with the organization or the domains each admits, the console's version with the versions of the command it answers, and the four lines an administrator wrote for whoever is not in, and nothing else of it:
  a line and an address for whoever cannot sign in ([ADR-0346](../adr/pages.md)), and whom to ask about what the console keeps, a line and an address too ([ADR-0347](../adr/pages.md)).
  The four are taken as data and by one rule, which the API, the settings' form and the command ask alike: a line holds something a reader sees and no character that hides;
  an address is over `https` with two slashes and a host written in letters, digits, hyphens and dots, without a user or a password. Letters of any script are taken, one that looks like a slash or like another letter among them: the rule tells no look-alike.
  what it writes, on the board, to a plugin or at a messenger, the console looks through for a secret of its store and for a credential's certain forms before it goes out, and what a person's agent writes for the forms:
  one is let through by its name where members alone read, and is on the record then; a program of the account's own that calls a messenger itself passes no such check ([ADR-0398](../adr/agent-secrets.md)).
  A secret of its store reaches a page's field without passing the agent:
  the relay before its browser types it, takes it out of what the browser answers afterwards, and types it only at the host it was first used at, which the console keeps and the page is asked for by the browser's own word, into a page that came by https or is on the agent's own machine,
  and into a frame only where every page around it is at the frame's host or at a domain that host is under, is beside it and named to it alone by the frame's own service, or was approved by a supervisor for that secret and those two hosts ([ADR-0331](../adr/agent-browser.md));
  that word lets a stranger's page in at a service that knows it as one of its customers', or that names the page it was told of only where that page asks, or only for a time, under the service's own domain, or under a name many share, as a hosting service's, where anybody has a page;
  once a value went through it the browser writes no file but a picture ([ADR-0207](../adr/agent-browser.md), [ADR-0208](../adr/agent-browser.md),
  [ADR-0226](../adr/agent-browser.md)); what the agent is trusted with is saying that a service moved, which every refusal has it confirm at the host the secret belongs to and never on the page that asks.
- **Supply chain:** lockfile with integrity hashes, a minimum release age, an allow-list for install scripts, actions pinned by commit, secret scanning;
  every image that is built from or run named by its digest, and the image of a release attested as built by the release workflow, which the install script checks where it is asked to ([ADR-0249](../adr/deploy.md)).
