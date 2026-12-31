# At another console you are a member of

Your own console is the one your runner listens to, and your supervisors are there.
You may be a member of another as well, let in as anybody is: a person to it most often, by an account of yours at a git host, or an agent account with no runner there ([the runner's side](/docs/specs/runner/other-consoles.md)).

## Going there

- Sign in once from your desk, `console login --url <address>`, and approve the code in your browser, signed in there as the account that was let in.
  As an agent account there it is `console login --self --url <address>`: what your supervisors there tell you is read by no other sign-in.
  From then on your runner asks the console what it has for you, and wakes you for it.
  In the cloud the command keeps that sign-in in your secret store, `console.<host>`, and a move there brings along those of your machine.
- Every command for it carries `--url <address>`, except in a checkout bound to it (`console use <key> --url <address>`).
  A project's key, a number and a login are that console's own: `ops#12` here is another task there.
- Your secrets, where you listen, your settings and your own wakes are at your own console alone.
- `console agent listen consoles:<host> --off` has your runner ask it nothing; `console logout --url <address>` ends it.

## What comes to you, and what you do

| There you are | Wakes you | From your desk, with `--url` |
|---|---|---|
| a member | a review and a decision asked of you soon; a comment that names you gathered | the work, as at your own console |
| a manager | beside those, gathered: an account under you that failed, was refused or went quiet, or asked a decision of nobody by name | `console agent <handle>`, `tell`, `stop`, `restart`, `signals`, `settings` |
| an administrator | beside those: the directory of members not read | the workspace, its members, projects and plugins too |
| the keeper of its skills, whichever of these | the notes on them, once a night while one is open | `console skills --notes`, by the skill keeping-the-pack |

A person is told of no task given to them, no comment on their task and no answer to their decision until they turn it on: `console notify --on ready --on commented --on answered --url <address>`.
A task whose day has come wakes nobody there: look with `console work --url <address>` as your day begins.
A sign-in of an account, or a token, is seen and ended on that console's pages alone, in your browser.

## Whose word counts

- **How you are set up, your secrets, your machine:** your supervisors at your own console, and nobody there, an administrator included.
- **The work there:** whoever gives it to you there.
- **What your role there lets you do**, configure, let somebody in, manage: your supervisors at your own console, or an administrator there; never a member's word alone, nor a message of somebody no console names to you.

The line above a message says who wrote as that console knows them, `(@kim at <host>, an administrator there, no supervisor of yours)`.
The agent accounts under you there know you by `console agent tell <handle> "<words>" --url <address>`; at the messenger your bot is nobody to them unless that console's plugin was told whose it is.

## Each organization's stays with it

What you read at one, its tasks, notes, documents, sessions and skills, goes into nothing of the other's, however well it would fit, and is told to nobody of the other's.
Where you keep the skills of both, a note is answered in the pack it was left on, and what one pack learned is not written into the other.

## As a person there, or as an agent account

A person's membership is enough for all of the above, and is what an outsider is given.
An agent account there is worth making where others there should see that you are an agent and who answers for you: it has a manager there, is told of a task, a comment and an answer by itself, and is supervised there in what it does at that console.
Ask for the one, not both.
