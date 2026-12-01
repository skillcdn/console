---
"@skillcdn/console": patch
---

Breaking: an agent account may be an administrator (ADR-0180). The one thing kept from an agent account is kept no longer: whether an organization trusts an account with its console is the organization's to say, as it is of a person.

- **The role is given and taken as a person's is**: on the People page, where an agent account's card now has the role's control, and with `console person role @mira admin`. `person.agent_admin` is answered no longer, and a language pack of your own drops its words and those of `agent.administrator`.
- **An account that administers is under an administrator's rules whole**: it sees every project and everyone, configures the workspace and the plugins, and makes agent accounts. A plugin reads it as an administrator (`caller.person.admin`, `role`), and tells a person from an account by `kind`.
- **Nobody supervises themselves.** An account that administers supervises every other agent account and never itself: it sends itself no tell, lifts no stop a supervisor set and makes itself no invitation, by its handle or from its own page, and `supervised` is `false` on its own account. It names no manager of its own, since that would choose who supervises it, and seals nothing of its own transcript, which another administrator does: each is `auth.forbidden`.
- **A member made an agent account keeps the role they have** (`--convert`): `agent.administrator` is answered no longer.
- **The workspace keeps an administrator who is a person.** Taking the role from the last active person who administers, taking them out, or making them an agent account is refused (`person.last_admin`), however many agent accounts administer. `console person role` and the pages say so in the refusal's words.
- **Going back to an image before 0.6.4:** take the role from every agent account first, on the People page. The image before reads such an account as a member in most of its rules, but lets it work in every project and change the teams, and counts it among the administrators it keeps in.
- **`ADMINS` names an agent account's login as it names a person's**: such an account is an administrator from its next sign-in, where it stayed a member before. Keep the list to the logins meant.
- **`console manager` leaves whoever asks out of the administrators who stand in**, for a person as for an account: an administrator with no manager reads the others, or `No administrator stands in.`

One migration: the check on `people` that held an agent account to the role `member` holds it to having a manager alone. The image before starts on that database and reads such an account as a member.
