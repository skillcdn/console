// The browser of an agent that is no tool of its product's own (ADR-0151): a Google Chrome
// driven by a program that the product starts beside itself, as a server of the Model Context
// Protocol. With no window it needs no screen, no extension and no sign-in of its own, and it
// keeps a profile of its own in the OS account's home, so that what the agent signed in at
// stays signed in from one session to the next, with a window or without. The program is
// looked for by the setup (`cli/machine-check.ts`) and named to the product by its driver; the
// package neither carries it nor fetches it. What the product starts is the command's own
// relay before that program (`browser-relay.ts`, ADR-0207), which starts the program with the
// words below and adds the tools that carry a secret between the account's store and a page.

/** The versions of Node.js the program below runs on from, each of a line of its own. */
const NODE_FROM = "20.19, 22.12";

/** The program that drives the browser: Chrome DevTools for agents, as npm installs it. */
export const HEADLESS_TOOL = {
  /** What a product calls the server, and so its tools: `mcp__chrome-devtools__<tool>` in Claude Code. */
  server: "chrome-devtools",
  command: "chrome-devtools-mcp",
  /**
   * With the tag written out. Asked for by its name alone, npm on a Node.js older than the
   * program needs installs the last version that named no Node.js at all, 0.2.6, without a
   * word: one that answers, knows none of the words below and looks for Chrome in one place
   * (seen on Windows with Node.js 22.11). Asked for by the tag, npm installs the latest, which
   * says what it needs when it is started.
   */
  install: "npm install -g chrome-devtools-mcp@latest",
  /** What the program runs on: under an older Node.js it ends before it reads a word. */
  needs: `Node.js ${NODE_FROM} or later`,
  node: NODE_FROM,
  /** The first version that knows every word it is started with. */
  least: "0.23.0",
  /**
   * The first version whose snapshot gives the fields of another host's frame a uid whatever
   * role the page gives the iframe. An older one works for everything else, so the look at the
   * machine asks for none: the refusals of the relay name it where it matters.
   */
  opensFrames: "1.15.0",
} as const;

/**
 * Whether a version the program answered is one that knows the words it is started with. An
 * answer that names no version says nothing against it: the session says so where the program
 * does not start.
 */
export function headlessToolKnowsWords(answered: string): boolean {
  const numbers = (version: string): number[] | undefined => {
    const read = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})/.exec(version.trim());
    return read === null ? undefined : read.slice(1).map(Number);
  };
  const has = numbers(answered);
  const least = numbers(HEADLESS_TOOL.least) ?? [];
  if (has === undefined) {
    return true;
  }
  for (const [index, number] of has.entries()) {
    const floor = least[index] ?? 0;
    if (number !== floor) {
      return number > floor;
    }
  }
  return true;
}

/**
 * The words the program is started with for a session, whatever its browser shows: nothing
 * said of the agent's work to the program's maker, who is sent how its tools are used and the
 * addresses a measurement of a page's speed read unless it is started with these; and the
 * headers a sign-in is carried in left out of what its tools answer of a request, since what a
 * tool answers is in the session's record. A profile is named by no word: the program keeps its
 * own, the same one every time.
 */
const TOOL_WORDS = [
  "--no-usage-statistics",
  "--no-performance-crux",
  "--redact-network-headers",
] as const;

/** The words for a browser with no window, which is what a desk has where it names none. */
export const HEADLESS_WORDS = ["--headless", ...TOOL_WORDS] as const;

/** The words for the same browser with its window, on the desktop the OS account is logged in at. */
export const WINDOW_WORDS = [...TOOL_WORDS] as const;

/**
 * How the program is started with some words, as the system the runner is on starts it. npm
 * installs a program as a script, which on Windows is a `.cmd` file that only the system's own
 * interpreter starts: there the program is started through it, with words that are the
 * package's own and never anyone else's.
 */
export function headlessToolCommand(
  platform: string | undefined,
  words: readonly string[],
): { readonly command: string; readonly args: readonly string[] } {
  return platform === "win32"
    ? { command: "cmd", args: ["/c", HEADLESS_TOOL.command, ...words] }
    : { command: HEADLESS_TOOL.command, args: [...words] };
}

/**
 * Where the browser keeps what a Mac's system has an app keep in the OS account's home
 * (ADR-0283), under that home, beside the program's own profile: a folder of the account's that
 * the system guards for no other app, so that Chrome starts there without waiting for a person
 * to allow it, which an account with no screen session never can.
 */
export const BROWSER_HOME = ".cache/chrome-devtools-mcp/home";

/**
 * The folder the system names as an account's downloads, under a home: in the browser's own
 * home, where Chrome downloads to, it is the link to the desk's folder below.
 */
export const DOWNLOADS = "Downloads";

/**
 * Where what the browser downloads on a Mac is kept, under the agent's desk (ADR-0288): beside
 * `work/inbox`, under the folder the desk ignores, and never the account's own `~/Downloads`,
 * which macOS guards against any process of an account with no screen session.
 */
export const DESK_DOWNLOADS = "work/downloads";

/** A path under a home on a Mac, whose paths are the same on every system that reads them. */
export function underHome(home: string, path: string): string {
  return `${home.replace(/\/+$/, "")}/${path}`;
}

/**
 * The browser's own home, on a Mac and only there, and only for a home given as a whole path:
 * nothing where the runner knows no home, which a host that touches no machine does not.
 */
export function browserHomeOf(
  platform: string | undefined,
  home: string | undefined,
): string | undefined {
  return platform === "darwin" && home !== undefined && /^\/./.test(home)
    ? underHome(home, BROWSER_HOME)
    : undefined;
}

/**
 * What the program is started with beside its words: no look at a registry for a newer version
 * of itself, so that a session asks nothing of one; on Windows, the system's interpreter told
 * to look for the program where programs are installed and never in the directory it is
 * started in first, which is the agent's desk, where a file of the program's name would
 * otherwise be what starts; and on a Mac, the browser's own home in the place of the account's
 * for what the system has an app keep there (ADR-0283). `CFFIXED_USER_HOME` is read by the
 * system's own libraries alone, so Chrome keeps its data of an app there while the program,
 * which reads `HOME`, keeps the profile where it was, with what was signed in at in it.
 */
export function toolEnvironment(
  platform: string | undefined,
  home?: string | undefined,
): Readonly<Record<string, string>> {
  const own = browserHomeOf(platform, home);
  return {
    CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1",
    ...(platform === "win32" ? { NoDefaultCurrentDirectoryInExePath: "1" } : {}),
    ...(own === undefined ? {} : { CFFIXED_USER_HOME: own }),
  };
}

/** The form of the command that is the relay before the program (ADR-0207), and the word for a window. */
export const RELAY_FORM = ["runner", "browser"] as const;
export const RELAY_WINDOW_WORD = "--window";

/** Whether a browser a desk names is the one a driver has its product start a server for. */
export const drivesBrowser = (browser: string | undefined): boolean =>
  browser === "headless" || browser === "window";

/**
 * The variables the command finds its sign-in by, by name: what a product that starts a server
 * with a few variables of its own choosing is asked to pass on to the relay, so that the relay
 * asks the store as the account the runner is signed in as. Names alone: no value of one is
 * said to a product.
 */
export const RELAY_SIGN_IN_VARIABLES = [
  "XDG_CONFIG_HOME",
  "CONSOLE_URL",
  "CONSOLE_TOKEN",
  "CONSOLE_DEFAULT_URL",
  "CONSOLE_DEFAULT_ACCOUNT",
] as const;

/**
 * What a driver says on the session's record where its product said that the browser's server
 * did not start: the session goes on with no browser, and nobody would read why.
 */
export const BROWSER_NOT_STARTED = `The agent's browser did not start: the product could not start ${HEADLESS_TOOL.command}, so this session has no browser. On this machine: ${HEADLESS_TOOL.install}, which runs on ${HEADLESS_TOOL.needs}; or name "browser": "none" in runner.json.`;

/**
 * Whether the words a server is started with, its command first, start a browser of the
 * agent's: the command's relay, by the two words of its form, or the program itself, by its
 * name in any word, as a package manager is handed it too.
 */
export function startsBrowser(words: readonly string[]): boolean {
  return words.some(
    (word, at) =>
      word.includes(HEADLESS_TOOL.command) ||
      (at > 0 && word === RELAY_FORM[0] && words[at + 1] === RELAY_FORM[1]),
  );
}

/**
 * The server a product is started with for the browser, in the shape a product reads its
 * servers in: with no window, or with one where `window` says so. With `relay`, how the command
 * the runner is was started, the server is that command's relay, which starts the program
 * itself and is the same on every system, being a runtime and a file; without it, the program,
 * with the OS account's `home` where the runner knows it, for its environment.
 */
export function headlessServers(
  platform: string | undefined,
  window = false,
  relay?: { readonly command: string; readonly args: readonly string[] } | undefined,
  home?: string | undefined,
): {
  readonly mcpServers: Readonly<
    Record<
      string,
      {
        readonly command: string;
        readonly args: readonly string[];
        readonly env: Readonly<Record<string, string>>;
      }
    >
  >;
} {
  return {
    mcpServers: {
      [HEADLESS_TOOL.server]:
        relay === undefined
          ? {
              ...headlessToolCommand(platform, window ? WINDOW_WORDS : HEADLESS_WORDS),
              env: toolEnvironment(platform, home),
            }
          : {
              command: relay.command,
              args: [...relay.args, ...RELAY_FORM, ...(window ? [RELAY_WINDOW_WORD] : [])],
              // The relay says to the program what the program is started with.
              env: {},
            },
    },
  };
}
