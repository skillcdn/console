import { describe, expect, it } from "vitest";
import { ownReader } from "./own.js";

describe("what reads what is an agent account's own for its runner (ADR-0188)", () => {
  it("names the console by the host of its address, and the accounts as the record has them now", async () => {
    const records: Record<string, string>[] = [
      { github: "quill-agent" },
      { github: "quill-agent", slack: "quill" },
    ];
    let asked = 0;
    const own = ownReader("https://console.example.com/", async () => {
      asked += 1;
      return records[asked - 1];
    });
    expect(await own()).toEqual({
      console: "console.example.com",
      accounts: { github: "quill-agent" },
    });
    // Asked again each time: the record is written while the account is set up.
    expect(await own()).toEqual({
      console: "console.example.com",
      accounts: { github: "quill-agent", slack: "quill" },
    });
    expect(asked).toBe(2);
    // A port is part of where a console is.
    expect(await ownReader("http://127.0.0.1:11200", async () => ({}))()).toEqual({
      console: "127.0.0.1:11200",
      accounts: {},
    });
  });

  it("leaves the accounts as they were read last where a read fails or answers no record", async () => {
    const answers: (() => Promise<Record<string, string> | undefined>)[] = [
      async () => {
        throw new Error("the console is away");
      },
      async () => ({ github: "quill-agent" }),
      async () => {
        throw new Error("the console is away");
      },
      async () => undefined,
      async () => ({}),
    ];
    const own = ownReader("https://console.example.com", async () => {
      const next = answers.shift();
      return next === undefined ? undefined : next();
    });
    // Nothing was read yet: the console alone.
    expect(await own()).toEqual({ console: "console.example.com", accounts: undefined });
    expect(await own()).toEqual({
      console: "console.example.com",
      accounts: { github: "quill-agent" },
    });
    expect((await own()).accounts).toEqual({ github: "quill-agent" });
    expect((await own()).accounts).toEqual({ github: "quill-agent" });
    // A record that names none any more is a record.
    expect((await own()).accounts).toEqual({});
  });

  it("names no console where its address is none", async () => {
    expect(await ownReader("not an address", async () => ({ slack: "quill" }))()).toEqual({
      console: undefined,
      accounts: { slack: "quill" },
    });
  });
});
