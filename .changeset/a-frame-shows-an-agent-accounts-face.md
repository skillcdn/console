---
"@skillcdn/console": patch
---

Breaking: `people.picture(id)` of a plugin's frame answers `{ src, kind }`, and no longer the address alone; `null` stands for a person with no picture, as before.
It answers for an agent account too, with the face the console's own pages draw, a console's own avatar sets among them; `kind` is `person` or `agent`, so that a frame shows an agent account as a soft square (`sc-avatar sc-avatar-drawn`) as the console does.
A bundle built with a version before shows the face with nothing changed, as it shows a person's.

`PluginClient.personPicture` answers the bytes of a person's picture or, for an agent account, `{ avatarParts }`, as `GET /api/v1/plugins/<key>/people/<id>/picture` does.
