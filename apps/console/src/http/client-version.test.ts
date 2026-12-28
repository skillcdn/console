import type { ClientPolicy } from "@skillcdn/console/api";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { clientVersionGate, versionFactsOf } from "./client-version.js";
import type { AppEnv } from "./request-context.js";

/** An API of one route behind the gate, as the app has it. */
function gated(version: string, policy?: ClientPolicy) {
  const app = new Hono<AppEnv>();
  app.use("/api/*", clientVersionGate(versionFactsOf(version, policy)));
  app.get("/api/v1/me", (c) => c.json({ ok: true }));
  app.all("/api/v1/agents/*", (c) => c.json({ ok: true }));
  app.get("/healthz", (c) => c.json({ status: "ok" }));
  return (path: string, userAgent?: string, method = "GET") =>
    app.request(path, {
      method,
      ...(userAgent === undefined ? {} : { headers: { "user-agent": userAgent } }),
    });
}

describe("the gate on the command's version", () => {
  it("states the console's version and the range it takes, and knows a version that is not one", () => {
    expect(versionFactsOf("0.1.18")).toMatchObject({
      version: "0.1.18",
      clientRange: ">=0.1.0 <0.2.0",
    });
    // From 0.9.0 the line before and the line after are taken, and nothing before 0.9.0.
    expect(versionFactsOf("0.8.3").clientRange).toBe(">=0.8.0 <0.9.0");
    expect(versionFactsOf("0.9.3").clientRange).toBe(">=0.9.0 <0.11.0");
    expect(versionFactsOf("0.10.1").clientRange).toBe(">=0.9.0 <0.12.0");
    expect(versionFactsOf("0.10.1", { atLeast: "0.9.4" }).clientRange).toBe(">=0.9.4 <0.12.0");
    expect(versionFactsOf("1.4.2").clientRange).toBe(">=1.3.0 <1.6.0");
    expect(versionFactsOf("1.4.2", { atLeast: "1.4.1" }).clientRange).toBe(">=1.4.1 <1.6.0");
    expect(() => versionFactsOf("0.0.0-dev")).toThrow("not one");
  });

  it("answers every request of the API with the version and the range, whoever asks", async () => {
    const request = gated("0.1.18");
    for (const agent of [
      undefined,
      "node",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "skillcdn-console/0.1.18 (cli; node 24.11.0; win32)",
      "skillcdn-console/0.1.19",
      "skillcdn-console/garbage",
      `skillcdn-console/0.0.1${"x".repeat(5000)}`,
    ]) {
      const answer = await request("/api/v1/me", agent);
      expect(answer.status, String(agent)).toBe(200);
      expect(answer.headers.get("console-version")).toBe("0.1.18");
      expect(answer.headers.get("console-client-range")).toBe(">=0.1.0 <0.2.0");
    }
    const probe = await request("/healthz", "skillcdn-console/0.0.1");
    expect(probe.status).toBe(200);
    expect(probe.headers.get("console-version")).toBeNull();
  });

  it("refuses a command outside the range with 426, the code, the words and the headers", async () => {
    const request = gated("0.1.18");
    // Within the line a command older than the console is answered (ADR-0038); of an older line, not.
    expect((await request("/api/v1/me", "skillcdn-console/0.1.17 (cli)")).status).toBe(200);
    const older = await request("/api/v1/me", "skillcdn-console/0.0.9 (cli)");
    expect(older.status).toBe(426);
    expect(older.headers.get("console-version")).toBe("0.1.18");
    expect(older.headers.get("console-client-range")).toBe(">=0.1.0 <0.2.0");
    expect(older.headers.get("cache-control")).toBe("no-store");
    const refused = (await older.json()) as { error: { code: string; message: string } };
    expect(refused.error.code).toBe("client.outdated");
    expect(refused.error.message).toContain("0.0.9");
    expect(refused.error.message).toContain(">=0.1.0 <0.2.0");
    // The floor a release raised: a command below it is refused within the line.
    const floored = gated("0.3.4", { atLeast: "0.3.2" });
    expect((await floored("/api/v1/me", "skillcdn-console/0.3.1")).status).toBe(426);
    expect((await floored("/api/v1/me", "skillcdn-console/0.3.2")).status).toBe(200);
    expect(refused.error.message).toContain("Update it to 0.1.18");
    const newer = await request("/api/v1/me", "skillcdn-console/0.2.0");
    expect(newer.status).toBe(426);
    expect(((await newer.json()) as { error: { code: string } }).error.code).toBe("client.too_new");
    // From 0.9.0 a command of the line before or after the console's is answered, and one two
    // lines away, or of before 0.9.0, is not (ADR-0038).
    const first = gated("0.9.2");
    expect((await first("/api/v1/me", "skillcdn-console/0.10.4")).status).toBe(200);
    expect((await first("/api/v1/me", "skillcdn-console/0.11.0")).status).toBe(426);
    const gone = await first("/api/v1/me", "skillcdn-console/0.8.3");
    expect(gone.status).toBe(426);
    expect(gone.headers.get("console-client-range")).toBe(">=0.9.0 <0.11.0");
    const next = gated("0.10.0");
    expect((await next("/api/v1/me", "skillcdn-console/0.9.0")).status).toBe(200);
    expect((await next("/api/v1/me", "skillcdn-console/0.11.9")).status).toBe(200);
    expect((await next("/api/v1/me", "skillcdn-console/0.8.3")).status).toBe(426);
    expect((await next("/api/v1/me", "skillcdn-console/0.12.0")).status).toBe(426);
    const later = gated("1.4.2");
    expect((await later("/api/v1/me", "skillcdn-console/1.3.0")).status).toBe(200);
    expect((await later("/api/v1/me", "skillcdn-console/1.5.9")).status).toBe(200);
    expect((await later("/api/v1/me", "skillcdn-console/1.2.9")).status).toBe(426);
    expect((await later("/api/v1/me", "skillcdn-console/1.6.0")).status).toBe(426);
    expect((await later("/api/v1/me", "skillcdn-console/2.0.0")).status).toBe(426);
  });

  it("takes of an older command the record of a session under way, and nothing else", async () => {
    const request = gated("0.9.0");
    const session = "/api/v1/agents/me/sessions/0199c4d8-0000-7000-8000-00000000dead";
    const old = "skillcdn-console/0.8.4 (runner; node 24.11.0; darwin)";
    for (const [method, path] of [
      ["POST", `${session}/events`],
      ["POST", `${session}/files`],
      ["POST", `${session}/end`],
      ["GET", session],
    ] as const) {
      const taken = await request(path, old, method);
      expect(taken.status, path).toBe(200);
      // It still says which version the console is, which the runner installs.
      expect(taken.headers.get("console-version"), path).toBe("0.9.0");
      // A command newer than the console takes sends what the console may not know.
      expect((await request(path, "skillcdn-console/0.11.0", method)).status, path).toBe(426);
    }
    for (const [method, path] of [
      // What the four are asked by is theirs alone: no reading of the events, nothing else done
      // to the session.
      ["GET", `${session}/events`],
      ["GET", `${session}/files`],
      ["GET", `${session}/end`],
      ["HEAD", session],
      ["POST", session],
      ["DELETE", session],
      ["PUT", `${session}/events`],
      ["DELETE", `${session}/events`],
      ["POST", "/api/v1/agents/me/sessions"],
      ["POST", "/api/v1/agents/me/sessions/"],
      ["POST", "/api/v1/agents/me/heartbeat"],
      ["GET", "/api/v1/agents/me/signals/stream"],
      ["GET", `${session}/events/stream`],
      ["GET", `${session}/events/1/text`],
      ["POST", `${session}/events/1/seal`],
      ["GET", session.replace("/me/", "/mira/")],
      ["POST", `${session.replace("/me/", "/mira/")}/events`],
    ] as const) {
      expect((await request(path, old, method)).status, `${method} ${path}`).toBe(426);
    }
  });
});
