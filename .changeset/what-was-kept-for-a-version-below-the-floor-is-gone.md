---
"@skillcdn/console": patch
---

Breaking: for a console of your own, three fields kept only for versions below 0.7.0 leave the exported schemas: `restAgentInputSchema` reads no `project`, `restAgentSchema` no `onboarding`, and `restListensInputSchema` no `moved`. The first was taken and not used, the second answered only by a console before 0.6.4, the third said only by a runner before 0.6.6. A body that still names `project` or `moved` is read past, not refused; with `moved`, the places it names are kept as any other saying of them.

Between a command and a console of the 0.7 line nothing changes. The command and the runner no longer carry what they did for a console below 0.7.0, which the command refuses as `console.outdated` on its first answer, before any of it is reached (ADR-0038): the way round a console without the verdict in one act, the reviewer, the notifications and a task's follow, the notes on the pack and their keeper, a secret's host, an account's own reset or the record of where an account listens; making an account again with a project for a console that made one in a project; and saying a usage limit as `crashed` to a console without the word. The sentences that said such a console was older than the command are gone from the command and from its pages of help.
