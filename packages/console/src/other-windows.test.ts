import { describe, expect, it } from "vitest";
import { otherWindows, type WindowChannel } from "./other-windows.js";

/** The windows of one browser: what one says on a channel each other one of its name is told. */
function aBrowser() {
  const open = new Set<WindowChannel & { readonly name: string }>();
  return (name: string): WindowChannel => {
    const channel: WindowChannel & { readonly name: string } = {
      name,
      onmessage: null,
      postMessage(said) {
        for (const other of open) {
          if (other !== channel && other.name === name) {
            other.onmessage?.({ data: said });
          }
        }
      },
      close: () => void open.delete(channel),
    };
    open.add(channel);
    return channel;
  };
}

describe("the windows of one browser (ADR-0334)", () => {
  it("tell each other who is signed in, and that nobody is, until one is closed", () => {
    const browser = aBrowser();
    const heard: [string, string | null][] = [];
    const one = otherWindows((personId) => heard.push(["one", personId]), browser);
    const two = otherWindows((personId) => heard.push(["two", personId]), browser);
    one?.say("ana");
    two?.say(null);
    expect(heard).toEqual([
      ["two", "ana"],
      ["one", null],
    ]);
    two?.close();
    one?.say("ben");
    expect(heard).toHaveLength(2);
  });

  it("take nothing for a person that is no id", () => {
    const channel: WindowChannel = {
      onmessage: null,
      postMessage: () => undefined,
      close: () => undefined,
    };
    const heard: unknown[] = [];
    otherWindows(
      (personId) => heard.push(personId),
      () => channel,
    );
    for (const data of [undefined, 7, { id: "ana" }, ["ana"]]) {
      channel.onmessage?.({ data });
    }
    expect(heard).toEqual([]);
  });
});
