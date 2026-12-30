# The phases in detail: conventions, access, plan, live, people and proof

What the phases of the skill do, command by command, with their checks; the longer ones have a page of their own, and so has what to do [when a step fails](when-a-step-fails.md).
Placeholders are in angle brackets.
The run keeps its notes (ids, names, endpoints) in `scratch/notes.md` of the run's folder; `DEPLOY.md` is written from them at the end.
Facts that move carry the month they were checked; the vendor's reference is the source when one has moved ([when-a-step-fails.md](when-a-step-fails.md) "Facts that move").

## Conventions

The run's folder is the deployment repository to be; `scratch/` in it holds the scripts, the request bodies and the notes, and never enters git.
Every AWS command runs as the deployer, in the region of the plan; every Cloudflare call carries the token from its file.
Set once per shell, in the run's folder (the shell is bash: Git Bash on Windows, bash or zsh elsewhere):

```bash
export MSYS_NO_PATHCONV=1                 # Git Bash on Windows: keep /console and the like as written
export AWS_PROFILE=console AWS_REGION=<region>
printf 'Authorization: Bearer %s\n' "$(tr -d '\r\n ' < .cf-token)" > scratch/auth.txt   # the header from a file, never on a command line
cf() { curl -sS "https://api.cloudflare.com/client/v4$1" -H @scratch/auth.txt -H "Content-Type: application/json" "${@:2}"; }
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
SECRETS=../console-secrets.json          # outside the repository; made by the first `set` below, never a copy of assets/secrets.example.json
```

Every id the run makes or finds (`CF_ACCOUNT`, `ZONE`, `VPC`, `SUBNETS`, `TASKS_SG`, `DB_SG`, `ENDPOINT`, `BUCKET`, `TUNNEL`, the rules' ids) goes into `scratch/notes.md` as it is made, as a line `NAME=value`, and a new shell sets them again from there (`set -a; . scratch/notes.md; set +a` when the file holds nothing but such lines):
phases 5 to 7 come after a ten-minute watch, or after a pause of hours, almost always in a new shell.
Where every command runs in a new shell, as some agents' tools do, the lines above go in `scratch/env.sh`, sourced at the start of every command; a wait longer than one command may take (the database, the workflow's run, a sign-in) runs in the background or is polled.

A value that must not be seen goes through a file or a pipe, never a command line:
`aws ... --cli-input-json file://scratch/<file>` for a request that carries one, and the scripts of this skill ([import-aws-key.mjs](../scripts/import-aws-key.mjs), [store-secrets.mjs](../scripts/store-secrets.mjs), [github-app.mjs](../scripts/github-app.mjs)), copied to `scratch/`, for the key, the parameters and the GitHub App.
A response that carries one is piped straight into the secrets file:

```sh
set_secret() { node scratch/store-secrets.mjs set "$SECRETS" "$1"; }   # reads the value from standard input
node -e "process.stdout.write(require('node:crypto').randomBytes(36).toString('base64url'))" | set_secret AUTH_SECRET
```

## Phase 1: Access

1. The folder: `mkdir -p <folder>/scratch && cd <folder> && git init -b main`, and `.gitignore` with `.cf-token`, `.aws-key.csv`, `scratch/`, `*.pem`, `console-secrets.json`, `node_modules/`, `console-ui/dist/`, `.env`, `.env.*`, `.skillcdn-console.json` (which `console use` writes in phase 6, and which belongs to a checkout people work in, not to the deployment), before anything else is written.
2. The command and the scripts: `npm install -g @skillcdn/console` (`EACCES` there: [when-a-step-fails.md](when-a-step-fails.md)), then copy `$(npm root -g)/@skillcdn/console/skills/deploying-a-console/scripts/*.mjs` into `scratch/` (or write them there from the connection's copy of the skill).
3. The key: the person saved `.aws-key.csv` in the folder ([access.md](access.md)).
   `node scratch/import-aws-key.mjs .aws-key.csv console` writes the profile and deletes the file.
   Then `aws configure set region <region> --profile console`.
4. `aws sts get-caller-identity`: the account id and `user/console-deployer`.
   A refusal means the key is wrong or not yet active (a minute after creation).
5. The network: `aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text`.
   `None`: the-foundation.md "The network" makes one.
   Then the subnets, once there is a VPC: `aws ec2 describe-subnets --filters Name=vpc-id,Values=<vpc> Name=default-for-az,Values=true --query 'Subnets[].SubnetId' --output text`.
6. The token: `cf /user/tokens/verify` answers `"status": "active"`;
   `cf "/zones?name=<domain>" > scratch/zone.json` the zone, with its id, its `status` and its account (`ZONE=$(jq -r '.result[0].id' scratch/zone.json)`, `CF_ACCOUNT=$(jq -r '.result[0].account.id' scratch/zone.json)`).
   An empty list means that the domain is not on Cloudflare yet: `CF_ACCOUNT=$(cf /accounts | jq -r '.result[0].id')`, and the zone is made now, as the-foundation.md "The zone, first" says:
   the one thing made before the plan, since it costs nothing, is undone as easily, and its nameservers must reach the person in the second message.
   A zone that exists: `cf "/zones/$ZONE/dns_records" | jq '.result | length'`; records of its own mean the zone serves the organization's site already, which the access record says and the-foundation.md "A zone that serves other hosts" acts on.
7. The git host: `gh auth status`; the owner the person named is theirs or an organization they are in (`gh api user`, `gh api user/orgs`).
8. The tools: `node --version` (24 or newer), `git --version`, `jq --version`, `curl --version`.

Report what is missing in one message, with the row of access.md to add, before the plan.

## Phase 2: Plan and estimate

Nothing is created, but for the zone of phase 1, which costs nothing.
The size from the answer and its numbers ([sizing.md](sizing.md) "The sizes"); the prices read and the estimate computed ("Reading today's prices"); the names:

| Resource | Name |
|---|---|
| Cluster; services; task families | `console`; `api`, `worker`; `console-api`, `console-worker`, `console-migrate` |
| Database instance, subnet group, user, database | `console`, `console`, `console`, `console` |
| Bucket | `console-files-<account id>` (bucket names are global; the account id makes it unique), read and written by the task's role |
| Image repository, log group | `console`, `/console`; the connector's image in the same repository under `cloudflared-<version>` |
| Roles | `console-task-execution`, `console-task`, `console-github-deploy` |
| Security groups | `console-tasks`, `console-db` |
| Parameters | `/console/<NAME>`, one per secret of the secrets file |
| Tunnel, hostname | `console`, `<hostname>` |
| Deployment repository | `<owner>/<the folder's name>`, private |

The plan message is the estimate message of sizing.md followed by the line in the-first-deployment.md "Phase 2: Plan and estimate".

## Phases 3 and 4: the foundation and the repository

[the-foundation.md](the-foundation.md); then [the-task-definitions.md](the-task-definitions.md) and [the-deployment-repository.md](the-deployment-repository.md).

## Phase 5: Live

```sh
cf "/zones?name=<domain>" | jq -r '.result[0].status'                                    # active; else the wait of the skill
curl -sS -o scratch/readyz.txt -w '%{http_code}\n' https://<hostname>/readyz              # 200 (a file, not /dev/null: see when-a-step-fails.md)
curl -sS https://<hostname>/api/v1/me | jq .signIn                                         # the providers set, asked as nobody
cf "/accounts/$CF_ACCOUNT/cfd_tunnel/$TUNNEL/connections" | jq '.result | length'          # 1 or more
aws ecs describe-services --cluster console --services api --query 'services[0].[runningCount,deployments[0].rolloutState]'   # [<the size's api count>, "COMPLETED"]
aws logs tail /console --since 15m --format short | grep -E 'migrations applied|api listening|files go to the bucket'
```

The three log lines are the console's stable start lines (`deploy/README.md` "Process contract"); `files go to the bucket` carries `"credentials":"platform"`.

Then the budget alert, at one and a half times the estimate, to the address of the plan, which emails when the month's bill passes it or is forecast to:

```sh
aws budgets create-budget --account-id $ACCOUNT --budget file://scratch/budget.json --notifications-with-subscribers file://scratch/notifications.json
```

`scratch/budget.json`: `{"BudgetName":"console","BudgetType":"COST","BudgetLimit":{"Amount":"<estimate x 1.5>","Unit":"USD"},"TimeUnit":"MONTHLY"}`; `scratch/notifications.json`:
`[{"Notification":{"NotificationType":"ACTUAL","ComparisonOperator":"GREATER_THAN","Threshold":100,"ThresholdType":"PERCENTAGE"},"Subscribers":[{"SubscriptionType":"EMAIL","Address":"<email>"}]},{"Notification":{"NotificationType":"FORECASTED","ComparisonOperator":"GREATER_THAN","Threshold":100,"ThresholdType":"PERCENTAGE"},"Subscribers":[{"SubscriptionType":"EMAIL","Address":"<email>"}]}]`.
The person confirms the subscription from the email AWS sends.

## Phases 6 and 7: the first people, and the proof

First the administrators the record names, each by their GitHub login or Google address, granted with the image's role `admin` as a one-off task from the migrate task definition ([deploy/README.md](/deploy/README.md#the-first-administrator)); the line it writes is the answer:

```sh
set -a; . deploy/console.env; set +a
NETWORK="awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$TASKS_SECURITY_GROUP],assignPublicIp=ENABLED}"
TASK=$(aws ecs run-task --cluster "$ECS_CLUSTER" --task-definition console-migrate --launch-type FARGATE --network-configuration "$NETWORK" --overrides '{"containerOverrides":[{"name":"migrate","command":["admin","grant","<login>"]}]}' --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$ECS_CLUSTER" --tasks "$TASK"
aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$TASK" --query 'tasks[0].containers[0].exitCode' --output text    # 0
aws logs tail /console --since 15m --format short --log-stream-name-prefix migrate | grep -E 'administrator|administers'
```

Then the person signs in and makes the first project on the pages (the-first-deployment.md "Phase 6: The first people").
Then, in the run's folder:

```sh
console login --url https://<hostname> --agent deploying-a-console     # relay the address and the code and run it once more as it says; the person approves
console use <key> --url https://<hostname>                              # from here on every command in this folder goes to this console
printf '# Deployment check\n\nHanded in by the deploying agent on <date> to prove the bucket.\n' > scratch/deployment-check.md
NUMBER=$(console task new "Deployment check" --body "What this run deployed, in a few lines: the size, the address, what is owed." --json | jq -r .number)
RUN_ID=$(console take "$NUMBER" --json | jq -r .run.id)                 # take answers the run and the task
console hand-in scratch/deployment-check.md --label "the check"
HASH=$(console run "$RUN_ID" --json | jq -r '.artifacts[0].file.sha256')
aws s3api head-object --bucket $BUCKET --key "$HASH"                    # the object, with its size
console finish --summary "Deployed <size> at <address>; owed: <what the delivery names>."
```

The hash `console run` shows is the object's key in the bucket (no prefix is set); `head-object` finding it proves the file went to the bucket and that the console reads it back from there.
`console help <command>` is right where this differs from it.

## Phase 8: the record

[the-record.md](the-record.md): the template of `DEPLOY.md`, and how it is pushed.

## As infrastructure code

An organization that writes this shape as infrastructure code (Terraform, for one) instead of running the commands keeps the same resources, names and contract; the first such rendering found these worth knowing (2026-10).
A tunnel resource with its configuration at Cloudflare (`config_src = "cloudflare"`) and no secret of its own keeps the tunnel's secret out of the state, and the connector token is then read by a script straight into the secret store rather than through a data source, which would land it in the state.
The database's password and the parameters go in as write-only arguments where the provider has them, for the same reason.
Where the secret store is Secrets Manager rather than the parameter store, two halves of a key pair (the bucket on R2) fit one JSON secret, which a task definition reads by key (`arn:...:secret:<name>:S3_ACCESS_KEY_ID::`).
The tasks' role, the connector beside `api`, the read-only root filesystem and the rollout's state apply as written.
