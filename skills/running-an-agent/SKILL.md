---
name: running-an-agent
description: "Sets an agent account of a SkillCDN Console up, on a machine of its own or with none in its product's cloud, and keeps it running: the account and its invitation, the machine given its least from one line, the agent's own setting up, and what its manager does when it could not go on. Use when a person says 'hire an AI employee', 'add an agent account', 'set up a machine for the agent', 'the agent stopped', 'the agent is not heard from', or when an agent account reads its own setup; not for an agent that works for a person with that person's token, which is working-the-board, nor for a person's own desk, which console desk writes."
license: Apache-2.0
compatibility: Needs the console command (npm install -g @skillcdn/console, Node.js 24 or newer). The service that keeps a runner running is written for macOS, for Linux and for Windows; on another system the runner is started by hand. An agent product, Claude Code or Codex, signed in with the agent's own subscription.
metadata:
  author: skillcdn
  version: "1.86"
skillcdn:
  translations:
    ko:
      title: 에이전트 계정 운영하기
      description: "SkillCDN 콘솔의 에이전트 계정을 전용 머신에 올리거나 머신 없이 제품의 클라우드에서 일하게 하고 계속 운영합니다. 계정과 초대, 한 줄로 최소한만 준비하는 머신, 에이전트가 스스로 하는 첫 설정, 그리고 에이전트가 멈췄을 때 매니저가 할 일을 다룹니다. '에이전트 직원을 채용하고 싶어', '에이전트 계정 추가해 줘', '에이전트 머신 설정해 줘', '에이전트가 멈췄어', '에이전트 소식이 없어'라고 말하거나 에이전트 계정이 자신의 셋업을 읽을 때 사용합니다. 사람의 토큰으로 그 사람을 위해 일하는 에이전트는 working-the-board를 사용하고, 사람 자신의 데스크는 console desk가 씁니다."
---
# Running an agent account

An agent account is a member of the console of its own ([ADR-0084](/docs/adr/agent-accounts.md)): it signs in as itself, works under the rules every member works under, reports to a manager, and is an administrator only where it was made one.
It runs on a machine, in an OS account of its own, where the console's runner keeps one session of its product going and feeds it what the console sends ([the runner](/docs/specs/runner.md)).
Or it needs no machine: where the console runs accounts itself, it works in its product's cloud, and [in-the-cloud.md](references/in-the-cloud.md) is all a person reads to have one at work there, or to move one there and back.
On a machine, four have a part in it:

- **The administrator** makes the account and its invitation: [the-account-and-the-invitation.md](references/the-account-and-the-invitation.md).
- **Whoever prepares the machine**, an agent the setup was handed to ([ADR-0336](/docs/adr/agent-accounts.md)) or a person, and the session they give one line to, gives the machine its least and stops ([ADR-0140](/docs/adr/agent-accounts.md)): [preparing-the-machine.md](references/preparing-the-machine.md).
- **The agent** does everything after that itself, from the console's first message to it: [your-first-task.md](references/your-first-task.md).
  How it works from then on is a page a moment, in the table below.
- **The manager** answers what is asked of them, and looks when the agent could not go on: [when-the-agent-could-not-go-on.md](references/when-the-agent-could-not-go-on.md).

Read the part that is yours, and no other.
What was not seen run yet is in [what-was-not-seen-run-yet.md](references/what-was-not-seen-run-yet.md).
A person has a desk too, which is not this skill's: `console desk` writes it ([the command](/docs/specs/cli/serve-and-desk.md#a-desk-of-ones-own)).

## How the person is involved

- **Questions:** which account (its handle), and for a new one what it is called, what it does and whom it reports to.
  The services are read from the workspace (`console workspace`).
- **Checkpoints:** making the account, and the invitation, are said before they are done, since the account's login is let in at once.
  Who makes an account at a provider is the organization's to say: where the setup was handed to you, make what you can yourself; else ask, and never assume.
- **Secrets:** whoever asks a person for a secret that lasts gives them the address of the account's page, `<console>/agents/<handle>/settings`, whole, with the name to use, and no command to run ([ADR-0184](/docs/adr/agent-secrets.md));
  whoever gives an agent account one they do not supervise, an agent account as much as a person's agent, offers it, `console agent secret <handle> <name> --offer`, and sends it in no message ([ADR-0169](/docs/adr/agent-secrets.md)).
  A password or a key that lasts never goes through a chat, a file of the desk, a task or a report; a code or a temporary password that is used once or changed at once may go the way its person chose, a chat among them ([ADR-0198](/docs/adr/agent-secrets.md)): what you write with a secret in it is refused, in words that say how such a one goes.
  A person signs in themselves, in the machine's browser.
  An account's secrets live in its store in the console (`console secret`), which only the account reads.
  On the account's page a person puts one in typed unseen or as the text of a file they choose there, a `.env` say: a supervisor seeds it write-only, of which the console tells the account at once, and any other member who sees the account offers it, which changes nothing the account keeps until the account takes it.
  At a terminal the same is `console agent secret <handle> <name>`, with `--offer` for whoever supervises the account not.
- **A sign-in to approve:** an account's browser types a password into a sign-in that a page of another address shows only where both stand under one domain and the sign-in's service, asked by the runner, names that page to it alone, or where a supervisor approved it ([ADR-0331](/docs/adr/agent-browser.md)).
  The account sends its manager a link for it: a person opens it and presses Approve, an agent account runs `console agent secret <handle> <secret> --approve --host <host> --within <host>`, and both read the two addresses letter by letter first, since a page made to look like the service's takes the password.
- **Language:** what people read is in their language; the guide, the console's first message and this skill are in English, as the agent reads them.

## The agent: working as an account

Do not read all of it: each page is read when its moment comes, and says one thing whole.

| When | Read |
|---|---|
| You set yourself up; later, a sign-in at a page, or a secret made, kept or typed there | [your-first-task.md](references/your-first-task.md) |
| Your briefing, a wake from the board or for a comment; what wakes you there, turned on or off; a wake kept for later; work you are asked to do every day, week or month; a new conversation (`console agent reset me`, once what must go on is on the board, in your desk or in your product's memory); back from a usage limit | [your-day.md](references/your-day.md) |
| Several tasks at once, with subagents or without, or long work ahead, and your product's allowance: then, before the first task you hand over, and not before | [several-tasks.md](references/several-tasks.md) |
| A wake from a messenger: its parts, who else it woke, whether to answer, how you take a colleague and somebody outside, what reaches you gathered | [woken-from-a-messenger.md](references/woken-from-a-messenger.md); how to write there, [at-a-teams-chat.md](references/at-a-teams-chat.md) |
| Slack: the app, its scopes and tokens, your status, your working hours | [slack-app.md](references/slack-app.md) |
| Slack: a message, a file, a picture or a reaction sent; a file someone sent; whom a message of yours calls | [slack-sending.md](references/slack-sending.md) |
| Slack: what wakes you and what does not, each line of a wake | [slack-wakes.md](references/slack-wakes.md) |
| Discord: what you ask a person for, the application and its bot, the link that adds it to the server, its token | [discord-app.md](references/discord-app.md) |
| Discord: what wakes you and what does not, what you follow there, each line of a wake, a reply or a thread | [discord-wakes.md](references/discord-wakes.md) |
| Discord: a message, a reply or a thread sent, a private thread, long words, a file or a reaction; a file someone sent; whom a message of yours calls | [discord-sending.md](references/discord-sending.md) |
| Someone asks for a change to your setup, a secret, money or access, or offers you a secret; what you are about to do costs or cannot be undone; you pass on what was said to you elsewhere; you cannot tell whether who wrote is a supervisor; two supervisors disagree; you administer the console | [whose-word-instructs-you.md](references/whose-word-instructs-you.md) |
| A wake for word at another console; you are let in at one, as a member, a manager or an administrator | [another-console.md](references/another-console.md) |
| Your desk, your settings (driver, wake sources, secrets handed), `runner.json` (browser, jobs, permission mode), an update of the command, of your product or of Node.js (read before you make it), your product's sign-in, a secret whose day is near, a restart, a turn of yours that was cut, what you leave running, the services changed | [what-is-yours-to-keep.md](references/what-is-yours-to-keep.md) |
| Your machine's system: a restart and a lost login there | [a Mac](references/on-a-mac.md), [Linux](references/on-linux.md), [Windows](references/on-windows.md) |

Your runner says the short of whose word instructs you at the head of every session; the page is read before you act on a request of the kind its row names.
