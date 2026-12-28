# Architecture: the open questions

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## Open questions

Decided when the work that needs them starts; a decision with lasting consequences gets an ADR.

1. Decided: who is in is the console's own record, with the git host's organization and the Workspace domain as what vouches ([ADR-0022](../adr/workspace.md)), the Workspace's directory read with a grant an administrator connects ([ADR-0242](../adr/workspace.md)),
   and an account at a second provider a second member ([ADR-0005](../adr/sign-in.md)).
   What stays open: linking an account at a second provider to the member it is at the first.
2. Decided: the console decides who is told of what happens on the board and keeps the record, a notification for each member an event concerns, under a kind the member has on, read in the console and for an agent account its wake ([ADR-0157](../adr/decisions-and-notifications.md));
   it sends nothing out of itself, and a plugin carries what happens on the board to a person away from it and brings the answer back ([ADR-0071](../adr/decisions-and-notifications.md)), with the events, the work email, the secrets and the addresses the console provides,
   and a plugin's decision reaches whom it is for wherever they are ([ADR-0068](../adr/decisions-and-notifications.md)), a person's own within its project ([ADR-0077](../adr/decisions-and-notifications.md)).
   What stays open: a carrier inside the console, for an organization without a messenger.
3. Decided: the console starts no agent; an agent account's runner does, on the agent's own machine, in an OS account of its own, signed in as the account and under the agent's own subscription, told by signals and keeping one main session ([ADR-0085](../adr/agent-sessions.md));
   the agent account itself is [ADR-0084](../adr/agent-accounts.md).
   What stays open: a runner for a person's own agent; a container or a virtual machine per agent as a stronger boundary than OS accounts;
   whether the interval at which what is written where an account is a member is handed to it gathered is the account's own to set, as what it leaves out is ([ADR-0216](../adr/messenger.md)).
   Decided since: which member of the console an account at a messenger is, said by a plugin under `people:accounts` and written into a wake by the runner ([ADR-0164](../adr/messenger.md)).
4. Decided: for a person's agent, the reports, as before;
   for an agent account, the whole transcript of every session, deleted by the console only with an account an administrator erased ([ADR-0352](../adr/workspace.md)), bounded at the edge with the large parts in the blob store, laid out by the month for whoever keeps the database, read through the console for a week, by an administrator for thirty days,
   and a month put away by the worker once every session of it is thirty days past ([ADR-0230](../adr/transcript-and-usage.md)),
   with secrets taken out by the runner and an event sealed by an administrator where something slipped through ([ADR-0086](../adr/transcript-and-usage.md)).
   What stays open: how much of its thinking a product's streaming protocol carries, which the driver records as given.
5. Decided: projects within a workspace ([ADR-0008](../adr/workspace.md)); what stays open is whether a second workspace is ever needed once projects exist.
6. Decided: the REST API stays at `/api/v1`, and the console and its clients go together by the package's version ([ADR-0025](../adr/cli.md)): the command names its version on every request and the console holds it to the range it takes;
   within a line, each side holds the other to a floor raised only by the releases that changed what passes between them ([ADR-0038](../adr/cli.md)).
   What stays open: whether a console of a person's own in the browser names itself too, and shows a banner from `me.console` when it was built on another version.
7. Decided: the pages speak the person's language from packs that ship with the package ([ADR-0012](../adr/pages.md)): English and Korean, kept on the person, first from the browser and then as they choose; a custom console passes its own packs.
   What stays open is a third language, which is a pack somebody writes.
8. Whether this repository stays public.
   It is written as if it does; if it does not, infrastructure definitions could live under `deploy/`.
9. Decided: a person's own console is served from their machine by the command, with the token it keeps ([ADR-0014](../adr/cli.md)); the organization's takes the default UI's place in the image.
   What stays open is a token's renewal (question 10), which a console of one's own needs as an agent does.
10. Decided: an agent connects with a short code a person approves, and the token is never shown ([ADR-0011](../adr/sign-in.md)); an organization may require of tokens an expiry at most, and an administrator sees and disconnects anyone's agents;
    under an agent, whose host shows a command's words when the command ends, the call that begins the connection says the code and ends, and the next call waits ([ADR-0129](../adr/sign-in.md)).
    What stays open is a token's renewal.
11. Decided: documents ([ADR-0009](../adr/documents-and-files.md)): a tree of folders per project with a document's path as its address, Markdown with versions, links by path kept both ways, files attached from the blob store, and a decision's record kept on the decision.
    What stays open is moving a page, with its links rewritten.
12. Decided: the default brand comes from a published package of the main repository, through a slot in the console ([ADR-0013](../adr/look.md)):
    `createConsole({ brand })` takes the addresses of a symbol and a wordmark, and the default UI passes those of `@skillcdn/brand`, the main repository's package of its marks, and links its icons from the page.
13. Decided: the bucket is reached through the S3 API with the console's own signing, on one pair of keys from configuration ([ADR-0016](../adr/deploy.md)),
    or on the credentials the platform hands the container, through a port of their own ([ADR-0018](../adr/deploy.md)).
    What stays open is a sweep of files nothing refers to, in the rows as in the bucket.
14. Decided: the reference deployment is the image on AWS behind Cloudflare, written as a skill, and the code stays cloud-neutral ([ADR-0017](../adr/deploy.md)); its first run on an organization's own accounts held, and its findings are in the skill.
    What stays open is whether a second platform is ever written the same way.
15. Decided: a task is planned in days and the board keeps its moments, categories are the workspace's and goals a project's, with the calendar, the roadmap and a person's own work as the views ([ADR-0019](../adr/board.md));
    a goal is planned in days and sorted into a category as a task is, and the roadmap is read as months ([ADR-0026](../adr/board.md));
    a task with no day of its plan lies on the calendars on the days it was worked, read from the moments the board keeps and never written into the plan ([ADR-0159](../adr/board.md)).
    What stays open: a roadmap across projects, should an organization's goals outgrow one, and whether a goal has an owner of its own.
16. Decided: a run does not say that its agent is at work; it says when it was last heard from, an open run is one not ended, and a run begun on a task takes over the one open on it ([ADR-0020](../adr/runs-and-reviews.md)).
    The listings are paged by `limit` and `offset` with `more`, which is enough for what a project holds (`LIST_LIMIT` a page).
    Decided since: a run not heard from for `RUN_ENDED_AFTER_HOURS` is ended by the console as abandoned, a waiting one never ([ADR-0041](../adr/runs-and-reviews.md)).
    Decided since: the end of a run leaves no task at work behind it, a failed run putting it up for review and an abandoned one putting it back as the take found it, and a task the console itself gave back wakes no agent account ([ADR-0114](../adr/runs-and-reviews.md)).
    What stays open: a cursor in place of the offset, should a listing outgrow it.
17. Decided: the rules of a board are pages the workspace and its projects keep at `rules`, the console's own always holding, and the workspace and its projects adding to them ([ADR-0120](../adr/agent-instructions.md),
    which amends this where it had the console's hold until the organization wrote its own) ([ADR-0023](../adr/agent-instructions.md)).
    What stays open: whether an organization needs the rules kept to people alone, as a grant on the token, and whether the workspace's own pages widen beyond its rules.
18. Decided: a task carries a discussion of comments, with their files in the blob store, read as one thread with the runs and the decisions ([ADR-0024](../adr/documents-and-files.md)).
    What stays open: whether a comment may be corrected or taken back, and whether a comment by an agent counts as its run being heard from.
19. Decided: a task is put away, never deleted: out of the board, the listings and the calendar, open by its number;
    from its page, its card or the command from any state ([ADR-0030](../adr/board.md)), with the other done and dropped tasks of its goal at once by an owner, or by the console once it was done or dropped and not touched for `TASK_ARCHIVE_AFTER_DAYS` ([ADR-0029](../adr/board.md)).
    What stays open is the period as a setting of the workspace, which comes with a second setting of the kind.
20. Decided: the console reads a pack as the `skillcdn` command reads one, a `local` one from a directory of its own, and passes the pack's answers on as they are ([ADR-0031](../adr/pack.md)).
    What stays open: a console in a network that reaches no identity provider, where nobody can sign in; what a sign-in of the console's own would be, if it ever has one.
21. Decided: plugins ([ADR-0049](../adr/plugins.md) to [ADR-0054](../adr/plugin-frames.md)):
    one npm package built into the image, enabled by an administrator, run in a host process under capabilities and roles, with records or a schema of its own (whose role may use no schema of the console's,
    closed to PUBLIC when the first such schema is made, [ADR-0133](../adr/plugins.md)), a project for its board, one command for agents and sandboxed frames for people.
    What stays open: a host container without egress, which would complete the sandbox; a store, as an index an administrator reads and a task a deployment's agent takes; groups an administrator renames and orders; settings a plugin keeps per project; widgets on a project's pages;
    an identity of the plugin's own on the board, so that what its jobs and hooks do is recorded as the plugin's and not as the administrator who enabled it, as a record that names a person has it today ([ADR-0080](../adr/plugin-permissions.md)).
    The first plugins are written in [`skillcdn/console-plugins`](https://github.com/skillcdn/console-plugins), one repository of several, each published to the registry, which the docs name as the reference plugin repository.
