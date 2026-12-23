# Phase 4: the task definitions, `deploy/`

What runs and with which numbers; how it is built and rolled is [the-deployment-repository.md](the-deployment-repository.md).
In the run's folder, write:

## `deploy/console.env`

```sh
CONSOLE_REPOSITORY=https://github.com/skillcdn/console.git
CONSOLE_REF=<the commit of the release tag pinned at the plan>
CLOUDFLARED_VERSION=<the connector's newest release, which gh api repos/cloudflare/cloudflared/releases/latest --jq .tag_name prints>
AWS_ACCOUNT_ID=<account id>
AWS_REGION=<region>
ECR_REPOSITORY=console
ECS_CLUSTER=console
SUBNETS=<subnet ids, comma-separated>
TASKS_SECURITY_GROUP=<the tasks' security group id>
API_COUNT=<1 | 1 | 2>
WORKER_COUNT=<0 | 0 | 1>
PLATFORM=linux/amd64
```

`PLATFORM=linux/arm64` with `cpuArchitecture` `ARM64` in the task definitions when the organization's builds run on ARM runners (sizing.md "Options the plan offers").

## `deploy/api.task.json`

The task definition of the `api` role with the tunnel's connector beside it, in the shape `register-task-definition` takes; the workflow fills both `image` fields.
At `small` and `medium`, `WORKER_IN_PROCESS` is `true` and there is no `worker.task.json`; at `large`, it is left out and the worker is a service of its own.

```json
{
  "family": "console-api",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "<256 | 512 | 512>",
  "memory": "<512 | 1024 | 1024>",
  "runtimePlatform": { "operatingSystemFamily": "LINUX", "cpuArchitecture": "X86_64" },
  "executionRoleArn": "arn:aws:iam::<account>:role/console-task-execution",
  "taskRoleArn": "arn:aws:iam::<account>:role/console-task",
  "containerDefinitions": [
    {
      "name": "api",
      "image": "<image>",
      "essential": true,
      "command": ["api"],
      "readonlyRootFilesystem": true,
      "portMappings": [{ "containerPort": 11199, "protocol": "tcp" }],
      "environment": [
        { "name": "PUBLIC_URL", "value": "https://<hostname>" },
        { "name": "WORKSPACE_NAME", "value": "<the board's name, such as Acme Console>" },
        { "name": "WORKER_IN_PROCESS", "value": "true" },
        { "name": "TRUSTED_PROXIES", "value": "127.0.0.1,::1" },
        { "name": "PROXY_HEADERS", "value": "cloudflare" },
        { "name": "HTTP_KEEP_ALIVE_SECONDS", "value": "100" },
        { "name": "GITHUB_CLIENT_ID", "value": "<the GitHub App's client id>" },
        { "name": "GITHUB_APP_ID", "value": "<the GitHub App's id, or drop the three lines of the organization>" },
        { "name": "GITHUB_ORG", "value": "<the organization's login at GitHub>" },
        { "name": "SKILLS_ADDRESS", "value": "<the organization's skills address, or drop the line>" },
        { "name": "S3_ENDPOINT", "value": "https://s3.<region>.amazonaws.com" },
        { "name": "S3_BUCKET", "value": "console-files-<account>" },
        { "name": "S3_REGION", "value": "<region>" },
        { "name": "S3_CREDENTIALS", "value": "platform" }
      ],
      "secrets": [
        { "name": "DATABASE_URL", "valueFrom": "arn:aws:ssm:<region>:<account>:parameter/console/DATABASE_URL" },
        { "name": "DATABASE_CA", "valueFrom": "arn:aws:ssm:<region>:<account>:parameter/console/DATABASE_CA" },
        { "name": "AUTH_SECRET", "valueFrom": "arn:aws:ssm:<region>:<account>:parameter/console/AUTH_SECRET" },
        { "name": "GITHUB_CLIENT_SECRET", "valueFrom": "arn:aws:ssm:<region>:<account>:parameter/console/GITHUB_CLIENT_SECRET" },
        { "name": "GITHUB_APP_PRIVATE_KEY", "valueFrom": "arn:aws:ssm:<region>:<account>:parameter/console/GITHUB_APP_PRIVATE_KEY" }
      ],
      "healthCheck": {
        "command": ["CMD-SHELL", "node -e \"fetch('http://127.0.0.1:11199/readyz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))\""],
        "interval": 15,
        "timeout": 5,
        "retries": 3,
        "startPeriod": 60
      },
      "stopTimeout": 30,
      "logConfiguration": { "logDriver": "awslogs", "options": { "awslogs-group": "/console", "awslogs-region": "<region>", "awslogs-stream-prefix": "api" } }
    },
    {
      "name": "tunnel",
      "image": "<the workflow fills it: the connector's image, mirrored into the repository>",
      "essential": true,
      "command": ["tunnel", "--no-autoupdate", "run"],
      "secrets": [{ "name": "TUNNEL_TOKEN", "valueFrom": "arn:aws:ssm:<region>:<account>:parameter/console/TUNNEL_TOKEN" }],
      "dependsOn": [{ "containerName": "api", "condition": "HEALTHY" }],
      "stopTimeout": 10,
      "logConfiguration": { "logDriver": "awslogs", "options": { "awslogs-group": "/console", "awslogs-region": "<region>", "awslogs-stream-prefix": "tunnel" } }
    }
  ]
}
```

With Google: `GOOGLE_CLIENT_ID` and `GOOGLE_WORKSPACE_DOMAIN` in `environment`, `GOOGLE_CLIENT_SECRET` in `secrets`; without GitHub, the two GitHub entries are dropped.
The connector starts only once the console is ready (`dependsOn` on the health check, which is `/readyz`), and stops first when the task stops, so a rollout never routes to a task that is not serving; the console's `stopTimeout` of 30 seconds is above its grace period of 20.
The console sees every request from the loopback with the client's address in `cf-connecting-ip`, which is why the trusted proxies are the loopback's two addresses; `PROXY_HEADERS=cloudflare` names that header and the ones Cloudflare names the client's place in, which a person sees beside their sessions and beside a request to connect:
the country on every request, the region and the city once the zone's managed transform "Add visitor location headers" is on (deploy/README.md "Behind a reverse proxy"), a setting of the whole zone, which the run leaves alone and tells the person of at the end, for them to turn on in the dashboard if they want it;
its keep-alive of 100 seconds outlasts the connector's idle timeout of 90 (checked 2026-10).
The image writes nothing to its filesystem, so the root filesystem is read-only (`deploy/README.md` "The image"); the connector's is not, since it is not the console's image.
The image is the Node.js base, which has no `curl`, so the health check uses Node itself.
The bucket's credentials are the task's role's, which the platform hands the container at an address it sets in the environment (`AWS_CONTAINER_CREDENTIALS_RELATIVE_URI`); nothing of that is written here.

## `deploy/worker.task.json` (at `large`)

The same with `"family": "console-worker"`, `"cpu": "256"`, `"memory": "512"`, one container `worker` with `"command": ["worker"]` and the read-only root filesystem, the `environment` and the `secrets` of `api.task.json` with `WORKER_IN_PROCESS` left out, the same task role, no port, no health check, `"stopTimeout": 30`, the log stream prefix `worker`, and no tunnel.
The worker reads the organization at GitHub and the Workspace's directory every ten minutes, which takes the whole of signing in, since the console starts on all of it or none; it opens what is sealed with `AUTH_SECRET`, and runs the plugins' hooks and jobs, which write to the bucket.
A worker given only the database would leave in whoever left the organization.

## `deploy/migrate.task.json`

The same with `"family": "console-migrate"`, `"cpu": "256"`, `"memory": "512"`, one container `migrate` with `"command": ["migrate"]` and the read-only root filesystem, `secrets` `DATABASE_URL` and `DATABASE_CA`, no environment, no port, no health check, the log stream prefix `migrate`, and no tunnel: a connector must never start for a one-off task.
Where the image carries plugins, the task takes the `environment`, the `secrets` and the task role of `api.task.json` as well:
the role runs the plugins' upgrades, and an upgrade that reads a file of the plugin's records finds it only in the bucket the `api` wrote it to ([deploy/README.md](/deploy/README.md#plugins-in-the-image)); the console starts on the whole of signing in or on none of it, so the `secrets` come with the `environment`.
The same `environment` and `secrets` are what the step that ends a rotation of the console's own secret runs with ([the-consoles-own-secret.md](the-consoles-own-secret.md)).

## Without a pipeline

A deployment that is rolled by hand, or on a platform that runs one task definition and nothing before it, can run `migrate` inside the tasks instead of as a one-off:
a container `migrate` in `api.task.json`, and at `large` in `worker.task.json` too, from the same image with `"command": ["migrate"]`, `"essential": false` and the `secrets` of the migrate task, and the role's own container with `"dependsOn": [{ "containerName": "migrate", "condition": "SUCCESS" }]` (the tunnel keeps its `dependsOn` on `api`).
Every task of every role then migrates before it serves; tasks that start together wait on the advisory lock the migration takes, five minutes at most, and then end with `70`, so none races another; a migration that fails leaves the role's container unstarted and the circuit breaker rolls the deployment back.
The contract then holds per task rather than per rollout, which hard rule 8 allows in these words.
The one-off task stays the default here because it stops the rollout before a single task is replaced.
