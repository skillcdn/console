# Decisions: several workspaces in one deployment

A deployment that holds several workspaces: what a process builds for each of them, the database that names them, and what keeps one workspace's data from another's.
The one image and its roles are in [deploy.md](deploy.md), and who is in a workspace and who administers it in [workspace.md](workspace.md).
How these pages are kept is in [README.md](README.md).

## ADR-0360: A workspace is a unit a process builds over one database, and holds nothing outside it

Everything the `api` role builds for its database but the HTTP server is one value, a unit, made by a function that is given that database's configuration: the pool, the store of files, the app with its feed, the listener's connection, the jobs and the plugins, and the order they close in.
The `worker` role's jobs over a database are a unit the same way.
A role builds one and serves it; a process that holds several workspaces builds one for each, each over a database of its own, and closes one while the others serve.
A unit keeps what it opened in itself: a module keeps state only under the pool it belongs to, and what a process makes once, the loaded UI and the thread of previews, is handed to a unit and stays its maker's to close.
Why: two workspaces in one process must share no connection, no cache and no timer, and one that is closed must leave nothing behind; a unit the roles themselves run is one whose start and shutdown every deployment tries.
Rejected: a workspace's id carried through one pool and every query, where each query is a place one workspace's rows can be read for another; a process a workspace, which keeps a process for a workspace nobody is using; a second composition for several workspaces beside the roles' own, which would drift from it.
Spec: [runtime.md](../architecture/runtime.md), "Runtime: one image, several roles".
