import { describe, expect, it } from "vitest";
import {
  CONSOLE_REFUSALS,
  PLUGIN_OWN_REFUSAL_STATUS,
  PLUGIN_REFUSALS,
  PluginRefusal,
} from "./refusals.js";

describe("a plugin's refusal", () => {
  it("answers with the status its code has in the console's tables", () => {
    for (const [code, status] of Object.entries({ ...PLUGIN_REFUSALS, ...CONSOLE_REFUSALS })) {
      expect(new PluginRefusal(code, "refused").status, code).toBe(status);
    }
  });

  it("answers a code of the plugin's own with the status of a plugin's own refusal", () => {
    expect(new PluginRefusal("plugin.leave.over_limit", "Ten days a year.").status).toBe(
      PLUGIN_OWN_REFUSAL_STATUS,
    );
  });

  it("takes no code for one of the tables' that every object carries", () => {
    // A code is whatever plugin code threw. Looked up as a property, `constructor` and
    // `toString` answered the function every object has, and the status was no number: the
    // route then answered with a server's error where a refusal was meant.
    for (const code of [
      "constructor",
      "toString",
      "hasOwnProperty",
      "valueOf",
      "__proto__",
      "__defineGetter__",
    ]) {
      const refusal = new PluginRefusal(code, "refused");
      expect(refusal.status, code).toBe(PLUGIN_OWN_REFUSAL_STATUS);
      expect(refusal.code).toBe(code);
    }
  });
});
