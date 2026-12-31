---
"@skillcdn/console": patch
---

A secret no longer leaves in what an agent writes. What an agent account sends, a comment, a task, a report, a decision, a page, a file, a message to a member, a plugin's command, or `console agent say` at a messenger, the console looks through for the values of the account's own secret store and for what is a credential by its form alone: a sign-in of the console, a private key, a token of GitHub, GitLab, Slack, a Discord bot, Cloudflare or DigitalOcean, a key of Claude or OpenAI. What a person's agent writes is looked through for the forms, and what a person writes on the pages for nothing.

Words that hold one are refused with `secret.in_words`, which names the secret and never shows it. There is no list of words: a value of a store is looked for only where hardly a sentence could hold it by chance, so `true`, a port, a name, a host, an address, a UUID or a short id kept there holds nothing up. A short password may be missed, and so may one whose only signs are those names have, `-`, `_`, `.` and `:`.

Where a person asked for the secret there, on the board or in a direct conversation of theirs with the account, `--secret <name>` lets it through, and the record of the account's store says where and to whom, under `said` (`place` and `to` of a line). In a channel, a group, to somebody who is no member of the console and to a plugin nothing lets it through.

The runner takes the same out of the record of a session and of what a job of its writes: the key of an address or of a file of settings kept as one secret as well as the whole value, and the same credentials, beside the console's own sign-ins. Where the console still finds one in a job's wake, the wake goes once more without what the job wrote.

`console agent say` keeps for `--again` no words the console found a secret in, and takes away older ones kept for the place where newer ones are refused.

For a wake source of your own: `onlyReader` says who alone reads at a place, and one without it lets no secret through. For a program that calls the console: the header `console-secret` names the secrets a request may hold, `createClient` takes `secrets`, and `lookThroughWords` asks about a few texts.
