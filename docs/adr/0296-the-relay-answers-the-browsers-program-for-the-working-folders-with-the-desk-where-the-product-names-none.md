# ADR-0296: The relay answers the browser's program for the working folders with the desk, where the product names none

- Status: Accepted
- Date: 2026-12-19

## Context

An agent account under Codex could not upload a file of its desk through its browser. The program that drives the browser refused the path as outside its client's working folders.

- **The program reads and writes a file only within the folders its client names,** the protocol's `roots`, and the system's folder for temporary files, which it adds for every client. So it holds `upload_file`, and a screenshot, a snapshot or a recording saved to a path. Read in the published source of `chrome-devtools-mcp` 1.17.0: `McpContext.validatePath` resolves the path with every link followed, resolves each folder the same way, and refuses a path under none of them, `Access denied: path ... is not within any of the configured workspace roots.`
- **It asks its client for the folders only where the client said it names some.** A client says so in the capabilities of its `initialize`, and the program then asks `roots/list`. Claude Code says so, and names the folder it was started in, which is the desk. Codex says nothing, and the program allows the folder for temporary files alone.
- **So the same account uploaded under one product and not under the other.** The way around it was a copy of the file into the folder for temporary files, which on some systems every account of the machine reads.
- **The program has two words of its own for this.** `--allow-unrestricted-paths` opens every path the OS account reads. `--filesystem-root` names a folder, and a version from before the word does not know it, while the runner starts every version from 0.23.0 on.

## Decision

1. **Where the product names no working folders as it begins, the relay says to the program that it does.** It adds `roots: {}` to the capabilities of the product's `initialize`. Everything else of the line goes on as it came.
2. **The relay answers the program's `roots/list` itself, with one folder:** the directory the product started the relay in, the desk, as a `file:` address, under the name `desk`. The product is not asked: it would refuse a question it never said it takes.
3. **Where the product names folders of its own, nothing changes.** Its beginning goes on to the character, the program's question reaches it, and its answer reaches the program.
4. **Nothing beside the desk is named, and the relay checks no path itself.** The program's check is the one check. Since it follows every link before it compares, a link in the desk that leads out of it is refused as a path outside.
5. **No word is added to what the program is started with.**

## Consequences

- **An agent under a product that names no folders uploads a file of its desk,** and has a screenshot or a snapshot saved there, as under Claude Code. It copies nothing out of its desk first.
- **What is outside the desk stays refused,** but for the folder for temporary files, which is the program's own to allow.
- **A program from before the restriction is held to the desk too.** It allowed every path where its client named no folders. Told that folders are named, it asks, and keeps to the answer: narrower than before, and the same as under Claude Code.
- **The desk is the directory the relay was started in.** A product starts its servers where it runs, and the runner starts a product in the desk. A relay started elsewhere answers with that directory, as Claude Code names the one it was started in.
- **The `codex` and `acp` drivers still hand their product no browser.** Such a product has the relay where its own configuration names `console runner browser` as a server.
- **What it costs an agent ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)).** Nothing is added to what it reads: no tool's description and no line of instructions changed. An upload of a desk's file is one call where it was a copy and a call.
- **Seen and not seen.** Seen: the relay against a played program, in its own tests and through the command, for a product that names no folders, for one that names its own, and with no desk given. Not seen: the program itself, which is not run in a test. Its check, and what it does with a link, are read in its source at 1.17.0. Codex against the real program was not run either.
- **Rejected: `--allow-unrestricted-paths`.** It opens every file the OS account reads to a tool that a page's content steers, which is more than an upload from the desk needs.
- **Rejected: `--filesystem-root <desk>`.** A version from before the word ends on it, so the least version the runner starts would rise for one word, while the relay's answer works with every version that asks.
- **Rejected: a check of the path in the relay too.** Two checks of one path can differ, and the one that follows links is the program's.
- **Rejected: the relay copying the file into the folder for temporary files.** It puts a copy of a desk's file where other accounts may read it, to get around a check that an answer satisfies.
