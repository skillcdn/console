import {
  pluginPath,
  REST_ROUTES,
  type RestPluginGrant,
  restNotificationsSchema,
  restPluginsSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll } from "vitest";
import { drizzleOf } from "../db/client.js";
import type { NoticeRef } from "../db/queries/plugin-notices.js";
import { people } from "../db/schema.js";
import type { BoardWakes } from "../jobs/board-wakes.js";
import { apiOf, wakesOf } from "./api.js";
import { createFixtureProvider } from "./fixture-provider.js";
import { pluginApiOf, pluginsOn } from "./plugin-console.js";
import { CLUB_PLUGIN_DIR } from "./plugins.js";

// Test support: a board with the club plugin on it and its members in the plugin's roles, and what
// a test of the notices of a plugin (ADR-0337) does with them. Not compiled.

/** Who is on the board of the club, each as a session signs its requests or as their id. */
export interface ClubMembers {
  /** Administers the workspace, and holds no role of the plugin's. */
  readonly alice: string;
  /** Holds the plugin's role `member`, by the grant `bobMember`. */
  readonly bob: string;
  readonly bobId: string;
  readonly bobMember: RestPluginGrant;
  /** Holds the plugin's role `keeper`, and says what the plugin shows. */
  readonly carol: string;
  /** An agent account that holds the plugin's role `member`. */
  readonly mira: string;
  readonly miraId: string;
}

/**
 * The board of a test file, made before its first test on a database of its own and taken away after
 * its last. `members` holds nobody before that: a test file reads it in a `beforeAll` of its own.
 */
export function clubOn(env: Readonly<Record<string, string | undefined>>) {
  const h = pluginsOn(
    env,
    { club: CLUB_PLUGIN_DIR },
    {
      harness: {
        providers: [createFixtureProvider("gh")],
        admins: ["alice"],
        listed: ["alice", "bob", "carol", "dana"],
        live: true,
        feed: { gatherMs: 20, restMs: 50, heartbeatMs: 150, pollMs: 60_000 },
      },
    },
  );
  const { send, readAs, idOf, makeAgent } = apiOf(h);
  const { enable, grantTo, invoked } = pluginApiOf(h);
  let wakes: BoardWakes | undefined;
  const members = {} as { -readonly [Name in keyof ClubMembers]: ClubMembers[Name] };

  beforeAll(async () => {
    const alice = await h.signIn("alice");
    const bob = await h.signIn("bob");
    const carol = await h.signIn("carol");
    const bobId = await idOf(bob);
    const miraId = await makeAgent(alice, { login: "eli", handle: "mira", name: "Mira" });
    const mira = await h.signIn("eli");
    wakes = wakesOf(h, { now: () => new Date() });
    await enable(alice, "club", { consent: ["people:read"] });
    const bobMember = await grantTo(alice, "club", { role: "member", person: bobId });
    await grantTo(alice, "club", { role: "keeper", person: await idOf(carol) });
    await grantTo(alice, "club", { role: "member", person: miraId });
    await wakes.sweep();
    Object.assign(members, { alice, bob, carol, mira, bobId, miraId, bobMember });
  }, 120_000);

  afterAll(async () => {
    await wakes?.close();
  });

  /** One pass that makes the notifications. */
  const sweep = async () => {
    if (wakes === undefined) {
      throw new Error("the board of the club is not made yet");
    }
    await wakes.sweep();
  };

  const whom = (who: readonly string[]) => who.flatMap((id) => ["--who", id]);
  /** What the plugin says of a notice, by a command of its own. */
  const show = (...argv: readonly string[]) => invoked(members.carol, "club", ["show", ...argv]);
  const clear = (...argv: readonly string[]) => invoked(members.carol, "club", ["clear", ...argv]);
  /** Closes a notice, as a member was shown it. */
  const close = (as: string | Record<string, string>, notice: string, occasion = "", item = "") =>
    send(as, "POST", pluginPath("club", "notices", notice, "close"), { item, occasion });
  /** The notices a member is shown, by their keys, in the listing the pages read. */
  const shown = async (as: string) =>
    (await readAs(restPluginsSchema, as, REST_ROUTES.plugins)).items
      .find((plugin) => plugin.key === "club")
      ?.notices?.map((notice) => notice.key);
  /** One pass that tells of the notices, and one that makes the notifications; so long from now. */
  const tell = async (after = 0): Promise<number> => {
    const told = await h.plugins.tellOfNotices(new Date(Date.now() + after));
    await sweep();
    return told;
  };
  /** The notices a member was told of, newest first, and whether each is read. */
  const told = async (as: string) =>
    (await readAs(restNotificationsSchema, as, REST_ROUTES.notifications)).items
      .filter((one) => one.kind === "plugin")
      .map((one) => ({ notice: one.event.data.notice?.key, read: one.readAt !== null }));
  /** A notice of the plugin's, as the database's own calls name it. */
  const refOf = async (notice: string): Promise<NoticeRef> => {
    const [{ workspaceId } = { workspaceId: "" }] = await drizzleOf(h.database)
      .select({ workspaceId: people.workspaceId })
      .from(people)
      .where(eq(people.id, members.bobId));
    return { workspaceId, plugin: "club", notice };
  };

  return { h, members, whom, show, clear, close, shown, tell, told, refOf, sweep };
}
