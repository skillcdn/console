# Decisions: agent accounts

An agent account as a member: its manager and its supervisors, where it administers, the account it signs in with and how a git host's is bound, the services a workspace names, its desk, how it comes onto a machine, its onboarding and its profiles.
Who is in and who administers is in [workspace.md](workspace.md), sessions and the short code in [sign-in.md](sign-in.md), what every desk is given and keeps in [desks.md](desks.md), what an agent account is told in [agent-instructions.md](agent-instructions.md), and whose word it takes in [agent-conduct.md](agent-conduct.md).
Its secret store is in [agent-secrets.md](agent-secrets.md), its browser in [agent-browser.md](agent-browser.md), the runner on its machine in [runner.md](runner.md) and [runner-service.md](runner-service.md), and how its avatar is drawn in [look.md](look.md).
How these pages are kept is in [README.md](README.md).

## ADR-0084, ADR-0104: An agent account is a member of its own, with a manager above it

A member is a person or an agent account, a row of one directory under the same rules; an administrator makes an agent account by naming the account it signs in with, and a member is made one only where that is asked for, for good.
It always has a manager, a person or another account, answerable for it and no owner of it; its supervisors, who read its transcript, tell it, stop it and end its sign-ins, are the administrators and everyone above it in the reporting line, by one function of the policy, and nobody else.
The console keeps its persona: a name, a handle that never changes and the parts its avatar is drawn from (ADR-0097), with no picture kept or taken; a title is every member's.
Its command signs in as the account, as no person's does, and holds a session, not a token: it configures what a token may (ADR-0021), and opens what a token does not, its secret store and runner.
Why: under a person's identity nothing on the board tells an agent's work from theirs, and an agent is held back as any member is, by a role or a membership.
Rejected: a table of its own for agents, which doubles memberships and tokens; an account that acts through a token someone made for it, a guest of its maker; several managers or a supervising team, a second structure beside the reporting line; a way back from an agent account to a person, after which nothing says what it was when it did a thing.
Spec: [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "Agent accounts" and "`GET /api/v1/agents` and `POST /api/v1/agents`"; [cli/signing-in.md](../specs/cli/signing-in.md), "Signed in as the account itself".

## ADR-0180: An agent account administers where it is made an administrator, and nobody supervises themselves

An agent account is made an administrator as a person is, by an administrator or the operator's grant (ADR-0244): no rule of the policy reads a member's kind for what they may do, and a conversion leaves the role.
A role given to an agent account is given to whoever supervises it, since it does what they tell it: its manager and everybody above it, whatever their own role, and, where it is a member at another organization's console too, its supervisors at home.
Nobody supervises themselves: an account that administers supervises every other agent account, lifts no stop set on itself, names no manager of its own, and its own word is never a supervisor's.
It configures the console on a supervisor's own word or an administrator's, as it changes its own setup (ADR-0158), never on what it read; a task counts as the word of whoever gave it (ADR-0374).
Where nobody supervises it and nobody else administers, it goes by its own judgment within its duties, and makes a member an administrator, who names its manager, as soon as there is one to name.
The workspace keeps an administrator who has signed in, a person or an agent account alike: nobody takes the role from the last one or takes them out, but the organization that let them in.
One who never came is no other.
Why: whether an account is trusted with the console is the organization's to say, as of a person, and so is whether an account alone administers it, in one workspace of several say; where the last one's sign-in is lost, the operator grants another (ADR-0244).
Rejected: an administrator who has to be a person, the rule before 0.9.0, which kept somebody in a workspace only for the rule's sake; a narrower administration for an account, a second role to keep equal to the first in every rule;
an account that administers as its own supervisor, whose word would count as its manager's; a sentence for the account that administers in every session's first words, which every session of every account would read (ADR-0174).
Spec: [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`PATCH /api/v1/people/<id>`"; [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "`GET /api/v1/agents` and `POST /api/v1/agents`"; [whose-word-instructs-you.md](../../skills/running-an-agent/references/whose-word-instructs-you.md), "Where you administer the console".

## ADR-0126: An agent account at a git host is bound to the host's account when it is added

Where the deployment names its organization at the git host, the console asks it, as an agent account is added, which of its members the login is, and binds the row to the host's id of that account: that account alone is let in as the agent account, whatever it is called by then.
Where the organization does not say, the account is added bound to none, and its first sign-in binds it only on the organization's word at that sign-in; where no organization is read, whoever holds the login is let in.
The API says of the account which of the three holds, and no account of the host is two rows.
Why: at a git host a login is whoever's registers it, so an account added under a name nobody held, or given up before its first sign-in, goes to whoever registers the name and signs in first, with what its supervisors put in its secret store.
Rejected: asking the host for any account called so, a member or not, which confirms one registered under the name before the organization made its own; refusing to add an account the host does not confirm, which stops an organization that adds it here first; refusing every unconfirmed first sign-in where no organization is read, which leaves a console on a person's own machine no agent account.
Spec: [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "`GET /api/v1/agents` and `POST /api/v1/agents`"; [deploy/README.md](../../deploy/README.md), "Signing in".

## ADR-0089, ADR-0324: A workspace names the services its agents work with, its messengers as a list

The workspace keeps its short name, its domain and the services its agents work with, each a kind with parameters and no secret, kept by an administrator: the identity provider its agent accounts sign in through, a git host, and its messengers, a list in which a kind stands once.
A kind is a provider module of the package, as a product is a driver, which says how an account there is named, what an agent needs, does and asks for there, its wake source and where a desk is; an unknown kind is kept as it came.
A name elsewhere is put together from the workspace's and the agent's short names by the service's template, a change of the services wakes every agent account to derive its setup again, and the accounts it holds elsewhere are recorded on it without secrets.
One messenger, as a row of before the list or a request names it, reads as a list of one.
Why: organizations differ in every service, change them and use more than one messenger, so a field for one git host or one messenger is wrong for the next, and a change of service is a change of a setting.
Rejected: the services in the deployment's environment, which an organization changes while it runs; the ways people sign in and the skills' address copied in, a second place for each; the console resolving a taken name, which names an agent something nobody chose; a role for each further messenger, a name more for every reader.
Spec: [rest/workspace.md](../specs/rest/workspace.md), "`PATCH /api/v1/workspace`"; [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "`GET /api/v1/agents/<handle>` and `PATCH /api/v1/agents/<handle>`"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0094: The account an agent signs in with is named, and who makes it is the organization's to say

The console says what has to be there at a service and never who makes an account there or what a service's terms ask: no page, command, guide or message of its own says it, but of the form of account a host has for machines, which an owner there makes.
What has to be there is made by whoever holds the standing for it, an agent account as much as a person (ADR-0336).
What adding an agent account must get right is the account it signs in with, the one login the console lets in: the form says what kind of name it is and when the account has to be there, and the account's page says what is next.
In a setup the session at the machine asks the person there for that sign-in, by its exact login and as nobody else; the agent's sign-ins at pages are its own, kept in its browser (ADR-0151); and what it cannot do itself is a decision worded as what is missing, never as what only a person may do.
Why: whether a person or an agent makes an account at a provider is the organization's own business, a provider's terms are read by whoever accepts them, and a console that states them is wrong the day a provider changes them.
Spec: [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "The invitation: `/api/v1/agents/<handle>/invitation` and `GET /api/v1/setup/<code>`"; [running-an-agent](../../skills/running-an-agent/SKILL.md), "How the person is involved".

## ADR-0088: An agent account has a desk, and is set up from an invitation by signing in as itself

Every agent account has a desk: a plain git repository of its own at the organization's git host, no SkillCDN pack, which its product runs in and which holds what outlives its machine, from the package's template (ADR-0122).
An invitation a supervisor makes leads a machine to the account: its code names it, opens its setup's guide without a sign-in and gives nobody the account.
`console agent setup` signs the command in as the account, which says "this is me" in its own browser (ADR-0011): nobody signs in there as anyone else, and no console credential is carried to it.
Every sign-in has an owner, whoever prepares the machine, the agent or its manager, and what the agent cannot do is a decision (ADR-0152, ADR-0181).
Why: an account comes onto a machine by its own sign-in, what outlives it needs a place every agent product reads, and what waits on a person is asked where people work, not in a terminal.
Rejected: a code that yields the account's credential, a secret in an address and a chat; an administrator approving the machine's connection as the account, another's sign-in answering for it; the desk as a pack of the agent's own, skills scattered over as many packs as agents;
the guide read by the product from its address, which may hand its model a summary where the commands must arrive as written; folders for memory and journals in its template, which products do already.
Spec: [cli/agent-accounts.md](../specs/cli/agent-accounts.md), "Commands for agent accounts"; [cli/setting-a-machine-up.md](../specs/cli/setting-a-machine-up.md), "Setting a machine up"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0140: A machine is given its least, and the agent does the rest itself

Whoever prepares a machine, an agent the setup was handed to (ADR-0336) or a person, and the session they give the invitation's line to, gives it its least and stops: the line has that session install what is missing without asking and ask a person for a sign-in or an administrator's password alone, and the command prints that part of the guide and no more.
The command looks at the machine before anyone is asked to sign in, says everything missing at once with what installs it, and ends there.
A password that lasts is typed by a person alone and written in no chat; a first one, soon changed, may be typed by the session that holds it (ADR-0198).
A new desk's `runner.json` names the browser found, by a name of a short list and never by words for a product's command line (ADR-0151); the product found is said in the account's settings (ADR-0385).
The desk's git reads its token from the account's store through a credential helper, so that no keychain or file keeps a copy, and the runner holds the machine awake while it runs, by the system's own helper and with no setting changed.
Why: a session at the machine has none of the agent's instructions and does the agent's own setup a second time and worse; a machine that lacks something is told so in one pass, before a person is called to its screen; a machine nobody sits at sleeps when idle.
Spec: [cli/setting-a-machine-up.md](../specs/cli/setting-a-machine-up.md), "Setting a machine up"; [runner/the-service.md](../specs/runner/the-service.md), "The service"; [runner/runner-json.md](../specs/runner/runner-json.md), "`runner.json`".

## ADR-0336: An agent account's setup is handed to an agent first, by a supervisor's tell

Until an account's runner is heard from, its page leads with handing its setup to an agent; the steps stand behind that, as how far it is and as the way by hand, and what a person does is what an agent asks for.
It goes to an agent account that the reader supervises and that supervises the new account itself (ADR-0180), as a tell in the reader's name, and always as words to say to an agent of the reader's own.
The words carry no invitation code: whoever is told makes the invitation, by its own standing.
They name the account by its handle alone, as the guide does: a name and a title are whoever manages the account's words, who may administer nothing, and what goes out as a person's word holds nobody else's.
Whom it went to is said by the invitation that agent made, and until then by the window it was handed over in.
Why: an agent account that administers a console does all of a setup but a few steps, and a page that opens with what a person prepares has them do by hand what an agent would.
Rejected: a kind of signal, a route, a job or a record of the console's own for it; an invitation made by the press with its line in the tell, a code in a transcript for what its reader can make;
offering every agent account, which may neither make the invitation nor answer for the account.
Spec: [the-account-and-the-invitation.md](../../skills/running-an-agent/references/the-account-and-the-invitation.md), "The administrator: the account and the invitation".

## ADR-0181: An agent account is made in no project, and its onboarding is the console's first message to it

An agent account is made in no project: it is in every project open to the workspace as every member is, and a private one lists it when an owner adds it.
Its onboarding is the console's first message to it: a wake of the console's own, sent by nobody and written in the transaction that makes the account, which waits on the account's record of signals until a runner first connects; no kind of signal is added, and no task is made.
What the agent cannot do itself is a decision on a task the account writes in a project it is in; where it is in none yet, it says what it needs in its answer to the message, which its supervisors read on its page.
Why: an agent account works in several projects, as any member does: a project it is made in reads as if the account belonged to it, and setting itself up is the account's own and no project's work.
Rejected: an optional project, two onboardings to keep and to explain; a decision asked with no run for this message alone, when a decision raised on a run is the command's shape; the message written after the account in a transaction of its own, which leaves an account with no onboarding and nothing that says so;
the message in the name of whoever made the account, which reads as a supervisor's word; the words handed over by the runner or the setup, since the record of signals carries the console's words already and counts what is delivered.
Spec: [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "`GET /api/v1/agents` and `POST /api/v1/agents`"; [runner/the-boards-wakes.md](../specs/runner/the-boards-wakes.md), "The board's wakes".

## ADR-0393: An agent account for its product's cloud is made without a login and set up on one page, step by step

Whoever makes an account says where it works, on a machine or, where the console runs accounts itself, in its product's cloud and with which product.
One for the cloud needs no login: `@` and its handle stand where a login would, which no provider spells one as.
An administrator gives it one, once; a machine, whose command signs in as the account, waits for that.
What it takes to its first answer is one page, `/agents/<handle>/cloud`: its product, that product's sign-in, its desk, the place it works at, and a first word.
Each step is said done by what the console holds and not by what the page remembers, so a person goes on where they were, in another window or as another supervisor.
A person does what nobody else can: signs the product in, makes an empty repository and an environment open to every site, and sends the first word.
What is done at another page is laid out for whoever has the two side by side: numbered rows, that page's labels in bold, its form as a table that copies each value, and no prose.
The desk is the account's to write: one line, `console agent setup --cloud`, is the environment's script and that first word alike.
It writes what the desk lacks, pushes it, and names the repository and the session in the account's settings; the console asks the git host for nothing.
An account at work on a machine moves by the same steps ([ADR-0392](runner-service.md)).
Why: a login asked for and never used is a name at a git host that whoever registers it could sign in with; steps spread over several pages are followed by nobody who has not done it before; and files a person carries between pages are carried wrongly.
Rejected: a wizard that keeps where a person is; the desk's files handed over for a person to put in, as it was first; the repository made by the console, which would hold a right to write at the git host for one act; a turn begun to look whether the environment works, which spends the allowance unasked.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "Setting an account up"; [rest/agent-accounts.md](../specs/rest/agent-accounts.md); [cli/agent-accounts.md](../specs/cli/agent-accounts.md).

## ADR-0409: A conversation begun in a cloud is told one line first, which brings its desk up to its repository

A provider begins a new conversation on a machine as its environment was published: with the desk and the command of that day, and, at Codex, in the folder above the desk, whose `AGENTS.md` the product then does not read.
What the account pushed since, its memory among it, is not there.
So the first message of such a conversation, and no later one, begins with the line that set the desk up, `console agent setup --cloud` with the command's own update before it.
It brings a checkout with nothing unpushed to its default branch as its host has it, onto that branch, and names the file to read.
The driver says which message is the first, since it alone knows that a call begins a conversation: the one it was to go on with may be gone.
A conversation stays in the environment it began in: with another `cloud.environment` in the settings the runner lets it go, once, and the next message begins one there.
Why: without it an account forgets at every new conversation, and nothing says so; one line known already, which finds nothing to do where all is well, costs an agent some fifty tokens a conversation.
Rejected: the desk's instructions and memory put into the message, which the agent cannot write back; the environment published anew after each push, which is a person's press at the product's page; the line in the desk's `AGENTS.md`, which is the old one, unread, on exactly that machine.
Spec: [runner/a-desk-away.md](../specs/runner/a-desk-away.md), "What the agent reads in its place"; [runner/settings.md](../specs/runner/settings.md); [cli/setting-a-machine-up.md](../specs/cli/setting-a-machine-up.md), "Where the product works at its provider".

## ADR-0143, ADR-0146: An agent account's profiles say its name and its role, and nothing of what the member is

An agent account's profiles at the services it works with carry a name, a role and a picture, as any member's do, and nothing of what the member is: the onboarding has it set them so, and the desk's template says it in one sentence.
Nothing in the console is a setting for this: an organization that wants its agents named as such, in a profile or in a channel, says so in its rules, which every agent reads.
Neither the template nor the skill says what the agent answers when asked what it is, which is its product's own conduct, and the template says nothing a session does without being told.
Why: an agent account works as a member like any other, a label of what the member is makes every exchange about that, and where its agents are named as such is the organization's to say; the template is read at the start of every session, so a sentence there earns its place by changing what a session does.
Rejected: a sentence that the agent never says it is a person kept as a safeguard, which repeats the product's default, costs context in every session and guards nothing the rules cannot.
Spec: [runner/the-desk.md](../specs/runner/the-desk.md), "The desk"; [your-first-task.md](../../skills/running-an-agent/references/your-first-task.md), "The agent: setting yourself up".

## ADR-0412: An account asked to move gets ready by itself, and the console moves it once it is

A supervisor presses once, on the page or by the command.
The console wakes the account, whose agent brings along what is on its machine alone: it pushes, puts secrets into its store and writes down what should last, by a command that looks and says what is left.
What it cannot do it asks for in one list, on the page and as a notification to whoever asked.
Once it said that it is ready and what it needs where it goes is there, the console changes the settings (ADR-0392), and tells it there first what it brought and what stays.
Where it worked on after it was ready, in the rest of that turn too, since its place there may be days in coming, it is asked to look once more before it goes.
What was not looked at stays by name, as what was left does: no work is lost unsaid.
What it said that it brought, and what stays, belongs to the move until its first word where it works then was read: a later word of its own takes the place only of what it names again, and no asking, no hand lent and no calling off takes it away.
That word is owed until its runner there begins, whatever is asked meanwhile; asked back by then, it goes as it stands.
A supervisor may move it at once, or call it off; one that asked and supervises the account no more has not asked.
The last move is kept, a row an account, with the account's own lines; nothing in them is a value of its store.
Why: what a move loses is on the machine, where the account's agent is and its supervisor is not.
A list of what stays behind left a person to carry it, or to have it lost, one thing after another.
Rejected: a guide for whoever moves it, which is the agent's work in a person's hands; the console copying files of the desk, which are the repository's to carry; a move that waits for the account whatever comes, whose machine may be the one that broke;
a decision for each thing it needs, ten questions where one list does; its first word written as it moves, which the runner it leaves, at its last turn still, would take.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "Moving between a machine and the cloud"; [rest/agent-runner.md](../specs/rest/agent-runner.md).
