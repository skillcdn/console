import { EVENT_KINDS, type EventKind, type RestEventData } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import type { ChangeRecord } from "../db/queries/changes.js";
import { type Hearer, nudgeOf, type Word, wordsOf } from "./changes.js";

const PROJECT = "0199c4d8-0000-7000-8000-000000000001";
const PERSON = "0199c4d8-0000-7000-8000-000000000002";

const change = (kind: EventKind, data: RestEventData = {}, projectId?: string): ChangeRecord => ({
  id: 1,
  kind,
  projectId,
  decisionId: undefined,
  data,
});

/** A word as it reads in the tables below: the name, or `own`, and who hears it. */
const read = ({ name = "own" as never, to }: Word): string => {
  const who = (hearer: Hearer) =>
    typeof hearer === "string" ? hearer : Object.entries(hearer).flat().join(" ");
  return `${name} > ${who(to)}`;
};
const said = (...args: Parameters<typeof change>) => wordsOf(change(...args)).map(read);

describe("what an event says changed", () => {
  it("is the project's own, to whoever sees the project, for everything on its board", () => {
    for (const kind of EVENT_KINDS.filter((one) =>
      /^(task|decision|run|goal|document)\./.test(one),
    )) {
      expect(said(kind, {}, PROJECT), kind).toEqual([`own > project ${PROJECT}`]);
    }
  });

  it.each<[string, readonly string[], EventKind, RestEventData]>([
    ["a project's words", ["projects > project P"], "project.updated", { fields: ["name"] }],
    [
      "who may see a project",
      ["projects > project P", "projects > everyone", "me > everyone", "plugins > everyone"],
      "project.updated",
      { fields: ["visibility"] },
    ],
    [
      "a project put away, whose decisions wait for nobody",
      ["projects > project P", "me > project P"],
      "project.updated",
      { archived: true },
    ],
    [
      "a member listed, who sees it from now on",
      ["projects > project P", "projects > login bob", "me > login bob", "plugins > login bob"],
      "project.member_added",
      { login: "bob" },
    ],
    [
      "a member taken off, who sees it no longer",
      ["projects > project P", "projects > login bob", "me > login bob", "plugins > login bob"],
      "project.member_removed",
      { login: "bob" },
    ],
  ])("is told of %s", (_, words, kind, data) => {
    expect(said(kind, data, PROJECT).map((word) => word.replace(PROJECT, "P"))).toEqual([
      "own > project P",
      ...words,
    ]);
  });

  it.each<[string, readonly string[], EventKind, RestEventData]>([
    [
      "one who came, by whom nobody manages anybody yet",
      ["people > whole", "agents > whole", "me > login bob"],
      "person.joined",
      { login: "bob" },
    ],
    [
      "one who is out, whom somebody managed",
      ["people > whole", "agents > whole", "me > login bob", "plugins > everyone"],
      "person.deactivated",
      { login: "bob" },
    ],
    [
      "one who is back",
      ["people > whole", "agents > whole", "me > login bob", "plugins > everyone"],
      "person.reactivated",
      { login: "bob" },
    ],
    [
      "what a member does, by which nobody manages them",
      ["people > whole", "agents > whole", "me > login bob"],
      "person.updated",
      { login: "bob", fields: ["title"] },
    ],
    [
      "one an administrator lists by login, whom nobody manages before they come",
      ["people > whole", "agents > whole", "me > login bob"],
      "person.listed",
      { login: "bob" },
    ],
    [
      "an agent account that is made, with whoever manages it",
      ["people > whole", "agents > whole", "me > login acme-mira", "plugins > everyone"],
      "person.listed",
      { login: "acme-mira", handle: "mira" },
    ],
    [
      "a member who becomes an agent account, with whoever manages it",
      ["people > whole", "agents > whole", "me > login bob", "plugins > everyone"],
      "person.updated",
      { login: "bob", handle: "bob", fields: ["kind"] },
    ],
    [
      "another role, by which a member sees more or less",
      [
        "people > whole",
        "agents > whole",
        "me > login bob",
        "projects > login bob",
        "people > login bob",
        "teams > login bob",
        "agents > login bob",
        "plugins > login bob",
      ],
      "person.role_changed",
      { login: "bob" },
    ],
    [
      "whom a member reports to, by whom a role of a plugin may be held and was held before",
      ["people > whole", "agents > whole", "me > login bob", "plugins > everyone"],
      "person.manager_changed",
      { login: "bob", manager: "carol" },
    ],
    [
      "a member who reports to nobody any more",
      ["people > whole", "agents > whole", "me > login bob", "plugins > everyone"],
      "person.manager_changed",
      { login: "bob", manager: null },
    ],
    [
      "an erasure that was asked for, which whoever administers alone reads",
      ["people > administrators", "agents > administrators"],
      "person.erasure_asked",
      { login: "bob", personId: PERSON },
    ],
    [
      "an erasure that was called off",
      ["people > administrators", "agents > administrators"],
      "person.erasure_called_off",
      { login: "bob", personId: PERSON },
    ],
    ["a team", ["teams > whole", "people > whole"], "team.created", {}],
    [
      "one who joined a team, with the roles it was given",
      ["teams > whole", "people > whole", "plugins > login bob"],
      "team.member_added",
      { login: "bob" },
    ],
    ["a category", ["categories > everyone"], "category.created", {}],
    ["the workspace's settings", ["me > everyone", "people > everyone"], "workspace.updated", {}],
    ["how an agent stands", ["agents > whole"], "agent.state_changed", { login: "mira" }],
    ["a plugin turned on", ["plugins > everyone"], "plugin.enabled", {}],
    ["a plugin set otherwise", ["plugins > administrators"], "plugin.configured", {}],
    [
      "a capability turned on or off, by which a page may be there or not",
      ["plugins > everyone"],
      "plugin.configured",
      { capabilities: ["outbound:webrtc"] },
    ],
    [
      "a notice of a plugin that members were told of",
      ["plugins > everyone"],
      "plugin.notified",
      {},
    ],
    [
      "a role of a plugin given to everyone",
      ["plugins > everyone"],
      "plugin.granted",
      { everyone: true },
    ],
    [
      "a role of a plugin given to a member",
      ["plugins > administrators", "plugins > login bob"],
      "plugin.granted",
      { role: "editor", login: "bob", everyone: false },
    ],
    [
      "one taken from a team, whose members the event does not name",
      ["plugins > everyone"],
      "plugin.revoked",
      { role: "editor", team: "Design", everyone: false },
    ],
    [
      "one given to a project's members, whom the event does not name either",
      ["plugins > everyone"],
      "plugin.granted",
      { role: "editor", key: "web", name: "The web app", everyone: false },
    ],
    [
      "one given to a plugin, which is no member's",
      ["plugins > administrators"],
      "plugin.granted",
      { role: "editor", grantee: "hello", everyone: false },
    ],
  ])("is told of %s", (_, words, kind, data) => {
    expect(said(kind, data)).toEqual(words);
  });

  it("is the account's own page's, whatever is said of a member who may be one, but what that page does not say", () => {
    for (const kind of EVENT_KINDS) {
      const page = said(kind, { login: "bob", personId: PERSON }).filter((word) =>
        word.startsWith("own > account"),
      );
      // That an erasure waits is an administrator's to read, on the list of the members.
      expect(page, kind).toEqual(
        /^(person|agent)\.(?!erasure_)/.test(kind) ? [`own > account ${PERSON}`] : [],
      );
    }
  });

  it("is something for every kind of event there is, but for a plugin's command, the round of a person who keeps the skills and what the console tells of itself, which change nothing a page shows", () => {
    const silent = EVENT_KINDS.filter((kind) => said(kind).length === 0).filter(
      (kind) => !/^(task|decision|run|goal|document|project)\./.test(kind),
    );
    expect(silent.sort()).toEqual([
      "plugin.command",
      "workspace.notes_waiting",
      "workspace.notified",
    ]);
  });
});

describe("what a notification says beyond that the board changed", () => {
  it.each<[string, readonly string[]]>([
    ["", []],
    [`${PERSON} me`, [`me > person ${PERSON}`]],
    [`${PERSON} me tokens`, [`me > person ${PERSON}`, `tokens > person ${PERSON}`]],
    [`agent:${PERSON}`, [`own > account ${PERSON}`]],
    ["plugin:hello", ["plugin:hello > plugin hello"]],
    // Any role of the database may send one: whatever is not one of these says that the board changed.
    [PERSON, []],
    [`${PERSON} projects`, []],
    [`${PERSON} me projects`, []],
    [
      `${PERSON} me tokens plugins`,
      ["me", "tokens", "plugins"].map((one) => `${one} > person ${PERSON}`),
    ],
    ["me", []],
    ["agent:mira", []],
    ["plugin:Hello world", []],
    ["plugin:hello\nplugin:other", []],
  ])("is read from %j", (payload, words) => {
    expect(nudgeOf(payload).map(read)).toEqual(words);
  });

  it("is no list of names that says more than there are, which the console sends none of", () => {
    expect(nudgeOf(`${PERSON}${" me".repeat(2_000)}`)).toEqual([]);
  });
});
