# The driver

A page of [the runner's specification](../runner.md).

The runner knows its modules by name, from four registries (`createRunnerModules`): drivers, wake sources, services and boundaries.
The package registers `claude`, `codex`, `acp`, `codex-cloud` and `claude-cloud`, `console`, which is the console's own stream of signals, and `os-user`; what the account's settings name is looked up there and is never a path to load.
A driver is a module of the first, a product each:

```ts
interface Driver {
  readonly name: string;
  /** What the product is called, and the versions of it the driver was tried with. */
  readonly product: { readonly name: string; readonly tried: readonly string[] };
  /** What the installed product is and offers, asked without starting a session. */
  probe(): Promise<{ version: string | undefined; models: string[]; efforts: string[] }>;
  /**
   * Starts the product: resuming the conversation before where `resume` is given, with a model and an effort where they are.
   * `fresh` says that the conversation before was let go, at a reset or with a new day, and none named since: a driver whose settings name a conversation to begin from begins a new one all the same.
   * `begunWith` is the model the conversation to go on with was begun with, where its driver said one as it named the conversation; `begunAt` is when that conversation was begun, where the runner knows.
   * `unbegun` says that no turn is known to have begun in the conversation to go on with, as its driver said when it named it.
   */
  start(options: StartOptions): DriverSession;
  /**
   * `imageFiles`: whether the product takes a picture by its path in the desk, where others take its bytes. `holdsTaken`: whether a message the driver said was taken
   * stands in the product's conversation whatever became of the turn; left out, the runner says it whole again after a usage limit.
   * `anew`: `false` where no conversation begins from here, the conversation being one the account's settings name ([ADR-0383](../../adr/agent-sessions.md)).
   */
  readonly can: { readonly steer: boolean; readonly images: boolean; readonly imageFiles?: boolean; readonly resume: boolean; readonly set: boolean; readonly holdsTaken?: boolean; readonly anew?: false };
  /** `away` for a product that works on a machine the runner cannot reach: the runner then writes and runs nothing for it on its own ([a desk away](a-desk-away.md)). */
  readonly desk?: "away";
  /** Whether the account's settings name the conversation its first session goes on with, one begun elsewhere: which model that one runs is then not known here. */
  readonly named?: boolean;
  /** The conversation every session goes on in, by its id, where none of it is the runner's to choose: one the runner kept under another id then holds nothing the agent goes on with. */
  readonly opens?: string;
  /** The environment a new conversation begins in, as the account's settings name it, where a conversation stays in its own: with another one named the runner lets the one it kept go, once ([ADR-0409](../../adr/agent-accounts.md)). */
  readonly environment?: string;
  /** The product's permission modes, the one for a run nobody attends, and the one that allows the least. */
  readonly permissions: { readonly modes: readonly string[]; readonly unattended: string; readonly least: string };
  /**
   * The product's sign-in as the runner watches it; left out where nothing is known of it: the variable it reads a token from, the name such a token has in the account's
   * store, whether the product renews it by itself, the longest-lived one it offers, in a sentence, and what asks the product when its sign-in ends.
   */
  readonly signIn?: { readonly variable?: string; readonly secret?: string; readonly renews?: boolean; readonly longest?: string; ends?(env: Record<string, string>): Promise<{ endsAt: string } | undefined> };
}

interface DriverSession {
  /** A message for the agent, with pictures; `now` stops the turn first, `next` goes after the current tool call. `unshown`: the message as it reads where the product is handed none of its pictures, said to a session that keeps them ahead. `first`: what stands ahead of it where the product begins a conversation with it on another machine (a-desk-away.md). */
  send(message: { text: string; images: Picture[]; unshown?: string; first?: string; priority: "now" | "next" }): Promise<void>;
  interrupt(): Promise<void>;
  /** The model and the effort, where the product takes them in a running session; false where it does not. */
  set(choice: { model?: string; effort?: string }): Promise<boolean>;
  /** Ends it. What becomes of a call that is under way is said before `ended`: the runner settles what the session still held once it heard that. */
  stop(): Promise<void>;
  /** Makes a picture ready ahead of its message, for a driver that writes it as a file for the product's command: false where the product will not be handed it, and the message then says that it was not shown. */
  keep?(picture: Picture): Promise<boolean>;
  /** One report of the product's own session, as the console kept it, for a driver that reads no process of its product; the runner hands none yet. */
  told?(report: { text: string }): void;
  /** What the product does, as whole blocks, until it ends. */
  readonly events: AsyncIterable<DriverEvent>;
}
```

A `DriverEvent` is a transcript event before its number (`kind`, `text`, `data`, attachments), or one of the driver's own words to the runner: `running`, as the product opened the session and again where one of them changed, with the `model`, the `effort` and the `version` it says it runs with, each `null` where it does not say;
`taken`, once for every message it was sent, when the product reads it, said back by the product, started in a turn or prompted with; `turn_completed`, with the turn's tokens where the product counts them (`tokens`:
`read`, the tokens the turn's requests of the session's own read, summed, each request reading its conversation whole; `cached`, how many of those were read from the product's cache, and `written`, what the requests wrote, each where the product says it;
and `context`, the conversation as the last of them read it), which the runner writes on the `status` the turn ends with as the facts `read`, `cached`, `written` and `context` ([ADR-0233](../../adr/transcript-and-usage.md),
[ADR-0265](../../adr/transcript-and-usage.md)), said by the `claude` and `codex` drivers.
A count the product did not say is left out, and a `read` of nothing is a product that counted nothing, which the runner leaves out too: what is not known is never written as zero ([ADR-0391](../../adr/transcript-and-usage.md)).
The same goes for the tools a product calls: a driver that cannot say each as it is called says so once, by `tools`, `reported` where a turn's calls are told with its end (`claude-cloud`) and `unsaid` where they never are (`codex-cloud`); the runner sends it with the session's `product`, and a turn then says that its calls are not known (`unknown`), beside a count that is nought.
`messages` says how many of the messages the session was sent, counted from its first, the turn's end is an end for: the runner counts those as delivered, where the driver did not say `taken` of one, and a message sent after them stays the next turn's, which the product may yet refuse;
`read` says in place of that which messages the turn read, by the signals they said and named, whichever session handed them over ([a desk away](a-desk-away.md#what-the-products-own-session-reports)).
`begins` with `taken` says that a turn began with the message that could only once every turn before it in the conversation was over.
A driver that leaves it out ends with a turn everything it was sent by then ([ADR-0384](../../adr/agent-sessions.md)).
Under a desk away it is said of a turn that ended well, as each ends, or whose end nothing told: one that failed is `cannot_go_on`, with `crashed` where neither a usage limit nor the sign-in is why, and what it was given is unanswered ([a desk away](a-desk-away.md#a-message-a-turn-began-with)).
With `known: false` it says that the driver waits for the turn no longer and nothing told its end: the runner then takes the turn as over and writes no word that it completed ([the `claude-cloud` driver](the-claude-cloud-driver.md#a-turns-end));
`compacted`, where the product put the conversation so far in fewer words of its own, by which the runner counts the agent's conversation as begun anew for what a wake source brought ([ADR-0166](../../adr/messenger.md));
`background`, how many sub-agents are at work in the background of the session (`agents`), said as that changes, from the first that is, and by a driver whose product lists them alone; `turn_started`, that the product began a turn, one it starts by itself among them, said from then on;
`cannot_go_on` with `refused` or `failed` and a reason of the heartbeat's list, for `usage_limit` the moment the limit resets (`until`), where the product says, and with `crashed` how its process ended (`exit`,
a `code` and a `signal`) where it ended by itself and the driver knows nothing else of why, by which the runner brings an agent back that was at work ([ADR-0321](../../adr/agent-sessions.md));
where the session goes on, `messages` says how many of the messages it was sent the word is said of, counted as at a turn's end: under a desk away one sent after them is a call of its own,
and `runs` that a turn which began with an earlier one may go on for all that, by which the runner does not call it ended ([a desk away](a-desk-away.md#a-message-a-turn-began-with));
`usage`, how much of each window of the product's allowance is used (`windows`, each a `name` in plain words, `used` from 0 to 1, `resetsAt`, and `near` where the product itself calls it near its limit), said whenever the product says so and never by a driver whose product says nothing of it;
`unknown`, that the product wrote something the driver has no reading for, with its kind in a few words of the driver's own (`what`) and never what was written, once for a kind in a session and eight kinds at the most, said by the `claude` driver alone, whose product's stream names no kind a client is to pass over;
`outcome_unknown`, that nothing says whether the product took the oldest message it was sent, with what the product wrote as the call that handed it over ended (`what`), said by a driver that hands a message over in a call of its own, and never of a message the product refused ([ADR-0384](../../adr/agent-sessions.md), [a desk away](a-desk-away.md));
`unshown`, that the product is not handed these pictures after all (`pictures`), since it refused a call that carried them, said before `taken` by a driver with `keep`, by which the record marks each as not shown;
`conversation`, the id the product resumes from next time, with `anew` where the product was asked to go on with a conversation and began this one in its place, by which the runner takes the agent's conversation to have begun with the session,
and with the model it was begun with (`model`, `null` for none said) where the product keeps a conversation's model for its life and does not say it, which the runner keeps and says to the session that goes on (`begunWith`),
and with `unbegun` where the driver opened it and no turn is known to have begun in it, which the runner keeps until it hears `taken`; `ended`, with how.

## Adding one

A driver is a function that makes a `Driver` (`packages/console/src/runner/types.ts`), and with it come:

- **Its name**, registered in `ownRunnerModules` (`packages/console/src/runner/modules.ts`), by which `driver` in the account's settings names it, and its line in [An agent account's settings](settings.md).
- **Its row in `packages/console/src/runner/drivers.test.ts`**, which holds every driver to the same, whatever it runs: a command that is not there, a process that falls over, one that does not end by itself or does not answer.
  A driver that starts a process a message, and none with a session, is held to the same of a call, in a block of its own there.
  What its product says in its own words is held in a test file of its own.
- **The versions it was run against** (`product.tried`), and none it was not.
- **What `console agent setup` looks for on a machine**, where the driver is for one product: its command, what installs it and the browsers it is started with (`PRODUCTS` in `packages/console/src/cli/machine-check.ts`).
  A second driver of a binary another driver runs is looked for where it is named alone (`named`).
- **Its row in the skill's page of drivers** (`skills/running-an-agent/references/several-tasks.md`), which says of each what a message in a turn becomes; a test holds the page to what each driver says of itself.
- **A page beside this one, with its row in [the runner's specification](../runner.md):** how the product is started, what is read of it, what was seen run and what was not.
