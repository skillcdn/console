import type { RequestListener } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { certificateFor } from "./certificate.js";

// Test support: a server of a test's own on this machine, over TLS under a host's name, for what
// the console sends out. Not compiled.

export interface TlsServer {
  /** An address of the server's under the host's name; the name itself resolves nowhere. */
  readonly url: (path: string) => URL;
  /** Its certificate, which is its own authority. */
  readonly ca: string;
  readonly close: () => Promise<void>;
}

/** A server that answers as `host`, on the loopback, at a port of its own. */
export async function serveTls(host: string, answer: RequestListener): Promise<TlsServer> {
  const { key, cert } = certificateFor(host);
  const server = createServer({ key, cert }, answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: (path) => new URL(path, `https://${host}:${port}`),
    ca: cert,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
