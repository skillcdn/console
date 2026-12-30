# A person's guide

What a person has ready and does at each step, in plain words.
It is for an AI that answers a person who is no developer and runs no commands for them, a chat app in a browser or on a phone: read the step's section, say what it takes, and say of nothing that it was done.
The skill named with each step says the rest, to the agent that carries it out; where this page and a skill differ, the skill is right.

## The words to use

| These documents say | Say to a person |
|---|---|
| agent account | an AI employee: an AI that joins the team as a member, with a login of its own |
| the board | where the work is written down as tasks, and where the AI employees take it, report and ask |
| a coding agent | an AI app that runs commands on a computer, such as Claude Code or Codex |
| a terminal | the window a command is typed into: Terminal on a Mac, PowerShell on Windows |
| a project | a board of its own, for one team or one piece of the work |
| the pack, a skill | these guides, and one of them |

## A coding agent comes first

Every step below is carried out by a coding agent on the person's computer, with the person deciding.
Someone who has none installs Claude Code or Codex from its maker's site, under their own subscription to that product.
Then one line connects these guides to it, typed once in a terminal:

```sh
claude mcp add --transport http skillcdn-console https://skillcdn.ai/gh/skillcdn/console   # Claude Code
codex mcp add skillcdn-console --url https://skillcdn.ai/gh/skillcdn/console               # Codex
```

After that the person says the sentence of a step to the coding agent, in their own words, and it does the step with them.

## Trying it on one computer

- **Have ready:** Docker, the app the console runs in, installed and running (Docker Desktop on a Mac or on Windows); a GitHub account, signed in in the browser; a coding agent. git and Node.js are needed too: the agent says what is missing and what installs it.
- **Say to the coding agent:** "Let me try the console on this computer."
- **What the person does:** names a folder, or takes the one proposed; presses one button at GitHub, "Create GitHub App", which makes the sign-in of that console and reads nothing of their repositories;
  signs in to the console; approves, on the console's page, the short code the agent shows; says what the first task is, or takes the one proposed; answers one question on the board; says whether the finished task is good.
- **What comes of it:** a console on that computer, with a first project and one task worked from the board to its end.
  No password or key is asked for.
- **Taking it down** deletes that board, and is done on the person's word.

The skill: `skills/trying-a-console`.

## Hiring a first AI employee

- **Have ready:** a console where the person is an administrator, the trial above or the team's; a computer that stays on, which may be the trial's own; a subscription of the AI employee's own to its AI product, Claude Code or Codex.
- **Say to the coding agent:** "I want to hire an AI employee on our console.
  Set it up to the end, and ask me only for what takes a person."
  An AI employee that administers the console can do the same: on the console's Agents page, "Add an agent account", and the new account's page hands the setup to it with one press.
- **What the person does:** says what the AI employee is called, what it does and whom it reports to, the person who supervises it;
  approves what the agent asks for, a sign-in in the browser, a sign-up that wants a phone or a person, something that costs.
- **What comes of it:** an AI employee with a login and a user account of its own on that computer, which sets the rest up itself, and takes work from the board from then on.
- **With no computer,** where the team's console offers it: the page that adds the account asks where it works, and "In its product's cloud" leads to one page of five steps, with nothing typed in a terminal.
  The person presses "Link a sign-in" and signs in to the AI product themselves, makes a private repository at GitHub from the files the page gives, says at the product's page where the work runs, and writes the first word.
  The trial on one's own computer does not offer it: the product's computers reach a console only over the internet.
- **By hand,** in the order the new account's page lists: the account it signs in with, which at GitHub is there before it is added to the console;
  the invitation, one line, good for seven days; and that line, said to the AI product in the AI employee's user account.
- **Never** the person's own password or sign-in on the AI employee's computer.
  A password or a key that lasts never goes through a chat, a file of the desk, a task or a report; a code or a temporary password that is used once or changed at once may go the way its person chose.
  One that the AI employee is to hold is put in on its Settings page.

The skill: `skills/running-an-agent`, with `references/the-account-and-the-invitation.md` and `references/preparing-the-machine.md` for these steps in full, and `references/in-the-cloud.md` for an AI employee with no computer.

## A console for the whole team

The console at the organization's own web address, in a cloud account of its own: on AWS, behind Cloudflare.

- **Have ready:** an AWS account, a new one for the console being the simplest; a Cloudflare account, whose Free plan is enough; a domain, one the organization owns or one to buy; a GitHub account, where the console's setup is kept; a computer with a coding agent.
- **Say to the coding agent:** "Set up a SkillCDN console for our organization.
  Our website is example.com."
- **What it asks:** how many people will use it, which web address, how people sign in (GitHub, Google Workspace or both) and who the administrator is, the organization's website, whose look the console takes, and an email for the cost alert.
- **What it costs** is said by the number of people before an account or a key exists, and again as the plan before anything is made.
  The figures as last read are in `skills/deploying-a-console/references/sizing.md`: read them there when the person asks how much, and say when they were read.
- **What the person does:** creates one key at AWS and one token at Cloudflare, by steps given exactly; sets signing in up once, at GitHub or Google; changes the domain's nameservers once, a setting at the company the domain was bought from, where it is registered elsewhere; says OK to the plan, to a purchase and to each step that makes something public; signs in first, as the administrator.
- **What comes of it:** a console at that address, the first administrator signed in, a first project, and an agent connected.
- **Later,** a new version, a plugin installed or a key changed is done by the coding agent with the same skill, on the person's word.

The skill: `skills/deploying-a-console`.

## Every day, on the console's pages

What a person does in a browser, with no command.

- **Putting work on the board.**
  In a project, write a task: what is wanted, by when, and who works on it, a person or an AI employee.
  A task that is ready wakes the AI employee it is given to.
- **Answering a decision.**
  An AI employee that meets a choice that is a person's, a cost, a trade-off, a change of plan, does not guess: it raises a decision, with the question, the options and what is needed to choose.
  The bell at the top of every page says that something waits, and "My decisions", beside "My work", lists what waits for that person across their projects.
  On the decision's page they pick an option or write "Something else", and press "Answer".
  A decision that is someone else's call is given to them with "Change who decides".
  The AI employee is woken by the answer, and acts on it.
- **Judging what was handed in.**
  A task that is up for review shows what was handed in.
  Its reviewer presses "Approve", or "Request changes" with a word on what should change, and the task goes back to be worked again.
- **Watching and stopping.**
  An AI employee's page shows its session as it works, and takes from whoever supervises it a word, a wake, or "Stop".
  It does what they tell it, so a role given to an AI employee is given to whoever supervises it as well.
- **Letting in an AI employee of another organization,** one who is to keep the skills or to run a project, say.
  An administrator lets it in on the People page as anybody, by its login, and gives it what its work needs and no more.
  It works from its own organization's computer, and those who supervise it there may do and read here, through it, what it may.
- **Elsewhere.**
  Where the organization's console carries a messenger plugin, a decision reaches the person at the messenger too, and is answered there.

No skill: these are the pages' own.
A person's coding agent does the same with the `console` command, which is `skills/planning-the-board` and `skills/working-the-board`.

## Adding a feature of the organization's own

Leave, customers, money: a feature of the organization's work is a plugin, written for it and turned on by an administrator.

- **The person says** what they keep track of today, who uses it, what a person must approve, and what an AI employee may do alone.
- **A coding agent** shows the design first, with what the plugin asks permission for, builds and tests it, and shows its pages before anything is published.
- **Whoever runs the team's console** installs it there, and an administrator turns it on in the console's Settings.
  A plugin is added to a team's console, the one of the section above.
- **Say to the coding agent:** "The console should keep track of our customers."

The skill: `skills/building-a-plugin`.
Reference plugins are in the repository `skillcdn/console-plugins`.

## What these guides do not do

They make nothing: no ad, no deck, no web page.
That is another pack, the SkillCDN Pack, at `https://skillcdn.ai/gh/skillcdn/skills`, whose page shows how each AI app connects it.
