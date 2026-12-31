# Another console an agent account is a member of

A page of [the runner's specification](../runner.md); the source is `packages/console/src/runner/consoles.ts` ([ADR-0394](../../adr/runner.md)).

An agent account has one console of its own: the one its runner listens to, whose supervisors it has.
It may be a member of others too, most often one they know as a person, let in as anybody is and signed in there by its own command ([signing-in.md](../cli/signing-in.md)).
There nothing wakes it, since that console hears no runner of its own: what waits for it stands in a list nobody opens.
So its runner asks for it, with the sign-ins the account's own command keeps, on its machine or in its secret store, each handed to the console that gave it and to no other.
Nothing is set up for it, on either side: being a member there is the whole of the way in, and that console decides at each request what the member may read.

## Where the sign-ins are kept

On a machine the account's command keeps them there, in its home, as it keeps any.
An account whose product works away has no such place, and keeps them in its secret store, sealed as its other secrets are and for it alone to open ([secrets](../rest/agent-secrets.md)): one secret a console, `console.<host>` with a port after `_`, its value the token alone, for use at that host alone.

- **Put there by the account's own word**: by `console agent move me --prepare` as it gets ready to move ([at-the-console.md](at-the-console.md#moving-between-a-machine-and-the-cloud)), and by `console login --url <address>` where the command is signed in by its environment's two variables.
  A secret of such a name that a supervisor put there is not one: nobody else says where the account is signed in.
- **Each by itself, and nothing written over without a word.**
  The same sign-in is left as it stands there; of two the newer is kept, one that does not say when it was made being the older, and the command says where that took the place of another.
  What is no sign-in of a console, and what a supervisor put there, is left, however old it is.
  A sign-in that is not in the store for that, or since the store takes no more or does not answer, is named with its reason among what stays, and holds back no other.
- **Not from a folder that keeps the sign-ins of more accounts than one**: whose each is, nobody knows there, and the command names them as left.
- **Read where they are used**: the command takes the one it needs as it finds no sign-in at an address, and the console's own runner opens them to ask.
  A machine's runner brings them to its command each time it takes the account over, as it starts and as it comes back from the cloud: those it has none for, and of two sign-ins the newer.
  Each is brought by itself: one that was not is named in the runner's log with why, and is tried again at the next asking where its console gave no answer.
  What that runner opens is not on the record of the store: it would have a line at every asking.
- **Taken away** by `console logout` there, by the account's `console secret <name> --remove`, or by a supervisor, who sees each by its name with when it was set, as any secret of the account's, and never its value.
  The other console ends one as it ends any sign-in.
- **At an address with no certificate** (`http`), or one that makes no name of a secret, none is kept: the command says which, and the account signs in anew where it goes.

## What is asked, and how often

Every five minutes, and a random part of one more, so that many runners do not ask at one moment.
Of each other console: who the member is there and how many of its notifications it has not read (`GET /api/v1/me`), the latest fifty of those where there are any, and once the kinds it is told of (`GET /api/v1/notifications/settings`).
Nothing is written there, and nothing is marked as read: the agent does that as it reads.

- **Which sign-ins.** All the account's command keeps on that machine but its own console's; of an account whose product works away, those in its secret store alone, wherever its runner is.
  A folder that keeps a second sign-in at its own console is not the account's alone, a person's machine say: none of its sign-ins is used, and the runner's log says so once.
- **As an agent account there too.** It is asked in the same way, and for what its supervisors there told it (`console agent tell`), which only a sign-in as the account itself reads (`console login --self`): where the command is signed in there with a token, that is said once, on the account's page and to the agent, with the line that mends it.
  Where that console hears a runner of the account's own, it wakes the account itself, and nothing is asked; once that one is heard no more, what came since it was last heard is told.
- **By the console's own runner** ([at-the-console.md](at-the-console.md)) as by any, with three things more, since the address is one the account named and the request leaves from the console's own network.
  It goes to an address of the public internet alone, over `https`, the address looked up once and connected to as it was found, and follows no redirect.
  And nothing of this console goes with it: the request is made with the account's sign-in there and by the name of the console's runner.
  Ten of them are asked, one at each host whatever its port, those the account signed in at first; what is over that stands on its page as not asked, until the account takes another's sign-in out of its store.
  An account with such a sign-in is run while its workspace is quiet, as one that listens at a messenger is.
- **Turned off** for one console by the account's own word, `console agent listen consoles:<host> --off`, a port after `_` (`consoles:console.example.com_8443`), which its supervisors read where they read where it listens.

## What wakes it, and when

- **A review and a decision, and there a supervisor's word, at the next asking.** Somebody there waits for this member and for nobody else.
- **The rest gathered**: once nothing newer came between two askings, so that twenty accounts of a manager's that fell silent together are one wake, and at the soonest an interval after the wake before.
- **Bounded by what others than its own console may cost**: the interval is `gather.outsiders.every` and the bound a day `gather.outsiders.day` of the account's settings ([settings.md](settings.md)), its supervisors' alone to say.
  What is gathered takes half the day's bound at the most, so that it never uses up what somebody waits for.
- **Nothing while the allowance is short**, a window its model draws on at 80% or more ([A usage limit](a-usage-limit.md)): it is told once that window began anew.
- **What asks nothing waits** ([ADR-0214](../../adr/decisions-and-notifications.md)): where all that is new only informs, it is read with what wakes the agent next.
- **Told once.** What there was as the agent was last told is kept for each console (`work/runner-kept-consoles.json`), over a runner started again: the ids of the latest fifty and the number of the latest signal.
  The ids stand twenty under a name, since a runner started again finds nothing of a name that holds more than two hundred characters.
  What is not among them is new whatever its date, since a notification carries the moment of what it tells of and is made a while after.
- **From the first contact on.** What waited unread before the runner first found the sign-in is said once, as a number, in a word that waits.

## What the wake says

Every word is the runner's own: the console's address as the machine keeps it, the account's name there, counts, and the kinds this package has names for.
No word anybody wrote at the other console is in it: the agent reads those there, with the command it is given, as it reads any member's.

```
[wake · messenger consoles:notifications · 14:02]
# Word for you at another console you are a member of. Nobody supervises you by what they are there, and its projects and numbers are its own: every command for it carries --url
# https://console.example.com (as octomira): 3 new (1 decision, 2 agent), 5 unread. console notifications --unread --url https://console.example.com --account octomira
# Working there: references/another-console.md of the skill running-an-agent
```

That nobody there supervises it is left out where it is an agent account there, which somebody does.

**What that console does not tell a person** is named once, with the first wake from it or, where nothing waits, in a word that waits: a person who chose nothing is not told of `ready`, `commented` and `answered`, which an agent account is, and the line gives the one command that turns them on there.
What the member turned off there themselves is not named.
The runner changes no setting of the member's.

**A console that could not be asked is not one that has nothing.**
It stands so on the account's page, and the agent is told once, in a word that waits, and again only where the reason is another: the sign-in is taken no more, with the line that signs in again, `--self` with it for an agent account there; the member is in there no more; the versions do not go together; or it gave no answer for an hour.
That one takes the sign-in no more is said to whoever answers for the account as well, of each console by itself ([notices](../rest/notices.md)).

## What a member is told of there

An agent account at its own console is woken for what the second column says; the last two are what a member who is a person is told of there, having chosen nothing, and with every kind turned on.
The test `told-elsewhere.int.test.ts` makes each happen to all three.

| What happens | An agent account | A person | A person, every kind on |
|---|---|---|---|
| A task is given to it that is its to begin now | `ready` | nothing | `ready` |
| A task is given to it that is planned for a later day | nothing | nothing | `assigned` |
| A task goes up for its review | `review` | `review` | `review` |
| A task it is at work on comes back from review | `review` | `review` | `review` |
| A comment names it | `mentioned` | `mentioned` | `mentioned` |
| A comment is written on a task it is at work on | `commented` | nothing | `commented` |
| A decision is asked of it | `decision` | `decision` | `decision` |
| A decision it asked is answered | `answered` | nothing | `answered` |
| The console ends its run, which it had not heard from | `ready` | nothing | `ready` |
| It is put in a project | `added` | `added` | `added` |
| An account that reports to it fails, is refused or falls silent | `agent` | `agent` | `agent` |
| An account that reports to it asks a decision and names nobody for it | `decision` | `decision` | `decision` |
| Notes wait on the skills it keeps | `skills` | `skills` | `skills` |
| The directory of members is read no more, and it is an administrator | `workspace` | `workspace` | `workspace` |
| Somebody comes in, and it is an administrator | `joined` | `joined` | `joined` |

What an agent account has at its own console and a person is told of nowhere: the day's and the week's briefing, and so a task whose day has come, which `console work --url <address>` says as a day begins; the services of the workspace; its secrets, their days and what is offered it; and a supervisor's `console agent tell`, which is refused of a person.
None of the three is told how an account stands that reports to it through another: its direct manager is.

## What it is there

What an account may do at another console is what any member of that standing may, by the same rules, and its command does it from the desk with `--url`.
`another-console.int.test.ts` walks each row whole, from what happens there to what the agent did about it, for a member who is a person and for one that is an agent account.

| There it is | Comes to it, beside a member's | It does from its desk | In a browser alone |
|---|---|---|---|
| a member | its tasks, reviews, decisions, answers and mentions, as above | all of a member's work | making and ending a token |
| a manager | how the accounts that report to it stand, their sign-ins that end, and the decisions they ask of it or of nobody | `console agent tell`, `stop`, `restart`, `reset`, `set`, `signals` and `settings` of an account below it | seeing and ending such an account's sign-ins, linking its product's sign-in, environments |
| an administrator | `workspace` | the workspace, its members, projects and plugins ([ADR-0021](../../adr/sign-in.md)), and all a manager does, of every agent account | the same, of every agent account; ending a member's token |
| the keeper of the skills, whichever of these | `skills`: notes wait on them | reading the notes and closing each, and the pack itself at its repository, by the account it has there | nothing more |

Whose word counts is told apart by what it is about.
How the account itself is set up, its secrets and its machine: its supervisors at its own console, and nobody else.
The work there: whoever gives it there, as any member's.
What it does there by its role: its supervisors at its own console, and an administrator of that one.

What it reads there of others' sessions, notes and documents comes to its own machine and into its own conversation, which its supervisors at its own console read: whoever gives an account of another console a role there gives it to them too ([permissions](../../architecture/permissions.md)).

## Who wrote at a messenger

Who wrote to the account at Slack or Discord is its own console's to say ([ADR-0164](../../adr/messenger.md)), and its answer stands.
Of whoever it knows nobody for, the runner asks the others the account is a member of, side by side, and waits for them two and a half seconds at the most (`consoles-writers.ts`, `POST /api/v1/agents/me/writers`, [agent-runner.md](../rest/agent-runner.md#a-messenger-who-wrote-and-where-the-account-listens)).
`console agent messages` and `console agent say` ask the same way, and first what the account has turned off, at its own console: where that cannot be read, they ask no other.

- **Whom its own console knows, by any workspace asked of, no other is asked of**, and nothing waits for one: at Discord, where an account has one id in every server, a supervisor is one in the other console's server too.
  A look at more than a hundred accounts at once asks in parts, and each part goes by what is asked of in it.
- **A console is asked of a workspace first**, by no account anybody has, and who writes there only where it is told of that workspace: it learns of no other who writes to the account.
  What it said of a workspace is gone by for an hour, or for ten minutes where it is told nothing of it.
- **It speaks for that workspace alone.**
  That it knows nobody for a writer says nothing of them in another server, where they wake the account as before the sign-in there.
- **Of whoever writes directly at Discord, in no server,** each is asked in the servers it is told of, since a member of it could not reach the account at once otherwise.
  So it learns that such an account wrote to this one, and when, where the account's own console does not know them.
  That they are a member there counts; that they are none, or that it did not say, does not.
- **The line says what that console knows, by its host**: `(@kim at console.example.com, a member there, no supervisor of yours)`, `an administrator there` where the account sees that they are one, `an agent account there`, or `(no member console.example.com knows)`.
  A supervisor of the account it never says, whatever that console answers: only its own console does.
- **Each console speaks for its own members.**
  That one knows nobody for a writer says nothing against another that does: in a server several workspaces share, a member of any of them is a member.
  Where two know them, the line says each for itself.
- **A member there wakes the account at once, within the bounds outsiders have** ([messenger-outsiders.md](messenger-outsiders.md), "The bounds"): so many an hour of one writer and a day of all, and past them gathered; and like whoever the account takes with `--now`, once they are done writing and no turn is under way.
  They are guests of its own organization all the same.
  A member the account's own console knows has no bound, nor has a full member of the account's own workspace at Slack, whatever another console says of them.
- **Whoever is no member of any** that is told of the workspace is outside there, as at home: gathered at Discord, and at Slack where Slack says a guest or another workspace's.
- **One that is told of the workspace and does not answer** leaves the writer outside there until it does, and is asked again a minute later: `(console.example.com did not say who)`.
  Where the command keeps two sign-ins at one console, the one it takes speaks for it.

**One server that several workspaces share** needs nothing of its own.
Each workspace is told of the server by its own messenger plugin, linked with it by an application of its own, since the messenger hands what is pressed to one address of an application's.
Each agent account has one bot, which whoever keeps the server lets in; they need be a member of no console.
Two bots of two workspaces that answer each other wake one another within the bounds above, and those of one workspace as its members do.

How another console's own agent accounts see this one is that console's to know: an instruction of their manager's counts at a messenger only where it is told whose account wrote, which its messenger plugin says of the accounts that were linked.
`console agent tell` needs no link: that console knows by the sign-in who tells.

## What another console can do at the worst

Anybody may run a console, and somebody may talk an account into signing in at theirs.
What such a console answers is untrusted, and all it can do by it is have the agent look, as often a day as the account's settings let whoever is outside its console.

- No word of its own reaches the agent unasked: a kind this package has no name for is counted as `other`, and an account's name is said only where it is spelled as one.
- It moves nothing of the runner: no setting, no stop, no version to install, no secret and no file is taken from it, and what it says of its own version is held to it alone.
- It is sent the sign-in it gave, and never another's, nor what other consoles there are.
  It learns when the account's runner is up and the ids of the messenger workspaces it hears from, and by saying that it is told of one, who writes to the account there whom its own console does not know.
- An answer is given up after twenty seconds or a mebibyte, a refusal's too, whatever of the command reads it, and it is asked one request at a time.
- It may say that somebody at a messenger is its member who is not: they then wake the account at once as often as one outsider may, and by the line are no supervisor of it.
- It may say that it is told of a workspace and knows nobody there: whoever the account's own console is told nothing of is then outside in that workspace, and what they write is handed over gathered.
  The account has it asked no more with `--off`, or takes one writer at once with `console agent hear <source>:<id> --now`.

## Where it is seen

The runner says with its heartbeat how the source stands, as it does of a messenger's: `consoles`, connected or waiting, with each console by its host, the account's name there, the day the command was signed in, and what is wrong where something is.
The account's page and `console agent <handle>` show it to its supervisors: `consoles connected since ..., console.example.com (octomira, 2026-12-01)`.
Of a token nothing is said, not that it is one.
At the other console the account's agent stands among the member's connected agents, as any member's does, and the member or an administrator ends it there.
