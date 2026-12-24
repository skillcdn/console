import { agentHref } from "./router.js";
import {
  isDiscordId,
  type RestWorkspace,
  type RestWorkspaceService,
  type RestWorkspaceServices,
  serviceAsKept,
  serviceShapeOf,
} from "./schemas.js";
import { type ProviderKey, SERVICE_ROLES, type ServiceRole } from "./vocabulary.js";

// The services a workspace's agents work with (ADR-0089), and what each kind of service says of
// itself: a provider module in the package, as a product is a driver. The console prescribes no
// service; a kind names how an account there is called, what has to be there before the agent
// starts, what the agent does there when it starts, and what it asks for where it cannot. Who
// makes an account at a service, a person or an agent that keeps the organization's accounts,
// is the organization's to say, and a service's terms are the organization's to read: a module
// says neither (ADR-0094). A kind the package does not know is still named, with steps that say
// the least. A workspace names one service to sign in through, one git host, and its messengers
// as a list (ADR-0324): whoever reads the services reads them through `namedServicesOf` and
// `messengersOf`, and whatever differs from one kind to the next is said by the kind's module
// here, so that a kind more is a module more and a branch nowhere.

/** The three short names a name elsewhere is put together from. */
export interface ServiceNames {
  /** The workspace's handle (`acme`), where it has one. */
  readonly workspace: string | null;
  /** The agent account's handle (`mira`). */
  readonly agent: string;
  /** The workspace's mail and web domain (`acme.example`), where it has one. */
  readonly domain: string | null;
}

/** Something to do at a service, said in a line with what it takes. */
export interface ServiceItem {
  readonly title: string;
  readonly body: string;
}

export interface ServiceContext {
  readonly role: ServiceRole;
  readonly service: RestWorkspaceService;
  readonly names: ServiceNames;
  /** What the agent's account is called at the service, where a name is put together for it. */
  readonly account: string | undefined;
  /**
   * The agent's own address: the one it signs in to the console with, where it signs in with an
   * address. Nothing where it signs in with a login that is none: an address is then asked for,
   * and never made up from the names.
   */
  readonly address?: string | undefined;
}

/** What one kind of service says of itself. */
export interface ServiceProvider {
  readonly kind: string;
  /** What people call it. */
  readonly name: string;
  /** The roles it may be named for: the ones its shape among the schemas names (`serviceShapeOf`). */
  readonly roles: readonly ServiceRole[];
  /** The template an account's name there is put together from, where the entry says no other. */
  readonly account: string | undefined;
  /** The provider the deployment signs people in through, where the service is one that signs in. */
  readonly signsInThrough: ProviderKey | undefined;
  /** The wake source its events reach an agent through, for a messenger that has one. */
  readonly wakeSource: string | undefined;
  /** What has to be there at the service before the agent starts, in order: what, never who. */
  guide(context: ServiceContext): readonly string[];
  /** What the agent itself does at the service when it starts: items of its onboarding. */
  onboarding(context: ServiceContext): readonly ServiceItem[];
  /** What the agent asks for where it cannot do it itself, with the exact values and what to hand back. */
  asks(context: ServiceContext): readonly ServiceItem[];
  /** Where the agent's desk is cloned from, for a git host that says; nothing for any other. */
  deskRemote(context: ServiceContext): string | undefined;
  /**
   * Where a conversation of a messenger, or a thread of one, is opened in a browser, by the ids
   * its wake source names it by; nothing where the entry does not say enough, or where an id is
   * none of the messenger's: the ids are an account's own word.
   */
  placeHref?(
    service: RestWorkspaceService,
    conversation: string,
    thread: string | undefined,
  ): string | undefined;
}

/** A kind's module as it is written: everything but its roles, which its shape among the schemas names. */
type ServiceModule = Omit<ServiceProvider, "roles">;

const PLACE = /\{(workspace|agent|domain)\}/g;

/**
 * A name put together from a template: `{workspace}`, `{agent}` and `{domain}` filled in.
 * Nothing where the template has a place the workspace has no name for: a name is never made of
 * half of what it is made of.
 */
export function fillTemplate(template: string, names: ServiceNames): string | undefined {
  let missing = false;
  const filled = template.replaceAll(PLACE, (_, place: "workspace" | "agent" | "domain") => {
    const value = names[place];
    if (value === null || value.length === 0) {
      missing = true;
      return "";
    }
    return value;
  });
  return missing ? undefined : filled;
}

const called = (account: string | undefined, otherwise: string): string =>
  account === undefined ? otherwise : `\`${account}\``;

/**
 * What a desk's item says last: the desk's git is handed the token by the setup's own helper, so
 * that the agent sets none up and no copy is kept by the machine; and the organization's pack
 * may hold the skill for setting a desk up.
 */
const DESK_BY_THE_PACK =
  "The desk's git takes git.token from your store by itself, so nothing is typed and no helper of the machine keeps a copy. Where the organization's pack has a skill for setting a desk up, go by it: console skills --search \"desk setup\" --limit 5.";

/** What a service the account signs in to the console through says last: the sign-in is needed once, at the setup. */
const SIGN_IN_AT_HAND =
  "What it signs in with, its password and its second step, at hand when its machine is set up: the setup signs in with it once, in the machine's browser.";

/**
 * What a git host the account signs in to the console through says of its login: a login there
 * goes to whoever registers it, and the console asks the host which account the login is when
 * the agent account is added (ADR-0126), so the account is the organization's by then. A
 * Workspace makes its own addresses, and says no such thing.
 */
export const HELD_BEFORE_ADDED =
  "It has to be the organization's own there already, from before the agent account was added here: that is when the console asks the host which account the login is, and a login nobody holds is whoever registers it first. Where nobody holds it yet, register it before anything else.";

const github: ServiceModule = {
  kind: "github",
  name: "GitHub",
  account: "{workspace}-{agent}",
  signsInThrough: "gh",
  wakeSource: undefined,
  guide: ({ role, service, account }) => [
    `The account ${called(account, "of the agent")} at GitHub, with the agent's own mailbox where it has one.`,
    ...(role === "identity" ? [HELD_BEFORE_ADDED] : []),
    ...(service.organization === undefined
      ? []
      : [
          `Its invitation to the organization \`${service.organization}\`, with the rights its work needs and no more.`,
        ]),
    ...(role === "identity" ? [SIGN_IN_AT_HAND] : []),
  ],
  onboarding: ({ role, service, account }) =>
    role !== "git"
      ? []
      : [
          {
            title: "Sign in at the git host and keep what you sign in with",
            body: `Sign in at GitHub as ${called(account, "your account")}${service.organization === undefined ? "" : `, accept the invitation to \`${service.organization}\``}, make one token for git, for the service and not for each repository or task, that reads and writes repositories and nothing else, and keep it in your store: console secret git.token --set, with --expires <day> where the token has an end.`,
          },
          {
            title: "Make your desk there and push it",
            body: `Make the repository \`${account ?? "<your account>"}/desk\`, private, and push the desk to it. ${DESK_BY_THE_PACK}`,
          },
        ],
  asks: ({ service, account }) => [
    {
      title: `The account ${called(account, "of the agent")} at GitHub`,
      body: `Where you cannot sign in at GitHub as ${called(account, "your account")}: that the account is made${service.organization === undefined ? "" : `, invited to \`${service.organization}\``}, and what it signs in with seeded where only you read it.`,
    },
  ],
  deskRemote: ({ role, account }) =>
    role !== "git" || account === undefined ? undefined : `https://github.com/${account}/desk.git`,
};

/** Where a GitLab is: the host an entry names, for one an organization runs itself; gitlab.com otherwise. */
const gitlabHost = (service: RestWorkspaceService): string => service.host ?? "gitlab.com";

/**
 * GitLab, as a git host. An account there has one of two forms: a person's, which the agent
 * signs in with at a page, as at GitHub; or a service account, the form the host has
 * for a machine, which signs in at no page and holds a token alone, made and seeded by whoever
 * keeps the group. The second has no namespace of its own to keep a desk in: its desk is a
 * project of the group.
 */
const gitlab: ServiceModule = {
  kind: "gitlab",
  name: "GitLab",
  account: "{workspace}-{agent}",
  signsInThrough: undefined,
  wakeSource: undefined,
  guide: ({ service, names, account }) =>
    service.form === "service"
      ? [
          `An owner of ${service.group === undefined ? "the group" : `the group \`${service.group}\``} at ${gitlabHost(service)} makes a service account for the agent, ${called(account, "under its name")}: the form of account the host has for a machine, which signs in at no page and takes no seat.`,
          `They give it the role its work needs in the group and no more, make it a token that reads and writes repositories and nothing else, and put the token in where only the agent reads it, on the agent's page of the console under Settings (${agentHref(names.agent, "settings")}): as the secret git.token, with the day it ends.`,
        ]
      : [
          `The account ${called(account, "of the agent")} at ${gitlabHost(service)}, made if it is not there yet, with the agent's own mailbox where it has one.`,
          ...(service.group === undefined
            ? []
            : [
                `Its invitation to the group \`${service.group}\`, with the role its work needs and no more.`,
              ]),
        ],
  onboarding: ({ role, service, names, account }) => {
    if (role !== "git") {
      return [];
    }
    if (service.form === "service") {
      return [
        {
          title: "Find what you hold at the git host",
          body: `Your account at GitLab is a service account${account === undefined ? "" : `, \`${account}\``}: it signs in at no page, and what it holds is the token whoever made it seeded in your store as git.token, with the day it ends. Check that it is there (console secrets), and ask for another a month before that day.`,
        },
        {
          title: "Make your desk there and push it",
          body: `Your desk is ${service.group === undefined ? "a project of the group, which whoever made your account names" : `the project \`${service.group}/${names.agent}-desk\``}, private: push the desk to it. Where your role in the group does not let you make the project, ask whoever made your account to. ${DESK_BY_THE_PACK}`,
        },
      ];
    }
    return [
      {
        title: "Sign in at the git host and keep what you sign in with",
        body: `Sign in at ${gitlabHost(service)} as ${called(account, "your account")}${service.group === undefined ? "" : `, accept the invitation to \`${service.group}\``}, make one token for git, for the service and not for each repository or task, that reads and writes repositories and nothing else, and keep it in your store: console secret git.token --set, with --expires <day> where the token has an end.`,
      },
      {
        title: "Make your desk there and push it",
        body: `Make the project \`${account ?? "<your account>"}/desk\`, private, and push the desk to it. ${DESK_BY_THE_PACK}`,
      },
    ];
  },
  asks: ({ service, names, account }) =>
    service.form === "service"
      ? [
          {
            title: `Make a service account for ${names.agent} at GitLab`,
            body: `In the settings of ${service.group === undefined ? "the group" : `the group \`${service.group}\``}, under Service accounts, add one${account === undefined ? "" : ` named \`${account}\``}, give it the role its work needs in the group and no more, and make it a token that reads and writes repositories. Put the token in where only the agent reads it, on the agent's page of the console under Settings (${agentHref(names.agent, "settings")}): as the secret git.token, with the day it ends.`,
          },
        ]
      : [
          {
            title: `The account ${called(account, "of the agent")} at GitLab`,
            body: `Where you cannot sign in at ${gitlabHost(service)} as ${called(account, "your account")}: that the account is made${service.group === undefined ? "" : `, invited to \`${service.group}\``}, and what it signs in with seeded where only you read it.`,
          },
        ],
  deskRemote: ({ role, service, names, account }) => {
    if (role !== "git") {
      return undefined;
    }
    if (service.form === "service") {
      return service.group === undefined
        ? undefined
        : `https://${gitlabHost(service)}/${service.group}/${names.agent}-desk.git`;
    }
    return account === undefined ? undefined : `https://${gitlabHost(service)}/${account}/desk.git`;
  },
};

const googleWorkspace: ServiceModule = {
  kind: "google-workspace",
  name: "Google Workspace",
  account: "{agent}@{domain}",
  signsInThrough: "google",
  wakeSource: undefined,
  guide: ({ account }) => [
    `The user ${called(account, "of the agent")} in the Workspace, with a mailbox, made if it is not there yet: the agent signs in to the console with it, and it is its address everywhere else.`,
    SIGN_IN_AT_HAND,
  ],
  onboarding: ({ account }) => [
    {
      title: "Make the account your own",
      body: `Sign in as ${called(account, "your account")}, change the first password and keep the new one in your store (console secret mail.password --set), and turn on a second step you can answer yourself.`,
    },
  ],
  asks: () => [],
  deskRemote: () => undefined,
};

/** The address of a workspace at Slack's own domain, where its conversations have addresses. */
const SLACK_ADDRESS = /^[a-z0-9-]+(?:\.enterprise)?\.slack\.com$/;
/** A conversation's id at Slack, and the moment that names a message there. */
const SLACK_ID = /^[CGD][A-Z0-9]{2,}$/;
const SLACK_MOMENT = /^[0-9]{10}\.[0-9]{6}$/;

/** The Slack workspace an entry names, as a line says it. */
const slackPlace = (service: RestWorkspaceService): string =>
  service.workspace === undefined ? "the Slack workspace" : `\`${service.workspace}\``;

const slack: ServiceModule = {
  kind: "slack",
  name: "Slack",
  account: undefined,
  signsInThrough: undefined,
  wakeSource: "slack",
  guide: ({ service, address }) => [
    `An invitation to ${slackPlace(service)} as a member, sent to ${address === undefined ? "an address the agent reads" : `\`${address}\`, the address the agent signs in with`}: it is a member there as a person is, called by its name.`,
  ],
  onboarding: ({ service, address }) => [
    {
      title: "Join Slack and set your profile",
      body: `Accept the invitation to ${slackPlace(service)} ${address === undefined ? "where one has reached you" : `that came to \`${address}\`, the address you sign in with`}, and set your name, your title and your picture as any member does (console agent <handle> --avatar <file> writes the file). Set your working hours there too, to every day from 12:00 AM to midnight, under Availability in your preferences, in the browser: outside them the messenger pauses your notifications and shows you as paused.`,
    },
    {
      title: "Read at Slack, send there as yourself, and be woken by it",
      body: `Add the messenger's own MCP server to your product, to read there. Make an app of your own from the manifest your skill carries, which wakes you and is what you send with: keep its app-level token in your store as slack.app_token and your member's own as slack.user_token, and add "slack" to "wake" in runner.json. The runner takes the change by itself once your turn is over: console agent <handle> then says the source is connected. Send a message with console agent say, your words on its standard input, and a file, a picture or a reaction with your member's token as the skill says; never through the MCP server, which puts a line that names your product under what it sends.`,
    },
  ],
  asks: ({ service, names, address }) => [
    {
      title: `An invitation for ${names.agent} to Slack`,
      body:
        address === undefined
          ? `Where you hold none: ask which address an invitation to ${slackPlace(service)} is to be sent to, and name none yourself, since an address put together from your names is nobody's. Then an invitation there as a member, and the approval of the app you ask to install for yourself.`
          : `Where none has come to \`${address}\`, the address you sign in with: an invitation to ${slackPlace(service)} as a member, sent there, and the approval of the app you ask to install for yourself.`,
    },
  ],
  deskRemote: () => undefined,
  placeHref: ({ workspace }, conversation, thread) => {
    if (workspace === undefined || !SLACK_ADDRESS.test(workspace) || !SLACK_ID.test(conversation)) {
      return undefined;
    }
    const at = `https://${workspace}/archives/${conversation}`;
    if (thread === undefined) {
      return at;
    }
    // A message's address there is its moment with no point in it.
    return SLACK_MOMENT.test(thread) ? `${at}/p${thread.replace(".", "")}` : undefined;
  },
};

/** The Discord server an entry names, as a line says it. */
const discordPlace = (service: RestWorkspaceService): string =>
  service.server === undefined
    ? "the organization's Discord server"
    : `the Discord server \`${service.server}\``;

/** Where an application is made at Discord. */
const DISCORD_PORTAL = "https://discord.com/developers/applications";

/**
 * Discord, as a messenger. An agent account is there as the bot of an application of its own,
 * which the agent makes itself, signed in at the developer portal with an account of its own:
 * that account is what has to be there, and the rest is the agent's.
 */
const discord: ServiceModule = {
  kind: "discord",
  name: "Discord",
  account: undefined,
  signsInThrough: undefined,
  wakeSource: "discord",
  guide: ({ service, address }) => [
    `An account at Discord for the agent to sign in with, made if it is not there yet, under ${address === undefined ? "an address the agent reads" : `\`${address}\`, the address the agent signs in with`}: with it the agent makes an application of its own at Discord's developer portal, whose bot is what it is in ${discordPlace(service)}, called by its name.`,
  ],
  onboarding: ({ service }) => [
    {
      title: "Make your app at Discord and add its bot to the server",
      body: `Sign in at Discord's developer portal (${DISCORD_PORTAL}) in your browser and make an application of your own, as the page of your skill says (running-an-agent, references/discord-app.md): its bot, under your name and your picture, is what you are in ${discordPlace(service)}. Add it there by the link that page has you put together${service.server === undefined ? "" : `, with guild_id=${service.server}`}.`,
    },
    {
      title: "Be woken by Discord, and read and send there as yourself",
      body: 'Keep the bot\'s token in your store as discord.bot_token, never in a file or a message, and add "discord" to "wake" in runner.json, which the runner takes by itself once your turn is over: console agent <handle> then says the source is connected. Read there with console agent messages and send with console agent say, your words on its standard input.',
    },
  ],
  asks: ({ service, names, address }) => [
    {
      title: `An account at Discord for ${names.agent}`,
      body:
        address === undefined
          ? "Where you hold none: ask which address an account at Discord is to be made under, and name none yourself, since an address put together from your names is nobody's. Then the account, and what it signs in with seeded where only you read it."
          : `Where you cannot sign in at Discord: that the account is made under \`${address}\`, the address you sign in with, and what it signs in with seeded where only you read it.`,
    },
    {
      title: `The bot of ${names.agent} added to the Discord server`,
      body: `Where your account at Discord may not add an app to ${discordPlace(service)}: Manage Server there for the adding, or the link you put together opened by one of your application's team who holds it.`,
    },
  ],
  deskRemote: () => undefined,
  // A thread is a channel there, with an address of its own under the server.
  placeHref: ({ server }, conversation, thread) => {
    const place = thread ?? conversation;
    return server !== undefined && isDiscordId(server) && isDiscordId(place)
      ? `https://discord.com/channels/${server}/${place}`
      : undefined;
  },
};

/** A module with the roles its kind may be named for, as its shape among the schemas names them. */
const withRoles = (module: ServiceModule): ServiceProvider => ({
  ...module,
  roles: serviceShapeOf(module.kind)?.roles ?? [],
});

/** The kinds the package knows. */
export const SERVICE_PROVIDERS: readonly ServiceProvider[] = [
  github,
  gitlab,
  googleWorkspace,
  slack,
  discord,
].map(withRoles);

/** What a kind the package does not know says: the least, in words that fit any service. */
function generic(kind: string): ServiceProvider {
  return {
    kind,
    name: kind,
    roles: SERVICE_ROLES,
    account: undefined,
    signsInThrough: undefined,
    wakeSource: undefined,
    guide: () => [
      `An account of the agent's own at ${kind}, made if it is not there yet, and what it signs in with at hand when its machine is set up.`,
    ],
    onboarding: () => [
      {
        title: `Sign in at ${kind}`,
        body: `Sign in at ${kind} with your own account and keep what you sign in with in your store.`,
      },
    ],
    asks: () => [],
    deskRemote: () => undefined,
  };
}

/** The module of a kind: the package's own, or the generic one for a kind it does not know. */
export function serviceProviderOf(kind: string): ServiceProvider {
  return SERVICE_PROVIDERS.find((provider) => provider.kind === kind) ?? generic(kind);
}

/**
 * Whether two services read the same: the same kind and the same parameters, in whatever order
 * they were written. The two are compared as the console keeps them (`serviceAsKept`), without
 * what the kind does not take: the console leaves that out as it answers.
 */
function readsTheSame(
  a: RestWorkspaceService | undefined,
  b: RestWorkspaceService | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  const one = serviceAsKept(a);
  const other = serviceAsKept(b);
  const names = Object.keys(one);
  return (
    names.length === Object.keys(other).length && names.every((name) => other[name] === one[name])
  );
}

/**
 * The messengers a workspace names (ADR-0324), in the order an administrator named them, as a
 * console answers them and as a row holds them: the one rule both are read by.
 *
 * A console of before the list names one `messenger`, which is the list of that one. Every
 * console since writes and answers the list with its first beside it as `messenger`, so where
 * the two are there and the first reads as the one beside it, the list is what is read. Where
 * they differ, or a list stands with no `messenger` beside it, a console of before the list,
 * gone back to, wrote onto the row since: it reads and writes the one and leaves a list it does
 * not know where it was. The one `messenger` names is then what is read, or none where it
 * names none. Read the other way, a messenger an administrator took away there came back to
 * every agent account with nobody seeing it; read this way, a second messenger is missing on
 * the Settings page, where it is named again.
 */
export function messengersOf(
  services: RestWorkspaceServices | undefined,
): readonly RestWorkspaceService[] {
  const messenger = services?.messenger;
  const messengers = services?.messengers;
  if (messengers !== undefined && readsTheSame(messenger, messengers[0])) {
    return messengers;
  }
  return messenger === undefined ? [] : [messenger];
}

/**
 * Where a place an account listens at is opened in a browser, by the messenger its source is of
 * among those the workspace names; nothing where the workspace names none for it, or not enough.
 */
export function placeHrefOf(
  services: RestWorkspaceServices | undefined,
  listen: { readonly source: string; readonly place: string },
): string | undefined {
  for (const service of messengersOf(services)) {
    const provider = serviceProviderOf(service.kind ?? "");
    if (provider.wakeSource === listen.source) {
      const [conversation = "", thread] = listen.place.split(":");
      return provider.placeHref?.(service, conversation, thread);
    }
  }
  return undefined;
}

/** A service a workspace names, with what it is to the workspace's agents. */
export interface NamedService {
  readonly role: ServiceRole;
  readonly service: RestWorkspaceService;
}

/**
 * Every service a workspace names with what it is to its agents, in the order of the roles and
 * the messengers in their own: the one way the services are read whole, so that nobody reads a
 * role that is a list as if it named one.
 */
export function namedServicesOf(
  services: RestWorkspaceServices | undefined,
): readonly NamedService[] {
  return SERVICE_ROLES.flatMap((role): NamedService[] => {
    if (role === "messenger") {
      return messengersOf(services).map((service) => ({ role, service }));
    }
    const service = services?.[role];
    return service === undefined ? [] : [{ role, service }];
  });
}

/**
 * The services of a workspace as the console answers them: the one it signs in through, its git
 * host and its messengers, with the first of them as `messenger`. The first is always answered
 * beside the list, and not only for whoever reads one: `messengersOf` reads a list alone as
 * none, so an answer without it names no messenger to every reader of this package.
 */
export function servicesAnswerOf(named: {
  readonly identity?: RestWorkspaceService | undefined;
  readonly git?: RestWorkspaceService | undefined;
  readonly messengers: readonly RestWorkspaceService[];
}): RestWorkspaceServices {
  const [first] = named.messengers;
  return {
    ...(named.identity === undefined ? {} : { identity: named.identity }),
    ...(named.git === undefined ? {} : { git: named.git }),
    ...(first === undefined ? {} : { messenger: first }),
    messengers: [...named.messengers],
  };
}

/** The names a workspace gives a name's template, for one agent account. */
export function serviceNamesOf(
  workspace: Pick<RestWorkspace, "handle" | "domain">,
  agent: string,
): ServiceNames {
  return { workspace: workspace.handle ?? null, agent, domain: workspace.domain ?? null };
}

/**
 * What an agent account is called at a service: the entry's own template where it names one,
 * else its kind's; nothing where neither says, or a place has no name yet.
 */
export function serviceAccountOf(
  service: RestWorkspaceService,
  names: ServiceNames,
): string | undefined {
  const template = service.account ?? serviceProviderOf(service.kind ?? "").account;
  return template === undefined ? undefined : fillTemplate(template, names);
}

/** A service of the workspace with everything its module says of it for one agent account. */
export function describeService(
  role: ServiceRole,
  service: RestWorkspaceService,
  names: ServiceNames,
  /** The agent's own address, where it signs in to the console with one. */
  address?: string,
): {
  readonly provider: ServiceProvider;
  readonly account: string | undefined;
  readonly guide: readonly string[];
  readonly onboarding: readonly ServiceItem[];
  readonly asks: readonly ServiceItem[];
} {
  const provider = serviceProviderOf(service.kind ?? "");
  const account = serviceAccountOf(service, names);
  const context: ServiceContext = { role, service, names, account, address };
  return {
    provider,
    account,
    guide: provider.guide(context),
    onboarding: provider.onboarding(context),
    asks: provider.asks(context),
  };
}

/**
 * The agent account's own address (ADR-0094): the login it signs in to the console with, where
 * that is an address, as at a Workspace. A login at a git host is none, and nothing is made of
 * the workspace's names in its place: an invitation sent to an address nobody reads reaches
 * nobody.
 */
export function agentAddressOf(
  workspace: Pick<RestWorkspace, "handle" | "domain" | "services">,
  agent: string,
  /** The login the account signs in with, where it is known; else what the identity service makes of the names. */
  login?: string,
): string | undefined {
  const signsInWith = login ?? agentLoginOf(workspace, agent)?.login;
  return signsInWith?.includes("@") === true ? signsInWith : undefined;
}

/**
 * Where an agent account's desk is cloned from, as the module of the workspace's git host says:
 * nothing where the workspace names no git host, the kind does not say, or the account's name
 * there cannot be put together yet.
 */
export function deskRemoteOf(
  workspace: Pick<RestWorkspace, "handle" | "domain" | "services">,
  agent: string,
): string | undefined {
  const git = workspace.services?.git;
  if (git === undefined) {
    return undefined;
  }
  const names = serviceNamesOf(workspace, agent);
  return serviceProviderOf(git.kind ?? "").deskRemote({
    role: "git",
    service: git,
    names,
    account: serviceAccountOf(git, names),
  });
}

/**
 * The account an agent signs in to the console with, as the workspace's identity service names
 * it: the provider the deployment signs people in through, and the login there. Nothing where
 * the workspace names no identity service, or the name cannot be put together yet.
 */
export function agentLoginOf(
  workspace: Pick<RestWorkspace, "handle" | "domain" | "services">,
  agent: string,
): { readonly host: ProviderKey; readonly login: string } | undefined {
  const identity = workspace.services?.identity;
  if (identity === undefined) {
    return undefined;
  }
  const host = serviceProviderOf(identity.kind ?? "").signsInThrough;
  const login = serviceAccountOf(identity, serviceNamesOf(workspace, agent));
  return host === undefined || login === undefined ? undefined : { host, login };
}
