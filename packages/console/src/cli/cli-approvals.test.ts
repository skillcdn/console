import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EXIT } from "./cli.js";
import { PERSON, WHEN, WHEN_SAID } from "./testing/board.js";
import {
  accounts,
  fakeConsole,
  memoryStore,
  ORIGIN,
  refusalOf,
  TWO_CONSOLES,
} from "./testing/cli.js";

// The sign-ins approved for an agent account's browser (ADR-0331), by the command: what an agent
// account that manages it runs where a person opens the link.

const AT = "/api/v1/agents/mira/secret-approvals";
const PAIR = { name: "site.password", host: "id.example.com", within: "store.example.com" };
const HOSTS = "--host id.example.com --within store.example.com";
const LINE = `agent secret mira site.password --approve ${HOSTS}`;
const BACK = `agent secret mira site.password --revoke ${HOSTS}`;

describe("approving a sign-in for an agent account", () => {
  it("approves one, saying it back whole, lists what is approved and takes one back", async () => {
    const one = { ...PAIR, id: randomUUID(), by: PERSON, agent: null, at: WHEN };
    const other = {
      ...one,
      id: randomUUID(),
      within: "shop.example",
      by: null,
      agent: "Claude Code",
    };
    const { calls, cli } = fakeConsole({
      ...accounts("mira"),
      [`POST ${AT}`]: { status: 201, body: one },
      [`GET ${AT}`]: [{ body: { items: [other, one] } }],
      [`DELETE ${AT}/${one.id}`]: { status: 204 },
    });
    const approved = await cli(LINE);
    expect(calls.at(-1)).toMatchObject({ key: `POST ${AT}`, body: PAIR });
    expect(approved.out()).toBe(
      [
        "Approved: @mira's browser types site.password into a sign-in of id.example.com within pages of store.example.com, and @mira is told.",
        `Take it back: console ${BACK}`,
        "",
      ].join("\n"),
    );
    const listed = await cli("agent secrets @mira --approved");
    expect(listed.out()).toBe(
      [
        `site.password  id.example.com within shop.example  (approved by someone who is gone through Claude Code, ${WHEN_SAID})`,
        `site.password  id.example.com within store.example.com  (approved by alice, ${WHEN_SAID})`,
        "",
      ].join("\n"),
    );
    // Taken back by what it says, as it was approved: the id is the command's to find.
    const revoked = await cli(BACK);
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/${one.id}`);
    expect(revoked.out()).toBe(
      "Revoked: @mira's browser types site.password into a sign-in of id.example.com within pages of store.example.com no more, and @mira is told.\n",
    );
  });

  it("prints the line that takes it back with the console and the account it was approved with, whatever the name", async () => {
    // A secret may be called so, and the line's own flag is another word of it.
    const pair = { name: "x--approve", host: "[::1]:8443", within: "store.example.com" };
    const { cli } = fakeConsole({
      ...accounts("mira"),
      [`POST ${AT}`]: {
        status: 201,
        body: { ...pair, id: randomUUID(), by: PERSON, agent: null, at: WHEN },
      },
    });
    const approved = await cli(
      `agent secret mira ${pair.name} --approve --host ${pair.host} --within ${pair.within} --url ${ORIGIN} --account alice`,
      { store: memoryStore(TWO_CONSOLES).store },
    );
    expect(approved.out()).toContain(
      `Take it back: console agent secret mira x--approve --revoke --host '[::1]:8443' --within store.example.com --url ${ORIGIN} --account alice\n`,
    );
  });

  it("says that nothing is approved, and that nothing there was to take back", async () => {
    const { calls, cli } = fakeConsole({
      ...accounts("mira"),
      [`GET ${AT}`]: { body: { items: [] } },
    });
    expect((await cli("agent secrets mira --approved")).out()).toBe(
      "No sign-in is approved for @mira.\n",
    );
    const none = await cli(BACK, { exit: EXIT.failed });
    expect(none.err()).toContain("secret.approval_not_found: nothing approves site.password");
    expect(calls.some((made) => made.key.startsWith("DELETE"))).toBe(false);
  });

  it("asks the console nothing where what is to be approved is not said whole", async () => {
    const { calls, cli } = fakeConsole({ ...accounts("mira") });
    const secret = "agent secret mira site.password";
    // Nothing is read of standard input either: a line that names a sign-in seeds no secret.
    const readStdin = async (): Promise<string> => {
      throw new Error("read");
    };
    for (const [args, says] of [
      ["agent secret mira --approve", "Say whose and which"],
      [`${secret} --approve`, "--host takes the host of the sign-in"],
      [`${secret} --approve --host id.example.com`, "--host takes"],
      [`${secret} --approve --within store.example.com`, "--host takes"],
      [`${secret} --approve --host a.example --within a.example`, "--host takes"],
      [`${secret} --approve --host *.example --within b.example`, "--host takes"],
      [`${secret} ${HOSTS}`, "go with one of --approve and --revoke"],
      [`${secret} --host id.example.com`, "go with one of --approve and --revoke"],
      [`${secret} --approve --revoke ${HOSTS}`, "go with one of --approve and --revoke"],
      [`${secret} --approve --remove ${HOSTS}`, "and with nothing else"],
      [`${secret} --approve --offer ${HOSTS}`, "and with nothing else"],
      [`${secret} --approve --note why ${HOSTS}`, "and with nothing else"],
      [`${secret} --approve --file a.txt ${HOSTS}`, "and with nothing else"],
      ["agent secrets mira --approved --offered", "Say one of --offered and --approved."],
    ] as const) {
      const wrong = await cli(args, { exit: EXIT.usage, readStdin });
      expect(wrong.err(), args).toContain(says);
    }
    expect(calls).toEqual([]);
  });

  it("says the console's own refusal, by its code", async () => {
    const { cli } = fakeConsole({
      ...accounts("mira"),
      [`POST ${AT}`]: refusalOf(409, "secret.approval_elsewhere", "It belongs to another host."),
    });
    const refused = await cli(LINE, { exit: EXIT.failed });
    expect(refused.err()).toContain("secret.approval_elsewhere: It belongs to another host.");
  });
});
