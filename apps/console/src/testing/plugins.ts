import { cp, mkdir, realpath, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { setImmediate as turn } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Test support for the plugins: a PLUGINS_DIR laid out as the image lays one out, from the
// fixtures, and where the compiled host and the console's own code are. Not compiled.

const require = createRequire(import.meta.url);

/** The example plugin, built by its workspace, as the app's dev dependency resolves it. */
export const HELLO_PLUGIN_DIR = dirname(require.resolve("console-plugin-hello/package.json"));
/** The fixture that tries everything the ceiling refuses. */
export const EVIL_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-evil/", import.meta.url));
/** A plugin that reaches for what is another workspace's (ADR-0372). */
export const RAIDER_PLUGIN_DIR = fileURLToPath(
  new URL("./fixtures/plugin-raider/", import.meta.url),
);
/** The compiled host, which the tests need built: `pnpm turbo run build --filter=@skillcdn/console-app`. */
export const HOST_ENTRY = fileURLToPath(
  new URL("../../dist/plugins/plugin-host.js", import.meta.url),
);

/** What a plugin's package ships, and nothing of its sources or its dependencies. */
const SHIPPED =
  /^(?:console-plugin\.json|package\.json|SKILLCDN\.md|README\.md|dist|server|skills|migrations)(?:[\\/]|$)/;

/**
 * Writes a plugins directory as the image installs one: a package.json naming each plugin as a
 * dependency, and each under node_modules/<name>, copied with what it ships.
 */
export async function writePluginsDir(
  root: string,
  plugins: readonly { readonly name: string; readonly dir: string }[],
): Promise<string> {
  await mkdir(join(root, "node_modules"), { recursive: true });
  await writeFile(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: "plugins",
        private: true,
        dependencies: Object.fromEntries(plugins.map((plugin) => [plugin.name, "*"])),
      },
      null,
      2,
    ),
  );
  for (const plugin of plugins) {
    const source = await realpath(plugin.dir);
    const target = join(root, "node_modules", ...plugin.name.split("/"));
    await cp(source, target, {
      recursive: true,
      dereference: true,
      filter: (path) => {
        const relative = path.slice(source.length).replace(/^[\\/]/, "");
        return relative.length === 0 || SHIPPED.test(relative);
      },
    });
  }
  return realpath(root);
}

/**
 * How many processes this one started that run still: the plugins' hosts. One whose end was told
 * this moment is gone and counted yet, until the loop has closed it, two turns on; one that was
 * told to end and is not gone takes far longer than that, and is counted.
 */
export async function hostsUp(): Promise<number> {
  await turn();
  await turn();
  return process.getActiveResourcesInfo().filter((name) => name === "ProcessWrap").length;
}

/** The environment the host gets on this platform: what Node needs on Windows, and nothing of the console's. */
export function hostEnvironment(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const name of ["SYSTEMROOT", "SystemRoot", "TEMP", "TMP"]) {
    const value = env[name];
    if (value !== undefined) {
      kept[name] = value;
    }
  }
  return kept;
}

/** The fixture with a schema of its own, for the tests of `storage:sql`. */
export const SQL_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-sql/", import.meta.url));

/** The fixture with arguments of every kind, endpoints and skills, for the tests of the command and the routes. */
export const GATE_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-gate/", import.meta.url));

/** The fixtures of the board: a plugin with a decision, a hook, a job, an api and outbound requests, and a second one on the same board. */
export const LEAVE_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-leave/", import.meta.url));
export const AUDIT_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-audit/", import.meta.url));

/** The fixture whose roles nobody holds by being a member, for the tests of what a role opens. */
export const VAULT_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-vault/", import.meta.url));
/** What an administrator consents to for it: everything it requires. */
export const VAULT_CONSENT = ["endpoints", "files", "people:read", "plugins:audit"];

/** The fixture that keeps a token per workspace of a chat service, for the tests of the keyed secrets (ADR-0111). */
export const CHAT_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-chat/", import.meta.url));

/** The fixture whose page may use WebRTC where an administrator turns it on. */
export const CALL_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-call/", import.meta.url));

/** The fixture whose members do something once before they use it, and whose radio needs an optional capability. */
export const CLUB_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-club/", import.meta.url));

/** The fixture whose records changed shape twice, for the tests of the upgrades the migrate role runs. */
export const LEDGER_PLUGIN_DIR = fileURLToPath(
  new URL("./fixtures/plugin-ledger/", import.meta.url),
);

/** The fixture that keeps something of its workspace in every place a plugin may, for the tests of several workspaces (ADR-0372). */
export const KIOSK_PLUGIN_DIR = fileURLToPath(new URL("./fixtures/plugin-kiosk/", import.meta.url));
