import { agentSettingsSchema, cloudSessionAddress } from "./agent-settings.js";

// What a person brings back from a provider's page as they set an account up in its product's
// cloud (ADR-0393): a repository, an environment, a session, each as the browser gave it, an
// address, or by its name. Read into what the account's settings take, and into nothing where
// it is none, so that a wrong paste is told under its field and never sent.

type CloudKey = "repository" | "environment" | "session";

const taken = (key: CloudKey, value: string): string | undefined =>
  agentSettingsSchema.safeParse({ cloud: { [key]: value } }).success ? value : undefined;

/** `owner/name`, from the repository's address in a browser, the one it is cloned from, or the two names. */
export function repositoryPasted(text: string): string | undefined {
  const said = text.trim();
  const named =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s?#]+\/[^/\s?#]+)(?:[/?#]\S*)?$/i.exec(
      said,
    )?.[1] ??
    /^(?:ssh:\/\/)?git@github\.com[:/]([^/\s]+\/[^/\s?#]+)$/i.exec(said)?.[1] ??
    said;
  return taken("repository", named.replace(/\/$/, "").replace(/\.git$/i, ""));
}

/**
 * An environment's name at the provider, by itself or from the address of its page there, whose
 * last word it is after `environment`. A word with no digit in such an address is a page of the
 * product's and no environment's.
 */
export function environmentPasted(text: string): string | undefined {
  const said = text.trim();
  if (!said.includes("/")) {
    return taken("environment", said);
  }
  const named = /^https:\/\/(?:www\.)?chatgpt\.com\/\S*?\benvironments?\/([^/\s?#]+)/i.exec(
    said,
  )?.[1];
  return named === undefined || !/\d/.test(named) ? undefined : taken("environment", named);
}

/** A session's address at the product's page, or its name as such an address ends with it. */
export function sessionPasted(text: string): string | undefined {
  const said = text.trim().replace(/^(?=claude\.ai\/)/i, "https://");
  // Any word would do as a name for the settings, and nobody could tell a wrong paste by it.
  return cloudSessionAddress(said) === undefined ? undefined : taken("session", said);
}
