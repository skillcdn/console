import { describe, expect, it } from "vitest";
import { isDomain, restWorkspacePatchSchema, serviceProblem, serviceProblemOf } from "./schemas.js";
import {
  agentAddressOf,
  agentLoginOf,
  describeService,
  deskRemoteOf,
  fillTemplate,
  SERVICE_PROVIDERS,
  serviceAccountOf,
  serviceNamesOf,
  serviceProviderOf,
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
    for (const kind of ["github", "gitlab", "google-workspace", "slack", "forge"]) {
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
    expect(messenger.guide[0]).toContain("`acme.slack.com`");
    expect(messenger.asks[0]?.title).toBe("An invitation for mira to the messenger");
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
    expect(told.guide[0]).toBe(
      "An invitation to `acme.slack.com` as a member, sent to `mira@acme.example`, the address the agent signs in with: it is a member there as a person is, called by its name.",
    );
    expect(messenger.guide[0]).toBe(
      "An invitation to `acme.slack.com` as a member, sent to an address the agent reads: it is a member there as a person is, called by its name.",
    );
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
    ]);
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
