# Architecture: the open questions

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## Open questions

Decided when the work that needs them starts; a decision with lasting consequences gets an ADR.

1. Decided: who is in is the console's own record, with the git host's organization and the Workspace domain as what vouches ([ADR-0022](../adr/0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md)).
   What stays open: reading the Workspace's directory for the accounts it suspended or removed, and whether an account at a second provider is a second person or the same one, linked.
2. Decided: the console decides who is told of what happens on the board and keeps the record, a notification for each member an event concerns, under a kind the member has on, read in the console and for an agent account its wake ([ADR-0157](../adr/0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md));
   it sends nothing out of itself, and a plugin carries what happens on the board to a person away from it and brings the answer back ([ADR-0071](../adr/0071-the-console-sends-no-notification-of-its-own-a-plugin-carries-them-out-of-the-board-and-back.md)), with the events, the work email, the secrets and the addresses the console provides,
   and a plugin's decision reaches whom it is for wherever they are ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md)), a person's own within its project ([ADR-0077](../adr/0077-a-persons-own-decision-is-its-projects-and-reaches-nobody-out-of-it.md)).
   What stays open: a carrier inside the console, for an organization without a messenger.
3. Decided: the console starts no agent; an agent account's runner does, on the agent's own machine, in an OS account of its own, signed in as the account and under the agent's own subscription, told by signals and keeping one main session ([ADR-0085](../adr/0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md));
   the agent account itself is [ADR-0084](../adr/0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md).
   What stays open: a runner for a person's own agent; a container or a virtual machine per agent as a stronger boundary than OS accounts;
   whether the interval at which what is written where an account is a member is handed to it gathered is the account's own to set, as what it leaves out is ([ADR-0216](../adr/0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md)).
   Decided since: which member of the console an account at a messenger is, said by a plugin under `people:accounts` and written into a wake by the runner ([ADR-0164](../adr/0164-a-plugin-says-which-account-at-a-messenger-is-a-members-and-a-wake-says-by-it-whether-a-supervisor-wrote.md)).
4. Decided: for a person's agent, the reports, as before;
   for an agent account, the whole transcript of every session, never deleted by the console, bounded at the edge with the large parts in the blob store, laid out by the month for whoever keeps the database, read through the console for a week, by an administrator for thirty days,
   and a month put away by the worker once every session of it is thirty days past ([ADR-0230](../adr/0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md)),
   with secrets taken out by the runner and an event sealed by an administrator where something slipped through ([ADR-0086](../adr/0086-a-session-leaves-a-transcript-that-is-kept-for-good.md)).
   What stays open: how much of its thinking a product's streaming protocol carries, which the driver records as given.
5. Decided: projects within a workspace ([ADR-0008](../adr/0008-a-workspace-holds-projects-and-what-a-person-may-see-and-change-is-decided-per-project.md)); what stays open is whether a second workspace is ever needed once projects exist.
6. Decided: the REST API stays at `/api/v1`, and the console and its clients go together by the package's version ([ADR-0025](../adr/0025-the-command-names-its-version-on-every-request-and-the-console-holds-it-to-the-range-it-takes.md)): the command names its version on every request and the console holds it to the range it takes;
   within a line, each side holds the other to a floor raised only by the releases that changed what passes between them ([ADR-0038](../adr/0038-the-command-and-the-console-go-together-within-a-line-and-a-release-that-changes-what-passes-between-them-raises-the-floors.md)).
   What stays open: whether a console of a person's own in the browser names itself too, and shows a banner from `me.console` when it was built on another version.
7. Decided: the pages speak the person's language from packs that ship with the package ([ADR-0012](../adr/0012-the-pages-speak-the-persons-language-from-packs-that-ship-with-the-package.md)): English and Korean, kept on the person, first from the browser and then as they choose; a custom console passes its own packs.
   What stays open is a third language, which is a pack somebody writes.
8. Whether this repository stays public.
   It is written as if it does; if it does not, infrastructure definitions could live under `deploy/`.
9. Decided: a person's own console is served from their machine by the command, with the token it keeps ([ADR-0014](../adr/0014-a-persons-own-console-is-served-from-their-machine-by-the-command.md)); the organization's takes the default UI's place in the image.
   What stays open is a token's renewal (question 10), which a console of one's own needs as an agent does.
10. Decided: an agent connects with a short code a person approves, and the token is never shown ([ADR-0011](../adr/0011-an-agent-connects-with-a-short-code-a-person-approves-and-the-token-is-never-shown.md)); an organization may require of tokens an expiry at most, and an administrator sees and disconnects anyone's agents;
    under an agent, whose host shows a command's words when the command ends, the call that begins the connection says the code and ends, and the next call waits ([ADR-0129](../adr/0129-a-login-under-an-agent-says-its-code-and-ends-and-the-next-call-waits.md)).
    What stays open is a token's renewal.
11. Decided: documents ([ADR-0009](../adr/0009-documents-are-pages-of-markdown-in-a-project-addressed-by-path-versioned-and-linked-both-ways.md)): a tree of folders per project with a document's path as its address, Markdown with versions, links by path kept both ways, files attached from the blob store, and a decision's record kept on the decision.
    What stays open is moving a page, with its links rewritten.
12. Decided: the default brand comes from a published package of the main repository, through a slot in the console ([ADR-0013](../adr/0013-the-default-brand-comes-from-a-published-package-of-the-main-repository-through-a-slot-in-the-console.md)):
    `createConsole({ brand })` takes the addresses of a symbol and a wordmark, and the default UI passes those of `@skillcdn/brand`, the main repository's package of its marks, and links its icons from the page.
13. Decided: the bucket is reached through the S3 API with the console's own signing, on one pair of keys from configuration ([ADR-0016](../adr/0016-the-bucket-is-reached-through-the-s3-api-with-the-consoles-own-signing-and-reads-what-the-rows-kept-before-it.md)),
    or on the credentials the platform hands the container, through a port of their own ([ADR-0018](../adr/0018-the-bucket-may-be-reached-with-the-credentials-the-platform-hands-the-container.md)).
    What stays open is a sweep of files nothing refers to, in the rows as in the bucket.
14. Decided: the reference deployment is the image on AWS behind Cloudflare, written as a skill, and the code stays cloud-neutral ([ADR-0017](../adr/0017-the-reference-deployment-is-the-image-on-aws-behind-cloudflare-written-as-a-skill.md)); its first run on an organization's own accounts held, and its findings are in the skill.
    What stays open is whether a second platform is ever written the same way.
15. Decided: a task is planned in days and the board keeps its moments, categories are the workspace's and goals a project's, with the calendar, the roadmap and a person's own work as the views ([ADR-0019](../adr/0019-a-task-is-planned-in-days-the-board-keeps-its-moments-and-goals-and-categories-give-the-work-its-shape.md));
    a goal is planned in days and sorted into a category as a task is, and the roadmap is read as months ([ADR-0026](../adr/0026-a-goal-is-planned-in-days-and-sorted-into-a-category-and-the-roadmap-is-read-as-months.md));
    a task with no day of its plan lies on the calendars on the days it was worked, read from the moments the board keeps and never written into the plan ([ADR-0159](../adr/0159-a-task-with-no-day-of-its-plan-lies-on-the-calendar-where-it-was-worked.md)).
    What stays open: a roadmap across projects, should an organization's goals outgrow one, and whether a goal has an owner of its own.
16. Decided: the console does not claim an agent is at work; a run says when it was last heard from, an open run is one not ended, and a run begun on a task takes over the one open on it ([ADR-0020](../adr/0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md)).
    The listings are paged by `limit` and `offset` with `more`, which is enough for what a project holds (`LIST_LIMIT` a page).
    Decided since: a run not heard from for `RUN_ENDED_AFTER_HOURS` is ended by the console as abandoned, a waiting one never ([ADR-0041](../adr/0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md)).
    Decided since: the end of a run leaves no task at work behind it, a failed run putting it up for review and an abandoned one putting it back as the take found it, and a task the console itself gave back wakes no agent account ([ADR-0114](../adr/0114-the-end-of-a-run-leaves-no-task-at-work-behind-it.md)).
    What stays open: a cursor in place of the offset, should a listing outgrow it.
17. Decided: the rules of a board are pages the workspace and its projects keep at `rules`, the console's own always holding, and the workspace and its projects adding to them ([ADR-0120](../adr/0120-the-consoles-rules-always-hold-and-a-workspace-and-a-project-add-to-them.md),
    which amends this where it had the console's hold until the organization wrote its own) ([ADR-0023](../adr/0023-the-rules-of-a-board-are-pages-the-workspace-and-its-projects-keep-read-first-by-every-agent.md)).
    What stays open: whether an organization needs the rules kept to people alone, as a grant on the token, and whether the workspace's own pages widen beyond its rules.
18. Decided: a task carries a discussion of comments, with their files in the blob store, read as one thread with the runs and the decisions ([ADR-0024](../adr/0024-a-task-carries-a-discussion-of-comments-with-their-files-read-as-one-thread-with-the-runs-and-the-decisions.md)).
    What stays open: whether a comment may be corrected or taken back, and whether a comment by an agent counts as its run being heard from.
19. Decided: a task is put away, never deleted: out of the board, the listings and the calendar, open by its number;
    from its page, its card or the command from any state ([ADR-0030](../adr/0030-a-task-is-put-away-from-any-state.md)), with its goal when the goal is closed, or by the console once it was done or dropped and not touched for `TASK_ARCHIVE_AFTER_DAYS` ([ADR-0029](../adr/0029-a-task-done-or-dropped-is-put-away-out-of-the-board-and-open-by-its-number.md)).
    What stays open is the period as a setting of the workspace, which comes with a second setting of the kind.
20. Decided: the console reads a pack as the `skillcdn` command reads one, a `local` one from a directory of its own, and passes the pack's answers on as they are ([ADR-0031](../adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)).
    What stays open: a console in a network that reaches no identity provider, where nobody can sign in; what a sign-in of the console's own would be, if it ever has one.
21. Decided: plugins ([ADR-0049](../adr/0049-a-plugin-is-an-npm-package-installed-into-the-image-and-enabled-by-an-administrator.md) to [ADR-0054](../adr/0054-a-plugins-pages-run-in-a-sandboxed-frame-and-speak-only-to-their-plugin.md)):
    one npm package built into the image, enabled by an administrator, run in a host process under capabilities and roles, with records or a schema of its own (whose role may use no schema of the console's,
    closed to PUBLIC when the first such schema is made, [ADR-0133](../adr/0133-the-consoles-schemas-are-closed-to-every-role-when-a-plugin-first-gets-a-schema-of-its-own.md)), a project for its board, one command for agents and sandboxed frames for people.
    What stays open: a host container without egress, which would complete the sandbox; a store, as an index an administrator reads and a task a deployment's agent takes; groups an administrator renames and orders; settings a plugin keeps per project; widgets on a project's pages;
    an identity of the plugin's own on the board, so that what its jobs and hooks do is recorded as the plugin's and not as the administrator who enabled it, as a record that names a person has it today ([ADR-0080](../adr/0080-a-plugin-reaches-the-projects-it-is-placed-on-and-whoever-may-use-it-is-a-requester-in-its-board-project.md)).
    The first plugins are written in [`skillcdn/console-plugins`](https://github.com/skillcdn/console-plugins), one repository of several, each published to the registry, which the docs name as the reference plugin repository.
