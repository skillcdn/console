import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RestMemberDirectories } from "../api.js";
import { MemberDirectories } from "./member-directory.js";

// How who is in is read (ADR-0242, ADR-0243), on the workspace's settings: each place it is read
// from under its name, apart from the next and from the ways under them.

const reading = {
  readAt: "2026-12-13T13:32:00.000Z",
  members: 42,
  failingSince: null,
  failure: null,
};

const directories = (google: Partial<NonNullable<RestMemberDirectories["google"]>>) =>
  ({
    organization: { name: "acme", ...reading },
    google: {
      domain: "acme.test",
      connected: true,
      account: "admin@acme.test",
      connectedAt: "2026-12-11T09:00:00.000Z",
      connectedById: null,
      ...reading,
      ...google,
    },
  }) satisfies RestMemberDirectories;

const render = (value: RestMemberDirectories) =>
  renderToStaticMarkup(
    <MemberDirectories directories={value} people={[]} onRead={() => {}} onDisconnect={() => {}} />,
  );

/** What each place holds, from its own opening to the next place's, the ways cut off the last. */
const places = (html: string) =>
  html
    .split('<div class="sc-directory-source">')
    .slice(1)
    .map((place) => place.split('<div class="sc-form-actions">')[0] ?? "");

describe("MemberDirectories", () => {
  it("holds each place's name with what was read there, in a place of its own", () => {
    const html = render(directories({}));
    const [organization, google] = places(html);
    expect(places(html)).toHaveLength(2);
    expect(organization).toMatch(
      /^<h3 class="sc-subtitle">The organization acme at GitHub<\/h3><dl class="sc-facts sc-facts-plain">/,
    );
    expect(google).toMatch(
      /^<h3 class="sc-subtitle">Google Workspace acme\.test<\/h3><dl class="sc-facts sc-facts-plain">/,
    );
    // The ways stand after the last place, not inside it.
    expect(html.indexOf('<div class="sc-form-actions">')).toBeGreaterThan(
      html.lastIndexOf('<div class="sc-directory-source">'),
    );
  });

  it("holds the note of a directory not connected in its place, under its name", () => {
    const [, google] = places(render(directories({ connected: false, account: null })));
    expect(google).toMatch(
      /^<h3 class="sc-subtitle">Google Workspace acme\.test<\/h3><div class="sc-callout sc-callout-warning"/,
    );
  });
});
