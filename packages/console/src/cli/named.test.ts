import { describe, expect, it } from "vitest";
import { NEAR_NAMES_AT_MOST, nameGiven, nearLine, nearNames } from "./named.js";

const person = (login: string) => ({ login, handle: null });
const account = (handle: string, login = `acme-${handle}`) => ({ login, handle });

describe("a word that names a member", () => {
  it("is a handle alone under the @, and may be one where it is spelled as one", () => {
    expect(nameGiven("@mira")).toEqual({ name: "mira", handleOnly: true, handleLike: true });
    expect(nameGiven("mira")).toEqual({ name: "mira", handleOnly: false, handleLike: true });
    // A handle is lowercase, and a word is read whatever its case, as a login is.
    expect(nameGiven("Mira").handleLike).toBe(true);
    // An address, a word of one letter, one that ends on a hyphen: a login, or nothing.
    for (const word of ["mira@acme.example", "m", "mira-", "mira_k", "mi ra", ""]) {
      expect(nameGiven(word).handleLike, word).toBe(false);
    }
    expect(nameGiven("@").name).toBe("");
    expect(nameGiven(`@${"a".repeat(40)}`).handleLike).toBe(false);
  });
});

describe("the names near a word that names nobody", () => {
  const members = [
    person("alice"),
    person("bob"),
    person("carla@acme.example"),
    account("mira"),
    account("juno", "juno@acme.example"),
  ];

  it("offers a common start first, then a single letter away, a person by login and an account by @handle", () => {
    // A start: of a login, of the part of an address before its @, of a handle; and the other way.
    expect(nearNames("ali", members)).toEqual(["alice"]);
    expect(nearNames("carla", members)).toEqual(["carla@acme.example"]);
    expect(nearNames("mir", members)).toEqual(["@mira"]);
    expect(nearNames("acme-m", members)).toEqual(["@mira"]);
    expect(nearNames("bobby", members)).toEqual(["bob"]);
    // One letter added, left out or changed, whatever the case and with the @ or without.
    expect(nearNames("mirra", members)).toEqual(["@mira"]);
    expect(nearNames("@Jono", members)).toEqual(["@juno"]);
    expect(nearNames("alce", members)).toEqual(["alice"]);
    // A start comes before a letter away, and the rest by name.
    expect(nearNames("bo", [person("boris"), person("bob"), person("rob")])).toEqual([
      "bob",
      "boris",
    ]);
    expect(nearNames("bob", [person("rob"), person("bobby")])).toEqual(["bobby", "rob"]);
  });

  it("offers nobody where nothing is near, for a letter alone, and a handful at the most", () => {
    expect(nearNames("zed", members)).toEqual([]);
    expect(nearNames("mxrx", members)).toEqual([]);
    // A letter begins too many names to say anything, and two letters are too few to be one away.
    expect(nearNames("a", members)).toEqual([]);
    expect(nearNames("ab", [person("bb"), person("ax")])).toEqual([]);
    expect(nearNames("", members)).toEqual([]);
    const many = Array.from({ length: 12 }, (_, at) => person(`dev-${at}`));
    expect(nearNames("dev", many)).toHaveLength(NEAR_NAMES_AT_MOST);
    // A member is offered once, whichever of their names was near.
    expect(nearNames("mira", [account("mira", "mira@acme.example")])).toEqual(["@mira"]);
  });

  it("is a line under the refusal, and nothing where nobody is near", () => {
    expect(nearLine([])).toBe("");
    expect(nearLine(["bob", "@mira"])).toBe("\nNear it: bob, @mira");
  });
});
