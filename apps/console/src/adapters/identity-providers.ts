import type { AuthConfig } from "../config/config.js";
import type { IdentityProvider } from "../ports/identity-provider.js";
import { createGitHubProvider } from "./github-login.js";
import { createGoogleProvider } from "./google-login.js";

/**
 * The identity providers a configuration names, each asked over HTTPS: the ones people sign in
 * through, at whatever origin the provider knows to send them back to.
 */
export function identityProvidersOf(
  auth: Pick<AuthConfig, "github" | "google"> | undefined,
  userAgent: string,
): IdentityProvider[] {
  const providers: IdentityProvider[] = [];
  if (auth?.github !== undefined) {
    providers.push(
      createGitHubProvider({
        webUrl: auth.github.webUrl,
        apiUrl: auth.github.apiUrl,
        clientId: auth.github.clientId,
        clientSecret: auth.github.clientSecret,
        userAgent,
      }),
    );
  }
  if (auth?.google !== undefined) {
    providers.push(
      createGoogleProvider({
        clientId: auth.google.clientId,
        clientSecret: auth.google.clientSecret,
        domain: auth.google.domain,
        userAgent,
      }),
    );
  }
  return providers;
}
