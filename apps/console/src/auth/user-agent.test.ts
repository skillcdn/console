import { describe, expect, it } from "vitest";
import { describeUserAgent } from "./user-agent.js";

describe("describeUserAgent", () => {
  it("names the browser with its major version, the platform and the device, the browser built on another by its own name", () => {
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
      ),
    ).toEqual({ browser: "Chrome", browserVersion: "142", platform: "Windows", device: "desktop" });
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0",
      ),
    ).toEqual({ browser: "Edge", browserVersion: "142", platform: "Windows", device: "desktop" });
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
      ),
    ).toEqual({ browser: "Safari", browserVersion: "18", platform: "macOS", device: "desktop" });
    expect(
      describeUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.0.0 Mobile/15E148 Safari/604.1",
      ),
    ).toEqual({ browser: "Chrome", browserVersion: "142", platform: "iOS", device: "phone" });
    expect(
      describeUserAgent(
        "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      ),
    ).toEqual({ browser: "Safari", browserVersion: "18", platform: "iOS", device: "tablet" });
    expect(
      describeUserAgent("Mozilla/5.0 (Android 15; Mobile; rv:144.0) Gecko/144.0 Firefox/144.0"),
    ).toEqual({ browser: "Firefox", browserVersion: "144", platform: "Android", device: "phone" });
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
      ),
    ).toEqual({ browser: "Chrome", browserVersion: "142", platform: "Android", device: "tablet" });
    expect(
      describeUserAgent("Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0"),
    ).toEqual({ browser: "Firefox", browserVersion: "144", platform: "Linux", device: "desktop" });
  });

  it("says nothing of what it does not know, and of nothing at all", () => {
    const nothing = { browser: null, browserVersion: null, platform: null, device: null };
    expect(describeUserAgent("skillcdn-console/0.4.6 (cli; node 24.0.0; win32)")).toEqual(nothing);
    expect(describeUserAgent("")).toEqual(nothing);
    expect(describeUserAgent(null)).toEqual(nothing);
    expect(describeUserAgent(undefined)).toEqual(nothing);
    // Hostile: a string as long as a header may be, one that is all pattern, and one that names
    // a platform outside the place a browser says it: read as text, and believed in none of it.
    expect(describeUserAgent("Chrome/".repeat(2_000))).toEqual(nothing);
    expect(describeUserAgent("<script>Windows</script>")).toEqual(nothing);
    expect(describeUserAgent(`${" ".repeat(600)}Chrome/142 (Windows)`)).toEqual(nothing);
  });
});
