import { describe, expect, it } from "vitest";
import { type CliIo, EXIT } from "./cli.js";
import type { Credentials } from "./credentials.js";
import { ME, PERSON, WHEN } from "./testing/board.js";
import { cliAt, memoryStore, ORIGIN } from "./testing/cli.js";

// An agent account's sign-ins at other consoles, in its own secret store (ADR-0394): put there
// where no file lasts, found there by its command wherever it works next, and gone with a logout.

const OTHER = "https://console.example:8443";
const NAME = "console.console.example_8443";
const HOST = "console.example:8443";
const HOME_TOKEN = "a".repeat(32);
const OTHER_TOKEN = "b".repeat(32);
const MIRA = {
  ...ME,
  person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
  agent: null,
  session: { kind: "command", name: "console on mac-mini" },
};
const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const refused = (status: number, code: string) => json({ error: { code, message: "No." } }, status);

/** The account's own console with its store, and the other one, each answering the sign-in it gave alone. */
const consoles = (
  start: Readonly<Record<string, string>> = {},
  seeded = false,
  /** Whether the store takes no more. */
  full = false,
) => {
  const store = new Map(Object.entries(start));
  const hosts = new Map(Object.keys(start).map((name) => [name, HOST]));
  const asked: string[] = [];
  const secretOf = (name: string) => ({
    name,
    setAt: WHEN,
    seeded,
    expiresOn: null,
    host: hosts.get(name) ?? null,
  });
  const fetch: CliIo["fetch"] = async (url, init) => {
    const { origin, pathname } = new URL(url);
    const method = init?.method ?? "GET";
    const as = new Headers(init?.headers).get("authorization");
    asked.push(`${method} ${origin}${pathname}`);
    if (origin === OTHER) {
      if (as !== `Bearer ${OTHER_TOKEN}`) {
        return refused(401, "auth.required");
      }
      return pathname === "/api/v1/me"
        ? json({ ...MIRA, person: { ...MIRA.person, login: "octomira" } })
        : pathname === "/api/v1/notifications"
          ? json({ items: [], more: false, total: 0, unread: 0 })
          : pathname === "/api/v1/notices"
            ? json({ items: [], more: 0 })
            : json(undefined, 204);
    }
    if (as !== `Bearer ${HOME_TOKEN}`) {
      return refused(401, "auth.required");
    }
    const name = /\/secrets\/([^/]+)/.exec(pathname)?.[1];
    if (pathname === "/api/v1/me") {
      return json(MIRA);
    }
    if (pathname === "/api/v1/agents/me/secrets") {
      return json({ items: [...store.keys()].map(secretOf) });
    }
    if (name === undefined || (method === "GET" && !store.has(name))) {
      return refused(404, "secret.not_found");
    }
    if (method === "PUT" && full) {
      return refused(409, "secret.too_many");
    }
    if (method === "PUT") {
      const body = JSON.parse(String(init?.body));
      if (pathname.endsWith("/host")) {
        hosts.set(name, body.host);
      } else {
        store.set(name, body.value);
      }
    } else if (method === "DELETE") {
      store.delete(name);
      return json(undefined, 204);
    }
    return json(method === "GET" ? { ...secretOf(name), value: store.get(name) } : secretOf(name));
  };
  return { fetch, asked, store, hosts };
};
/** Signed in by the environment's pair, as where its product works in the cloud. */
const PAIR = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: HOME_TOKEN };
const at = (url: string, token: string, self: boolean): Credentials["logins"][number] => ({
  url,
  token,
  account: "acme-mira",
  agent: undefined,
  since: WHEN,
  self,
});

describe("an account's sign-in at another console, in its secret store", () => {
  it("is found there by a command that is signed in at that console nowhere here, once", async () => {
    const { fetch, asked } = consoles({ [NAME]: OTHER_TOKEN });
    const { store, kept } = memoryStore();
    const run = { env: PAIR, store };
    const line = `notifications --url ${OTHER}`;
    await cliAt(fetch, line, run);
    expect(kept()?.logins).toMatchObject([
      { url: OTHER, account: "octomira", token: OTHER_TOKEN, self: true, since: WHEN },
    ]);
    asked.length = 0;
    await cliAt(fetch, line, run);
    expect(asked.filter((one) => one.includes(ORIGIN))).toEqual([]);
  });

  it("is looked for on a machine the account came to as well, and by nobody who is no such account", async () => {
    const { fetch } = consoles({ [NAME]: OTHER_TOKEN });
    const its = memoryStore({ default: ORIGIN, logins: [at(ORIGIN, HOME_TOKEN, true)] });
    const { err } = await cliAt(fetch, `notifications --url ${OTHER}`, {
      env: {},
      store: its.store,
    });
    expect(err()).toBe("");
    // Signed in with a token somebody made for their agent: its store is nobody's to look in.
    const other = consoles({ [NAME]: OTHER_TOKEN });
    const theirs = memoryStore({ default: ORIGIN, logins: [at(ORIGIN, HOME_TOKEN, false)] });
    const refusedThere = await cliAt(other.fetch, `notifications --url ${OTHER}`, {
      env: {},
      store: theirs.store,
      exit: EXIT.failed,
    });
    expect(refusedThere.err()).toContain(`Nobody is signed in here at ${OTHER}`);
    expect(other.asked).toEqual([]);
  });

  it("says why where the store has it and that console takes it no more", async () => {
    const { fetch } = consoles({ [NAME]: "c".repeat(32) });
    const { err } = await cliAt(fetch, `notifications --url ${OTHER}`, {
      env: PAIR,
      store: memoryStore().store,
      exit: EXIT.failed,
    });
    expect(err()).toContain(`Nobody is signed in here at ${OTHER}`);
    expect(err()).toContain(
      "The sign-in there in your secret store: it takes your sign-in no more.",
    );
  });

  it("is taken from nobody else: one a supervisor put there is no word of the account's", async () => {
    const { fetch, asked } = consoles({ [NAME]: OTHER_TOKEN }, true);
    const { err } = await cliAt(fetch, `notifications --url ${OTHER}`, {
      env: PAIR,
      store: memoryStore().store,
      exit: EXIT.failed,
    });
    expect(err()).toContain(`Nobody is signed in here at ${OTHER}`);
    expect(asked.some((one) => one.includes(OTHER))).toBe(false);
  });

  it("is kept there as the account signs in where no file lasts, and said so", async () => {
    const { fetch, store, hosts } = consoles();
    const { out } = await cliAt(fetch, `login --url ${OTHER} --token-stdin`, {
      env: PAIR,
      store: memoryStore().store,
      readStdin: async () => OTHER_TOKEN,
    });
    expect([...store]).toEqual([[NAME, OTHER_TOKEN]]);
    expect(hosts.get(NAME)).toBe(HOST);
    expect(out()).toContain(`It is in your secret store too, as ${NAME}`);
    // On a machine its command's own file is where it stays, until the account gets ready to move.
    const machine = consoles();
    await cliAt(machine.fetch, `login --url ${OTHER} --token-stdin`, {
      env: {},
      store: memoryStore({ default: ORIGIN, logins: [at(ORIGIN, HOME_TOKEN, true)] }).store,
      readStdin: async () => OTHER_TOKEN,
    });
    expect([...machine.store]).toEqual([]);
  });

  it("takes the place there of one that is older, as the account signs in anew", async () => {
    const { fetch, store } = consoles({ [NAME]: `cns_s_${"o".repeat(43)}` });
    await cliAt(fetch, `login --url ${OTHER} --token-stdin`, {
      env: PAIR,
      store: memoryStore().store,
      readStdin: async () => OTHER_TOKEN,
      now: () => Date.parse(WHEN) + 60_000,
    });
    expect([...store]).toEqual([[NAME, OTHER_TOKEN]]);
  });

  it("says so where the store did not take it, and why, and leaves what is no sign-in there", async () => {
    const signs = async ({ fetch }: ReturnType<typeof consoles>) =>
      (
        await cliAt(fetch, `login --url ${OTHER} --token-stdin`, {
          env: PAIR,
          store: memoryStore().store,
          readStdin: async () => OTHER_TOKEN,
        })
      ).out();
    const full = await signs(consoles({}, false, true));
    expect(full).toContain(
      "It is not in your secret store (No): where you work next you sign in there anew.",
    );
    expect(full).not.toContain("It is in your secret store too");
    const password = consoles({ [NAME]: "w".repeat(20) });
    expect(await signs(password)).toContain(`(the store has something else as ${NAME})`);
    expect([...password.store]).toEqual([[NAME, "w".repeat(20)]]);
  });

  it("goes with a logout there, and one that is another sign-in stays", async () => {
    const run = async (kept: string) => {
      const { fetch, store } = consoles({ [NAME]: kept });
      await cliAt(fetch, `logout --url ${OTHER}`, {
        env: {},
        store: memoryStore({
          default: ORIGIN,
          logins: [at(ORIGIN, HOME_TOKEN, true), at(OTHER, OTHER_TOKEN, true)],
        }).store,
      });
      return [...store.keys()];
    };
    expect(await run(OTHER_TOKEN)).toEqual([]);
    expect(await run("c".repeat(32))).toEqual([NAME]);
  });
});
