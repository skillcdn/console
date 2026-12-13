import { describe, expect, it } from "vitest";
import type { RestPlace } from "./api.js";
import { en } from "./i18n/en.js";
import { ko } from "./i18n/ko.js";
import { countryName, knownPlace, placeText, samePlace } from "./place.js";

const seoul: RestPlace = {
  address: "203.0.113.7",
  country: "KR",
  region: "Seoul",
  city: "Seoul",
};

describe("a place", () => {
  it("is said from the smallest part in English and from the largest in Korean, a repeated part once", () => {
    expect(placeText(seoul, "en", en.common.place)).toBe("Seoul, South Korea");
    expect(placeText(seoul, "ko", ko.common.place)).toBe("대한민국 Seoul");
    expect(
      placeText({ ...seoul, region: "Busan", city: "Haeundae-gu" }, "en", en.common.place),
    ).toBe("Haeundae-gu, Busan, South Korea");
  });

  it("leaves out what is not known, and is nothing where nothing is", () => {
    expect(placeText({ ...seoul, region: null, city: null }, "en", en.common.place)).toBe(
      "South Korea",
    );
    expect(placeText({ ...seoul, country: null }, "en", en.common.place)).toBe("Seoul");
    const nowhere: RestPlace = { address: "203.0.113.7", country: null, region: null, city: null };
    expect(placeText(nowhere, "en", en.common.place)).toBeUndefined();
    expect(placeText(undefined, "en", en.common.place)).toBeUndefined();
  });

  it("names a country by its code where the language has no name for it", () => {
    expect(countryName("AA", "en")).toBe("AA");
    expect(countryName("T1", "en")).toBe("T1");
    expect(countryName("KR", "not a tag!")).toBe("KR");
  });

  it("is the same as another only with the same address and every part alike", () => {
    expect(samePlace(seoul, { ...seoul, address: "203.0.113.7" })).toBe(true);
    expect(samePlace(seoul, { ...seoul, city: "Busan" })).toBe(false);
    expect(samePlace(seoul, { ...seoul, address: "198.51.100.4" })).toBe(false);
    expect(
      samePlace({ ...seoul, address: "2001:DB8::1" }, { ...seoul, address: "2001:db8::1" }),
    ).toBe(true);
    expect(knownPlace(seoul)).toBe(true);
    expect(knownPlace({ address: null, country: null, region: null, city: null })).toBe(false);
    expect(knownPlace(undefined)).toBe(false);
  });
});
