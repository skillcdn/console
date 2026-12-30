import { PluginRefusal } from "@skillcdn/console/plugin";
import { describe, expect, it } from "vitest";
import { EndedWithThread, failureOf, PluginEndedRefusal, pluginEnd, refusalOf } from "./ended.js";
import { THREAD_ENDS } from "./protocol.js";

const by = { memoryMb: 128, strayMs: 30_000, calledForMs: 300_000 };

describe("why a plugin was ended (ADR-0238)", () => {
  it("is said for each end a host may name, with the bound it met by its number", () => {
    expect(
      THREAD_ENDS.map(
        (why) => new EndedWithThread("plugin.unavailable", pluginEnd(why, by)).message,
      ),
    ).toEqual(
      [
        "it held more than the 128 MB of memory it may",
        "it held more than the 384 MB of memory it may",
        "a call into it ran past its 300 seconds",
        "it worked on for 30 seconds with no call to answer",
        "it crashed or stopped by itself",
      ].map((why) => `the plugin was ended: ${why}; if this goes on, tell whoever makes it`),
    );
    expect(pluginEnd("time", { ...by, calledForMs: undefined })).toEqual({ why: "time" });
  });

  it("goes with the refusal of a call as this side made it, and never as a host sent it", () => {
    const ended = new EndedWithThread("plugin.timeout", { why: "time", seconds: 30 });
    const refusal = refusalOf(ended);
    expect(refusal).toBeInstanceOf(PluginEndedRefusal);
    expect(refusal).toMatchObject({ code: "plugin.timeout", status: 504, end: ended.end });
    // What crosses from a host is a value and no more, whatever it holds.
    const forged = refusalOf(structuredClone({ ...ended, data: 1 }));
    expect(forged).toBeInstanceOf(PluginRefusal);
    expect(forged).not.toBeInstanceOf(PluginEndedRefusal);
    expect(forged).toMatchObject({ code: "plugin.timeout", data: 1 });
    expect(forged).not.toHaveProperty("end");
    const job = { kind: "job", name: "sync" } as const;
    expect(failureOf(ended, job)).toEqual({
      words: ": the plugin was ended, a call into it ran past its 30 seconds",
      ended: { ended: ended.end, during: job },
    });
    expect(failureOf(structuredClone({ ...ended }), job)).toEqual({ words: "" });
  });
});
