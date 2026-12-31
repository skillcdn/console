import type { HostedDriver } from "./agent-hosting.js";
import { agentSettingsSchema, cloudSessionAddress } from "./agent-settings.js";

// What a person brings back from a provider's page as they set an account up in its product's
// cloud (ADR-0393): a repository, an environment, a session, each as the browser gave it, an
// address, or by its name. Read into what the account's settings take, and into nothing where
// it is none, so that a wrong paste is told under its field and never sent.

type CloudKey = "repository" | "environment" | "session";

/**
 * Where a person makes the environments of each product's cloud, and changes them: one of
 * Claude Code's is under the cloud environments at the end of its page, one of Codex's under
 * its environments.
 */
export const ENVIRONMENT_PAGES: Readonly<Record<HostedDriver, string>> = {
  "claude-cloud": "https://claude.ai/code#settings/claude-code",
  "codex-cloud": "https://chatgpt.com/settings/codex-cloud",
};

/** What was pasted, without the room around it and the full stop of a sentence it stood at the end of. */
const said = (text: string): string => text.trim().replace(/[.\s]+$/, "");

const taken = (key: CloudKey, value: string): string | undefined =>
  agentSettingsSchema.safeParse({ cloud: { [key]: value } }).success ? value : undefined;

/** `owner/name`, from the repository's address in a browser, the one it is cloned from, or the two names. */
export function repositoryPasted(text: string): string | undefined {
  const at = said(text);
  const named =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s?#]+\/[^/\s?#]+)(?:[/?#]\S*)?$/i.exec(at)?.[1] ??
    /^(?:ssh:\/\/)?git@github\.com[:/]([^/\s]+\/[^/\s?#]+)$/i.exec(at)?.[1] ??
    at;
  return taken("repository", named.replace(/\/$/, "").replace(/\.git$/i, ""));
}

/** How a provider spells what it counts: a run of hexadecimal digits, or a name that says it is an environment's. */
const COUNTED =
  /^(?:env[_-][\w-]*\d[\w-]*|[0-9a-f]{16,}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

/**
 * What names a part of an environment or a machine that runs in one, neither of which a
 * conversation begins in: the provider refuses both (seen). A name of any other shape is left to
 * the provider, whose older ones nobody here has seen.
 */
const NO_ENVIRONMENT = /^(?:asenvcfg|ccarenv)_/i;
export const isNoEnvironment = (name: string): boolean => NO_ENVIRONMENT.test(name);

/**
 * An environment's name at the provider, by itself or from an address there that says which it
 * is: as `configId` of its own page, after `environment`, as the word of that name in its query,
 * or right after the page of the environments where it is spelled as one is. A word with no digit
 * in such an address is a page of the product's and no environment's, and whatever else is there
 * is not guessed at.
 */
export function environmentPasted(text: string): string | undefined {
  // A browser shows the tilde of a name as it is, and copies it as %7E.
  const pasted = said(text).replace(/%7e/gi, "~");
  const named = (name: string | undefined): string | undefined =>
    name === undefined || isNoEnvironment(name) ? undefined : taken("environment", name);
  if (!pasted.includes("/")) {
    return named(pasted);
  }
  const at = /^(?:https:\/\/)?(?:www\.)?chatgpt\.com\/(\S*)$/i.exec(pasted)?.[1] ?? "";
  const word =
    /[?&#]configId=([^/\s?&#]+)/i.exec(at)?.[1] ??
    /\benvironments?\/([^/\s?&#]+)/i.exec(at)?.[1] ??
    /[?&#]env(?:ironment)?(?:[_-]?id)?=([^/\s?&#]+)/i.exec(at)?.[1];
  if (word !== undefined && /\d/.test(word)) {
    return named(word);
  }
  const under = /\bcodex-cloud\/([^/\s?&#]+)/i.exec(at)?.[1];
  return under !== undefined && COUNTED.test(under) ? named(under) : undefined;
}

/** The address of an environment's own page, by a name the provider's own address of it carries; nothing for another, whose page nobody knows. */
export const environmentAddress = (environment: string | undefined): string | undefined =>
  environment?.includes("~") === true
    ? `${ENVIRONMENT_PAGES["codex-cloud"]}?configId=${encodeURIComponent(environment)}`
    : undefined;

/** A session's address at the product's page, or its name as such an address ends with it. */
export function sessionPasted(text: string): string | undefined {
  const address = said(text).replace(/^(?=claude\.ai\/)/i, "https://");
  // Any word would do as a name for the settings, and nobody could tell a wrong paste by it.
  return cloudSessionAddress(address) === undefined ? undefined : taken("session", address);
}
