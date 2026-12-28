import { describe, expect, it } from "vitest";
import { frontDoorHostOf, normalizeHost, workspaceHostOf } from "./host.js";

// The host a request names, as the key a workspace is found by (ADR-0363): read strictly, since
// a stranger writes it.

describe("the deployment's own host", () => {
  it("is its address's name as a workspace's is kept, whatever port it names, and nothing for an address in numbers", () => {
    expect(frontDoorHostOf("https://console.example.com")).toBe("console.example.com");
    expect(frontDoorHostOf("https://Console.Example.com:8443/")).toBe("console.example.com");
    expect(frontDoorHostOf("http://localhost:11100")).toBe("localhost");
    expect(frontDoorHostOf("http://127.0.0.1:11100")).toBeUndefined();
    expect(frontDoorHostOf("not an address")).toBeUndefined();
  });
});

describe("a host header", () => {
  it("is the name in lowercase, without its port and the dot it may end with", () => {
    expect(normalizeHost("acme.console.example.com")).toBe("acme.console.example.com");
    expect(normalizeHost("ACME.Console.Example.COM")).toBe("acme.console.example.com");
    expect(normalizeHost("acme.console.example.com.")).toBe("acme.console.example.com");
    expect(normalizeHost("acme.console.example.com:443")).toBe("acme.console.example.com");
    expect(normalizeHost("Acme.Console.Example.com.:8443")).toBe("acme.console.example.com");
    expect(normalizeHost("localhost:11100")).toBe("localhost");
    expect(normalizeHost("a-b.example.com")).toBe("a-b.example.com");
  });

  it("keeps an international name in the form a header carries, and never decodes it", () => {
    expect(normalizeHost("xn--bcher-kva.example.com")).toBe("xn--bcher-kva.example.com");
    expect(normalizeHost("XN--BCHER-KVA.example.com")).toBe("xn--bcher-kva.example.com");
    // The same name written in its own letters is not what a header carries, and is none.
    expect(normalizeHost("b\u00fccher.example.com")).toBeUndefined();
    expect(normalizeHost("bu\u0308cher.example.com")).toBeUndefined();
    // Letters that look like others, and a dot that is not the dot.
    expect(normalizeHost("\u0430cme.example.com")).toBeUndefined();
    expect(normalizeHost("acme\u3002example.com")).toBeUndefined();
    expect(normalizeHost("acme\uff0eexample.com")).toBeUndefined();
  });

  it("is nothing where it is an address in numbers", () => {
    for (const address of [
      "127.0.0.1",
      "127.0.0.1:8080",
      "10.0.0.1.",
      "[::1]",
      "[::1]:8080",
      "[2001:db8::1]",
      "::1",
      "2130706433",
      "0x7f000001",
      "0x7f.0.0.1",
      "127.1",
      "example.com.0x10",
      "example.123",
    ]) {
      expect(normalizeHost(address), address).toBeUndefined();
    }
  });

  it("is nothing where it is not one name", () => {
    for (const header of [
      undefined,
      "",
      ".",
      ":443",
      "acme.example.com, globex.example.com",
      "acme.example.com,globex.example.com",
      "acme.example.com globex.example.com",
      "acme.example.com\tglobex.example.com",
      "acme.example.com\r\nhost: globex.example.com",
      "acme.example.com\u0000",
      " acme.example.com",
      "acme.example.com ",
      "acme..example.com",
      ".acme.example.com",
      "acme.example.com..",
      "-acme.example.com",
      "acme-.example.com",
      "acme_one.example.com",
      "acme.example.com:",
      "acme.example.com:http",
      "acme.example.com:99999",
      "acme.example.com:443:443",
      "user@acme.example.com",
      "acme.example.com/path",
      "acme.example.com?x=1",
      "acme.example.com#x",
      "https://acme.example.com",
      "*.example.com",
      "acme.example.com%00",
      "%61cme.example.com",
    ]) {
      expect(normalizeHost(header), JSON.stringify(header)).toBeUndefined();
    }
  });

  it("is nothing where the name or a label of it is longer than a name may be", () => {
    const label = "a".repeat(63);
    expect(normalizeHost(`${label}.example.com`)).toBe(`${label}.example.com`);
    expect(normalizeHost(`${label}a.example.com`)).toBeUndefined();
    const longest = `${[label, label, label].join(".")}.${"b".repeat(61)}`;
    expect(longest).toHaveLength(253);
    expect(normalizeHost(longest)).toBe(longest);
    expect(normalizeHost(`${longest}:65535`)).toBe(longest);
    expect(normalizeHost(`${longest}c`)).toBeUndefined();
    expect(normalizeHost(`${"a.".repeat(200_000)}com`)).toBeUndefined();
    expect(normalizeHost("a".repeat(1_000_000))).toBeUndefined();
  });
});

describe("a host an operator names for a workspace", () => {
  it("is a name as it is kept, and nothing with a port or a dot after it", () => {
    expect(workspaceHostOf("acme.console.example.com")).toBe("acme.console.example.com");
    expect(workspaceHostOf("Acme.Console.Example.com")).toBe("acme.console.example.com");
    expect(workspaceHostOf("acme.console.example.com:443")).toBeUndefined();
    expect(workspaceHostOf("acme.console.example.com.")).toBeUndefined();
    expect(workspaceHostOf("127.0.0.1")).toBeUndefined();
    expect(workspaceHostOf("acme.example.com; drop database x")).toBeUndefined();
    expect(workspaceHostOf('acme".example.com')).toBeUndefined();
  });
});
