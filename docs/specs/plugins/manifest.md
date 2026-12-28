# The manifest

A page of [the specification of plugins](../plugins.md), whose words it uses.

The manifest is `console-plugin.json` at the root of the package.

| Field | Type | Rule |
|---|---|---|
| `key` | string | `^[a-z][a-z0-9-]{1,31}$`; unique in a console; not one of the reserved words below |
| `name`, `description` | `{ [language]: string }` | `en` required; a name up to 40 characters, a description up to 200 |
| `agentNote` | `{ [language]: string }` | one sentence for agents, up to 200 characters: what the plugin is for and when to use it; printed with the rules |
| `pluginApi` | integer | the major of the plugin API the plugin was written against; `1` |
| `console` | range | the consoles the plugin runs on, a semver range of the console's version as `requires` spells one (`>=0.4.3 <0.6`; a partial version is read with zeros filled in); left out, any console that serves `pluginApi`. A console outside it fails the plugin at discovery, saying the range and its own version, and answers the range on `GET /api/v1/plugins`; `console-plugin init` writes the line of the version the plugin is written against |
| `server` | path | the server module, relative to the package root; this and every path of the manifest is within the package, with no `.` or `..` segment, and the console finds no plugin whose path or a link along it leads out |
| `web` | path | the directory of the web bundle, with `index.js`; required where `pages` or `widgets` are declared |
| `skills` | path | the directory of the skills; `SKILLCDN.md` is then at the package root |
| `migrations` | path | the directory of SQL migrations; with `storage:sql` only |
| `capabilities` | string[] | what the plugin requires, from the catalogue ([Capabilities](capabilities.md)); `outbound:<host>` and `plugins:<key>` carry their parameter, `outbound:webrtc` is a word of its own; `plugins:<key>` never names the plugin itself, here or among the optional ones |
| `optionalCapabilities` | string[] | what it can go without ([ADR-0060](../../adr/plugins.md)): the same catalogue, never `storage:sql`, each named once across the two lists, at most 50 together; an administrator turns each on when enabling the plugin or later, off until then |
| `roles` | `{ [role]: { name, description, follows? } }` | role keys as `key`; up to 10; names and descriptions per language; `follows: "reports"` makes the role one held by what a person is in the directory, whoever someone active reports to, granted by nobody ([ADR-0068](../../adr/decisions-and-notifications.md)) |
| `defaultRole` | string | a role every member of the workspace holds without a grant; optional |
| `requires` | `{ [key]: range }` | other plugins this one needs, by a semver range of their version; they are enabled first and cannot be disabled while this one is |
| `grants` | `{ [key]: { roles, why } }` | the roles of other plugins the plugin asks to hold as itself ([ADR-0072](../../adr/plugin-permissions.md)): up to 10 plugins, each with `why`, localized, for the administrator who grants them when enabling or on the plugin's page; never of itself |
| `board` | `{ needs, defaults? }` | `needs` is `required`, `optional` or `none`; `defaults` the `key`, `name` and `description` per language of the project an administrator may make for it, and its mark where the plugin names one ([ADR-0155](../../adr/plugin-permissions.md)): `glyph`, an icon of the console's pack by its name (`leave`, `finance`, `customer`; the pack is `@skillcdn/console/icons`), and `color`, one of `gray`, `blue`, `green`, `orange`, `pink`, `purple`, `teal`, `yellow` |
| `settings` | Setting[] | up to 50, each `{ key, type, name, description?, required?, default?, min?, max?, options?, of? }` |
| `settingGroups` | Group[] | up to 10, each `{ key, name, description? }`, in the order the form shows them; the settings without a `group` come above them |
| `menu` | `{ group, order?, name? }` | the tab the plugin is under: a group of the console's (`people`, `customers`, `money`, `operations`, `marketing`, `engineering`, `reports`), or one the plugin declares with a `name` per language; `order` within the row, default 100 |
| `pages` | Page[] | up to 12, each `{ key, name, level, roles?, capability?, wide? }`; `level` is `workspace` or `project`; page keys as `key`, and not `frame`, `web` or `x` |
| `widgets` | Widget[] | up to 4, each `{ key, name, place, sizes, defaultSize?, roles?, capability? }`; `place` is `home:top` or `home:bottom`, early or late among the widgets, which stand under the projects on a page nobody arranged ([Widgets](tabs-widgets-and-look.md)) |
| `notices` | Notice[] | up to 20, each `{ key, to?, tone?, tell?, name, description, action?, glyph?, image?, page?, command?, roles?, capability? }`: what the plugin has to say to a member on the front page ([Notices](notices.md)) |
| `dataVersion` | integer | the version of the plugin's record shapes, from 1; raised with an entry in `upgrades` |
| `store` | object | `homepage`, `repository`, `keywords`, `icon`; the license is `package.json`'s |

Some fields need more than their row:

- `board`: An icon the pack of a console does not have, or a colour it does not know, is none there: the manifest holds each to how a name is spelled.
  The mark is the mark of the project made and of nothing else: the plugin itself has none on its tab, in the menu or on its settings page.
- `settings`: `key` a lowercase letter followed by letters and digits (`daysPerYear`), as code and `--set` name it; types `text`, `markdown`, `number`, `boolean`, `enum` (with `options`, each `{ value, name }`), `day`, `time` (`HH:MM`, read in the workspace's time zone), `person`, `project`, `secret`, `list` (with `of`, any type but `secret` and `list`);
  `min` and `max` bound a number, the length of a text or the items of a list; `default` fits the type, and `person`, `project` and `secret` have none; `group` names one of `settingGroups`, under which the form shows the setting;
  a `secret` may name `hosts`, the hosts it goes into a request to, and is sealed from the answers of, and no other (`slack.com`, `*.example.com`, as `outbound:<host>` names them), and `use: "verify"`, a secret that verifies signatures and signs nothing ([ADR-0070](../../adr/plugin-outbound.md));
  and `keyed: { max }`, a secret that keeps one value per key, up to `max` keys (1 to 1,000), a key being letters, digits, `_` and `-` up to 64 and no secret, never `required` and taking no `use` ([ADR-0111](../../adr/plugin-outbound.md)).
- `capability` of a page, a widget or a notice: one of `optionalCapabilities`, without which it is of no use.
  It is there while an administrator has the capability on, and while it is off it is in no menu, on no front page and at no address, for an administrator either, and none of the console's lists name it.
- `widgets`: `sizes` the sizes the widget comes in, each once, among `small` (2×2 cells of the front page's grid), `medium` (4×2), `large` (4×4), `wide` (8×2) and `full` (8×4), at least one of them `small`, `medium` or `large`, since a phone's grid is four cells across ([ADR-0062](../../adr/plugin-frames.md)),
  and `defaultSize` the one it starts at, on the page of someone who has arranged nothing too ([ADR-0147](../../adr/pages.md)), the first of them when left out ([ADR-0061](../../adr/pages.md));
  the one `size` of before, `third`, `half` or `full`, still reads, as `small`, `medium` or `wide`, the last with `medium` beside it for a phone's grid, and `console-plugin check` says what to write in its place.

Reserved words, which no `key` may be: the console's own paths and commands (`api`, `auth`, `plugins`, `plugin`, `settings`, `people`, `person`, `projects`, `project`, `work`, `decisions`, `decision`, `agents`, `categories`, `category`, `pages`, `connect`, `docs`, `doc`, `tasks`,
`task`, `runs`, `run`, `skills`, `skill`, `members`, `member`, `rules`, `goals`, `goal`, `feed`, `files`, `file`, `events`, `frame`, `web`, `console`, `skillcdn`, `runtime`, `new`, `me`, `help`, `records`, `enable`, `disable`, `grant`, `revoke`, `secret`, `export`, `purge`).
The list is `RESERVED_PLUGIN_KEYS` in `@skillcdn/console/plugin`.

An example, a plugin for leave:

```json
{
  "key": "leave",
  "name": { "en": "Leave", "ko": "연차" },
  "description": { "en": "Leave requests, approvals and balances.", "ko": "연차 신청, 승인, 잔여 일수." },
  "agentNote": { "en": "Records leave requests and raises their approval as decisions; balances per person.", "ko": "연차 신청을 기록하고 승인을 결정으로 올립니다. 사람별 잔여 일수." },
  "pluginApi": 1,
  "server": "dist/server/index.js",
  "web": "dist/web",
  "skills": "skills",
  "capabilities": ["people:read", "board:decisions", "events:console", "jobs"],
  "roles": {
    "employee": { "name": { "en": "Employee", "ko": "구성원" }, "description": { "en": "Requests leave and sees their own balance.", "ko": "연차를 신청하고 자기 잔여를 봅니다." } },
    "approver": { "name": { "en": "Approver", "ko": "승인자" }, "description": { "en": "Sees every request.", "ko": "모든 신청을 봅니다." } }
  },
  "defaultRole": "employee",
  "board": { "needs": "required", "defaults": { "key": "people-ops", "name": { "en": "People", "ko": "인사" }, "description": { "en": "Leave and the people's matters.", "ko": "연차와 인사 업무." }, "glyph": "leave", "color": "green" } },
  "settings": [
    { "key": "daysPerYear", "type": "number", "name": { "en": "Days per year", "ko": "연간 일수" }, "default": 15, "min": 0, "max": 365 },
    { "key": "approver", "type": "person", "name": { "en": "Approver", "ko": "승인자" }, "required": true }
  ],
  "menu": { "group": "people", "order": 10 },
  "pages": [
    { "key": "mine", "name": { "en": "My leave", "ko": "내 연차" }, "level": "workspace", "roles": ["employee"] },
    { "key": "requests", "name": { "en": "Requests", "ko": "신청" }, "level": "workspace", "roles": ["approver"], "wide": true }
  ],
  "widgets": [{ "key": "balance", "name": { "en": "Leave left", "ko": "남은 연차" }, "place": "home:top", "sizes": ["small"], "roles": ["employee"] }],
  "dataVersion": 1
}
```
