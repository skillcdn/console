---
name: deploying-a-console
description: "Deploys a SkillCDN Console for an organization on AWS behind Cloudflare, from a person's machine, no developer needed: a few plain questions (how many people, the address, how people sign in and who is in, the organization's skills, its website, whose look it takes by default), the monthly cost before anything is made, then the database, bucket, secrets, tunnel and containers, a private repository that redeploys on every push, the first administrator signed in, the first project, an agent connected and proven with a file handed in. Also grows it, updates it to a new version, installs a plugin, adds a member or rotates a secret. Use when a person says 'set up a console for our company', 'deploy the console', 'host the console on AWS', 'upgrade our console', 'we need a bigger size'. To build the pages alone, use building-a-console; to write a plugin, building-a-plugin; to work tasks, working-the-board. Every purchase and push is confirmed with its price; nothing is spent without the person's word."
license: Apache-2.0
compatibility: Needs a shell with Node.js 24 or newer, git, curl, jq and the AWS CLI v2, the gh command signed in or an empty repository the person made, network access to AWS, Cloudflare, GitHub and npm, an AWS account and a domain on Cloudflare the person can create a key and a token for, and a browser on any device for the few steps only a signed-in person can take. Works in any agent that can run a shell and write files; on Windows, in Git Bash with path conversion off.
metadata:
  author: skillcdn
  version: "1.12"
skillcdn:
  translations:
    ko:
      title: 조직의 콘솔 배포하기
      description: "조직의 SkillCDN 콘솔을 AWS와 Cloudflare에 배포합니다. 개발자가 아니어도 됩니다: 쉬운 질문 몇 개(몇 명이 쓰는지, 주소, 로그인 방식과 구성원, 조직의 스킬, 디자인의 기본이 되는 웹사이트)를 묻고, 무엇을 만들기 전에 맞는 크기와 그 다음 크기의 월 비용을 보여준 뒤, 데이터베이스·버킷·비밀·터널·컨테이너를 만들고, 조직의 디자인을 이미지에 담고, 푸시마다 다시 배포되는 비공개 저장소를 남기고, 첫 관리자를 로그인시키고, 첫 프로젝트를 만들고, 에이전트를 연결해 파일 제출과 되읽기로 증명합니다. 규모 키우기, 새 버전으로 올리기, 이미지에 플러그인 설치, 구성원 추가, 비밀 교체도 합니다. '우리 회사 콘솔 세팅해줘', '콘솔 배포해줘', 'AWS에 콘솔 올려줘', '콘솔 업그레이드해줘', '더 큰 크기가 필요해', '연차 플러그인 설치해줘'라고 할 때 쓰세요. 페이지만 만들 때는 building-a-console, 플러그인을 만들 때는 building-a-plugin, 작업을 할 때는 working-the-board를 쓰세요. 구매와 푸시는 하나하나 가격과 함께 확인받고, 사람의 말 없이는 아무것도 쓰지 않습니다."
---
# Deploying a console for an organization

What goes in: an AWS account, a domain on Cloudflare or one to buy, and the answers to a few plain questions.
What comes out: the console at `https://<hostname>`, signed in by its first administrator, with a first project and an agent connected; running as containers on AWS next to a managed PostgreSQL and a bucket, reached only through Cloudflare, every secret in a parameter store;
a private deployment repository whose every push rebuilds and redeploys; a budget alert; and a record, `DEPLOY.md`, of what exists and how it is run.
The person never needs to know the cloud: every choice is derived from their answers, shown with its cost, and changed when they ask.
The shape and why it was chosen are [ADR-0017](/docs/adr/deploy.md); what the console asks of any platform is [deploy/README.md](/deploy/README.md).
For one machine, a trial, or a closed network that reaches no cloud, the smallest install of [deploy/README.md](/deploy/README.md#the-smallest-install-and-a-closed-network) is the shape, not this skill: the image next to PostgreSQL with the packs in a directory, carried in where nothing is reachable.
A trial on one's own computer, from nothing to a first task worked on the board, is the skill [trying-a-console](/skills/trying-a-console/SKILL.md).

## How the person is involved

- **Questions:** one message at the start, the inputs that the request leaves open ([the-first-deployment.md](references/the-first-deployment.md)), in plain words.
  Then a second message, so that the questions stay short: the order of cost for the size ([sizing.md](references/sizing.md)'s snapshot, named as such) and the two credentials to create ([access.md](references/access.md)), so that the person knows what it costs before an account or a key exists, and the credentials are ready when the plan is.
- **Checkpoints:** the plan with today's cost, before anything is made; each purchase with its price (a domain); a secret only the person holds, asked with the exact steps once the address is known; the first push, which starts the first build and makes the address public once it serves; the record's push; the deletion of the secrets file and the token file.
  One short message each, with the recommendation, and "OK", in the person's language, continues.
- **Go-ahead:** when the person says to go ahead alone, the reports between phases need no answer.
  The plan, a purchase, every push and a deletion are confirmed in every mode.
- **Waiting:** what only the person or the world can finish, the run waits for, in the open.
  A domain whose nameservers the person must change answers at Cloudflare minutes to hours later: the zone, which costs nothing and is undone as easily, is made in phase 1, the one thing made before the plan, so that the steps go out in the second message, and from phase 5 the run checks the zone every ten minutes for up to an hour, saying so;
  still not there, it stops with the record saying what waits and resumes at phase 5 when the person says the nameservers are set.
  The only way of signing in answered `later` means nobody can sign in: the run stops at phase 5 the same way and resumes when the secret is in the secrets file.
- **Changes mid-run:** applied from that point.
  What was created is kept and recorded, never silently deleted.
- **Language:** messages to the person in the language they wrote in; the repository's files in English, its `README.md` and `DEPLOY.md` in the language the person wrote in, unless they name another.

## Requirements

| What | Used for |
|---|---|
| A shell with Node.js 24 or newer, git, curl, jq and the AWS CLI v2 (`aws --version`); on Windows, Git Bash with `export MSYS_NO_PATHCONV=1`, since Git Bash otherwise rewrites an argument that starts with `/` (a log group, a parameter) into a Windows path before a program sees it | Every command of the run; the deployment repository |
| The deployer's access key and the Cloudflare token, as [access.md](references/access.md) says they are made and reach the agent | Everything on AWS and at Cloudflare |
| The `gh` command signed in (`gh auth status`), or an empty private repository the person made | The deployment repository, its first push, watching its runs |
| The `console` command, `npm install -g @skillcdn/console` in phase 1 | The proof at the end: an agent connected, a file handed in; and this skill's scripts, which the package carries at `$(npm root -g)/@skillcdn/console/skills/deploying-a-console/scripts/`, copied into the run's `scratch/` folder, or read through the connection and written there |
| The person, with a browser on any device | The GitHub App or the Google client, the first sign-in, approving the agent's code, a registrar's nameservers |
| Network access to AWS, Cloudflare, GitHub and npm | |

One of these needs more than its row:

- The `console` command, `npm install -g @skillcdn/console` in phase 1: the skill building-a-console, beside this one at `$(npm root -g)/@skillcdn/console/skills/building-a-console/SKILL.md` or through the connection, for the look and `console-ui/`.

Check these before the first message.
Without the AWS CLI, offer to install it (access.md); without `gh`, the person makes the repository; without network, stop.
This skill's own pages, under `references/`, arrive with it through SkillCDN, in the package, and in a copy of its directory.
`deploy/README.md` and the decisions are read through the repository connection or in a checkout of the console's repository; without them, this skill and its pages carry the shape.

## Workflow

Which of the two is it?

- **No console yet:** [the-first-deployment.md](references/the-first-deployment.md) has the questions, the eight phases and what is said to the person at each, and names the page of commands of each phase.
- **A console that runs:** [running-it-again.md](references/running-it-again.md) has a row a change; "Running it again" below.

| Phase | Produces | The commands |
|---|---|---|
| 1 Access | The access record | [resources.md](references/resources.md), with [access.md](references/access.md) for the credentials and the dashboard steps |
| 2 Plan and estimate | The plan, confirmed | resources.md for the names, [sizing.md](references/sizing.md) for the sizes and the prices |
| 3 Foundation | The resource record: network, database, bucket, roles, tunnel, hostname, parameters | [the-foundation.md](references/the-foundation.md) |
| 4 The deployment repository | The repository, pushed | [the-task-definitions.md](references/the-task-definitions.md), then [the-deployment-repository.md](references/the-deployment-repository.md) |
| 5 Live | The live address, the budget alert | resources.md |
| 6 The first people, 7 Proof | The first administrator, project and agent; a file handed in | resources.md |
| 8 Record and delivery | `DEPLOY.md` | [the-record.md](references/the-record.md) |

A page of commands is read at its phase, not before; what to do when one fails is [when-a-step-fails.md](references/when-a-step-fails.md).

### Running it again

From phase 2, with the plan naming only what changes and its price: a new version of the console or of the connector, a plugin installed, updated or removed, the next size, a person let in or taken out, a secret rotated, the console's own secret replaced, a console shared with outside teams or customers, the console paused or removed.
What each takes is in [running-it-again.md](references/running-it-again.md); each is confirmed at the plan, and the record is updated with it.

### Verdicts

| Result | Verdict |
|---|---|
| `/readyz` answers `200` at the hostname over HTTPS; the administrator signed in; the project made; the agent connected with a code; the file handed in is in the bucket under its hash and `console run` shows it; the workflow's run is green; every parameter is present; the record is pushed | Accepted |
| A second way of signing in is `later` (it stays off); the budget alert waits on the person confirming its email | Accepted, with the gap named in `DEPLOY.md` and the delivery |
| The zone waits for its nameservers, or the only way of signing in is `later`: phases 5 to 7 wait with it, the record says so, and the delivery says what was verified and what waits | Paused, to resume at phase 5 |
| A task never becomes healthy (the log says why: exit `78` names a variable, a database unreachable names the network), the tunnel shows no connector, the first sign-in is refused, the migration task exits other than `0` | Redone from the phase that failed, with when-a-step-fails.md; the person is told what was tried |

## Hard rules

1. The access key, the token and every secret stay out of the repository, the logs, the chat and the agent's own words: a value is read from its file into the environment or the parameter store, never put as a literal on a command line, never echoed;
   a value the person pasted is written to its file with a file tool and the person is told to make a new one when the run is over; the secrets file is deleted, on the person's word, when its values are stored.
   A leak means a rotation, which the person is told at once.
2. Nothing is bought or made before the price is in front of the person and they said the word: the second message carries the order of cost, the plan carries today's estimate of everything that bills; a domain is bought only after its price is shown.
3. The first push is confirmed, and every push after it: once the repository is connected, a push is a deployment, which the person chose at the plan.
4. The person is never asked to do what the key and the token can do; what only they can do (a GitHub App or a Google client, a sign-in, approving a code, nameservers at their registrar) is given as the exact steps of the day in one message, for the registrar they named where its steps are known and in general words otherwise, so that they can do it while the run goes on.
5. Nothing of the deployment listens on the internet: the tasks' security group has no inbound rule, the database is not publicly accessible, the bucket blocks public access, and the hostname reaches the console only through the tunnel.
6. Names and ids go into the repository and the record; a value a secret scanner would flag never does, and `scratch/`, the key file and the token file never enter git.
   Every file written by hand is shown before it is pushed; a generated file (a lockfile, a build) is named.
7. What was created is kept and recorded, never silently deleted; removing the deployment is a run of its own, asked for, and confirmed resource by resource.
8. The console's contract holds on every rollout: `migrate` runs and exits `0` before the new `api` and `worker` start, as the one-off task of the workflow, or, without a pipeline, as a container of every task of both roles that its own container waits on (the-task-definitions.md "Without a pipeline"); the stop timeout stays above the shutdown grace period, and no secret is a build argument.

## Terms

| Term | Meaning |
|---|---|
| The deployer | The IAM user whose key the agent acts with, the profile `console` of the AWS CLI. |
| The task's role | `console-task`, the role the containers run as, with credentials the platform hands them and renews: it may read and write the bucket, and nothing else; no key exists for the files. |
| The run's folder | The folder the person chose, which becomes the deployment repository; `scratch/`, the key file and the token file in it never enter git. |
| The tunnel | The Cloudflare Tunnel whose connector runs beside the `api` container; the hostname's traffic comes in through it and nothing else does. |
| Task, service, parameter | On ECS, a task is the containers of one role running together, and a service keeps the wanted number of tasks running and rolls them to a new definition; a parameter is a value in SSM Parameter Store that a task reads as an environment variable at start. |
| The deployment repository, the record | The private repository of the task definitions, the workflow and `DEPLOY.md`, the record of what exists under which names, how it is run, what is owed and what it costs; a push to it is a deployment. |
| The secrets file; the key file and the token file | `console-secrets.json` in the folder above the run's folder, the values the person holds and the run generates, each stored as a parameter (access.md); `.aws-key.csv` and `.cf-token` in the run's folder, saved there by the person and read by the agent into the profile and the header file. None enters git, and each is deleted when the run is over, the secrets file on the person's word. |
