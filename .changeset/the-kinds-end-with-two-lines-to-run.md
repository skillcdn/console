---
"@skillcdn/console": patch
---

The console is built on SkillCDN 0.6.6, and `console skills --kinds` ends with two lines to run, each on a line of its own and followed by nothing: `Find it by two or three nouns of the job, kept to the kind's folder: console skills --search "<words>" --path <the kind's folder> --limit 5`, then `Load it by the path of its SKILL.md: console skill <its path>`, each with `--project`, `--url` and `--account` as the read was given them. The search stood in the middle of one sentence, followed by "finds it by", and the load was named without its path. The frame is the `skillcdn` command's own, which the console now hands its two lines to (`searchKind` and `loadFound` of `readPack`, [ADR-0202](https://github.com/skillcdn/console/blob/main/docs/adr/0202-the-kinds-of-work-end-with-two-lines-to-run-handed-to-the-library-as-lines.md)); a plugin's pack says the plugin's commands the same way.

With SkillCDN 0.6.6 a console reads a folder of a pack as it is written, with its closing slash, and a search by meaning says of every skill of a page how near it is, so that a query in another language than the pack's is told again when no skill matches closely. The command still sends a folder without its slash, for a console built on an earlier SkillCDN.
