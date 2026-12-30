import {
  AUTH_ROUTES,
  PERSON_HEADER,
  projectPath,
  REST_ROUTES,
  restRunSchema,
  restTaskSchema,
  VERSION_HEADER,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Protect } from "./config/limit-sets.js";
import { apiOf, bearer, boardOf, errorOf, formOf, fromPages } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, type HarnessOptions } from "./testing/harness.js";

// What a workspace's set lets through of one process where it names `protect` (ADR-0366), asked
// of the app as a request reaches it: the refusal and what it carries, the probes that are never
// counted, a member and the workspace held apart, by whatever the member is signed in with, what
// is asked before sign-in counted by its address, and what a flood of refusals leaves in the log. The arithmetic of the three
// figures is held by `http/protection.test.ts`. One database, a console with no `protect` and
// one with, whose clock the test moves; the describes run in order. Needs PostgreSQL.

const OPTIONS: HarnessOptions = {
  providers: [createFixtureProvider("gh")],
  listed: ["alice", "bob", "carol"],
  admins: ["alice"],
};
/** The pages, which are files. */
const WEB: HarnessOptions["web"] = {
  files: 1,
  respond: async (request) =>
    new URL(request.url).pathname.startsWith("/assets/") ? new Response("a file") : undefined,
};
/** A console whose set names no `protect`: where everybody signs in, uncounted. */
const h = boardOf(process.env.TEST_DATABASE_URL, OPTIONS);

/** Ten points at once for the workspace and six for each member, one more of each a second. */
const PROTECT = {
  pointsPerMinute: 60,
  burst: 10,
  atOnce: 8,
  busyMsPerMinute: 600_000,
  member: { pointsPerMinute: 60, burst: 6, atOnce: 8, busyMsPerMinute: 600_000 },
};
let at = Date.now();
/** Long enough for every meter to stand as new, and not for anybody to be forgotten. */
const rest = () => {
  at += 600_000;
};
/** The same board behind a set that names `protect`. */
let guarded: Harness;
/** The same, where one request at once is let through and the pages are served. */
let single: Harness;

let alice: string;
let bob: string;
let token: string;
const ALICE_AT = "203.0.113.1";
const BOB_AT = "203.0.113.2";

beforeAll(async () => {
  const held = (protect: Protect) =>
    createHarness(h.testDatabase, {
      ...OPTIONS,
      web: WEB,
      clock: { now: () => new Date(at) },
      limits: { protect },
    });
  guarded = held(PROTECT);
  const one = { pointsPerMinute: 600, burst: 600, atOnce: 1, busyMsPerMinute: 600_000 };
  single = held({ ...one, member: one });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  token = await apiOf(h).tokenOf(alice, "ci");
});

const read = (headers: Record<string, string>, peer: string, path: string = REST_ROUTES.me) =>
  guarded.request(path, { headers }, { peer });

/** Asks until one is refused: how many were let through, and the refusal. */
const untilRefused = async (once: () => Promise<Response>) => {
  for (let through = 0; through < 40; through += 1) {
    const answer = await once();
    if (answer.status === 429) {
      return { through, refused: answer };
    }
  }
  throw new Error("nothing was refused in forty requests");
};

describe("a console whose set names no protect", () => {
  it("counts nothing", async () => {
    for (let n = 0; n < 40; n += 1) {
      expect((await h.request(REST_ROUTES.me, { headers: { cookie: alice } })).status).toBe(200);
    }
  });
});

describe("a request over what the workspace's set lets through", () => {
  it("is refused with 429 request.limited and the seconds to ask again in", async () => {
    rest();
    const { through, refused } = await untilRefused(() => read({ cookie: alice }, ALICE_AT));
    expect(through).toBe(6);
    expect(await errorOf(refused)).toBe("request.limited");
    expect(refused.headers.get("retry-after")).toBe("1");
    expect(refused.headers.get("cache-control")).toBe("no-store");
    // An answer of the API as any other: it says the console's version.
    expect(refused.headers.get(VERSION_HEADER)).not.toBeNull();
    // A second later one more is let in, and no more.
    at += 1000;
    expect((await read({ cookie: alice }, ALICE_AT)).status).toBe(200);
    expect((await read({ cookie: alice }, ALICE_AT)).status).toBe(429);
  });

  it("says how long a write is away, which costs five", async () => {
    rest();
    const write = () =>
      guarded.request(
        `${REST_ROUTES.notifications}/read`,
        {
          method: "POST",
          headers: { ...fromPages(alice), "content-type": "application/json" },
          body: "{}",
        },
        { peer: ALICE_AT },
      );
    expect((await write()).status).not.toBe(429);
    const refused = await write();
    expect(refused.status).toBe(429);
    // One point is left of six, and four more are four seconds away.
    expect(refused.headers.get("retry-after")).toBe("4");
  });

  it("costs what a file does where a comment carries one, and a write's five where it is words", async () => {
    await h.project(alice, { key: "form", name: "Form", visibility: "workspace" });
    const task = await apiOf(h).sendAs(
      restTaskSchema,
      alice,
      "POST",
      `${projectPath("form")}/tasks`,
      { title: "Hand in the drawing" },
    );
    const says = (body: string | FormData) =>
      guarded.request(
        `${projectPath("form")}/tasks/${task.number}/comments`,
        {
          method: "POST",
          headers: {
            ...fromPages(alice),
            ...(typeof body === "string" ? { "content-type": "application/json" } : {}),
          },
          body,
        },
        { peer: ALICE_AT },
      );
    const next = async () => (await read({ cookie: alice }, ALICE_AT)).status;
    rest();
    expect((await says(JSON.stringify({ body: "Here it is." }))).status).toBe(201);
    // One point is left of six.
    expect(await next()).toBe(200);
    rest();
    const file = { name: "drawing.txt", type: "text/plain", bytes: "a line" };
    expect((await says(formOf({ body: "Here it is." }, [file]))).status).toBe(201);
    // None is: a file is all six and more.
    expect(await next()).toBe(429);
  });

  it("never counts a probe", async () => {
    rest();
    await untilRefused(() => read({ cookie: alice }, ALICE_AT));
    for (let n = 0; n < 30; n += 1) {
      expect((await guarded.request("/healthz", {}, { peer: ALICE_AT })).status).toBe(200);
      expect((await guarded.request("/readyz", {}, { peer: ALICE_AT })).status).toBe(200);
    }
  });
});

describe("the requests at once", () => {
  const together = (path: string, method = "GET") =>
    Promise.all(
      Array.from({ length: 5 }, () =>
        single.request(path, { method, headers: { cookie: alice } }, { peer: ALICE_AT }),
      ),
    ).then((answers) => answers.map((answer) => answer.status).sort());

  it("are held for the API, and not for the files a page is made of, which it asks for together", async () => {
    rest();
    // One is let through, and it ends; the others come while it is being answered.
    expect(await together(REST_ROUTES.me)).toEqual([200, 429, 429, 429, 429]);
    expect(await together("/assets/page.js")).toEqual([200, 200, 200, 200, 200]);
    expect(await together("/assets/page.js", "HEAD")).toEqual([200, 200, 200, 200, 200]);
  });
});

describe("a member and their workspace", () => {
  it("are held apart: a person's own bound, then everybody's", async () => {
    rest();
    expect((await untilRefused(() => read({ cookie: alice }, ALICE_AT))).through).toBe(6);
    // Bob has six of his own, and the workspace four left of its ten.
    expect((await untilRefused(() => read({ cookie: bob }, BOB_AT))).through).toBe(4);
  });

  it("count a person's session and every token of theirs as one member", async () => {
    const theirs = [bearer(token)];
    for (const name of ["one", "two"]) {
      theirs.push(bearer(await apiOf(h).tokenOf(alice, name)));
    }
    rest();
    for (const one of theirs) {
      expect((await read(one, ALICE_AT)).status).toBe(200);
    }
    rest();
    expect((await untilRefused(() => read({ cookie: alice }, ALICE_AT))).through).toBe(6);
    for (const one of theirs) {
      // From another address as well: it is hers wherever it is used.
      expect((await untilRefused(() => read(one, "203.0.113.77"))).through).toBe(0);
    }
    expect((await untilRefused(() => read({ cookie: bob }, BOB_AT))).through).toBe(4);
  });

  it("take nothing of each other by the secrets of a member who was let go", async () => {
    const carol = await h.signIn("carol");
    const theirs: Record<string, string>[] = [{ cookie: carol }];
    for (const name of ["one", "two"]) {
      theirs.push(bearer(await apiOf(h).tokenOf(carol, name)));
    }
    rest();
    for (const one of theirs) {
      expect((await read(one, "203.0.113.3")).status).toBe(200);
    }
    const person = await apiOf(h).idOf(carol);
    const out = await apiOf(h).send(alice, "PATCH", `${REST_ROUTES.people}/${person}`, {
      status: "deactivated",
    });
    expect(out.status).toBe(200);
    // No route looks for anybody for either, so none finds that they are nobody's by now.
    for (const [method, path] of [
      ["GET", "/assets/page.js"],
      ["POST", "/api/v1/nothing"],
    ] as const) {
      rest();
      for (const headers of theirs) {
        await untilRefused(() =>
          guarded.request(path, { method, headers }, { peer: "203.0.113.3" }),
        );
      }
      expect((await untilRefused(() => read({ cookie: alice }, ALICE_AT))).through, path).toBe(6);
      expect((await untilRefused(() => read({ cookie: bob }, BOB_AT))).through, path).toBe(4);
    }
  });

  it("count what a page of somebody else's asks with a person's session as that person's", async () => {
    rest();
    expect((await read({ cookie: bob }, BOB_AT)).status).toBe(200);
    rest();
    const other = await apiOf(h).idOf(alice);
    // A tab that Alice left open, in the browser Bob signed in with after her (ADR-0334).
    const left = () => read({ cookie: bob, [PERSON_HEADER]: other }, BOB_AT);
    for (let n = 0; n < 6; n += 1) {
      expect(await errorOf(await left())).toBe("auth.another_person");
    }
    // Nobody's session it is not: the next request is Bob's own seventh.
    expect((await read({ cookie: bob }, BOB_AT)).status).toBe(429);
  });
});

describe("what presents nothing the console knows", () => {
  it("is counted by its address, and takes nothing from the workspace", async () => {
    rest();
    let made = 0;
    const { through } = await untilRefused(() => {
      made += 1;
      return read(bearer(`made-up-${made}`), "198.51.100.40");
    });
    expect(through).toBe(6);
    // Another address has its own six, and a member all of theirs.
    expect((await read(bearer("made-up"), "198.51.100.41")).status).toBe(200);
    expect((await untilRefused(() => read({ cookie: alice }, ALICE_AT))).through).toBe(6);
    expect((await untilRefused(() => read({ cookie: bob }, BOB_AT))).through).toBe(4);
  });

  it("is held by its address at every route asked before sign-in, a member's session with it or not", async () => {
    rest();
    const json = { "content-type": "application/json" };
    const before: readonly [string, number, (peer: string, more?: object) => Promise<Response>][] =
      [
        [
          "a sign-in's start",
          6,
          (peer, more) =>
            guarded.request(AUTH_ROUTES.login("gh"), { headers: { ...more } }, { peer }),
        ],
        [
          "a sign-in's return",
          6,
          (peer, more) =>
            guarded.request(AUTH_ROUTES.callback("gh"), { headers: { ...more } }, { peer }),
        ],
        [
          "a setup's or an invitation's code",
          6,
          (peer, more) =>
            guarded.request(`${REST_ROUTES.setup}/ABCD-EFGH`, { headers: { ...more } }, { peer }),
        ],
        [
          "a connection begun",
          1,
          (peer, more) =>
            guarded.request(
              REST_ROUTES.connect,
              { method: "POST", headers: { ...json, ...more }, body: "{}" },
              { peer },
            ),
        ],
        [
          "a connection claimed",
          6,
          (peer, more) =>
            guarded.request(
              `${REST_ROUTES.connect}/claim`,
              { method: "POST", headers: { ...json, ...more }, body: '{"secret":"none"}' },
              { peer },
            ),
        ],
      ];
    let n = 0;
    for (const [what, letThrough, ask] of before) {
      n += 1;
      const peer = `198.51.100.${n}`;
      expect((await untilRefused(() => ask(peer))).through, what).toBe(letThrough);
      // A member's session presented with it is counted no other way.
      expect((await ask(peer, { cookie: alice })).status, what).toBe(429);
      // Another address has its own.
      expect((await ask(`198.51.100.${n + 100}`)).status, what).not.toBe(429);
    }
    // And nothing of all that was the workspace's.
    expect((await untilRefused(() => read({ cookie: alice }, ALICE_AT))).through).toBe(6);
    expect((await untilRefused(() => read({ cookie: bob }, BOB_AT))).through).toBe(4);
  });
});

describe("the time a request is on its way to the console", () => {
  it("is nobody's time of answering: files on a slow line keep no other member out, nor their sender", async () => {
    // The figures of deploy/README.md, of which a member has forty seconds a minute.
    const console_ = createHarness(h.testDatabase, {
      ...OPTIONS,
      clock: { now: () => new Date(at) },
      limits: {
        protect: {
          pointsPerMinute: 6000,
          burst: 6000,
          atOnce: 60,
          busyMsPerMinute: 120_000,
          member: { pointsPerMinute: 2000, burst: 2000, atOnce: 30, busyMsPerMinute: 40_000 },
        },
      },
    });
    try {
      const api = apiOf(console_);
      await h.project(alice, { key: "slow", name: "Slow", visibility: "workspace" });
      const board = projectPath("slow");
      const task = await api.sendAs(restTaskSchema, alice, "POST", `${board}/tasks`, {
        title: "Measure the line",
      });
      const run = await api.sendAs(restRunSchema, alice, "POST", `${board}/runs`, {
        taskId: task.id,
      });
      const arrived = Promise.withResolvers<void>();
      const words = new TextEncoder();
      let begun = 0;
      const upload = (name: string) => {
        let first = true;
        return console_.request(
          `${board}/runs/${run.id}/files`,
          {
            method: "POST",
            headers: { ...fromPages(alice), "content-type": "multipart/form-data; boundary=b" },
            duplex: "half",
            body: new ReadableStream<Uint8Array>(
              {
                async pull(controller) {
                  if (first) {
                    first = false;
                    begun += 1;
                    controller.enqueue(
                      words.encode(
                        `--b\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: text/plain\r\n\r\n`,
                      ),
                    );
                    return;
                  }
                  await arrived.promise;
                  controller.enqueue(words.encode(`${name}\r\n--b--\r\n`));
                  controller.close();
                },
              },
              { highWaterMark: 0 },
            ),
          } as RequestInit,
          { peer: ALICE_AT },
        );
      };
      const sending = Array.from({ length: 5 }, (_, n) => upload(`${n}.txt`));
      await vi.waitFor(() => expect(begun).toBe(5));
      // The rest of the five is fifty seconds on its way.
      at += 50_000;
      arrived.resolve();
      expect((await Promise.all(sending)).map((answer) => answer.status)).toEqual([
        201, 201, 201, 201, 201,
      ]);
      const me = (cookie: string, peer: string) =>
        console_.request(REST_ROUTES.me, { headers: { cookie } }, { peer });
      expect((await me(bob, BOB_AT)).status).toBe(200);
      expect((await me(bob, BOB_AT)).status).toBe(200);
      expect((await me(alice, ALICE_AT)).status).toBe(200);
    } finally {
      await console_.close();
    }
  });
});

describe("a flood of refusals", () => {
  it("is one line of the log a minute, with a count, and no line of the access log each", async () => {
    rest();
    // What was refused before is said by whichever request comes next, a probe among them.
    await guarded.request("/healthz", {}, { peer: ALICE_AT });
    rest();
    const from = guarded.logs.length;
    for (let n = 0; n < 60; n += 1) {
      await read({ cookie: alice }, ALICE_AT);
      await read(bearer(token), ALICE_AT);
    }
    const written = guarded.logs.slice(from);
    const said = written.filter((line) => String(line.msg).includes("request.limited"));
    expect(said).toHaveLength(1);
    // What was let through is in the access log as ever; what was refused is not.
    expect(written.filter((line) => line.msg === "request" && line.status === 200)).toHaveLength(6);
    expect(written.filter((line) => line.status === 429)).toEqual([]);
    // A minute later the next request says how many more there were, refused or not.
    at += 60_000;
    await guarded.request("/healthz", {}, { peer: ALICE_AT });
    const later = guarded.logs
      .slice(from)
      .filter((line) => String(line.msg).includes("request.limited"));
    expect(later).toHaveLength(2);
    // All of them were hers, by her session and by her token.
    expect(later[1]?.refused).toEqual({ workspace: 0, member: 113, address: 0 });
    // Nothing of a secret is in any line.
    const all = JSON.stringify(guarded.logs);
    expect(all).not.toContain(token);
    expect(all).not.toContain(alice.slice(alice.indexOf("=") + 1));
  });
});
