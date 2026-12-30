import { describe, expect, it } from "vitest";
import { MAX_SERVICE_VALUE_LENGTH, MAX_SIGNAL_LENGTH } from "./limits.js";
import { ONBOARDING_KEY, onboardingOf, onboardingTitle } from "./onboarding.js";
import { noLoginOf } from "./schemas.js";
import { servicesAnswerOf } from "./services.js";
import { BROWSER_OF_AN_AGENT } from "./setup-guide.js";

// The onboarding of an agent account (ADR-0181): the words of the console's first message to
// it, made for one account and the services of its workspace.

const WORKSPACE = {
  handle: "acme",
  domain: "acme.example",
  services: {
    identity: { kind: "google-workspace" },
    git: { kind: "github", organization: "acme" },
    messenger: { kind: "slack", workspace: "acme.slack.com" },
  },
};

/** The line that stands where the message was cut, and what every message ends with. */
const CUT_LINE =
  "\n\n(Cut here at the length one message carries. Ask your manager for what is missing.)\n\n";
const DONE = [
  "## When you are done",
  "",
  "When nothing of this waits on anyone, every item set up or answered as not to be done now, say to your manager what is set up and, item by item, what is not done and who said so: on the messenger where you have one, else in your answer here. Finish the task you wrote for it, where you wrote one.",
  "",
].join("\n");

describe("the onboarding of an agent account", () => {
  it("names the wake that carries it, and what a task for it is called", () => {
    // Its header reads `console: onboarding`, and wakes of one reference are one entry.
    expect(ONBOARDING_KEY).toBe("onboarding");
    // The task an account writes where it has something to ask, and the one a console of
    // before made, are called the same.
    expect(onboardingTitle("mira")).toBe("Set up @mira");
    expect(onboardingOf({ handle: "mira", workspace: WORKSPACE }).title).toBe("Set up @mira");
  });

  it("is a message and no task: it says so, where it is read again, and names no take", () => {
    const { body } = onboardingOf({ handle: "mira", workspace: WORKSPACE });
    expect(
      body.startsWith(
        "This is the console's first message to you, @mira: making your account ready to work. It is no task of a board, and you take none to begin: do what it lists in this session and the ones after, until nothing of it waits on anyone. It stays on your record, where `console agent signals me --json` reads it whole.\n",
      ),
    ).toBe(true);
    // Nothing of a task that the console made: none is taken, reported on or commented.
    expect(body).not.toMatch(/your first task|Work it as any task|comment on this task/);
    expect(body).not.toContain("console take");
  });

  it("says of one in its product's cloud what is kept there, and of no browser and no address it has not (ADR-0393)", () => {
    const { body } = onboardingOf({
      handle: "mira",
      workspace: WORKSPACE,
      login: noLoginOf("mira"),
      cloud: true,
    });
    expect(body).toContain("**Know what is kept where you work.**");
    expect(body).not.toContain(BROWSER_OF_AN_AGENT);
    expect(body).not.toContain("runner.json");
    expect(body).not.toMatch(/your address is|mira@acme\.example/);
    // Nor an account at the git host: nobody made one, and its desk is reached without.
    expect(body).not.toMatch(/Sign in at the git host|acme-mira\/desk/);
    // A messenger it may still be brought to, by asking.
    expect(body).toContain("Slack");
  });

  describe("what the agent does itself", () => {
    const { body } = onboardingOf({ handle: "mira", workspace: WORKSPACE });
    const own = body.slice(
      body.indexOf("## What you do yourself"),
      body.indexOf("## What you ask for"),
    );

    it("says what the agent does itself, in the words of the services, then what is its own everywhere", () => {
      expect(own.split("\n").filter((line) => line.startsWith("- **"))).toHaveLength(9);
      // Where it signs in at a page, it is told how a sign-in stays, with nothing it signs in with
      // in a message; no sign-in is set aside for a person: it asks for help where it cannot go on.
      expect(own).toContain(
        '- **Sign in at a page in the browser you are started with.** Use the browser your runner.json names as "browser": it keeps a profile, so a sign-in stays there from one session to the next.',
      );
      expect(own).not.toContain("ask for a person to sign in");
      expect(own).toContain(
        "- **Make the account your own.** Sign in as `mira@acme.example`, change the first password",
      );
      expect(own).toContain(
        "- **Make your desk there and push it.** Make the repository `acme-mira/desk`",
      );
    });

    it("has it join the messenger as any member does, with no word of what it is, and never paused (ADR-0143)", () => {
      // Its profile carries its name and its role, as any member's does, and no word of what it is
      // (ADR-0143).
      expect(own).toContain(
        "- **Join Slack and set your profile.** Accept the invitation to `acme.slack.com` that came to `mira@acme.example`, the address you sign in with, and set your name, your title and your picture as any member does",
      );
      expect(own).not.toMatch(/you are an agent|AI agent|not a person/i);
      // A member that is there at every hour is never shown as paused: its working hours are
      // every hour, which only the messenger's own pages set.
      expect(own).toContain(
        "Set your working hours there too, to every day from 12:00 AM to midnight, under Availability in your preferences, in the browser: outside them the messenger pauses your notifications and shows you as paused.",
      );
    });

    it("says which browsers its runner may start it with, and sends it to neither (ADR-0151)", () => {
      // The browsers a runner.json names, in the words the guide has them, said where the agent is
      // told to sign in at a page; the message sends it to neither.
      expect(own).toContain(BROWSER_OF_AN_AGENT);
      expect(own).not.toMatch(/ask for "chrome"|has none for/);
    });

    it("has it woken by the messenger, and send there as the member it is", () => {
      // The wake source is taken by the runner by itself, and where to see that it is.
      expect(own).toContain(
        "add slack to wake, keeping the others (console agent settings --set wake=console,slack). The runner takes the change by itself once your turn is over: console agent <handle> then says the source is connected.",
      );
      // It sends as the member it is: with its own member's token, kept beside the one that
      // wakes it, and never through the server, which signs what it sends with a product's name.
      expect(own).toContain(
        "- **Read at Slack, send there as yourself, and be woken by it.** Add the messenger's own MCP server to your product, to read there.",
      );
      expect(own).toContain(
        "keep its app-level token in your store as slack.app_token and your member's own as slack.user_token",
      );
      expect(own).toContain(
        "Send a message with console agent say, your words on its standard input, and a file, a picture or a reaction with your member's token as the skill says; never through the MCP server, which puts a line that names your product under what it sends.",
      );
    });

    it("has it put its picture on its profiles, record its accounts and introduce itself to its manager", () => {
      expect(own).toContain(
        "- **Put your picture on your profiles.** `console agent mira --avatar avatar.png` writes it as a file.",
      );
      expect(own).toContain(
        "- **Record the accounts you hold elsewhere.** For each service you now have an account at, say what you are called there, and never a secret: `console agent mira --account <service>=<name>`",
      );
      expect(own).toContain(
        "- **Introduce yourself to your manager.** `console manager` says who it is.",
      );
      // With no task to comment on, it introduces itself where it is read: at the messenger, or
      // in its answer, which is on its page.
      expect(own).toContain(
        "Say who you are, what you do and how to reach you: on the messenger where you have one, else in your answer to this message, which your supervisors read on your page.",
      );
      expect(body.endsWith("Finish the task you wrote for it, where you wrote one.\n")).toBe(true);
    });
  });

  it("says the one rule and how help is asked, whatever the services are (ADR-0152)", () => {
    const asking = (body: string) =>
      body.slice(body.indexOf("## What you ask for"), body.indexOf("## When you are done"));
    // A decision is asked on a run, so the account writes the task for its setup itself, in a
    // project it is in, when it has something to ask; in none yet, it says so where its
    // supervisors read it.
    const rule =
      'Do everything you can yourself, and ask for help only with what you cannot do. Ask for that as a decision, of whoever can do it, and of your manager where you do not know who. A decision is asked on a task, in a project you are in (`console projects` lists them): write one for your setup there and take it in one command, `console task new "Set up @mira" --project <key> --take`, and ask on its run. Ask it in a line, and say the exact values, what to hand back and how, in its body; offer "Done" and "Not now": `console ask "<question>" --body "<the values, what to hand back>" --option "Done" --option "Not now"`, with `--to <member>` for whom it is asked of and `--project <key>`. The run stays open while a decision waits: the answer wakes you, and you go on with that run (`--run <id>`). Where you are in no project yet, say what you need in your answer to this message, which your supervisors read on your page, and ask it as a decision once you are in one. A secret that is handed back is put in where only you read it, by whoever has it, on your page of the console: give them its address, the console\'s own and then `/agents/mira/settings`, with the name to put it in under. Go on with the rest meanwhile.';
    // Where the services may leave the account without something, the rule and then the list.
    const full = asking(onboardingOf({ handle: "mira", workspace: WORKSPACE }).body);
    expect(full.startsWith(`## What you ask for\n\n${rule}\n\n- **The account`)).toBe(true);
    // Where they ask for nothing, and where the workspace names none, the rule alone: an
    // account is never left without the way to ask.
    for (const workspace of [
      { handle: null, domain: null, services: {} },
      {
        handle: "acme",
        domain: null,
        services: { identity: { kind: "github" }, git: { kind: "github", organization: "acme" } },
      },
    ]) {
      const said = asking(onboardingOf({ handle: "mira", workspace }).body);
      expect(said).toBe(`## What you ask for\n\n${rule}\n\n`);
      // What the message says there names no kind of work as a person's, and lists nothing an
      // agent cannot do: that is the agent's own to judge.
      expect(said).not.toMatch(/sign|password|phone|picture|product/i);
    }
    // Nor does any item of a message whose services ask for everything set a step aside for a
    // person from the start.
    expect(onboardingOf({ handle: "mira", workspace: WORKSPACE }).body).not.toMatch(
      /wants a person|ask for a person|a person signs|by a person/i,
    );
  });

  it("says what it cannot do itself as decisions to ask, with how a secret is handed back", () => {
    const { body } = onboardingOf({ handle: "mira", workspace: WORKSPACE });
    const asked = body.slice(
      body.indexOf("## What you ask for"),
      body.indexOf("## When you are done"),
    );
    // Who makes an account at a service, and what a service's terms ask, is the organization's
    // to say: the message says neither (ADR-0094).
    expect(body).not.toMatch(/only a person|a person makes|terms/i);
    expect(asked).toContain(
      '`console ask "<question>" --body "<the values, what to hand back>" --option "Done" --option "Not now"`',
    );
    // The values go in the body, so that the question stays within its bound.
    expect(asked).toContain("Ask it in a line, and say the exact values");
    // A person is given a page's address, and no command to run (ADR-0184).
    expect(asked).toContain("on your page of the console");
    expect(asked).toContain("`/agents/mira/settings`");
    expect(asked).not.toContain("console agent secret");
    expect(asked).toContain("of your manager where you do not know who");
    expect(asked.split("\n").filter((line) => line.startsWith("- **"))).toEqual([
      expect.stringContaining(
        "- **The account `acme-mira` at GitHub.** Where you cannot sign in at GitHub as `acme-mira`, nor sign up as it: that the account is made",
      ),
      expect.stringContaining(
        "- **An invitation for mira to Slack.** Where none has come to `mira@acme.example` and you cannot sign up there with it: an invitation",
      ),
    ]);
  });

  it("asks nothing of a person at the service the account signs in through, which came before the line", () => {
    const { body } = onboardingOf({
      handle: "mira",
      workspace: {
        handle: "acme",
        domain: null,
        services: { identity: { kind: "github" }, git: { kind: "github", organization: "acme" } },
      },
    });
    expect(body).not.toContain("The account `acme-mira` at GitHub");
    // What the agent does there itself stays: its token for git, and its desk.
    expect(body).toContain("- **Sign in at the git host and keep what you sign in with.**");
    expect(body).toContain("- **Make your desk there and push it.**");
  });

  it("says the least of a workspace that names no service", () => {
    const { body } = onboardingOf({
      handle: "mira",
      workspace: { handle: null, domain: null, services: {} },
    });
    expect(body.split("\n").filter((line) => line.startsWith("- **"))).toEqual([
      expect.stringContaining("Sign in at a page in the browser you are started with"),
      expect.stringContaining("Put your picture on your profiles"),
      expect.stringContaining("Record the accounts you hold elsewhere"),
      expect.stringContaining("Introduce yourself to your manager"),
    ]);
  });

  it("gives each messenger the workspace names its own items, and stays within what a signal carries", () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const named = (messengers: readonly Record<string, string>[]) =>
      onboardingOf({
        handle: "mira",
        workspace: {
          ...WORKSPACE,
          // As a console answers them: the list, and its first beside it.
          services: servicesAnswerOf({
            identity: WORKSPACE.services.identity,
            git: WORKSPACE.services.git,
            messengers,
          }),
        },
      }).body;
    const body = named([slack, discord]);
    const titles = body
      .split("\n")
      .filter((line) => line.startsWith("- **"))
      .map((line) => line.slice(4, line.indexOf(".**")));
    // In the order an administrator named them, each in the words of its own kind (ADR-0324).
    expect(titles).toEqual([
      "Make the account your own",
      "Sign in at the git host and keep what you sign in with",
      "Make your desk there and push it",
      "Join Slack and set your profile",
      "Read at Slack, send there as yourself, and be woken by it",
      "Set up your app at Discord",
      "Be woken by Discord, and read and send there as yourself",
      "Sign in at a page in the browser you are started with",
      "Put your picture on your profiles",
      "Record the accounts you hold elsewhere",
      "Introduce yourself to your manager",
      "The account `acme-mira` at GitHub",
      "An invitation for mira to Slack",
      "An app at Discord for mira",
    ]);
    // Each is woken by its own source, and keeps its own secrets.
    expect(body).toContain(
      "add slack to wake, keeping the others (console agent settings --set wake=console,slack)",
    );
    expect(body).toContain(
      "add discord to wake, keeping the others (console agent settings --set wake=console,discord)",
    );
    expect(body).toContain("slack.app_token");
    expect(body).toContain("discord.bot_token");
    expect(named([discord, slack]).indexOf("Set up your app at Discord")).toBeLessThan(
      named([discord, slack]).indexOf("Join Slack"),
    );
    // Two of them are said whole, as far from the bound as one message needs to be.
    expect(body.length).toBeLessThan(MAX_SIGNAL_LENGTH - 500);
    expect(body).not.toContain("Cut here");
    // A list of one reads as the one messenger a console of before named.
    expect(named([slack])).toBe(onboardingOf({ handle: "mira", workspace: WORKSPACE }).body);
    expect(named([discord])).not.toContain("Slack");
    // Where the one beside the list says otherwise, a console of before the list wrote onto
    // the row since, and the one it names is what the account is told of, or none.
    const told = (services: Record<string, unknown>) =>
      onboardingOf({
        handle: "mira",
        workspace: { ...WORKSPACE, services: { ...WORKSPACE.services, ...services } },
      }).body;
    expect(told({ messengers: [discord, slack] })).toBe(named([slack]));
    expect(told({ messenger: discord, messengers: [slack, discord] })).toBe(named([discord]));
    expect(told({ messenger: undefined, messengers: [slack, discord] })).toBe(named([]));
  });

  it("keeps the run that asked open while a decision waits, and is done when nothing waits on anyone", () => {
    const { body } = onboardingOf({ handle: "mira", workspace: WORKSPACE });
    // A run that waits for a decision is never ended by the console, and a finished run asks
    // nothing more: the task the account wrote is not finished around what it asked.
    expect(body).toContain(
      "The run stays open while a decision waits: the answer wakes you, and you go on with that run (`--run <id>`).",
    );
    // With no task of the console's to report on, it tells its manager, where it reaches them.
    expect(body.slice(body.indexOf("## When you are done"))).toBe(
      [
        "## When you are done",
        "",
        "When nothing of this waits on anyone, every item set up or answered as not to be done now, say to your manager what is set up and, item by item, what is not done and who said so: on the messenger where you have one, else in your answer here. Finish the task you wrote for it, where you wrote one.",
        "",
      ].join("\n"),
    );
    expect(body).not.toContain("what still waits on a person");
  });

  it("stays within what a signal carries, whatever the workspace's names are", () => {
    // As a workspace usually is, far within the bound.
    expect(onboardingOf({ handle: "mira", workspace: WORKSPACE }).body.length).toBeLessThan(
      MAX_SIGNAL_LENGTH - 1000,
    );
    // Names at the far end of what a workspace may hold: cut in what it lists, at a whole
    // line, with a line that says so, never past the bound, and with what it ends with whole.
    const long = "x".repeat(MAX_SERVICE_VALUE_LENGTH);
    const { body } = onboardingOf({
      handle: "a".repeat(39),
      login: `${"l".repeat(180)}@${long}.example`,
      workspace: {
        handle: long,
        domain: `${long}.example`,
        services: {
          identity: { kind: "google-workspace" },
          git: { kind: "github", organization: long },
          messenger: { kind: "slack", workspace: `${long}.slack.com` },
        },
      },
    });
    expect(body.length).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);
    expect(body.length).toBeGreaterThan(MAX_SIGNAL_LENGTH - 1500);
    expect(body.endsWith(`${CUT_LINE}${DONE}`)).toBe(true);
    expect(body.split(CUT_LINE)).toHaveLength(2);
    expect(body.startsWith("This is the console's first message to you")).toBe(true);
  });

  it("says how the setup ends whatever a workspace names, five messengers among it", () => {
    // The most a workspace names (ADR-0324): five messengers, the two the package knows and
    // three it does not, beside the services whose words are the longest, each under a name
    // of ordinary length. An account with one messenger, or two, reads its message whole.
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const others = ["matrix", "mattermost", "zulip"].map((kind) => ({ kind }));
    const longest = {
      identity: { kind: "google-workspace" },
      git: { kind: "gitlab", group: "acme/agents", host: "gitlab.acme.example", form: "service" },
    };
    const bodyOf = (messengers: readonly Record<string, string>[]) =>
      onboardingOf({
        handle: "mira",
        workspace: { ...WORKSPACE, services: servicesAnswerOf({ ...longest, messengers }) },
      }).body;
    for (const messengers of [[slack], [discord], [slack, discord], [slack, discord, others[0]]]) {
      const body = bodyOf(messengers.filter((one) => one !== undefined));
      expect(body.length, String(messengers.length)).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);
      expect(body, String(messengers.length)).not.toContain("Cut here");
      expect(body.endsWith(`\n\n${DONE}`), String(messengers.length)).toBe(true);
    }
    // Five of them pass what one message carries: what it lists is cut at its end, the last
    // of what is asked for first, and never what the message ends with.
    const five = bodyOf([slack, discord, ...others]);
    expect(five.length).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);
    expect(five.endsWith(`${CUT_LINE}${DONE}`)).toBe(true);
    expect(five.split(CUT_LINE)).toHaveLength(2);
    expect(five.split("## When you are done")).toHaveLength(2);
    // Everything the account does itself is still said, for each of the five.
    for (const title of [
      "Join Slack and set your profile",
      "Set up your app at Discord",
      "Sign in at matrix",
      "Sign in at mattermost",
      "Sign in at zulip",
      "Introduce yourself to your manager",
    ]) {
      expect(five, title).toContain(`- **${title}.**`);
    }
    expect(five).toContain("## What you ask for");
    // Kinds named at the far end of what a kind may be are cut the same way.
    const far = bodyOf([
      slack,
      discord,
      ...[1, 2, 3].map((n) => ({ kind: `${"m".repeat(39)}${n}` })),
    ]);
    expect(far.length).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);
    expect(far.endsWith(`${CUT_LINE}${DONE}`)).toBe(true);
  });

  it("says how help is asked as far as it fits, its rule first, and leaves no heading over nothing", () => {
    // How help is asked is one line of several sentences, the one rule first (ADR-0152). An
    // account whose list of what to ask for was cut needs it more than any other.
    const RULE =
      "Do everything you can yourself, and ask for help only with what you cannot do. Ask for that as a decision, of whoever can do it, and of your manager where you do not know who.";
    const LAST = "Go on with the rest meanwhile.";
    const HEADING = "## What you ask for";
    const asking = (body: string) => (body.split(`${HEADING}\n\n`)[1] ?? "").split("\n")[0] ?? "";
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const far = [1, 2, 3].map((n) => ({ kind: `${"m".repeat(39)}${n}` }));
    const git = {
      kind: "gitlab",
      group: "acme/agents",
      host: "gitlab.acme.example",
      form: "service",
    };
    // Five messengers under names of ordinary length, and three of them of kinds at the far
    // end of what a kind may be: the cut takes the last of what is asked for, and the line of
    // how to ask stands whole above it.
    for (const others of [["matrix", "mattermost", "zulip"].map((kind) => ({ kind })), far]) {
      const { body } = onboardingOf({
        handle: "mira",
        workspace: {
          ...WORKSPACE,
          services: servicesAnswerOf({
            identity: { kind: "google-workspace" },
            git,
            messengers: [slack, discord, ...others],
          }),
        },
      });
      expect(body).toContain("Cut here");
      expect(asking(body).startsWith(RULE)).toBe(true);
      expect(asking(body).endsWith(LAST)).toBe(true);
      expect(body).toContain("- **An invitation for mira to Slack.**");
    }
    // Every place the cut can fall in that line. The names of the services are at the far end
    // of what one may hold, so that nothing asked for fits, and the login the account is made
    // with, said once above the line, is a character longer each time: the cut moves back
    // through the line a character at a time, from past its end to before its heading.
    const long = "x".repeat(MAX_SERVICE_VALUE_LENGTH);
    const handle = "a".repeat(25);
    const whole = asking(onboardingOf({ handle, workspace: {} }).body);
    expect(whole.startsWith(RULE)).toBe(true);
    expect(whole.endsWith(LAST)).toBe(true);
    const cutAt = (login: number) =>
      onboardingOf({
        handle,
        login: `${"l".repeat(login)}@acme.example`,
        workspace: {
          handle: "acme",
          domain: "acme.example",
          services: servicesAnswerOf({
            identity: { kind: "google-workspace" },
            git: { kind: "gitlab", group: long, host: `${long}.example`, form: "service" },
            messengers: [{ kind: "slack", workspace: `${long}.slack.com` }, discord, ...far],
          }),
        },
      }).body;
    const lengths: number[] = [];
    let before = { said: whole, full: false };
    let gone = 0;
    // From a character on: a login that begins with its `@` is none (ADR-0393).
    for (let login = 1; login <= 4000 && gone < 300; login += 1) {
      const body = cutAt(login);
      const at = `a login of ${login}`;
      expect(body.length, at).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);
      expect(body.endsWith(`${CUT_LINE}${DONE}`), at).toBe(true);
      const listed = body.slice(0, body.length - CUT_LINE.length - DONE.length);
      // No heading stands over nothing: what the cut line follows is a sentence or an item.
      const last = listed.slice(listed.lastIndexOf("\n") + 1);
      expect(last.length, at).toBeGreaterThan(0);
      expect(last.startsWith("#"), at).toBe(false);
      const headed = listed.includes(HEADING);
      const said = headed ? asking(body) : "";
      if (headed) {
        // Under its heading the line begins with its rule, and ends where a sentence does:
        // what follows it in the whole line is a space and the next sentence.
        expect(said === whole ? listed.includes(whole) : last === said, at).toBe(true);
        expect(said.startsWith(RULE), at).toBe(true);
        expect(said === whole || whole.startsWith(`${said} `), at).toBe(true);
        expect(said.endsWith("."), at).toBe(true);
        // Nothing of what the account does itself was taken for it.
        expect(listed, at).toContain("- **Introduce yourself to your manager.**");
      } else {
        // Where not even the rule fits, the cut falls before the heading: under what the
        // account does itself, whose last item that fits is what the cut line follows.
        expect(last.startsWith("- **"), at).toBe(true);
        gone += 1;
      }
      // And it is cut no sooner than it has to be: the line is a sentence shorter, or gone
      // with its heading, only once a character more would not have fitted with what stood.
      if (said.length < before.said.length) {
        expect(before.full, at).toBe(true);
      }
      expect(said.length, at).toBeLessThanOrEqual(before.said.length);
      before = { said, full: body.length === MAX_SIGNAL_LENGTH };
      if (lengths.at(-1) !== said.length) {
        lengths.push(said.length);
      }
    }
    // The line was met whole, with nothing left over where it fits to the character; cut after
    // each of its sentences but the last; with its rule alone; and gone with its heading.
    expect(lengths[0]).toBe(whole.length);
    expect(lengths.at(-2)).toBe(RULE.length);
    expect(lengths.at(-1)).toBe(0);
    expect(lengths.length).toBe(8);
    expect(gone).toBe(300);
  });

  it("names the account's own address where it signs in with one, and has it ask for one where it does not", () => {
    // At a Workspace the account signs in with an address, which is its address everywhere.
    const named = onboardingOf({ handle: "mira", workspace: WORKSPACE }).body;
    expect(named).toContain(
      "Accept the invitation to `acme.slack.com` that came to `mira@acme.example`, the address you sign in with, and set your name",
    );
    expect(named).toContain(
      "Where none has come to `mira@acme.example` and you cannot sign up there with it: an invitation to `acme.slack.com` as a member, sent there",
    );
    // The login the account was made with is the one that counts, where it is known.
    const given = onboardingOf({
      handle: "mira",
      workspace: WORKSPACE,
      login: "release-bot@acme.example",
    }).body;
    expect(given).toContain("that came to `release-bot@acme.example`");
    expect(given).not.toContain("that came to `mira@acme.example`");
    // A login at a git host is no address: the task has it ask which address, and offer none.
    const gitHost = {
      handle: "acme",
      domain: "acme.example",
      services: {
        identity: { kind: "github" },
        git: { kind: "github", organization: "acme" },
        messenger: { kind: "slack", workspace: "acme.slack.com" },
      },
    };
    for (const asked of [
      onboardingOf({ handle: "mira", workspace: gitHost }).body,
      onboardingOf({ handle: "mira", workspace: WORKSPACE, login: "acme-mira" }).body,
    ]) {
      expect(asked).toContain(
        "Where you hold none: ask which address an invitation to `acme.slack.com` is to be sent to, and name none yourself, since an address put together from your names is nobody's.",
      );
      expect(asked).toContain(
        "Accept the invitation to `acme.slack.com` where one has reached you",
      );
      expect(asked).not.toContain("mira@acme.example`, the address");
      expect(asked).not.toMatch(/your (own )?address/);
    }
  });

  it("names the organization's pack where the desk is made, for the skill that sets one up", () => {
    const { body } = onboardingOf({ handle: "mira", workspace: WORKSPACE });
    expect(body).toContain(
      "- **Make your desk there and push it.** Make the repository `acme-mira/desk`, private, and push the desk to it. The desk's git takes git.token from your store by itself, so nothing is typed and no helper of the machine keeps a copy. Where the organization's pack has a skill for setting a desk up, go by it: console skills --search \"desk setup\" --limit 5.",
    );
  });
});
