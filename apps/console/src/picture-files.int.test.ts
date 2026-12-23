import { createHash } from "node:crypto";
import process from "node:process";
import {
  decisionFilePath,
  projectPath,
  restCommentSchema,
  restCommentsSchema,
  restDecisionSchema,
  restDocumentSchema,
  restProjectSchema,
  restRunSchema,
  restTaskSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { keptBytesOf } from "./picture-bytes.js";
import { apiOf, boardOf, errorOf, formOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import {
  gifFromAnEditor,
  holds,
  JPEG_PARTS,
  jpegCameraSegment,
  jpegFromACamera,
  orientationAlone,
  PLANTED,
  pngFromACamera,
  readAsText,
  tinyPng,
  webpFromACamera,
} from "./testing/picture-bytes.js";

// A picture handed in is kept without what its camera or its editor wrote beside the image
// (ADR-0263): by an agent with its token as by a person on the pages, on a run, in a comment, on
// a decision, on a page and as a project's mark; what is answered of it, its size and its hash,
// is of the bytes kept; and one that cannot be read to its end is refused, nothing of it kept.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider()],
  listed: ["alice"],
  admins: ["alice"],
});
const { get, send, readAs, sendAs, tokenOf } = apiOf(h);

let alice: string;
let agent: Record<string, string>;
let taskId: string;
let runId: string;

const AT = projectPath("album");

beforeAll(async () => {
  alice = await h.signIn("alice");
  await h.project(alice, { key: "album", name: "The album", visibility: "workspace" });
  agent = { authorization: `Bearer ${await tokenOf(alice, "Camera")}` };
  const json = (path: string, body: unknown) => send(agent, "POST", path, body);
  const task = restTaskSchema.parse(
    await (await json(`${AT}/tasks`, { title: "Photograph the team" })).json(),
  );
  taskId = task.id;
  runId = restRunSchema.parse(await (await json(`${AT}/runs`, { taskId })).json()).id;
});

type Sent = readonly [bytes: Uint8Array | string, name: string, type: string];

/** A form with its files, and whatever else it says. */
const pictures = (files: readonly Sent[], parts: Readonly<Record<string, string>> = {}) =>
  formOf(
    parts,
    files.map(([bytes, name, type]) => ({ bytes, name, type })),
  );

const bytesAt = async (path: string): Promise<Uint8Array> => {
  const response = await get(agent, path);
  expect(response.status, path).toBe(200);
  return new Uint8Array(await response.arrayBuffer());
};
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** What was kept is the picture without what was planted beside it, and what is said of it is of those bytes. */
function expectBare(
  kept: Uint8Array,
  sent: Uint8Array,
  said: { readonly size: number; readonly sha256: string },
): void {
  expect(kept).toEqual(keptBytesOf(sent));
  expect(kept.length).toBeLessThan(sent.length);
  for (const word of PLANTED) {
    expect(readAsText(kept)).not.toContain(word);
  }
  expect(said).toMatchObject({ size: kept.length, sha256: sha256(kept) });
}

describe("a picture handed in (ADR-0263)", () => {
  it("is kept on a run without what its camera wrote, turned as it was, when an agent hands it in", async () => {
    const sent = jpegFromACamera(6);
    const artifact = (
      await sendAs(
        restRunSchema,
        agent,
        "POST",
        `${AT}/runs/${runId}/files`,
        pictures([[sent, "team.jpg", "image/jpeg"]]),
        201,
      )
    ).artifacts.at(-1);
    expect(artifact?.file).toMatchObject({ name: "team.jpg", contentType: "image/jpeg" });
    const kept = await bytesAt(`${AT}/files/${artifact?.id}`);
    expectBare(kept, sent, artifact?.file ?? { size: 0, sha256: "" });
    // How it is turned is all that is left of the camera's data, and the image is whole.
    expect(holds(kept, jpegCameraSegment(orientationAlone(6)))).toBe(true);
    expect(holds(kept, JPEG_PARTS.firstScan)).toBe(true);
    expect(holds(kept, JPEG_PARTS.profile)).toBe(true);
  });

  it("is kept the same way in a comment, on a decision and on a page, beside files that are no pictures, which are kept as they are", async () => {
    const png = pngFromACamera(3);
    const webp = webpFromACamera();
    const notes = "Taken on Harbour Road.\n";
    const comment = await sendAs(
      restCommentSchema,
      agent,
      "POST",
      `${AT}/tasks/${taskId}/comments`,
      pictures(
        [
          [png, "desk.png", "image/png"],
          [webp, "door.webp", "image/webp"],
          // What is called a picture and is none by its bytes is nobody's to take apart.
          [notes, "notes.jpg", "image/jpeg"],
        ],
        { body: "The desk: ![the desk](desk.png)" },
      ),
      201,
    );
    const [desk, door, words] = comment.files;
    expectBare(
      await bytesAt(`${AT}/files/${desk?.id}`),
      png,
      desk?.file ?? { size: 0, sha256: "" },
    );
    expectBare(
      await bytesAt(`${AT}/files/${door?.id}`),
      webp,
      door?.file ?? { size: 0, sha256: "" },
    );
    expect(readAsText(await bytesAt(`${AT}/files/${words?.id}`))).toBe(notes);

    const gif = gifFromAnEditor();
    const decision = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${AT}/decisions`,
      pictures([[gif, "loop.gif", "image/gif"]], {
        decision: JSON.stringify({
          question: "Which loop?",
          options: [{ label: "This one" }, { label: "Another" }],
        }),
      }),
      201,
    );
    const [loop] = decision.files ?? [];
    expectBare(
      await bytesAt(decisionFilePath(decision.id, loop?.id ?? "")),
      gif,
      loop?.file ?? { size: 0, sha256: "" },
    );

    const written = await send(agent, "PUT", `${AT}/docs/team`, {
      title: "The team",
      body: "Who is who.",
    });
    expect(written.status).toBe(201);
    const jpeg = jpegFromACamera();
    const [page] = (
      await sendAs(
        restDocumentSchema,
        agent,
        "POST",
        `${AT}/docs/team/files`,
        pictures([[jpeg, "all of us.jpg", "image/jpeg"]]),
        201,
      )
    ).files;
    expectBare(
      await bytesAt(`${AT}/docs/team/files/${page?.id}`),
      jpeg,
      page?.file ?? { size: 0, sha256: "" },
    );
  });

  it("is kept the same way as a project's mark, under the hash of what was kept", async () => {
    const sent = pngFromACamera();
    const { icon } = await sendAs(
      restProjectSchema,
      alice,
      "POST",
      `${AT}/icon`,
      pictures([[sent, "mark.png", "image/png"]]),
      200,
    );
    const kept = await bytesAt(`${AT}/icon`);
    expectBare(kept, sent, { size: kept.length, sha256: icon?.sha256 ?? "" });
    // The bare picture handed in again is the same picture: nothing is written.
    expect(
      (
        await sendAs(
          restProjectSchema,
          alice,
          "POST",
          `${AT}/icon`,
          pictures([[kept, "mark.png", "image/png"]]),
        )
      ).icon,
    ).toEqual(icon);
  });

  it("is refused where it cannot be read to its end, wherever it is handed in, and nothing that came with it is kept", async () => {
    const cut = jpegFromACamera(6).subarray(0, 200);
    const stub = tinyPng().subarray(0, 20);
    const run = async () =>
      (await readAs(restRunSchema, agent, `${AT}/runs/${runId}`)).artifacts.length;
    const comments = async () =>
      (await readAs(restCommentsSchema, agent, `${AT}/tasks/${taskId}/comments`)).items.length;
    const before = { artifacts: await run(), comments: await comments() };
    for (const refused of [
      await send(
        agent,
        "POST",
        `${AT}/runs/${runId}/files`,
        pictures([[cut, "team.jpg", "image/jpeg"]]),
      ),
      // Whatever it is called: the bytes begin as a picture.
      await send(
        agent,
        "POST",
        `${AT}/runs/${runId}/files`,
        pictures([[stub, "notes.txt", "text/plain"]]),
      ),
      await send(
        agent,
        "POST",
        `${AT}/tasks/${taskId}/comments`,
        pictures(
          [
            ["Fine.\n", "notes.txt", "text/plain"],
            [stub, "desk.png", "image/png"],
          ],
          { body: "With a picture." },
        ),
      ),
      await send(
        alice,
        "POST",
        `${AT}/decisions`,
        pictures([[cut, "loop.jpg", "image/jpeg"]], {
          decision: JSON.stringify({
            question: "Which one?",
            options: [{ label: "This" }, { label: "That" }],
          }),
        }),
      ),
      await send(
        agent,
        "POST",
        `${AT}/docs/team/files`,
        pictures([[stub, "who.png", "image/png"]]),
      ),
      await send(alice, "POST", `${AT}/icon`, pictures([[stub, "mark.png", "image/png"]])),
    ]) {
      expect(refused.status, await refused.clone().text()).toBe(400);
      expect(await errorOf(refused)).toBe("file.unreadable_picture");
    }
    expect({ artifacts: await run(), comments: await comments() }).toEqual(before);
    const page = await readAs(restDocumentSchema, agent, `${AT}/docs/team`);
    expect(page.files).toHaveLength(1);
    // A whole picture with nothing beside its image is kept as it was sent, byte for byte.
    const whole = tinyPng();
    const artifact = (
      await sendAs(
        restRunSchema,
        agent,
        "POST",
        `${AT}/runs/${runId}/files`,
        pictures([[whole, "dot.png", "image/png"]]),
        201,
      )
    ).artifacts.at(-1);
    expect(await bytesAt(`${AT}/files/${artifact?.id}`)).toEqual(whole);
    expect(artifact?.file).toMatchObject({ size: whole.length, sha256: sha256(whole) });
  });
});
