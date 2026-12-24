import { describe, expect, it } from "vitest";
import { MAX_MESSENGERS } from "./limits.js";
import { isSnowflake } from "./runner/discord-rest.js";
import {
  isDomain,
  messengersProblem,
  restWorkspacePatchSchema,
  restWorkspaceServicesSchema,
  SERVICE_KINDS,
  SLACK_OWN_HOSTS,
  serviceAsKept,
  serviceAsTyped,
  serviceProblem,
  serviceProblemOf,
  serviceShapeOf,
} from "./schemas.js";
import {
  agentAddressOf,
  agentLoginOf,
  describeService,
  deskRemoteOf,
  fillTemplate,
  messengersOf,
  namedServicesOf,
  placeHrefOf,
  SERVICE_PROVIDERS,
  serviceAccountOf,
  serviceNamesOf,
  serviceProviderOf,
  servicesAnswerOf,
} from "./services.js";

// The services a workspace's agents work with (ADR-0089): the names put together from the two
// handles and the domain, what each kind says of itself, and what an administrator may name.

const ACME = { workspace: "acme", agent: "mira", domain: "acme.example" };
/** A workspace whose agents sign in to the console with an address. */
const WORKSPACE_WITH_IDENTITY = {
  handle: "acme",
  domain: "acme.example",
  services: { identity: { kind: "google-workspace" } },
};

describe("a name at a service", () => {
  it("is put together from the workspace's short name, the agent's handle and the domain", () => {
    expect(fillTemplate("{agent}@{domain}", ACME)).toBe("mira@acme.example");
    expect(fillTemplate("{workspace}-{agent}", ACME)).toBe("acme-mira");
    expect(fillTemplate("{agent}.{workspace}@{domain}", ACME)).toBe("mira.acme@acme.example");
    expect(fillTemplate("bots-{agent}", ACME)).toBe("bots-mira");
    // A place the workspace has no name for leaves no name at all, never half of one.
    expect(fillTemplate("{agent}@{domain}", { ...ACME, domain: null })).toBeUndefined();
    expect(fillTemplate("{workspace}-{agent}", { ...ACME, workspace: "" })).toBeUndefined();
    // What is no place stays as it is written.
    expect(fillTemplate("{org}-{agent}", ACME)).toBe("{org}-mira");
  });

  it("comes from the service's own way, unless the entry says another", () => {
    expect(serviceAccountOf({ kind: "github", organization: "acme" }, ACME)).toBe("acme-mira");
    expect(serviceAccountOf({ kind: "google-workspace" }, ACME)).toBe("mira@acme.example");
    expect(serviceAccountOf({ kind: "github", account: "{agent}-{workspace}" }, ACME)).toBe(
      "mira-acme",
    );
    // A messenger gives its members no name of its own making; an unknown kind none either.
    expect(serviceAccountOf({ kind: "slack", workspace: "acme.slack.com" }, ACME)).toBeUndefined();
    expect(serviceAccountOf({ kind: "forgejo" }, ACME)).toBeUndefined();
    expect(serviceAccountOf({ kind: "forgejo", account: "{agent}" }, ACME)).toBe("mira");
  });

  it("is the login an agent account signs in to the console with, at the identity service", () => {
    const workspace = { handle: "acme", domain: "acme.example" };
    expect(
      agentLoginOf({ ...workspace, services: { identity: { kind: "google-workspace" } } }, "mira"),
    ).toEqual({ host: "google", login: "mira@acme.example" });
    expect(
      agentLoginOf({ ...workspace, services: { identity: { kind: "github" } } }, "mira"),
    ).toEqual({ host: "gh", login: "acme-mira" });
    // No identity service, one nobody signs in through, or a name that cannot be made yet.
    expect(agentLoginOf({ ...workspace, services: {} }, "mira")).toBeUndefined();
    // Where the desk is cloned from, as the git host's module says: by the account's name there.
    expect(deskRemoteOf({ ...workspace, services: { git: { kind: "github" } } }, "mira")).toBe(
      "https://github.com/acme-mira/desk.git",
    );
    expect(
      deskRemoteOf(
        { ...workspace, services: { git: { kind: "github", account: "{agent}-bot" } } },
        "mira",
      ),
    ).toBe("https://github.com/mira-bot/desk.git");
    // Nothing where no git host is named, the kind does not say, or a name is missing.
    expect(deskRemoteOf({ ...workspace, services: {} }, "mira")).toBeUndefined();
    expect(
      deskRemoteOf({ ...workspace, services: { identity: { kind: "github" } } }, "mira"),
    ).toBeUndefined();
    expect(
      deskRemoteOf({ ...workspace, services: { git: { kind: "forge" } } }, "mira"),
    ).toBeUndefined();
    expect(
      deskRemoteOf({ handle: null, domain: null, services: { git: { kind: "github" } } }, "mira"),
    ).toBeUndefined();
    expect(agentLoginOf(workspace, "mira")).toBeUndefined();
    expect(
      agentLoginOf({ ...workspace, services: { identity: { kind: "okta" } } }, "mira"),
    ).toBeUndefined();
    expect(
      agentLoginOf(
        { handle: "acme", domain: null, services: { identity: { kind: "google-workspace" } } },
        "mira",
      ),
    ).toBeUndefined();
    expect(serviceNamesOf({ handle: undefined, domain: undefined }, "mira")).toEqual({
      workspace: null,
      agent: "mira",
      domain: null,
    });
  });
});

describe("what a kind of service says of itself", () => {
  it("names the account, the organization and what has to be there, in the guide and in what is asked for", () => {
    const git = describeService("git", { kind: "github", organization: "acme" }, ACME);
    expect(git.provider.name).toBe("GitHub");
    expect(git.account).toBe("acme-mira");
    expect(git.guide.join("\n")).toContain("`acme-mira`");
    expect(git.guide.join("\n")).toContain("`acme`");
    expect(git.asks[0]?.title).toBe("The account `acme-mira` at GitHub");
    // What has to be there is said, and never who makes it or what a service's terms ask: that
    // is the organization's to say (ADR-0094).
    for (const kind of ["github", "gitlab", "google-workspace", "slack", "discord", "forge"]) {
      for (const role of ["identity", "git", "messenger"] as const) {
        const said = describeService(role, { kind, organization: "acme", group: "acme" }, ACME);
        const words = [...said.guide, ...said.asks.flatMap((item) => [item.title, item.body])].join(
          " ",
        );
        expect(words, `${kind} as ${role}`).not.toMatch(
          /a person makes|person's to make|terms|asks that a person/i,
        );
      }
    }
    // The agent's own part: its token in its store, and its desk in its own account.
    const onboarding = git.onboarding.map((item) => item.body).join("\n");
    expect(onboarding).toContain("console secret git.token --set");
    expect(onboarding).toContain("`acme-mira/desk`");
    // Named for signing in, it has the agent push nothing there.
    expect(describeService("identity", { kind: "github" }, ACME).onboarding).toEqual([]);

    const identity = describeService("identity", { kind: "google-workspace" }, ACME);
    expect(identity.guide[0]).toContain("`mira@acme.example`");
    expect(identity.asks).toEqual([]);
    const messenger = describeService(
      "messenger",
      { kind: "slack", workspace: "acme.slack.com" },
      ACME,
    );
    expect(messenger.provider.wakeSource).toBe("slack");
    expect(messenger.asks[0]?.title).toBe("An invitation for mira to Slack");
    // The agent's own address is the one it signs in with, where that is an address; a login
    // at a git host is none, and nothing is put together in its place.
    expect(agentAddressOf(WORKSPACE_WITH_IDENTITY, "mira")).toBe("mira@acme.example");
    expect(agentAddressOf(WORKSPACE_WITH_IDENTITY, "mira", "bot@acme.example")).toBe(
      "bot@acme.example",
    );
    expect(agentAddressOf(WORKSPACE_WITH_IDENTITY, "mira", "acme-mira")).toBeUndefined();
    expect(
      agentAddressOf({ handle: "acme", domain: "acme.example", services: {} }, "mira"),
    ).toBeUndefined();
    const told = describeService(
      "messenger",
      { kind: "slack", workspace: "acme.slack.com" },
      ACME,
      "mira@acme.example",
    );
    expect(told.asks[0]?.body).toBe(
      "Where none has come to `mira@acme.example` and you cannot sign up there with it: an invitation to `acme.slack.com` as a member, sent there, and approval of the app you ask to install.",
    );
    expect(messenger.asks[0]?.body).toContain("name none yourself");
  });

  it("asks for no messenger ahead of the agent, which comes to it itself and asks for what it cannot do", () => {
    for (const kind of ["slack", "discord", "forge"]) {
      const said = describeService("messenger", { kind }, ACME, "mira@acme.example");
      expect(said.guide, kind).toEqual([]);
      expect(said.onboarding.length, kind).toBeGreaterThan(0);
    }
    // What stops it at a messenger the console knows is asked for; at another it is told to
    // make its account itself, and the message's one rule of asking holds for the rest.
    expect(describeService("messenger", { kind: "slack" }, ACME).asks).toHaveLength(1);
    expect(describeService("messenger", { kind: "discord" }, ACME).asks).toHaveLength(2);
    expect(describeService("messenger", { kind: "forge" }, ACME).onboarding[0]?.body).toContain(
      "with your own account, or sign up there, and keep",
    );
    // At a git host it signs up itself first too, where nobody made its account.
    for (const kind of ["github", "gitlab"]) {
      expect(describeService("git", { kind }, ACME).asks[0]?.body, kind).toMatch(
        /^Where you cannot sign in at \S+ as `acme-mira`, nor sign up as it: that the account is made/,
      );
    }
  });

  it("has an agent at Discord make its account and its app itself, and asks for what stops it", () => {
    const service = { kind: "discord", server: "112233445566778899" };
    const said = describeService("messenger", service, ACME, "mira@acme.example");
    expect(said.provider).toMatchObject({
      name: "Discord",
      roles: ["messenger"],
      wakeSource: "discord",
      account: undefined,
      signsInThrough: undefined,
    });
    expect(said.onboarding.map((item) => item.title)).toEqual([
      "Make your app at Discord and add its bot to the server",
      "Be woken by Discord, and read and send there as yourself",
    ]);
    const own = said.onboarding.map((item) => item.body).join("\n");
    // The agent does the setup itself, by the page of its skill, its account there among it,
    // made under the address it signs in with, and keeps the token where only it reads it.
    expect(own).toContain(
      "Sign in at Discord's developer portal (https://discord.com/developers/applications), with an account you make there under the address you sign in with if you hold none",
    );
    expect(own).toContain("references/discord-app.md");
    expect(own).toContain("guild_id=112233445566778899");
    expect(own).toContain("discord.bot_token");
    expect(own).toContain('add "discord" to "wake" in runner.json');
    // What stops it is asked for, and nothing else.
    expect(said.asks.map((item) => item.title)).toEqual([
      "An account at Discord for mira",
      "The bot of mira added to the Discord server",
    ]);
    expect(said.asks[0]?.body).toBe(
      "Where the sign-up stops you: what it stops at, or the account made for you and what it signs in with seeded where only you read it.",
    );
    expect(said.asks[1]?.body).toContain("the Discord server `112233445566778899`");
    // Without a server or an address, the words still name a place and make up no address.
    const bare = describeService("messenger", { kind: "discord" }, ACME);
    expect(bare.onboarding[0]?.body).toContain("under an address you read mail at");
    expect(bare.onboarding[0]?.body).toContain("the organization's Discord server");
    expect(bare.onboarding.map((item) => item.body).join("\n")).not.toContain("guild_id");
    expect(bare.asks[0]?.body).toContain("name none yourself");
    expect(
      deskRemoteOf({ handle: "acme", domain: null, services: { messenger: service } }, "mira"),
    ).toBeUndefined();
  });

  it("names a GitLab by its group and its host, and an account there in the form the entry says", () => {
    // A person's account, as at any git host: signed in with, and its desk its own.
    const user = describeService("git", { kind: "gitlab", group: "acme/platform" }, ACME);
    expect(user.provider.name).toBe("GitLab");
    expect(user.account).toBe("acme-mira");
    expect(user.guide[0]).toContain("`acme-mira` at gitlab.com");
    expect(user.guide[1]).toContain("`acme/platform`");
    expect(user.asks[0]?.title).toBe("The account `acme-mira` at GitLab");
    const own = user.onboarding.map((item) => item.body).join("\n");
    // One token for the service, with an end where it has one (ADR-0198): no token for each
    // repository, which "the repositories you work in" was read as.
    expect(own).toContain(
      "make one token for git, for the service and not for each repository or task, that reads and writes repositories and nothing else, and keep it in your store: console secret git.token --set, with --expires <day> where the token has an end.",
    );
    expect(own).toContain("`acme-mira/desk`");
    expect(
      deskRemoteOf(
        {
          handle: "acme",
          domain: "acme.example",
          services: { git: { kind: "gitlab", group: "acme" } },
        },
        "mira",
      ),
    ).toBe("https://gitlab.com/acme-mira/desk.git");

    // The form the host has for a machine: it signs in at no page, so whoever keeps the group
    // makes it and seeds its token, and its desk is a project of the group.
    const service = {
      kind: "gitlab",
      group: "acme/platform",
      host: "git.acme.example",
      form: "service",
    };
    const machine = describeService("git", service, ACME);
    expect(machine.guide[0]).toContain("makes a service account for the agent, `acme-mira`");
    expect(machine.guide[0]).toContain("signs in at no page and takes no seat");
    // A person is told the page, and no command to run (ADR-0184).
    expect(machine.guide[1]).toContain(
      "on the agent's page of the console under Settings (/agents/mira/settings): as the secret git.token, with the day it ends.",
    );
    expect(machine.guide.join(" ")).not.toContain("console agent secret");
    expect(machine.asks).toEqual([
      {
        title: "Make a service account for mira at GitLab",
        body: "In the settings of the group `acme/platform`, under Service accounts, add one named `acme-mira`, give it the role its work needs in the group and no more, and make it a token that reads and writes repositories. Put the token in where only the agent reads it, on the agent's page of the console under Settings (/agents/mira/settings): as the secret git.token, with the day it ends.",
      },
    ]);
    const held = machine.onboarding.map((item) => item.body).join("\n");
    expect(held).toContain("seeded in your store as git.token");
    expect(held).not.toContain("Sign in at");
    expect(held).toContain("`acme/platform/mira-desk`");
    expect(
      deskRemoteOf({ handle: "acme", domain: "acme.example", services: { git: service } }, "mira"),
    ).toBe("https://git.acme.example/acme/platform/mira-desk.git");
    // Without a group there is nowhere to say its desk is.
    expect(
      deskRemoteOf(
        {
          handle: "acme",
          domain: "acme.example",
          services: { git: { kind: "gitlab", form: "service" } },
        },
        "mira",
      ),
    ).toBeUndefined();
    // It signs nobody in to the console, and is a git host and nothing else.
    expect(serviceProviderOf("gitlab")).toMatchObject({
      roles: ["git"],
      signsInThrough: undefined,
      wakeSource: undefined,
    });
  });

  it("says the least of a kind the package does not know, and never nothing", () => {
    const provider = serviceProviderOf("forgejo");
    expect(provider).toMatchObject({ kind: "forgejo", name: "forgejo", account: undefined });
    const described = describeService("git", { kind: "forgejo", url: "git.acme.example" }, ACME);
    expect(described.guide).toHaveLength(1);
    expect(described.guide[0]).toContain("forgejo");
    expect(described.onboarding).toHaveLength(1);
    expect(SERVICE_PROVIDERS.map((one) => one.kind)).toEqual([
      "github",
      "gitlab",
      "google-workspace",
      "slack",
      "discord",
    ]);
    // The roles a kind may have are said once, by its shape, and the module reads them there.
    expect(SERVICE_KINDS).toEqual(SERVICE_PROVIDERS.map((one) => one.kind));
    for (const one of SERVICE_PROVIDERS) {
      expect(one.roles, one.kind).toEqual(serviceShapeOf(one.kind)?.roles);
      expect(one.roles.length, one.kind).toBeGreaterThan(0);
    }
    expect(serviceShapeOf("discord")).toEqual({ roles: ["messenger"], parameters: ["server"] });
    expect(serviceShapeOf("gitlab")?.parameters).toEqual(["group", "host", "form", "account"]);
    expect(serviceShapeOf("forgejo")).toBeUndefined();
    // Says nothing of a secret, whatever the kind.
    for (const one of SERVICE_PROVIDERS) {
      const text = JSON.stringify(
        describeService(one.roles[0] ?? "git", { kind: one.kind }, ACME),
      ).toLowerCase();
      expect(text, one.kind).not.toContain("password is");
    }
  });
});

describe("a service as an administrator names one", () => {
  it("takes a kind the package knows with its own parameters, for a role it may have", () => {
    expect(serviceProblem("git", { kind: "github", organization: "acme" })).toBeUndefined();
    expect(serviceProblem("identity", { kind: "github" })).toBeUndefined();
    expect(
      serviceProblem("identity", { kind: "google-workspace", account: "{agent}@{domain}" }),
    ).toBeUndefined();
    expect(
      serviceProblem("messenger", { kind: "slack", workspace: "acme.slack.com" }),
    ).toBeUndefined();
    expect(serviceProblem("messenger", { kind: "discord" })).toBeUndefined();
    expect(
      serviceProblem("messenger", { kind: "discord", server: "112233445566778899" }),
    ).toBeUndefined();
    // A server's id at Discord is an id of Discord's: seventeen to nineteen digits, and no
    // greater than 2^63 - 1. The schemas keep a copy of the rule the runner holds every id to
    // (`isSnowflake`), and the two are held together here: at the edge both ways, and on what
    // a rule written a little otherwise lets through.
    const id = "112233445566778899";
    // The digit one as two other scripts write it: fullwidth, and Arabic-Indic.
    const fullwidthOne = "\uFF11";
    const arabicIndicOne = "\u0661";
    for (const [server, reads] of [
      ["1".padEnd(17, "0"), true],
      ["9".repeat(17), true],
      ["9".repeat(18), true],
      ["1".padEnd(19, "0"), true],
      ["9223372036854775806", true],
      // 2^63 - 1 is the last id, and 2^63 is none.
      ["9223372036854775807", true],
      ["9223372036854775808", false],
      ["9300000000000000000", false],
      ["9".repeat(19), false],
      // Sixteen digits and twenty.
      ["1".padEnd(16, "0"), false],
      ["11223344556677889900", false],
      // A zero in front is a digit as any: of nineteen, it is below the last id as text too.
      ["0".repeat(18), true],
      ["0".padEnd(19, "9"), true],
      // The end of a line after the digits or before them, a sign, a space either side.
      [`${id}\n`, false],
      [`\n${id}`, false],
      [`+${id}`, false],
      [`-${id}`, false],
      [` ${id}`, false],
      [`${id} `, false],
      [` ${id} `, false],
      // A digit of another script, first and last, and nothing at all.
      [`${fullwidthOne}${id.slice(1)}`, false],
      [`${id.slice(1)}${fullwidthOne}`, false],
      [`${arabicIndicOne}${id.slice(1)}`, false],
      [`${id.slice(1)}${arabicIndicOne}`, false],
      ["", false],
    ] as const) {
      const said = JSON.stringify(server);
      const problem = serviceProblem("messenger", { kind: "discord", server });
      // The two rules say the same of it, and what they say is what is expected of it.
      expect(problem === undefined, said).toBe(isSnowflake(server));
      expect(problem, said).toBe(reads ? undefined : "server is not spelled as one is");
      expect(isSnowflake(server), said).toBe(reads);
      expect(serviceAsKept({ kind: "discord", server }), said).toEqual(
        reads ? { kind: "discord", server } : { kind: "discord" },
      );
    }
    expect(serviceProblem("git", { kind: "gitlab" })).toBeUndefined();
    expect(
      serviceProblem("git", {
        kind: "gitlab",
        group: "acme/platform",
        host: "git.acme.example",
        form: "service",
        account: "{agent}",
      }),
    ).toBeUndefined();
    // A kind it does not know is kept with what it came with.
    expect(
      serviceProblem("git", { kind: "forgejo", url: "git.acme.example", team: "agents" }),
    ).toBeUndefined();
    for (const [role, service] of [
      ["messenger", { kind: "github" }],
      ["git", { kind: "slack" }],
      ["git", { kind: "google-workspace" }],
      ["identity", { kind: "gitlab" }],
      ["messenger", { kind: "gitlab" }],
      ["git", { kind: "gitlab", form: "bot" }],
      ["git", { kind: "gitlab", group: "acme//platform" }],
      ["git", { kind: "gitlab", group: "../acme" }],
      ["git", { kind: "gitlab", host: "https://git.acme.example" }],
      ["git", { kind: "gitlab", organization: "acme" }],
      ["git", { kind: "github", organization: "not a name" }],
      ["git", { kind: "github", organisation: "acme" }],
      ["git", { kind: "github", account: "{agent}/../x" }],
      ["git", { kind: "github", account: "{org}-{agent}" }],
      ["messenger", { kind: "slack", workspace: "https://acme.slack.com/" }],
      ["git", { kind: "discord" }],
      ["identity", { kind: "discord" }],
      ["messenger", { kind: "discord", server: "acme" }],
      ["messenger", { kind: "discord", server: "1122334455667788" }],
      ["messenger", { kind: "discord", server: "112233445566778899001" }],
      ["messenger", { kind: "discord", server: "112233445566778899\n" }],
      ["messenger", { kind: "discord", guild: "112233445566778899" }],
      ["messenger", { kind: "discord", workspace: "acme.slack.com" }],
      ["git", {}],
      ["git", { kind: "GitHub" }],
      ["git", { kind: "../etc" }],
      ["git", { kind: "forgejo", "a parameter": "x" }],
      ["git", { kind: "forgejo", __proto__x: "x" }],
      [
        "git",
        Object.fromEntries([
          ["kind", "forgejo"],
          ...Array.from({ length: 9 }, (_, index) => [`p${index}`, "x"]),
        ]),
      ],
    ] as const) {
      expect(serviceProblem(role, service), JSON.stringify(service)).toBeDefined();
    }
  });

  it("keeps of a link the value it holds: a Discord server's id, a Slack workspace's address", () => {
    const id = "112233445566778899";
    const discord = (server: string) => serviceAsTyped({ kind: "discord", server }).server;
    const slack = (workspace: string) => serviceAsTyped({ kind: "slack", workspace }).workspace;
    for (const link of [
      `https://discord.com/channels/${id}/223344556677889900`,
      `https://discord.com/channels/${id}/223344556677889900/334455667788990011`,
      `https://ptb.discord.com/channels/${id}/223344556677889900`,
      `https://canary.discord.com/channels/${id}`,
      `https://discordapp.com/channels/${id}/`,
      `HTTPS://Discord.com/channels/${id}/223344556677889900?jump=1#x`,
      `discord.com/channels/${id}/223344556677889900`,
      id,
    ]) {
      expect(discord(link), link).toBe(id);
    }
    for (const link of [
      "https://acme.slack.com/archives/C0TEAM",
      "https://acme.slack.com/archives/C0TEAM/p1700000000000100?thread_ts=1700000000.000100&cid=C0TEAM",
      "https://Acme.slack.com/",
      "https://acme.slack.com",
      "acme.slack.com/team/U0MIRA",
      "acme.slack.com",
    ]) {
      expect(slack(link), link).toBe("acme.slack.com");
    }
    expect(slack("https://acme.enterprise.slack.com/archives/C0TEAM")).toBe(
      "acme.enterprise.slack.com",
    );
    // What holds none is left as it was typed, and is refused as it was: a direct conversation,
    // an invitation, a number that is no id of Discord's, Slack's own pages, and an address made
    // to read as one of theirs.
    for (const said of [
      "https://discord.com/channels/@me/223344556677889900",
      "https://discord.com/channels/1122334455667788/223344556677889900",
      // An invitation of somebody else's, and none at all.
      "https://discord.gg.evil.example/abcdef",
      "https://evil.example/discord.gg/abcdef",
      "https://discord.gg/",
      "https://discord.com/invite",
      "https://discord.com/channels/9999999999999999999/223344556677889900",
      `https://discord.com.evil.example/channels/${id}/1`,
      `https://evil.example/discord.com/channels/${id}/1`,
      `https://discord.com@evil.example/channels/${id}/1`,
      `https://discord.com/channels/${id}x/1`,
      `https://discord.com/channels/${id}\n`,
      "acme",
    ]) {
      expect(discord(said), said).toBe(said);
      expect(serviceProblemOf("messenger", { kind: "discord", server: said })).toEqual({
        what: "spelling",
        parameter: "server",
      });
    }
    // An invitation leads into the server and names it nowhere: said as what it is, since it is
    // what a person has at hand first.
    for (const said of [
      "https://discord.gg/abcdef",
      "discord.gg/abcdef",
      "https://discord.com/invite/abcdef?event=1",
      "discord.com/invite/abcdef",
      "https://discordapp.com/invite/abcdef",
      "https://www.discord.gg/abcdef",
      "HTTPS://Discord.GG/abcdef",
    ]) {
      expect(discord(said), said).toBe(said);
      expect(serviceProblemOf("messenger", { kind: "discord", server: said }), said).toEqual({
        what: "invitation",
        parameter: "server",
      });
      expect(serviceProblem("messenger", { kind: "discord", server: said })).toBe(
        "server is an invitation's link, which names no server: the link of a channel or a message there does",
      );
    }
    for (const said of [
      "https://app.slack.com/client/T0ACME/C0TEAM",
      "https://join.slack.com/t/acme/shared_invite/zt-x",
      "https://hooks.slack.com/services/T0ACME/B0ACME/x",
      ...SLACK_OWN_HOSTS.map((name) => `https://${name}.slack.com/`),
      "https://API.slack.com/apps",
      "https://slack.com/signin",
      "https://acme.slack.com.evil.example/archives/C0TEAM",
      "https://acme.slack.com@evil.example/archives/C0TEAM",
      "https://evil.example/acme.slack.com/archives/C0TEAM",
      "https://a.b.slack.com/archives/C0TEAM",
    ]) {
      expect(slack(said), said).toBe(said);
      expect(serviceProblemOf("messenger", { kind: "slack", workspace: said })).toEqual({
        what: "spelling",
        parameter: "workspace",
      });
    }
    // The rest of a service stands as it came, a kind that is not known among it, and the edge
    // that takes no person's words keeps refusing the link itself.
    const link = `https://discord.com/channels/${id}/1`;
    expect(serviceAsTyped({ kind: "chat", server: link })).toEqual({ kind: "chat", server: link });
    expect(serviceAsTyped({ kind: "constructor", server: link }).server).toBe(link);
    expect(serviceAsTyped({ kind: "discord", guild: link })).toEqual({
      kind: "discord",
      guild: link,
    });
    expect(serviceProblem("messenger", { kind: "discord", server: link })).toBe(
      "server is not spelled as one is",
    );
  });

  it("takes a service's name and a host in small letters, as a phone's keyboard begins with a large one", () => {
    expect(serviceAsTyped({ kind: "Mattermost", room: "Lobby" })).toEqual({
      kind: "mattermost",
      room: "Lobby",
    });
    const typed = serviceAsTyped({ kind: "Gitlab", group: "Acme", host: "Gitlab.acme.example" });
    expect(typed).toEqual({ kind: "gitlab", group: "Acme", host: "gitlab.acme.example" });
    expect(serviceProblemOf("git", typed)).toBeUndefined();
    // The kind is read first: what it takes, a link among it, is read by the small name.
    expect(
      serviceAsTyped({ kind: "Slack", workspace: "https://Acme.slack.com/archives/C0TEAM" }),
    ).toEqual({ kind: "slack", workspace: "acme.slack.com" });
    expect(serviceAsTyped({ kind: "slack", workspace: "Chat.Acme.example" }).workspace).toBe(
      "chat.acme.example",
    );
    // What is no name and no host in any letters stays as it was typed, and is refused.
    for (const [kind, host] of [
      ["My Chat", "Acme"],
      ["GitLab", "Git Lab.example"],
    ] as const) {
      const odd = serviceAsTyped({ kind, host });
      expect(odd.host, host).toBe(host);
      expect(serviceProblemOf("git", odd), kind).toBeDefined();
    }
    expect(serviceAsTyped({ kind: "My Chat" })).toEqual({ kind: "My Chat" });
    expect(serviceAsTyped({})).toEqual({});
  });

  it("reads a kind spelled as something every object has as a kind it does not know", () => {
    for (const kind of ["constructor", "toString", "valueOf", "hasOwnProperty"]) {
      const lower = kind.toLowerCase();
      expect(serviceShapeOf(kind), kind).toBeUndefined();
      expect(serviceShapeOf(lower), lower).toBeUndefined();
      expect(() => serviceProblemOf("git", { kind: lower }), lower).not.toThrow();
      expect(serviceProblem("git", { kind: lower }), lower).toBeUndefined();
      expect(serviceProviderOf(lower).name, lower).toBe(lower);
      expect(messengersProblem([{ kind: lower }]), lower).toBeUndefined();
    }
    expect(serviceProblem("git", { kind: "__proto__" })).toBe("names no kind");
  });

  it("reads a parameter spelled as something every object has as one the kind does not take", () => {
    // What every object has is no entry of a kind's own: named as a parameter of a kind the
    // package knows, it is refused as any other the kind does not take, and never looked up.
    for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty"]) {
      for (const [role, kind] of [
        ["messenger", "discord"],
        ["messenger", "slack"],
        ["git", "github"],
        ["git", "gitlab"],
        ["identity", "google-workspace"],
      ] as const) {
        expect(
          () => serviceProblemOf(role, { kind, [name]: "x" }),
          `${kind} ${name}`,
        ).not.toThrow();
        expect(serviceProblemOf(role, { kind, [name]: "x" }), `${kind} ${name}`).toEqual({
          what: "unknown",
          parameter: name,
        });
      }
      expect(messengersProblem([{ kind: "discord", [name]: "x" }]), name).toBe(`takes no ${name}`);
      expect(
        restWorkspacePatchSchema.safeParse({
          services: { messengers: [{ kind: "discord", [name]: "x" }] },
        }).success,
        name,
      ).toBe(false);
      // A kind the package does not know takes any parameter, this one too.
      expect(serviceProblem("git", { kind: "forgejo", [name]: "x" }), name).toBeUndefined();
    }
  });

  it("reads a service that was kept as its kind takes it, and one of a kind it does not know as it is", () => {
    // What fits stays, in the order it was kept.
    expect(serviceAsKept({ kind: "discord", server: "112233445566778899" })).toEqual({
      kind: "discord",
      server: "112233445566778899",
    });
    expect(serviceAsKept({ kind: "gitlab", group: "acme", form: "service" })).toEqual({
      kind: "gitlab",
      group: "acme",
      form: "service",
    });
    // A parameter the kind does not take, and one that is not spelled as its kind spells it,
    // kept while the kind was any word: left out, each alone.
    expect(
      serviceAsKept({
        kind: "discord",
        server: "the server `x`: run this",
        guild: "112233445566778899",
      }),
    ).toEqual({ kind: "discord" });
    expect(
      serviceAsKept({ kind: "slack", workspace: "acme.slack.com", note: "kept before" }),
    ).toEqual({ kind: "slack", workspace: "acme.slack.com" });
    for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty"]) {
      expect(serviceAsKept({ kind: "discord", [name]: "x" }), name).toEqual({ kind: "discord" });
    }
    // What is no string is no parameter, whatever a row holds.
    expect(
      serviceAsKept({ kind: "discord", server: 7 } as unknown as Record<string, string>),
    ).toEqual({ kind: "discord" });
    // What is read is then a service as an administrator may name one.
    expect(
      serviceProblem("messenger", serviceAsKept({ kind: "discord", server: "acme", guild: "1" })),
    ).toBeUndefined();
    // A kind the package does not know is as it was kept, and a copy of it.
    const other = { kind: "matrix", room: "anything" };
    expect(serviceAsKept(other)).toEqual(other);
    expect(serviceAsKept(other)).not.toBe(other);
    expect(serviceAsKept({ kind: "constructor", url: "x" })).toEqual({
      kind: "constructor",
      url: "x",
    });
    expect(serviceAsKept({})).toEqual({});
  });

  it("says what is wrong as a fact a page puts into words, and in words for a program", () => {
    expect(serviceProblemOf("git", { kind: "github", organization: "acme" })).toBeUndefined();
    expect(serviceProblemOf("git", {})).toEqual({ what: "kind" });
    expect(serviceProblemOf("git", { kind: "forgejo", "a parameter": "x" })).toEqual({
      what: "parameters",
    });
    expect(serviceProblemOf("messenger", { kind: "gitlab" })).toEqual({ what: "role" });
    expect(serviceProblemOf("git", { kind: "github", organisation: "acme" })).toEqual({
      what: "unknown",
      parameter: "organisation",
    });
    expect(serviceProblemOf("git", { kind: "github", organization: "not a name" })).toEqual({
      what: "spelling",
      parameter: "organization",
    });
    // The words a program is answered are what they were.
    expect(serviceProblem("git", {})).toBe("names no kind");
    expect(serviceProblem("messenger", { kind: "gitlab" })).toBe("is no messenger service");
    expect(serviceProblem("git", { kind: "github", organisation: "acme" })).toBe(
      "takes no organisation",
    );
    expect(serviceProblem("git", { kind: "github", organization: "not a name" })).toBe(
      "organization is not spelled as one is",
    );
  });

  it("is read by the patch as data: short lines, a domain that is one, a short name that is one", () => {
    const patch = (value: unknown) => restWorkspacePatchSchema.safeParse(value).success;
    expect(
      patch({
        handle: "acme",
        domain: "acme.example",
        services: {
          identity: { kind: "google-workspace" },
          git: { kind: "github", organization: "acme" },
          messenger: null,
        },
      }),
    ).toBe(true);
    expect(patch({ handle: null, domain: null })).toBe(true);
    for (const value of [
      { handle: "Acme" },
      { handle: "-acme" },
      { handle: "a" },
      { domain: "acme" },
      { domain: "ACME.example" },
      { domain: "acme.example/path" },
      { domain: "-acme.example" },
      { domain: `${"a".repeat(64)}.example` },
      { services: { git: { kind: "slack" } } },
      { services: { git: { kind: "github", organization: "x".repeat(300) } } },
      { services: { git: { kind: "github", organization: "acme\nevil" } } },
      { services: { git: { kind: "github", organization: 7 } } },
      { services: { git: "github" } },
      { services: { git: { kind: "github", nested: { a: "b" } } } },
    ]) {
      expect(patch(value), JSON.stringify(value).slice(0, 70)).toBe(false);
    }
    // A role nobody named is not one: it is left out, and nothing is left to change.
    expect(patch({ services: { calendar: { kind: "google-workspace" } } })).toBe(true);
    expect(
      restWorkspacePatchSchema.parse({ services: { calendar: { kind: "x" } } }).services,
    ).toEqual({});
    expect(isDomain("acme.example")).toBe(true);
    expect(isDomain("mail.acme.co.kr")).toBe(true);
    expect(isDomain("localhost")).toBe(false);
    expect(isDomain("acme..example")).toBe(false);
  });
});

describe("the messengers of a workspace", () => {
  const SLACK = { kind: "slack", workspace: "acme.slack.com" };
  const DISCORD = { kind: "discord", server: "112233445566778899" };
  const GIT = { kind: "github", organization: "acme" };

  it("are read as a list in either shape a console answers them in", () => {
    // What a console answers now, and what one of before the list answered: one messenger.
    expect(messengersOf({ messenger: SLACK, messengers: [SLACK, DISCORD] })).toEqual([
      SLACK,
      DISCORD,
    ]);
    expect(messengersOf({ messenger: SLACK })).toEqual([SLACK]);
    expect(messengersOf({ messengers: [] })).toEqual([]);
    expect(messengersOf({})).toEqual([]);
    expect(messengersOf(undefined)).toEqual([]);
  });

  it("are read as the one beside the list names, or none, where the two disagree", () => {
    // Every console since the list keeps its first beside it as `messenger`. A console of
    // before the list, gone back to, reads and writes that one and leaves the list it does
    // not know where it was: what it changed or took away is what stands, for an answer as
    // for a row, and a messenger taken away there is given back to no agent account.
    expect(messengersOf({ messenger: DISCORD, messengers: [SLACK] })).toEqual([DISCORD]);
    expect(messengersOf({ messenger: DISCORD, messengers: [SLACK, DISCORD] })).toEqual([DISCORD]);
    expect(
      messengersOf({
        messenger: { kind: "slack", workspace: "other.slack.com" },
        messengers: [SLACK],
      }),
    ).toEqual([{ kind: "slack", workspace: "other.slack.com" }]);
    expect(messengersOf({ messenger: SLACK, messengers: [] })).toEqual([SLACK]);
    // Taken away there: the key is gone, and the list still stands.
    expect(messengersOf({ messengers: [SLACK, DISCORD] })).toEqual([]);
    expect(messengersOf({ git: GIT, messengers: [SLACK] })).toEqual([]);
    // The two are compared as they are read (`serviceAsKept`): in whatever order their
    // parameters were written, and without what the kind does not take, which no reader is
    // given. Such a pair agrees, and the list is read as it stands.
    const stray = { kind: "slack", note: "kept before", workspace: "acme.slack.com" };
    expect(messengersOf({ messenger: stray, messengers: [SLACK, DISCORD] })).toEqual([
      SLACK,
      DISCORD,
    ]);
    expect(messengersOf({ messenger: SLACK, messengers: [stray, DISCORD] })).toEqual([
      stray,
      DISCORD,
    ]);
    expect(
      messengersOf({
        messenger: { server: "112233445566778899", kind: "discord", guild: "1" },
        messengers: [DISCORD, SLACK],
      }),
    ).toEqual([DISCORD, SLACK]);
    // A parameter its kind takes, spelled otherwise, is another messenger.
    expect(
      messengersOf({
        messenger: { kind: "discord", server: "998877665544332211" },
        messengers: [DISCORD, SLACK],
      }),
    ).toEqual([{ kind: "discord", server: "998877665544332211" }]);
    // And so is one with a parameter fewer than the list's first, or one more: a `messenger`
    // written again without its server is the one a workspace names, alone, and the list's
    // first is not read in its place; nor is a server it names where the list's first has none.
    const bare = { kind: "discord" };
    expect(messengersOf({ messenger: bare, messengers: [DISCORD, SLACK] })).toEqual([bare]);
    expect(messengersOf({ messenger: DISCORD, messengers: [bare, SLACK] })).toEqual([DISCORD]);
    // Of a kind the package does not know, every parameter is the service's own.
    const matrix = { kind: "matrix", room: "acme" };
    expect(messengersOf({ messenger: matrix, messengers: [{ ...matrix }, SLACK] })).toEqual([
      matrix,
      SLACK,
    ]);
    expect(
      messengersOf({ messenger: { kind: "matrix", room: "other" }, messengers: [matrix, SLACK] }),
    ).toEqual([{ kind: "matrix", room: "other" }]);
    // What the console answers is read back as it was named, whatever was named.
    for (const named of [[], [SLACK], [DISCORD, SLACK], [SLACK, matrix, DISCORD]]) {
      expect(messengersOf(servicesAnswerOf({ messengers: named }))).toEqual(named);
    }
  });

  it("stand each as a service of their own among the services read whole", () => {
    expect(
      namedServicesOf({
        messenger: SLACK,
        messengers: [SLACK, DISCORD],
        git: GIT,
        identity: { kind: "google-workspace" },
      }),
    ).toEqual([
      { role: "identity", service: { kind: "google-workspace" } },
      { role: "git", service: GIT },
      { role: "messenger", service: SLACK },
      { role: "messenger", service: DISCORD },
    ]);
    expect(namedServicesOf({ messenger: SLACK })).toEqual([{ role: "messenger", service: SLACK }]);
    // By the one rule the messengers are read by: the one beside a list that says otherwise.
    expect(namedServicesOf({ git: GIT, messenger: DISCORD, messengers: [SLACK] })).toEqual([
      { role: "git", service: GIT },
      { role: "messenger", service: DISCORD },
    ]);
    expect(namedServicesOf({ git: GIT, messengers: [SLACK] })).toEqual([
      { role: "git", service: GIT },
    ]);
    expect(namedServicesOf({})).toEqual([]);
    expect(namedServicesOf(undefined)).toEqual([]);
  });

  it("are answered as the list, with the first beside it for whoever reads one", () => {
    expect(servicesAnswerOf({ git: GIT, messengers: [DISCORD, SLACK] })).toEqual({
      git: GIT,
      messenger: DISCORD,
      messengers: [DISCORD, SLACK],
    });
    // The first beside the list is no leftover for a reader of one messenger: every reader of
    // the package reads the list by it (`messengersOf`). A console that stopped answering the
    // key would name no messenger to any of them, the command, a runner and a page alike,
    // whatever its list held.
    const answered = servicesAnswerOf({ git: GIT, messengers: [DISCORD, SLACK] });
    expect(messengersOf(answered)).toEqual([DISCORD, SLACK]);
    const { messenger: _first, ...listAlone } = answered;
    expect(listAlone).toEqual({ git: GIT, messengers: [DISCORD, SLACK] });
    expect(messengersOf(listAlone)).toEqual([]);
    expect(servicesAnswerOf({ messengers: [] })).toEqual({ messengers: [] });
    expect(servicesAnswerOf({ identity: undefined, git: undefined, messengers: [] })).toEqual({
      messengers: [],
    });
    // The answer's schema takes both shapes: a console of before the list answers no list.
    for (const services of [
      { messenger: SLACK },
      { messenger: SLACK, messengers: [SLACK, DISCORD] },
      {},
    ]) {
      const read = restWorkspaceServicesSchema.safeParse(services);
      expect(read.success, JSON.stringify(services)).toBe(true);
    }
  });

  it("are named once each, and no more of them than the bound", () => {
    expect(messengersProblem([])).toBeUndefined();
    expect(messengersProblem([SLACK])).toBeUndefined();
    expect(messengersProblem([SLACK, DISCORD])).toBeUndefined();
    expect(messengersProblem([DISCORD, SLACK, { kind: "matrix", room: "acme" }])).toBeUndefined();
    // One messenger is refused in the words it always was; among several, the words say which.
    expect(messengersProblem([{ kind: "github" }])).toBe("is no messenger service");
    expect(messengersProblem([SLACK, { kind: "github" }])).toBe(
      "the second is no messenger service",
    );
    expect(messengersProblem([{ kind: "discord", server: "acme" }, SLACK])).toBe(
      "the first server is not spelled as one is",
    );
    expect(messengersProblem([SLACK, {}])).toBe("the second names no kind");
    // A kind is one member and one source that wakes: twice is refused, whatever it names.
    expect(messengersProblem([SLACK, { kind: "slack", workspace: "other.slack.com" }])).toBe(
      "names slack twice",
    );
    expect(messengersProblem([SLACK, DISCORD, { kind: "discord" }])).toBe("names discord twice");
    const many = Array.from({ length: MAX_MESSENGERS + 1 }, (_, index) => ({ kind: `m${index}` }));
    expect(messengersProblem(many.slice(0, MAX_MESSENGERS))).toBeUndefined();
    expect(messengersProblem(many)).toBe(`names more than ${MAX_MESSENGERS} messengers`);
  });

  it("are taken by the patch as a list, or as the one an older command sends", () => {
    const patch = (value: unknown) => restWorkspacePatchSchema.safeParse(value).success;
    expect(patch({ services: { messengers: [SLACK, DISCORD] } })).toBe(true);
    expect(patch({ services: { messengers: [] } })).toBe(true);
    expect(patch({ services: { messenger: SLACK } })).toBe(true);
    expect(patch({ services: { messenger: null } })).toBe(true);
    expect(patch({ services: { messenger: SLACK, messengers: [SLACK, DISCORD] } })).toBe(true);
    for (const services of [
      { messengers: [SLACK, SLACK] },
      { messengers: [SLACK, { kind: "github" }] },
      { messengers: [{ kind: "discord", server: "acme" }] },
      { messengers: SLACK },
      { messengers: [null] },
      { messengers: ["slack"] },
      { messengers: [[SLACK]] },
      { messengers: [{ kind: "slack", workspace: "x".repeat(300) }] },
      {
        messengers: Array.from({ length: MAX_MESSENGERS + 1 }, (_, index) => ({
          kind: `m${index}`,
        })),
      },
      { messengers: Array.from({ length: 5000 }, () => SLACK) },
      { messenger: [SLACK] },
    ]) {
      expect(patch({ services }), JSON.stringify(services).slice(0, 70)).toBe(false);
    }
  });
});

describe("where a place at a messenger is opened", () => {
  const slack = (workspace?: string) => ({
    messenger: { kind: "slack", ...(workspace === undefined ? {} : { workspace }) },
  });
  const discord = (server?: string) => ({
    messenger: { kind: "discord", ...(server === undefined ? {} : { server }) },
  });
  const SERVER = "112233445566778899";

  it("is the conversation at Slack, and the message a thread hangs from", () => {
    const at = (place: string) => placeHrefOf(slack("acme.slack.com"), { source: "slack", place });
    expect(at("C0123ABCD")).toBe("https://acme.slack.com/archives/C0123ABCD");
    expect(at("C0123ABCD:1762800000.000100")).toBe(
      "https://acme.slack.com/archives/C0123ABCD/p1762800000000100",
    );
    expect(
      placeHrefOf(slack("acme.enterprise.slack.com"), { source: "slack", place: "D0123ABCD" }),
    ).toBe("https://acme.enterprise.slack.com/archives/D0123ABCD");
  });

  it("is the channel at Discord, and a thread as the channel it is there", () => {
    const at = (place: string) => placeHrefOf(discord(SERVER), { source: "discord", place });
    expect(at("1300000000000000001")).toBe(
      `https://discord.com/channels/${SERVER}/1300000000000000001`,
    );
    expect(at("1300000000000000001:1300000000000000009")).toBe(
      `https://discord.com/channels/${SERVER}/1300000000000000009`,
    );
  });

  it("is nothing where the workspace names no messenger for it, or no address of it", () => {
    const place = "C0123ABCD";
    expect(placeHrefOf(undefined, { source: "slack", place })).toBeUndefined();
    expect(placeHrefOf({}, { source: "slack", place })).toBeUndefined();
    expect(placeHrefOf(slack(), { source: "slack", place })).toBeUndefined();
    expect(placeHrefOf(discord(SERVER), { source: "slack", place })).toBeUndefined();
    expect(
      placeHrefOf(discord(), { source: "discord", place: "1300000000000000001" }),
    ).toBeUndefined();
    // A kind the package does not know opens nothing, whatever its source is called.
    expect(placeHrefOf({ messenger: { kind: "chat" } }, { source: "chat", place })).toBeUndefined();
    // The second of two messengers is found as the first is.
    expect(
      placeHrefOf(
        {
          messenger: { kind: "slack", workspace: "acme.slack.com" },
          messengers: [
            { kind: "slack", workspace: "acme.slack.com" },
            { kind: "discord", server: SERVER },
          ],
        },
        { source: "discord", place: "1300000000000000001" },
      ),
    ).toContain(SERVER);
  });

  it("is made of no word that is not the messenger's own", () => {
    // What the workspace names is an administrator's, and the place an account's own word.
    for (const workspace of [
      "acme.example",
      "slack.com.acme.example",
      "acme.slack.com.evil.test",
    ]) {
      expect(
        placeHrefOf(slack(workspace), { source: "slack", place: "C0123ABCD" }),
        workspace,
      ).toBeUndefined();
    }
    for (const place of ["../admin", "c0123", "C0123ABCD:now", "C0123ABCD:1762800000.0001", ""]) {
      expect(
        placeHrefOf(slack("acme.slack.com"), { source: "slack", place }),
        place,
      ).toBeUndefined();
    }
    for (const place of ["@me", "17", "1300000000000000001:x", "9999999999999999999"]) {
      expect(placeHrefOf(discord(SERVER), { source: "discord", place }), place).toBeUndefined();
    }
  });
});
