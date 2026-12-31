# Architecture: sign-in and permissions

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## Sign-in and permissions

- People sign in through an identity provider the organization already uses, GitHub or Google (Workspace), one or both ([ADR-0005](../adr/sign-in.md)): the console keeps a session and never a password of its own.
  The provider's token is used once, server-side, to ask who the person is, and then dropped: nothing of it is kept, since membership is decided here and not at the provider.
  A provider is an adapter of one port, `IdentityProvider`; a person is known by the provider and its immutable id of the account, and called by their login there (an address, at Google); an account at a second provider is a second member, and nothing links the two.
- Membership is the console's own record, kept by an administrator ([ADR-0022](../adr/workspace.md)): a person is in or deactivated, and what let them in is written on them.
  The configuration names what vouches, never who:
  the git host's organization (`GITHUB_ORG`, read through a GitHub App at sign-in and by the worker on a schedule, which takes out those who left and back in those who returned), the Google Workspace domain (`GOOGLE_WORKSPACE_DOMAIN`), which Google vouches for at sign-in and, once an administrator connects its directory on the settings, the worker reads on a schedule the same way,
  with a read-only grant kept sealed ([ADR-0242](../adr/workspace.md));
  the first administrator is the operator's to make, with the image's role `admin` ([ADR-0244](../adr/workspace.md)), a login nobody has signed in with let in by that grant at its first sign-in.
  Everyone else is let in by an administrator on the People page, by login: whoever signs in with that account is the person, and the listing is bound to the account from then on.
  An administrator takes a person out, which refuses them on every request from the next one, their agents with them, and keeps them with everything they did, their agents' tokens included:
  a token of a person who is out is refused with the reason, and is theirs again when they are back in, and a run of theirs is not ended for it: it ends as every run not heard from does ([ADR-0044](../adr/sign-in.md)); the organization's own come and go with it.
  A domain or an organization taken out of the configuration takes its people with it.
  A member who is out is erased by an administrator, for good ([ADR-0352](../adr/workspace.md)): what says who they were goes, an agent account's secrets and transcript with it, and what they wrote stays under a row with no name;
  never oneself, and by an agent account never whoever is above it in the reporting line as it stands, and the same account signing in again is a new member ([specs/rest/erasing-a-member.md](../specs/rest/erasing-a-member.md)).
  It begins seven days after it was asked for, and at once only for whoever runs the whole console ([ADR-0406](../adr/workspace.md)): in a workspace of several, an administrator who operates the deployment too; and signed in themselves, never by a sign-in somebody else made for an agent account.
  Someone outside the workspace who wrote to an agent account at a messenger has no row: what the console keeps of them an administrator removes by the id that messenger gives them, never from the asker's own record ([ADR-0354](../adr/messenger.md)).
  The directory keeps a work email per person, the address Google vouched for at sign-in or one an administrator wrote, read by an administrator, the person and a plugin consented to read it, and by nobody from the feed ([ADR-0069](../adr/workspace.md)).
- A token is what an agent, a script or a console of a person's own acts as that person with:
  scoped to that person, revocable, expiring unless the person chose otherwise and the organization allows it (`TOKEN_DAYS_AT_MOST`), stored as a hash, and presented as `Authorization: Bearer` to the REST API and the feed, where it is the credential and needs no origin ([ADR-0004](../adr/sign-in.md)).
  A token can do what its person can do and nothing on anyone else's behalf; it cannot make, list or remove tokens, which only a person signed in does, on the console's own pages, except to give itself up (`console logout`).
  An agent gets its token without anyone copying one ([ADR-0011](../adr/sign-in.md)): the command asks to connect and shows a short code and an address, the person approves on the console's own pages, signed in, and the command claims the token, made then and handed over once;
  the console holds a bounded number of such requests that nobody approved yet, where an older one of whichever network holds most makes way for the next ([ADR-0047](../adr/sign-in.md)); a token made by hand on the Agents page remains for scripts.
  An administrator sees and disconnects anyone's agents.
- An agent account ([ADR-0084](../adr/agent-accounts.md)) is who the identity provider says it is, as a person is: an administrator makes it, which lets its login in as a listing does ([ADR-0022](../adr/workspace.md)), and it signs in with an account of its own there.
  In a browser it holds what a person holds.
  On its machine its command signs in as the account itself ([ADR-0088](../adr/agent-accounts.md)):
  the connection an agent asks for, in which the command asks to be the account (`console login --self`) and the account says "this is me" in its own browser, yields a session of the command's in place of a token, which lasts while it is used and lapses when left unused, and is held to what a token may ask: it makes no token and approves no connection.
  An invitation code leads a machine to the guide and gives nobody the account.
  A role given to an agent account is given to whoever supervises it: by a word to it they do what it may do and read what it may read, whatever their own role is ([ADR-0180](../adr/agent-accounts.md)).
  No rule of the policy reads a member's kind to say what they may do, and an agent account administers where it is made an administrator ([ADR-0180](../adr/agent-accounts.md)).
  The kind says whom a rule is about: only an agent account is supervised, and who supervises it, the administrators and whoever manages it directly or up the reporting line, never the account itself, is one function of the policy, `supervises`, as every such rule is.
  How far back a supervisor and the account read its transcript is one more, `transcriptReadFrom`, by the role alone: a week, and thirty days for an administrator ([ADR-0230](../adr/transcript-and-usage.md));
  a supervisor reads its record of signals as far back, `signalsReadFrom`, and what waits undelivered whatever its age ([ADR-0245](../adr/transcript-and-usage.md)).
  Whatever reads how one member stands to another reads all three, the direct link, every level of the line and the administrators, and the other way where it says who reports to whom (`writersFor`, [ADR-0164](../adr/messenger.md)):
  the manager alone is the case that is checked first and the others the ones left out.
- An agent account of another console is a member here as anybody who was let in, and no rule asks where else it is a member ([ADR-0394](../adr/runner.md)).
  Most often it is known here as a person, since a provider says who an account is and not what: it has the role and the projects it was given, as any member has, and three things follow.
  Nobody here supervises it: nobody tells it, stops it or reads its transcript here, and an administrator has over it what they have over a person, its role, its projects, its tokens and taking it out.
  Its supervisors at home do: they have here, by a word to it, what it has, and read in its transcript there what it read here.
  And a rule about agent accounts takes it for a person: where it administers here it may name its own manager, and it may give an agent account it supervises here what a person alone gives by hand.
  So it is given the least that serves: whoever keeps the skills from outside is a plain member, in no project, named as the keeper ([ADR-0178](../adr/skills.md)).
- Roles in the workspace: an administrator, who configures it, and a member, who works in the projects they are in; the console's own record on the person ([ADR-0005](../adr/sign-in.md)).
  The role is the database's: the operator grants or takes it back with `admin grant` and `admin revoke`, an administrator makes or unmakes others on the People page, nothing at sign-in overrides either, and the board keeps at least one, a person or an agent account ([ADR-0180](../adr/agent-accounts.md)).
- Roles in a project ([ADR-0008](../adr/workspace.md)): an owner configures it, a member works on it; a workspace administrator is an owner of every project.
  A project open to the workspace has everyone of it as a member, and a listing there makes an owner; a private one has only those listed ([ADR-0035](../adr/workspace.md)).
  Whether a person, or the agent acting for them, may see or change anything in a project is decided on every request from these records, before any work is done, and a project that cannot be confirmed theirs is not found.
  Configuring, which is roles, projects and their members, is done by a person on the console's own pages or by their agent with their token, within the same roles ([ADR-0021](../adr/sign-in.md)).
  What stays a member's own doing, signed in, is the tokens themselves, the sessions, the approval of a connection and the grant to the Workspace's directory ([ADR-0242](../adr/workspace.md)); and an agent account's secrets and its runner's records are asked for on a session of the account's own, never with a token it made ([ADR-0087](../adr/agent-secrets.md)).
  A project is made by an administrator, who owns it and lists its owner ([ADR-0045](../adr/workspace.md)).
  A person's agents have their person's role in a project.
- Who may see whom and what is one policy ([ADR-0035](../adr/workspace.md)):
  `apps/console/src/auth/policy.ts` holds every such rule as a condition the queries apply in SQL, so that a listing, a lookup and a reference agree and nothing is filtered after the fact; a route names its guard and asks nothing of its own; what cannot be decided is denied.
  The settings a rule depends on are the workspace's, kept by an administrator on the Settings page and read on every request: today, who sees whom on the People page, everyone, or only the people one shares a project with, the administrators and one's own reporting line;
  beside it the workspace keeps the day its calendars begin a week on and its time zone, in which the command prints moments while the pages keep the browser's, the organization's short name, its domain and the services its agents work with, by what each is to them ([ADR-0089](../adr/agent-accounts.md)),
  which name nothing the console already knows from its deployment, and its language, for whoever has none of their own: the pages after the browser's languages, and every plugin call for such a person or for none ([ADR-0081](../adr/pages.md)).
  The rule of where a setting lives: what the operator decides when the deployment is made is in the environment (`deploy/README.md`); what the organization decides as it runs is on the Settings page, in the workspace's row; what a person decides for themselves, their language, is on the person.
  A new rule is a function there with its row in the table test, never a check in a route.
- The rules are configuration ([ADR-0023](../adr/agent-instructions.md)):
  an administrator writes the workspace's and an owner a project's, each through their agent as well, and every version names who wrote it and through which agent; everyone of the workspace reads the workspace's, and whoever may see a project reads its rules.
- Requests that change something for a person come from the console's own pages: the session cookie does not travel with other sites' requests, and the origin is checked as well.
- A person sees the browsers they are signed in on, each with what it is, where it last came from and when it was last used, and signs any of them out, or every other at once, on the settings' view of their own (`/settings/sessions`) and never through a token; a session not used for `SESSION_TTL_DAYS` ends on its own.
  Under them the same view lists the sessions of theirs that ended within `SESSION_HISTORY_DAYS`, the past sign-ins, each with through what it signed in, from where, and how it ended: signed out there, ended from another session, ended by a supervisor of an agent account, or left unused.
  The hash of a session's token is removed the moment it ends, so that what is kept of a past sign-in signs nobody in ([ADR-0256](../adr/sign-in.md)).
- Permissions fail closed: no confirmed answer, no access.
