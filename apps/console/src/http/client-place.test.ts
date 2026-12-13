import { describe, expect, it } from "vitest";
import {
  MAX_PLACE_LENGTH,
  normalizeCountry,
  normalizePlaceText,
  PROXY_HEADER_PRESETS,
  readPlace,
} from "./client-place.js";

describe("a client's place", () => {
  it("is a country by its two letters, and nothing for the codes of a country not told", () => {
    expect(normalizeCountry("KR")).toBe("KR");
    expect(normalizeCountry(" us ")).toBe("US");
    for (const value of ["XX", "T1", "", "KOR", "US-CA", "1A", null, undefined]) {
      expect(normalizeCountry(value), String(value)).toBeUndefined();
    }
  });

  it("takes a region's and a city's name as a proxy sent it: decoded, cleaned and cut", () => {
    expect(normalizePlaceText("Seoul")).toBe("Seoul");
    expect(normalizePlaceText("S%C3%A3o%20Paulo")).toBe("São Paulo");
    // A name sent as UTF-8 arrives one byte a character.
    const bytes = new TextEncoder().encode("서울특별시");
    expect(normalizePlaceText(String.fromCharCode(...bytes))).toBe("서울특별시");
    expect(normalizePlaceText("Mal%formed")).toBe("Mal%formed");
    expect(normalizePlaceText("New\u0000 York\u0085")).toBe("New York");
    expect(normalizePlaceText("x".repeat(200))).toHaveLength(MAX_PLACE_LENGTH);
    for (const value of ["", "   ", "\u0001", "x".repeat(2_000), "a\u202Eb", null]) {
      expect(normalizePlaceText(value), String(value)).toBeUndefined();
    }
  });

  it("is read from the headers named, and is nothing where they name no part of one", () => {
    const cloudflare = PROXY_HEADER_PRESETS.cloudflare;
    expect(
      readPlace(
        new Headers({ "cf-ipcountry": "KR", "cf-region": "Seoul", "cf-ipcity": "Gangnam-gu" }),
        cloudflare,
      ),
    ).toEqual({ country: "KR", region: "Seoul", city: "Gangnam-gu" });
    expect(readPlace(new Headers({ "cf-ipcountry": "XX" }), cloudflare)).toBeUndefined();
    expect(readPlace(new Headers({ "cf-ipcountry": "DE" }), cloudflare)).toEqual({
      country: "DE",
      region: undefined,
      city: undefined,
    });
    // A header nobody named is not read, whatever it says.
    expect(readPlace(new Headers({ "cf-ipcountry": "KR" }), {})).toBeUndefined();
  });
});
