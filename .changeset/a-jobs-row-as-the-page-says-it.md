---
"@skillcdn/console": patch
---

The entry of 0.7.4 said that a job's row on an account's page tells when the job runs next. It does not, and did not in 0.7.4. Under a job's command the row says when it last ran, its exit code where it failed with one, since when what it wakes its agent for holds, how many runs were skipped and what it wakes for; how the last run ended and how often the job runs stand in the row's head ([ADR-0302](https://github.com/skillcdn/console/blob/main/docs/adr/runner.md)). A runner says no next run and the page works none out. Nothing changed on the page.
