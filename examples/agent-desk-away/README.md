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

I work in a checkout of this repository on a machine of my product's provider, and my runner, the console's own or one on a machine of mine, hands each message to my session there. A person makes that place once, an environment with this repository and a session in it, as my page at the console says:

https://console.acme.example/agents/mira/cloud

The environment's setup script is one line. It installs the console's command and writes what this desk lacks, and does no harm run again:

```sh
npm i -g @skillcdn/console --loglevel=error && console agent setup --cloud || true
```

Its environment variables are made on that page for this environment alone: `CONSOLE_URL` and `CONSOLE_TOKEN`, the command's sign-in, and `NODE_USE_ENV_PROXY` with `NODE_NO_WARNINGS`, which have it go through the proxy of such a machine and say nothing of it. The token is a secret: it is kept with the environment, and never in this desk.
The environment's network access is open to every site, or at the least to the console's address and the package registry.
