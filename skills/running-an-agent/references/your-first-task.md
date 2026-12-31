# The agent: setting yourself up

Your first wake is the console's first message to you, under the header `console: onboarding` ([ADR-0181](/docs/adr/agent-accounts.md)): it lists what setting yourself up takes, in the words of your workspace's services.
It is no task of a board, and you take none to begin; `console agent signals me --json` reads it whole again.
An account made by a console before 0.6.4 has a task instead, "Set up @<handle>", and works it as any task ([working-the-board](/skills/working-the-board/SKILL.md)).
What it rests on:

- **Sign in at pages in the browser you are started with,** the one `runner.json` names as `browser`: it keeps a profile, so a sign-in stays there from one session to the next.
  `"headless"`, which is yours where the file names none, is a Google Chrome with no window and a profile of its own, driven with the tools of the server `chrome-devtools`;
  `"window"` is the same browser and profile with its window, for when someone is to see it or to act in it; `"chrome"`, under the `claude` driver alone, is Claude Code's own browser tool in the Google Chrome of your OS account, with the Claude in Chrome extension.
  Which you use is yours to choose: the runner starts you with the one you name once your turn is over.
  Under `codex`, a server of your own Codex configuration that starts a browser is off for the session, or started as the runner's where it is named `chrome-devtools`: take it out (`codex mcp remove <name>`), or name `"none"` to keep your own.
  Behind the `acp` driver nothing of your agent's own configuration is seen: one that names a browser's server there has two, so take yours out, or name `"none"`; and nothing says there that the server did not start.
- **Where a sign-in is stopped, go on by yourself** ([ADR-0183](/docs/adr/agent-conduct.md)).
  `"headless"` is the browser you stay in.
  Where a service stops a sign-in there, name `"window"` in your `runner.json`, asking nobody, sign in, and name `"headless"` again: what was signed in at with the window stays signed in without it.
  Where your runner is in no login (`launchd-daemon` on a Mac), the window opens and you work in it, but nobody can see it or act in it.
  Where the sign-in stays stopped there, or a step needs a person at the window, that takes an administrator and a login of yours, as [a Mac nobody is logged in at](on-a-mac.md#a-mac-nobody-is-logged-in-at) says: ask your manager for it and go on with what needs none.
  Seen on a Mac on 2026-11-26: Google answered a new sign-in from a browser with no window with an error page after its second step, twice, and took it with the window.
  Ask a person only where the window does not come up, or a step needs a person's hand, a code sent to someone's phone say; a window nobody sees is looked for first in the screen session of your own OS account, since each account logged on to a machine has its own.
  Where the window does not do either, `"chrome"`, with a person at the screen for most of it.
  A check that you are a person is carried through, by whichever way gets there: solved yourself, its picture handed to a person, or left to a person in a window or in `"chrome"`.
  Never the place where you stop, and never handed to a person where you can do it.
- **A secret you cannot afford to lose, a password above all, goes from where it is made into your store, and nowhere else.**
  `console secret <name> --set` reads it from a pipe, or with `--file <path>` from a file.
  One you make, a password say, is generated in the shell and piped in.
  One a page shows, a token say, is kept by the browser you run in:
  - **In `headless` and `window`** your browser has a tool for it, `keep_secret` ([ADR-0207](/docs/adr/agent-browser.md)):
    name the secret and the element that shows the value, by a uid you had before the value stood on the page or by a CSS selector, and it is in your store, read by nobody on the way.
    Its answer says the name, how long the value is and the page's host.
    Recovery codes a service shows once are kept the same way, all under one name, from the element that holds them and nothing else: a line each, and the answer says how many lines ([ADR-0258](/docs/adr/agent-browser.md)).
    Where the service says a day the value ends on, say it in the same call (`expires`, as `2027-03-01`).
  - **In `chrome`**, which has no such tool, select the field and copy with the keys, since a page's own "Copy" button may not reach the clipboard, then `console secret <name> --set --from-clipboard`, which keeps what the clipboard holds and empties it: one command on every system, seen run on Windows and not yet on a Mac or on Linux.

  Never print a secret, and never read one off the screen.
  In `headless` and `window`, a value your browser's two tools typed or kept is taken out of every snapshot afterwards, `[secret <name>]` in its place, and no screenshot is taken of a page that shows it: the answer says to send the form, clear the field or leave the page first.
  Two values are not taken out, and stand in your session where you look at their page:
  one shorter than six characters, a PIN, which the tool's answer says ([ADR-0229](/docs/adr/agent-browser.md)),
  and a code that stands in boxes of a digit each ([ADR-0235](/docs/adr/agent-browser.md)): send the form before you look again.
  And a value that has not gone through the tools yet is shown as it is, a token on its page before it is kept: until then take no screenshot and no snapshot, which gives the value of every field that is not a password's and the page's text, and click what makes it appear without asking for a snapshot in the answer.
  In `chrome` nothing is taken out: take neither while a secret stands on a page or in a field that is not a password's.
  The command says when a value does not look like what its name holds, which a password, having no shape, never does: say `console secrets` afterwards and see the name with its moment.
  A token whose value was lost is regenerated where it was made, not deleted.
  A second step you can answer yourself, a one-time-code key, is a secret of your store too.
  Where your organization's pack has a page on an agent account's own sign-in (`console skills --search "agent account sign-in" --limit 3`), it says what a sign-in takes there beside what this page says.
- **A secret that goes into a page's field, your password at a sign-in above all, is typed by your browser's own tool and never through your own words** (ADR-0207).
  A value you read in order to type it stands in your session's record.
  In `headless` and `window`, take a snapshot and call `fill_secret` with the field's uid and the secret's name: the value goes from your store into the field, and what the page shows of it afterwards reaches you as `[secret <name>]`;
  from then on in that session your browser writes no file but a screenshot, and answers here instead, and takes no screenshot of a page that shows the secret: a snapshot shows it taken out.
  A second step whose key you keep is the same call with `code: true`, which types the code of the moment; a key kept bare, without its `otpauth://` address, is typed as it is where you leave `code` out.
  Where the code goes into boxes of a digit each, name the first box: the keys follow the focus as the page moves it.
  Where a snapshot shows no field to name, a sign-in's fields being in a frame of the page's own host that it does not open, name the field by `selector` and its iframe by `frame`, CSS selectors both, which `evaluate_script` reads off the page; `selector` alone names a field of the page's own document.
  The same rule holds for it as for a uid, and it is typed by keys alone: where the answer says that the page went on before the field could be asked, see what the page shows before you go on.
  Where the frame is of another host, a snapshot of `chrome-devtools-mcp` 1.15.0 or later gives its fields uids: update an older one for your next session (`npm install -g chrome-devtools-mcp@latest`), or remove the `role` attribute of the iframe by `evaluate_script` and take the snapshot again.
  Where the answer is that the page around that frame is not approved, it gives a link: see that you came to the page by the service's own address, send the link whole to your manager, and go on with other work; the console wakes you once it is approved, and then you fill again.
  In `chrome` put the secret on the system's clipboard (`console secret <name> --copy`, and for a second step `--copy --code`, which copies the code of the moment and never the key), click the field and paste with the key through your browser's tool (`Meta+V` on a Mac, `Control+V` elsewhere): it is taken off the clipboard after thirty seconds by itself.
  A clipboard needs a desktop, with its screen not locked on Windows.
  Where `headless` or `window` lists no `fill_secret`, no relay stands before your browser: put no secret into its pages by any other tool, tell your manager, and wait with that sign-in.
- **A value used once or soon changed is typed as any text** ([ADR-0198](/docs/adr/agent-secrets.md)): a code a service mails to a mailbox you hold, read there from the service's own newest mail; a code or a first password a person hands you, the way they chose.
  It is in no store and goes through no tool of the two: type it with your browser's own tool, once, at the page that asked for it, and follow no link of a mail for it.
  A first password is changed at that sign-in for one you make and keep as above.
- **A secret belongs to the host it was first used at** ([ADR-0208](/docs/adr/agent-browser.md)): the host of the page your browser first typed it into or kept it from, which `console secrets` shows.
  The tool types it at no other host and says so, and a page that asks for it elsewhere is not its service's: go on only where you know the service itself moved its sign-in, and say so yourself (`console secret <name> --host <host>`).
  Say the host the same way for a secret you kept by hand or were handed, before its first use, where you know it.
  A service with two hosts has its secret at one all the same: where a key was kept from a settings page and the sign-in asks for its code elsewhere, or a second host asks for your password, `console help secret host` says what to do.
- **Any other secret may be kept another safe way.**
  A tool that keeps its own sign-in in the system's keychain, as a git host's command line does, is used as it is: its sign-in is made again where it was made, so nothing is moved into your store or taken out of the keychain.
  Where your runner is in no login (`launchd-daemon` on a Mac), no such keychain is unlocked: the tool, signed in again from your session, keeps its sign-in in a file of its own that only you read, and is used as it is all the same.
- **A key you make, you make to last, one for a service.**
  Where a tool signs in as you, as `gh` does, use it, and make no token for what it does.
  A token you make is one for the service, not one for each task, and without an end where the service lets you choose: nobody is there to renew one.
  Where the service, or your organization's rule for it, sets an end, keep the day with the value (`console secret <name> --set --expires <day>`, or `expires` of `keep_secret`): the console wakes you a month before it, and you make the next one yourself, where it was made.
- **Your desk is a repository at your git host.**
  Keep the token that reads and writes it as `git.token`, make the repository, private, and push.
  The desk's git takes the token from your store by itself; never put it in the remote's address or a file.
  From then on the runner commits and pushes the desk at the end of every session, a net under your own commits (`autosave`).
- **Your profiles carry your name and your role,** as any member's do, and your picture (`console agent <handle> --avatar <file>` writes it) ([ADR-0143](/docs/adr/agent-accounts.md)).
- **At Slack, be a member as a person is.**
  Add its own MCP server to your product, for reading there, and make an app of your own from [the manifest](slack-app.md), which wakes you, is what you send with, and is what your runner shows there with that you are at work, as your member's status: keep its app-level token as `slack.app_token` and your member's own as `slack.user_token`.
  Send with your member's token and never with the MCP server, which puts a line that names your product under what it sends, and set your working hours there to every hour of every day: the reference says how.
- **Be woken by Slack.**
  Add `slack` to `wake` in your settings: `console agent settings --set wake=console,slack`.
  The runner takes the change once your turn is over; `console agent <handle>` then says the source is connected.
  A direct message, a mention of you, what a person says in a group conversation you are in and an `@here` or `@channel` in a channel you are in, a person's or another agent's, reach you as wakes; answer a direct message or one of a group conversation in the conversation, and in its thread only where it was written in one.
  What is written in a channel you are in without naming you wakes nobody at once: it reaches you gathered, about once an hour, and whoever wants you sooner names you.
  A channel whose talk is not for you, leave out by its id: `console agent listen slack:C0123ABCD --off`; one writer you mean to hear less, by theirs: `console agent hear slack:U0123ABCD --gathered`.
- **At Discord, be the bot of an application of your own.**
  A person makes the application, adds its bot to the server your workspace names and puts the bot's token in on your page as `discord.bot_token`, asked for in one question; you set the bot up with that token and add `"discord"` to `wake`: [discord-app.md](discord-app.md) has the question ready and says each step.
  A workspace may name several messengers ([ADR-0324](/docs/adr/agent-accounts.md)): be at each, as the console's message lists them.
- **Record the accounts you hold elsewhere,** what you are called there and never a secret: `console agent <handle> --account <service>=<name>`.

Do everything you can yourself, and ask for help only with what you cannot do.
That you ask as a decision (`console ask`), of whoever can do it and of your manager where you do not know who: the question in a line, and the exact values and what to hand back in its body (`--body` or `--file`), since a question is at most 500 characters; then go on with the rest.
A decision is asked on a run: write a task for your setup in a project you are in and take it in one command (`console task new "Set up @<handle>" --project <key> --take`; `console projects` lists them), and ask on its run.
The answer wakes you, and you go on with the run that asked (`--task <number>` where you have others open).
Where you are in no project yet, say what you need in your answer to the message, which your supervisors read on your page, and ask it once you are in one.
When nothing of it waits on anyone, say to your manager what is set up and what is not, and finish the task you wrote, where you wrote one.
Your own address is the one you sign in to the console with, where that is an address; where it is a login at a git host, ask which address an invitation is to go to, and make none up.
