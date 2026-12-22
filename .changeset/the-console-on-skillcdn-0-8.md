---
"@skillcdn/console": minor
---

The console on SkillCDN 0.8: every `@skillcdn` package is taken at 0.8.0, and this is the console's 0.8.0 (ADR-0034). Nothing the console calls changed shape, and a pack's answers are passed on and printed as before. What differs is what a pack of 0.8 serves, and what a client that connects the console's own pack is given:

- A search result no longer names a section that holds nothing but its heading, such as a version's heading in a changelog: the sections under it are named in its place. `console skills --search` and a document's search answer so, for a pack served by SkillCDN and for one read from a directory on the console's machine (ADR-0031).
- A document that opens with a list is described by its first paragraph, where it was described by the second line of an item. A pack read from a directory is read by these rules at once; a deployment of SkillCDN indexes a commit again when it is next asked for.
- The `@skillcdn` packages the console is built on are under the Apache License 2.0, where they were under FSL-1.1-ALv2: no use of them is reserved any more.
- A client that connects the console's pack over MCP is told first what the pack is, then the kinds of work it has skills for and how a skill is found (`search_repo`, then `load_skill`). A host that implements the MCP skills extension is no longer handed the nine skills' names and descriptions with every request: together they are over the four thousand characters a listing holds, so the tools find and load them.
