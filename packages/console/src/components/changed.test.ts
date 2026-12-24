import { describe, expect, it } from "vitest";
import { changedOf, listLaid, saveLaid } from "./changed.js";

describe("what a form sends of what two people have open at once", () => {
  it("is laid on what is read within the save, and is sent only where that was read and something is left", async () => {
    const saved = async (read: () => Promise<number>) => {
      const sent: object[] = [];
      const save = saveLaid(
        read,
        (stands) => (stands === 7 ? {} : { count: stands + 1 }),
        async (patch) => sent.push(patch),
      );
      return { sent, failed: await save.catch((failure: unknown) => failure) };
    };
    expect(await saved(async () => 2)).toEqual({ sent: [{ count: 3 }], failed: undefined });
    expect(await saved(async () => 7)).toEqual({ sent: [], failed: undefined });
    const away = new Error("away");
    expect(await saved(() => Promise.reject(away))).toEqual({ sent: [], failed: away });
  });

  it("is what was changed on it, and is not so already", () => {
    const opened = { name: "Web", note: "", color: null, tags: ["a"] };
    type Held = Record<keyof typeof opened, unknown>;
    const sent = (here: Partial<Held>, stands: Partial<Held> = {}) =>
      changedOf<Held>(opened, { ...opened, ...here }, { ...opened, ...stands });
    expect(sent({})).toEqual({});
    expect(sent({ note: "Ours." })).toEqual({ note: "Ours." });
    // What somebody else changed meanwhile is no change of this form's, whatever it shows.
    expect(sent({ note: "Ours." }, { name: "Theirs", color: "teal" })).toEqual({ note: "Ours." });
    // Both changed the same: the later one's stands, and where it is the same there is nothing to send.
    expect(sent({ name: "Ours" }, { name: "Theirs" })).toEqual({ name: "Ours" });
    expect(sent({ name: "Ours" }, { name: "Ours" })).toEqual({});
    // Emptied, a value is sent as none; one that was none already is not.
    expect(sent({ name: null, color: null })).toEqual({ name: null });
    expect(sent({ color: undefined })).toEqual({});
    // A list is one value: by what is on it, and in its order.
    expect(sent({ tags: ["a"] })).toEqual({});
    expect(sent({ tags: ["a", "b"] })).toEqual({ tags: ["a", "b"] });
  });

  it("is of a list what was put on it and taken off it, laid on the list as it stands", () => {
    // Nobody else touched it: the list as it was left here, its order too.
    expect(listLaid(["a", "b"], ["b", "a"], ["a", "b"])).toEqual(["b", "a"]);
    expect(listLaid([], ["a"], [])).toEqual(["a"]);
    // Somebody else put one on, or took one off: that stays done, and so does what was done here.
    expect(listLaid(["a"], ["a", "b"], ["a", "c"])).toEqual(["a", "c", "b"]);
    expect(listLaid(["a", "b"], ["b"], ["a", "b", "c"])).toEqual(["b", "c"]);
    expect(listLaid(["a", "b"], ["a", "b", "c"], ["b"])).toEqual(["b", "c"]);
    // Both did the same: it is done once.
    expect(listLaid(["a"], ["a", "b"], ["a", "b"])).toEqual(["a", "b"]);
    expect(listLaid(["a", "b"], ["b"], ["b"])).toEqual(["b"]);
    // An item may stand twice, and one of the two is taken off by itself.
    expect(listLaid(["a", "a"], ["a"], ["a", "a", "b"])).toEqual(["a", "b"]);
    expect(listLaid(["a"], ["a", "a"], ["a", "b"])).toEqual(["a", "b", "a"]);
    // An item of several parts is known by them, read anew as it is each time.
    const link = (url: string) => ({ url, label: "" });
    expect(listLaid([link("a")], [link("a"), link("b")], [link("a"), link("c")])).toEqual([
      link("a"),
      link("c"),
      link("b"),
    ]);
  });
});
