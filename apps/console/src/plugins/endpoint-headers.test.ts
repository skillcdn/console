import { describe, expect, it } from "vitest";
import { carriesConsoleCredential } from "./endpoint-headers.js";

describe("a header handed to a plugin's endpoint", () => {
  it("is never the console's cookie or a proxy's credentials, however it is spelled", () => {
    expect(carriesConsoleCredential("cookie", "__Host-console_session=cns_s_x")).toBe(true);
    expect(carriesConsoleCredential("Cookie", "anything=1")).toBe(true);
    expect(carriesConsoleCredential("proxy-authorization", "Basic dXNlcjpwYXNz")).toBe(true);
  });

  it("is never a token or a command's session of the console's", () => {
    expect(carriesConsoleCredential("authorization", "Bearer cns_t_abc")).toBe(true);
    expect(carriesConsoleCredential("Authorization", "bearer   cns_a_abc ")).toBe(true);
    expect(carriesConsoleCredential("authorization", "Bearer cns_s_abc")).toBe(true);
  });

  it("is a service's own authorization, which a webhook verifies", () => {
    expect(carriesConsoleCredential("authorization", "Bearer eyJhbGciOiJSUzI1NiJ9.e30.x")).toBe(
      false,
    );
    expect(carriesConsoleCredential("authorization", "Basic dXNlcjpwYXNz")).toBe(false);
    expect(carriesConsoleCredential("x-signature", "cns_t_abc")).toBe(false);
  });
});
