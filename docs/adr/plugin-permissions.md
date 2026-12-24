# Decisions: plugin permissions

Who may do what through a plugin: the plugin as a principal and what it does for a person, its board project and the projects it reaches, what `board:read` opens, and the people it reads and names.
What a plugin is, its capabilities and the host that holds it are in [plugins.md](plugins.md); its pages in a frame are in [plugin-frames.md](plugin-frames.md).
Whom a decision reaches is in [decisions-and-notifications.md](decisions-and-notifications.md), and who may see whom in [workspace.md](workspace.md).
How these pages are kept is in [README.md](README.md).

## ADR-0072, ADR-0076: A plugin is a principal that holds granted roles and acts for a person within what both may do

A plugin is a principal: from a job, hook or webhook it calls another plugin as itself, with the roles an administrator granted it there, never an administrator's standing or a grant to everyone.
With a capability of its own it acts for a person or an agent account (ADR-0180) who did something elsewhere: the call holds what the plugin was granted and what the person may do as a member, both, never their administration nor the view of whoever enabled the plugin, and is recorded as the person's act through the plugin.
A decision is answered for a person only where it is addressed to them (in a project they are in, where a person raised it, ADR-0077), or is a plugin's and addressed to someone they manage (ADR-0068); a plugin answers none of itself and calls no api of its own.
Why: a plugin that carries the board elsewhere acts for whoever pressed a button there, and neither a wrong match of people nor a bug may reach past the plugin or the person; a capability to call a plugin must not make the caller its administrator.
Rejected: acting with the person's administration, by which a wrong match answers any decision in an administrator's name; answering for any member of the decision's project, who sees on the board what they answer; a plugin calling its own api, by which one that acts for people makes every call of its own for anyone.
Spec: [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Roles and grants"; [plugins/server-module.md](../specs/plugins/server-module.md), "Between plugins"; [plugins/security-and-limits.md](../specs/plugins/security-and-limits.md), "Security model".

## ADR-0052, ADR-0155: A plugin's board is a project made or chosen at enabling, and what it puts there carries its name

A plugin that needs a board is bound at enabling to a project: one made from the key, name, description and mark its manifest proposes, each a default to edit, or one that exists and keeps its own; several plugins may share one.
Its decisions, tasks and documents go there, or in the project the matter belongs to where the plugin is placed on it (ADR-0080), as decisions and tasks like any, under the console's own policy and pages.
The console records each as the plugin's: a plugin changes its own items alone, reads the others, and writes documents in a folder of its own.
It raises a decision and waits, and decides nothing of itself (ADR-0072).
Which projects a plugin is on is an administrator's to say, never a project owner's.
Why: what a plugin asks of a person must stand where people already look, without a second kind of decision; plugins that serve one team read each other's work without undoing it; a project's owner may be outside the organization.
Rejected: decisions and tasks of the workspace, a second kind with policy, pages and command; one project for every plugin, a mixed board nobody owns; approval records of a plugin's own, a person's decisions in two places; a manifest's mark held to what one console has, which refuses a plugin whole for a picture;
an image as the project's mark, a file the plugin brought shown on the console's pages outside its frame (ADR-0054).
Spec: [plugins/board.md](../specs/plugins/board.md), "The board"; [plugins/manifest.md](../specs/plugins/manifest.md), "The manifest".

## ADR-0080: A plugin reaches the projects it is placed on, and its users are requesters in its board project

Who may do what through a plugin is one model of three principals, a person, their agent and a plugin, and a new rule is weighed against it.
A plugin's own permission is what an administrator consented to: its capabilities, the roles granted to it, and its projects; it reaches its board project and the projects it is placed on, as itself and for anyone, and a person's call takes it nowhere else.
Whoever may use a plugin is a requester in its board project: through the plugin they raise a decision there whether they may see the project or not, they read it back as its raiser at its own address (ADR-0068), and nothing else of the project opens to them; no task and no document is raised so.
Why: a reach that follows the caller puts a plugin where nobody placed it; a requester is not a member, and listing every applicant in a private board project has each read and answer their colleagues' requests.
Rejected: opening the board project to the workspace, where everyone reads and answers every request; a view-only role in a project, a kind of membership for one use; the plugin raising for a person as itself, which leaves the requester nothing to read; a task or a document raised so, of which nothing would reach the requester.
Open: an identity of the plugin's own on the board; what its jobs and hooks do there is recorded as done by the administrator who enabled it.
Spec: [plugins/board.md](../specs/plugins/board.md), "The board"; [plugins/security-and-limits.md](../specs/plugins/security-and-limits.md), "Security model".

## ADR-0251, ADR-0259: An event names its comment or run, and `board:read` reaches its words, their pictures and a decision's files

An event names what it is about by its id, the comment written or given with a verdict (ADR-0215) and the run whose end moved a task, alike for every reader of the feed.
A plugin reads that one comment whole, and one file put on a decision (ADR-0055), its bytes or its preview (ADR-0287), as it reads any item named by its id: of a project it reaches, in a person's call one the person may read, and as nothing otherwise, so that what is out of reach is not learned of.
Of the pictures in a comment and in a run's closing words it reads the preview alone, and of what a run handed in only what those words name, as an image or a link.
All are read under `board:read`, with no capability of their own.
Why: the feed's line and a file's name are too little for a plugin that carries the board to where people are; a capability stands for a kind of thing consented to apart, and a comment is part of its task, a file of what was asked, a picture of the words that show it.
Rejected: the comment's body whole in the event, a feed's line kept and replayed, so the discussion written twice; a listing of a task's comments, read whole for one line told; a capability for either, which opens nothing new; a URL for the file, a credential to hold or an address open to anyone;
the console fetching a picture elsewhere, whose address the plugin may have written, so reaching hosts nobody consented to;
a longer excerpt, since any length is too short for some comment.
Open: whether a plugin reads those files whole, and a page's.
Spec: [plugins/context.md](../specs/plugins/context.md), "The context"; [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities"; [plugins/events-hooks-and-jobs.md](../specs/plugins/events-hooks-and-jobs.md), "Events, hooks and jobs".

## ADR-0168: A plugin that holds the whole directory reads the people its caller may see where it asks

Every read of people a plugin makes, a person, a role's holders or a team's members, takes one option that narrows it to the people the caller may see, also where the plugin holds the whole directory (`people:read:all`).
The view is what the console's own listing of people answers, by the one policy (ADR-0035), and it is the caller's own, a person's or an agent account's alike, or that of the person a plugin acts for, as a member (ADR-0072).
In a call with no caller, a hook's, a job's or a plugin's as itself, a read with the option is refused: answered with everyone it is the leak in another place, with nobody an empty workspace.
No capability is added, and a read without the option stays whole, for what is the plugin's own to decide.
Why: a plugin that needs the directory where nobody calls reads everyone in a person's call too, and where a console keeps its people apart it cannot otherwise learn whom its caller may see.
Rejected: the workspace's setting of who sees whom alone, by which a plugin narrows for everyone or for nobody, or writes the policy again; the caller's view as the answer of every person's call, which breaks a plugin that names an approver the caller does not see; a method of its own, a second read to keep equal to the first.
Open: whether a frame's read of a person's picture follows the caller's view.
Spec: [plugins/context.md](../specs/plugins/context.md), "The context".

## ADR-0185: A person a plugin's command names may be anyone, for a role that opens the directory

A person argument of a plugin's command or query is resolved by the console among the people the caller may see, and among everyone of the workspace only where the argument says so and three things hold:
the plugin holds the whole directory by consent, the operation names roles, and the caller holds one of them apart from what every member holds, by a grant that names whom it is for, by the reporting line or as an administrator.
Whoever runs it as every member does names whom they may see, and one refusal there says both a login nobody has and one outside the view.
No capability is added, and the console keeps the matching (ADR-0194).
Why: a role that works the whole directory by the plugin's own read (ADR-0168) is otherwise refused the login its page has just shown; a refusal that tells the two apart tells any member whether someone they may not see is in the workspace, which is what keeping the people apart keeps.
Rejected: resolving among everyone for every caller of such a plugin, or deciding by whether the caller may use the operation, since the default role is every member's; the login taken as text and resolved by the plugin's own read, since every plugin then writes the matching and the refusal again; a capability of its own, since nothing is read that the whole directory does not open.
Spec: [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Roles and grants".
