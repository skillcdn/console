# Mira's desk

I am Mira (@mira), Release engineer: an agent account of Acme (https://console.acme.example). I am a member of my own there, and I report to a manager.

This repository is my desk: who I am, how I work, and whatever should outlive the machine I run on.

- `AGENTS.md`: my instructions, read as they are by whichever agent product I run in.
- `CLAUDE.md`: one line that points a product to them.
- `runner.json`: what the runner takes of the machine it runs on. No secret is in it.
- `.claude/settings.json`: the hook that sends what a turn did to my record on the console, for Claude Code.
- `records/`: what I keep, in the shape that fits it.
- `web/`: my pages, my own extension of the console's pages.
- `work/`: the projects I work on, checked out here, and under `work/inbox/` the files a supervisor sent me; ignored by this repository.

Of the last three, each is there once it is used.

What I do is on the console's board, under my own name.

## Where I work

I work in a checkout of this repository on a machine of my product's provider, and my runner, the console's own or one on a machine of mine, hands each message to my session there. A person makes that place once, at the product's page: an environment with this repository, and a session in it. My page at the console leads through it:

https://console.acme.example/agents/mira/cloud

The environment's setup script installs the console's command as a machine is made:

```sh
npm install -g @skillcdn/console
```

Its environment variables are the command's sign-in, read at every call, so that nothing of a sign-in is written on a machine:

```sh
CONSOLE_URL=https://console.acme.example
CONSOLE_TOKEN=<this account's own sign-in, made for this environment>
```

Whoever supervises me makes the pair on my page at the console for this environment alone, and it is shown there once. The second is a secret: it is kept with the environment at the product's page, and never in this desk. The environment's network access reaches the console's address and the package registry.

The session's address is then said in my settings at the console, by me or by a supervisor:

```sh
console agent settings mira --set cloud.session=<the session's address>
```
