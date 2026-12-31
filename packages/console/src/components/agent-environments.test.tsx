import { describe, expect, it } from "vitest";
import type { RestAgentEnvironment } from "../agent-environment.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawer, drawnIn, textOf } from "../testing/drawing.js";
import { ALICE } from "../testing/fixtures.js";
import {
  AgentEnvironments,
  type AgentEnvironmentsProps,
  environmentLines,
  PlaceVariables,
} from "./agent-environments.js";

// The environments an agent account's command is signed in at, as its page shows them: the one
// just made with what is put there, this once, and nothing of a secret in any other.

const nothing = () => undefined;
const page = (props: Partial<AgentEnvironmentsProps> = {}, pack = ENGLISH) =>
  drawnIn(
    pack,
    <AgentEnvironments
      environments={[]}
      changes
      onMake={nothing}
      onDone={nothing}
      onEnd={nothing}
      {...props}
    />,
  );
const { environments: words } = ENGLISH.messages.agents.page.settings;
const cloud: RestAgentEnvironment = {
  id: "0193a2b4-0000-7000-8000-000000000001",
  name: "Reviews",
  createdAt: "2026-11-01T09:00:00.000Z",
  expiresAt: "2027-01-30T09:00:00.000Z",
  lastUsedAt: null,
  madeBy: ALICE,
  standing: "good",
};

describe("the environments an agent account's command is signed in at", () => {
  it("lists each with its end and when it was last used, and lets who may end one", () => {
    const text = textOf(
      page({
        environments: [
          cloud,
          { ...cloud, id: cloud.id.replace(/1$/, "2"), name: "Docs", lastUsedAt: cloud.createdAt },
        ],
      }),
    );
    expect(text).toContain("Reviews");
    expect(text).toContain("Docs");
    expect(text).toContain(words.neverUsed);
    expect(text).toContain(words.lastUsed);
    expect(text.split(words.end)).toHaveLength(3);
    expect(text).toContain(words.make);
  });

  it("says who made each, and of one whose maker supervises the account no more that it is good no more", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const its = pack.messages.agents.page.settings.environments;
      const good = textOf(page({ environments: [cloud] }, pack));
      expect(good).toContain(its.madeBy(ALICE.name ?? ""));
      expect(good).toContain(its.until);
      expect(good).not.toContain(its.left);
      const left = textOf(page({ environments: [{ ...cloud, standing: "left" }] }, pack));
      expect(left).toContain(its.off);
      expect(left).toContain(its.left);
      expect(left).not.toContain(its.until);
      expect(left).toContain(its.end);
    }
  });

  it("offers a reader who may change nothing no button and no form", () => {
    const html = page({ environments: [cloud], changes: false });
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<form");
    expect(textOf(html)).toContain("Reviews");
  });

  it("shows what is put into the one just made, in the place of the form", () => {
    const secret = `cns_a_${"x".repeat(43)}`;
    const made = { environment: cloud, url: "https://console.example.com", secret };
    for (const pack of [ENGLISH, KOREAN]) {
      const html = page({ environments: [cloud], made }, pack);
      expect(textOf(html)).toContain("CONSOLE_URL=https://console.example.com");
      // People send pictures of this page: what it is shows, and nothing of it is in the page.
      expect(textOf(html)).toContain("CONSOLE_TOKEN=cns_a_•••••• NODE_USE_ENV_PROXY=1");
      expect(html).not.toContain("xx");
      expect(textOf(html)).toContain(pack.messages.common.uncover);
      expect(html).not.toContain("<form");
    }
    // The others are no secret: the command goes by the proxy such a machine has, and Node.js says nothing of it.
    expect(environmentLines(made).split("\n").slice(2)).toEqual([
      "NODE_USE_ENV_PROXY=1",
      "NODE_NO_WARNINGS=1",
    ]);
    expect(page({ environments: [cloud] })).not.toContain("cns_a_");
  });
});

describe("the variables of the place an account is set up at", () => {
  const its = ENGLISH.messages.agents.page.cloud.place;
  const drawPlace = drawer(PlaceVariables, { environments: [], changes: true, onMake: nothing });

  it("are made by one press with nothing to fill in, and say when they were where they are there", () => {
    expect(textOf(drawPlace({})).trim()).toBe(its.make);
    const again = textOf(drawPlace({ environments: [cloud] }));
    expect(again).toContain(its.made);
    expect(again).toContain(its.again);
    // A press ends the ones that were never used, which may stand in the environment by now.
    expect(again).toContain(its.anew);
    const read = drawPlace({ environments: [cloud], changes: false });
    expect(textOf(read)).not.toContain(its.anew);
    expect(textOf(drawPlace({}))).not.toContain(its.anew);
    // One that lets nobody in any more is none, and whoever may make none is offered no press.
    expect(textOf(drawPlace({ environments: [{ ...cloud, standing: "left" }] })).trim()).toBe(
      its.make,
    );
    expect(drawPlace({ environments: [cloud], changes: false })).not.toContain("<button");
  });

  it("are shown as they are put there with the token covered, and with whose they are to be", () => {
    const secret = `cns_a_${"x".repeat(43)}`;
    const made = { environment: cloud, url: "https://console.example.com", secret };
    const page = drawPlace({ environments: [cloud], made });
    expect(page).toContain(`<pre>${environmentLines({ ...made, secret: "cns_a_••••••" })}</pre>`);
    expect(page).toContain(`aria-label="Copy: ${its.variables}"`);
    expect(textOf(page)).toContain(its.once);
    // One of another form is covered whole.
    const other = drawPlace({ environments: [cloud], made: { ...made, secret: "x".repeat(40) } });
    expect(textOf(other)).toContain("CONSOLE_TOKEN=•••••• ");
  });
});
