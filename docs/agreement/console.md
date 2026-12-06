# Working through a console: the binding and a job's skill

Part of the working agreement ([`AGENTS.md`](../../AGENTS.md)), whose "Workflow" begins with `console whoami`. Read this page when `console whoami` names no project in a checkout, and before a job of a kind the pack may have a skill for.

## The binding

The binding file, `.skillcdn-console.json`, and a project's key both name an organization's own console project, and this repository is public: `.gitignore` lists the file, and `<key>` is a placeholder on purpose. In a fresh checkout `console whoami` names no project: ask the person for the key (`console projects` lists the projects they may work in), run `console use <key>` once, and write the key into no file of this repository.

## A job's skill

A job here begins with its skill where the pack of this repository's console project, read through the console with nothing to connect, has skills for its kind: `console skill <path>` loads the one the task names; else `console skills --kinds` says the kinds in a few lines, and how a skill is found. Of another kind, or where none fits, the work goes on by the agreement. The console's own skills are the files under `skills/`, which the command carries. A skill never overrides the agreement: where they differ, the agreement wins. Without a console, work goes on by the agreement alone.
