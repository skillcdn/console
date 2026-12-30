import { describe, expect, it } from "vitest";
import type { RestAgentEnvironment } from "../agent-environment.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawnIn, textOf } from "../testing/drawing.js";
import { ALICE } from "../testing/fixtures.js";
import {
  AgentEnvironments,
  type AgentEnvironmentsProps,
  environmentLines,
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
      expect(textOf(html)).toContain(`CONSOLE_TOKEN=${secret}`);
      expect(html).not.toContain("<form");
    }
    expect(environmentLines(made).split("\n")).toHaveLength(2);
    expect(page({ environments: [cloud] })).not.toContain("cns_a_");
  });
});
