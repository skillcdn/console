---
"@skillcdn/console": patch
---

A Discord server and a Slack workspace are named by the link of any channel or message there.
On the Settings page and in `console workspace edit --service`, `messenger=discord,server=https://discord.com/channels/<server>/<channel>` keeps the server's id, and `messenger=slack,workspace=https://acme.slack.com/archives/<channel>` keeps `acme.slack.com`: nobody has to turn on Discord's developer mode for the id any more.
A link that holds none, a direct conversation's or one of Slack's own pages say, is refused as before, and the REST API takes the value alone.
A service's name and a host are taken in small letters there, as a phone's keyboard begins with a large one: `Mattermost` is kept as `mattermost`.
`serviceAsTyped` reads both, for a console of your own.
