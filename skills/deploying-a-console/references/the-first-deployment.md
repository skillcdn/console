# The first deployment: what is asked, and the phases

Read once the skill's own page is read, before the first message of a deployment that does not exist yet.
Each phase produces a named artifact and ends with one line to the person; its commands are on the page the phase names.

## Inputs

| Input | Source |
|---|---|
| How many people | Asked: "How many people will use the console within a year: just you, up to 10, up to 30, or up to 100?" The answer picks the size ([sizing.md](sizing.md)); more than 100 is `large` with its numbers raised at the plan, and said so. |
| The board's name | Suggested from the convention and confirmed, never invented: the organization or the person the console is for, then Console, as `SkillCDN Console` is named. |
| The web address | Asked: "Which web address should the console have? A domain you already own, and where it is registered (I set it up on Cloudflare; you change its nameservers at your registrar once, and I give you the steps; your website and your mail keep working, since their records come over as they are), or should I find one to buy (I show the price before buying)? I suggest `console.<domain>`." A domain is needed: the tunnel has no free hostname. |
| How people sign in, and who | Asked: "How should people sign in: with GitHub, with Google (Workspace), or both? Who configures the console (you, at least): their GitHub login or Google address. With GitHub, everyone of your organization can be in, as the organization has them: say which organization. With a Google Workspace, everyone of the domain is in. Anyone else, an administrator lets in on the People page once the console runs." |
| The organization's skills | Asked: "Where are your organization's skills on SkillCDN, if anywhere yet? An address like `/gh/<owner>/<repo>`. Is that repository private?" Default: none; a project names one later on its Settings page. A private one is connected in phase 6, with a code the person approves at SkillCDN ([ADR-0036](/docs/adr/pack.md)); nothing of it is needed before. |
| The organization's website, and the look | Asked: "Does your organization have a website? Its address." With one, the console takes the organization's look by default |
| The plugins | Asked only when the request names one, or the organization's console is to carry a feature of its work (leave, customers, money): "Should the console carry a plugin? Which package, at which version or tag?" Default: none. |
| The AWS account | Asked: "Do you have an AWS account for this, or should the console get an account of its own (the simplest to run and to read the bill of)?" A new account is made by the person, on the paid plan, with the order of cost already in front of them (the second message). |
| The region | Asked when the organization's country does not say: "Where are most of your people: a country, or a city?" The region is the one nearest them: `ap-northeast-2` (Seoul), `ap-northeast-1` (Tokyo), `ap-southeast-1` (Singapore), `eu-central-1` (Frankfurt), `eu-west-1` (Ireland), `eu-west-2` (London), `us-east-1` (N. Virginia), `us-east-2` (Ohio), `us-west-2` (Oregon); `aws ec2 describe-regions` lists them all, and sizing.md says how a region's prices are read. |
| The run's folder | Asked with a suggestion: "Which folder should the deployment live in on this machine? I suggest `console-deploy` under your home folder." It is made at once and becomes the deployment repository. |
| The deployment repository | Asked: "Where should the deployment's files live on GitHub: a private repository under your account, or under an organization you name?" Its name is the folder's. |
| Where alerts go | Asked: "Which email should the cost alert go to?" |
| The console's version | Derived: the latest release of the console, the tag `@skillcdn/console@<version>` of its repository: the last line of `git ls-remote --tags https://github.com/skillcdn/console 'refs/tags/@skillcdn/console@*' \| sort -t@ -k3 -V` is the highest version, and its first column the commit (an annotated tag lists its commit on a `^{}` line, which sorts last the same way), pinned in the deployment repository as `CONSOLE_REF`. |
| Everything else | Derived and shown in the plan: the size's numbers and the names of everything made ([resources.md](resources.md) "Phase 2: Plan and estimate"); the generated secrets (`AUTH_SECRET`, the database's password) |

Some of these need more than their row:

- The board's name: With the organization's name in the request or on its website: "The board will be called `Acme Console`, as consoles are named: the organization's name, then Console.
  Keep it, or say another?"
  With an organization and no name: "What is your organization's name?
  Its name, then Console, is what the board is called."
  Without either: "Whose console is this, your organization's or yours?
  Its name, then Console, is what the board is called."
  It goes to `WORKSPACE_NAME`, one line of up to 100 characters: what the pages say after the mark, and what the console calls itself at SkillCDN when it connects a pack.
- The web address: A domain that already serves the organization's site is fine: only the console's hostname is added to its zone, and nothing of the site is touched (the-foundation.md "A zone that serves other hosts").
- The organization's website, and the look:
  the marks, the colours and the type read from the site as building-a-console's [the-look-from-a-website.md](/skills/building-a-console/references/the-look-from-a-website.md) says, mapped onto the pages and shown at the plan, and built into the image as the organization's own console, `console-ui/` of the deployment repository, so that the first deploy already carries it.
  Without a site, or when the person says the default pages are fine, the image's default pages serve: the board's name alone, and no marks.
  A look that is wanted later is the same skill, building-a-console, in `console-ui/`, and a push.
- The plugins: A plugin is installed by building it into the image from `plugins/package.json` and its lockfile in the deployment repository, with no install scripts ([deploy/README.md "Plugins in the image"](/deploy/README.md#plugins-in-the-image)), and enabled by the administrator on the console's settings page once it runs, consenting to what it asks;
  one with `storage:sql` needs the database user to hold `CREATEROLE` and to own the database, as the master user of phase 3's database does.
  One wanted later is a row of [running-it-again.md](running-it-again.md); one to be written is [building-a-plugin](/skills/building-a-plugin/SKILL.md).
- The console's version: An organization's own console (building-a-console) depends on the package at that same version, so that the pages and the server are one release.
  An update is the next tag, a new commit there.
- Everything else: the variables of [deploy/README.md](/deploy/README.md) with the tunnel's settings (`TRUSTED_PROXIES=127.0.0.1,::1`, `PROXY_HEADERS=cloudflare`, `HTTP_KEEP_ALIVE_SECONDS=100`) and the bucket read and written as the task's own role (`S3_CREDENTIALS=platform`), so that no key exists for it;
  the connector's image, mirrored into the organization's image repository; the estimate of this size and the next, the budget alert at one and a half times the estimate, the rate limiting rule on the sign-in paths, and the few steps the person takes once.

## Phase 1: Access

The commands: [resources.md](resources.md) "Conventions" and "Phase 1: Access"; the key and the token: [access.md](access.md).

Produces the **access record**: the account id, the region, the default VPC and its subnets, the Cloudflare account and the zone of the domain (or none yet; or one that serves the organization's site already), the git host owner.
Make the run's folder with its `scratch/` subfolder and `.gitignore`; install the `console` command and copy this skill's scripts into `scratch/`; import the key into the profile `console` and read the token from its file, as access.md says, and verify each with the harmless calls there.
What a harmless call can show, report now with the row to add: an action the deployer's policy lacks.
A Cloudflare token's permissions show only at the first creation, since Read lists what Edit makes, so the step that fails names the row ([when-a-step-fails.md](when-a-step-fails.md)).

## Phase 2: Plan and estimate

The names of what is made: resources.md "Phase 2: Plan and estimate"; the sizes and the prices: [sizing.md](sizing.md).

Produces the **plan**, shown at the checkpoint.
From the answers: the size and what it is made of (sizing.md "The sizes"); today's prices, read as sizing.md "Reading today's prices" says, and the estimate of this size and the next one, each line saying whether it is today's price or the snapshot; the resources to create under which names; the domain's path (owned, with the registrar's steps already sent; bought at the price shown);
the secrets, which are generated, which are derived, and which the person holds and will be asked for at phase 3 with the exact steps; the look, with a website:
the marks found on it, the colours and how they map onto the pages, the type and whether it can be taken, as a table, with a mock or a screenshot where a browser can be driven; the budget alert; the few steps only the person takes, and when.
Then stop, with the estimate message of sizing.md and: "I will create <the resources>, set <n> secrets, connect <hostname> through Cloudflare, build the console in your look (<the marks and the colours>), and make a repository at <owner>/<name> that deploys on every push.
You do once: <the steps>.
OK?"

## Phase 3: Foundation

The commands: [the-foundation.md](the-foundation.md).

Produces the **resource record**: each resource with its name and id.
In this order: the zone at Cloudflare, with the records the domain serves already found by Cloudflare's scan and checked by the person against their registrar's DNS page, so that nameservers propagate meanwhile; the network and its two security groups; the database, started, and waited for while the rest is made;
the bucket; the image repository, the log group, the roles, the task's with the bucket's policy, the cluster; the tunnel, the hostname, always-HTTPS for the hostname and the rate limiting rule; the parameters, generated and derived, from the secrets file.
The message for each secret the person holds (access.md "The GitHub App", "The OAuth client") goes out right after the plan's word, the hostname being fixed there, so that they do it while the foundation is made: "Save it in the secrets file as the line I show, or say `later` and that way of signing in stays off until it is set."
A value the person pastes into the chat instead is written into the file by the agent's file tool, never repeated, and the person is told to generate a new one once the run is over, since the chat kept a copy; the new one goes in as "a secret rotated" of the record.

## Phase 4: The deployment repository

The files: [the-task-definitions.md](the-task-definitions.md) for `deploy/`; [the-deployment-repository.md](the-deployment-repository.md) for the workflow, the role it assumes and the rest.

Produces the **repository**: `deploy/console.env`, the task definitions `deploy/migrate.task.json`, `deploy/api.task.json` and, at the large size, `deploy/worker.task.json`, the workflow `.github/workflows/deploy.yml`, `README.md` and a draft `DEPLOY.md`, as those two pages give them, every value filled from the record;
with the organization's look, `console-ui/`, the organization's own console made here with building-a-console at the console's pinned version, from the look approved at the plan, which the workflow builds into the image on every push (the-deployment-repository.md "The organization's own console");
with a plugin named at the plan, `plugins/package.json` and its lockfile, which the workflow installs into the image (the-deployment-repository.md "The plugins"); and on AWS the role the workflow assumes, trusted for this repository's `main` alone.
Show the files, each with the lines that matter pointed out for a person who is not a developer, and the look's pages where a browser can be driven; commit; create the empty private repository.
Checkpoint: "Pushing starts the first build (about ten minutes), runs the migrations, and starts the console at <hostname>.
OK?"
On the word, push, and watch the run to its end.

## Phase 5: Live

The commands, and the budget alert's: resources.md "Phase 5: Live".

Produces the **live address**.
The zone is active (else the wait of the skill's "How the person is involved"); `https://<hostname>/readyz` answers `200` through Cloudflare; the page shows the sign-in buttons of the providers set (none set: the stop of the skill's "How the person is involved"); the tunnel shows a connector; the log says `api listening` and `files go to the bucket`; the rollout is complete.
Create the budget alert.
Report the address.

## Phase 6: The first people

Produces the **first administrator and the first project**.
Grant the administrators the record names, a one-off task each (resources.md "Phases 6 and 7: the first people, and the proof").
Tell the person: "Open <address> and sign in with <provider>; you are an administrator.
Make the first project: Projects, New project, a key such as `general`, its name, and the skills address <address or none>.
Tell me the key."
Then connect this agent: `console login --url <address> --agent deploying-a-console`, which shows an address and a code and ends; relay them, run it once more as it says, and the person approves on the console's own pages.
`console use <key> --url <address>` in the run's folder, after which every command there goes to this console: a machine that was signed in to another one keeps that one as its default.
A console that takes in people from outside says on its first day where they ask: `console workspace public --sign-in-note "<one line>" --sign-in-link https://<a page of the organization's>`, which the sign-in page shows to whoever is not in yet.
`--contact "<who answers>"` and `--policy-link https://<the policy>` of the same command are shown on the page of what the console keeps, `/kept`; ask the person for each, and leave out what they do not have.
A private pack: `console project pack-token <key> --connect`, which prints a page at SkillCDN and a code; relay them, and the person, signed in at SkillCDN as someone who may open the repository, checks the code and approves there; the command says when the pack is connected, and `console skills` then lists it.
Nothing is pasted.

## Phase 7: Proof

Produces the **proof**: `console task new "Deployment check"` with a body that says what this run deployed, `console take <number>` (`task new --json` answers the task, whose `.number` this is;
`take --json` answers the run and the task, and the run's id is `.run.id`), `console hand-in scratch/deployment-check.md --label "the check"` with a small file written for it, `console run <id> --json` showing the file with its hash, the object under that hash in the bucket (`aws s3api head-object`), and `console finish --summary "<what was deployed, and what is owed>"`.
The task stays on the board as the first record of the deployment.

## Phase 8: Record and delivery

Produces **`DEPLOY.md`** in the repository, from the template of [the-record.md](the-record.md): what exists under which names, the size and its estimate, how a deploy happens, how to add a member, update, grow, rotate a secret, pause and remove, and what is owed.
Checkpoint: "Committing and pushing the record.
OK?"
(a change to the record alone does not redeploy).
Then, on the person's word, delete the secrets file and the token file; the profile `console` stays in the AWS CLI's credentials, since the record's commands run as it, until the deployment is removed.
Deliver in one message: the address, what was made in the person's words, the estimate and the alert, what the person still owes (a `later` secret, nameservers), what was verified and how, and how the console is operated from here: the record, and a push.
