import { type AddressInfo, connect, createServer, type Socket } from "node:net";

// Test support: a gateway in front of the tests' database, as one stands on a cloud. It passes on
// what is said, until it forgets the connections there are, of which neither side is told: what
// is said on one of them after that is answered by nobody, a goodbye neither. Not compiled.

export interface Gateway {
  /** The database's address, through the gateway. */
  readonly connectionString: string;
  /** How many connections were made through it. */
  made(): number;
  /** How often a connection was asked whether it is there. */
  asked(): number;
  /** Forgets the connections there are now; one made later passes. */
  forget(): void;
  /** Forgets the connections there are, and passes on none made later: whoever connects is answered by nobody. */
  silence(): void;
  /** How many ends of a connection are open. */
  open(): number;
}

/** Runs `work` with a gateway to the database at `connectionString`, and takes it away after. */
export async function gatewayOf(
  connectionString: string,
  work: (gateway: Gateway) => Promise<void>,
): Promise<void> {
  const { hostname, port } = new URL(connectionString);
  const sockets = new Set<Socket>();
  let forgotten = new Set<Socket>();
  let silent = false;
  let made = 0;
  let asked = 0;
  const server = createServer({ allowHalfOpen: true }, (from) => {
    made += 1;
    if (silent) {
      // Nobody is asked behind it: at the server, a connection that never signs in holds up every
      // `DROP DATABASE` of any test for as long as it is there.
      sockets.add(from);
      from.on("error", () => from.destroy());
      from.resume();
      return;
    }
    const to = connect({ port: Number(port || 5432), host: hostname, allowHalfOpen: true });
    for (const [one, another] of [
      [from, to],
      [to, from],
    ] as const) {
      sockets.add(one);
      one.on("data", (said) => {
        if (!forgotten.has(one)) {
          asked += one === from && said.includes("select 1") ? 1 : 0;
          another.write(said);
        }
      });
      one.on("end", () => {
        if (!forgotten.has(one)) {
          another.end();
        }
      });
      one.on("close", () => another.destroy());
      one.on("error", () => another.destroy());
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = new URL(connectionString);
  address.hostname = "127.0.0.1";
  address.port = String((server.address() as AddressInfo).port);
  try {
    await work({
      connectionString: address.href,
      made: () => made,
      asked: () => asked,
      forget: () => {
        forgotten = new Set(sockets);
      },
      silence: () => {
        silent = true;
        forgotten = new Set(sockets);
      },
      open: () => [...sockets].filter((socket) => !socket.destroyed).length,
    });
  } finally {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise((resolve) => server.close(resolve));
  }
}
