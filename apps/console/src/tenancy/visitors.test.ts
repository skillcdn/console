import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import { countWrongCodes, VISIT_MS, Visitors, WRONG_CODES_A_MINUTE } from "./visitors.js";

// Who the front door takes somebody for who is signed in to nothing (ADR-0368): what their own
// browser keeps, sealed, for half an hour; and how often they may ask of codes that open nothing.

const drawn = (): string => randomBytes(36).toString("base64url");
const START = new Date("2031-05-01T08:00:00.000Z");
const bob = { provider: "gh", accountId: "1002", login: "bob" } as const;

const cookieOf = (set: string): string => set.split(";")[0] ?? "";

describe("somebody at the front door", () => {
  it("is who the provider said, for half an hour and no longer", () => {
    let at = START;
    const visitors = new Visitors({
      secrets: createSecrets(drawn()),
      clock: { now: () => at },
      secure: true,
    });
    const cookie = cookieOf(visitors.begin({ ...bob }));
    expect(cookie).toMatch(/^__Host-console_visitor=/);
    expect(cookie).not.toMatch(/bob|1002/);
    expect(visitors.resolve(cookie)).toEqual(bob);
    at = new Date(START.getTime() + VISIT_MS - 1);
    expect(visitors.resolve(cookie)).toEqual(bob);
    at = new Date(START.getTime() + VISIT_MS);
    expect(visitors.resolve(cookie)).toBeUndefined();
  });

  it("is nobody by a cookie that was changed, that another secret sealed, or that is another's", () => {
    const [secret, other] = [drawn(), drawn()];
    const clock = { now: () => START };
    const visitors = new Visitors({ secrets: createSecrets(secret), clock, secure: true });
    const cookie = cookieOf(visitors.begin(bob));
    const last = cookie.at(-1) === "A" ? "B" : "A";
    expect(visitors.resolve(`${cookie.slice(0, -1)}${last}`)).toBeUndefined();
    expect(visitors.resolve(undefined)).toBeUndefined();
    expect(visitors.resolve("__Host-console_visitor=")).toBeUndefined();
    // The secret before is another as any is: the front door hands none of it over here.
    const before = new Visitors({ secrets: createSecrets(other), clock, secure: true });
    expect(visitors.resolve(cookieOf(before.begin(bob)))).toBeUndefined();
    // Nor does what the deployment seals for another purpose.
    const secrets = createSecrets(secret);
    expect(
      visitors.resolve(
        `__Host-console_visitor=${secrets.seal("visitor-login", JSON.stringify(bob))}`,
      ),
    ).toBeUndefined();
  });
});

describe("the codes that open nothing", () => {
  it("are counted for each who asks, a minute at a time", () => {
    let at = START;
    const codes = countWrongCodes({ now: () => at });
    for (let n = 0; n < WRONG_CODES_A_MINUTE; n += 1) {
      expect(codes.isOver("gh:1002")).toBe(false);
      codes.add("gh:1002");
    }
    expect(codes.isOver("gh:1002")).toBe(true);
    expect(codes.isOver("gh:1001")).toBe(false);
    at = new Date(START.getTime() + 60_000);
    expect(codes.isOver("gh:1002")).toBe(false);
  });
});
