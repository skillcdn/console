import { describe, expect, it } from "vitest";
import {
  arranged,
  footprintOf,
  HOME_COLUMNS,
  type HomeColumns,
  type HomeTile,
  type HomeTileSize,
  homeTiles,
  type PlacedTile,
  sizesAt,
  startingSizeAt,
} from "./home-tiles.js";
import type { RestHome, RestHomeTile, RestPlugin, RestProject } from "./schemas.js";

// A front page somebody arranged stays what it was (ADR-0348): the projects came to lead the
// page nobody arranged, and no other. What is held here is the placement of a page with at least
// one width arranged, against the placement as it was written before that change, on pages made
// at random: the tiles its person kept, and above all the tiles they have not seen yet, which
// take the first room in an order, so that two of them standing in another order is a page that
// changed under its person.

interface Place {
  readonly x: number;
  readonly y: number;
}
interface Shape {
  readonly w: number;
  readonly h: number;
}

/**
 * The page as it was placed before the projects led it: the order of that day, the widgets a
 * manifest places at the top, the projects, the other widgets, and the placement of that day,
 * written out here as it stood so that the measure does not move with what it measures.
 */
function placedBefore(
  plugins: readonly RestPlugin[],
  projects: readonly RestProject[],
  home: RestHome,
  columns: HomeColumns,
): PlacedTile[] {
  const now = homeTiles(plugins, projects);
  const atTop = (tile: HomeTile) => tile.kind === "widget" && tile.widget.place === "home:top";
  const tiles = [
    ...now.filter(atTop),
    ...now.filter((tile) => tile.kind === "project"),
    ...now.filter((tile) => tile.kind === "widget" && !atTop(tile)),
  ];
  const occupy = (taken: Set<number>, place: Place, shape: Shape) => {
    for (let row = 0; row < shape.h; row += 1) {
      for (let column = 0; column < shape.w; column += 1) {
        taken.add((place.y + row) * columns + place.x + column);
      }
    }
  };
  const fits = (taken: ReadonlySet<number>, place: Place, shape: Shape): boolean => {
    if (place.x < 0 || place.y < 0 || place.x + shape.w > columns) {
      return false;
    }
    for (let row = 0; row < shape.h; row += 1) {
      for (let column = 0; column < shape.w; column += 1) {
        if (taken.has((place.y + row) * columns + place.x + column)) {
          return false;
        }
      }
    }
    return true;
  };
  const firstRoom = (taken: ReadonlySet<number>, shape: Shape): Place => {
    for (let y = 0; ; y += 1) {
      for (let x = 0; x + shape.w <= columns; x += 1) {
        if (fits(taken, { x, y }, shape)) {
          return { x, y };
        }
      }
    }
  };
  const nearestRoom = (taken: ReadonlySet<number>, shape: Shape, near: Place): Place => {
    const bottom = Math.max(0, ...[...taken].map((cell) => Math.floor(cell / columns) + 1));
    let best = firstRoom(taken, shape);
    let distance = (best.x - near.x) ** 2 + (best.y - near.y) ** 2;
    for (let y = 0; y <= Math.max(bottom, near.y); y += 1) {
      for (let x = 0; x + shape.w <= columns; x += 1) {
        const away = (x - near.x) ** 2 + (y - near.y) ** 2;
        if (away < distance && fits(taken, { x, y }, shape)) {
          best = { x, y };
          distance = away;
        }
      }
    }
    return best;
  };
  const inReadingOrder = (entries: readonly RestHomeTile[]) =>
    [...entries].sort((a, b) => a.y - b.y || a.x - b.x);
  const own = home.layouts[columns];
  const other = HOME_COLUMNS.map((width) => home.layouts[width]).find(
    (layout) => layout !== undefined,
  );
  const entries = own ?? inReadingOrder(other ?? []);
  const byId = new Map(tiles.map((tile) => [tile.id, tile]));
  const hidden = new Set(home.hidden);
  const sizeHere = (tile: HomeTile, kept: HomeTileSize) =>
    sizesAt(tile, columns).includes(kept) ? kept : startingSizeAt(tile, columns);
  const taken = new Set<number>();
  const placed: PlacedTile[] = [];
  const seen = new Set<string>();
  const put = (tile: HomeTile, size: HomeTileSize, wanted: Place | undefined) => {
    const shape = footprintOf(size, columns);
    const place =
      wanted === undefined || own === undefined
        ? firstRoom(taken, shape)
        : fits(taken, wanted, shape)
          ? wanted
          : nearestRoom(taken, shape, wanted);
    occupy(taken, place, shape);
    placed.push({ tile, size, ...place });
    seen.add(tile.id);
  };
  for (const entry of entries) {
    const tile = byId.get(entry.tile);
    if (tile !== undefined && !hidden.has(tile.id) && !seen.has(tile.id)) {
      put(tile, sizeHere(tile, entry.size), { x: entry.x, y: entry.y });
    }
  }
  for (const tile of tiles) {
    if (!hidden.has(tile.id) && !seen.has(tile.id)) {
      put(tile, startingSizeAt(tile, columns), undefined);
    }
  }
  return placed;
}

/** Numbers that look random and are the same at every run, from a seed. */
function numbersFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const WIDGET_SIZES = ["small", "medium", "large", "wide", "full"] as const;

const project = (at: number): RestProject =>
  ({
    id: `0199c4d8-0000-7000-8000-0000000000${String(at).padStart(2, "0")}`,
    key: `p${at}`,
    name: `Project ${at}`,
  }) as RestProject;

/** A plugin that is on, with the widgets given. */
const plugin = (key: string, widgets: RestPlugin["widgets"]): RestPlugin =>
  ({
    key,
    name: { en: key },
    description: { en: "" },
    agentNote: null,
    version: "1.0.0",
    console: null,
    state: "enabled",
    problems: [],
    roles: [],
    declaredRoles: [],
    defaultRole: null,
    menu: null,
    pages: [],
    widgets,
    board: null,
    boardNeeds: "none",
    capabilities: [],
    optionalCapabilities: [],
    consent: null,
    projects: null,
    requires: {},
    dataVersion: 1,
    enabledAt: null,
  }) as RestPlugin;

/** A page made at random: its plugins and projects, and what its person kept of it. */
function pageFrom(next: () => number): {
  readonly plugins: RestPlugin[];
  readonly projects: RestProject[];
  readonly home: RestHome;
  readonly unseen: number;
} {
  const upTo = (most: number) => Math.floor(next() * (most + 1));
  const some = <T>(all: readonly T[], chance: number) => all.filter(() => next() < chance);
  const plugins = Array.from({ length: upTo(3) }, (_, at) =>
    plugin(
      `plugin${at}`,
      Array.from({ length: 1 + upTo(2) }, (_, widget) => {
        const sizes = some(WIDGET_SIZES, 0.45);
        const comes = sizes.length === 0 ? [WIDGET_SIZES[upTo(1)] ?? "small"] : sizes;
        return {
          key: `w${widget}`,
          name: { en: `Widget ${widget}` },
          place: next() < 0.5 ? "home:top" : "home:bottom",
          sizes: comes,
          defaultSize: comes[upTo(comes.length - 1)] ?? comes[0],
        };
      }) as RestPlugin["widgets"],
    ),
  );
  const projects = Array.from({ length: upTo(6) }, (_, at) => project(at + 1));
  const tiles = homeTiles(plugins, projects);
  // What the person has seen, and what they took off: the rest arrived since.
  const seen = some(tiles, 0.55);
  const hidden = some(
    tiles.filter((tile) => !seen.includes(tile)),
    0.2,
  ).map((tile) => tile.id);
  const widths = some(HOME_COLUMNS, 0.5);
  const layouts: RestHome["layouts"] = {};
  for (const columns of widths.length === 0 ? [HOME_COLUMNS[upTo(3)] ?? 12] : widths) {
    // Kept as a person leaves a page, and now and then with tiles on one another's cells,
    // as a page kept before a tile grew: the placement settles those too.
    layouts[columns] = seen
      .map((tile) => ({ tile, order: next() }))
      .sort((a, b) => a.order - b.order)
      .map(({ tile }): RestHomeTile => {
        const size = tile.sizes[upTo(tile.sizes.length - 1)] ?? tile.defaultSize;
        return { tile: tile.id, x: upTo(columns - 1), y: upTo(6), size };
      });
  }
  return {
    plugins,
    projects,
    home: { hidden, layouts },
    unseen: tiles.length - seen.length - hidden.length,
  };
}

const places = (placed: readonly PlacedTile[]) =>
  Object.fromEntries(placed.map(({ tile, x, y, size }) => [tile.id, [x, y, size]]));

describe("a front page somebody arranged (ADR-0348)", () => {
  it("stands as it stood before the projects led the page nobody arranged, whatever arrived on it since", () => {
    const next = numbersFrom(20_261_228);
    /** How many pages were compared, by how many tiles their person had not seen: none, one, two, more. */
    const compared = [0, 0, 0, 0];
    const different: string[] = [];
    for (let page = 0; page < 4000; page += 1) {
      const { plugins, projects, home, unseen } = pageFrom(next);
      const tiles = homeTiles(plugins, projects);
      for (const columns of HOME_COLUMNS) {
        compared[Math.min(unseen, 3)] = (compared[Math.min(unseen, 3)] ?? 0) + 1;
        const now = places(arranged(tiles, home, columns));
        const before = places(placedBefore(plugins, projects, home, columns));
        if (JSON.stringify(now) !== JSON.stringify(before) && different.length < 3) {
          different.push(JSON.stringify({ columns, home, now, before }));
        }
      }
    }
    expect(different).toEqual([]);
    // The pages that could differ were among them, in number: two tiles not seen yet, and more.
    expect(compared[2]).toBeGreaterThan(1500);
    expect(compared[3]).toBeGreaterThan(1500);
  });

  it("gives a widget and a project that arrived together the rooms they always took: the widget placed at the top first", () => {
    const top = plugin("hr", [
      {
        key: "balance",
        name: { en: "My leave" },
        place: "home:top",
        sizes: ["small"],
        defaultSize: "small",
      },
    ] as RestPlugin["widgets"]);
    const board = plugin("board", [
      {
        key: "today",
        name: { en: "Today" },
        place: "home:bottom",
        sizes: ["medium"],
        defaultSize: "medium",
      },
    ] as RestPlugin["widgets"]);
    const projects = [project(1), project(2)];
    // Kept at eight columns: the board's widget and the first project. The widget placed at the
    // top and the second project arrived since.
    const home: RestHome = {
      hidden: [],
      layouts: {
        8: [
          { tile: "widget:board:today", x: 0, y: 0, size: "medium" },
          { tile: `project:${project(1).id}`, x: 0, y: 2, size: "icon" },
        ],
      },
    };
    const tiles = homeTiles([top, board], projects);
    const stands = places(arranged(tiles, home, 8));
    expect(stands).toEqual({
      "widget:board:today": [0, 0, "medium"],
      [`project:${project(1).id}`]: [0, 2, "icon"],
      // The first room is the widget's, as it was, and the project takes the next.
      "widget:hr:balance": [4, 0, "small"],
      [`project:${project(2).id}`]: [6, 0, "icon"],
    });
    expect(stands).toEqual(places(placedBefore([top, board], projects, home, 8)));
    // At a width they did not arrange, the same order packed from the top, as before.
    expect(places(arranged(tiles, home, 12))).toEqual(
      places(placedBefore([top, board], projects, home, 12)),
    );
    // A page nobody arranged is the one that changed: its projects lead it, in a row of their own.
    expect(places(arranged(tiles, null, 8))).toMatchObject({
      [`project:${project(1).id}`]: [0, 0, "icon"],
      [`project:${project(2).id}`]: [1, 0, "icon"],
      "widget:hr:balance": [0, 1, "small"],
    });
  });

  it("keeps the order of an arranged page at a width whose layout holds no tile", () => {
    const top = plugin("hr", [
      { key: "a", name: { en: "A" }, place: "home:top", sizes: ["medium"], defaultSize: "medium" },
    ] as RestPlugin["widgets"]);
    const projects = [project(1), project(2)];
    // Arranged at eight columns down to nothing kept there: every tile arrived since.
    const home: RestHome = { hidden: [], layouts: { 8: [] } };
    for (const columns of HOME_COLUMNS) {
      const stands = places(arranged(homeTiles([top], projects), home, columns));
      expect(stands).toEqual(places(placedBefore([top], projects, home, columns)));
      expect(stands["widget:hr:a"]).toEqual([0, 0, "medium"]);
    }
  });
});
