# ADR-0194: A member is named by login, by handle or by a handle alone wherever the command takes one

- Status: Accepted
- Date: 2026-12-04
- Adds to [ADR-0084](0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md), under which an agent account is called by its handle, to [ADR-0035](0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md), under which one policy decides who sees whom, and to [ADR-0167](0167-the-commands-of-the-console-command-are-one-table-by-who-runs-them-its-help-is-in-layers-within-bounds-and-a-mistake-is-answered-with-a-sentence.md), under which a mistake is answered with a sentence that says what to type.

## Context

The command named a member in two ways that did not meet. Where a member is named, `--to`, `--worker`, `--manager`, `--person`, `workspace pack-keeper`, `person`, `member` and `team`, it took a login, and `@handle` for an agent account, since the console answers `GET /api/v1/people?login=` for both; the handle alone was nobody. An agent command, `agent <handle>` and its forms, took a handle, with the `@` or without, and the login the account signs in with was `agent.not_found`.

The pages call an agent account by its handle and a person by their login, and `console people` prints both. Whoever typed what they read was refused in one place or the other, in a sentence that named neither form, and an agent that was refused tried the forms in turn.

## Decision

1. **One set of forms, everywhere a member or an agent account is named:** a login, `@handle`, or the handle alone. `me` and `none` stay what they are where a form takes them.
2. **A bare word is read as its place always read one, and the other way only where that names nobody.** Where a member is named it is a login first, then a handle; in an agent command a handle first, then the login the account signs in with. So no line that worked changes whom it names. The `@` is a handle and never a login. A word that is one member's login and another's handle therefore names the login's where a member is named, and the account is named with the `@`: the help says so.
3. **The command resolves, with what the console already answers, and no route is added.** A member: `GET /api/v1/people?login=` with the login, then with `@<handle>`, which the console answers under the policy as before, an owner of a project finding by an exact name someone their listing does not show. An agent command: `GET /api/v1/agents`, the accounts the asker may read, which are the ones the routes by handle answer of, read before the command's own request. What an agent command does before that request already needs the handle: the file an invitation is written to is named by it, and a secret's value is asked for by it.
4. **Never a guess.** A word names a member by an exact login or an exact handle, whatever its case. Two agent accounts whose rows carry one login are refused, and the handle says which. A name that is only near is offered and never taken.
5. **A word that names nobody is answered in one sentence that says the forms, with the names near it on a line:** five at the most, one that the word begins or that begins it, then one a letter away. They are read from the asker's own listing, `GET /api/v1/people` or `GET /api/v1/agents`, so a member the asker may not see is a name nobody has, and a start of their name is answered with nothing of them. Where a member is named the exit is 2; in an agent command the sentence begins `agent.not_found:` and the exit is 1, as the console's refusal was.
6. **What stays a login:** one let in or taken away before anyone signed in with it (`person add`, `person remove`), the one an account is made with (`agent new --login`), the account a sign-in is kept under on the machine (`--account`), which asks no console, and a person a plugin's command names, which the console resolves by an exact login or `me` ([ADR-0185](0185-a-person-a-plugins-command-names-may-be-anyone-of-the-workspace-for-a-role-that-opens-the-directory.md)).
7. **The help names a member in a word,** `<member>`, and `console help everywhere` says the forms once; the pages stay within their bounds.

## Consequences

- One function reads the word (`nameGiven`), one finds a member (`personOf`) and one an agent command's account (`accountOf`); a new place that names a member calls them and has the forms, the refusal and its tests' pattern.
- An agent command by name costs one request more, the listing; `me` costs none. A mistake in its flags is still said before anything is asked.
- A member named by a handle alone costs two lookups, the login first.
- `plugin <key> grant --person` answers a name nobody has with exit 2, as every other place, where it was 1.
- A login that two members' rows carry, one renamed at the host and not seen since, is still answered as the console orders them where a member is named: the lookup answers a list and the client reads its first. It is left as it was.
- **Rejected:**
  - a handle first everywhere: `--to mira` would pass from the person who signs in as `mira` to the account, on a line that worked;
  - a login first in an agent command too: `agent mira` would pass from the account called so to one that signs in so;
  - refusing a bare word that is one member's login and another's handle: a login has one spelling, so its member could then be named by nothing;
  - the console resolving a login in the routes by handle: a contract of its own, which a console at the floor does not answer, for what two reads it has already serve;
  - asking by handle first and the listing only on a refusal: the handle is needed before the first request, and doing the command again would read a value or standard input twice;
  - near names from everyone of the workspace: a refusal would say who is in to someone who may not see them.
