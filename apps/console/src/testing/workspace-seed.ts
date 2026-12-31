import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  agentPath,
  REST_ROUTES,
  restAgentInvitationMadeSchema,
  restConnectionSchema,
} from "@skillcdn/console/api";
import { z } from "zod";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { formOf } from "./api.js";
import { tinyPng } from "./picture-bytes.js";
import { pngOf } from "./picture-pixels.js";
import { atWorkspace } from "./workspace-jobs.js";
import { type SignedIn, signedInTo } from "./workspace-people.js";
import type { Deployment } from "./workspaces.js";
import type { Answered, Serving } from "./workspaces-api.js";

// Test support: a workspace with one of everything a board holds (ADR-0371), made over the API at
// its own host, so that two of them can be asked for each other's. Both are given the same words
// for what is found by a name, and each something under names the other has not. Not compiled.

/** The kinds of thing a route is asked for by: what stands for each is a workspace's own. */
export const KINDS = [
  "admin",
  "person",
  "member",
  "newcomer",
  "leaver",
  "agent",
  "login",
  "project",
  "category",
  "ownCategory",
  "team",
  "goal",
  "task",
  "doneTask",
  "reviewTask",
  "run",
  "openRun",
  "decision",
  "openDecision",
  "costDecision",
  "doc",
  "docId",
  "docFile",
  "file",
  "decisionFile",
  "listing",
  "token",
  "otherToken",
  "session",
  "agentSession",
  "environment",
  "transcript",
  "transcriptFile",
  "signalFile",
  "wake",
  "secret",
  "ownSecret",
  "offer",
  "approval",
  "note",
  "notification",
  "connectCode",
  "denyCode",
  "claimSecret",
  "setupCode",
] as const;
export type Kind = (typeof KINDS)[number];

/** What stands for each kind in one workspace, by an id, a key or a code. */
export type Refs = Readonly<Record<Kind, string>>;

/** What stands for each kind and is no workspace's, in the form its own has. */
export const NOBODYS: Refs = {
  admin: randomUUID(),
  person: randomUUID(),
  member: randomUUID(),
  newcomer: randomUUID(),
  leaver: randomUUID(),
  agent: "nowhere",
  login: "nowhere-bot",
  project: "nowhere",
  category: "nowhere",
  ownCategory: "nowhere",
  team: "nowhere",
  goal: randomUUID(),
  task: randomUUID(),
  doneTask: randomUUID(),
  reviewTask: randomUUID(),
  run: randomUUID(),
  openRun: randomUUID(),
  decision: randomUUID(),
  openDecision: randomUUID(),
  costDecision: randomUUID(),
  doc: "nowhere",
  docId: randomUUID(),
  docFile: randomUUID(),
  file: randomUUID(),
  decisionFile: randomUUID(),
  listing: randomUUID(),
  token: randomUUID(),
  otherToken: randomUUID(),
  session: randomUUID(),
  agentSession: randomUUID(),
  environment: randomUUID(),
  transcript: randomUUID(),
  transcriptFile: randomUUID(),
  signalFile: randomUUID(),
  wake: "nowhere",
  secret: "nowhere.key",
  ownSecret: "nowhere.key",
  offer: randomUUID(),
  approval: randomUUID(),
  note: randomUUID(),
  notification: randomUUID(),
  connectCode: "ZZZZ-YYYY",
  denyCode: "ZZZZ-XXXX",
  claimSecret: `cns_c_${randomBytes(32).toString("base64url")}`,
  setupCode: "ZZZZ-WWWW",
};

export interface Seeded {
  readonly row: WorkspaceRow;
  readonly host: string;
  readonly origin: string;
  /** A word every text of this workspace carries, and no address of it. */
  readonly mark: string;
  /** The digest of the picture its project is known by, which is another at each. */
  readonly icon: string;
  /** The digests of the bytes of every picture that was handed in here: its own, and one both have. */
  readonly pictures: readonly string[];
  /** The workspace's administrator, who may do everything a person may. */
  readonly ada: SignedIn;
  /** The agent account, with its runner's session as `command`. */
  readonly mira: SignedIn;
  /** The secret an environment of the account's product signs in as it with (ADR-0390). */
  readonly environment: string;
  /** What a route is asked for at this workspace's own host. */
  readonly refs: Refs;
  /** What another workspace is asked for: this one's own, and never a name both have. */
  readonly only: Refs & { readonly account: string };
}

/** The digest a file is kept under, of its bytes. */
export const sha256Of = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** The value of the secret an account keeps, carrying the workspace's mark: invented, and nobody's. */
export const secretOf = (mark: string): string => `${mark}-not-a-real-password`;

/** What a workspace has under a name both have, and what under one of its own. */
interface Names {
  readonly project: string;
  readonly category: string;
  readonly team: string;
  readonly agent: string;
  readonly login: string;
  readonly doc: string;
  readonly wake: string;
  readonly secret: string;
}
const COMMON: Names = {
  project: "web",
  category: "launch",
  team: "crew",
  agent: "mira",
  login: "mira-bot",
  doc: "guide",
  wake: "daily",
  secret: "site.key",
};
/** The names one workspace alone has: read from its own short name, and carried by no other. */
const namesOf = (slug: string): Names => ({
  project: `${slug}-own`,
  category: `${slug}-kind`,
  team: `${slug}-crew`,
  agent: `${slug}-agent`,
  login: `${slug}-agent-bot`,
  doc: `${slug}-page`,
  wake: `${slug}-wake`,
  secret: `${slug}.own`,
});

/** The pack a workspace's project under the name both have reads its skills from, where the machine serves one. */
export const packOf = (slug: string): string => `/local/${slug}/skills`;

/** The address of something in a project: its key, then each word of the path under it. */
export const inProject = (key: string, ...parts: readonly string[]): string =>
  [REST_ROUTES.projects, key, ...parts]
    .map((part, at) => (at === 0 ? part : encodeURIComponent(part)))
    .join("/");

const withId = z.object({ id: z.string() });
/** What a file was put on, answered whole: the id of the last file of it. */
const lastFileOf = (answered: unknown): string => {
  const { files, artifacts } = z
    .object({ files: z.array(withId).optional(), artifacts: z.array(withId).optional() })
    .parse(answered);
  return (files ?? artifacts ?? []).at(-1)?.id ?? "";
};

/** A form as the bytes a request carries, with the header that says so. */
export async function formBody(
  form: FormData,
): Promise<{ readonly body: Uint8Array; readonly type: string }> {
  const read = new Response(form);
  return {
    body: new Uint8Array(await read.arrayBuffer()),
    type: read.headers.get("content-type") ?? "",
  };
}

/** What a runner says of itself, and what a session of it runs. */
export const RUNNING = {
  product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
  machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
} as const;
export const heartbeatOf = (session: string | null): Record<string, unknown> => ({
  ...RUNNING,
  state: "running",
  reason: "started",
  delivered: 0,
  session,
  runner: "0.9.0",
  offers: { models: ["opus"], efforts: ["high"], steer: true, images: true, resume: true },
  running: { model: null, effort: null },
  // Its messenger refuses it since an hour ago, which stands on the front page of whoever answers for it.
  sources: [
    {
      name: "slack",
      state: "failing",
      reason: "token_refused",
      since: new Date(Date.now() - 3_600_000).toISOString(),
    },
  ],
  usage: [],
  reasonAt: new Date().toISOString(),
  signIn: null,
});
/** An event of a session's transcript, as a runner reports one. */
export const eventOf = (n: number, text: string): Record<string, unknown> => ({
  n,
  kind: "assistant",
  at: new Date().toISOString(),
  text,
});

/**
 * Makes one of everything at `row`'s own host. What is found by a name is made under the names
 * every workspace of a test has, and under names of its own.
 */
export async function seedWorkspace(
  deployment: Deployment,
  serving: Pick<Serving, "ask">,
  row: WorkspaceRow,
): Promise<Seeded> {
  const { host } = row;
  const origin = `https://${host}`;
  const mark = `${row.slug}mark`;
  const own = namesOf(row.slug);
  const ada = await signedInTo(deployment, row);
  const bob = await signedInTo(deployment, row, "bob");
  const newcomer = await signedInTo(deployment, row, "kim");
  const leaver = await signedInTo(deployment, row, "lee");

  const send = async (
    headers: Readonly<Record<string, string>>,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Answered> => {
    const sent =
      body instanceof FormData
        ? await formBody(body)
        : { body: JSON.stringify(body ?? {}), type: "application/json" };
    const answered = await serving.ask(host, path, {
      method,
      headers: { origin, "content-type": sent.type, ...headers },
      body: method === "GET" ? undefined : sent.body,
    });
    if (answered.status >= 300) {
      throw new Error(`${method} ${path} at ${host}: ${answered.status} ${answered.text}`);
    }
    return answered;
  };
  const page = { cookie: ada.cookie };
  const by = (method: string, path: string, body?: unknown): Promise<Answered> =>
    send(page, method, path, body);
  const made = async (path: string, body?: unknown): Promise<string> =>
    withId.parse((await by("POST", path, body)).json()).id;

  /** A picture of the same bytes in every workspace, which is a file of one hash. */
  const picture = { name: `${mark}.png`, type: "image/png", bytes: tinyPng() };
  const text = { name: `${mark}.txt`, type: "text/plain", bytes: `A line of ${mark}.` };

  // What is found by a name, under the names both have and under this one's own.
  const accounts = new Map<string, string>();
  const docIds = new Map<string, string>();
  for (const names of [COMMON, own]) {
    await by("POST", REST_ROUTES.categories, {
      key: names.category,
      name: `${mark} ${names.category}`,
    });
    await by("POST", REST_ROUTES.teams, { key: names.team, name: `${mark} ${names.team}` });
    await by("POST", `${REST_ROUTES.teams}/${names.team}/members`, { personId: bob.id });
    await by("POST", REST_ROUTES.projects, {
      key: names.project,
      name: `${mark} ${names.project}`,
      description: `What ${mark} works on.`,
      skillsAddress: names === COMMON ? packOf(row.slug) : null,
    });
    const account = z.object({ person: withId }).parse(
      (
        await by("POST", REST_ROUTES.agents, {
          host: "gh",
          login: names.login,
          handle: names.agent,
          name: `${mark} ${names.agent}`,
        })
      ).json(),
    );
    accounts.set(names.agent, account.person.id);
    for (const personId of [bob.id, account.person.id]) {
      await by("POST", inProject(names.project, "members"), { personId });
    }
    const page = await by("PUT", inProject(names.project, "docs", names.doc), {
      title: `${mark} guide`,
      body: `How ${mark} does it.`,
    });
    docIds.set(names.doc, withId.parse(page.json()).id);
  }
  const inWeb = (...parts: string[]): string => inProject(COMMON.project, ...parts);
  await by("PUT", inWeb("docs", own.doc), { title: `${mark} own`, body: `Of ${mark} alone.` });
  // A picture of its own: what a picture's bytes carry beside it is taken out, so that whose it
  // is is known by its digest.
  const [red = 0, green = 0] = Buffer.from(row.slug);
  const drawn = { ...picture, bytes: pngOf(32, 32, () => [red, green, 0, 255]) };
  await by("POST", inWeb("icon"), formOf({}, [drawn]));
  const icon = /[0-9a-f]{64}/.exec((await by("GET", inWeb("icon"))).headers.etag ?? "")?.[0] ?? "";
  const docFile = lastFileOf(
    (await by("POST", inWeb("docs", COMMON.doc, "files"), formOf({}, [picture]))).json(),
  );
  await by("PUT", REST_ROUTES.rules, { body: `The rules of ${mark}.` });
  await by("PATCH", REST_ROUTES.workspace, { signInNote: `Ask ${mark}.`, contact: `${mark} desk` });

  // The board: a goal, tasks, a run that is under way and one that ended, words and files.
  const goal = await made(inWeb("goals"), { title: `${mark} goal`, category: COMMON.category });
  const taskOf = (title: string, over: Record<string, unknown> = {}): Promise<string> =>
    made(inWeb("tasks"), { title: `${mark} ${title}`, body: `For ${mark}.`, ...over });
  const mira = await signedInTo(deployment, row, COMMON.login);
  const task = await taskOf("task", {
    goalId: goal,
    category: COMMON.category,
    state: "in_progress",
    workerIds: [ada.id, mira.id],
    reviewerId: ada.id,
  });
  const reviewTask = await taskOf("review", {
    state: "in_review",
    workerIds: [bob.id],
    reviewerId: ada.id,
  });
  const doneTask = await taskOf("done", { goalId: goal, state: "done" });
  await by(
    "POST",
    inWeb("tasks", task, "comments"),
    formOf({ body: `Said at ${mark}.` }, [picture]),
  );
  const run = await made(inWeb("runs"), { taskId: task, agent: "console" });
  await by("POST", inWeb("runs", run, "reports"), { body: `A report of ${mark}.` });
  await by("POST", inWeb("runs", run, "artifacts"), {
    url: `https://example.com/${mark}`,
    label: mark,
  });
  const file = lastFileOf(
    (await by("POST", inWeb("runs", run, "files"), formOf({}, [picture]))).json(),
  );
  await by("POST", inWeb("runs", run, "end"), { status: "finished", summary: `Done at ${mark}.` });
  const openRun = await made(inWeb("runs"), { taskId: task, agent: "console" });
  const asked = {
    question: `Shall ${mark} ship?`,
    body: `Of ${mark}.`,
    options: [{ label: "Yes" }, { label: "No" }],
    taskId: task,
    deciderId: ada.id,
  };
  const decisionMade = (
    await send(
      { authorization: `Bearer ${mira.command}` },
      "POST",
      inWeb("decisions"),
      formOf({ decision: asked }, [picture]),
    )
  ).json();
  const decision = withId.parse(decisionMade).id;
  const decisionFile = lastFileOf(decisionMade);
  const openDecision = withId.parse(
    (
      await send({ authorization: `Bearer ${mira.command}` }, "POST", inWeb("decisions"), asked)
    ).json(),
  ).id;
  // One for a cost, whose answer the account that asked may write down as somebody's.
  const costDecision = withId.parse(
    (
      await send({ authorization: `Bearer ${mira.command}` }, "POST", inWeb("decisions"), {
        ...asked,
        cost: `What ${mark} pays.`,
      })
    ).json(),
  ).id;

  // The agent account: a runner with a session and its transcript, signals, what it keeps.
  const runner = { authorization: `Bearer ${mira.command}` };
  const me = (...parts: string[]): string => agentPath("me", ...parts);
  const transcript = withId.parse(
    (
      await send(runner, "POST", me("sessions"), {
        ...RUNNING,
        model: "opus",
        effort: null,
        resumed: false,
      })
    ).json(),
  ).id;
  await send(runner, "PUT", me("runner"), heartbeatOf(transcript));
  const transcriptFile = withId.parse(
    (await send(runner, "POST", me("sessions", transcript, "files"), formOf({}, [picture]))).json(),
  ).id;
  await send(runner, "POST", me("sessions", transcript, "events"), {
    events: [
      { ...eventOf(1, `${mark} was told.`), kind: "person", files: [transcriptFile] },
      eventOf(2, `${mark} answers.`),
    ],
  });
  const at = new Date(Date.now() + 86_400_000).toISOString();
  for (const names of [COMMON, own]) {
    await send(runner, "PUT", me("secrets", names.secret), { value: secretOf(mark) });
    await send(runner, "POST", me("wakes"), { key: names.wake, at, text: `Look at ${mark}.` });
  }
  const agent = (...parts: string[]): string => agentPath(COMMON.agent, ...parts);
  // The account's second signal, after the console's own first words to it, in every workspace.
  const told = z
    .object({ attachments: z.array(withId).min(1) })
    .parse(
      (
        await by(
          "POST",
          agent("signals"),
          formOf({ signal: { kind: "tell", text: `Hello from ${mark}.` } }, [text]),
        )
      ).json(),
    );
  const offer = await made(agent("secret-offers"), {
    name: "offered.key",
    value: secretOf(mark),
    note: `From ${mark}.`,
  });
  const approval = await made(agent("secret-approvals"), {
    name: COMMON.secret,
    host: "id.example.com",
    within: "store.example.com",
  });
  const invitation = async (handle: string): Promise<string> =>
    restAgentInvitationMadeSchema.parse((await by("POST", agentPath(handle, "invitation"))).json())
      .code;
  const setupCode = await invitation(own.agent);
  // One that stands says who made it, at the account both have by one name.
  await invitation(COMMON.agent);
  await send(runner, "PATCH", agent("settings"), {
    settings: { secrets: { env: { SITE_KEY: own.secret } } },
  });
  await send(runner, "POST", me("listens"), { listens: [{ source: "messenger", place: mark }] });
  await by("PUT", `${REST_ROUTES.notifications}/settings`, {
    kinds: {},
    projectsOff: [own.project],
  });

  // Who comes in, and with what; and who left.
  await by("PATCH", `${REST_ROUTES.people}/${leaver.id}`, { status: "deactivated" });
  const listing = await made(REST_ROUTES.listings, { host: "gh", login: `${row.slug}-next` });
  const tokenMade = async (name: string): Promise<string> =>
    z
      .object({ token: withId })
      .parse((await by("POST", REST_ROUTES.tokens, { name: `${mark} ${name}` })).json()).token.id;
  const token = await tokenMade("token");
  const otherToken = await tokenMade("other");
  const signIns = z.object({ items: z.array(withId.extend({ current: z.boolean() })) });
  const other = await signedInTo(deployment, row);
  const session =
    signIns
      .parse((await send({ cookie: other.cookie }, "GET", REST_ROUTES.sessions)).json())
      .items.find((one) => one.current)?.id ?? "";
  const agentSession =
    signIns.partial().parse((await by("GET", agent("sign-ins"))).json()).items?.[0]?.id ?? "";
  // Its products' sign-ins at the console, one linked and one begun, which are taken where the
  // role that runs accounts is up: it is said to be, for as long as these are made.
  await atWorkspace(deployment, row, (session) =>
    session.query(
      "insert into runner_role (workspace_id, instance, version, heard_at, until) select id, $1, '0.9.0', now(), now() + interval '1 hour' from workspaces",
      [randomUUID()],
    ),
  );
  const invented = `invented-${mark}`;
  await by("POST", agent("product-sign-ins"), {
    driver: "codex-cloud",
    text: JSON.stringify({
      tokens: { id_token: invented, access_token: invented, refresh_token: invented },
    }),
  });
  await by("POST", agent("product-sign-ins", "linking"), { driver: "claude-cloud" });
  await atWorkspace(deployment, row, (session) => session.query("delete from runner_role"));
  const environment = z
    .object({ environment: withId, secret: z.string() })
    .parse((await by("POST", agent("environments"), { name: `${mark} reviews` })).json());
  const connection = async () =>
    restConnectionSchema.parse(
      (await by("POST", REST_ROUTES.connect, { agent: `${mark} laptop` })).json(),
    );
  const connected = await connection();
  const denied = await connection();
  const claimed = await connection();
  const note = z
    .object({ note: withId })
    .parse((await by("POST", REST_ROUTES.packNotes, { body: `A note of ${mark}.` })).json())
    .note.id;

  // What the worker would tell of it, which does not run while a workspace is seeded.
  const notice = await atWorkspace(deployment, row, async (session) =>
    z
      .array(withId)
      .parse(
        (
          await session.query(
            "insert into notifications (workspace_id, person_id, event_id, kind, decision_id, created_at) select workspace_id, $1, id, 'decision', $2, created_at from events where decision_id = $2 order by id limit 1 returning id",
            [ada.id, openDecision],
          )
        ).rows,
      ),
  );

  const refs: Refs = {
    admin: ada.id,
    person: bob.id,
    member: accounts.get(COMMON.agent) ?? "",
    newcomer: newcomer.id,
    leaver: leaver.id,
    agent: COMMON.agent,
    login: COMMON.login,
    project: COMMON.project,
    category: COMMON.category,
    ownCategory: own.category,
    team: COMMON.team,
    goal,
    task,
    doneTask,
    reviewTask,
    run,
    openRun,
    decision,
    openDecision,
    costDecision,
    doc: COMMON.doc,
    docId: docIds.get(COMMON.doc) ?? "",
    docFile,
    file,
    decisionFile,
    listing,
    token,
    otherToken,
    session,
    agentSession,
    environment: environment.environment.id,
    transcript,
    transcriptFile,
    signalFile: told.attachments[0]?.id ?? "",
    wake: COMMON.wake,
    secret: COMMON.secret,
    ownSecret: own.secret,
    offer,
    approval,
    note,
    notification: notice[0]?.id ?? "",
    connectCode: connected.code,
    denyCode: denied.code,
    claimSecret: claimed.secret,
    setupCode,
  };
  for (const [kind, ref] of Object.entries({ ...refs, icon })) {
    if (ref === "") {
      throw new Error(`${row.slug} was seeded with no ${kind}`);
    }
  }
  return {
    row,
    host,
    origin,
    mark,
    icon,
    pictures: [drawn.bytes, picture.bytes].map(sha256Of),
    ada,
    mira,
    environment: environment.secret,
    refs,
    only: { ...refs, ...own, account: mira.id },
  };
}
