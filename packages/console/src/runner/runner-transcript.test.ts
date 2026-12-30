import { describe, expect } from "vitest";
import { ApiError } from "../client.js";
import { WITHHELD } from "./redact.js";
import {
  type FakeConsole,
  heldClock,
  it,
  type Over,
  ownClock,
  STARTED,
  sessionOf,
  sleep,
  TOKEN,
  until,
} from "./testing/runner.js";
import type { DriverEvent } from "./types.js";

// The runner and the record of a session: its events, its pictures, and what the console refuses
// of them.

ownClock();

describe.concurrent("the runner", () => {
  it("hands a session the secrets runner.json names, and takes every value of the store out of what it reports", async ({
    setup,
  }) => {
    const { console, product, files, log, runner, done } = setup({
      config: {
        secrets: {
          env: { GIT_TOKEN: "git.token", MISSING: "not.kept" },
          files: { ".netrc": "netrc", ".pgpass": "nor.this" },
        },
      },
      before: (at) => {
        at.secrets.set("git.token", TOKEN);
        at.secrets.set("netrc", "machine git.example password hunter2-not-real");
        at.secrets.set("mail.password", "another-invented-value");
      },
    });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    expect(session.options.env).toEqual({ GIT_TOKEN: TOKEN });
    expect(files.written).toEqual([[".netrc", "machine git.example password hunter2-not-real"]]);
    // One the store does not hold is said, and nothing stands in its place.
    expect(log.filter((line) => line.startsWith("the account's settings name the secret"))).toEqual(
      [
        "the account's settings name the secret not.kept, which the account's store does not hold",
        "the account's settings name the secret nor.this, which the account's store does not hold",
      ],
    );
    // Every value of the store was read, the ones no session is handed among them.
    expect([...console.read].sort()).toEqual(["git.token", "mail.password", "netrc"]);
    session.emit(
      ...STARTED,
      {
        type: "event",
        kind: "tool_result",
        text: `GIT_TOKEN=${TOKEN}\nAuthorization: Basic ${Buffer.from(`mira:${TOKEN}`).toString("base64")}\n`,
        data: { id: "toolu_01", echoed: "another-invented-value" },
      },
      { type: "turn_completed" },
    );
    await until("the transcript", () => console.events().length === 4);
    const reported = JSON.stringify([...console.kept.values()]);
    expect(reported).not.toContain(TOKEN);
    expect(reported).not.toContain(Buffer.from(TOKEN).toString("base64").slice(4, -4));
    expect(reported).not.toContain("another-invented-value");
    expect(console.events()[2]?.[2]).toContain(`GIT_TOKEN=${WITHHELD}`);
    // Its files go with the session.
    runner.stop();
    await done;
    expect(files.removed).toEqual([".netrc"]);
    expect(console.ended).toEqual(["exited"]);
  });

  // A session that does not begin is one nobody ends: what was written for it goes at once.
  it.for<[string, Over, { written: string[]; begun: number; line: string }]>([
    [
      "the console begins none",
      {
        before: (at) => {
          at.says.full.sessions = true;
        },
      },
      { written: ["a.key", "b.key"], begun: 0, line: "the console begins no more sessions" },
    ],
    [
      "the desk takes one of them and not the next",
      { refused: ["b.key"] },
      { written: ["a.key"], begun: 0, line: "a session's files could not be written (Error)" },
    ],
    [
      "the product's process cannot be asked for at all",
      {
        driver: {
          onStart: () => {
            throw new Error("spawn E2BIG");
          },
        },
      },
      { written: ["a.key", "b.key"], begun: 1, line: "the product could not be started (Error)" },
    ],
  ])(
    "leaves no file of a secret in the desk, and starts nothing, where %s",
    async ([, over, { written, begun, line }], { setup }) => {
      const { console, files, log } = setup({
        ...over,
        config: { secrets: { env: {}, files: { "a.key": "one", "b.key": "other" } } },
        before: (at) => {
          at.secrets.set("one", TOKEN);
          at.secrets.set("other", "another-invented-value");
          over.before?.(at);
        },
      });
      console.signal({ text: "Begin." });
      await until("it to be said", () => log.some((one) => one.startsWith(line)));
      await until("the files to go", () => files.removed.length >= written.length);
      expect(files.written.map(([path]) => path)).toEqual(written);
      expect(files.removed).toEqual(written);
      expect(console.begun).toHaveLength(begun);
      expect(console.ended).toEqual(begun === 0 ? [] : ["crashed"]);
    },
  );

  it("hands a driver what cuts a text once the store's values are out of it, so that a value at the cut is not shown in part", async ({
    setup,
  }) => {
    const { console, product } = setup({
      before: (at) => {
        at.secrets.set("git.token", TOKEN);
      },
    });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    const cut = session.options.cut;
    expect(cut).toBeDefined();
    const mark = String.fromCodePoint(0x2026);
    // The cut falls two characters into the value: a driver that cut by itself would show them.
    const input = `{"header":"Bearer ${TOKEN}","rest":"${"x".repeat(100)}"}`;
    const at = input.indexOf(TOKEN) + 2;
    expect(cut?.(input, at)).toBe(`{"header":"Bearer ${WITHHELD.slice(0, 2)}${mark}`);
    // On the record so: a tool's input as the driver shows it, cut through what it was handed.
    session.emit(
      ...STARTED,
      { type: "event", kind: "tool_call", text: cut?.(input, at) ?? "", data: { tool: "Write" } },
      { type: "turn_completed" },
    );
    await until("the transcript", () => console.events().length === 4);
    const reported = JSON.stringify([...console.kept.values()]);
    expect(reported).not.toContain(TOKEN.slice(0, 2).concat(mark));
    expect(reported).not.toContain(`Bearer ${TOKEN.slice(0, 1)}`);
    // A store that changes is what the next cut looks for: read again at a heartbeat.
    console.secrets.set("mail.password", "another-invented-value");
    await until("the store to be read again", () => console.read.includes("mail.password"));
    expect(cut?.(`say another-invented-value and ${"y".repeat(50)}`, 8)).toBe(
      `say ${WITHHELD.slice(0, 4)}${mark}`,
    );
    // The end of a text is kept the same way: a value across where it is cut, its last two
    // characters inside, is not shown in part.
    const cutEnd = session.options.cutEnd;
    const printed = `${"x".repeat(100)} token ${TOKEN} failed`;
    const most = " failed".length + 2;
    expect(cutEnd?.(printed, most)).toBe(`${mark}${WITHHELD.slice(-2)} failed`);
    expect(cutEnd?.(printed, most)).not.toContain(TOKEN.slice(-2));
  });

  it("hands in the pictures an event carries, and goes on from where the console stands after a gap or a refusal", async ({
    setup,
  }) => {
    const { console, log, begun } = setup();
    const session = await begun();
    await until("the first event", () => console.events().length === 1);
    // The console is away for one batch: kept, and sent with the next.
    console.says.refuse = new ApiError(0, "network", "The server could not be reached.");
    session.emit({
      type: "event",
      kind: "tool_result",
      text: "A screenshot.",
      pictures: [
        { name: "tool-1-1.png", contentType: "image/png", bytes: Uint8Array.from([1, 2, 3]) },
      ],
    });
    await until("the event", () => console.events().length === 2);
    expect(console.kept.values().next().value?.[1]?.files).toEqual([
      "0199c4d8-0000-7000-8000-0000000000f1",
    ]);
    expect(log.some((line) => line.includes("waits to be sent (network)"))).toBe(true);
    // A text beyond what the console takes is cut, and says so.
    session.emit({ type: "event", kind: "assistant", text: "x".repeat(300 * 1024) });
    await until("the long event", () => console.events().length === 3);
    const long = String(console.events()[2]?.[2]);
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(256 * 1024);
    expect(long).toContain("[cut by the runner: 307200 bytes in all]");
    // The console lost what it had: told of the gap, the runner asks where it stands and goes on from there.
    console.kept.set("0199c4d8-0000-7000-8000-000000000001", []);
    session.emit({ type: "event", kind: "assistant", text: "After the gap." });
    await until("the event after the gap", () => console.events().length === 1);
    expect(console.events()).toEqual([[1, "assistant", "After the gap."]]);
    // A session the console takes nothing more of is not sent to again.
    console.says.refuse = new ApiError(409, "transcript.session_over", "Over.");
    session.emit({ type: "event", kind: "assistant", text: "Too late." });
    await until("the refusal", () => log.some((line) => line.includes("takes nothing more")));
    session.emit({ type: "event", kind: "assistant", text: "And later." });
    await sleep(50);
    expect(console.events()).toHaveLength(1);
  });

  it("sizes a batch as the console counts it, and sends in halves what the console refuses as too large, down to one event cut (never the same batch twice)", async ({
    setup,
  }) => {
    const { console, product, log } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the first event", () => console.events().length === 1);
    // Text that grows sixfold when it is spelled as JSON: an escape character of coloured
    // output. Three events of it are under the batch's room as text and far over it as sent.
    const escapes = String.fromCodePoint(0x1b).repeat(250 * 1024);
    session.emit(
      { type: "event", kind: "tool_result", text: escapes },
      { type: "event", kind: "tool_result", text: escapes },
      { type: "event", kind: "tool_result", text: escapes },
    );
    await until("the three events", () => console.events().length === 4);
    // Counted as sent, each went by itself: the console refused nothing.
    expect(console.says.tooLarge).toBe(0);
    expect(log.join("\n")).not.toContain("request.too_large");

    // A console, or what stands in front of it, that takes less than the runner counts on:
    // the batch is sent again in halves, and everything arrives in order.
    console.says.bodyLimit = 300 * 1024;
    const words = "w".repeat(100 * 1024);
    session.emit(
      ...Array.from(
        { length: 8 },
        (): DriverEvent => ({ type: "event", kind: "assistant", text: words }),
      ),
    );
    await until("the eight events", () => console.events().length === 12);
    expect(console.says.tooLarge).toBeGreaterThan(0);
    expect(console.events().map(([n]) => n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

    // One event that is too large by itself is cut until it is taken, and says so.
    console.says.bodyLimit = 40 * 1024;
    session.emit({ type: "event", kind: "assistant", text: words });
    await until("the cut event", () => console.events().length === 13);
    const cut = String(console.events()[12]?.[2]);
    expect(Buffer.byteLength(cut)).toBeLessThan(40 * 1024);
    expect(cut).toContain("[cut by the runner: 102400 bytes in all]");
    // What comes after it is not held up.
    session.emit({ type: "event", kind: "assistant", text: "And on." });
    await until("the event after", () => console.events().length === 14);
    expect(console.events()[13]).toEqual([14, "assistant", "And on."]);
  });

  it("cuts a text between two characters, never inside one", async ({ setup }) => {
    for (const at of [0, 1, 2]) {
      const { console, begun } = setup();
      const session = await begun();
      await until("the first event", () => console.events().length === 1);
      console.says.bodyLimit = 40 * 1024;
      // Three bytes a character: one of the three beginnings has the cut fall inside one.
      session.emit({
        type: "event",
        kind: "assistant",
        text: `${"w".repeat(at)}${"가".repeat(30 * 1024)}`,
      });
      await until("the cut event", () => console.events().length === 2);
      const cut = String(console.events()[1]?.[2]);
      expect(cut).toMatch(/^w*가+\n\[cut by the runner: \d+ bytes in all\]$/);
    }
  });

  it("takes of a block's facts what the console does: a name of a length it takes, and so many", async ({
    setup,
  }) => {
    const { console, begun } = setup();
    const session = await begun();
    session.emit({
      type: "event",
      kind: "tool_call",
      text: "ls",
      data: {
        "": "nameless",
        ["n".repeat(65)]: "too long",
        ["n".repeat(64)]: "long",
        ratio: Number.NaN,
        ...Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`fact-${n}`, n])),
      },
    });
    await until("the event", () => console.events().length === 2);
    const facts = console.kept.values().next().value?.[1]?.data ?? {};
    expect(Object.keys(facts)).toEqual([
      "n".repeat(64),
      ...Array.from({ length: 28 }, (_, n) => `fact-${n}`),
    ]);
  });

  it("lets an event go that the console refuses alone however little of it is left, first its facts and then the whole, and numbers what follows without it", async ({
    setup,
  }) => {
    const { console, log, begun } = setup();
    const session = await begun();
    await until("the first event", () => console.events().length === 1);
    // Short of words, and with facts that are too much for what stands in front of the console.
    const facts = Object.fromEntries(
      Array.from({ length: 30 }, (_, n) => [`fact-${n}`, "f".repeat(500)]),
    );
    console.says.bodyLimit = 4096;
    session.emit({ type: "event", kind: "tool_call", text: "ls", data: facts });
    await until("the event without them", () => console.events().length === 2);
    expect(console.kept.values().next().value?.[1]).not.toHaveProperty("data.fact-0");
    // And one of words alone, too short to be cut further: refused with what came after it,
    // refused alone, and let go. What came after it goes under its number.
    console.says.bodyLimit = 600;
    const asked = console.says.asked.events;
    session.emit(
      { type: "event", kind: "assistant", text: "l".repeat(900) },
      { type: "event", kind: "assistant", text: "And on." },
    );
    await until("the event after it", () => console.events().length === 3);
    expect(log).toContain(
      "an event of session 0199c4d8-0000-7000-8000-000000000001 was let go: the console refused it alone as too large",
    );
    session.emit({ type: "event", kind: "assistant", text: "And on again." });
    await until("the event after that", () => console.events().length === 4);
    expect(console.events().slice(2)).toEqual([
      [3, "assistant", "And on."],
      [4, "assistant", "And on again."],
    ]);
    // No number was skipped, which the console would have refused before it said its own.
    expect(console.says.asked.events - asked).toBe(4);
  });

  it("lets go of the oldest of what waits once more waits than it keeps, says so on the record in their place, and says once that the console is away", async ({
    setup,
  }) => {
    const { console, product, log } = setup({ outboxBytes: 64 * 1024 });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the first event", () => console.events().length === 1);
    console.says.away = true;
    // Ten events of 16 KiB while the console is away: more than the runner keeps.
    for (let index = 1; index <= 10; index += 1) {
      session.emit({ type: "event", kind: "assistant", text: `${index}:${"x".repeat(16 * 1024)}` });
    }
    await until("the runner to say so", () =>
      log.some((line) => line.includes("are let go unsent")),
    );
    await sleep(60);
    // Said once while it lasts, not once a batch.
    expect(log.filter((line) => line.includes("waits to be sent (network)"))).toHaveLength(1);
    expect(log.filter((line) => line.includes("are let go unsent"))).toHaveLength(1);
    console.says.away = false;
    await until("the rest to arrive", () => String(console.events().at(-1)?.[2]).startsWith("10:"));
    const record = console.events();
    // No gap: the numbers run on, one event stands where the first let go stood, and the newest are all there.
    expect(record.map(([n]) => n)).toEqual(record.map((_, index) => index + 1));
    expect(record[1]?.[1]).toBe("status");
    expect(String(record[1]?.[2])).toMatch(
      /^The runner let go of \d+ events of this session unsent: more waited for the console than the runner keeps\.$/,
    );
    const gone = Number(/of (\d+) events/.exec(String(record[1]?.[2]))?.[1]);
    expect(gone).toBeGreaterThan(0);
    expect(record).toHaveLength(2 + 10 - gone);
    expect(log.filter((line) => line.includes("is sent again"))).toHaveLength(1);
  });

  it("says of its product only what the console takes: a name it would refuse is left out, and the heartbeat goes on", async ({
    setup,
  }) => {
    // An agent that offers more models than the console takes, some under names it refuses.
    const models = [
      "anthropic/claude-sonnet-4.5",
      "a model with spaces",
      ...Array.from({ length: 60 }, (_, index) => `model-${index}`),
    ];
    const { console, log, begun } = setup({
      driver: { offers: { models, efforts: ["low", "high (slow)"] } },
    });
    await until("the first heartbeat", () => console.beats.length >= 1);
    expect(console.beats[0]?.offers.models).toHaveLength(50);
    expect(console.beats[0]?.offers.models[0]).toBe("model-0");
    expect(console.beats[0]?.offers.efforts).toEqual(["low"]);
    expect(log).toContain(
      "13 of the models and the levels of effort the product offers are not said to the console: it takes a name of letters, digits and . _ : [ ] - and 50 of each",
    );
    const session = await begun();
    // A model named as a cloud provider names one, and a version that is no line.
    session.emit(
      {
        type: "running",
        model: "claude-sonnet-4-5@20250929",
        effort: "high",
        version: `2.1.0${String.fromCodePoint(0x7)}`,
      },
      { type: "turn_completed" },
    );
    await until("a heartbeat of the session", () =>
      console.beats.some((beat) => beat.session !== null && beat.running.effort === "high"),
    );
    const beat = console.beats.find((one) => one.session !== null && one.running.effort === "high");
    expect(beat?.running).toEqual({ model: null, effort: "high" });
    expect(beat?.product.version).toBeNull();
    // Every heartbeat was taken: none was refused for what the product said.
    await sleep(100);
    expect(log.filter((line) => line.includes("did not take the heartbeat"))).toEqual([]);
  });

  /** What the product was handed, with the session's mark, which the runner makes, written `MARK`. */
  const marked = (text: string | undefined): string =>
    (text ?? "").replaceAll(/\[console [a-z0-9]{6} /g, "[console MARK ");

  const PICTURE = {
    id: "0199c4d8-0000-7000-8000-0000000000a1",
    name: "screen.png",
    size: 3,
    contentType: "image/png",
  };
  const SHEET = {
    id: "0199c4d8-0000-7000-8000-0000000000a2",
    name: "export 2026-11.csv",
    size: 2048,
    contentType: "text/csv",
  };

  it("hands the product the files a supervisor sent: each in the desk and named in the message, a picture as a picture too", async ({
    setup,
  }) => {
    const { console, product, files } = setup();
    console.signal({ text: "Look at this.", attachments: [PICTURE, SHEET] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(console.fetched).toEqual([`1/${PICTURE.id}`, `1/${SHEET.id}`]);
    // Every file is written under the desk's ignored work/, by the signal's number, for the
    // agent to open, to pass on, to attach elsewhere.
    expect(files.written).toEqual([
      ["inbox/1/screen.png", Uint8Array.from([9, 8, 7])],
      ["inbox/1/export 2026-11.csv", Uint8Array.from([9, 8, 7])],
    ]);
    // A picture is handed to the product as a picture, with where it is in the desk.
    expect(session.sent[0]?.images).toEqual([
      {
        name: "screen.png",
        contentType: "image/png",
        bytes: Uint8Array.from([9, 8, 7]),
        path: "work/inbox/1/screen.png",
      },
    ]);
    // The message says each under the signal's own header, after its words.
    const text = marked(session.sent[0]?.text);
    expect(text).toContain(
      [
        "Look at this.",
        "[console MARK · attached picture, shown to you: work/inbox/1/screen.png]",
        "[console MARK · attached file: work/inbox/1/export 2026-11.csv · text/csv · 2.0 KB]",
      ].join("\n"),
    );
    // The transcript says what the agent was sent: the picture with it, the other file by name.
    await until("the transcript", () => console.events().length === 1);
    expect(console.uploads).toEqual(["screen.png"]);
    const event = console.kept.values().next().value?.[0];
    expect(event).toMatchObject({
      kind: "person",
      text: "Look at this.",
      files: ["0199c4d8-0000-7000-8000-0000000000f1"],
    });
    expect(event?.data).toMatchObject({ files: "export 2026-11.csv" });
    expect(event?.data).not.toHaveProperty("unseen");
  });

  it("says so where the product takes no picture: the agent is told to open the file, and the record says it was not shown", async ({
    setup,
  }) => {
    const { console, product, files } = setup({ driver: { images: false } });
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // Nothing is dropped unsaid: the picture is a file in the desk, and the agent is told.
    expect(session.sent[0]?.images).toEqual([]);
    expect(files.written).toEqual([["inbox/1/screen.png", Uint8Array.from([9, 8, 7])]]);
    expect(marked(session.sent[0]?.text)).toContain(
      "[console MARK · attached picture, not shown to you, since your product takes none as a picture: open work/inbox/1/screen.png]",
    );
    // The record keeps the picture, and says that the product was not handed it as one: the
    // page tells whoever sent it.
    await until("the transcript", () => console.events().length === 1);
    expect(console.uploads).toEqual(["screen.png"]);
    expect(console.kept.values().next().value?.[0]?.data).toMatchObject({ unseen: "screen.png" });
  });

  /** An upload the test holds: nothing is answered until the test lets it go, or the runner gives it up. */
  const heldUpload = (at: FakeConsole) => {
    const upload = at.client.uploadTranscriptFile;
    const held = { begun: 0, given: 0, release: () => {} };
    at.client.uploadTranscriptFile = async (id, file, signal) => {
      held.begun += 1;
      await new Promise<void>((resolve, reject) => {
        held.release = resolve;
        signal?.addEventListener(
          "abort",
          () => {
            held.given += 1;
            reject(new DOMException("The operation was aborted.", "AbortError"));
          },
          { once: true },
        );
      });
      return upload(id, file);
    };
    return held;
  };

  it("goes on with its heartbeat and takes a signal while the console is slow to take a picture", async ({
    setup,
  }) => {
    let held: ReturnType<typeof heldUpload> | undefined;
    const { console, product } = setup({
      before: (at) => {
        held = heldUpload(at);
      },
    });
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    await until("the picture to be on its way", () => held?.begun === 1);
    // The heartbeat goes on while the console has not answered for the picture.
    const beats = console.beats.length;
    await until("heartbeats meanwhile", () => console.beats.length >= beats + 3);
    // So does what a supervisor sends: the agent has it while the picture is still on its way.
    console.signal({ text: "And this?" });
    await until("the second message", () => session.sent.length === 2);
    session.emit({ type: "taken" }, { type: "taken" });
    expect(console.events()).toEqual([]);
    // Once the console took the picture, the record goes on in order.
    held?.release();
    await until("the transcript", () => console.events().length === 2);
    expect(console.uploads).toEqual(["screen.png"]);
    expect(console.events().map(([, kind, text]) => [kind, text])).toEqual([
      ["person", "Look at this."],
      ["person", "And this?"],
    ]);
  });

  it("sends what came before a picture without waiting for the picture", async ({ setup }) => {
    let held: ReturnType<typeof heldUpload> | undefined;
    let first: (() => void) | undefined;
    const { console, product } = setup({
      before: (at) => {
        held = heldUpload(at);
        // The first batch is held, so that what follows waits together for the next one.
        const send = at.client.sendTranscript;
        at.client.sendTranscript = async (id, input) => {
          if (first === undefined) {
            await new Promise<void>((resolve) => {
              first = resolve;
            });
          }
          return send(id, input);
        };
      },
    });
    console.signal({ text: "Hello." });
    const session = await sessionOf(product);
    await until("the first batch to be on its way", () => first !== undefined);
    session.emit({ type: "taken" }, { type: "event", kind: "assistant", text: "On it." });
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    await until("the second message", () => session.sent.length === 2);
    session.emit({ type: "taken" });
    // What the product said and the picture after it are both written by now.
    await sleep(100);
    first?.();
    await until("the picture to be on its way", () => held?.begun === 1);
    await until("what came before it", () => console.events().length === 2);
    expect(console.events()[1]).toEqual([2, "assistant", "On it."]);
    held?.release();
    await until("the picture's event", () => console.events().length === 3);
  });

  it("lets go of a picture the console did not take within the time it waits, and says so", async ({
    setup,
  }) => {
    let held: ReturnType<typeof heldUpload> | undefined;
    const { console, product, log } = setup({
      pictureMs: 60,
      before: (at) => {
        held = heldUpload(at);
      },
    });
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // The event is sent without the picture: nothing waits behind it for ever.
    await until("the transcript", () => console.events().length === 1);
    expect(held?.given).toBe(1);
    expect(console.kept.values().next().value?.[0]).not.toHaveProperty("files");
    expect(log.filter((line) => line.includes("a picture of session"))).toEqual([
      "a picture of session 0199c4d8-0000-7000-8000-000000000001 was not kept, screen.png (image/png, 3 B): the console did not take it within 0.06 seconds",
    ]);
    // The same picture is not waited for again: it is left out at once, and the line says why.
    console.signal({ text: "Once more.", attachments: [PICTURE] });
    await until("the second message", () => session.sent.length === 2);
    session.emit({ type: "taken" }, { type: "taken" });
    await until("the second event", () => console.events().length === 2);
    expect(held?.begun).toBe(1);
    expect(log.filter((line) => line.includes("a picture of session"))[1]).toBe(
      "a picture of session 0199c4d8-0000-7000-8000-000000000001 was not sent, screen.png (image/png, 3 B): the console did not take the same picture before (within 0.06 seconds)",
    );
  });

  it("hands a picture in again that was one request too many, when the console said, and remembers nothing of it", async ({
    setup,
  }) => {
    let asked = 0;
    const { console, product, log } = setup({
      before: (at) => {
        const upload = at.client.uploadTranscriptFile;
        at.client.uploadTranscriptFile = async (id, file) => {
          asked += 1;
          if (asked === 1) {
            throw new ApiError(429, "request.limited", "Too many requests.", undefined, 0.05);
          }
          return upload(id, file);
        };
      },
    });
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    await until("the transcript", () => console.events().length === 1);
    expect(asked).toBe(2);
    expect(console.uploads).toHaveLength(1);
    expect(console.kept.values().next().value?.[0]).toHaveProperty("files");
    expect(log.filter((line) => line.includes("a picture of session"))).toEqual([]);
  });

  it("counts no try of a picture that was one request too many: it has all three when the console is out of reach after", async ({
    setup,
  }) => {
    const said = [
      new ApiError(429, "request.limited", "Too many requests.", undefined, 0.02),
      new ApiError(429, "request.limited", "Too many requests.", undefined, 0.02),
      new ApiError(0, "network", "The console could not be reached."),
      new ApiError(0, "network", "The console could not be reached."),
    ];
    const { console, product, log } = setup({
      before: (at) => {
        const upload = at.client.uploadTranscriptFile;
        at.client.uploadTranscriptFile = async (id, file) => {
          const next = said.shift();
          if (next !== undefined) {
            throw next;
          }
          return upload(id, file);
        };
      },
    });
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    await until("the transcript", () => console.events().length === 1);
    expect(console.uploads).toHaveLength(1);
    expect(console.kept.values().next().value?.[0]).toHaveProperty("files");
    expect(log.filter((line) => line.includes("a picture of session"))).toEqual([]);
  });

  it("gives a picture its whole time once the console may be asked again, and lets go of one it never may", async ({
    setup,
  }) => {
    // What the runner asks through waits for the moment the console named (`askingAgain`): here
    // the console named one just as the picture was on its way, later than a picture's time.
    for (const goesOn of [true, false]) {
      let named: number | undefined;
      let asked = 0;
      const { console, product, log } = setup({
        pictureMs: 60,
        askAgainAt: () => named,
        before: (at) => {
          const upload = at.client.uploadTranscriptFile;
          at.client.uploadTranscriptFile = async (id, file, signal) => {
            asked += 1;
            if (asked > 1) {
              return upload(id, file);
            }
            named = goesOn ? Date.now() + 150 : named;
            return new Promise((_, reject) => {
              signal?.addEventListener("abort", () => reject(new Error("given up")), {
                once: true,
              });
            });
          };
        },
      });
      console.signal({ text: "Look at this.", attachments: [PICTURE] });
      const session = await sessionOf(product);
      await until("the message", () => session.sent.length === 1);
      await until("the transcript", () => console.events().length === 1);
      const kept = console.kept.values().next().value?.[0];
      if (goesOn) {
        expect(asked).toBe(2);
        expect(Date.now()).toBeGreaterThanOrEqual(named ?? Number.POSITIVE_INFINITY);
        expect(kept).toHaveProperty("files");
      } else {
        // The console named nothing: the picture's time is over as ever.
        expect(asked).toBe(1);
        expect(kept).not.toHaveProperty("files");
        expect(log.join("\n")).toContain("the console did not take it within 0.06 seconds");
      }
    }
  });

  // Refused as a request, or as a picture it cannot read to its end (ADR-0281): either is so of
  // the same bytes whenever they are sent. An answer that is not the console's says nothing of
  // the picture; and one that never reached the console is tried so often, and no more.
  const NOT_KEPT =
    "a picture of session 0199c4d8-0000-7000-8000-000000000001 was not kept, screen.png (image/png, 3 B)";
  const NOT_SENT =
    "a picture of session 0199c4d8-0000-7000-8000-000000000001 was not sent, screen.png (image/png, 3 B): the console did not take the same picture before";
  it.for<[string, Error, { times: number; asked: [number, number]; lines: string[] }]>([
    [
      "and does not send the same picture again: too large",
      new ApiError(413, "request.too_large", "The file is larger than 10 MiB."),
      {
        times: Number.POSITIVE_INFINITY,
        asked: [1, 1],
        lines: [
          `${NOT_KEPT}: the console refused it (request.too_large, HTTP 413: The file is larger than 10 MiB.)`,
          `${NOT_SENT} (request.too_large)`,
        ],
      },
    ],
    [
      "and does not send the same picture again: one it cannot read to its end",
      new ApiError(400, "file.unreadable_picture", "The picture cannot be read to its end."),
      {
        times: Number.POSITIVE_INFINITY,
        asked: [1, 1],
        lines: [
          `${NOT_KEPT}: the console refused it (file.unreadable_picture, HTTP 400: The picture cannot be read to its end.)`,
          `${NOT_SENT} (file.unreadable_picture)`,
        ],
      },
    ],
    [
      "and sends it when it comes again: what answered was not the console",
      new ApiError(504, "invalid_response", "The server answered unexpectedly."),
      {
        times: 1,
        asked: [1, 2],
        lines: [
          `${NOT_KEPT}: what answered was not the console's own answer (invalid_response, HTTP 504)`,
        ],
      },
    ],
    [
      "and does not send the same picture again: too large for what stands before the console",
      new ApiError(413, "invalid_response", "The server answered unexpectedly."),
      {
        times: Number.POSITIVE_INFINITY,
        asked: [1, 1],
        lines: [
          `${NOT_KEPT}: what answered was not the console's own answer (invalid_response, HTTP 413)`,
          `${NOT_SENT} (HTTP 413)`,
        ],
      },
    ],
    [
      "and sends it when it comes again: it failed on this side of the console",
      new Error("read ECONNRESET: hunter2"),
      { times: 1, asked: [1, 2], lines: [`${NOT_KEPT}: Error`] },
    ],
    [
      "after three tries, and tries the same picture no fourth time: it never reached the console, which answers everything else",
      new ApiError(0, "network", "The server could not be reached."),
      {
        times: Number.POSITIVE_INFINITY,
        asked: [3, 3],
        lines: [
          `${NOT_KEPT}: it did not reach the console in 3 tries, while the console answered everything else (network)`,
          `${NOT_SENT} (network)`,
        ],
      },
    ],
  ])(
    "says why the console has no picture, %s",
    async ([, refusal, { times, asked, lines }], { setup }) => {
      let sent = 0;
      const { console, log, product } = setup({
        before: (at) => {
          const upload = at.client.uploadTranscriptFile;
          at.client.uploadTranscriptFile = async (id, file) => {
            sent += 1;
            if (sent <= times) {
              throw refusal;
            }
            return upload(id, file);
          };
        },
      });
      console.signal({ text: "Look at this.", attachments: [PICTURE] });
      const session = await sessionOf(product);
      await until("the message", () => session.sent.length === 1);
      // The event goes without it: nothing waits behind a picture for ever.
      await until("the transcript", () => console.events().length === 1);
      expect(sent).toBe(asked[0]);
      console.signal({ text: "Once more.", attachments: [PICTURE] });
      await until("the second message", () => session.sent.length === 2);
      session.emit({ type: "taken" }, { type: "taken" });
      await until("the second event", () => console.events().length === 2);
      expect(sent).toBe(asked[1]);
      expect(console.uploads).toHaveLength(times === 1 ? 1 : 0);
      expect(log.filter((line) => line.includes("a picture of session"))).toEqual(lines);
    },
  );

  it("keeps a picture for as long as the console itself is away, and sends it once it is back", async ({
    setup,
  }) => {
    let asked = 0;
    let away = true;
    const { console, product, log } = setup({
      before: (at) => {
        const upload = at.client.uploadTranscriptFile;
        const read = at.client.agentSession;
        at.client.uploadTranscriptFile = async (id, file) => {
          asked += 1;
          if (away) {
            throw new ApiError(0, "network", "The server could not be reached.");
          }
          return upload(id, file);
        };
        at.client.agentSession = async (handle, id, signal) => {
          if (away) {
            throw new ApiError(0, "network", "The server could not be reached.");
          }
          return read(handle, id, signal);
        };
      },
    });
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // More tries than a picture gets where the console is there: it is the console that is away.
    await until("more tries", () => asked >= 5);
    expect(console.events()).toEqual([]);
    expect(log.filter((line) => line.includes("a picture of session"))).toEqual([]);
    expect(log).toContain(
      "the transcript of session 0199c4d8-0000-7000-8000-000000000001 waits to be sent (network)",
    );
    away = false;
    await until("the transcript", () => console.events().length === 1);
    expect(console.uploads).toEqual(["screen.png"]);
    expect(console.kept.values().next().value?.[0]).toMatchObject({
      files: ["0199c4d8-0000-7000-8000-0000000000f1"],
    });
  });

  it("does not send a picture twice that the console took, where one after it did not reach the console", async ({
    setup,
  }) => {
    const second = { ...PICTURE, id: "0199c4d8-0000-7000-8000-0000000000a3", name: "second.png" };
    let failed = false;
    const { console, product } = setup({
      before: (at) => {
        const upload = at.client.uploadTranscriptFile;
        at.client.uploadTranscriptFile = async (id, file) => {
          if (file.name === "second.png" && !failed) {
            failed = true;
            throw new ApiError(0, "network", "The server could not be reached.");
          }
          return upload(id, file);
        };
      },
    });
    console.signal({ text: "Look at these.", attachments: [PICTURE, second] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    await until("the transcript", () => console.events().length === 1);
    expect(console.uploads).toEqual(["screen.png", "second.png"]);
    expect(console.kept.values().next().value?.[0]).toMatchObject({
      files: ["0199c4d8-0000-7000-8000-0000000000f1", "0199c4d8-0000-7000-8000-0000000000f2"],
    });
  });

  it("ends a session without waiting for a picture longer than it waits for one", async ({
    setup,
  }) => {
    let held: ReturnType<typeof heldUpload> | undefined;
    const { console, product, runner, done, log } = setup({
      pictureMs: 400,
      before: (at) => {
        held = heldUpload(at);
        // Three pictures, each with bytes of its own.
        at.client.readSignalFile = async (_number, fileId) => ({
          name: fileId,
          contentType: "image/png",
          bytes: Uint8Array.from(Buffer.from(fileId.slice(-3))),
        });
      },
    });
    const names = ["second.png", "third.png"];
    const more = names.map((name, index) => ({
      ...PICTURE,
      id: `0199c4d8-0000-7000-8000-0000000000b${index}`,
      name,
    }));
    console.signal({ text: "Look at these.", attachments: [PICTURE, ...more] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    await until("the first picture to be on its way", () => held?.begun === 1);
    // The session ends half way through the first picture's own wait.
    await sleep(200);
    const began = Date.now();
    runner.stop();
    await done;
    // One wait for all that was left, counted from the end: the second picture is given up
    // with it, and the third is not begun.
    expect(Date.now() - began).toBeLessThan(2000);
    expect(held?.begun).toBe(2);
    expect(console.ended).toEqual(["exited"]);
    // What the session did is on the record without them.
    expect(console.events()[0]).toEqual([1, "person", "Look at these."]);
    expect(console.kept.values().next().value?.[0]).not.toHaveProperty("files");
    expect(console.events().at(-1)?.[2]).toBe("The session ended: exited.");
    const about = "a picture of session 0199c4d8-0000-7000-8000-000000000001 was not kept";
    expect(log.filter((line) => line.includes("a picture of session"))).toEqual([
      `${about}, screen.png (image/png, 3 B): the console did not take it within 0.4 seconds`,
      `${about}, second.png (image/png, 3 B): the session ended before the console took it`,
      `${about}, third.png (image/png, 3 B): the session ended before the console took it`,
    ]);
  });

  it("writes a file under a name that is one, and says what could not be handed over", async ({
    setup,
  }) => {
    const { console, product, files, log } = setup({
      before: (at) => {
        at.says.lost.add("0199c4d8-0000-7000-8000-0000000000b3");
      },
    });
    files.refused.add("inbox/1/notes.txt");
    const file = (id: string, name: string, contentType = "text/plain") => ({
      id: `0199c4d8-0000-7000-8000-0000000000b${id}`,
      name,
      size: 1,
      contentType,
    });
    console.signal({
      text: "These.",
      attachments: [
        file("1", "../../.ssh/authorized_keys"),
        file("2", "..\\..\\x:y?.txt"),
        file("3", "lost.txt"),
        file("4", "notes.txt"),
        file("5", "보고서 [최종].pdf", "application/pdf"),
        file("6", "보고서 [최종].pdf", "application/pdf"),
        file("7", ".."),
      ],
    });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(files.written.map(([path]) => path)).toEqual([
      "inbox/1/.._.._.ssh_authorized_keys",
      "inbox/1/.._.._x_y_.txt",
      "inbox/1/보고서 (최종).pdf",
      "inbox/1/보고서 (최종)-2.pdf",
      "inbox/1/file",
    ]);
    for (const [path] of files.written) {
      expect(path.split("/")).toHaveLength(3);
    }
    const text = marked(session.sent[0]?.text);
    // What could not be read from the console, or written in the desk, is said: never dropped.
    expect(text).toContain(
      "[console MARK · attached file lost.txt could not be handed to you: ask whoever sent it]",
    );
    expect(text).toContain(
      "[console MARK · attached file notes.txt could not be handed to you: ask whoever sent it]",
    );
    // A console that names a file as no console should: the name is made one before it is
    // written, and two of a name are kept apart. A name's brackets end no line they are said in.
    expect(text).toContain(
      "[console MARK · attached file: work/inbox/1/보고서 (최종).pdf · application/pdf · 1 B]",
    );
    expect(log.join("\n")).toContain("could not be read");
    expect(log.join("\n")).not.toContain("authorized_keys");
  });

  it("holds back the events of a session the console takes no more of within the hour, and sends them once it does (ADR-0132)", async ({
    setup,
  }) => {
    // The clock stands where the test holds it: how long the runner holds back is decided by
    // the clock alone, however slowly the test runs.
    const time = heldClock();
    const { console, product, log } = setup({ now: time.now });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the first event", () => console.events().length === 1);
    // The console took as many events of the session as an hour takes.
    console.says.full.events = true;
    const before = console.says.asked.events;
    const refused = time.hold();
    session.emit(...STARTED, { type: "event", kind: "assistant", text: "One." });
    await until("the refusal", () => console.says.asked.events === before + 1);
    // A batch is put together every ten milliseconds: held back for 150 milliseconds, the
    // console is asked no more. The pause gives an early try its chance: none comes.
    session.emit({ type: "event", kind: "assistant", text: "Two." });
    await sleep(80);
    expect(console.says.asked.events).toBe(before + 1);
    expect(console.events()).toHaveLength(1);
    // Asked again once the hold is over, refused again, and held twice as long.
    time.hold(refused + 160);
    await until("the second try", () => console.says.asked.events === before + 2);
    time.hold(refused + 160 + 290);
    await sleep(80);
    expect(console.says.asked.events).toBe(before + 2);
    // Said once, for as long as it lasts.
    const line =
      "the console takes no more events of session 0199c4d8-0000-7000-8000-000000000001 within the hour (transcript.too_many); they are kept and sent again later";
    expect(log.filter((one) => one === line)).toHaveLength(1);
    // The hour has room: everything kept is sent, in order, and the runner says so.
    console.says.full.events = false;
    time.runFrom(refused + 160 + 310);
    await until("the transcript", () => console.events().length === 4, 2000);
    expect(console.events().map(([, , text]) => text)).toEqual([
      "Begin.",
      "The product started.",
      "One.",
      "Two.",
    ]);
    expect(log).toContain(
      "the transcript of session 0199c4d8-0000-7000-8000-000000000001 is sent again",
    );
  });

  it("says how many events were let go where a session ends while the console takes no more of it within the hour", async ({
    setup,
  }) => {
    const id = "0199c4d8-0000-7000-8000-000000000001";
    const kept = `the console takes no more events of session ${id} within the hour (transcript.too_many); they are kept and sent again later`;
    // Held back first, and the session ends before the hour has room.
    const held = setup();
    held.console.signal({ text: "Begin." });
    const session = await sessionOf(held.product);
    await until("the first event", () => held.console.events().length === 1);
    held.console.says.full.events = true;
    const before = held.console.says.asked.events;
    session.emit(...STARTED, { type: "taken" }, { type: "event", kind: "assistant", text: "One." });
    await until("the refusal", () => held.console.says.asked.events === before + 1);
    held.runner.stop();
    await held.done;
    // Asked once more at the session's end, whatever the hold, and refused: what waited went
    // with the session, and the runner's line says how many, that the agent was cut and the
    // session's end among them.
    expect(held.console.says.asked.events).toBe(before + 2);
    expect(held.console.events()).toHaveLength(1);
    expect(held.log.filter((line) => line === kept)).toHaveLength(1);
    expect(held.log).toContain(
      `4 events of session ${id} were let go unsent when it ended: the console takes no more of it within the hour (transcript.too_many)`,
    );
    expect(held.log.indexOf(kept)).toBeLessThan(
      held.log.findIndex((line) => line.includes("were let go unsent when it ended")),
    );

    // Refused for the first time as the session ends: nothing is kept, and no line says so.
    const last = setup();
    const other = await last.begun();
    other.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await until("the transcript", () => last.console.events().length === 3);
    last.console.says.full.events = true;
    last.runner.stop();
    await last.done;
    expect(last.console.events()).toHaveLength(3);
    expect(last.log.some((line) => line.includes("kept and sent again later"))).toBe(false);
    expect(last.log).toContain(
      `1 event of session ${id} was let go unsent when it ended: the console takes no more of it within the hour (transcript.too_many)`,
    );

    // A console that is away as the session ends takes none either, and the line says which.
    const away = setup();
    const third = await away.begun();
    third.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await until("the transcript", () => away.console.events().length === 3);
    away.console.says.away = true;
    away.runner.stop();
    await away.done;
    expect(away.log).toContain(
      `1 event of session ${id} was let go unsent when it ended: the console did not take it (network)`,
    );
  });

  it("tries a session the console would not begin within the hour again after the cool-down, and loses nothing it was to hand over", async ({
    setup,
  }) => {
    // A cool-down far longer than any pause of the test's, which the test passes by moving the
    // clock: what is tried before it ends is decided by the clock alone.
    const time = heldClock();
    const { console, product, log, saved } = setup({
      now: time.now,
      coolDownMs: 20_000,
      before: (at) => {
        at.says.full.sessions = true;
      },
    });
    console.signal({ text: "Begin." });
    await until("the refusal", () => console.says.asked.sessions === 1);
    expect(log).toContain(
      "the console begins no more sessions of this account within the hour (transcript.too_many_sessions); tried again after the cool-down",
    );
    // Not at once: after the cool-down, as for an agent that could not go on. The pause gives an
    // early try its chance to come: none does.
    await sleep(100);
    expect(console.says.asked.sessions).toBe(1);
    expect(product.sessions).toHaveLength(0);
    expect(saved.every((state) => state.delivered === 0)).toBe(true);
    console.says.full.sessions = false;
    time.runFrom(time.now() + 21_000);
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("#1 · tell · Jane · 14:02]\nBegin.");
  });
});
