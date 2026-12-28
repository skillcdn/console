import { MAX_AGENT_SECRET_NAME_LENGTH } from "./limits.js";

/** Whether `value` is spelled as a secret's name is: lowercase letters, digits, dots, hyphens and underscores, a letter or a digit first and last. */
export function isSecretName(value: string): boolean {
  return (
    value.length <= MAX_AGENT_SECRET_NAME_LENGTH &&
    /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/.test(value)
  );
}
