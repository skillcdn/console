import { describe, expect, it } from "vitest";
import { ApiError } from "./api.js";
import {
  FEED_BEHIND_TRIES,
  FEED_UNSETTLED_RETRY_MS,
  FEED_UNSETTLED_TRIES,
  whileFeedSettles,
} from "./feed-settles.js";

describe("a read of the feed while the console cannot say where it stands", () => {
  const unsettled = () =>
    new ApiError(503, "feed.unsettled", "The feed cannot be read yet. Try again in a moment.");

  it("asks again after a second until the console answers, and never takes the refusal for an empty feed", async () => {
    const waits: number[] = [];
    let asked = 0;
    const read = async () => {
      asked += 1;
      if (asked < 3) {
        throw unsettled();
      }
      return { items: [7], more: false };
    };
    const answer = await whileFeedSettles(read, {
      sleep: async (milliseconds) => {
        waits.push(milliseconds);
      },
    });
    expect(answer.items).toEqual([7]);
    expect([asked, waits]).toEqual([3, [FEED_UNSETTLED_RETRY_MS, FEED_UNSETTLED_RETRY_MS]]);
  });

  it("asks again for an answer that is short of what happened, and takes it as it stands after a few", async () => {
    const answers = (short: number) => {
      let asked = 0;
      return whileFeedSettles(
        async () => {
          asked += 1;
          return { asked, behind: asked <= short };
        },
        { sleep: async () => undefined, behind: (answer) => answer.behind },
      );
    };
    expect(await answers(1)).toEqual({ asked: 2, behind: false });
    expect(await answers(99)).toEqual({ asked: FEED_BEHIND_TRIES, behind: true });
  });

  it("gives any other refusal to whoever asked at once, and this one after its tries or once nobody waits for it", async () => {
    let asked = 0;
    const sleep = async () => undefined;
    const forbidden = new ApiError(403, "auth.forbidden", "Not yours to read.");
    await expect(
      whileFeedSettles(
        async () => {
          asked += 1;
          throw forbidden;
        },
        { sleep },
      ),
    ).rejects.toBe(forbidden);
    expect(asked).toBe(1);

    asked = 0;
    await expect(
      whileFeedSettles(
        async () => {
          asked += 1;
          throw unsettled();
        },
        { sleep },
      ),
    ).rejects.toMatchObject({ code: "feed.unsettled" });
    expect(asked).toBe(FEED_UNSETTLED_TRIES);

    // The page went elsewhere: the read is not asked again for it.
    asked = 0;
    const gone = new AbortController();
    gone.abort();
    await expect(
      whileFeedSettles(
        async () => {
          asked += 1;
          throw unsettled();
        },
        { sleep, signal: gone.signal },
      ),
    ).rejects.toMatchObject({ code: "feed.unsettled" });
    expect(asked).toBe(1);
  });
});
