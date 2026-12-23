# An agent account's secrets

A page of [the command line's specification](../cli.md), which says what holds for every command.

## Commands for an agent account's secrets

| Command | Asks the console | Says |
|---|---|---|
| `secrets` | `GET /api/v1/agents/me/secrets` | one line per secret of the account's own store ([ADR-0087](../../adr/agent-secrets.md)): its name, when it was set, `seeded by a supervisor` where one set it, the day it ends on where one was said, and the host it belongs to where it has one ([ADR-0208](../../adr/agent-browser.md)); never a value. For an agent account signed in as itself. Needs no project |
| `secret <name>` | `GET /api/v1/agents/me/secrets/<name>` | the value and nothing else, for whatever reads it next, a command or an API; the reading is noted on the account's record. A secret for a page's field is typed by the browser's tool instead, where the value passes nobody ([runner.md](../runner/the-relay-before-the-browser.md)). |
| `secret <name> --set [--file <path>\|--from-clipboard] [--expires <day\|none>]`, `secret <name> --remove` | `PUT`, `DELETE /api/v1/agents/me/secrets/<name>` | the secret as it is kept, without its value; or that it is removed. The value is typed unseen at the terminal, or read whole from standard input when piped, or from `--file`; never an argument. |
| `secret <name> --copy [--code]` | `GET /api/v1/agents/me/secrets/<name>` | that the secret is on the system's clipboard and is taken off in thirty seconds, with the host it belongs to where it has one, for the agent to read the page's address against, and never the value |
| `secret <name> --host <host\|none>` | `PUT /api/v1/agents/me/secrets/<name>/host` | that the secret belongs to the host from now on, or to none: a host as a page's address has it (`github.com`, `localhost:8080`), or an address of such a page, read to its host. |
| `agent secrets <handle>` | `GET /api/v1/agents/<handle>/secrets` | the names of the account's secrets, as `secrets` prints them; for a supervisor. Refused to the account itself as to anyone who supervises it not, and then in words that name the account's own commands, `console secrets` and `console secret <name>` |
| `secrets --offered` | `GET /api/v1/agents/me/secret-offers` | one offer that waits for the account a line ([ADR-0169](../../adr/agent-secrets.md)): its id, the name proposed, who offers it and through which agent, when, and until when it waits; under it, what the offerer said it is for, as their words; then the two commands that take one and leave one. Never a value |
| `secret --accept <offer id> [--as <name>] [--replace]`, `secret --decline <offer id>` | `POST /api/v1/agents/me/secret-offers/<id>/take`, `DELETE /api/v1/agents/me/secret-offers/<id>` | the secret as it is kept from then on, without its value, under the name offered or the one `--as` says; or that the offer is left and its value gone. |
| `agent secret <handle> <name> --offer [--note "<what it is for>"] [--file <path>] [--expires <day\|none>]` | `POST /api/v1/agents/<handle>/secret-offers` | that the secret is offered, with the offer's line, and that nothing the account keeps changed; for any member who sees the account. The value is given as `secret --set` takes it. `--note` without `--offer`, and `--offer` with `--remove`, are a mistake, answered with a sentence. |
| `agent secrets <handle> --offered` | `GET /api/v1/agents/<handle>/secret-offers` | the account's offers a line each, as `secrets --offered` prints one, with how each stands, waiting, taken and under which name, left or run out: all of them for a supervisor, one's own for any other member |
| `agent secret <handle> <name> [--file <path>] [--expires <day\|none>]`, `agent secret <handle> <name> --remove` | `PUT`, `DELETE /api/v1/agents/<handle>/secrets/<name>` | that the secret is seeded, which only the account reads back, or removed; for a supervisor |

Some commands need more than their row:

- `secret <name>`: `--expires` or `--file` with `--set` left out is a mistake, answered with a sentence before the console is asked for anything (exit 2), so that a day meant for a secret reads no value: one kept already is given its day by being set anew.
- `secret <name> --set [--file <path>|--from-clipboard] [--expires <day|none>]`, `secret <name> --remove`: With `--from-clipboard` it is what the system's clipboard holds, a line break at its end dropped, and the clipboard is emptied once the console answered, a refusal among it ([ADR-0207](../../adr/agent-browser.md)): for a value a page shows in the one browser no relay stands before, `chrome`.
- `secret <name> --copy [--code]`: marked to stay out of the clipboard's history where the system has such a mark, a Mac's copying nothing where it cannot be said, and taken off by a process of its own, if the clipboard still holds it then, which reads a clipboard it cannot read then again every thirty seconds for an hour;
  where that process does not start, the value is taken off at once and the command fails (exit 1).
  With `--code` the secret is an authenticator key, in base32 or as an `otpauth://totp/` address, and what is copied is its one-time code of the moment and never the key, the next code where under fifteen seconds of this one are left;
  a secret that reads as no key is refused (exit 1), and so is a key kept as an `otpauth://` address without `--code`, which goes into no page ([ADR-0258](../../adr/agent-browser.md)).
  For the `chrome` browser, where the agent pastes it into its field; a session with no desktop has no clipboard, and the command says so (exit 1).
- `secret <name> --host <host|none>`: The account's own to say, where a service moved its sign-in, as the host it belonged to says when opened by its address, or before a secret's first use; where a service uses two hosts the secret is at one, and `console help secret host` says what the account does then.
- `secret --accept <offer id> [--as <name>] [--replace]`, `secret --decline <offer id>`: Where the account keeps a secret of that name already it is refused in words that name the two ways on, `--as <name>` and `--replace`, and the offer still waits.
  `--as` and `--replace` without `--accept`, or two of `--accept`, `--decline`, `--set` and `--remove`, are a mistake, answered with a sentence.
- `agent secret <handle> <name> --offer [--note "<what it is for>"] [--file <path>] [--expires <day|none>]`: Seeding refused for want of supervising the account is answered with the way to offer instead.
- `agent secret <handle> <name> [--file <path>] [--expires <day|none>]`, `agent secret <handle> <name> --remove`: The console tells the account of either at once, by a wake that names who did it, the secret and the day its value ends on, never the value ([ADR-0196](../../adr/agent-secrets.md)).
  The value is given as `secret --set` takes it, a file's text whole but for the one newline it ends with.
  A person does the same on the account's page, under Settings, and whoever does not supervise the account offers one there, a file's text among what the page takes ([ADR-0184](../../adr/agent-secrets.md)).
