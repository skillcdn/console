import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// A question that waits for a cost goes on as who answers it changes (ADR-0374), only while
// every change that can take that from a member, or give it to the first who has it, goes through
// `whereAnswerersMove`, or addresses anew itself where it holds the workspace already. This reads
// the sources for one that does not.

const QUERIES = fileURLToPath(new URL(".", import.meta.url));

/** What a change of who answers says of itself on the feed. A member who joins the workspace, or is listed for it, stands over nobody yet. */
const MOVES =
  /\bkind:[^,}]*"(?:person\.(?:role_changed|manager_changed|deactivated|reactivated|erased)|project\.member_(?:added|removed))"/;

/** Those whose event does not say that it can: each by its file and its name. */
const BESIDE = [
  // Whom its supervisors named for an account's costs.
  "agent-settings.ts changeSettings",
  // A member made an agent account, who stands in another line from then on.
  "agents.ts createAgentAccount",
  // A project closed to the workspace, and one that is in use again.
  "projects.ts setProjectArchived",
  "projects.ts updateProject",
];

/** The functions of a source, each whole and by its name: from its line to the brace that ends it in the first column. */
function functionsOf(text: string): { readonly name: string; readonly body: string }[] {
  return [...text.matchAll(/^(?:export )?(?:async )?function (\w+)[\s\S]*?^\}/gm)].map((match) => ({
    name: match[1] ?? "",
    body: match[0],
  }));
}

const goesThrough = (body: string): boolean => /\b(?:whereAnswerersMove|addressAnew)\(/.test(body);

const all = readdirSync(QUERIES)
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .flatMap((file) => {
    const text = readFileSync(join(QUERIES, file), "utf8");
    return functionsOf(text).map(({ name, body }) => ({ where: `${file} ${name}`, body }));
  });

describe("a change of who answers for a cost", () => {
  it("addresses anew the questions it leaves with nobody, wherever it is made", () => {
    // A workspace that is being made has nobody in it yet, and no question.
    const moves = all.filter(
      ({ where, body }) => MOVES.test(body) && where !== "admins.ts listAdministratorAlone",
    );
    expect(moves.map(({ where }) => where)).toEqual(
      expect.arrayContaining([
        "admins.ts grantAdministrator",
        "admins.ts revokeAdministrator",
        "erasure.ts erasePerson",
        "member-directories.ts syncWorkspaceDirectory",
        "people.ts savePerson",
        "people.ts syncOrganization",
        "people.ts updatePersonManager",
        "people.ts updatePersonRole",
        "people.ts updatePersonStatus",
        "projects.ts addMember",
        "projects.ts removeMember",
      ]),
    );
    expect(
      moves.filter(({ body }) => !goesThrough(body)).map(({ where }) => where),
      "Run the change in `whereAnswerersMove` (who-answers.ts)",
    ).toEqual([]);
    for (const named of BESIDE) {
      const found = all.find(({ where }) => where === named);
      expect(found !== undefined && goesThrough(found.body), named).toBe(true);
    }
  });

  it("is read as such by what it records", () => {
    const [one, other] = functionsOf(
      'export async function a(\n  tx: T,\n): Promise<void> {\n  record({ kind: "person.erased" });\n}\n\nfunction b() {\n  record({ kind: on ? "person.deactivated" : "person.reactivated", now });\n}\n',
    );
    expect([one?.name, other?.name]).toEqual(["a", "b"]);
    for (const found of [one, other]) {
      expect(MOVES.test(found?.body ?? "") && !goesThrough(found?.body ?? "")).toBe(true);
    }
    expect(MOVES.test('record({ kind: "person.listed" })')).toBe(false);
  });
});
