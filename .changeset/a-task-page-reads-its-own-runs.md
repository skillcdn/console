---
"@skillcdn/console": patch
---

Breaking: a project's pages no longer read the project's runs. Every page of a project read the newest five hundred runs of the whole project, each with its reports, on opening and again after each event, to show the runs of one task on its page; a task whose runs were older than those showed none. A task's page now reads the runs on that task and the decisions about it with its discussion, and reads them again when something happens to that task, and not when something happens elsewhere in the project. A task's page also kept its discussion and what happened to it current only until the project's feed held two hundred events, and now does so for as long as it is open. `useConsoleData` answers no `runs` any more: a page of your own reads the runs it shows with the client, `client.project(key).runs({ task })`.
