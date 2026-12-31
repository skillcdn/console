import { readdirSync, readFileSync } from "node:fs";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import type { PersonRecord } from "../db/queries/people.js";
import { decisions, notifications, SESSIONS_MADE_FOR, type SessionMadeFor } from "../db/schema.js";
import type { OperatesDeployment, SignInAccount } from "../ports/operators.js";
import {
  type AccessSettings,
  aboveInLine,
  administers,
  archivesProjects,
  asActedFor,
  configuresPlugins,
  configuresWorkspace,
  decisionAddressedTo,
  decisionAnswerableBy,
  decisionOnPlateOf,
  decisionRaisedBy,
  decisionReachableBy,
  decisionTheirs,
  decisionWaitsFor,
  erasesWithoutWaiting,
  keepsPack,
  listedInPrivateProject,
  mayWorkIn,
  memberOfProject,
  namesManagerOf,
  ofProjectInUse,
  packNoteReadableBy,
  peopleNarrowedFor,
  personFindableBy,
  personVisibleTo,
  pluginEventReadableBy,
  projectInUse,
  projectVisibleTo,
  readsListings,
  readsWorkspaceEvents,
  type SignedInCaller,
  sealsTranscriptOf,
  supervises,
  supervisesMember,
  transcriptConsoleFrom,
  transcriptReadFrom,
} from "./policy.js";

const person = (role: "admin" | "member", id = `id-${role}`): PersonRecord => ({
  id,
  workspaceId: "ws",
  kind: "person",
  host: "gh",
  hostAccountId: id,
  signedIn: true,
  login: role,
  name: undefined,
  avatarUrl: undefined,
  role,
  status: "active",
  source: "listed",
  deactivatedAt: undefined,
  managerId: undefined,
  language: undefined,
  email: undefined,
  handle: undefined,
  title: undefined,
  avatarParts: undefined,
});

const admin = person("admin");
const member = person("member");
const everyone: AccessSettings = { peopleVisibility: "everyone" };
const shared: AccessSettings = { peopleVisibility: "shared_projects" };

/** The SQL a predicate renders, with its parameters, as the database would be asked: in the schema's snake case. */
const render = (predicate: ReturnType<typeof projectVisibleTo>) =>
  new PgDialect({ casing: "snake_case" }).sqlToQuery(predicate);

describe("the policy", () => {
  it("decides who is narrowed, who reads the listings and the workspace's events, and who configures", () => {
    const table: [PersonRecord, AccessSettings, boolean][] = [
      [admin, everyone, false],
      [admin, shared, false],
      [member, everyone, false],
      [member, shared, true],
    ];
    for (const [who, settings, narrowed] of table) {
      expect(peopleNarrowedFor(who, settings)).toBe(narrowed);
      expect(readsListings(who, settings)).toBe(!narrowed);
      expect(readsWorkspaceEvents(who, settings)).toBe(!narrowed);
    }
    expect(administers(admin)).toBe(true);
    expect(administers(member)).toBe(false);
    expect(configuresWorkspace(admin)).toBe(true);
    expect(configuresWorkspace(member)).toBe(false);
  });

  it("has an erasure begin at once for whoever runs the whole console and administers the workspace", async () => {
    const asked: SignInAccount[] = [];
    const operates =
      (answer: boolean): OperatesDeployment =>
      (account) => {
        asked.push(account);
        return Promise.resolve(answer);
      };
    const may = (person: PersonRecord, answer?: boolean, command?: SignedInCaller["command"]) =>
      erasesWithoutWaiting(
        { person, command },
        answer === undefined ? undefined : operates(answer),
      );
    // A console of one workspace is run by its administrators, whoever they are.
    expect(await may(admin)).toBe(true);
    expect(await may({ ...admin, kind: "agent" })).toBe(true);
    expect(await may(member)).toBe(false);
    // Among several it is said of the account they sign in with, a person's or an agent account's.
    const account = { ...admin, host: "google", hostAccountId: "1234" } as const;
    expect(await may(account, true)).toBe(true);
    expect(await may({ ...account, kind: "agent" }, true, { madeFor: null })).toBe(true);
    expect(await may(account, false)).toBe(false);
    expect(asked).toEqual(Array(3).fill({ provider: "google", accountId: "1234" }));
    // Nobody is asked about who does not administer, or is known by no account.
    expect(await may(member, true)).toBe(false);
    expect(await may({ ...admin, hostAccountId: undefined }, true)).toBe(false);
    // Nor for a sign-in somebody else made for them, whatever it was made for, in any console.
    for (const madeFor of [...SESSIONS_MADE_FOR, "another" as SessionMadeFor]) {
      expect(await may(account, true, { madeFor })).toBe(false);
      expect(await may(admin, undefined, { madeFor })).toBe(false);
    }
    expect(asked).toHaveLength(3);
  });

  it("is what a route asks for a role: none compares one itself", () => {
    const routes = new URL("../http/", import.meta.url);
    const comparing = readdirSync(routes)
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .filter((name) =>
        /\.role\s*[!=]==\s*"admin"/.test(readFileSync(new URL(name, routes), "utf8")),
      );
    expect(comparing).toEqual([]);
  });

  it("sees every project as an administrator, and as a member only where the membership condition holds", () => {
    expect(render(projectVisibleTo(admin)).sql).toBe("true");
    const asMember = render(projectVisibleTo(member));
    expect(asMember.sql).toContain(`"projects"."visibility" = 'workspace'`);
    expect(asMember.sql).toContain(`"project_members"."person_id" = $1`);
    expect(asMember.params).toEqual([member.id]);
    // The one condition of membership is the same text wherever it is asked.
    expect(asMember.sql).toBe(render(memberOfProject(member.id)).sql);
  });

  it("tells a member by name of a private project from a member as everyone is of an open one (ADR-0185)", () => {
    const listed = render(listedInPrivateProject(member.id));
    expect(listed.sql).toBe(
      `("projects"."visibility" = 'private' and exists (select 1 from "project_members" where "project_members"."project_id" = "projects"."id" and "project_members"."person_id" = $1))`,
    );
    expect(listed.params).toEqual([member.id]);
    // Membership itself is as it was: everyone of an open project, those listed of a private one.
    expect(render(memberOfProject(member.id)).sql).toContain(
      `"projects"."visibility" = 'workspace'`,
    );
  });

  it("reads every event of a plugin as an administrator, and as a member a visible project's, their own, and the console's word of the plugin", () => {
    expect(render(pluginEventReadableBy(admin)).sql).toBe("true");
    const asMember = render(pluginEventReadableBy(member));
    // An event of a project: by the one condition of seeing a project, the same text.
    expect(asMember.sql).toContain(
      `else exists (select 1 from "projects" where "projects"."id" = "events"."project_id" and ${render(
        projectVisibleTo(member),
      ).sql.replace("$1", "$5")})`,
    );
    // An event of no project: the asker's own doing, or one of the kinds that name nobody, and
    // then only where nobody is named; a kind not listed is not read.
    expect(asMember.sql).toContain(
      `when "events"."project_id" is null then ("events"."actor_id" = $1::uuid or ("events"."actor_id" is null and "events"."kind" in ($2, $3, $4)))`,
    );
    expect(asMember.params).toEqual([
      member.id,
      "plugin.failed",
      "plugin.recovered",
      "plugin.upgraded",
      member.id,
    ]);
    // Whom a plugin acts for is held to a member's standing here too (ADR-0072).
    expect(render(pluginEventReadableBy(asActedFor(admin))).sql).toBe(asMember.sql);
  });

  it("shows everyone unless narrowed, and then only the active people one shares a project with, oneself and the administrators", () => {
    expect(render(personVisibleTo(member, everyone)).sql).toBe("true");
    expect(render(personVisibleTo(admin, shared)).sql).toBe("true");
    const narrowed = render(personVisibleTo(member, shared));
    expect(narrowed.sql).toContain(`"people"."status" = 'active'`);
    expect(narrowed.sql).toContain(`"people"."id" = $1`);
    expect(narrowed.sql).toContain(`"people"."role" = 'admin'`);
    // Both the asker and the person read are held to the membership condition of the same project.
    expect(narrowed.sql.match(/"projects"."visibility" = 'workspace'/g)).toHaveLength(2);
    // Whoever is below the asker in the reporting line, whatever the projects say (ADR-0084).
    expect(narrowed.sql).toContain(render(aboveInLine(member.id)).sql.replace("$1", "$2"));
    expect(narrowed.params).toEqual([member.id, member.id, member.id]);
    // And whom the asker reports to, where they report to someone.
    const reporting = render(personVisibleTo({ ...member, managerId: "id-boss" }, shared));
    expect(reporting.sql).toContain(`"people"."id" = $2`);
    expect(reporting.params).toEqual([member.id, "id-boss", member.id, member.id]);
  });

  it("has an administrator read every note on the pack, the keeper those of the organization's pack and of the projects they see, and anyone else their own (ADR-0178)", () => {
    const ORGANIZATIONS = "/gh/acme/skills";
    // Who keeps the pack: the member the workspace names, and an administrator, who stands in.
    const keeping: [PersonRecord, string | null | undefined, boolean][] = [
      [admin, null, true],
      [admin, member.id, true],
      [member, member.id, true],
      [member, "id-other", false],
      [member, null, false],
      [member, undefined, false],
    ];
    for (const [who, keeperId, keeps] of keeping) {
      expect(keepsPack(who, keeperId)).toBe(keeps);
    }
    expect(render(packNoteReadableBy(admin, null, ORGANIZATIONS)).sql).toBe("true");
    expect(render(packNoteReadableBy(admin, member.id, undefined)).sql).toBe("true");
    // Anyone else: their own, whatever is asked.
    for (const keeperId of [null, undefined, "id-other"]) {
      const own = render(packNoteReadableBy(member, keeperId, ORGANIZATIONS));
      expect(own.sql).toBe(`"pack_notes"."author_id" = $1`);
      expect(own.params).toEqual([member.id]);
    }
    // The keeper: their own, every note on the organization's pack, and one on a pack a project
    // names for itself by the one condition of membership, the same text wherever it is asked.
    const kept = render(packNoteReadableBy(member, member.id, ORGANIZATIONS));
    expect(kept.sql).toBe(
      `("pack_notes"."author_id" = $1 or "pack_notes"."pack" = $2 or exists (select 1 from "projects" where "projects"."id" = "pack_notes"."project_id" and ${render(
        memberOfProject(member.id),
      ).sql.replace("$1", "$3")}))`,
    );
    expect(kept.params).toEqual([member.id, ORGANIZATIONS, member.id]);
    // Where the deployment names no pack, the organization's notes are those on none.
    expect(render(packNoteReadableBy(member, member.id, undefined)).sql).toContain(
      `"pack_notes"."pack" is null or exists`,
    );
    // An agent account in a person's place, and the same answer: the rule reads no kind.
    const agent: PersonRecord = { ...member, kind: "agent", handle: "mira" };
    expect(keepsPack(agent, agent.id)).toBe(true);
    expect(render(packNoteReadableBy(agent, agent.id, ORGANIZATIONS))).toEqual(kept);
  });

  it("answers every rule for an agent account as for a person, a member's and an administrator's alike (ADR-0180)", () => {
    // An agent account in a person's place, in each role, and the same answer: no rule reads the
    // kind to say what a member may do.
    for (const one of [member, admin]) {
      const agent: PersonRecord = { ...one, kind: "agent", handle: "mira" };
      for (const settings of [everyone, shared]) {
        expect(peopleNarrowedFor(agent, settings)).toBe(peopleNarrowedFor(one, settings));
        expect(readsListings(agent, settings)).toBe(readsListings(one, settings));
        expect(readsWorkspaceEvents(agent, settings)).toBe(readsWorkspaceEvents(one, settings));
        expect(render(personVisibleTo(agent, settings))).toEqual(
          render(personVisibleTo(one, settings)),
        );
        for (const owns of [true, false]) {
          expect(render(personFindableBy(agent, settings, owns))).toEqual(
            render(personFindableBy(one, settings, owns)),
          );
        }
      }
      expect(administers(agent)).toBe(administers(one));
      expect(archivesProjects(agent)).toBe(archivesProjects(one));
      expect(configuresWorkspace(agent)).toBe(configuresWorkspace(one));
      expect(configuresPlugins(agent)).toBe(configuresPlugins(one));
      // Whom a plugin acts for is a member, an agent account that administers as a person who does.
      expect(administers(asActedFor(agent))).toBe(false);
      expect(asActedFor(agent).kind).toBe("agent");
      const same: [string, (who: PersonRecord) => ReturnType<typeof projectVisibleTo>][] = [
        ["projectVisibleTo", projectVisibleTo],
        ["pluginEventReadableBy", pluginEventReadableBy],
        ["decisionReachableBy", decisionReachableBy],
        ["decisionAnswerableBy", decisionAnswerableBy],
        ["decisionWaitsFor", decisionWaitsFor],
        ["decisionRaisedBy", decisionRaisedBy],
        ["supervises", supervises],
      ];
      for (const [name, rule] of same) {
        expect(render(rule(agent)), name).toEqual(render(rule(one)));
      }
      // Where a rule takes the member by id or by column, it cannot tell the two apart at all.
      expect(render(mayWorkIn("project-1", agent.id))).toEqual(
        render(mayWorkIn("project-1", one.id)),
      );
      expect(render(decisionOnPlateOf(agent.id))).toEqual(render(decisionOnPlateOf(one.id)));
    }
    // An agent account that administers does: the role says so, and nothing takes it back.
    expect(administers({ ...admin, kind: "agent" })).toBe(true);
    expect(configuresWorkspace({ ...admin, kind: "agent" })).toBe(true);
  });

  it("names the supervisors of an agent account: the administrators, and the line above it (ADR-0084)", () => {
    // An administrator supervises every agent account but themselves, and nobody who is not one.
    const asAdmin = render(supervises(admin));
    expect(asAdmin.sql).toBe(`("people"."kind" = 'agent' and "people"."id" <> $1::uuid)`);
    expect(asAdmin.params).toEqual([admin.id]);
    const above = render(supervises(member));
    expect(above.sql).toContain(`"people"."kind" = 'agent'`);
    // Up the reporting line from the account, to its manager and whoever is above them.
    expect(above.sql).toContain("with recursive above(id) as");
    expect(above.sql).toContain(`select "people"."manager_id" union`);
    expect(above.sql).toContain("above.id = $1::uuid");
    expect(above.params).toEqual([member.id]);
  });

  // The relation whole, a case each (docs/agreement/code.md, "Relations between members"): the
  // line, by what was read of it, and the administrators, out of the line and in it; and of an
  // agent account that administers, another account and itself.
  const mira: PersonRecord = { ...member, id: "id-mira", kind: "agent", handle: "mira" };
  const otis: PersonRecord = { ...member, id: "id-otis", kind: "agent", handle: "otis" };
  /** The member as one who reports to `manager`. */
  const under = (one: PersonRecord, manager: PersonRecord): PersonRecord => ({
    ...one,
    managerId: manager.id,
  });

  it("has an account's manager supervise it", () => {
    expect(supervisesMember(member, under(mira, member), true)).toBe(true);
  });

  it("has whoever is above an account's manager supervise it, at any level", () => {
    // The line was climbed by whoever asks: `above` is true for the manager's manager too.
    expect(supervisesMember(person("member", "id-boss"), mira, true)).toBe(true);
  });

  it("has an administrator out of the line supervise an account", () => {
    expect(supervisesMember(admin, mira, false)).toBe(true);
  });

  it("has an administrator in the line supervise an account", () => {
    expect(supervisesMember(admin, under(mira, admin), true)).toBe(true);
  });

  it("has neither a report of an account nor a report's report supervise it", () => {
    // Below the account, at any depth, is not above it: the line says no, and nothing else says yes.
    expect(supervisesMember(under(member, mira), mira, false)).toBe(false);
    expect(supervisesMember(person("member", "id-below"), mira, false)).toBe(false);
    expect(supervisesMember(under(otis, mira), mira, false)).toBe(false);
  });

  it("supervises no person, whoever asks", () => {
    expect(supervisesMember(admin, member, false)).toBe(false);
    expect(supervisesMember(admin, under(member, admin), true)).toBe(false);
  });

  it("has an agent account that administers supervise another account, out of its line and in it (ADR-0180)", () => {
    const keeper: PersonRecord = { ...otis, role: "admin" };
    expect(supervisesMember(keeper, mira, false)).toBe(true);
    expect(supervisesMember(keeper, under(mira, keeper), true)).toBe(true);
    // As a query asks it: every agent account but the one that asks.
    const asked = render(supervises(keeper));
    expect(asked.sql).toBe(`("people"."kind" = 'agent' and "people"."id" <> $1::uuid)`);
    expect(asked.params).toEqual([keeper.id]);
  });

  it("has no account supervise itself, one that administers among them (ADR-0180)", () => {
    const keeper: PersonRecord = { ...otis, role: "admin" };
    expect(supervisesMember(keeper, keeper, false)).toBe(false);
    // Whatever was read of the line: nobody is above themselves.
    expect(supervisesMember(keeper, keeper, true)).toBe(false);
    expect(supervisesMember(mira, mira, false)).toBe(false);
  });

  it("has an administrator name whom a member reports to, and no account its own (ADR-0180)", () => {
    const keeper: PersonRecord = { ...otis, role: "admin" };
    // An administrator who is a person: anyone's, their own among them, since nobody supervises a person.
    expect(namesManagerOf(admin, mira.id)).toBe(true);
    expect(namesManagerOf(admin, member.id)).toBe(true);
    expect(namesManagerOf(admin, admin.id)).toBe(true);
    // An account that administers: another account's and a person's, never its own, which
    // would choose who supervises it.
    expect(namesManagerOf(keeper, mira.id)).toBe(true);
    expect(namesManagerOf(keeper, member.id)).toBe(true);
    expect(namesManagerOf(keeper, keeper.id)).toBe(false);
    // Nobody who does not administer, an account's own manager among them.
    expect(namesManagerOf(member, under(mira, member).id)).toBe(false);
    expect(namesManagerOf(mira, mira.id)).toBe(false);
  });

  it("has an administrator seal an event of another account's transcript, and never of its own (ADR-0180)", () => {
    const keeper: PersonRecord = { ...otis, role: "admin" };
    expect(sealsTranscriptOf(admin, mira.id)).toBe(true);
    expect(sealsTranscriptOf(keeper, mira.id)).toBe(true);
    expect(sealsTranscriptOf(keeper, keeper.id)).toBe(false);
    // Its manager, who supervises it and reads its transcript, seals nothing.
    expect(sealsTranscriptOf(member, under(mira, member).id)).toBe(false);
    expect(sealsTranscriptOf(mira, mira.id)).toBe(false);
  });

  // Who reads which event of an account's transcript (ADR-0230): whoever reads the account's
  // transcript at all, a supervisor or the account itself, reads an event of today; an event of
  // eight days ago, an administrator alone; one of thirty-one days ago, nobody through the console.
  describe("the age of an event of a transcript an asker reads (ADR-0230)", () => {
    const NOW = new Date("2031-06-15T12:00:00.000Z");
    const DAY = 86_400_000;
    const AGES = { today: 0, eightDaysAgo: 8, thirtyOneDaysAgo: 31 } as const;
    /** Which of an event of each age `reader` reads of `account`'s transcript, `above` as the line was read. */
    const readOf = (reader: PersonRecord, account: PersonRecord, above: boolean) => {
      const reads = supervisesMember(reader, account, above) || reader.id === account.id;
      const from = transcriptReadFrom(reader, NOW);
      return Object.fromEntries(
        Object.entries(AGES).map(([age, days]) => [
          age,
          reads && new Date(NOW.getTime() - days * DAY) >= from,
        ]),
      );
    };
    const lastWeek = { today: true, eightDaysAgo: false, thirtyOneDaysAgo: false };
    const lastMonth = { today: true, eightDaysAgo: true, thirtyOneDaysAgo: false };
    const keeper: PersonRecord = { ...otis, role: "admin" };

    it("has an account's manager read its last week alone", () => {
      expect(readOf(member, under(mira, member), true)).toEqual(lastWeek);
    });

    it("has whoever is above the manager read its last week alone", () => {
      expect(readOf(person("member", "id-boss"), mira, true)).toEqual(lastWeek);
    });

    it("has an administrator out of the line read its last thirty days", () => {
      expect(readOf(admin, mira, false)).toEqual(lastMonth);
    });

    it("has an administrator in the line read its last thirty days", () => {
      expect(readOf(admin, under(mira, admin), true)).toEqual(lastMonth);
    });

    it("has the account read its own last week alone", () => {
      expect(readOf(mira, mira, false)).toEqual(lastWeek);
    });

    it("has an account that administers read another's last thirty days, and its own as far (ADR-0180)", () => {
      expect(readOf(keeper, mira, false)).toEqual(lastMonth);
      // Its own by being itself, which nobody supervises; as far back as its role reads.
      expect(supervisesMember(keeper, keeper, false)).toBe(false);
      expect(readOf(keeper, keeper, false)).toEqual(lastMonth);
    });

    it("has nobody read an event past thirty days through the console", () => {
      expect(transcriptConsoleFrom(NOW)).toEqual(transcriptReadFrom(admin, NOW));
      expect(transcriptReadFrom(member, NOW).getTime()).toBe(NOW.getTime() - 7 * DAY);
      expect(transcriptConsoleFrom(NOW).getTime()).toBe(NOW.getTime() - 30 * DAY);
    });

    it("has neither a report of the account nor whoever does not supervise it read any of it", () => {
      const none = { today: false, eightDaysAgo: false, thirtyOneDaysAgo: false };
      expect(readOf(under(member, mira), mira, false)).toEqual(none);
      expect(readOf(otis, mira, false)).toEqual(none);
    });
  });

  it("lets an owner find anyone active by login when narrowed, and everyone else only whom they see", () => {
    expect(render(personFindableBy(member, everyone, false)).sql).toBe("true");
    expect(render(personFindableBy(member, shared, true)).sql).toBe(`"people"."status" = 'active'`);
    expect(render(personFindableBy(member, shared, false)).sql).toBe(
      render(personVisibleTo(member, shared)).sql,
    );
  });

  it("reaches a decision past its project for whom it is addressed to, who raised it, and, for a plugin's, whoever manages a decider (ADR-0068)", () => {
    expect(render(decisionReachableBy(admin)).sql).toBe("true");
    expect(render(decisionAnswerableBy(admin)).sql).toBe("true");
    const addressed = render(decisionAddressedTo(member.id));
    expect(addressed.sql).toContain(`any("decisions"."decider_ids")`);
    expect(addressed.sql).toContain(`"decisions"."decider_id" = $2::uuid`);
    const reach = render(decisionReachableBy(member));
    expect(reach.sql).toContain(`"decisions"."raised_by_id" = $1::uuid`);
    expect(reach.sql).toContain(
      render(decisionAddressedTo(member.id))
        .sql.replace("$1", "$2")
        .replace("$2::uuid)", "$3::uuid)"),
    );
    // A plugin's decision alone climbs the reporting line, and the climb ends where the line does.
    expect(reach.sql).toContain(`"plugin_links"."target_kind" = 'decision'`);
    expect(reach.sql).toContain("with recursive above(id) as");
    expect(reach.sql).toContain(`"people"."manager_id" is not null`);
    // A person's own decision only while they are a member of its project (ADR-0077).
    expect(reach.sql).toContain(`"projects"."id" = "decisions"."project_id"`);
    expect(reach.sql).toContain(`"projects"."visibility" = 'workspace'`);
    // One an agent account wrote their answer down to, and none they answered themselves, while
    // they supervise that account or are named for its costs and do not report to it (ADR-0374).
    const said = reach.sql.slice(reach.sql.indexOf(`or ("decisions"."answer_relayed"`));
    expect(said).toContain(
      `or ("decisions"."answer_relayed" and "decisions"."answered_by_id" = $6::uuid and exists (select 1 from "people" where "people"."id" = "decisions"."raised_by_id" and (`,
    );
    expect(said).toContain(`"agent_settings"."settings"->'costs' ? $8::text) and not exists (`);
    expect(reach.params).toEqual(Array(9).fill(member.id));
    // By this alone they do not read what followed.
    const theirs = render(decisionTheirs(member));
    expect(theirs.sql).not.toContain("answer_relayed");
    expect(reach.sql.startsWith(`(${theirs.sql} or `)).toBe(true);
    // Answering from outside the project is for those addressed and those above them, never for the raiser alone.
    const answer = render(decisionAnswerableBy(member));
    expect(answer.sql).not.toContain("raised_by_id");
    expect(answer.sql).toContain("with recursive above(id) as");
    expect(answer.sql).toContain(`"projects"."id" = "decisions"."project_id"`);
    expect(answer.params).toEqual([member.id, member.id, member.id, member.id]);
  });

  it("keeps a person's own decision in its project: whom it is addressed to and who raised it find it while they are in it (ADR-0077)", () => {
    const mine = render(decisionWaitsFor(member));
    expect(mine.sql).toContain(render(decisionAddressedTo(member.id)).sql);
    expect(mine.sql).toContain(`"plugin_links"."target_kind" = 'decision'`);
    expect(mine.sql).toContain(`"projects"."visibility" = 'workspace'`);
    expect(mine.params).toEqual([member.id, member.id, member.id]);
    const raised = render(decisionRaisedBy(member));
    expect(raised.sql).toContain(`"decisions"."raised_by_id" = $1::uuid`);
    expect(raised.sql).toContain(`"projects"."visibility" = 'workspace'`);
    // An administrator may work in every project: theirs wherever it is, in a project in use
    // (ADR-0193), which is the one thing asked of theirs.
    const inUse = render(ofProjectInUse(decisions.projectId)).sql;
    expect(render(decisionWaitsFor(admin)).sql).toBe(
      `(${render(decisionAddressedTo(admin.id)).sql} and ${inUse})`,
    );
    expect(render(decisionRaisedBy(admin)).sql).toBe(
      `("decisions"."raised_by_id" = $1::uuid and ${inUse})`,
    );
  });

  it("holds whom a plugin acts for to a member's standing, and what it answers for them to their plate (ADR-0072)", () => {
    const acted = asActedFor(admin);
    expect(administers(acted)).toBe(false);
    expect(acted.id).toBe(admin.id);
    expect(render(projectVisibleTo(acted)).sql).toBe(render(projectVisibleTo(member)).sql);
    expect(peopleNarrowedFor(acted, shared)).toBe(true);
    expect(asActedFor(member)).toBe(member);
    // The plate is the same for an administrator as for anyone: addressed to them, or a plugin's
    // addressed to someone they manage; never `true`.
    const plate = render(decisionOnPlateOf(admin.id));
    expect(plate.sql).toBe(render(decisionAnswerableBy(member)).sql);
    expect(plate.params).toEqual([admin.id, admin.id, admin.id, admin.id]);
  });

  it("lets an active administrator or member of the project work in it, and nobody else", () => {
    const rendered = render(mayWorkIn("project-1", "person-1"));
    expect(rendered.sql).toContain(`"people"."status" = 'active'`);
    expect(rendered.sql).toContain(`"people"."role" = 'admin'`);
    expect(rendered.sql).toContain(render(memberOfProject("person-1")).sql.replace("$1", "$3"));
    expect(rendered.params).toEqual(["person-1", "project-1", "person-1", "person-1"]);
    // And nobody in a project that is archived (ADR-0193), an administrator among them: the
    // condition stands beside who they are, not under it.
    expect(rendered.sql).toContain(
      `"projects"."id" = $2 and "projects"."archived_at" is null and (`,
    );
  });

  it("tells a project in use from an archived one, and has an administrator alone archive one (ADR-0193)", () => {
    expect(render(projectInUse()).sql).toBe(`"projects"."archived_at" is null`);
    // A row of another table is of a project in use where its project is not archived, and
    // where it names no project at all.
    expect(render(ofProjectInUse(notifications.projectId)).sql).toBe(
      `not exists (select 1 from "projects" where "projects"."id" = "notifications"."project_id" and "projects"."archived_at" is not null)`,
    );
    // No decision of an archived project is on a plate, an administrator's neither.
    for (const who of [admin, member]) {
      for (const rule of [
        decisionWaitsFor(who),
        decisionRaisedBy(who),
        decisionOnPlateOf(who.id),
      ]) {
        expect(render(rule).sql).toContain(`"projects"."archived_at" is not null`);
      }
    }
    // Reading one where it is asks nothing of the kind: its record stays.
    expect(render(decisionReachableBy(member)).sql).not.toContain("archived_at");
    // Seeing a project says nothing of its being in use: an archived one is seen as before.
    expect(render(projectVisibleTo(member)).sql).not.toContain("archived_at");
    expect(render(projectVisibleTo(admin)).sql).toBe("true");
    const table: [PersonRecord, boolean][] = [
      [admin, true],
      [member, false],
      // By the role alone, a person's or an agent account's (ADR-0180).
      [{ ...admin, kind: "agent", handle: "mira" }, true],
      [{ ...member, kind: "agent", handle: "mira" }, false],
      // An owner of the project is a member of the workspace here: what they are in a project
      // gives them nothing of this.
      [{ ...member, id: "id-owner" }, false],
    ];
    for (const [who, may] of table) {
      expect(archivesProjects(who), `${who.kind} ${who.role}`).toBe(may);
    }
  });
});
