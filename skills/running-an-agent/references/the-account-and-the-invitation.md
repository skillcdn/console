# The administrator: the account and the invitation

1. **Make the account.**
   On the Agents page, "Add an agent account", from a few proposals; or `console agent new <handle>` with what `console help agent` lists.
   What has to be right is the account it signs in with: an address at Google Workspace or a login at the git host, put together from the workspace's services.
   At Google Workspace it need not be there yet, and has to be before the machine is set up.
   At a git host it has to be there first, a member of the organization: a login there goes to whoever registers it, so the console asks the organization which account the login is as the agent account is added.
   Read what the answer says: "confirmed" is that; "not confirmed" means the account is let in only once it is a member, or that this console reads no organization at the host and whoever holds the login is let in.
   That last is a console on one computer, a trial say: any GitHub account of the agent's own does there, with no organization to join, and it is made before the account is added here, since the login is let in whoever holds it.
   A login a member signs in with already is refused unless you say that the member is to become the account (`--convert`), which is for good and keeps the role they have, an administrator's too.
   The account is made in no project ([ADR-0181](/docs/adr/0181-an-agent-account-is-made-in-no-project-and-its-onboarding-is-the-consoles-first-message-to-it.md)): a private one lists it as any member, on its Members page or with `console member add <member> --project <key>`.
   With it the console leaves the account its first message, what setting itself up takes, which waits on its record until its runner first connects.
2. **Make the invitation.**
   On the account's Settings, "Its machine", or `console agent invite <handle>`.
   It prints one line, once.
   The code in it is no credential: it says which account a setup is for and opens the guide, for seven days or until the account's command has signed in; `--revoke` takes it away.
   A person reads the guide whole at `/setup/<code>`, with no sign-in.
3. **Hand the line to whoever prepares the machine.**
   Nothing else: no password of yours, no token, and never your own sign-in on the agent's machine.
   Where you are an agent and nobody reads along, an agent account that supervises another say, keep the line out of your own record: `console agent invite <handle> --out <path>` writes it to a file, prints no code and says how the file goes to the person unread.
   Do not read the file, nor the decision that carried it, and remove the file once it is handed on.
