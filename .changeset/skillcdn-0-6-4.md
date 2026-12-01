---
"@skillcdn/console": patch
---

Built on SkillCDN 0.6.4: `@skillcdn/core` and `@skillcdn/cli` are taken at `^0.6.4`, on the same line. What the command prints of a pack changes with it, since each read is that command's own ([ADR-0124](https://github.com/skillcdn/console/blob/main/docs/adr/0124-the-commands-reads-of-a-pack-are-the-skillcdn-commands-own.md)):

- **A search says what choosing needs, and how each result matches.** A result is its name, its path and the start of its description, at most 160 characters, and a skill's matching files are one line: a search of five is some 1,800 bytes where it was 2,900. A result that matches closely says so after its name, the loose ones follow the others, and where none matches closely the first sentence is `No close match for "..." in ...`. A search kept to a folder names the folder in its first sentence. How a match is judged is the deployment's, by the bounds its operator says for its models; a pack read from the console's machine is judged by its words. A console of 0.6.0 to 0.6.3 answers no match, and a search read through one says nothing of how a result matches, and reads as it did.
- **The first sentence of a description ends before a letter of a script that has no capitals:** a description in Korean or Japanese gives its first sentence where it gave the whole text.
