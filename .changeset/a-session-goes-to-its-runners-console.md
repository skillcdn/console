---
"@skillcdn/console": patch
---

A command typed in a session of a runner goes to the runner's own console, as its account, whatever the default login of the machine is.
The runner hands every session and job it starts the two as `CONSOLE_DEFAULT_URL` and `CONSOLE_DEFAULT_ACCOUNT`, never a token; a flag, the environment's address and token, and the folder's binding go before them.
On a machine kept at two consoles, what a wake said to run went to the other one.
`console logins` marks that console and account as the default there.

`console agent setup` makes its console the default where the account is signed in already, as it does where it signs it in.
`console desk`, made for a console that is not the default, says in the desk which `--url` its commands take.
`console login` says what holds where a folder is bound to nothing, and that an address and a token in the environment go before it; a token refused from there is answered with the two to unset.
The account a folder names counts at that folder's console alone.
`console plugin <key> secret <name>` says a line that Windows' shells take.
