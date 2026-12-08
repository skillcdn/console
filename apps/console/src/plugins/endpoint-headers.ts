import { readBearer } from "../auth/tokens.js";

/**
 * Whether a request's header carries a credential of the console's, which no plugin's endpoint
 * is handed whatever its definition names: the browser's cookies on the console's origin, which
 * are the console's own, a proxy's credentials, and an authorization the console reads as a
 * token or a command's session of its own (`cns_`), so that an endpoint can neither act as the
 * member who called it nor send their credential elsewhere, by a redirect or by `ctx.fetch`. A
 * service's own authorization, which a webhook verifies, is handed over where the definition
 * names it. Asked on the console's side, since a definition is the plugin's to write.
 */
export function carriesConsoleCredential(header: string, value: string): boolean {
  const name = header.toLowerCase();
  if (name === "cookie" || name === "proxy-authorization") {
    return true;
  }
  return name === "authorization" && (readBearer(value)?.startsWith("cns_") ?? false);
}
