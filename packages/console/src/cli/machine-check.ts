import { HEADLESS_TOOL, headlessToolCommand, headlessToolKnowsWords } from "../runner/browser.js";
import type { RunnerBrowser } from "../runner/config.js";
import { type AwayPlace, CLAUDE_PLACE } from "../runner/desk.js";
import { type SetupMachine, screenOf } from "./setup-machine.js";
import { lineToRun } from "./to-run.js";

// What `console agent setup` looks for on a machine before it asks anyone to sign in (ADR-0140):
// git, the command of the agent's product, and the agent's browser, which is a Chrome with no
// window and the program that drives it unless whoever runs the setup names the product's own
// browser tool (ADR-0151). Everything that is missing is found in one look and said at once,
// with what installs it, so that the session that was given the line installs it all and runs
// the line again, and a person is asked to sign in once, on a machine that is ready. What the
// setup cannot see, a product's sign-in and a browser's extension, it says in a line and does
// not hold up for.

/** A product the package has a driver for, as a setup looks for it on a machine. */
interface Product {
  readonly driver: string;
  readonly name: string;
  readonly command: string;
  /** The folder of an account's home it keeps its own data in. */
  readonly keeps: string;
  /** What installs it for an OS account, by platform; `any` where one line does everywhere. */
  readonly install: Readonly<Record<string, string>>;
  /**
   * The browsers its driver starts it with, by the names `runner.json` takes (ADR-0151):
   * `headless` asks nothing of the product, and `chrome` is the product's own browser tool,
   * with what that tool needs in the browser. Left out, its driver starts it with none.
   */
  readonly browsers?:
    | { readonly headless?: true; readonly chrome?: { readonly needs: string } }
    | undefined;
  /**
   * Whether the product is looked for only where its driver is named: a second driver of a
   * binary another driver runs, which a setup that was told none never takes for the first.
   */
  readonly named?: true | undefined;
  /**
   * The place the product works in, for a driver whose product works on a machine the runner
   * cannot reach (ADR-0381): what a person makes there and the account's settings name, and
   * what the place needs, of which a setup sees nothing from here: it says so once as a note,
   * and stops for none of it. It is there for every driver that says `desk: "away"`
   * and for no other, since a setup makes no driver: a new desk under one is written from the
   * template of a desk away.
   */
  readonly elsewhere?: { readonly place: AwayPlace; readonly needs: string } | undefined;
}

export const PRODUCTS: readonly Product[] = [
  {
    driver: "claude",
    name: "Claude Code",
    command: "claude",
    keeps: ".claude",
    install: {
      any: "npm install -g @anthropic-ai/claude-code",
      // The runner starts a program, and npm makes a script of it there.
      win32: "its native installer for Windows, which puts claude.exe on the PATH",
    },
    browsers: { headless: true, chrome: { needs: "the Claude in Chrome extension" } },
  },
  {
    driver: "codex",
    name: "Codex",
    command: "codex",
    keeps: ".codex",
    install: {
      any: "npm install -g @openai/codex",
      win32: "a build of it for Windows that is a program on the PATH",
    },
    // Its driver hands it the same server (ADR-0307); the product has no browser tool of its own.
    browsers: { headless: true },
  },
  {
    // Claude Code at work on its provider's machines (ADR-0383): the command answers here, and
    // a session there takes what it sends. No browser on this machine is the agent's.
    driver: "claude-cloud",
    name: "Claude Code",
    command: "claude",
    keeps: ".claude",
    install: {
      any: "npm install -g @anthropic-ai/claude-code",
      win32: "its native installer for Windows, which puts claude.exe on the PATH",
    },
    named: true,
    // Nothing of the place was seen from here: what it needs is what the desk away is written for.
    elsewhere: {
      place: CLAUDE_PLACE,
      needs:
        "Claude Code works on its provider's machines under this driver, in a session a person makes at the product's page: name it as cloud.session in the account's settings. The console command is needed there too, with the agent account's own sign-in in CONSOLE_URL and CONSOLE_TOKEN: the README.md of a desk this setup writes says how the environment is made.",
    },
  },
  {
    // The same binary at work on its provider's machines (ADR-0382): it is the command that
    // answers here, and the browser, if any, is where the agent works.
    driver: "codex-cloud",
    name: "Codex",
    command: "codex",
    keeps: ".codex",
    install: {
      any: "npm install -g @openai/codex",
      win32: "a build of it for Windows that is a program on the PATH",
    },
    named: true,
    // A thread begun with no environment named was read-only in the one real turn run so.
    elsewhere: {
      place: {
        what: "environment",
        setting: "cloud.environment",
        value: "the environment's id",
        hooks: false,
      },
      needs:
        "Codex works on its provider's machines under this driver. Name the environment it works in as cloud.environment in the account's settings: with none the product chooses one, and in the one turn that was tried so the agent could write no file there. The console command is needed there too, installed and signed in as the agent account: the agent's messages name its commands.",
    },
  },
];

/** The place the product of a driver works in, where that is not the machine a setup is on: a new desk is then a desk away. */
export const placeOf = (driver: string | undefined): AwayPlace | undefined =>
  PRODUCTS.find((product) => product.driver === driver)?.elsewhere?.place;

/** The browsers a setup looks for, and the one for none: what a new desk may name from a setup. */
export type SetupBrowser = Exclude<RunnerBrowser, "window">;

/** What a look at a machine found. */
export interface MachineLook {
  /** The driver of the product found, or the one asked for; nothing where none was found. */
  readonly driver: string | undefined;
  /** What the product is called and the version it says, where it answered. */
  readonly product: string | undefined;
  /**
   * The agent's browser, as a new desk names it: the one asked for, where the product is
   * started with it and it is there, and `none` where none was asked for, or one of a kind the
   * product is started with none of. Nothing where the product is started with none at all, or
   * none was found: the desk then names what a `runner.json` that says nothing means.
   */
  readonly browser: SetupBrowser | undefined;
  /** What is missing, a line each, with what installs it: the setup stops for any of these. */
  readonly missing: readonly string[];
  /** What the setup could not see, or says of the machine as it is, once: it goes on. */
  readonly notes: readonly string[];
}

const answers = async (
  machine: SetupMachine,
  command: string,
  args: readonly string[],
): Promise<string | undefined> => {
  const ran = await machine.run(command, args);
  return ran.code === 0 ? ran.out.trim().split(/\r?\n/)[0]?.trim() || "" : undefined;
};

/** What installs git for an OS account, by platform, in words a session acts on. */
function gitMissing(platform: string): string {
  switch (platform) {
    case "darwin":
      return "git: the Command Line Tools are not installed, so git is a placeholder that opens a window. Install them: xcode-select --install, then Install in the window it opens on the machine's screen, pressed by whoever sees that screen.";
    case "win32":
      return "git: winget install --id Git.Git -e --source winget, then a new terminal so that it is on the PATH.";
    default:
      return "git: install it with the system's package manager, which takes an administrator (sudo apt-get install -y git, or the like).";
  }
}

/**
 * Whether Google Chrome is on the machine, looked for where each system keeps it. `by` says
 * who starts it. A person, or a product's tool in a browser that is open, takes it wherever it
 * is. The program that starts one with no window looks in the system's own place and nowhere
 * else: a copy in the OS account's own Applications on a Mac, or a command of its name on
 * Linux that is not its maker's package, is none that program finds.
 */
async function chromeThere(machine: SetupMachine, by: "person" | "program"): Promise<boolean> {
  if (machine.platform === "darwin") {
    return (
      (await machine.exists("/Applications/Google Chrome.app")) ||
      (by === "person" &&
        (await machine.exists(machine.path(machine.home, "Applications", "Google Chrome.app"))))
    );
  }
  if (machine.platform === "win32") {
    for (const place of [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      machine.path(
        machine.home,
        "AppData",
        "Local",
        "Google",
        "Chrome",
        "Application",
        "chrome.exe",
      ),
    ]) {
      if (await machine.exists(place)) {
        return true;
      }
    }
    return false;
  }
  if (by === "program") {
    return machine.exists("/opt/google/chrome/chrome");
  }
  for (const command of ["google-chrome", "google-chrome-stable"]) {
    if ((await answers(machine, command, ["--version"])) !== undefined) {
      return true;
    }
  }
  return false;
}

/** Where Google Chrome is put for the program that starts it with no window, in a few words for a line that asks for it. */
function chromePlace(platform: string): string {
  switch (platform) {
    case "darwin":
      return " in /Applications, where the program that starts it looks";
    case "linux":
      return " from its maker's package (google-chrome-stable), which takes an administrator";
    default:
      return "";
  }
}

/**
 * What a setup says where it runs as root (ADR-0349): the runner tells an account's processes
 * from the others' by the account, and root's are the system's own, under whose first process
 * every other account's hang.
 */
export const AS_ROOT =
  "This OS account is root. An agent is given an OS account of its own, apart from anyone else's: as root, what its runner says of the account's work and memory is the system's own too, and what the agent runs has every right on this machine.";

/**
 * Looks at the machine: git, the product, its browser. `driver` names the product where whoever
 * runs the setup said one, or the account's settings do (`kept`, ADR-0385), and the first of the
 * package's products that answers is taken where nobody said one; `browser` is the browser asked
 * for, `headless` where whoever runs the setup said none, and `none` for an agent that signs in
 * at no page.
 */
export async function lookAtMachine(
  machine: SetupMachine,
  wanted: {
    readonly driver?: string | undefined;
    readonly kept?: boolean;
    readonly browser: SetupBrowser;
  },
): Promise<MachineLook> {
  const missing: string[] = [];
  const notes: string[] = [];

  // An agent is given an OS account of its own, and root's is the machine's: said, and
  // never refused, since what an agent may do on a machine is for whoever keeps it to say.
  if (machine.uid === 0) {
    notes.push(AS_ROOT);
  }

  // On a Mac without the Command Line Tools, git is there and opens a window instead of
  // answering: asked for only once the tools are known to be installed.
  const tools =
    machine.platform !== "darwin" || (await answers(machine, "xcode-select", ["-p"])) !== undefined;
  if (!tools || (await answers(machine, "git", ["--version"])) === undefined) {
    missing.push(gitMissing(machine.platform));
  }

  const install = (product: Product): string =>
    product.install[machine.platform] ?? product.install.any ?? "as its maker says";
  let found: { readonly product: Product; readonly version: string } | undefined;
  const candidates =
    wanted.driver === undefined
      ? PRODUCTS.filter((product) => product.named !== true)
      : PRODUCTS.filter((product) => product.driver === wanted.driver);
  for (const product of candidates) {
    const version = await answers(machine, product.command, ["--version"]);
    if (version !== undefined) {
      found = { product, version };
      break;
    }
  }
  // The product the account's settings name and this machine has not: another that is here is
  // named, since going on with it is a change of the account, for whoever sets it up to say.
  let other: Product | undefined;
  if (found === undefined && wanted.kept === true) {
    for (const product of PRODUCTS) {
      if (
        product.named !== true &&
        (await answers(machine, product.command, ["--version"])) !== undefined
      ) {
        other = product;
        break;
      }
    }
  }
  if (found === undefined && candidates.length > 0) {
    missing.push(
      candidates.length === 1 && candidates[0] !== undefined
        ? `${candidates[0].name}: its command ${candidates[0].command} does not answer where this command looks for programs${wanted.kept === true ? `, and the account's settings name its driver, ${candidates[0].driver}` : ""}. Install it (${install(candidates[0])}) and sign it in with the agent's own subscription.${wanted.kept === true ? ` Or have the account run in another product, on every machine it is on: ${other === undefined ? "--driver <name>" : `--driver ${other.driver}, which is ${other.name} and is here`}.` : ""}`
        : `the agent's product: none of ${candidates.map((product) => `${product.command} (${product.name})`).join(", ")} answers where this command looks for programs. Install the one the agent runs in (${candidates.map((product) => `${product.name}: ${install(product)}`).join("; ")}) and sign it in with the agent's own subscription. For another product, say --driver acp and name its command in the desk's runner.json: "driver": "acp", "product": { "command": "<program>" }.`,
    );
  }

  let browser: SetupBrowser | undefined = wanted.browser === "none" ? "none" : undefined;
  if (found !== undefined && wanted.browser !== "none") {
    const { name, browsers } = found.product;
    const tool = browsers?.chrome;
    if (wanted.browser === "headless" && browsers?.headless === true) {
      // Nothing of it is the product's or a person's: the browser and the program that drives
      // it are both seen from here, and there is no extension and no sign-in to say a line of.
      const chrome = await chromeThere(machine, "program");
      const program = headlessToolCommand(machine.platform, ["--version"]);
      const answered = await answers(machine, program.command, program.args);
      const drives = answered !== undefined;
      // One that answers and is older than the words it is started with: what npm installs,
      // without a word, on a Node.js older than the program needs.
      const old = answered !== undefined && !headlessToolKnowsWords(answered);
      if (!chrome) {
        missing.push(
          `Google Chrome: the agent's browser is a Chrome with no window, which ${name} is started with, and the agent signs in at its services in it. Install it${chromePlace(machine.platform)}. For an agent that signs in at no page, say --no-browser.`,
        );
      }
      if (!drives) {
        missing.push(
          `${HEADLESS_TOOL.command}: the program that drives a Chrome with no window for ${name} does not answer. Install it: ${HEADLESS_TOOL.install}. It runs on ${HEADLESS_TOOL.needs}: where it is installed and does not answer, the machine's Node.js is older.${tool === undefined ? "" : ` For ${name}'s own browser tool instead, in a Chrome with a window and ${tool.needs}, say --browser chrome.`}`,
        );
      }
      if (old) {
        missing.push(
          `${HEADLESS_TOOL.command}: the one on this machine is ${/^v?[\d.]{1,20}/.exec(answered ?? "")?.[0] ?? "old"}, older than ${HEADLESS_TOOL.least}, the first that knows the words ${name} starts it with. npm installs one that old where the machine's Node.js is older than the program needs, ${HEADLESS_TOOL.needs}: update Node.js, then ${HEADLESS_TOOL.install}.`,
        );
      }
      if (chrome && drives && !old) {
        browser = "headless";
      }
    } else if (wanted.browser === "chrome" && tool !== undefined) {
      if (await chromeThere(machine, "person")) {
        browser = "chrome";
        notes.push(
          `Google Chrome is there. ${name}'s browser tool also takes ${tool.needs} in it, signed in as the agent's subscription account: install it now where it is not there.`,
        );
      } else {
        missing.push(
          `Google Chrome: ${name}'s browser tool works in it, and the agent signs in at its services with that tool. Install it, and ${tool.needs} in it. For an agent that signs in at no page, say --no-browser.`,
        );
      }
    } else if (browsers === undefined) {
      notes.push(
        `No browser for ${name}: its driver starts it with none, whatever the desk's runner.json names.`,
      );
    } else {
      // The kind asked for is none this product is started with: the desk says none, since one
      // that said nothing would mean the browser with no window, which nobody looked for.
      browser = "none";
      notes.push(
        `No browser for ${name}: its driver starts it with none of the kind ${wanted.browser}, so the desk names none. A Chrome with no window is "headless" there.`,
      );
    }
  }
  if (found?.product.elsewhere !== undefined) {
    notes.push(found.product.elsewhere.needs);
  }
  if (found !== undefined) {
    notes.push(
      `Whether ${found.product.name} is signed in cannot be seen from here: where it is not, the agent's page says so once its first session starts.`,
    );
  }
  return {
    driver: found?.product.driver ?? wanted.driver,
    product:
      found === undefined
        ? undefined
        : `${found.product.name}${found.version.length === 0 ? "" : ` (${found.version})`}`,
    browser,
    missing,
    notes,
  };
}

/**
 * Whether the machine is held awake by the runner's own helper, as the system says where it
 * can be asked without an administrator: yes, no, or nothing where it cannot be asked.
 */
export async function heldAwake(machine: SetupMachine): Promise<boolean | undefined> {
  if (machine.platform !== "darwin") {
    return undefined;
  }
  const ran = await machine.run("pmset", ["-g", "assertions"]);
  return ran.code === 0 ? /\(caffeinate\)/.test(ran.out) : undefined;
}

/**
 * What a setup says of sleep, a sentence by platform: that the machine is held awake where the
 * system said so, that it is not where it said that, and where it cannot be asked, what the
 * runner does and where it says whether that holds; then what is left to whoever keeps the
 * machine. `log` is where the runner's own lines are. Of a Mac's restart it says nothing: its
 * settings are read, and `standsInTheWay` says what they leave to do.
 */
export function awakeWords(platform: string, held: boolean | undefined, log?: string): string {
  const back =
    platform === "win32"
      ? " After a restart the runner starts when this OS account is logged in: turn on automatic login for it where the machine is to come back by itself."
      : "";
  if (held === false) {
    return `The machine is not held awake by the runner: set it never to sleep when idle (System Settings, Energy; or sudo pmset -a sleep 0, which takes an administrator), or the agent is not heard from once it sleeps.${back}`;
  }
  if (held === true) {
    return `The machine is kept from sleeping while the runner runs; a sleep someone asks for, or a lid that is closed, still ends that.${back}`;
  }
  const where = log === undefined ? "its own lines" : `its own lines (${log})`;
  const otherwise =
    platform === "win32"
      ? " Where they say it is not, or the machine sleeps all the same: powercfg /change standby-timeout-ac 0."
      : " Where they say it is not, turn sleeping when idle off in the system's power settings.";
  return `The runner asks the system to keep the machine from sleeping while it runs, and ${where} say whether that holds.${otherwise}${back}`;
}

/** A setting of the system as a program prints it, trimmed; nothing where it did not answer. */
const setting = async (
  machine: SetupMachine,
  command: string,
  args: readonly string[],
): Promise<string | undefined> => {
  const ran = await machine.run(command, args);
  return ran.code === 0 ? ran.out.trim() : undefined;
};

/**
 * The settings of a Mac that leave an agent unheard once nobody is at the machine, a line each
 * with what to change and what the change costs, for whoever keeps the machine: a sleep when
 * idle, a power failure it does not start after, and a restart, an update's own among them,
 * that the OS account is not logged in after. Each is read as any account may read it; one
 * that does not answer is not spoken of, and nothing is changed. Elsewhere there is nothing to
 * read: a Linux account's service starts with the machine, and `awakeWords` says Windows' part.
 * Under a service that starts the runner with the machine, in no login (`withoutLogin`,
 * ADR-0189), nobody has to be logged in after a restart, and a restart stands in the way only
 * where the disk is locked until someone unlocks it.
 */
export async function standsInTheWay(
  machine: SetupMachine,
  withoutLogin = false,
): Promise<readonly string[]> {
  if (machine.platform !== "darwin") {
    return [];
  }
  const lines: string[] = [];
  const power = (await setting(machine, "pmset", ["-g"])) ?? "";
  const minutes = /^\s*sleep\s+(\d+)/m.exec(power)?.[1];
  if (minutes !== undefined && minutes !== "0") {
    lines.push(
      `Sleep: the machine is set to sleep after ${minutes} idle ${minutes === "1" ? "minute" : "minutes"}. The runner holds that off only while it runs, and a machine that did fall asleep stays asleep until someone wakes it. Set it never to sleep: sudo pmset -a sleep 0, which takes an administrator, or System Settings, Energy. The cost is the power of a machine that is always on; the display still sleeps.`,
    );
  }
  if (/^\s*autorestart\s+0\b/m.test(power)) {
    lines.push(
      "A power failure: the machine stays off when the power comes back. Have it start by itself: sudo pmset -a autorestart 1, or System Settings, Energy. It costs nothing but that the machine starts with nobody there.",
    );
  }

  // A launch agent runs while its account is logged in, and macOS logs one account in by
  // itself, and none while the disk is encrypted. Whether it is encrypted is not guessed: where
  // the program that says so does not answer, nothing is said of a restart, since the advice
  // for a disk that is not encrypted is one an encrypted Mac cannot follow.
  const vault = await setting(machine, "fdesetup", ["status"]);
  const encrypted = vault === undefined ? undefined : /FileVault is On/i.test(vault);
  // The key is not there where nobody set a login, and reading it then fails: that is an answer.
  const auto = withoutLogin
    ? ""
    : ((await setting(machine, "defaults", [
        "read",
        "/Library/Preferences/com.apple.loginwindow",
        "autoLoginUser",
      ])) ?? "");
  // What a program printed is said back only where it reads as an account's name.
  const other = /^[\w.-]{1,64}$/.test(auto) ? auto : "another account";
  // A daemon is back with the machine, whoever is logged in, unless the disk waits to be
  // unlocked; a launch agent once its own account is logged in by itself.
  const back = withoutLogin ? encrypted !== true : encrypted === false && auto === machine.user;
  if (withoutLogin) {
    if (encrypted === true) {
      lines.push(
        `A restart: FileVault is on, and with it the disk stays locked after a restart until someone unlocks it at the machine, so the runner waits until then; whoever unlocks it need not be ${machine.user}. To come back by itself the machine gives FileVault up (sudo fdesetup disable). The cost: the disk is no longer locked with a password, so whoever takes the machine reads all of it, the agent's sign-ins among it. Keep FileVault where that weighs more, and name who unlocks the machine after a restart.`,
      );
    }
  } else if (encrypted === true) {
    lines.push(
      `A restart: FileVault is on, and with it macOS logs no account in by itself, so after every restart the runner waits until someone logs in as ${machine.user} at the machine. To come back by itself the machine gives FileVault up (sudo fdesetup disable) and logs ${machine.user} in automatically (System Settings, Users & Groups; an administrator). The cost: the disk is no longer locked with a password, so whoever takes the machine reads all of it, the agent's sign-ins among it. Keep FileVault where that weighs more, and name who logs in after a restart.`,
    );
  } else if (encrypted === false && !back) {
    lines.push(
      auto.length === 0
        ? `A restart: no account is logged in by itself, so after every restart the runner waits until someone logs in as ${machine.user} at the machine. Turn automatic login on for ${machine.user} (System Settings, Users & Groups; an administrator). The cost: whoever starts the machine is in that account without its password. macOS logs one account in so: where several agents share the machine, choose which, and name who logs the others in after a restart.`
        : `A restart: macOS logs one account in by itself, and here that is ${other}, so after every restart the runner of ${machine.user} waits until someone logs in as ${machine.user} at the machine. Choose which account the machine logs in by itself, and name who logs the others in after a restart.`,
    );
  }
  const updates = await setting(machine, "defaults", [
    "read",
    "/Library/Preferences/com.apple.SoftwareUpdate",
    "AutomaticallyInstallMacOSUpdates",
  ]);
  if (!back && (updates === "1" || updates?.toLowerCase() === "true")) {
    lines.push(
      "Updates: macOS installs its updates by itself and restarts for them, at night as a rule, which leaves the agent unheard until someone logs in. Turn that off (System Settings, General, Software Update, Automatic Updates: Install macOS updates) where nobody is there to log in. The cost: the system's fixes wait until a person installs them, so someone has to.",
    );
  }
  return lines;
}

/** The page of the skill running-an-agent for a machine's system (ADR-0292), by the system as the runtime names it; none for a system the skill has no page for. */
const SYSTEM_PAGES: Readonly<Record<string, { readonly system: string; readonly page: string }>> = {
  darwin: { system: "a Mac", page: "references/on-a-mac.md" },
  linux: { system: "Linux", page: "references/on-linux.md" },
  win32: { system: "Windows", page: "references/on-windows.md" },
};

/**
 * Where what a restart and a lost login do on this machine's system is written, a line said
 * once as a setup ends (ADR-0292): the one page of the skill running-an-agent for the system.
 * Nothing for a system the skill has no page for.
 */
export function systemPageWords(platform: string): string | undefined {
  const known = SYSTEM_PAGES[platform];
  return known === undefined
    ? undefined
    : `What a restart and a lost login do on ${known.system}, and what to look at once the machine is back, for its agent and for whoever keeps the machine: ${known.page} of the skill running-an-agent.`;
}

/**
 * What a setup says of a service that keeps the runner in a login session of its OS account
 * (ADR-0292), a line for whoever keeps the machine: what ends such a runner with nobody asking,
 * and the whole line that has it outlive a login, with what that costs. On a Mac under the
 * launch agent of the account's login; where the account is not logged in at the screen now,
 * that is said first. Nothing elsewhere: a Linux account's setup says its own of lingering, and
 * no service of the command's outlives a logon on Windows. Nothing is installed by it.
 */
export async function inALoginWords(
  machine: SetupMachine,
  service: string,
  desk: string,
): Promise<string | undefined> {
  if (machine.platform !== "darwin" || service !== "launchd") {
    return undefined;
  }
  const away =
    (await screenOf(machine)) === "none"
      ? ` ${machine.user} is not logged in at this Mac's screen now.`
      : "";
  return `A logout: the runner is kept in the login of ${machine.user}, and a logout, or a restart of what draws the screen, ends every login at the machine and the runner with it. macOS logs an account in by itself only when the machine starts, so the runner then waits until someone logs in as ${machine.user}.${away} The machine's own service outlives every login: in ${desk}, ${lineToRun("console agent setup --refresh --service launchd-daemon")}, then the line it prints, run once by an administrator of the machine. The cost: under it the agent has no window on the screen and no keychain a login unlocks.`;
}
