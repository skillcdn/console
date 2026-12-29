# Phase 8: the record

`DEPLOY.md`, in the organization's language, from this template:

```markdown
# The console's deployment

Made on <date> with the skill `deploying-a-console` of the SkillCDN Console (skillcdn.ai/gh/skillcdn/console), from release `@skillcdn/console@<version>` of `skillcdn/console` (commit `<CONSOLE_REF>`).

## What exists

| What | Where |
|---|---|
| The console | https://<hostname>, through Cloudflare (zone <domain>, tunnel `console`, id `<tunnel id>`) |
| Cloudflare rules | The rate limiting rule `console: sign-in and connect, per client` (ruleset `<id>`, rule `<id>`); always HTTPS as <the zone's setting | the redirect rule `console: https only` (ruleset `<id>`, rule `<id>`) | the zone's own setting, on already> |
| AWS account and region | <account id>, <region> |
| Containers | ECS cluster `console`; services `api` (<n> tasks of <cpu>/<memory>)<, `worker`>; task families `console-api`, `console-migrate`<, `console-worker`> |
| Database | RDS PostgreSQL <version>, `console`, <class>, <storage>, <one zone | two zones>, backups 7 days, deletion protection on |
| Files | S3 bucket `console-files-<account>`, read and written by the task's role `console-task`; no key exists |
| Secrets | SSM Parameter Store, `/console/*`: <the names> |
| Logs | CloudWatch Logs `/console`, kept 30 days |
| Images | ECR `console`: one tag per deployment, and the connector's image under `cloudflared-<version>` |
| Roles | `console-task-execution`, `console-task` (the bucket), `console-github-deploy` (assumed by this repository's `main`) |
| Size and cost | `<size>`; about <estimate> a month at <date>'s prices; a budget alert at <amount> emails <address> |

## How it is run

- **A deployment** is a push to `main` that touches `deploy/` or `console-ui/`: the workflow builds the image, runs the migrations, and rolls the services. `gh run list` shows the runs.
- **A new version of the console:** set `CONSOLE_REF` in `deploy/console.env` to the commit of the newest release tag of the line of versions the console is on, 0.9 say: the last line of `git ls-remote --tags https://github.com/skillcdn/console 'refs/tags/@skillcdn/console@0.9.*' | sort -t@ -k3 -V` is the highest version of that line, with the commit in its first column, and a release of a newer line is no push alone ([versions](/docs/specs/versions.md#to-the-next-line)); move `console-ui/` to the same version of the package when there is one; push. A version of the next line, 0.10 after 0.9, takes the commands of the line before still, leaves off every plugin published for that line, and no longer has what that line announced as going: go by "To the next line" of https://github.com/skillcdn/console/blob/main/docs/specs/versions.md, which begins before the push, one line at a time. **A new connector:** `CLOUDFLARED_VERSION` there, push.
- **A person added or removed:** with an organization at GitHub (`GITHUB_ORG`), in the organization, which the console reads every ten minutes; otherwise on the People page, or with `console person add <login>` and `console person deactivate <member>`, by an administrator; nothing to push. With a Google Workspace, everyone of `GOOGLE_WORKSPACE_DOMAIN` is in. Once an administrator connects the Workspace's directory on the Settings page, whoever is suspended or deleted there is out within ten minutes. The first administrators are granted with a one-off task (the skill's resources.md, "Phases 6 and 7"), and make others on the People page.
- **The next size:** the numbers in `deploy/api.task.json` (and `deploy/worker.task.json` at `large`), `API_COUNT` and `WORKER_COUNT` in `deploy/console.env`, push; to `large`, also `deploy/worker.task.json` written as the skill's the-task-definitions.md gives it and `WORKER_IN_PROCESS` dropped from the api task; the database: `aws rds modify-db-instance --db-instance-identifier console --db-instance-class <class> --apply-immediately` (a few minutes of unavailability).
- **A secret rotated:** the new value into a secrets file of the same shape with the skill's script (`set`), then `node <the script> store <file> /console`, which overwrites the parameter in its tier (`$(npm root -g)/@skillcdn/console/skills/deploying-a-console/scripts/store-secrets.mjs`; `DATABASE_CA` is in the advanced tier, which an `aws ssm put-parameter --overwrite` by hand must name with `--tier Advanced`); then `aws ecs update-service --cluster console --service api --force-new-deployment`. **The console's own secret (`AUTH_SECRET`)** is never overwritten alone: it is replaced with the skill, in three steps that lose nothing it sealed and sign nobody out.
- **The organization's own console:** its source in `console-ui/` (building-a-console makes it); a push builds it into the image.
- **The database restored:** from the backups of seven days, into a new instance and never over the one that is there, on your word and after you said from when the board will be: "Restoring the database" in [running-it-again.md](running-it-again.md) is the order, step by step, and the instance put aside is deleted only once you have seen the board.
- **Paused:** `aws ecs update-service --cluster console --service api --desired-count 0` (and `worker`), `aws rds stop-db-instance --db-instance-identifier console` (seven days at most); the reverse resumes.
- **Removed:** "Removing" in [running-it-again.md](running-it-again.md), resource by resource, confirmed.

## What is owed

<a provider's secret said later, with its steps; nameservers; a secret pasted into the chat, to be made anew; nothing>

## Verified on <date>

`/readyz` 200 at the address; <who> signed in as administrator; project `<key>` made; the agent connected with a code; the deployment check handed in and found in the bucket under its hash; workflow run <id> green.
```

A change to `DEPLOY.md` or `README.md` alone does not run the workflow (its `paths`), so the record is pushed without a deployment: `git add DEPLOY.md README.md && git commit -m "The record" && git push`, never `git add -A` here, after `git status --short` shows nothing else of the folder as untracked (`scratch/`, the files and `.skillcdn-console.json` are ignored).
