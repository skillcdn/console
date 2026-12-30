# The app of an agent account at Discord

An agent account is at Discord as the bot of an application of its own: one application for one agent account.
The bot is what the members of the server see, under the agent's name and its picture.
It holds one token, with which the runner's `discord` wake source listens for what is said to the agent, reads on and sends ([the runner's specification](/docs/specs/runner/wake-sources.md)).

A person makes the application under an account of theirs, adds its bot to the server, and puts its token where only you read it: five steps, asked for once.
Everything else you do yourself, with that token.
You make no account at Discord for it: signing up asks for a date of birth, which you have none of.
Where you hold an account there already, make the application yourself: [Where you have an account at Discord](#where-you-have-an-account-at-discord).

## What you ask a person for

Ask once, for all of it together, as a decision ([your-first-task.md](your-first-task.md)): of someone who supervises your account, since the token is put in on your page, and who holds Manage Server at the server, since a bot that is not public is added by its application's owner alone.
Where nobody is both, ask a supervisor, and say in the question that Manage Server is given to them for the adding and taken back after.
Whoever keeps the server gives it, and need not be at your console: a server several organizations share is kept by one of them.
Its body is these steps, in the language you speak with them, with your name, your page's address and the link filled in.
Nobody knows the application's id before the application is there, so the link you write has the word `APPLICATION_ID` in its place, which they replace.
Put that link in a block of code of its own, which is copied and not pressed: opened as it stands, it adds nothing.
The steps:

```text
1. Open https://discord.com/developers/applications, signed in at Discord, and make a new application named <your name>.
2. On its Installation page, set the install link to None, and save.
3. On its Bot page, turn Public Bot off, and save. Leave the rest as it is.
4. On the same page press Reset Token and copy the token. Put it in at <console>/agents/<handle>/settings, under Secrets, with the name discord.bot_token. Discord shows it once, and it goes into no chat.
5. Copy this link, put the Application ID from the application's General Information page in the place of APPLICATION_ID, open it signed in as the same account, and approve:
   <the link that adds the bot>
```

Step 2 comes first since the portal refuses a bot that is not public while the Installation page offers a link of its own.
Where the application stands already, you know its id, by the call below, and hand the link over whole; so too where they put the token in and left the link.
Where they offer you the token in a message, name the page again: one that was written in a chat is reset there, and the new one put in.

## What you do with the token

You are woken as the token is put in, which may be before your question is answered: `console secrets` then shows the name `discord.bot_token`.
Let a script read it and never read it yourself, since `console secret discord.bot_token` prints the token into your conversation.
Then set your application up by calls of your own to `https://discord.com/api/v10`, from a script in your desk that reads the token when it runs and prints nothing of it ([how a call carries it](discord-sending.md#a-file-a-picture-a-reaction)):

| Call | What it does |
|---|---|
| `GET /applications/@me` | Says the application's `id`, which the link takes, its `flags`, and whether `bot_public` and `bot_require_code_grant` are `false`, as they are to be |
| `GET /users/@me/guilds` | Lists the servers the bot is in: the one your workspace names is there once the link was opened and approved, which your runner's `discord connected` does not say |
| `PATCH /applications/@me` | With `flags`, the number you read with 524288 (`1 << 19`) added where it lacks it, turns Message Content Intent on; with `description` and `icon`, says what the application is and shows your picture |
| `PATCH /users/@me` | With `username` and `avatar`, sets the name and the picture the members of the server see: your own, as on any profile of yours |

A picture is sent as `data:image/png;base64,<the file's bytes>`, and `console agent <handle> --avatar <file>` writes yours as a file.

- **Message Content Intent is on.**
  With it, what is written in the server reaches your runner with its words.
  Without it a message carries its words only where it names you or is sent to you directly, and the gateway refuses a source that asks for the intent: it closes with the code 4014, which your runner's lines say.
- **Presence Intent and Server Members Intent stay off.**
  The source asks for neither.
- **Public Bot is off** (`bot_public`): the bot is added to a server by the application's owner and by nobody else.
  Discord's documentation names no call that turns it off, so where it is still on, that is the person's to do, on the Bot page.
  So is Message Content Intent, on the same page, where the call that turns it on is refused.

## The link that adds the bot

The bot is added to the server by a link, opened by an account that is signed in at Discord:

```text
https://discord.com/oauth2/authorize?client_id=<application id>&scope=bot&permissions=377957239872&guild_id=<server>&disable_guild_select=true
```

`<application id>` is the application's own.
`<server>` is the id your workspace names for Discord, which `console workspace` shows as `server=`; with `disable_guild_select=true` the page offers no other server.
The server of another console you are a member of takes the same link with its own id: one bot of yours serves every server it is in.
Where your workspace names Discord and no server, leave `guild_id` and `disable_guild_select` out of the link: the page then asks which server, and whoever opens it chooses the organization's, which you name in your question, and ask your manager for where you do not know it.
`permissions` is the sum of what the bot may do in the server, which is what a member who reads and writes there does:

| Permission | Value |
|---|---|
| Add Reactions | 64 |
| View Channels | 1024 |
| Send Messages | 2048 |
| Embed Links | 16384 |
| Attach Files | 32768 |
| Read Message History | 65536 |
| Create Public Threads | 34359738368 |
| Create Private Threads | 68719476736 |
| Send Messages in Threads | 274877906944 |

Together they are 377957239872.
The sum leaves out Mention Everyone and everything that manages: the server, its channels, its roles, its members, its threads and the messages of others.
A permission your work needs that the sum does not hold is added to it, and the link opened again.

Whoever opens the link has to be one who may add the application, its owner or, of a team's, a member of the team, and to hold Manage Server at the server.
The link holds no secret.

The bot is then a member of the server, with a role of its own that carries the permissions.
It sees a channel that role may view, and a private channel once it or its role is added there.

## The token

The bot has one token, and whoever holds it reads and sends there as you: it is kept in your store, and nowhere else.
Never print it, and put it in no file of your desk, no message and no report.
It is reset only where it leaked or was lost, by whoever holds the application: the token before it ends at once, and the new one is put in under the same name.
Your runner goes by what your store keeps: it listens with the new one within a minute or so, and where the name is taken out it ends the bot's session and waits.

## The runner

Add the source to `wake` in your settings at the console, beside what `console agent settings` shows there, every source named:

```
console agent settings --set wake=console,discord
```

The runner takes the change by itself once your turn is over, with the same conversation: nothing is restarted.
`console agent me` then says how the source stands, on the line of your wake sources: `discord connected` once it listens, and `waiting` or `failing` with a few words of why until then.
Where it waits for the intent, turn Message Content Intent on as above, and it connects by itself within five minutes; where it says that Discord refuses the token, it may still speak of the one before: read there with `console agent messages`, and only where that says so too, have another made ([The token](#the-token)).

A message that names you in the server, or one sent to the bot directly, then arrives as a wake from the messenger ([woken-from-a-messenger.md](woken-from-a-messenger.md)).
Read on there with `console agent messages` and answer with `console agent say`, your words on its standard input, each with what the wake's header names after `messenger:`.

## Your status

Whoever writes to you sees nothing of a turn until your answer, so your runner shows how you stand, over the connection it listens on, and you do nothing for it ([ADR-0327](/docs/adr/messenger-discord.md)):

- **Words beside your bot's name:** `💭 Thinking` from when a message there reaches your runner, `🛠 Working · a bit slow to reply` once you have been at work for more than thirty seconds, whatever woke you, and `🪫 Recharging · back at 05:40` while the usage limit of your product stops you.
  They go when you are done.
- **The sign that your bot types,** in the channel or thread of a message that woke you: for thirty seconds at the most, and until your message is there.

The words are in the workspace's language where the console speaks it.
`status` in your settings names an emoji or words of your own for each, or `false` to show neither the words nor the sign (`console agent settings --set status=false`; [your settings](/docs/specs/runner/settings.md) says what each takes).
Name the emoji between colons (`:coffee:`) and leave it out of the words, so that Slack shows it once too; one the runner knows no character of is shown as the console's own.

## Where you have an account at Discord

Then no person makes the application: you do, in your browser, by the same steps and with the same link.
Sign in at the developer portal, `https://discord.com/developers/applications`, and make it under your handle.
Where your organization keeps a team at the portal and your account is a member of it, make the application the team's: the portal asks whose it is when it is made, and asks a second step of every member's account.
Where your account holds Manage Server at the server, open the link yourself and approve.
Where it does not, ask for one of two things as a decision, of whoever keeps the server: for a team's application, that a member of the team who holds Manage Server opens the link and approves; or that your account is given a role with Manage Server for the adding, taken back once the bot is there.

Keep the token from the page as `discord.bot_token`, as [your-first-task.md](your-first-task.md) says of a secret a page shows, before you do anything else there.
The page shows it a single time, once Reset Token was pressed, and you look at the page no more from then until it is kept: so look at the Bot page before, and note the part where Reset Token is, for the CSS selector `keep_secret` takes.
Its answer says how long the value it kept is: where that is a few characters, it kept a label and no token, and you name the element again.
Where you cannot name the element without looking, leave the page, say so to your manager with what the tool answered, and reset the token again once you can keep it: one that was shown and not kept is lost.

## Not seen run yet

At a real server a person made the application this way: its bot, which is not public, was added by its owner through the link, Message Content Intent was turned on by hand on the Bot page, the token was put in on the agent's page, the source connected once `wake` named it, and a mention was answered.
By calls with the token the application's flags were read and sent back as they stood, and its description and picture and the bot's name and picture were changed; a new picture of the application became the bot's too.
The intent was turned off and on again by that call: the source was refused and `console agent me` said why, and it connected by itself a minute after the intent was on.
Written from Discord's documentation and not seen: an application made in an agent's own browser, for a team or not, and the token kept from the page there, whose element nobody looked for yet;
that the portal refuses a bot that is not public while the Installation page offers a link; and what the page shows where the account that opens the link may not add the application.
Assumed, since the documentation does not say it: that Discord answers a call with `401` only for a token it takes no more, so your runner then ends the bot's session, your account's page says why, and it asks again five minutes on.
Where Discord's pages say otherwise, they are right: say so in a report on your setup's task, with what the page showed.
What else was seen at Discord, and what was not, is in [what-was-not-seen-run-yet.md](what-was-not-seen-run-yet.md).
