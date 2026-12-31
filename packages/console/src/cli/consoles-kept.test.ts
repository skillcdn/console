import { describe, expect, it } from "vitest";
import { ApiError } from "../client.js";
import { keepConsoles, type SecretStore } from "./consoles-kept.js";

// The sign-ins an account's command keeps at other consoles, put into its secret store
// (ADR-0394): each by itself, by what stands there under its name, and nothing left without a
// reason.

const ONE = "https://one.example";
const TWO = "https://two.example";
const [EARLY, MIDDLE, LATE] = [8, 9, 10].map((hour) =>
  new Date(Date.UTC(2031, 0, 1, hour)).toISOString(),
) as [string, string, string];
/** A sign-in as a console hands one out, told from another by its letter. */
const token = (letter: string) => `cns_s_${letter.repeat(43)}`;
const FULL = new ApiError(409, "secret.too_many", "The account keeps as many secrets as one may.");

interface Stood {
  readonly value: string;
  readonly setAt?: string;
  readonly host?: string | null;
  readonly seeded?: boolean;
}

/** A store with what stands in it, that refuses to take what is named so. */
const storeWith = (
  start: Readonly<Record<string, Stood>> = {},
  refuses: readonly string[] = [],
) => {
  const stands = new Map(
    Object.entries(start).map(([name, one]) => [
      name,
      { name, setAt: EARLY, seeded: false, expiresOn: null, host: null as string | null, ...one },
    ]),
  );
  const written: string[] = [];
  const of = (name: string) => {
    const one = stands.get(name);
    if (one === undefined) {
      throw new ApiError(404, "secret.not_found", "The account keeps no secret of that name.");
    }
    return one;
  };
  const store = {
    secrets: async () => ({ items: [...stands.values()] }),
    secret: async (name: string) => of(name),
    setSecret: async (name: string, { value }: { readonly value: string }) => {
      if (refuses.includes(name)) {
        throw FULL;
      }
      written.push(name);
      const one = { name, value, setAt: LATE, seeded: false, expiresOn: null, host: null };
      stands.set(name, { ...one, host: stands.get(name)?.host ?? null });
      return one;
    },
    bindSecret: async (name: string, { host }: { readonly host: string | null }) => {
      const one = { ...of(name), host };
      stands.set(name, one);
      return one;
    },
    removeSecret: async (name: string) => void stands.delete(name),
  } as unknown as SecretStore;
  return { store, stands, written };
};
const at = (url: string, letter: string, since: string | undefined = MIDDLE) => ({
  url,
  token: token(letter),
  since,
});

describe("an account's sign-ins at other consoles, put into its store", () => {
  it("puts each by itself: one the store refuses is named with its reason, and holds back no other", async () => {
    const { store, stands } = storeWith({}, ["console.one.example"]);
    expect(await keepConsoles(store, [at(ONE, "a"), at(TWO, "b")])).toEqual({
      kept: ["two.example"],
      renewed: [],
      not: [{ host: "one.example", why: "The account keeps as many secrets as one may" }],
    });
    expect(stands.get("console.two.example")).toMatchObject({
      value: token("b"),
      host: "two.example",
    });
  });

  it("names each with the reason where the store does not answer at all, and none where there is no store", async () => {
    const down = (error: ApiError) =>
      ({
        ...storeWith().store,
        secrets: async () => {
          throw error;
        },
      }) as SecretStore;
    expect(
      await keepConsoles(down(new ApiError(0, "network", "No answer.")), [at(ONE, "a")]),
    ).toEqual({ kept: [], renewed: [], not: [{ host: "one.example", why: "No answer" }] });
    expect(
      await keepConsoles(down(new ApiError(404, "agent.not_found", "No such.")), [at(ONE, "a")]),
    ).toEqual({ kept: [], renewed: [], not: [] });
  });

  it("leaves one that stands there as it is, and sets again one that is not the account's own word or bound to no host", async () => {
    const stood = { value: token("a"), host: "one.example" };
    const name = "console.one.example";
    const runs = async (over: Partial<Stood>) => {
      const { store, written, stands } = storeWith({ [name]: { ...stood, ...over } });
      const { kept, renewed } = await keepConsoles(store, [at(ONE, "a")]);
      expect({ kept, renewed }).toEqual({ kept: ["one.example"], renewed: [] });
      expect(stands.get(name)).toMatchObject({ value: token("a"), host: "one.example" });
      return written;
    };
    expect(await runs({})).toEqual([]);
    expect(await runs({ setAt: LATE })).toEqual([]);
    expect(await runs({ seeded: true })).toEqual([name]);
    expect(await runs({ host: null })).toEqual([name]);
  });

  it("keeps the newer of two sign-ins, and says where the older was written over", async () => {
    const name = "console.one.example";
    const runs = async (setAt: string, since: string | undefined) => {
      const { store, stands } = storeWith({ [name]: { value: token("z"), setAt } });
      const { kept, renewed, not } = await keepConsoles(store, [{ ...at(ONE, "a"), since }]);
      expect({ kept, not }).toEqual({ kept: ["one.example"], not: [] });
      // Whichever is kept is bound to its console, and so is brought by the command elsewhere.
      expect(stands.get(name)?.host).toBe("one.example");
      return [stands.get(name)?.value, renewed];
    };
    expect(await runs(EARLY, MIDDLE)).toEqual([token("a"), ["one.example"]]);
    expect(await runs(LATE, MIDDLE)).toEqual([token("z"), []]);
    // One that does not say when it was made is of before any that does.
    expect(await runs(EARLY, undefined)).toEqual([token("z"), []]);
  });

  it("writes over nothing that is no sign-in there, however old it is, and says that it is there", async () => {
    const name = "console.one.example";
    for (const over of [
      { setAt: EARLY },
      { setAt: LATE },
      { seeded: true, value: token("z") },
      // A sign-in, and another host's.
      { setAt: EARLY, value: token("z"), host: "else.example" },
    ]) {
      const { store, written } = storeWith({
        [name]: { value: "w".repeat(20), host: "one.example", ...over },
      });
      expect(await keepConsoles(store, [at(ONE, "a")])).toEqual({
        kept: [],
        renewed: [],
        not: [{ host: "one.example", why: `the store has something else as ${name}` }],
      });
      expect(written).toEqual([]);
    }
  });

  it("says what is true of an address that is not kept: one in the clear, and one that makes no name", async () => {
    const long = `${"a".repeat(60)}.example`;
    const { store } = storeWith();
    expect(
      (await keepConsoles(store, [at("http://localhost:3000", "a"), at(`https://${long}`, "b")]))
        .not,
    ).toEqual([
      { host: "localhost:3000", why: "its address is not https" },
      { host: long, why: "its address makes no name of a secret" },
    ]);
  });
});
