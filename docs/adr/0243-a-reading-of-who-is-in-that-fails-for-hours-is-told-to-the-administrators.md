# ADR-0243: A reading of who is in that fails for hours is told to the administrators

- Status: Accepted
- Date: 2026-12-14
- Builds on [ADR-0022](0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md), [ADR-0242](0242-the-workspaces-directory-at-google-is-read-with-a-grant-an-administrator-connects.md) and the notifications of [ADR-0157](0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md). The route is in [specs/rest.md](../specs/rest.md).

## Context

A reading of the organization at the git host that fails changes nothing, which is right: a host that is away must not empty the console. But it changed nothing silently. An app key revoked, or an installation removed, left the console vouching for people at sign-in alone, and nobody was told. Someone who left the organization stayed in for as long as it lasted. The Workspace's directory (ADR-0242) has the same weakness, and a grant taken back at Google is one more way into it. A deployment that names a domain and never connects the directory has the weakness from the start.

## Decision

1. **Each directory's readings are kept in the database**, one row per workspace and host (`member_directories`): when a reading last went through and how many it listed, since when every reading has failed, and why. The organization's reading keeps them as the directory's does.
2. **Administrators are told once per streak, after three hours of failures.** The board records a `workspace.directory_changed` event by nobody, `directory: "failing"`, with the reason. Every active administrator is notified under the new kind `workspace`, a person or an agent account alike. The kind is on by default for a person and off for an agent account. A grant taken back is told at once: no reading brings it back. When a directory that was told of is read again, they are told that too (`directory: "read"`), as news that asks nothing of them.
3. **A named domain with no directory connected is told once**, by nobody (`directory: "unconnected"`). That covers consoles installed before ADR-0242. An administrator who lets the directory go is the actor of that event: the other administrators are told and the one who did it is not. Neither case is told again until it is connected once more. Connecting it tells nobody.
4. **The workspace's settings show each directory as it stands**, for an administrator: last read, how many, failing since and why, with what to do. A notification of a directory leads there.

## Consequences

- A revoked app key, a removed installation or an Admin SDK API turned off is noticed in hours, not never.
- Readings that fail for less than three hours, a host away for an afternoon, tell nobody. Every failed reading is still logged as before.
- A notification of the workspace is seen by whoever is still an administrator: one who is no longer an administrator stops seeing it.
- Rejected:
  - Telling at every failed reading: a host away for an hour would fill the bell.
  - Telling non-administrators: nothing they can do about it.
  - Making it a decision on the board: it asks for a fix, not a choice.
