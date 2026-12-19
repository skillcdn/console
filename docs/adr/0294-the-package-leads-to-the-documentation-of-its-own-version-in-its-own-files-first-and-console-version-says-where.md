# ADR-0294: The package leads to the documentation of its own version, in its own files first, and `console --version` says where

- Status: Accepted
- Date: 2026-12-19
- Builds on [ADR-0015](0015-the-consoles-skills-live-in-this-repository-in-the-skillcdn-format-and-the-package-carries-them.md), which put the skills and the specifications in the package, and on [ADR-0187](0187-what-an-update-asks-of-an-agent-account-is-marked-in-its-changeset-and-said-by-the-accounts-runner-after-the-update-from-the-changelog-the-package-carries.md), which put the changelog there.

## Context

An agent meets `@skillcdn/console` in three places: the registry's page of it, `node_modules`, and the command on a machine. In each it reads what is in front of it and follows the links it finds.

- **The links of the package's README lead to the repository's default branch.** That branch describes what is next. An agent on a version released a month ago reads there of flags and routes its version has not.
- **The package already carries what its version is.** `docs/start.md`, the skills, the specifications and `CHANGELOG.md` are packed with the code, at the version installed. The README says so, far down the page, and nothing at its top does.
- **The command said its version and where it was installed,** and not where to read about it.
- **SkillCDN 0.7.1 gave its own packages the same lead,** to the repository's pack at the tag of the release. The address scheme takes a tag that holds a `/` when the ref ends with `:`, so `https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@<version>:` is the console's documentation as that release had it, the architecture and the decisions with it.

## Decision

1. **The files in the package come first.** They need no network, and they are the version installed by construction. The README says near its top, to an agent, to read `docs/start.md`, `skills/`, `docs/specs/` and `CHANGELOG.md` in `node_modules/@skillcdn/console/`, and that its own links lead to the default branch.
2. **The pack at the tag is the whole.** The same paragraph names the address with `<version>` in it, for what the package leaves out: the architecture, the decisions, the roadmap.
3. **`console --version` says both, for the version it is.** After its one line on standard output it writes one on standard error: the folder of the package, where the command knows where its skills are, and the address at its own tag. What reads the version from standard output reads what it read before.
4. **A version no release has gets the address without a ref.** A tag is made by a release. A build from a checkout, or a version said in another shape, is answered with the pack as it is now.
5. **The README's links are left as they are.** Rewriting them to a tag at each release is a step in the release workflow, and the paragraph above says in words what the rewriting would say link by link.

## Consequences

- An agent that reads the README, or asks the command its version, is told where the documentation of that version is, and the first place it is sent needs no network.
- `console help` is not longer by it: its bound of bytes holds what it held.
- The address is right from the first release that carries this, and for every earlier tag, since the tags were always made.
- A script that reads `console --version` and treats anything on standard error as a failure would now read one. None is known, and the exit code is 0 as before.

## Alternatives considered

- **Rewrite the README's links to the tag at each release,** as the main repository's packages do. It keeps a page right link by link, at the price of a step in the release workflow and a README that differs from the repository's. Left until the words prove not enough.
- **A line in `console help`.** Every session that asks for help would pay for it, within a bound that is nearly full.
- **The address on standard output, beside the version.** It would change what a script reads.
