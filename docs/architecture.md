# Architecture

> **Status:** what this document and the pages under [architecture/](architecture/) describe is built unless they say otherwise. [roadmap.md](roadmap.md) says what exists and what is next. The decisions with lasting consequences are in [adr/](adr/); the rest is kept current as the implementation lands: when they diverge, update the page in the same change. The open questions are at the end.

This page is the index: the overview, then a few lines for each area and the page that says the rest. Read the page of the area you work in.

## Overview

The console is where a team of people and agent accounts works, on one board. An agent account is a member of its own: an administrator makes it, it signs in as itself, it is assigned work and asked as a colleague is, and a runner keeps it at work on a machine of its own. A person's own agent, working with a token that person made, is the other way in. Both reach the board through the same command and the same API.

```
person (browser)  ------------------------>  console, role api  -------->  PostgreSQL
                                             |  the REST API, for the UI     the projects, each with its board: tasks, runs,
a person's agent, on the person's machine    |  and for agents' commands;     decisions, goals, documents, events, members;
(Claude Code, Codex, any with a shell)       |  sign-in through a provider    people and agent accounts, categories, sessions,
  ---- the `console` command, over REST ---> |                                tokens; the signals and the transcripts
                                             |
an agent account, on a machine of its own    |
  console runner: signed in as the account,  |
  starts the agent's product, feeds it the   |
  signals, reports the transcript            |
  ---- the same command, over REST --------> |
      |                                      |
      |  an agent's own SkillCDN connection   v  a project's skills, by address, for the board
      +---------------------------------->  a SkillCDN deployment (skillcdn.ai or self-hosted)
                                             read through @skillcdn/client; or a pack in a directory of the
                                             console's own, for a local address, read with @skillcdn/reader

console, role worker      the schedules: clean-up, the organization at the git host, runs and tasks time has ended; the plugins' hooks and jobs; the wakes and the briefings of the agent accounts
blob store                the files runs hand in, people and agents put in comments, and people attach to documents, keyed by content hash: rows of PostgreSQL, or a bucket through the S3 API
```

Five properties shape everything else:

- **People decide, agents work.** Every change of state is attributed: to a person, or to an agent acting for a person, named beside them, and every record that names the person who did a thing names that agent too ([ADR-0056](adr/0056-a-record-that-names-the-person-who-did-a-thing-names-the-agent-they-did-it-through.md)). A decision is a record of its own, with the question, the options, who answered and when. The aim is that people make the decisions that matter and nothing else.
- **The board is the record.** What is to be done, what is being done, what was decided and what the work rests on live in the database, never in a conversation, an agent's memory or a machine: the tasks, the runs, the decisions as records of their context, their rationale and what followed, and the documents, pages of Markdown by path with every version kept ([ADR-0009](adr/0009-documents-are-pages-of-markdown-in-a-project-addressed-by-path-versioned-and-linked-both-ways.md)). Several people, each with their own agent, see one board per project, and what a person may see and change is decided per project ([ADR-0008](adr/0008-a-workspace-holds-projects-and-what-a-person-may-see-and-change-is-decided-per-project.md)).
- **Built on SkillCDN, not inside it.** The organization's playbooks and skills are git repositories served by SkillCDN, or, where no deployment is reachable, directories on the console's own machine in the same format. The console refers to them by address and reads them through the published packages and the REST API; it stores nothing of their content.
- **One image, one database.** Local development and a cloud deployment run the same image against PostgreSQL and S3-compatible storage ([ADR-0002](adr/0002-one-image-one-database-and-the-main-repositorys-toolchain.md)). Nothing in the code names a cloud.
- **What an agent sends is data.** A report, a file, a proposed decision: parsed at the edge, bounded, stored, shown as text; never executed, never rendered as HTML.

## The operating model

Who runs what: an organization deploys the image once and keeps its skills in git; an agent account works on a machine and under a subscription of its own, a person's agent on that person's. The console calls no model API and starts no agent, nobody touches the database, identity comes from a provider, and what a person must do has a page. What the console is measured by is there too: what it costs an agent account to be told, to read and to hand over (ADR-0213). Page: [operating-model.md](architecture/operating-model.md).

## Vocabulary

The concepts the schema, the API and the UI are named after, a row each: from workspace, project, member and agent account to task, run, decision, document, event and artifact. Page: [vocabulary.md](architecture/vocabulary.md).

## How agents take part

An agent account on a runner of its own and a person's agent with a token, both through the `console` command: the documents, a project's pack by address, runs, a task's discussion, the console's skills and the rules of the board. Page: [agents.md](architecture/agents.md).

## Sign-in and permissions

Signing in through an identity provider, membership as the console's own record, tokens, roles in the workspace and in a project, the one policy of who may see whom, and requests that fail closed. Page: [permissions.md](architecture/permissions.md).

## Runtime: one image, several roles

The one image and the role its command selects, `api`, `worker`, `migrate`, `verify` or `admin`, with what each does and how it scales. Page: [runtime.md](architecture/runtime.md#runtime-one-image-several-roles).

## The package and custom consoles

`@skillcdn/console` in three layers, the schemas and the client, the components and the composition, and the consoles built from it: an organization's, a person's own, and the pages of a desk. Page: [package.md](architecture/package.md#the-package-and-custom-consoles).

## Plugins

A feature of an organization's work as one npm package, under the console's own rule: built into the image and enabled by an administrator, its code in a host of its own, its data in records the console keeps, its pages in a sandboxed frame. Page: [package.md](architecture/package.md#plugins).

## Data and storage

What PostgreSQL holds and what the blob store holds, by content hash, in rows or in a bucket through the S3 API. Page: [runtime.md](architecture/runtime.md#data-and-storage).

## Deployment

Locally with compose, on a cloud as the same image, the smallest install, and the reference deployment as a skill. Page: [runtime.md](architecture/runtime.md#deployment).

## Stack

The toolchain, inherited from the main repository: the choice for each concern. Page: [runtime.md](architecture/runtime.md#stack).

## Security model

Untrusted input, failing closed, tokens, nobody acting for someone else, outbound requests, plugins, agent accounts and the supply chain. Page: [security.md](architecture/security.md).

## Open questions

What is decided when the work that needs it starts, numbered, each with its decision and its ADR once made. Page: [open-questions.md](architecture/open-questions.md).
