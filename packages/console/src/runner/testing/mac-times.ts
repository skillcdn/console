// What a Mac says of its processes' times, byte for byte as its kernel writes it: built from the
// layout the system publishes (`struct rusage_info_v2`, `bsd/sys/resource.h` of its kernel's
// sources), since these tests run on no Mac.

/** The counts of `rusage_info_v2` in their order, 64 bits each, after the 16 bytes that say which program it is. */
const COUNTS = [
  "ri_user_time",
  "ri_system_time",
  "ri_pkg_idle_wkups",
  "ri_interrupt_wkups",
  "ri_pageins",
  "ri_wired_size",
  "ri_resident_size",
  "ri_phys_footprint",
  "ri_proc_start_abstime",
  "ri_proc_exit_abstime",
  "ri_child_user_time",
  "ri_child_system_time",
  "ri_child_pkg_idle_wkups",
  "ri_child_interrupt_wkups",
  "ri_child_pageins",
  "ri_child_elapsed_abstime",
  "ri_diskio_bytesread",
  "ri_diskio_byteswritten",
] as const;

/** A process's counts as the system writes them: those given, and a loud figure in every other. */
export function macUsageBytes(
  counts: Partial<Record<(typeof COUNTS)[number], number | bigint>>,
): Buffer {
  const bytes = Buffer.alloc(16 + COUNTS.length * 8, 0xff);
  COUNTS.forEach((name, at) => {
    bytes.writeBigUInt64LE(BigInt(counts[name] ?? 7_777_777_777_777), 16 + at * 8);
  });
  return bytes;
}

/** How long a tick of the system's clock is, in nanoseconds, as a fraction: `mach_timebase_info`. */
export function macBaseBytes(numer: number, denom: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeUInt32LE(numer, 0);
  bytes.writeUInt32LE(denom, 4);
  return bytes;
}

/** The ticks of a millisecond on Apple's own chips, where one is 125/3 ns, and on Intel's, where one is 1 ns. */
export const APPLE_TICKS = 24_000;
export const INTEL_TICKS = 1_000_000;

/** A process as an answer says it: its own time, its ended children's and when it started, in milliseconds; or that it is gone. */
export type MacSaid = readonly [worked: number, ended: number, started: number] | "gone";

/** What the runner's script prints of these processes on a Mac with Apple's own chip. */
export function macAnswer(said: Readonly<Record<number, MacSaid>>): string {
  const lines = Object.entries(said).map(([pid, one]) => {
    if (one === "gone") {
      return `${pid} -`;
    }
    const [worked, ended, started] = one.map((ms) => ms * APPLE_TICKS) as [number, number, number];
    // A quarter of each in the system's part, so that neither part is the whole by itself.
    return `${pid} ${macUsageBytes({
      ri_user_time: worked * 0.75,
      ri_system_time: worked * 0.25,
      ri_proc_start_abstime: started,
      ri_child_user_time: ended * 0.75,
      ri_child_system_time: ended * 0.25,
    }).toString("base64")}`;
  });
  return `${[macBaseBytes(125, 3).toString("base64"), ...lines].join("\n")}\n`;
}
