import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { REST_ROUTES } from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bearer, boardOf } from "./testing/api.js";
import { type SignedIn, signedInTo } from "./testing/workspace-people.js";
import {
  askingFor,
  CHANGES,
  GIVEN,
  namingOf,
  type Route,
  routesOf,
  shortly,
} from "./testing/workspace-routes.js";
import { type Seeded, seedWorkspace } from "./testing/workspace-seed.js";
import { workspacesOf } from "./testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "./testing/workspaces-api.js";

// What somebody from outside may do who was let in for the organization's skills alone, an agent
// account of another console among them (ADR-0178, ADR-0394): a member in no project, named as
// the keeper, asking with a token. One of everything is seeded, all of it in private projects,
// where people see those they share a project with, as `setting-up.md` of the skill
// `planning-the-board` has an administrator set it up. Every route is asked for what is there,
// and the routes are taken from the app as it is made: a new one that lets this member read or change
// something fails here until somebody says that it may.

const PACKS = mkdtempSync(join(tmpdir(), "console-packs-"));
const pack = join(PACKS, "common", "skills");
mkdirSync(join(pack, "review"), { recursive: true });
mkdirSync(join(pack, "docs"));
writeFileSync(
  join(pack, "SKILLCDN.md"),
  "---\nname: common\ndescription: Skills.\ndocuments:\n  - docs\n---\nBe kind.\n",
);
writeFileSync(
  join(pack, "review", "SKILL.md"),
  "---\nname: review\ndescription: Reviews.\n---\nRead the diff.\n",
);
writeFileSync(join(pack, "docs", "how.md"), "# How\n\n| Who |\n| --- |\n| us |\n");
afterAll(() => rmSync(PACKS, { recursive: true, force: true }));

/** The app whose routes are asked: the one every console serves its board with. */
const board = boardOf(process.env.TEST_DATABASE_URL);
const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme"], {
  environment: {
    SKILLS_DIR: PACKS,
    SKILLS_ADDRESS: "/local/common/skills",
    // Nothing of a test asks a deployment for a pack: a port nobody listens on.
    SKILLCDN_URL: "http://127.0.0.1:9",
    TRUSTED_PROXIES: "127.0.0.1/32",
  },
});
const SEEDING_MS = 300_000;

let serving: Serving;
let acme: Seeded;
let keeper: SignedIn;

const configure = async (patch: Record<string, unknown>): Promise<void> => {
  const answered = await serving.ask(acme.host, REST_ROUTES.workspace, {
    method: "PATCH",
    headers: {
      cookie: acme.ada.cookie,
      origin: acme.origin,
      "content-type": "application/json",
    },
    body: JSON.stringify(patch),
  });
  expect(answered.status, answered.text).toBe(200);
};

beforeAll(async () => {
  serving = await serveWorkspaces(deployment.config);
  await vi.waitFor(async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200), {
    timeout: 60_000,
    interval: 50,
  });
  const [row] = deployment.workspaces;
  if (row === undefined) {
    throw new Error("the deployment was made with no workspace");
  }
  acme = await seedWorkspace(deployment, serving, row);
  keeper = await signedInTo(deployment, row, "pat");
  await configure({ peopleVisibility: "shared_projects", packKeeperId: keeper.id });
}, SEEDING_MS);
afterAll(async () => {
  await serving?.stop();
});

/** Every route a member is asked who they are by, those that read and those that change something. */
const routes = (changing: boolean): readonly Route[] => {
  const found = routesOf(board.app).filter(
    ({ key, method }) =>
      CHANGES.has(method) === changing &&
      GIVEN[key]?.open === undefined &&
      GIVEN[key]?.as !== "nobody",
  );
  expect(found.length, "the routes are read as they are registered").toBeGreaterThan(80);
  return found.sort((a, b) => (GIVEN[a.key]?.turn ?? 0) - (GIVEN[b.key]?.turn ?? 0));
};

/** Asks with the keeper's token, for what the administrator has. */
async function asked(
  route: Route,
  by?: Parameters<typeof askingFor>[3],
): Promise<Answered & { readonly sent: string }> {
  const { asking } = await askingFor(route, acme.refs, acme, by);
  const init = {
    method: asking.method,
    headers: { ...asking.headers, ...bearer(keeper.token) },
    body: asking.body,
  };
  const sent = `${asking.path}\n${asking.body ?? ""}`;
  if (GIVEN[route.key]?.stream !== true) {
    return { ...(await serving.ask(acme.host, asking.path, init)), sent };
  }
  const stream = await serving.open(acme.host, asking.path, init);
  await Promise.race([stream.ended, new Promise((done) => setTimeout(done, 250).unref())]);
  stream.close();
  const text = stream.text();
  return {
    status: stream.status,
    headers: stream.headers,
    text,
    bytes: Buffer.from(text),
    json: () => JSON.parse(text),
    sent,
  };
}

/** What an answer says that is the organization's: each line with its mark, and each thing of it named by its id where the request did not name it. */
function heldBy(answered: Answered & { readonly sent: string }): string[] {
  const texts = answered.text
    .split(/"|\\n/)
    .filter((line) => line.includes(acme.mark))
    .map((line) => line.replaceAll(acme.mark, "acme"));
  const things = Object.entries(acme.refs)
    .filter(([, ref]) => /^[0-9a-f]{8}-/.test(ref))
    .filter(([, ref]) => answered.text.includes(ref) && !answered.sent.includes(ref))
    .map(([kind]) => `<${kind}>`);
  return [...new Set([...texts, ...things])].sort();
}

/** What each route that reads tells the keeper of the organization, by the route; `[]` where it answers with nothing of it. */
async function reading(): Promise<Record<string, string[]>> {
  const told: Record<string, string[]> = {};
  for (const route of routes(false)) {
    for (const by of [undefined, ...namingOf(route)]) {
      const answered = await asked(route, by);
      expect(answered.status, `${route.key}: ${answered.text}`).toBeLessThan(500);
      if (answered.status < 400) {
        told[by === undefined ? route.key : `${route.key}?${by.name}=`] = heldBy(answered);
      }
    }
  }
  return told;
}

/** What it may read, and all the organization says there. */
const READS: Readonly<Record<string, readonly string[]>> = {
  "GET /api/v1/agents": [],
  "GET /api/v1/categories": ["acme acme-kind", "acme launch"],
  "GET /api/v1/changes": [],
  "GET /api/v1/decisions": [],
  "GET /api/v1/me/manager": ["<admin>"],
  "GET /api/v1/notices": [],
  "GET /api/v1/notifications": [],
  "GET /api/v1/notifications/settings": [],
  "GET /api/v1/pack-notes": ["<admin>", "<note>", "A note of acme."],
  "GET /api/v1/people": ["<admin>"],
  "GET /api/v1/people?login=": [],
  "GET /api/v1/plugins": [],
  "GET /api/v1/projects": [],
  "GET /api/v1/rules": ["<admin>", "The rules of acme."],
  "GET /api/v1/rules/versions": ["<admin>"],
  "GET /api/v1/teams": ["acme acme-crew", "acme crew"],
  "GET /api/v1/work": [],
  "GET /api/v1/workspace/skills": [],
  "GET /api/v1/workspace/skills/browse": [],
  "GET /api/v1/workspace/skills/code": [],
  "GET /api/v1/workspace/skills/file": [],
  "GET /api/v1/workspace/skills/find": [],
  "GET /api/v1/workspace/skills/one": [],
  "GET /api/v1/workspace/skills/rows": [],
};

/** What it may read beside, where everyone sees everyone. */
const FEED = [
  "<admin>",
  "<leaver>",
  "<member>",
  "<newcomer>",
  "<person>",
  "acme acme-crew",
  "acme acme-kind",
  "acme crew",
  "acme launch",
  "acme mira",
];
const READS_OF_EVERYONE: Readonly<Record<string, readonly string[]>> = {
  "GET /api/v1/agents": ["<admin>", "<member>", "acme acme-agent", "acme mira"],
  "GET /api/v1/agents/:handle": ["<admin>", "<member>", "acme mira"],
  "GET /api/v1/agents/:handle/secret-offers": [],
  "GET /api/v1/events": FEED,
  "GET /api/v1/events?decision=": FEED,
  "GET /api/v1/events?document=": FEED,
  "GET /api/v1/events?goal=": FEED,
  "GET /api/v1/events?run=": FEED,
  "GET /api/v1/events?task=": FEED,
  "GET /api/v1/people": [
    "<admin>",
    "<leaver>",
    "<listing>",
    "<member>",
    "<newcomer>",
    "<person>",
    "acme acme-agent",
    "acme mira",
  ],
  "GET /api/v1/people?login=": ["<admin>", "<member>", "acme mira"],
  "GET /api/v1/teams": ["<person>", "acme acme-crew", "acme crew"],
};

/** What it may change, and whose that is. */
const CHANGES_OF_ITS_OWN: Readonly<Record<string, string>> = {
  "DELETE /api/v1/me/token": "the token it asks with",
  "PATCH /api/v1/me": "what it is called and how it is shown",
  "POST /api/v1/agents/me/writers": "nothing: a question about accounts at a messenger",
  "POST /api/v1/notifications/read": "its own notifications",
  "POST /api/v1/notices/close": "its own notices",
  "POST /api/v1/pack-notes/:id/close": "a note on the skills it keeps",
};

describe("a member from outside who keeps the organization's skills and is in no project", () => {
  it(
    "reads the pack, the notes on it, the rules and what every member is told, and nothing of a project or of who is in one",
    async () => {
      expect(await reading()).toEqual(READS);
    },
    SEEDING_MS,
  );

  it(
    "reads who is in and what they are called where the workspace shows everyone to everyone",
    async () => {
      await configure({ peopleVisibility: "everyone" });
      const all = await reading();
      await configure({ peopleVisibility: "shared_projects" });
      const more = Object.entries(all).filter(
        ([key, held]) => JSON.stringify(held) !== JSON.stringify(READS[key]),
      );
      expect(Object.fromEntries(more)).toEqual(READS_OF_EVERYONE);
    },
    SEEDING_MS,
  );

  it(
    "changes what is its own and closes notes, and nothing else",
    async () => {
      const done: Record<string, string> = {};
      for (const route of routes(true)) {
        const answered = await asked(route);
        expect(answered.status, `${route.key}: ${answered.text}`).toBeLessThan(500);
        if (answered.status < 400) {
          done[route.key] = CHANGES_OF_ITS_OWN[route.key] ?? shortly(answered);
        }
      }
      expect(done).toEqual(CHANGES_OF_ITS_OWN);
    },
    SEEDING_MS,
  );
});
