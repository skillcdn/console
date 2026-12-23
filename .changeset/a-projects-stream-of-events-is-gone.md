---
"@skillcdn/console": patch
---

Breaking: `GET /api/v1/projects/<key>/events/stream` is gone, and `eventStreamUrl` of the client with it; there is nothing at the old address. A program that follows a project asks `GET /api/v1/projects/<key>/events?after=<the last number it has>` every so often, or listens to `GET /api/v1/changes`, which names `project:<key>` when something of it changed, and then asks.

Breaking: `createGlanceReader`, `GlanceReader`, `GlanceReaderOptions`, `GLANCE_RETRY_MS` and `GLANCE_RETRY_MAX_MS` are gone. A composition of your own that shows projects at a glance calls `useGlances(data.actions.keep, client)`, which answers what the grid takes, `read` and `want`.
