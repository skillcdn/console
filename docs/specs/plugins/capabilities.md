# Capabilities

A page of [the specification of plugins](../plugins.md), whose words it uses.

Declared in the manifest, consented to by an administrator when enabling, enforced by the parent on every call.
Without a capability, the call is `plugin.forbidden`.
The last column is the reach of a plugin that turns out malicious and holds the capability; what no capability opens is under [Security model](security-and-limits.md#security-model).

| Capability | Opens | Reach, if malicious |
|---|---|---|
| (none) | its own records, versions, links and events; its settings; its log | its own data, spoiled, which the versions restore, or removed, which nothing does |
| `files` | files on its records, within `PLUGIN_FILE_BYTES_AT_MOST` | storage filled to the bound |
| `people:read` | the people the caller may see, as the person, and among them who was granted a role of the plugin (`ctx.console.people.granted(role)`) and, for a frame, their pictures | the names, logins and pictures its role holders may see anyway |
| `people:read:all` | everyone, for `console` callers too, and in a person's call unless the read asks for the caller's own view (`seenByCaller`); and the workspace's people events | the directory, and when people come and go |
| `people:read:email` | the work email of the people it may read (`email` on `ctx.console.people.list` and `get`, `null` until known; left out without it): the address a person signs in with at Google, else what an administrator wrote, by which the plugin matches them to an account elsewhere; `person.email_changed` says that one changed, never what it is | the addresses of the people its role holders may see |
| `people:accounts` | saying which account at a messenger is which member's (`ctx.console.accounts`, [ADR-0164](../../adr/messenger.md)) | anyone's account at a messenger said to be a supervisor's, and so that person's word there taken as an instruction by the agent accounts the supervisor supervises; each change on the workspace's feed, under the plugin's name |
| `people:act` | acting for a person who did something elsewhere ([ADR-0072](../../adr/plugin-permissions.md)): `ctx.plugins.get(key).for(personId)` and `ctx.console.decisions.answer(id, answer, { for })`, within what the person may do as a member, whatever they administer, and what the plugin was granted, both | what its role holders may do as members, done in their name from elsewhere; the decisions on their plates answered |
| `projects:read` | the projects and members the caller may see | what the person sees |
| `projects:read:all` | every project and its members | the projects and who is in them |
| `board:read` | the tasks, a task's comment by its id, the decisions with the files put on them, the runs, the pictures in a comment and in a run's closing words, the documents and events of its board project and the projects it is placed on, for a person those among them the person may see | the content of those boards, to its role holders |
| `board:tasks` | tasks created in its projects; its own changed, closed, commented | tasks that mislead; each marked as the plugin's, put away by anyone |
| `board:decisions` | decisions raised in its projects; the answers to its own read | questions that mislead; never an answer of its own (an answer for a person is `people:act`) |
| `board:documents` | pages written under `plugins/<key>/` in its projects | pages that mislead, in its folder |
| `events:console` | hooks on the console's events of its board projects: the kind, the ids and the time, the content with `board:read` | when things happen on those boards |
| `notifications:read` | with a console event it hears, whom the console told of it ([ADR-0157](../../adr/decisions-and-notifications.md)); and the events of the workspace, `plugin.notified`, `workspace.notified`, `workspace.notes_waiting`, `workspace.directory_changed` and `workspace.bound_near`, of which the last two tell nobody since 0.9 | who is told of what on those boards, of any plugin's notices and of the workspace, and so what each member chose to be told of |
| `events:plugins` | hooks on the events other plugins emit | what they publish |
| `jobs` | runs on a schedule | time, within the bound |
| `outbound:<host>` | `ctx.fetch` to that host, a public address, over https | what it may read, sent to that host; a cost there |
| `outbound:webrtc` | WebRTC on its pages: connections from each person's browser to any address ([ADR-0066](../../adr/plugin-frames.md)) | what its pages are shown, sent anywhere from the person's browser; their address |
| `endpoints` | inbound requests under its path, a person's or a webhook's | input it accepts without verifying; the rate limit holds |
| `plugins:<key>` | that plugin's `api`, as the caller: a person passed through, or this plugin as itself with the roles granted to it ([ADR-0072](../../adr/plugin-permissions.md)); and that plugin's `plugin.enabled`, `plugin.disabled` and `plugin.upgraded` to its hooks | what that API gives the caller, or this plugin's own roles in it |
| `storage:sql` | a schema and a login role of its own | statements up to the timeout, within its schema |

Some capabilities need more than their row:

- `people:read:all`: the workspace's people events (`person.joined`, `person.deactivated`, `person.reactivated`, `person.role_changed`, `person.manager_changed`, `person.email_changed`, `person.updated`, `person.listed`,
  `person.unlisted`, an erasure that was asked for or called off as `person.erasure_asked` and `person.erasure_called_off`, and the teams' `team.created`, `team.renamed`, `team.removed`, `team.member_added`, `team.member_removed`, and the agent accounts' `agent.state_changed`) to its hooks, with their content.
- `people:accounts`: an agent account's wake from that messenger says by it who wrote, and whether a supervisor of the account did, whose own word there the account takes as an instruction ([ADR-0160](../../adr/agent-conduct.md)).
  It counts while the plugin is enabled and holds the capability, and every change is an event of the workspace under the plugin's name (`person.updated` with the field `account`, which a plugin that reads everyone hears as it hears any change of a member).
  It reads nobody and opens nothing else.
- `people:act`: a decision only where it is on their plate, a person's own only while they are in its project ([ADR-0077](../../adr/decisions-and-notifications.md)); recorded as the person's through the plugin.
- `notifications:read`: `data.told`, each `{ personId, kind, woken, followed }`, the kind one of the console's kinds of notification, `woken` where the console told the member itself, by a wake of its agent account,
  so that whoever carries notifications elsewhere carries that one to nobody, and `followed` where they are told because they turned that task's notifications on themselves, whatever their kinds; an empty list where nobody was told.
  The list is the same for every plugin, and the most a plugin sends on: a kind a member turned off in the console makes no notification, but of a task they turned on themselves (`followed`), and so names them in no other list.
  Which of it the plugin sends, and how, is the plugin's own to let a member choose:
  it offers the choice on a page of its own and by a command of its own, since an agent account chooses from the command as a person does from a page, and keeps it in its own records or tables, by the member's `personId` and the kind, and the console's settings, which are of everything a member is told, name no plugin and keep nothing of one.
  The event itself reaches the plugin as it did, whoever was told of it and whoever was not, so that what the plugin does with an event besides carrying it goes on.
  A plugin that holds it hears an event once the board's pass has read it, a few seconds after it happened.
  `console:workspace.notified`, what the console tells of its own accord ([notices](../rest/notices.md)), carries all there is to send as `data.notice` (`PluginHookNotice`), so that a carrier needs no words of its own for a notice, nor for one a later console adds:
  `{ key, item, state, tone, name, description, action, page }`, the last four what it is called, its sentence with every value filled in, the word of the way to it, each by language, and that way, a path of the console's address or `null`.
  `tone` is `warning`, `todo` or `info`, and always `info` for what is over, so that a carrier that colours by it says a good thing in no colour of a bad one.
  `state` is `stands`, `over` once it is mended, or `news`; `key` and `item` together are the same for what stands and for its end, so that a carrier may write the second over the first.
  `news` is said once and stands by itself, whatever its `key` and `item`: it ends nothing that stands, and no `over` is its end, as where an account that is stopped needs a hand before it moves.
  A moment in a sentence is in the workspace's time zone, or in UTC and said so.
  `console:agent.state_changed` and `console:agent.move_changed`, which `people:read:all` has a plugin hear, carry `data.notice` the same way: that an account was stopped, runs again or moved, and that it needs a hand first ([which](../rest/notices.md#what-the-feed-tells-of-an-agent-account)).
  It is for those `told` names and for nobody where that is empty, and one of these events that tells nothing has none.
  And in a member's own call, what that member chose to be told of (`ctx.console.notifications.settings`), so that it shows as off what is off in the console.

`outbound:<host>` names a host exactly or as `*.example.com`; the console resolves the host before connecting and refuses its own networks, as it does for a picture ([ADR-0048](../../adr/documents-and-files.md)).
A new version of a plugin that requires a capability its install was not consented to waits, disabled, as `needs consent`, until an administrator consents again; a new optional capability waits for nothing, and stays off until one is turned on.
`ctx.plugin.capabilities` says what the plugin holds, so that it offers what it can do; a page asks its own server.
