# ADR-0259: A plugin reads a file put on a decision it may read, and no capability is added for it

- Status: Accepted
- Date: 2026-12-14

## Context

A decision carries the files put on it when it is raised ([ADR-0055](0055-a-decision-carries-the-files-put-on-it-when-it-is-raised.md)), and its context shows a picture where it names one. A plugin read the decision with `ctx.console.decisions.get(id)`: the context, and of each file its id, name, size, type and digest. It had no way to the bytes, since the file's address takes a person's session or token and a plugin holds neither. A plugin that carries a decision to where its decider is, a messenger's, showed the name of a picture where the picture was the question.

Whether the bytes need a capability of their own was weighed against how the others were made. A capability stands for a kind of thing an administrator consents to apart: every member's address (`people:read:email`), whose account at a messenger is whose (`people:accounts`), acting for a person (`people:act`). `board:read` is consented to as the decisions of the plugin's projects, and a file put on a decision is part of what was asked: the decision's own address serves it to whoever the decision reaches, under the one rule that serves its question.

## Decision

1. **`ctx.console.decisions.file(decisionId, fileId)` answers one file of a decision with its bytes:** `{ id, name, contentType, size, sha256, bytes }`, the file named by the id `decisions.get` lists it with.
2. **Under `board:read`, by the rule that reads the decision.** The decision is found as `get` finds it: of a project the plugin reaches, and in a person's call one of a project they may see or one that reaches them. The file is one of that decision's and no other's. A decision out of reach, a file that is not its own, and an id of nothing answer `null` alike, so that none is learned of.
3. **No capability is added,** and the words `board:read` is consented with stay: nothing is read that the decision's own address does not serve to whoever reads the decision.
4. **Bounded by what a decision may carry.** The files of a decision are together within `MAX_FILE_BYTES`, the size one answer of `ctx.fetch` already brings a plugin. No narrower bound and no filter by type is added: `get` says each file's size and type, and the plugin reads the ones it wants.
5. **Decisions alone.** The files of a comment, of a run and of a page are not read this way: nothing asked for them, and each is a read to decide for when it is.

## Consequences

- A plugin that carries a decision elsewhere sends its pictures with it, one read a file. What it does with the bytes is under its other capabilities: it sends them nowhere without `outbound:<host>`.
- The type is what whoever put the file there said, never sniffed: a plugin that shows a file as a picture decides that from the bytes it holds.
- A console that keeps no store of files within the plugins' reach, and a file whose bytes are gone from the store, answer `plugin.unavailable`.
- **Rejected:** a capability `board:files` (one more line of consent that opens nothing the first did not, and a plugin that reads a decision without its pictures reads half of it); a URL the plugin fetches (a credential for a plugin to hold, or an address without one); pictures alone, or a bound below a decision's own (the plugin knows the size and the type before it reads, and what is too large for it is its to leave).
