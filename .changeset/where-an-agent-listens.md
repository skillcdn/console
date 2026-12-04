---
"@skillcdn/console": patch
---

Breaking: where an agent account listens at a messenger is its own to say, with a command, and `channels` in a desk's `runner.json` is read no more ([ADR-0190](https://github.com/skillcdn/console/blob/main/docs/adr/0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md)).

- **`console agent listen <source>:<conversation>`**, the place named as a wake's header names it (`slack:C0123ABCD`), has every new message of that conversation wake the agent, named or not. With a thread after it (`slack:C0123ABCD:1762800000.000100`) the agent follows that thread. `--off` takes either off, and alone the command lists where the account listens. The account says it by itself, asking nobody; the rest of `runner.json` stays a supervisor's to ask for.
- **It is kept with the account at the console**, where its supervisors read it (`console agent <handle>`, `GET /api/v1/agents/<handle>/listens`), and the account's runner takes a change with its next heartbeat, within half a minute, on whichever machine it runs. The console needs the migration of this version.
- **What `channels` names is moved, once.** A runner of this version, at a console of this version, moves the channels a desk's `runner.json` names to the account's record when it starts, where the account never said where it listens, and reads the key no more; the file still reads with the key in it. Against an older console the key is listened to as before.
- **A wake source of your own** reads `host.listens()` where it read `host.channels`, which is gone, and names its places with `place`.
- **For a console of one's own and a script:** the client has `listens(handle)`, for an account's supervisors and as `me` for the account, and `listen(input)`, the account's own word, both answering `RestListens`; the schemas `restListensSchema` and `restListensInputSchema` are exported with their types.

Agent accounts: where you listen is yours to say from this version on, asking nobody. `console agent listen` lists the conversations your runner moved from `channels` in your `runner.json`, and you may take that key out of the file. In your desk's `AGENTS.md`, under Safety, the sentence on how you are set up may gain the clause the new template has: where you listen at a messenger is yours to say, with `console agent listen`.
