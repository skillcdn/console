# Decisions: an agent account at Discord

Discord as a messenger: one application's bot for an agent account and its connection, what wakes it there, how it answers, and the status and the typing it shows.
What holds at every messenger, what wakes an account and what a wake carries, whose account wrote, where the account listens, how it answers and the status a runner decides, is in [messenger.md](messenger.md).
How these pages are kept is in [README.md](README.md).

## ADR-0322: An agent account is at Discord as the bot of an app of its own, heard over the gateway

An agent account is at Discord as the bot of one app made for it, whose token the account keeps in its own store as it keeps its other secrets.
The `discord` wake source hears what the bot may see over the bot's one connection to Discord's gateway, goes on with a session wherever Discord lets it, and, refused for good, says so on the account's page and tries again five minutes on.
Every call of the bot goes through one module that keeps to the limits Discord names, and nothing of a session is kept on disk.
What wakes the account there is what Discord notifies a member of (ADR-0191), and every message of a thread it follows: one the bot is a member of, which it joins where the account says so or where it is named, followed from that message on.
No channel is heard whole: what is written in one without naming the account is gathered where the account follows the channel (ADR-0323).
Why: Discord hands a program the token of a bot and of no member, and tells of a message over the gateway alone; a bot of its own gives an account a name, a status and a direct conversation as a member has, and a token that lets go of that account and no other.
A bot is sent every message it may read, so what a member is notified of is the measure of what was said to it; a thread's members are Discord's own record of who follows it, shown to everyone and kept from one runner to the next.
Rejected: one app for every account of a workspace, by which an account is nobody at Discord and one token speaks for all of them; Discord's calls to an address of the runner's, which carry no message and take a machine the internet reaches;
a session kept across restarts of the runner, a credential on disk for a session Discord ends as the runner closes it;
a list of followed threads kept by the source, a second record beside Discord's own; every message the bot reads waking it, a turn for each word of a busy server.
Spec: [runner/discord.md](../specs/runner/discord.md), "The `discord` wake source", "The Discord app's token, and the connection", "Which Discord messages wake the agent" and "Where the account listens at Discord"; [runner/discord-wake-text.md](../specs/runner/discord-wake-text.md), "What a wake from Discord says".

## ADR-0326: At Discord the agent chooses a reply or a thread, and long words go as several messages

At Discord the account's own command sends where it is told to: to a message as a reply that calls its writer, into a thread as a message, and into a thread it opens only where the agent asks for one by a name, from a message, under a channel, or private with the accounts its words name.
Words longer than a message of Discord go as several, in order, cut at a line and never within a block of code left open; where one is refused, the command says how many stand and keeps the rest to send after them.
A messenger where a reply is the thread, Slack, refuses a thread asked for by a name.
Why: at Discord a reply and a thread are two things, and which one serves is a judgment of the talk that only the agent has; a thread nobody wanted stays in a channel's list, and a bot does not take one away.
A message there holds a sixth of what one sending takes, and an agent that cuts its own answer spends its turn on that and cuts worse than a rule does.
Rejected: a thread opened by the source for every answer in a channel, as a reply is at Slack; words past a message refused, or sent as a file;
the check at sending read over a whole channel where a message is answered outside a thread, which refuses nearly every answer in a busy one.
Spec: [runner/discord-status-and-sending.md](../specs/runner/discord-status-and-sending.md), "Sending and reading at Discord".

## ADR-0327: At Discord a status is the words beside the bot's name, and the bot types for half a minute

The `discord` wake source shows how its agent stands (ADR-0170) as the words of the bot's own status, the state's emoji among them since Discord lets no bot set the status's own, sent over the connection it listens on: its listening and its showing find that connection by what the source keeps, and what a wake source is stays as it was.
Where a message is on its way to the agent, the bot is shown as typing for the first half minute and no longer, and not once the agent is said to be at work.
Why: Discord takes a bot's presence over the gateway alone, and shows nothing of a bot between a message and its answer; whoever wrote sees at once that the message was heard.
Rejected: the sign of typing kept up through a turn, which says for minutes that an answer is seconds away; the connection handed to whatever shows a status, a change to every source's contract for one messenger.
Spec: [runner/discord-status-and-sending.md](../specs/runner/discord-status-and-sending.md), "The agent's status at Discord".
