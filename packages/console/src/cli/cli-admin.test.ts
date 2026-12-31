import { describe, expect, it } from "vitest";
import { EXIT } from "./cli.js";
import { BOB, CATEGORY, ME, PERSON, PROJECT, WHEN, WHEN_SAID } from "./testing/board.js";
import {
  fakeConsole,
  IN,
  memoryDirectory,
  memoryStore,
  ORIGIN,
  pageOf,
  peopleOf,
  refusalOf,
  SIGNED_IN,
} from "./testing/cli.js";

// What an administrator sets up: projects, people, teams, tokens and the workspace.

describe("configuring, as the person", () => {
  const OPS = {
    ...PROJECT,
    id: "0199c4d8-0000-7000-8000-000000000051",
    key: "ops",
    name: "Operations",
    description: "Runs the place.",
    color: "teal",
    symbol: "OP",
    role: "owner",
    openDecisions: 0,
  };
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it("writes a person's work email, or none, and prints it where the console answers one (ADR-0069)", async () => {
    const mailed = { ...BOB, email: "bob@example.test" };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`PATCH /api/v1/people/${BOB.id}`]: [{ body: mailed }, { body: { ...BOB, email: null } }],
    });
    const written = await cli("person email bob Bob@Example.test");
    expect(calls.find((call) => call.key === `PATCH /api/v1/people/${BOB.id}`)?.body).toEqual({
      email: "Bob@Example.test",
    });
    expect(written.out()).toBe("bob  Bob Example  <bob@example.test>  (member)\n");
    const cleared = await cli("person email bob none");
    expect(calls.at(-1)?.body).toEqual({ email: null });
    expect(cleared.out()).toBe("bob  Bob Example  (member)\n");
    await refuses("person email bob", "Say whom and their address: console person email");
  });

  it("writes what a member does, or none, and prints it beside their name (ADR-0084)", async () => {
    const titled = { ...BOB, title: "Release engineer" };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`PATCH /api/v1/people/${BOB.id}`]: [{ body: titled }, { body: { ...BOB, title: null } }],
    });
    const written = await cli('person title bob "Release engineer"');
    expect(calls.find((call) => call.key === `PATCH /api/v1/people/${BOB.id}`)?.body).toEqual({
      title: "Release engineer",
    });
    expect(written.out()).toBe("bob  Bob Example, Release engineer  (member)\n");
    const cleared = await cli("person title bob none");
    expect(calls.at(-1)?.body).toEqual({ title: null });
    expect(cleared.out()).toBe("bob  Bob Example  (member)\n");
    await refuses("person title bob", "Say whom and what they do: console person title");
  });

  it("lists the people and says what one is", async () => {
    const dana = {
      id: "0199c4d8-0000-7000-8000-000000000077",
      host: "gh",
      login: "dana",
      createdAt: WHEN,
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people": {
        body: {
          items: [
            PERSON,
            BOB,
            {
              ...BOB,
              id: "0199c4d8-0000-7000-8000-000000000078",
              login: "erin",
              name: null,
              status: "deactivated",
              deactivatedAt: WHEN,
            },
          ],
          listed: [dana],
          organization: null,
        },
      },
      "GET /api/v1/people?login=Bob": peopleOf(BOB),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "GET /api/v1/people?login=carol": peopleOf(),
      "GET /api/v1/people?login=%40carol": peopleOf(),
      [`PATCH /api/v1/people/${BOB.id}`]: { body: { ...BOB, role: "admin" } },
    });
    const list = await cli("people");
    expect(list.out()).toBe(
      "alice  (member)\nbob  Bob Example  (member)\nerin  (member, deactivated)\ndana  (let in at GitHub, not signed in yet)\n",
    );
    const role = await cli("person role Bob admin");
    expect(calls.find((call) => call.key === `PATCH /api/v1/people/${BOB.id}`)?.body).toEqual({
      role: "admin",
    });
    expect(role.out()).toBe("bob  Bob Example  (admin)\n");
    await refuses("person role bob boss", "Not a role in the workspace");
    await refuses("person role carol admin", "console people");
    await refuses(
      "person",
      "Say which member, or what to do: console person <member>  |  person role",
    );
  });

  it("reads one member by the singular: what they do, whom they report to and who to them, and their teams", async () => {
    const mira = {
      ...PERSON,
      id: "0199c4d8-0000-7000-8000-000000000079",
      login: "mira@acme.example",
      handle: "mira",
      kind: "agent",
      title: "Marketing",
      managerId: BOB.id,
    };
    const team = {
      id: "0199c4d8-0000-7000-8000-000000000071",
      key: "platform",
      name: "Platform",
      memberIds: [BOB.id],
      createdAt: WHEN,
    };
    const { cli, refuses } = fakeConsole({
      "GET /api/v1/people": peopleOf(PERSON, BOB, mira),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "GET /api/v1/people?login=%40mira": peopleOf(mira),
      "GET /api/v1/people?login=carol": peopleOf(),
      "GET /api/v1/people?login=%40carol": peopleOf(),
      "GET /api/v1/teams": { body: { items: [team] } },
    });
    expect((await cli("person bob")).out()).toBe(
      "bob  Bob Example  (member)\nteams: platform\nthose who report to them: @mira\n",
    );
    const agent = (await cli("person @mira")).out();
    expect(agent).toBe(
      "mira@acme.example @mira  Marketing  (agent account, member, reports to bob)\nhow the account stands: console agent mira\n",
    );
    expect(JSON.parse((await cli("person bob --json")).out())).toMatchObject({ id: BOB.id });
    await refuses("person carol", "console people");
  });

  it("lets a login in, takes a listing away, and takes a person out and back in", async () => {
    const dana = {
      id: "0199c4d8-0000-7000-8000-000000000077",
      host: "google",
      login: "dana@acme.test",
      createdAt: WHEN,
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people": { body: { items: [PERSON, BOB], listed: [dana], organization: null } },
      "GET /api/v1/people?login=Bob": peopleOf(BOB),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "POST /api/v1/listings": { status: 201, body: dana },
      [`DELETE /api/v1/listings/${dana.id}`]: { status: 204 },
      [`PATCH /api/v1/people/${BOB.id}`]: {
        body: { ...BOB, status: "deactivated", deactivatedAt: WHEN },
      },
    });
    const add = await cli("person add dana@acme.test");
    expect(calls.find((call) => call.key === "POST /api/v1/listings")?.body).toEqual({
      host: "google",
      login: "dana@acme.test",
    });
    expect(add.out()).toBe("dana@acme.test  (let in at Google, not signed in yet)\n");
    await cli("person add dana --host gh");
    expect(calls.filter((call) => call.key === "POST /api/v1/listings").at(-1)?.body).toEqual({
      host: "gh",
      login: "dana",
    });
    await refuses("person add dana --host gitlab", "Not a provider people sign in through: gitlab");
    const remove = await cli("person remove Dana@acme.test");
    expect(calls.some((call) => call.key === `DELETE /api/v1/listings/${dana.id}`)).toBe(true);
    expect(remove.out()).toBe("dana@acme.test is no longer let in.\n");
    await refuses("person remove bob", "person deactivate");
    const out = await cli("person deactivate Bob");
    expect(
      calls.filter((call) => call.key === `PATCH /api/v1/people/${BOB.id}`).at(-1)?.body,
    ).toEqual({ status: "deactivated" });
    expect(out.out()).toBe("bob  Bob Example  (member, deactivated)\n");
    await cli("person reactivate bob");
    expect(
      calls.filter((call) => call.key === `PATCH /api/v1/people/${BOB.id}`).at(-1)?.body,
    ).toEqual({ status: "active" });
    await refuses("person forget bob", "Say which member, or what to do: console person <member>");
  });

  it("says when a member is erased, calls it off, and begins at once only when told so (ADR-0406)", async () => {
    const out = { ...BOB, status: "deactivated", deactivatedAt: WHEN };
    const waits = { ...out, eraseAt: "2031-07-03T09:00:00.000Z" };
    const erase = `POST /api/v1/people/${BOB.id}/erase`;
    const callOff = `DELETE /api/v1/people/${BOB.id}/erase`;
    const answered = {
      person: waits,
      erasedAt: null,
      stands: "waiting",
      sessionsLeft: 0,
      monthsAway: [],
      namesLeft: false,
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people?login=bob": peopleOf(waits),
      "GET /api/v1/people": peopleOf(waits),
      [erase]: { body: answered },
      [callOff]: { body: out },
    });
    const asked = await cli("person erase bob --for-good");
    expect(asked.out()).toBe(
      "bob is to be erased on 2031-07-03. Until then nothing is gone. To call it off: console person erase bob --call-off\n",
    );
    const bodies = () => calls.filter((call) => call.key === erase).map((call) => call.body);
    expect(bodies()).toEqual([{}]);
    await cli("person erase bob --for-good --now");
    expect(bodies()).toEqual([{}, { now: true }]);
    // At once is no less for good: the flag that says so is asked for with it.
    await refuses("person erase bob --now", "console person erase <member> --for-good");
    // Before it is asked for, the command says who may have it at once.
    const whose =
      "where the console holds several workspaces, for an administrator who operates it too";
    await refuses("person erase bob", `at once with --now (${whose})`);
    expect((await cli("person erase --help")).out()).toContain(`--now: begins at once; ${whose}.`);
    expect((await cli("people")).out()).toContain("deactivated, to be erased on 2031-07-03");
    const kept = await cli("person erase bob --call-off");
    expect(calls.filter((call) => call.key === callOff)).toHaveLength(1);
    expect(kept.out()).toContain("deactivated)");
    await refuses("person erase bob --call-off --now", "goes with nothing else");
    await refuses("person erase bob --call-off --for-good", "goes with nothing else");
    await refuses("person erase --writer slack:U0GUEST99 --for-good --now", "--writer removes at");
    await refuses("person erase --writer slack:U0GUEST99 --call-off", "--writer removes at");
  });

  it("says how else a member is erased where one at once is not the administrator's (ADR-0406)", async () => {
    const { cli } = fakeConsole({
      "GET /api/v1/people?login=bob": peopleOf({
        ...BOB,
        status: "deactivated",
        deactivatedAt: WHEN,
      }),
      [`POST /api/v1/people/${BOB.id}/erase`]: refusalOf(
        403,
        "person.erase_now_forbidden",
        "Only an administrator who runs the whole console has a member erased at once, signed in themselves",
      ),
    });
    const refused = await cli("person erase bob --for-good --now", { exit: EXIT.failed });
    expect(refused.err()).toContain("person.erase_now_forbidden");
    expect(refused.err()).toContain("who runs the whole console");
    expect(refused.err()).toContain(
      "With the seven days: console person erase <member> --for-good\n",
    );
    expect(refused.out()).toBe("");
  });

  it("says that letting a login in again called an erasure off (ADR-0406)", async () => {
    const listing = { id: BOB.id, host: "gh", login: "bob", createdAt: WHEN };
    const { cli } = fakeConsole({
      "POST /api/v1/listings": [
        { status: 201, body: listing },
        { status: 201, body: { ...listing, erasureCalledOff: true } },
      ],
    });
    const line = "bob  (let in at GitHub, not signed in yet)\n";
    expect((await cli("person add bob")).out()).toBe(line);
    expect((await cli("person add bob")).out()).toBe(
      `${line}The erasure of bob that waited is called off: signing in again, they go on where they were.\n`,
    );
  });

  it("erases a member for good, only when told so, and prints their id alone (ADR-0352)", async () => {
    const out = { ...BOB, status: "deactivated", deactivatedAt: WHEN };
    const anchor = { ...out, login: "removed member", name: null, erased: true };
    const erase = `POST /api/v1/people/${BOB.id}/erase`;
    const stands = {
      person: anchor,
      erasedAt: WHEN,
      stands: "gone",
      sessionsLeft: 0,
      monthsAway: [],
      namesLeft: false,
      linesLeft: [],
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people?login=bob": peopleOf(out),
      "GET /api/v1/people?login=erin": peopleOf(PERSON),
      [erase]: [
        { body: { ...stands, stands: "going", sessionsLeft: 2 } },
        { body: { ...stands, monthsAway: ["2031-03"], namesLeft: true } },
        { body: { ...stands, linesLeft: ["signInNote", "policyLink"] } },
      ],
      [`POST /api/v1/people/${PERSON.id}/erase`]: refusalOf(
        409,
        "person.still_in",
        "the member is still in: let them go first, then erase them",
      ),
    });
    // Without the flag nothing is asked of the console, and the refusal says what to type.
    await refuses("person erase bob", "console person erase <member> --for-good");
    await refuses("person erase --for-good", "Say whom: console person erase");
    const erased = await cli("person erase bob --for-good");
    expect(calls.filter((call) => call.key === erase)).toHaveLength(1);
    // What is still being removed is said, with the way to see how it stands.
    expect(erased.out()).toBe(
      `Erased for good: member ${BOB.id}, ${WHEN_SAID}. What they wrote stays under that id.\nNot everything is gone yet: older lines of the feed may still name them, and 2 of their conversation records are left. The console goes on by itself until nothing is left. Ask again with that id to see how it stands.\n`,
    );
    expect(erased.out()).not.toMatch(/bob|Bob Example/);
    // By the id the erasure answered, where nobody finds them by a name any more.
    const again = await cli(`person erase ${BOB.id} --for-good`);
    expect(calls.filter((call) => call.key === erase)).toHaveLength(2);
    // Asked again, how it stands now: nothing under way, a month not reached, words left.
    expect(again.out()).not.toContain("Not everything is gone yet");
    expect(again.out()).toContain(
      "The records of 2031-03 are no longer in the console's database and were not reached: whoever keeps those months removes them there.",
    );
    expect(again.out()).toContain("A name that may be theirs was left in older lines");
    expect(again.out()).not.toContain("console workspace public");
    // The workspace's own lines that hold the same name, with the command that changes just those.
    const lines = await cli(`person erase ${BOB.id} --for-good`);
    expect(lines.out()).toBe(
      `Erased for good: member ${BOB.id}, ${WHEN_SAID}. What they wrote stays under that id.\nThe same name or address stands in what the workspace says to anyone who reads it, and the console does not rewrite it. See whether it means them, and change it where it does: console workspace public --sign-in-note <line|none> --policy-link <https address|none>\n`,
    );
    // A member who is in is refused by the console, and the command says what to do first.
    const refused = await cli("person erase erin --for-good", { exit: EXIT.failed });
    expect(refused.err()).toContain("person.still_in");
    expect(refused.err()).toContain("console person deactivate <member>");
    expect(refused.out()).toBe("");
  });

  it("removes what someone outside the workspace wrote, by the account a wake names, only when told so (ADR-0354)", async () => {
    const erase = "POST /api/v1/outsiders/erase";
    const none = { words: 0, counts: 0, signals: 0, events: 0, monthsAway: [], textsLeft: [] };
    const { calls, cli, refuses } = fakeConsole({
      [erase]: [
        { body: { ...none, words: 2, counts: 1, signals: 3, events: 1, more: false } },
        { body: { ...none, more: false } },
        refusalOf(409, "outsider.is_member", "That account is one a member holds."),
        refusalOf(409, "outsider.is_place", "That id is a conversation's."),
        { body: { ...none, more: false } },
      ],
    });
    // Without the flag, or with a name that is no account of a source, nothing is asked of the
    // console, and the refusal says what to type.
    const form = "console person erase --writer <source>:<account> --for-good";
    await refuses("person erase --writer slack:U0GUEST99", form);
    await refuses("person erase --writer U0GUEST99 --for-good", form);
    await refuses("person erase --writer slack:U0 --for-good extra", form);
    await refuses("person erase bob --writer slack:U0GUEST99 --for-good", form);
    // The other halves of a wake's key and of its words, which cannot be undone once searched
    // for: a conversation, a message, a day, an id another messenger spells.
    const slacks =
      "is no writer's id at slack: one is a member's (U0123ABCD) or an app's (B0123ABCD), as a wake says who wrote";
    for (const id of ["C0OPSABC1", "DGUESTROOM", "2026-12-28", "600000000000000042", "U0A1"]) {
      await refuses(`person erase --writer slack:${id} --for-good`, slacks);
    }
    await refuses(
      "person erase --writer discord:U0GUEST99 --for-good",
      "is no writer's id at discord: one is an account's, seventeen to nineteen digits",
    );
    for (const id of ["2026-12-28", "invoices"]) {
      await refuses(
        `person erase --writer elsewhere:${id} --for-good`,
        "is no writer's id at elsewhere: one is eight characters or more, a digit among them",
      );
    }
    expect(calls.filter((call) => call.key === erase)).toHaveLength(0);
    const removed = await cli("person erase --writer slack:U0GUEST99 --for-good");
    expect(calls.filter((call) => call.key === erase).at(-1)?.body).toEqual({
      source: "slack",
      writer: "U0GUEST99",
    });
    // In counts, and never the account.
    expect(removed.out()).toBe(
      "Removed for good: what 3 wakes carried, 1 event of a transcript sealed, a word of the writer in 2 accounts, their id in the day's counts of 1 account. Every account's word of a writer, every wake of that source and every event of a transcript that the console's database holds was read. What members wrote stays, where it names the account too. Each account's runner lets go of what it holds of them within two minutes, or, where it is off, once it runs again within two days; what one hands over meanwhile, the same command finds after. What the agent's product and the messenger keep, the console does not reach.\n",
    );
    expect(removed.out()).not.toContain("U0GUEST99");
    // One call read everything, so nothing was said on the way.
    expect(removed.err()).toBe("");
    const again = await cli("person erase --writer slack:U0GUEST99 --for-good");
    expect(again.out()).toBe(
      "Nothing of that account was found to remove. Every account's word of a writer, every wake of that source and every event of a transcript that the console's database holds was read. What members wrote stays, where it names the account too.\n",
    );
    // An account the console knows a member by is refused there, and the command says what to do.
    const refused = await cli("person erase --writer slack:U0MEMBER5 --for-good", {
      exit: EXIT.failed,
    });
    expect(refused.err()).toContain("outsider.is_member");
    expect(refused.err()).toContain("console person erase <member> --for-good");
    expect(refused.out()).toBe("");
    // And so is a conversation's id that is spelled as an account's.
    const place = await cli("person erase --writer discord:600000000000000042 --for-good", {
      exit: EXIT.failed,
    });
    expect(place.err()).toContain("outsider.is_place");
    expect(place.err()).toContain("by the account and never by where they wrote");
    expect(place.out()).toBe("");
    // An id of Slack's may have no digit in it: it is a writer's as any other.
    await cli("person erase --writer slack:UGUESTABC --for-good");
    expect(calls.filter((call) => call.key === erase).at(-1)?.body).toEqual({
      source: "slack",
      writer: "UGUESTABC",
    });
  });

  it("names the long texts that were not reached, by month, and never says then that everything was read (ADR-0357)", async () => {
    const none = { words: 0, counts: 0, signals: 0, events: 0, monthsAway: [], textsLeft: [] };
    const { cli } = fakeConsole({
      "POST /api/v1/outsiders/erase": [
        {
          body: {
            ...none,
            events: 2,
            textsLeft: [{ month: "2026-02", texts: 1 }],
            more: true,
            cursor: "events.2026-02.s.9",
          },
        },
        {
          body: {
            ...none,
            monthsAway: ["2026-01"],
            textsLeft: [
              { month: "2026-02", texts: 2 },
              { month: "2026-03", texts: 1 },
            ],
            more: false,
          },
        },
        { body: { ...none, textsLeft: [{ month: "2026-02", texts: 1 }], more: false } },
        { body: { ...none, textsLeft: [{ month: "2026-02", texts: 1 }], more: false } },
      ],
    });
    const command = "person erase --writer slack:U0GUEST99 --for-good";
    const everything = "every event of a transcript that the console's database holds was read";
    // Added up over every call, each month once.
    const removed = await cli(command);
    expect(removed.out()).not.toContain(everything);
    expect(removed.out()).toContain(
      "Every account's word of a writer and every wake of that source was read, and of the transcripts that the console's database holds every event but for the texts named below.",
    );
    expect(removed.out().split("\n").slice(1)).toEqual([
      "The records of 2026-01 are no longer in the console's database and were not reached: whoever keeps those months removes them there.",
      "Not reached: 3 long texts of 2026-02, 1 long text of 2026-03. The store did not hand them out, or did not let them or a picture beside them go, as of objects in a colder class. Each stays as it was, whether it names the account or not. Have whoever keeps the store bring the objects of those months back, and say the same words again.",
      "",
    ]);
    // Nor does a pass that found nothing say that nothing is there.
    const nothing = await cli(command);
    expect(nothing.out()).not.toContain(everything);
    expect(nothing.out()).toContain(
      "Nothing of that account was found to remove in what could be read. ",
    );
    expect(nothing.out()).toContain("\nNot reached: 1 long text of 2026-02. ");
    const program = await cli(`${command} --json`);
    expect(JSON.parse(program.out())).toEqual({
      ...none,
      textsLeft: [{ month: "2026-02", texts: 1 }],
    });
  });

  it("goes on with a removal until nothing is left to read, says what went on the way, and adds it up (ADR-0357)", async () => {
    const erase = "POST /api/v1/outsiders/erase";
    const none = { words: 0, counts: 0, signals: 0, events: 0, monthsAway: [], textsLeft: [] };
    const { calls, cli } = fakeConsole({
      [erase]: [
        { body: { ...none, more: true, cursor: "words" } },
        { body: { ...none, words: 1, counts: 1, signals: 2, more: true, cursor: "events" } },
        { body: { ...none, events: 7, more: true, cursor: "events.2026-11.s.9" } },
        { body: { ...none, events: 1, monthsAway: ["2031-03", "2031-04"], more: false } },
        // The same again, by a program, and broken off in its middle.
        { body: { ...none, words: 1, more: true, cursor: "events" } },
        { body: { ...none, events: 2, more: false } },
        { body: { ...none, signals: 4, more: true, cursor: "events" } },
        refusalOf(503, "server.busy", "The console is busy."),
        refusalOf(403, "auth.forbidden", "Only an administrator."),
        // A console that says more is left and not where would be asked for ever.
        { body: { ...none, more: true } },
        { body: { ...none, more: true, cursor: "events" } },
        { body: { ...none, more: true, cursor: "events" } },
      ],
    });
    const asked = () =>
      calls
        .filter((call) => call.key === erase)
        .map((call) => (call.body as { cursor?: string }).cursor);
    const command = "person erase --writer slack:U0GUEST99 --for-good";
    const removed = await cli(command);
    // Each call goes on where the one before said.
    expect(asked()).toEqual([undefined, "words", "events", "events.2026-11.s.9"]);
    expect(removed.out()).toMatch(
      /^Removed for good: what 2 wakes carried, 8 events of a transcript sealed, a word of the writer in 1 account, their id in the day's counts of 1 account\. /,
    );
    // The months that are no longer the console's are named, as of a member erased.
    expect(removed.out().split("\n").slice(1)).toEqual([
      "The records of 2031-03, 2031-04 are no longer in the console's database and were not reached: whoever keeps those months removes them there.",
      "",
    ]);
    expect(removed.err().trimEnd().split("\n")).toEqual([
      "Removed so far: what 0 wakes carried, 0 events of a transcript sealed, a word of the writer in 0 accounts, their id in the day's counts of 0 accounts. Reading on.",
      "Removed so far: what 2 wakes carried, 0 events of a transcript sealed, a word of the writer in 1 account, their id in the day's counts of 1 account. Reading on.",
      "Removed so far: what 2 wakes carried, 7 events of a transcript sealed, a word of the writer in 1 account, their id in the day's counts of 1 account. Reading on.",
    ]);
    // For a program, the whole of it alone on standard output.
    const program = await cli(`${command} --json`);
    expect(JSON.parse(program.out())).toEqual({ ...none, words: 1, events: 2 });
    // Broken off, it says what is gone already, that not everything was read, and what to do.
    const broken = await cli(command, { exit: EXIT.failed });
    expect(broken.out()).toBe("");
    expect(broken.err()).toContain(
      "Not everything was read. Removed so far: what 4 wakes carried, 0 events of a transcript sealed",
    );
    expect(broken.err()).toContain("Ask again: what went is gone, and the rest is found.");
    // Refused at the first call, nothing was read and nothing is said of a part.
    const refused = await cli(command, { exit: EXIT.failed });
    expect(refused.err()).not.toContain("Not everything was read");
    for (let time = 0; time < 2; time += 1) {
      const endless = await cli(command, { exit: EXIT.failed });
      expect(endless.out()).toBe("");
    }
    expect(calls.filter((call) => call.key === erase)).toHaveLength(12);
  });

  it("makes a project, reads it, changes it, and gives it an image or takes it away", async () => {
    const { calls, cli, refuses } = fakeConsole({
      "POST /api/v1/projects": { status: 201, body: OPS },
      "GET /api/v1/projects/ops": { body: OPS },
      "PATCH /api/v1/projects/ops": { body: { ...OPS, name: "Ops", symbol: null } },
      "POST /api/v1/projects/ops/icon": {
        body: { ...OPS, icon: { sha256: "a".repeat(64), contentType: "image/png" } },
      },
      "DELETE /api/v1/projects/ops/icon": { body: OPS },
    });
    const made = await cli(
      'project new ops Operations --description "Runs the place." --visibility private --skills none --color teal --symbol OP',
    );
    expect(calls.find((call) => call.key === "POST /api/v1/projects")?.body).toEqual({
      key: "ops",
      name: "Operations",
      description: "Runs the place.",
      visibility: "private",
      skillsAddress: null,
      color: "teal",
      symbol: "OP",
    });
    expect(made.out()).toContain("Project made: Operations (ops)");
    expect(made.out()).toContain("console use ops");
    const one = await cli("project ops");
    expect(one.out()).toContain("project ops: Operations");
    expect(one.out()).toContain("visibility: private  role: owner  skills: the organization's");
    expect(one.out()).toContain("color: teal  symbol: OP  glyph: none  image: none");
    expect(one.out()).toContain("Runs the place.");
    const changed = await cli("project edit ops --name Ops --symbol none");
    expect(calls.find((call) => call.key === "PATCH /api/v1/projects/ops")?.body).toEqual({
      name: "Ops",
      symbol: null,
    });
    // The fields sent, by the words of their flags, and the project's head as it stands now,
    // never its description (ADR-0218).
    expect(changed.out()).toMatch(/^Changed on project ops: name, symbol\.\nproject ops: Ops\n/);
    expect(changed.out()).toContain("symbol: none");
    expect(changed.out()).not.toContain("Runs the place.");
    const pictured = await cli("project icon ops mark.png", {
      readBytes: async (path) =>
        path === "mark.png" ? PNG : Promise.reject(new Error("no such file")),
    });
    expect(
      calls.find((call) => call.key === "POST /api/v1/projects/ops/icon")?.init?.body,
    ).toBeInstanceOf(FormData);
    expect(pictured.out()).toContain("image: image/png");
    expect(pictured.out()).not.toContain("Runs the place.");
    const bare = await cli("project icon ops --remove");
    expect(bare.out()).toContain("image: none");
    await refuses("project new ops", "Say the key and the name: console project new");
    await refuses("project edit ops", "Say what to change: --name, --description");
    await refuses("project icon ops", "Say which project and which image: console project icon");
    await refuses(
      "project icon ops mark.png --remove",
      "Say which project and which image: console project icon",
    );
    await refuses("project new ops Operations --color crimson", "Not a colour: crimson");
    await refuses("project new ops Operations --visibility secret", "Not a visibility: secret");
  });

  it("gives a project's mark an icon of the pack by its name, and answers a name that is none with the pack's", async () => {
    const { calls, cli } = fakeConsole({
      "POST /api/v1/projects": { status: 201, body: { ...OPS, glyph: "flag" } },
      "PATCH /api/v1/projects/ops": { body: { ...OPS, glyph: null } },
    });
    await cli("project new ops Operations --glyph flag");
    expect(calls.find((call) => call.key === "POST /api/v1/projects")?.body).toEqual({
      key: "ops",
      name: "Operations",
      glyph: "flag",
    });
    const cleared = await cli("project edit ops --glyph none");
    expect(calls.find((call) => call.key === "PATCH /api/v1/projects/ops")?.body).toEqual({
      glyph: null,
    });
    expect(cleared.out()).toContain("symbol: OP  glyph: none  image: none");
    // A name that is none of the pack's sends nothing, and says what the pack holds.
    const sent = calls.length;
    for (const name of ["no-such-icon", "Flag", "constructor", ""]) {
      const wrong = await cli(`project edit ops --glyph "${name}"`, { exit: EXIT.usage });
      expect(wrong.err()).toContain("The pack's icons: ");
      expect(wrong.err()).toContain("calendar");
    }
    expect(calls).toHaveLength(sent);
  });

  it("archives a project and restores it by its key, lists the archived, and says of one that it is read and not written in (ADR-0193)", async () => {
    const ARCHIVED = { ...OPS, archivedAt: WHEN };
    const { calls, cli } = fakeConsole({
      "POST /api/v1/projects/ops/archive": { body: ARCHIVED },
      "POST /api/v1/projects/ops/restore": { body: { ...OPS, archivedAt: null } },
      "GET /api/v1/projects/ops": { body: ARCHIVED },
      "GET /api/v1/projects?archived=true": { body: { items: [ARCHIVED] } },
      "GET /api/v1/me": { body: ME },
      "POST /api/v1/projects/ops/tasks": refusalOf(
        409,
        "project.archived",
        "The project is archived.",
      ),
    });
    const put = await cli("project archive ops");
    expect(calls.at(-1)).toMatchObject({ key: "POST /api/v1/projects/ops/archive" });
    expect(calls.at(-1)?.body).toBeUndefined();
    expect(put.out()).toBe(
      "Archived: Operations (ops). It is out of the listings and nothing is written in it; its record is read as before, by its key. To bring it back: console project restore ops\n",
    );
    const back = await cli("project restore ops");
    expect(calls.at(-1)).toMatchObject({ key: "POST /api/v1/projects/ops/restore" });
    expect(back.out()).toBe(
      "Restored: Operations (ops). It is in the listings and worked in again, as it was left.\n",
    );
    // One archived says so wherever it is read, with the line that brings it back.
    const one = await cli("project ops");
    expect(one.out()).toContain("\narchived: ");
    expect(one.out()).toContain(
      "nothing is written in it until an administrator restores it: console project restore ops",
    );
    const listed = await cli("projects --archived");
    expect(listed.out()).toMatch(/^ops {2}Operations {2}\(owner; archived [^)]+\)\n$/);
    const here = { ...SIGNED_IN, CONSOLE_PROJECT: "ops" };
    const who = await cli("whoami", { env: here });
    expect(who.out()).toContain(
      "project ops (Operations), named by CONSOLE_PROJECT, which is archived: it is read, and nothing is written in it until an administrator restores it (console project restore ops --url https://console.test)",
    );
    const asJson = await cli("whoami --json", { env: here });
    expect(JSON.parse(asJson.out())).toMatchObject({ project: "ops", projectArchived: true });
    const used = await cli("use ops", { directory: memoryDirectory().store });
    expect(
      used
        .out()
        .startsWith(
          "The project is archived: it is read from here, and nothing is written in it until an administrator restores it: console project restore ops\n",
        ),
    ).toBe(true);
    // A write there is refused, and the answer says what brings the project back.
    const refused = await cli('task new "A task"', { env: here, exit: EXIT.failed });
    expect(refused.err()).toContain("project.archived: The project is archived.");
    // With the project's own key, read off the address that was refused: the line is one to run.
    expect(refused.err()).toContain(
      `An administrator brings it back first: console project restore ops --url ${ORIGIN}\n`,
    );
    expect(refused.err()).not.toContain("<key>");
    // Refused at an address that names no project, the line lists the archived by their keys.
    const elsewhere = fakeConsole({
      "POST /api/v1/pack-notes": refusalOf(409, "project.archived", "The project is archived."),
    });
    await elsewhere.refuses(
      'skill note --none "A job no skill fit."',
      `An administrator brings it back first, by its key, which this lists: console projects --archived --url ${ORIGIN}\n`,
      { exit: EXIT.failed },
    );
    for (const args of [
      ["project", "archive"],
      ["project", "restore"],
      ["project", "archive", "ops", "web"],
    ]) {
      const wrong = await cli(args, { exit: EXIT.usage });
      expect(wrong.err(), args.join(" ")).toContain(`console project ${args[1]} <key>`);
    }
  });

  it("prints what the workspace holds against what it may, a line each (ADR-0365)", async () => {
    const { cli, refuses } = fakeConsole({
      "GET /api/v1/workspace/usage": [
        {
          body: {
            items: [
              { bound: "projects", used: 12, limit: 500, near: false },
              { bound: "people", used: 4, limit: 5, near: true },
              { bound: "agentAccounts", used: 3, limit: 3, near: true },
              { bound: "storedBytes", used: 5 * 1024 * 1024, limit: null, near: false },
              { bound: "plugins", used: 0, limit: null, near: false },
              // What a later console counts stands under the name it was sent with.
              { bound: "constructor", used: 1, limit: 0, near: true },
            ],
          },
        },
        refusalOf(403, "auth.forbidden", "Only an administrator may do this."),
      ],
    });
    expect((await cli("workspace usage")).out()).toBe(
      [
        "what the workspace holds:",
        "  projects: 12 of 500",
        "  people: 4 of 5  nearly full",
        "  agent accounts: 3 of 3  full",
        "  files: 5242880 bytes (5.0 MiB)",
        "  plugins on: 0",
        "  constructor: 1 of 0  full",
        "",
      ].join("\n"),
    );
    // A member is told what the console answers: this is an administrator's to read.
    await refuses("workspace usage", "Only an administrator may do this.", { exit: EXIT.failed });
    await refuses("workspace usage acme", "What the workspace holds takes no name");
  });

  it("calls the workspace something else for an administrator, and says what it was called", async () => {
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "PATCH /api/v1/workspace": { body: { ...ME.workspace, name: "Acme Harbor" } },
    });
    const named = await cli(["workspace", "edit", "--name", "Acme Harbor"]);
    // With the name it had, so that a name somebody else gave it meanwhile is not lost.
    expect(calls.find((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      name: { from: "Acme", to: "Acme Harbor" },
    });
    expect(named.out()).toContain("workspace Acme Harbor\n");
    expect(named.err()).toBe("It was called Acme.\n");
    await refuses("workspace edit", "Say what to change: --name <name>, --people-visibility");
  });

  it("says that somebody else named the workspace at the same moment", async () => {
    const { refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "PATCH /api/v1/workspace": {
        status: 409,
        body: {
          error: {
            code: "workspace.changed_meanwhile",
            message: "The workspace has another name by now: read it again. Nothing was changed.",
          },
        },
      },
    });
    await refuses("workspace edit --name Harbor", "The workspace has another name by now", {
      exit: EXIT.failed,
    });
  });

  it("shows the workspace's settings, and changes who sees whom for an administrator", async () => {
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": {
        body: { ...ME, workspace: { ...ME.workspace, peopleVisibility: "everyone" } },
      },
      "PATCH /api/v1/workspace": {
        body: { ...ME.workspace, peopleVisibility: "shared_projects" },
      },
    });
    const shown = await cli("workspace");
    expect(shown.out()).toContain("workspace Acme");
    expect(shown.out()).toContain("people visibility: everyone");
    const changed = await cli("workspace edit --people-visibility shared-projects");
    expect(calls.find((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      peopleVisibility: "shared_projects",
    });
    expect(changed.out()).toContain("people visibility: shared_projects");
    // What auto means is said where the week is left to it, and not beside a day that was
    // chosen: "monday (auto: ...)" read as two answers.
    expect(changed.out()).toContain(
      "week begins on: auto  (as each device has it; an agent account's briefing of the week on Monday)\n",
    );
    const onMonday = await fakeConsole({
      "GET /api/v1/me": { body: { ...ME, workspace: { ...ME.workspace, weekStart: "monday" } } },
    }).cli("workspace");
    expect(onMonday.out()).toContain("week begins on: monday\n");
    expect(changed.out()).toContain("time zone: none");
    // The week and the time zone go the same way; none takes the zone away.
    await cli("workspace edit --week-start monday --time-zone Asia/Seoul");
    await cli("workspace edit --time-zone none");
    expect(
      calls.filter((call) => call.key === "PATCH /api/v1/workspace").map((call) => call.body),
    ).toEqual([
      { peopleVisibility: "shared_projects" },
      { weekStart: "monday", timeZone: "Asia/Seoul" },
      { timeZone: null },
    ]);
    await refuses("workspace edit --people-visibility friends", "Not who sees whom: friends");
    await refuses("workspace edit --week-start tuesday", "Not a day the week begins on: tuesday");
    await refuses("workspace edit", "Say what to change: --name <name>, --people-visibility");
    // The workspace's language (ADR-0081): one the console speaks, or none.
    const before = calls.length;
    await cli("workspace edit --language ko");
    await cli("workspace edit --language none");
    expect(
      calls
        .slice(before)
        .filter((call) => call.key === "PATCH /api/v1/workspace")
        .map((call) => call.body),
    ).toEqual([{ language: "ko" }, { language: null }]);
    await refuses("workspace edit --language fr", "a language the console speaks, or none");
  });

  it("changes what the workspace says to whoever is not in, and prints it where it says any (ADR-0346, ADR-0347)", async () => {
    const said = {
      signInNote: "Not a member yet? Ask to join.",
      signInLink: "https://chat.example/join",
      contact: null,
      policyLink: null,
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "PATCH /api/v1/workspace": { body: { ...ME.workspace, ...said } },
    });
    // A workspace that says nothing prints its settings as before.
    expect((await cli("workspace")).out()).not.toContain("sign-in note");
    const changed = await cli([
      "workspace",
      "public",
      "--sign-in-note",
      "Not a member yet? Ask to join.",
      "--sign-in-link",
      "https://chat.example/join",
      "--contact",
      "none",
    ]);
    // What the flags say and nothing else; none takes one away.
    expect(calls.find((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      signInNote: "Not a member yet? Ask to join.",
      signInLink: "https://chat.example/join",
      contact: null,
    });
    expect(changed.out()).toBe(
      [
        "sign-in note: Not a member yet? Ask to join.  link: https://chat.example/join  (shown on the sign-in page, and to an account that was refused)",
        "contact: none  policy: none  (shown on the page of what the console keeps, /kept, which anyone reads)",
        "",
      ].join("\n"),
    );
    // A blank takes one away as well, as an emptied field of the settings' form does.
    await cli([
      "workspace",
      "public",
      "--sign-in-note",
      "",
      "--contact",
      "  ",
      "--policy-link",
      " ",
    ]);
    expect(calls.at(-1)?.body).toEqual({ signInNote: null, contact: null, policyLink: null });
    await refuses("workspace public", "Say what to change: --sign-in-note");
    // What no page would show is refused before anything is sent, by the rule the console
    // refuses it with, and an address is not printed back: it may hold a password.
    for (const address of [
      "https:chat.example/join",
      "https://chat.example/join us",
      "https://user:pass@chat.example/",
      "https://github.com@evil.example/",
      "http://chat.example/join",
    ]) {
      for (const flag of ["--sign-in-link", "--policy-link"]) {
        await refuses(
          ["workspace", "public", flag, address],
          new RegExp(
            `^(?![\\s\\S]*chat\\.example)[\\s\\S]*Not an address the pages show: say ${flag} <https address>, its host in letters, digits, hyphens and dots, with no space and no user or password in it, or none\\.`,
          ),
        );
      }
    }
    for (const line of ["\u3164", "\u2800", "\u00ad"]) {
      for (const flag of ["--sign-in-note", "--contact"]) {
        await refuses(
          ["workspace", "public", flag, line],
          `Nothing a reader sees in ${flag}: say a line, or none.`,
        );
      }
    }
    // A character that hides is said as that, and not as a line too long: a joined emoji, tags.
    for (const line of ["Ask \u{1F469}\u200d\u{1F4BB}", "Ask Dana.\u{E0073}\u{E0061}"]) {
      for (const flag of ["--sign-in-note", "--contact"]) {
        await refuses(
          ["workspace", "public", flag, line],
          new RegExp(
            `^(?![\\s\\S]*Ask)[\\s\\S]*A character in ${flag} does not show, as the one that joins an emoji from several does not: say a line of characters a reader sees, or none\\.`,
          ),
        );
      }
    }
    // A word with no flag before it is never said back: an address typed bare may hold a
    // password. Alone, or beside a flag that reads.
    for (const typed of [
      ["https://dana:hunter2@chat.example/join"],
      ["--contact", "Ask Dana.", "https://dana:hunter2@chat.example/join"],
    ]) {
      await refuses(
        ["workspace", "public", ...typed],
        /^(?![\s\S]*(?:hunter2|dana|chat\.example))[\s\S]*This command takes no word beside its options\. Say what to change: --sign-in-note/,
      );
    }
    // Nor is the word after a flag the command does not have: the flag is named, as typed.
    for (const typed of [
      ["--signin-link", "https://dana:hunter2@chat.example/join"],
      ["--signin-link=https://dana:hunter2@chat.example/join"],
    ]) {
      await refuses(
        ["workspace", "public", ...typed],
        /^(?![\s\S]*(?:hunter2|dana|chat\.example))[\s\S]*Not an option of this command: --signin-link\./,
      );
    }
    // The settings print the lines where the workspace says any.
    const shown = await fakeConsole({
      "GET /api/v1/me": { body: { ...ME, workspace: { ...ME.workspace, ...said } } },
    }).cli("workspace");
    expect(shown.out()).toContain(
      "sign-in note: Not a member yet? Ask to join.  link: https://chat.example/join",
    );
    expect(shown.out()).toContain("contact: none  policy: none");
  });

  it("names the organization's short name, its domain and the services its agents work with (ADR-0089)", async () => {
    const named = {
      ...ME.workspace,
      handle: "acme",
      domain: "acme.example",
      services: {
        identity: { kind: "google-workspace" },
        git: { kind: "github", organization: "acme" },
      },
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": [{ body: ME }, { body: { ...ME, workspace: named } }],
      "PATCH /api/v1/workspace": { body: named },
      "POST /api/v1/agents": {
        status: 201,
        body: {
          person: {
            ...PERSON,
            login: "mira@acme.example",
            kind: "agent",
            handle: "mira",
            name: "Mira",
          },
          manager: null,
          supervised: true,
          state: null,
          runner: null,
        },
      },
    });
    const bare = await cli("workspace");
    expect(bare.out()).toContain("handle: none  domain: none");
    expect(bare.out()).toContain("services: none");
    const changed = await cli(
      "workspace edit --handle @acme --domain Acme.Example --service identity=google-workspace --service git=github,organization=acme --service messenger=none",
    );
    expect(calls.find((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      handle: "acme",
      domain: "acme.example",
      services: {
        identity: { kind: "google-workspace" },
        git: { kind: "github", organization: "acme" },
        // No messenger, said both as the list and as the one a console of before the list reads.
        messenger: null,
        messengers: [],
      },
    });
    expect(changed.out()).toContain("handle: acme  domain: acme.example");
    expect(changed.out()).toContain("service identity: google-workspace");
    expect(changed.out()).toContain("service git: github, organization=acme");
    // Taken away with none.
    await cli("workspace edit --handle none --domain none");
    expect(calls.at(-1)?.body).toEqual({ handle: null, domain: null });
    await refuses("workspace edit --service github", "Not a service: github");
    await refuses("workspace edit --service calendar=google", "Not a service: calendar=google");
    await refuses("workspace edit --service git=", "Not a service: git=");
    await refuses(
      "workspace edit --service git=github,organization",
      "Not a parameter of a service: organization",
    );
    await refuses(
      "workspace edit --service git=github,kind=x",
      "Not a parameter of a service: kind=x",
    );

    // An agent account's login is what the identity service makes of the names, unless one is said.
    await cli("agent new mira");
    expect(calls.find((call) => call.key === "POST /api/v1/agents")?.body).toMatchObject({
      host: "google",
      login: "mira@acme.example",
      handle: "mira",
    });
  });

  it("names several messengers, each --service messenger of the line one of them (ADR-0324)", async () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const both = {
      ...ME.workspace,
      services: { messenger: slack, messengers: [slack, discord] },
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: { ...ME, workspace: both } },
      "PATCH /api/v1/workspace": [
        { body: both },
        { body: { ...ME.workspace, services: { messenger: discord, messengers: [discord] } } },
        { body: { ...ME.workspace, services: {} } },
        { body: both },
        { body: { ...both, language: "ko" } },
      ],
    });
    const reads = () => calls.filter((call) => call.key === "GET /api/v1/me").length;
    const sent = () => calls.findLast((call) => call.key === "PATCH /api/v1/workspace")?.body;
    const line =
      "workspace edit --service messenger=slack,workspace=acme.slack.com --service messenger=discord,server=112233445566778899";
    const changed = await cli(line);
    // The list anew, in the order of the line, and its first for a console that reads one.
    expect(sent()).toEqual({ services: { messenger: slack, messengers: [slack, discord] } });
    expect(changed.out()).toContain(
      "service messenger: slack, workspace=acme.slack.com\nservice messenger: discord, server=112233445566778899\n",
    );
    expect(changed.err()).toBe("");
    expect((await cli("workspace")).out()).toContain(
      "service messenger: discord, server=112233445566778899",
    );
    // A line with one names that one alone, so the other is taken away: said, by its kind,
    // where the answer alone shows only what stands. The workspace is read once for it.
    const asked = reads();
    const one = await cli("workspace edit --service messenger=discord,server=112233445566778899");
    expect(sent()).toEqual({ services: { messenger: discord, messengers: [discord] } });
    expect(one.out()).toContain("service messenger: discord, server=112233445566778899");
    expect(one.err()).toBe("No longer named as a messenger: slack.\n");
    expect(reads()).toBe(asked + 1);
    const none = await cli("workspace edit --service messenger=none");
    expect(none.err()).toBe("No longer named as a messenger: slack, discord.\n");
    // A value is had by copying a link: what the link holds is sent, and never the link.
    await cli(
      "workspace edit --service messenger=discord,server=https://discord.com/channels/112233445566778899/223344556677889900 --service messenger=slack,workspace=https://acme.slack.com/archives/C0TEAM",
    );
    expect(sent()).toEqual({ services: { messenger: discord, messengers: [discord, slack] } });
    // A name and a host are taken in small letters, as the domain is, and `none` in any.
    await cli(
      "workspace edit --service git=GitLab,host=Gitlab.acme.example,group=Acme --service messenger=None",
    );
    expect(sent()).toEqual({
      services: {
        git: { kind: "gitlab", host: "gitlab.acme.example", group: "Acme" },
        messenger: null,
        messengers: [],
      },
    });
    // A line that names no messenger changes none, and reads nothing before it.
    const read = reads();
    const other = await cli("workspace edit --language ko");
    expect(other.err()).toBe("");
    expect(reads()).toBe(read);
    // None stands alone: beside a messenger, the line says two things of one list.
    await refuses(
      "workspace edit --service messenger=slack --service messenger=none",
      "messenger=none takes every messenger away, and stands alone: say --service messenger=<kind> once for each messenger the workspace names, or --service messenger=none.",
    );
    await refuses(
      "workspace edit --service messenger=none --service messenger=discord",
      "messenger=none takes every messenger away, and stands alone",
    );
  });

  it("changes nothing where the workspace could not be read before its messengers are named anew, and says what was taken away beside a program's answer", async () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const both = { ...ME.workspace, services: { messenger: slack, messengers: [slack, discord] } };
    const one = { ...ME.workspace, services: { messenger: discord, messengers: [discord] } };
    const { calls, cli } = fakeConsole({
      "GET /api/v1/me": [
        refusalOf(403, "forbidden", "Not yours to read."),
        { body: { ...ME, workspace: both } },
      ],
      "PATCH /api/v1/workspace": { body: one },
    });
    const line = "workspace edit --service messenger=discord,server=112233445566778899";
    // The read that says which messengers the line takes away failed: no change is sent.
    const unread = await cli(line, { exit: EXIT.failed });
    expect(unread.out()).toBe("");
    expect(unread.err()).toContain("Not yours to read.");
    expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/me"]);
    // A program reads one document on standard output: the line of what was taken away is on
    // standard error, beside it.
    const json = await cli(`${line} --json`);
    expect(JSON.parse(json.out())).toMatchObject({ services: { messengers: [discord] } });
    expect(json.err()).toBe("No longer named as a messenger: slack.\n");
    expect(calls.filter((call) => call.key === "PATCH /api/v1/workspace")).toHaveLength(1);
  });

  it("sets, connects and removes the workspace's SkillCDN token for an administrator, and shows it to nobody", async () => {
    const held = {
      ...ME.workspace,
      skills: { ...ME.workspace.skills, packToken: { setAt: "2026-10-18T09:00:00.000Z" } },
    };
    const started = {
      code: "ABCD-EFGH",
      url: "https://skillcdn.test/connect/ABCD-EFGH",
      expiresAt: "2026-10-18T09:10:00.000Z",
      intervalSeconds: 1,
    };
    const { calls, cli, refuses } = fakeConsole({
      "PUT /api/v1/workspace/pack-token": { body: held },
      "DELETE /api/v1/workspace/pack-token": {
        body: { ...ME.workspace, skills: { ...ME.workspace.skills, packToken: null } },
      },
      "POST /api/v1/workspace/pack-token/connect": { status: 201, body: started },
      "POST /api/v1/workspace/pack-token/connect/claim": [
        { body: { status: "pending", ...started } },
        { body: { status: "connected", workspace: held } },
      ],
    });
    const pasted = await cli("workspace pack-token --stdin", {
      readStdin: async () => "scdn_repo_hand\n",
    });
    expect(calls.find((call) => call.key === "PUT /api/v1/workspace/pack-token")?.body).toEqual({
      token: "scdn_repo_hand",
    });
    expect(pasted.out()).toContain("SkillCDN token: set");
    expect(pasted.out()).not.toContain("scdn_repo_hand");
    const connected = await cli("workspace pack-token --connect");
    expect(connected.out()).toContain("ABCD-EFGH");
    expect(connected.out()).toContain("Connected.");
    const removed = await cli("workspace pack-token --remove");
    expect(removed.out()).toContain("SkillCDN token: none");
    await refuses("workspace pack-token", "Say one of --connect, which");
  });

  it("prints moments in the workspace's time zone as the login kept it, learned at whoami, and leaves --json as the API gives it", async () => {
    const { cli } = fakeConsole({
      "GET /api/v1/me": {
        body: { ...ME, workspace: { ...ME.workspace, timeZone: "Pacific/Kiritimati" } },
      },
      [`GET ${IN}/members`]: {
        body: { items: [{ person: PERSON, role: "owner", addedAt: WHEN, listed: true }] },
      },
      [`GET ${IN}`]: { body: PROJECT },
    });
    const store = memoryStore({
      default: ORIGIN,
      logins: [
        {
          url: ORIGIN,
          account: PERSON.login,
          token: "cns_t_secret",
          agent: undefined,
          since: undefined,
        },
      ],
    });
    const env = { CONSOLE_PROJECT: "web" };
    // Before the zone is known, a moment is as the API gave it.
    const before = await cli("members", { env, store: store.store });
    expect(before.out()).toBe(`${PERSON.login}  owner  (since 2026-10-09)\n`);
    // whoami learns the zone and keeps it on the login; from then on the moment is in it: the
    // day after, at fourteen hours ahead.
    await cli("whoami", { env, store: store.store });
    expect(store.kept()?.logins[0]?.timeZone).toBe("Pacific/Kiritimati");
    const after = await cli("members", { env, store: store.store });
    expect(after.out()).toBe(`${PERSON.login}  owner  (since 2026-10-10)\n`);
    const raw = await cli("members --json", { env, store: store.store });
    expect(raw.out()).toContain(WHEN);
  });

  it("says how an owner is listed in a project open to the workspace, where everyone is a member", async () => {
    const { cli } = fakeConsole({
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`POST ${IN}/members`]: refusalOf(409, "member.open_project", "Everyone is a member."),
    });
    const refused = await cli("member add bob", { exit: EXIT.failed });
    expect(refused.err()).toContain("open to the workspace");
    expect(refused.err()).toContain("--role owner");
    // A login nobody of the workspace has, or one not the person's to see, is said so.
    await fakeConsole({
      "GET /api/v1/people": peopleOf(PERSON, BOB),
      "GET /api/v1/people?login=zed": peopleOf(),
      "GET /api/v1/people?login=%40zed": peopleOf(),
    }).refuses("member add zed", "not yours to see");
  });

  it("adds a member the console answered beside the list, found by their login alone", async () => {
    // Where the workspace narrows who sees whom, an owner of a project is told of a member they
    // do not see only what listing them takes (ADR-0035): `found`, beside an empty list.
    const found = {
      id: BOB.id,
      login: BOB.login,
      name: BOB.name,
      avatar: BOB.avatar,
      kind: BOB.kind,
      handle: BOB.handle,
      avatarParts: BOB.avatarParts,
    };
    const { calls, cli } = fakeConsole({
      "GET /api/v1/people?login=bob": {
        body: { items: [], listed: [], organization: null, found },
      },
      [`POST ${IN}/members`]: {
        status: 201,
        body: { person: BOB, role: "member", addedAt: WHEN, listed: true },
      },
    });
    const added = await cli("member add bob");
    expect(calls.find((call) => call.key === `POST ${IN}/members`)?.body).toEqual({
      personId: BOB.id,
    });
    expect(added.out()).toBe("bob  member  (since 2026-10-09)\n");
  });

  it("lists the members, adds one, changes what they are, and takes them off the list", async () => {
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people": peopleOf(PERSON, BOB),
      "GET /api/v1/people?login=alice": peopleOf(PERSON),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "GET /api/v1/people?login=carol": peopleOf(),
      "GET /api/v1/people?login=%40carol": peopleOf(),
      [`GET ${IN}/members`]: {
        body: { items: [{ person: PERSON, role: "owner", addedAt: WHEN, listed: true }] },
      },
      [`POST ${IN}/members`]: {
        status: 201,
        body: { person: BOB, role: "member", addedAt: WHEN, listed: true },
      },
      [`PATCH ${IN}/members/${BOB.id}`]: {
        body: { person: BOB, role: "owner", addedAt: WHEN, listed: true },
      },
      [`DELETE ${IN}/members/${BOB.id}`]: { status: 204 },
      "POST /api/v1/projects/ops/members": {
        status: 201,
        body: { person: BOB, role: "owner", addedAt: WHEN, listed: true },
      },
      "POST /api/v1/projects/dir/members": refusalOf(
        409,
        "member.exists",
        "The person is listed already.",
      ),
    });
    const list = await cli("members");
    expect(list.out()).toBe("alice  owner  (since 2026-10-09)\n");
    const added = await cli("member add bob");
    expect(calls.find((call) => call.key === `POST ${IN}/members`)?.body).toEqual({
      personId: BOB.id,
    });
    expect(added.out()).toBe("bob  member  (since 2026-10-09)\n");
    // Several projects at once: one listed already is said so, and the rest go on.
    const several = await cli("member add bob --project ops,dir,ops --role owner");
    expect(
      calls
        .filter((call) => call.key === "POST /api/v1/projects/ops/members")
        .map((call) => call.body),
    ).toEqual([{ personId: BOB.id, role: "owner" }]);
    expect(calls.some((call) => call.key === "POST /api/v1/projects/dir/members")).toBe(true);
    expect(several.out()).toBe("ops  bob  owner  (since 2026-10-09)\ndir  bob is listed already\n");
    const asJson = await cli("member add bob --project ops,dir --json");
    expect(JSON.parse(asJson.out())).toEqual([
      { project: "ops", member: { person: BOB, role: "owner", addedAt: WHEN, listed: true } },
      { project: "dir", member: null },
    ]);
    await refuses("member add bob --project ,", "Say which projects: --project <key>[,<key>...]");
    const owner = await cli("member role bob owner");
    expect(calls.find((call) => call.key === `PATCH ${IN}/members/${BOB.id}`)?.body).toEqual({
      role: "owner",
    });
    expect(owner.out()).toBe("bob  owner  (since 2026-10-09)\n");
    const gone = await cli("member remove bob");
    expect(gone.out()).toBe("bob is no longer listed in the project.\n");
    await refuses("member add carol", "Nobody of the workspace is called carol");
    await refuses("member role bob boss", "Not a role in a project: boss");
    await refuses(
      "member",
      "Say which member, or what to do: console member <member>, console member add",
    );
    // One of them by the singular, as of everything there is; and who is not listed is said.
    const one = await cli("member alice");
    expect(one.out()).toBe("alice  owner  (since 2026-10-09)\n");
    expect(JSON.parse((await cli("member alice --json")).out())).toMatchObject({ role: "owner" });
    await refuses(
      "member bob",
      "member.not_found: bob is not listed in the project. console members lists those who are.",
      { exit: EXIT.failed },
    );
  });

  it("makes, changes and removes a category", async () => {
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/categories": pageOf(CATEGORY),
      "POST /api/v1/categories": { status: 201, body: CATEGORY },
      "PATCH /api/v1/categories/engineering": { body: { ...CATEGORY, name: "Eng" } },
      "DELETE /api/v1/categories/engineering": { status: 204 },
    });
    const made = await cli("category new engineering Engineering --color blue");
    expect(calls.find((call) => call.key === "POST /api/v1/categories")?.body).toEqual({
      key: "engineering",
      name: "Engineering",
      color: "blue",
    });
    expect(made.out()).toBe("engineering  Engineering  (blue)\n");
    const changed = await cli("category edit engineering --name Eng");
    expect(calls.find((call) => call.key === "PATCH /api/v1/categories/engineering")?.body).toEqual(
      { name: "Eng" },
    );
    expect(changed.out()).toBe("engineering  Eng  (blue)\n");
    const gone = await cli("category remove engineering");
    expect(gone.out()).toBe("Category engineering removed.\n");
    expect((await cli("category engineering")).out()).toBe("engineering  Engineering  (blue)\n");
    await refuses(
      "category ops",
      "category.not_found: no category has the key ops. console categories lists them.",
      { exit: EXIT.failed },
    );
    await refuses(
      "category",
      "Say which category, or what to do: console category <key>, console category new",
    );
    await refuses("category edit engineering", "Say what to change: --name or --color");
    await refuses("category new ops", "Say the key and the name: console category new");
    await refuses("category new ops Ops --color crimson", "Not a colour: crimson");
  });
});
