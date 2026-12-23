---
"@skillcdn/console": minor
---

Moving from 0.7 to 0.8, in this order and in one sitting, since neither line answers the other:

1. Publish each plugin for the 0.8 line: its manifest's `console` range raised, its web bundle built with this package.
2. See that every agent account's runner installs its own updates, as one run from an install of the command does; its account's page names its version under Settings, Runner. One run from a checkout, fetched for the moment, or installed where its OS account may not write is updated by hand.
3. Build the image with those plugins and run `migrate`. Where it ends with anything but `0`, read why and run it again before anything of the new version starts.
4. Start the new `api` and `worker`.
5. Update each machine's command: `npm install -g @skillcdn/console@0.8.0`. A runner does so itself, and its service starts it again: see on its account's page that it says 0.8.0, and start one again by hand that was started by hand.
6. Load every page of the console that was left open again.

What a program, a plugin or a console of your own changes is in the entries marked `Breaking:`, and why each step comes where it does in `docs/specs/versions.md`, "To the next line".

This is the console on SkillCDN 0.8: every `@skillcdn` package is taken at 0.8.0 (ADR-0034). Nothing the console calls changed shape, and a pack's answers are passed on and printed as before. What differs is what a pack of 0.8 serves, and what a client that connects the console's own pack is given:

- A search result no longer names a section that holds nothing but its heading, such as a version's heading in a changelog: the sections under it are named in its place. `console skills --search` and a document's search answer so, for a pack served by SkillCDN and for one read from a directory on the console's machine (ADR-0031).
- A document that opens with a list is described by its first paragraph, where it was described by the second line of an item. A pack read from a directory is read by these rules at once; a deployment of SkillCDN indexes a commit again when it is next asked for.
- The `@skillcdn` packages the console is built on are under the Apache License 2.0, where they were under FSL-1.1-ALv2: no use of them is reserved any more.
- A client that connects the console's pack over MCP is told first what the pack is, then the kinds of work it has skills for and how a skill is found (`search_repo`, then `load_skill`). A host that implements the MCP skills extension is no longer handed the nine skills' names and descriptions with every request: together they are over the four thousand characters a listing holds, so the tools find and load them.
