# Architecture: the open questions

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.

## Open questions

Decided when the work that needs them starts; a decision with lasting consequences gets an entry in [adr/](../adr/README.md).

A question a decision left open stands in that decision's entry, behind `Open:`: `git grep -n "^Open:" docs/adr` lists them.
These belong to no single entry:

- **Notifications without a messenger.**
  A plugin carries what waits for a person out of the console ([ADR-0071](../adr/decisions-and-notifications.md)).
  Whether the console has a carrier of its own, for an organization that uses no messenger.
- **A runner for a person's own agent.**
  A runner keeps an agent account at work; a person starts their own agent.
- **A stronger boundary between agents than an OS account**: a container or a virtual machine for each on a shared machine.
- **A token's renewal.**
  A person's agent connects again when its token ends, and so does a console of a person's own ([ADR-0011](../adr/sign-in.md)).
- **A request of nobody at a workspace.**
  Where a deployment holds several workspaces, any request to a workspace's host opens it in the process that is asked, one with no credential too ([ADR-0360](../adr/workspaces.md)).
  Whether such a request is to be answered without.
- **A person's own console and the version it was built on**: whether it names itself as the command does, and says when the console it talks to is another ([ADR-0025](../adr/cli.md)).
- **The rules kept to people alone**, as a grant on a token, and pages of the workspace's own beyond its rules ([ADR-0120](../adr/agent-instructions.md)).
- **What a plugin's administrator lacks**: groups they rename and order, and settings a plugin keeps for each project.
- **A third language**, which is a pack somebody writes ([ADR-0012](../adr/pages.md)).
- **A second platform** written as the reference deployment is ([ADR-0017](../adr/deploy.md)).
