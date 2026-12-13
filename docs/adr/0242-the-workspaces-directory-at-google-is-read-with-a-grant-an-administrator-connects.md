# ADR-0242: The Workspace's directory at Google is read with a grant an administrator connects

- Status: Accepted
- Date: 2026-12-14
- Extends [ADR-0022](0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md) to a Workspace domain: what the organization at the git host does for its members, the Workspace's directory now does for the domain's. The routes are in [specs/rest.md](../specs/rest.md), the operator's part in [deploy/README.md](../../deploy/README.md).

## Context

A console that names `GOOGLE_WORKSPACE_DOMAIN` lets in every account Google vouches for as the domain's, at sign-in. Nothing was checked after that. An account suspended or deleted in the Workspace kept its sessions and its tokens, and so did its agents, until an administrator of the console deactivated it by hand. For a git host, the organization is read every ten minutes (ADR-0022). For Google, nothing was.

Google says who is in through the Admin SDK's Directory API. Reading it needs a credential that a Workspace administrator grants. The console already has an OAuth client at Google for signing in. A service account with domain-wide delegation would also work, but it needs a key file and a setup in the Workspace's admin console that most operators get wrong. Installs that already run would also need a new setting.

## Decision

1. **An administrator of the console connects the directory on the workspace's settings.** The browser goes to Google's page with the console's own OAuth client. The scope is `openid email https://www.googleapis.com/auth/admin.directory.user.readonly`, with `access_type=offline`, `prompt=consent`, `hd=<domain>`, PKCE and a state. It is begun only on the console's own pages, by a session (never a token), by an administrator. A Workspace administrator gives the grant, whether they are the same person or not.
2. **It comes back to the address already registered for signing in.** A cookie of its own (`__Host-console_directory` over TLS) says which flow the answer belongs to, with the state the browser left with. Anything else is a sign-in's to finish. No new redirect URI and no new setting are needed, so existing installs can connect from the settings.
3. **The grant is checked before it is kept:**
   - the directory's scope was granted;
   - a refresh token came back;
   - the domain's users list with somebody in;
   - the person who finishes is the administrator who began.

   The refresh token is sealed (`directory-grant`) and resealed with the rest (ADR-0127). The console keeps the consenting account's address and who connected it. It never logs the grant. A grant that is not kept is revoked at Google, unless one is kept already, since Google treats both as the same grant.
4. **Every failure goes back to the settings with why, and what to do about it:**
   - `denied`: the person declined.
   - `scope`: the permission was unticked.
   - `no_refresh`: Google handed over no refresh token.
   - `api_off`: the Admin SDK API is off, with a link to turn it on in the project Google named.
   - `not_admin`: the account may not read users.
   - `domain`: the account belongs to another Workspace.
   - `empty`: nobody active was listed.
   - `expired`: the attempt or code expired, or someone else finished the attempt.
   - `revoked`: the grant was taken back later.
5. **The worker reads the directory every ten minutes**, beside the organization, and so does the `api` role when it carries the worker's work. An administrator can also read it at once.
   - It reads `users.list` for the domain, `projection=basic`, 500 to a page, `id`, `primaryEmail`, `suspended` and `archived` alone.
   - Only members with the host `google`, the source `domain` and an address of the domain are touched, matched by the account's id.
   - Members the directory does not list as in are deactivated by nobody and marked `outOfDirectoryAt`. Only those so marked are let back in when they are listed again. Someone an administrator deactivated or reactivated is the administrator's: the mark is cleared.
   - A reading that fails, or lists nobody in, changes nothing.
6. **Letting it go** is an administrator's, by a session, on the console's own pages. It revokes the grant at Google.

## Consequences

- A suspended or deleted Workspace account is out within ten minutes, with its sessions and tokens, as an organization's member who leaves is.
- An External consent screen in testing makes Google expire refresh tokens after seven days: the deploy guide says to use an Internal one.
- A Workspace with several domains is read for the one the console names.
- Like the organization's reading, it keeps no last administrator: the Workspace is the authority on who is in.
- Rejected:
  - A service account with domain-wide delegation: a key file to keep, and a setup outside the console.
  - A setting of its own for the scope or a second client: existing installs would need a redeploy.
  - Reactivating anyone listed again: it would undo an administrator's word.
