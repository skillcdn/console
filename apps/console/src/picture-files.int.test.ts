import { createHash } from "node:crypto";
import process from "node:process";
import {
  decisionFilePath,
  projectPath,
  REST_ROUTES,
  restCommentSchema,
  restCommentsSchema,
  restDecisionSchema,
  restDocumentSchema,
  restErrorSchema,
  restProjectSchema,
  restRunSchema,
  restTaskSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { keptBytesOf } from "./picture-bytes.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";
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

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let agent: Record<string, string>;
let taskId: string;
let runId: string;

const AT = projectPath("album");

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider()],
    listed: ["alice"],
    admins: ["alice"],
  });
  alice = await h.signIn("alice");
  await h.project(alice, { key: "album", name: "The album", visibility: "workspace" });
  const made = await h.request(REST_ROUTES.tokens, {
    method: "POST",
    headers: { cookie: alice, origin: SIGN_IN_URL, "content-type": "application/json" },
    body: JSON.stringify({ name: "Camera" }),
  });
  agent = { authorization: `Bearer ${restTokenCreatedSchema.parse(await made.json()).secret}` };
  const json = (path: string, body: unknown) =>
    h.request(path, {
      method: "POST",
      headers: { ...agent, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const task = restTaskSchema.parse(
    await (await json(`${AT}/tasks`, { title: "Photograph the team" })).json(),
  );
  taskId = task.id;
  runId = restRunSchema.parse(await (await json(`${AT}/runs`, { taskId })).json()).id;
});

afterAll(async () => {
  await h?.close();
  await testDatabase?.drop();
});

type Sent = readonly [bytes: Uint8Array | string, name: string, type: string];

/** A form with its files, and whatever else it says. */
function formOf(files: readonly Sent[], parts: Readonly<Record<string, string>> = {}): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(parts)) {
    form.set(name, value);
  }
  for (const [bytes, name, type] of files) {
    form.append("file", new File([bytes], name, { type }), name);
  }
  return form;
}

const post = (headers: Record<string, string>, path: string, body: FormData) =>
  h.request(path, { method: "POST", headers, body });
const fromPages = () => ({ cookie: alice, origin: SIGN_IN_URL });
const bytesAt = async (path: string): Promise<Uint8Array> => {
  const response = await h.request(path, { headers: agent });
  expect(response.status, path).toBe(200);
  return new Uint8Array(await response.arrayBuffer());
};
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;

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
    const handed = await post(
      agent,
      `${AT}/runs/${runId}/files`,
      formOf([[sent, "team.jpg", "image/jpeg"]]),
    );
    expect(handed.status, await handed.clone().text()).toBe(201);
    const artifact = restRunSchema.parse(await handed.json()).artifacts.at(-1);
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
    const commented = await post(
      agent,
      `${AT}/tasks/${taskId}/comments`,
      formOf(
        [
          [png, "desk.png", "image/png"],
          [webp, "door.webp", "image/webp"],
          // What is called a picture and is none by its bytes is nobody's to take apart.
          [notes, "notes.jpg", "image/jpeg"],
        ],
        { body: "The desk: ![the desk](desk.png)" },
      ),
    );
    expect(commented.status, await commented.clone().text()).toBe(201);
    const comment = restCommentSchema.parse(await commented.json());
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
    const raised = await post(
      fromPages(),
      `${AT}/decisions`,
      formOf([[gif, "loop.gif", "image/gif"]], {
        decision: JSON.stringify({
          question: "Which loop?",
          options: [{ label: "This one" }, { label: "Another" }],
        }),
      }),
    );
    expect(raised.status, await raised.clone().text()).toBe(201);
    const decision = restDecisionSchema.parse(await raised.json());
    const [loop] = decision.files ?? [];
    expectBare(
      await bytesAt(decisionFilePath(decision.id, loop?.id ?? "")),
      gif,
      loop?.file ?? { size: 0, sha256: "" },
    );

    const written = await h.request(`${AT}/docs/team`, {
      method: "PUT",
      headers: { ...agent, "content-type": "application/json" },
      body: JSON.stringify({ title: "The team", body: "Who is who." }),
    });
    expect(written.status).toBe(201);
    const jpeg = jpegFromACamera();
    const attached = await post(
      agent,
      `${AT}/docs/team/files`,
      formOf([[jpeg, "all of us.jpg", "image/jpeg"]]),
    );
    expect(attached.status, await attached.clone().text()).toBe(201);
    const [page] = restDocumentSchema.parse(await attached.json()).files;
    expectBare(
      await bytesAt(`${AT}/docs/team/files/${page?.id}`),
      jpeg,
      page?.file ?? { size: 0, sha256: "" },
    );
  });

  it("is kept the same way as a project's mark, under the hash of what was kept", async () => {
    const sent = pngFromACamera();
    const set = await post(fromPages(), `${AT}/icon`, formOf([[sent, "mark.png", "image/png"]]));
    expect(set.status, await set.clone().text()).toBe(200);
    const { icon } = restProjectSchema.parse(await set.json());
    const kept = await bytesAt(`${AT}/icon`);
    expectBare(kept, sent, { size: kept.length, sha256: icon?.sha256 ?? "" });
    // The bare picture handed in again is the same picture: nothing is written.
    const again = await post(fromPages(), `${AT}/icon`, formOf([[kept, "mark.png", "image/png"]]));
    expect(restProjectSchema.parse(await again.json()).icon).toEqual(icon);
  });

  it("is refused where it cannot be read to its end, wherever it is handed in, and nothing that came with it is kept", async () => {
    const cut = jpegFromACamera(6).subarray(0, 200);
    const stub = tinyPng().subarray(0, 20);
    const run = async () =>
      restRunSchema.parse(await (await h.request(`${AT}/runs/${runId}`, { headers: agent })).json())
        .artifacts.length;
    const comments = async () =>
      restCommentsSchema.parse(
        await (await h.request(`${AT}/tasks/${taskId}/comments`, { headers: agent })).json(),
      ).items.length;
    const before = { artifacts: await run(), comments: await comments() };
    for (const refused of [
      await post(agent, `${AT}/runs/${runId}/files`, formOf([[cut, "team.jpg", "image/jpeg"]])),
      // Whatever it is called: the bytes begin as a picture.
      await post(agent, `${AT}/runs/${runId}/files`, formOf([[stub, "notes.txt", "text/plain"]])),
      await post(
        agent,
        `${AT}/tasks/${taskId}/comments`,
        formOf(
          [
            ["Fine.\n", "notes.txt", "text/plain"],
            [stub, "desk.png", "image/png"],
          ],
          { body: "With a picture." },
        ),
      ),
      await post(
        fromPages(),
        `${AT}/decisions`,
        formOf([[cut, "loop.jpg", "image/jpeg"]], {
          decision: JSON.stringify({
            question: "Which one?",
            options: [{ label: "This" }, { label: "That" }],
          }),
        }),
      ),
      await post(agent, `${AT}/docs/team/files`, formOf([[stub, "who.png", "image/png"]])),
      await post(fromPages(), `${AT}/icon`, formOf([[stub, "mark.png", "image/png"]])),
    ]) {
      expect(refused.status, await refused.clone().text()).toBe(400);
      expect(await errorOf(refused)).toBe("file.unreadable_picture");
    }
    expect({ artifacts: await run(), comments: await comments() }).toEqual(before);
    const page = restDocumentSchema.parse(
      await (await h.request(`${AT}/docs/team`, { headers: agent })).json(),
    );
    expect(page.files).toHaveLength(1);
    // A whole picture with nothing beside its image is kept as it was sent, byte for byte.
    const whole = tinyPng();
    const handed = await post(
      agent,
      `${AT}/runs/${runId}/files`,
      formOf([[whole, "dot.png", "image/png"]]),
    );
    expect(handed.status).toBe(201);
    const artifact = restRunSchema.parse(await handed.json()).artifacts.at(-1);
    expect(await bytesAt(`${AT}/files/${artifact?.id}`)).toEqual(whole);
    expect(artifact?.file).toMatchObject({ size: whole.length, sha256: sha256(whole) });
  });
});
