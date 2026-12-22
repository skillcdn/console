# The console's own secret replaced

The shell is set as resources.md "Conventions" says: the profile, the region, `cf`, `set_secret` and the ids of `scratch/notes.md`.

`AUTH_SECRET` keys everything the console seals, so it is never overwritten alone: it is replaced in three steps, and then nothing sealed is lost and nobody is signed out ([deploy/README.md](/deploy/README.md#rotating-the-secret)).
The plan names the three steps and the two pushes.

**1.
The new secret beside the old one.**
In the repository first, without pushing: one line more in the `secrets` of `deploy/api.task.json`, and of every other task definition that carries `AUTH_SECRET`,

```json
{ "name": "AUTH_SECRET_PREVIOUS", "valueFrom": "arn:aws:ssm:<region>:<account>:parameter/console/AUTH_SECRET_PREVIOUS" }
```

and `deploy/migrate.task.json` given the `environment` and the `secrets` of `deploy/api.task.json`, this line among them, where it does not carry them yet; commit.
Then the two values, neither ever shown: the old one from its parameter into the secrets file under its new name, a new one generated, both stored:

```sh
aws ssm get-parameter --name /console/AUTH_SECRET --with-decryption --query Parameter.Value --output text | set_secret AUTH_SECRET_PREVIOUS
node -e "process.stdout.write(require('node:crypto').randomBytes(36).toString('base64url'))" | set_secret AUTH_SECRET
node scratch/store-secrets.mjs store "$SECRETS" /console
```

Push at once, and watch the run to green: the services roll with both secrets.
Check: the `api` says so as it starts, `aws logs tail /console --since 15m --format short --log-stream-name-prefix api | grep 'previous secret'`.

**2.
What the old one sealed, sealed again.**
When the run is green and the services have rolled, the console's own step, as a one-off task from the migrate task definition with its word:

```sh
set -a; . deploy/console.env; set +a
NETWORK="awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$TASKS_SECURITY_GROUP],assignPublicIp=ENABLED}"
TASK=$(aws ecs run-task --cluster "$ECS_CLUSTER" --task-definition console-migrate --launch-type FARGATE --network-configuration "$NETWORK" --overrides '{"containerOverrides":[{"name":"migrate","command":["migrate","reseal"]}]}' --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster "$ECS_CLUSTER" --tasks "$TASK"
aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$TASK" --query 'tasks[0].containers[0].exitCode' --output text
aws logs tail /console --since 15m --format short --log-stream-name-prefix migrate | grep -E 'sealed again|previous secret opened'
```

The exit code is `0` and the line says `"left":0`: nothing is under the old secret any more.
`resealed` is how many values were sealed again; `unopened`, where it is not `0`, is how many were already lost before this, under a secret from an earlier time, which the person is told with their kinds (`kinds` in the line) so that their holders set them again.
An exit code of `1` with `left` above `0` means a task of the old definition was still running: wait for the rollout to end and run the step again.
An exit code of `78` means the task was not given the two secrets: step 1's lines are missing from `deploy/migrate.task.json`.
Where a second line follows on the step's first run, `the previous secret opened no value`, the old secret was not given as it was, whatever `left` says:
nothing was changed, step 3 waits, and the person is told that `AUTH_SECRET_PREVIOUS` must hold exactly the old value, given in the same form the old one was (here a parameter, copied from the old one as step 1 copies it), before it is put right and the step run again.

**3.
The old one taken out.**
Only after `"left":0`: the `AUTH_SECRET_PREVIOUS` line out of every task definition, commit, push, the run watched to green.
Then, on the person's word, the parameter deleted (`aws ssm delete-parameter --name /console/AUTH_SECRET_PREVIOUS`) and the secrets file deleted again.
The record's line, with the date.

Where the secret leaked to someone who may hold a copy of the database too, the tokens it sealed are made anew at their sources as well, each by whoever holds it: a pack token at the SkillCDN deployment, a plugin's credential at its service.
The person is told this at the plan.
