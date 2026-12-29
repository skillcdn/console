import { Client } from "pg";
import { vi } from "vitest";

/**
 * The connections this process opens from here on, by what each says it is at the server, with how
 * long each waits to be let in: until the test restores what it mocked.
 */
export function connections(): { readonly as: string; readonly waits: number }[] {
  const opened: { as: string; waits: number }[] = [];
  const connect = Client.prototype.connect as (this: Client, ...told: unknown[]) => unknown;
  vi.spyOn(Client.prototype, "connect").mockImplementation(function (
    this: Client,
    ...told: unknown[]
  ) {
    const asked = this as unknown as {
      readonly connectionParameters: { readonly application_name?: string };
      /** Nothing where no bound was given: it waits for as long as the system does. */
      readonly _connectionTimeoutMillis: number;
    };
    opened.push({
      as: asked.connectionParameters.application_name ?? "unnamed",
      waits: asked._connectionTimeoutMillis,
    });
    return connect.apply(this, told);
  } as typeof Client.prototype.connect);
  return opened;
}
