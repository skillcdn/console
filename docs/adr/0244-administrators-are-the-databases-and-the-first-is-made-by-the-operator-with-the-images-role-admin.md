# ADR-0244: Administrators are the database's, and the first is made by the operator with the image's role `admin`

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0022](0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md), point 2, where `ADMINS` names the first administrators; [ADR-0171](0171-the-smallest-install-registers-its-github-app-from-a-manifest-with-one-press.md), point 5, where the script writes `ADMINS`; and [ADR-0180](0180-an-agent-account-administers-where-it-is-made-an-administrator-and-nobody-supervises-themselves.md), point 1, where the operator's naming makes an agent account one.

## Context

`ADMINS` named the first administrators in the configuration. A login named there was let in by that alone, whatever the organization or the domain said, and made an administrator at every sign-in. So the role on the People page was not the whole record: an administrator who made one of them a member saw them an administrator again at their next sign-in, and one deactivated was let back in at the next listing. A login named there and given up at the provider, a GitHub account renamed or deleted, could be taken by whoever registered it next, who then signed in as an administrator. The list was read on every request, so the operator kept it, by a redeployment, long after the first administrator had been made, and nothing on the pages said it did.

The first administrator has to be made somewhere outside the pages, since nobody can sign in to make them. A link printed at start that makes its holder an administrator was considered: it is a credential, and a log is read by more people than the operator, kept longer and sent elsewhere; this repository writes no credential to a log.

## Decision

1. **Who administers is the database's record.** The role is on the person's row, kept on the People page by an administrator and changed nowhere else at sign-in. The configuration names what vouches, an organization or a domain, and never who.
2. **The first is made by the operator, with the image's role `admin`.** `admin grant <login>`, run once where the database is reachable, as `migrate` is: a person who has signed in with the login is made an administrator at once, and one nobody has signed in with is listed, let in and made an administrator at the first sign-in with it, at the provider the login is of. `admin revoke <login>` makes an administrator a member again, or takes back a grant nobody used, and refuses to take away the last person who administers; `admin list` says who administers and whose grant waits. A login two members carry, as one renamed at the host has not signed in since another took the name up, is refused by both until the board knows which is whose. Every change is told to the board, as nobody's. It is also how an installation whose administrators all left gets one back.
3. **A grant waits as a listing with a role.** A listing (ADR-0022) carries `role`, `admin` or nothing. The sign-in that uses it makes the person an administrator and leaves no grant behind: a listing that let them in loses its role, and one that did not, since the organization or the domain did, goes. The sign-in reads the grant under the lock on the workspace's row that `admin grant` and `admin revoke` take, so a grant taken back while its login signs in is not given.
4. **`ADMINS` is read once, then never.** So that an installation that named administrators keeps them through the change, the first `api` to start lists the logins it names that nobody has signed in with, as `admin grant` lists them, and the workspace records when (`admins_listed_at`), so that it is done once whatever the replicas. While the setting is there, every start logs a warning that it is read no more. The setting stays in the configuration's schema so that a value set still parses.
5. **While no active person administers, the `api` role says so at every start**, with the command. It goes on: the board works without an administrator, and the operator makes one when they read it.
6. **The smallest install makes the first administrator after the console is up.** `install.sh --admins <logins>` and `install.sh --github-app` run `admin grant` for each, the registered app's owner where nobody is named, and say at the end who administers.

## Consequences

- An administrator made a member on the People page stays one; a person deactivated stays out until an administrator takes them back in. Nothing in the configuration overrides the pages.
- A login given up at the provider is a grant only until its first sign-in, and an operator who granted the wrong login takes it back before anyone uses it.
- An installation upgraded with `ADMINS` set keeps its administrators: those who had signed in hold the role on their rows already, and the rest are listed once. A login it still names that an administrator carried before being renamed at the host is listed too, and would make whoever takes the name up an administrator, as `ADMINS` itself did: `admin list` shows every grant that waits, and `admin revoke` takes one back.
- Making the first administrator is one more step than a line in the settings file, and the install script takes it.
- **Rejected:** keeping `ADMINS` as a list read at every sign-in (the configuration overriding the pages, for as long as the line is there); a one-time link or code to sign in with, printed or logged at start (a credential in a log); the first person to sign in made an administrator (whoever reaches the console first, an organization's newest member among them, would take it).
