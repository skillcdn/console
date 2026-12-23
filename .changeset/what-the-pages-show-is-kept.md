---
"@skillcdn/console": patch
---

What is done in another window, by the command, by an agent or in a messenger is on the page within seconds, whatever page it is: the number beside My decisions and the mark on the bell, the lists of the workspace, a person's decisions, how an agent account stands and what its sessions hold, a plugin's own events in its frames (ADR-0304, ADR-0316, ADR-0317). A person's work and the projects at a glance on the front page follow every half a minute.

After the update, load every page of the console that was left open again, and tell the people who use it to do the same. A page left open from 0.7 goes on showing the project as it was and what its own person does there, and nothing that anybody else does.

A session that ended elsewhere is seen at once in a window in view. The page stays as it is under the words "You are signed out", with a button to the sign-in, so that a comment or a document half written can be copied first. Where another person signed in in another window of the same browser, the window opens anew, and nothing of the person before stays. A project a person was taken off, or that is gone, leaves their page with a word in its place, and one that could not be loaded is tried again by itself. A plugin's frame hears of the plugin's commands on a project of more than two hundred events, where it stopped hearing them. A person whom their provider calls something else at a sign-in is said to have changed (`person.updated`), and the pages show the new name and picture.

For whoever runs a console: a project's tasks are read whole once and from then on what changed, where every window read every task again on every change. Each window in view holds one stream, on any page, where a project's pages alone held one; one out of view lets go of it after half a minute. Over HTTP/1.1 a browser has six connections to a host for all its windows, and the stream takes one: have the proxy in front speak HTTP/2 to browsers, and pass a stream on as it is written, or the pages read by the half minute alone. What else the streams ask of it is in `deploy/README.md`, "Behind a reverse proxy".
