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
      expect(said(kind, {}, PROJECT)[0], kind).toBe(`own > project ${PROJECT}`);
    }
  });

  it("is the list of the projects too where it counts what the event is about: the decisions that wait", () => {
    expect(
      EVENT_KINDS.filter(
        (one) =>
          /^(task|decision|run|goal|document)\./.test(one) && said(one, {}, PROJECT).length > 1,
      ),
    ).toEqual(["decision.raised", "decision.answered"]);
    expect(said("decision.raised", {}, PROJECT)).toContain(`projects > project ${PROJECT}`);
  });

  it.each<[string, readonly string[], EventKind, RestEventData]>([
    ["a project's words", ["projects > project P"], "project.updated", { fields: ["name"] }],
    [
      "who may see a project",
      ["projects > project P", "projects > everyone"],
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
      ["projects > project P", "projects > login bob", "me > login bob"],
      "project.member_added",
      { login: "bob" },
    ],
    [
      "a member taken off, who sees it no longer",
      ["projects > project P", "projects > login bob", "me > login bob"],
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
      "one who came",
      ["people > whole", "agents > whole", "me > login bob"],
      "person.joined",
      { login: "bob" },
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
    ["a team", ["teams > whole", "people > whole"], "team.created", {}],
    ["a category", ["categories > everyone"], "category.created", {}],
    ["the workspace's settings", ["me > everyone", "people > everyone"], "workspace.updated", {}],
    ["how an agent stands", ["agents > whole"], "agent.state_changed", { login: "mira" }],
    ["a plugin turned on", ["plugins > everyone"], "plugin.enabled", {}],
    ["a plugin set otherwise", ["plugins > administrators"], "plugin.configured", {}],
    [
      "a role of a plugin given to everyone",
      ["plugins > everyone"],
      "plugin.granted",
      { everyone: true },
    ],
  ])("is told of %s", (_, words, kind, data) => {
    expect(said(kind, data)).toEqual(words);
  });

  it("is something for every kind of event there is, but for a plugin's command, which changes nothing a page shows", () => {
    const silent = EVENT_KINDS.filter((kind) => said(kind).length === 0).filter(
      (kind) => !/^(task|decision|run|goal|document|project)\./.test(kind),
    );
    expect(silent).toEqual(["plugin.command"]);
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
    ["me", []],
    ["agent:mira", []],
    ["plugin:Hello world", []],
    ["plugin:hello\nplugin:other", []],
  ])("is read from %j", (payload, words) => {
    expect(nudgeOf(payload).map(read)).toEqual(words);
  });
});
