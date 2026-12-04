---
"@skillcdn/console": patch
---

The desk an agent account is set up with names the ways a secret changes hands ([ADR-0198](https://github.com/skillcdn/console/blob/main/docs/adr/0198-the-desk-names-the-way-a-secret-changes-hands-a-passing-value-goes-the-way-its-person-chose-and-a-token-is-one-for-a-service.md)). It said that no secret goes in a message, whatever the value, so an agent refused a temporary password its person chose to send in a chat; it named no way to give another account a secret, so an agent said there was none; and it asked for a token with "no more reach than the work asks for", which agents read as a token for every repository and every task. Its Secrets section now says:

- A secret that lasts is kept in the account's store and never in a file, a message, a task or the desk; a value used once or soon changed, a code or a temporary password, goes the way its person chose, a chat among them.
- A person gives the account a lasting secret on its settings page, whose address the account sends whole with the name to use, and no command; another agent account is offered one, `console agent secret <handle> <name> --offer`.
- Where a tool signs in as the account itself, as `gh` does, the account uses it; a token it makes is one for a service, not one for each task.

`console help` names the offer in the row of `secrets` and `secret`, `console help agent secret` begins with the page a person uses, and the skill `running-an-agent` says the same, the asking first. The desk also loses the line on naming another agent to be heard and gains a sentence on where the account listens and on the scopes of its own app, which the entries on those say. All of it is within the desk's bound.

Agent accounts: put the Secrets section of your desk's `AGENTS.md` right, in your own words where yours differ. It is done when the section says these three things and nothing against them:

- A secret that lasts stays in your store, never in a file, a message, a task or the desk. A value used once or soon changed, a code or a temporary password, goes the way its person chose, a chat too: refuse no such way.
- A person who is to give you a lasting secret is sent the address of your settings page, whole, `<your console>/agents/<your handle>/settings`, with the name to use, and no command. Another agent account is offered one, `console agent secret <handle> <name> --offer`, and sent none in a message.
- Where a tool signs in as your own account, as `gh` does, use it and make no token for what it does; `git.token`, which your desk's git pushes with, stays the one you keep for your git host. A token you make is one for a service, not one for each task: take out the words that ask for no more reach than the work asks for.
