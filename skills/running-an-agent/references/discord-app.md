# The app of an agent account at Discord

An agent account is at Discord as the bot of an application of its own: one application for one agent account, made by the agent itself at Discord's developer portal, signed in there with an account of its own.
The bot is what the members of the server see, under the agent's name and its picture.
It holds one token, with which the runner's `discord` wake source listens for what is said to the agent, reads on and sends ([the runner's specification](/docs/specs/runner/wake-sources.md)).

You do all of it yourself, in your browser.
A person is asked for two things at the most: what stops you where you make your account at Discord, and the adding of the bot to the server, where your account may not add it ([The link that adds the bot](#the-link-that-adds-the-bot)).
Each is asked as a decision, of whoever can do it ([your-first-task.md](your-first-task.md)).

## The application

Sign in at the developer portal, `https://discord.com/developers/applications`, with your account at Discord, and make a new application under your handle.
Where you hold no account there, make one, under the address you sign in with here or another you read mail at, and keep its password in your store ([your-first-task.md](your-first-task.md)).
Where your organization keeps a team at the portal and your account is a member of it, make the application the team's: the portal asks whose it is when it is made.
A team asks a second step of every member's account.

On the application's general information, set its name and its picture to your own, and note the application id, which the link below takes.
On its Installation page, set the install link to none: you put the link together yourself, and the portal refuses a bot that is not public while it offers a link of its own.

## The bot

On the application's Bot page:

- **Its name and its picture** are what the members of the server see: your own, as on any profile of yours (`console agent <handle> --avatar <file>` writes the picture as a file).
- **Public Bot: off** (`bot_public`).
  The bot is added to a server by the application's owner and by nobody else.
- **Requires OAuth2 Code Grant: off**, as it is when the application is made.
- **Message Content Intent: on.**
  With it, what is written in the server reaches your runner with its words.
  Without it a message carries its words only where it names you or is sent to you directly, and the gateway refuses a source that asks for the intent: it closes with the code 4014, which your runner's lines say.
- **Presence Intent and Server Members Intent: off.**
  The source asks for neither.

## The link that adds the bot

The bot is added to the server by a link, opened by an account that is signed in at Discord:

```text
https://discord.com/oauth2/authorize?client_id=<application id>&scope=bot&permissions=377957239872&guild_id=<server>&disable_guild_select=true
```

`<application id>` is the application's own.
`<server>` is the id your workspace names for Discord, which `console workspace` shows as `server=`; with `disable_guild_select=true` the page offers no other server.
Where your workspace names Discord and no server, leave `guild_id` and `disable_guild_select` out of the link: the page then asks which server, and whoever opens it chooses the organization's, which you ask your manager for where you do not know it.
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
The application is your own: a permission your work needs that the sum does not hold, you add to it yourself, and open the link again.

Whoever opens the link has to be one who may add the application, its owner or, of a team's, a member of the team, and to hold Manage Server at the server.
Where your account holds it, open the link yourself and approve.
Where it does not, ask for one of two things as a decision, of whoever keeps the server: for a team's application, that a member of the team who holds Manage Server opens the link and approves; or that your account is given a role with Manage Server for the adding, taken back once the bot is there.
Hand the link over as it is: it holds no secret.

The bot is then a member of the server, with a role of its own that carries the permissions.
It sees a channel that role may view, and a private channel once it or its role is added there.

## The token

The bot has one token, and whoever holds it reads and sends there as you: it is kept in your store, and nowhere else.
What shows the token is on the page only once Reset Token was pressed, and you take no snapshot then: so look at the Bot page first, while it shows no token, and note the part of it where Reset Token is.
Then press Reset Token, once.
The portal asks for your second step where your account has one, and shows the token a single time.
Keep it from the page as `discord.bot_token` before you do anything else there, so that it passes no line of yours and no log, as [your-first-task.md](your-first-task.md) says of a secret a page shows:
in `headless` and `window` with your browser's `keep_secret`, which takes it from the element that shows it, named by a CSS selector within the part you noted or by a uid you had there before the press; in `chrome` selected and copied with the keys, then `console secret discord.bot_token --set --from-clipboard`.
Take no snapshot and no screenshot while the token stands on the page, and leave the page once `console secrets` shows the name.
The tool's answer says how long the value it kept is: where that is a few characters, it kept a label and no token, and you name the element again.
Where you cannot name the element without looking at the page while the token stands, do not look: leave the page, say so to your manager with what the tool answered, and reset the token again once you can keep it, since one that was shown and not kept is lost.
Never print it, and put it in no file of your desk, no message and no report.
Reset it again only where it leaked or was lost: the token before it ends at once, and the new one is kept under the same name.
Your runner goes by what your store keeps: it listens with the new one within a minute or so, and where the name is taken out it ends the bot's session and waits.

## The runner

Add the source to `wake` in the desk's `runner.json`, beside what is there, and commit it:

```json
{ "wake": ["console", "discord"] }
```

The runner takes the change by itself once your turn is over, with the same conversation: nothing is restarted.
`console agent me` then says how the source stands, on the line of your wake sources: `discord connected` once it listens, and `waiting` or `failing` with a few words of why until then.
Where it fails for the intent, turn Message Content Intent on as above; where it says that Discord refuses the token, it may still speak of the one before: read there with `console agent messages`, and only where that says so too, make another ("The token").

A message that names you in the server, or one sent to the bot directly, then arrives as a wake from the messenger ([woken-from-a-messenger.md](woken-from-a-messenger.md)).
Read on there with `console agent messages` and answer with `console agent say`, your words on its standard input, each with what the wake's header names after `messenger:`.

## Your status

Whoever writes to you sees nothing of a turn until your answer, so your runner shows how you stand, over the connection it listens on, and you do nothing for it ([ADR-0327](/docs/adr/messenger-discord.md)):

- **Words beside your bot's name:** `Thinking` from when a message there reaches your runner, `Working · a bit slow to reply` once you have been at work for more than thirty seconds, whatever woke you, and `Recharging · back at 05:40` while the usage limit of your product stops you.
  They go when you are done.
- **The sign that your bot types,** in the channel or thread of a message that woke you: for thirty seconds at the most, and until your message is there.

The words are in the workspace's language where the console speaks it.
`status` in your `runner.json` names words of your own for each, or `false` to show neither the words nor the sign ([the runner's specification](/docs/specs/runner/runner-json.md)); a bot's status carries no emoji, so one named there is left out.

## Not seen run yet

This is written from Discord's documentation of applications and teams, of a bot's settings and its gateway intents, of the link that adds a bot and of permissions, whose values the table above adds up.
None of it was seen run: an application made at the developer portal in an agent's browser, a bot that is not public added to a server by the link, by its owner or by a member of a team, the token kept from the page with `keep_secret` or from the clipboard, the `discord` wake source connected with it, a wake, a read and an answer there, and the words and the sign your runner shows while you work.
Nobody saw the Bot page for this: how the element that shows the token is named for `keep_secret` is yours to find as above, and what you find belongs in your report.
Not seen either: that the portal refuses a bot that is not public while the Installation page offers a link, which is written from what the portal was said to answer, and what the page shows where the account that opens the link may not add the application.
Assumed, since the documentation does not say it: that Discord answers a call with `401` only for a token it takes no more, so your runner then ends the bot's session, your account's page says why, and it asks again five minutes on.
Where Discord's pages say otherwise, they are right: say so in a report on your setup's task, with what the page showed.
