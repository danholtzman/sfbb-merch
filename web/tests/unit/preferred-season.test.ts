import { describe, expect, it } from "vitest";
import { liveSeason, preferredSeason } from "../../src/features/seasons/clock";
import type { SeasonView } from "../../src/domain/types";

const now = new Date("2026-06-15T12:00:00-07:00");
const season = (id: string, lifecycle: SeasonView["lifecycle"], opensOn: string, closesOn: string): SeasonView =>
  ({ id, name: id, opensOn, closesOn, announcement: "", lifecycle, version: 1 });
const archived = season("archived", "ARCHIVED", "2025-06-01", "2025-06-30");
const closed = season("closed", "PUBLISHED", "2026-01-01", "2026-01-31");
const draft = season("draft", "DRAFT", "2026-10-01", "2026-10-31");
const scheduled = season("scheduled", "PUBLISHED", "2026-09-01", "2026-09-30");
const open1 = season("open1", "PUBLISHED", "2026-06-01", "2026-06-30");
const open2 = season("open2", "PUBLISHED", "2026-06-10", "2026-06-20");

describe("preferredSeason", () => {
  it("shows the first season open for orders, even when another has later dates", () => {
    expect(preferredSeason([archived, draft, open1, open2], now)?.id).toBe("open1");
  });
  it("otherwise shows the season with the latest time window, whatever its status", () => {
    expect(preferredSeason([archived, draft, closed, scheduled], now)?.id).toBe("draft");
    expect(preferredSeason([archived, closed], now)?.id).toBe("closed");
  });
  it("breaks ties on opening date by the later closing date, then by list order", () => {
    const short = season("short", "PUBLISHED", "2026-09-01", "2026-09-10");
    const long = season("long", "DRAFT", "2026-09-01", "2026-09-30");
    const twin = season("twin", "DRAFT", "2026-09-01", "2026-09-30");
    expect(preferredSeason([short, long, twin], now)?.id).toBe("long");
  });
  it("returns nothing when there are no seasons", () => {
    expect(preferredSeason([], now)).toBeUndefined();
  });
});

describe("liveSeason", () => {
  it("shows members the published season open for orders", () => {
    expect(liveSeason([draft, closed, open1, scheduled], now)?.id).toBe("open1");
  });
  it("otherwise shows the published season that opens latest, never a draft", () => {
    expect(liveSeason([archived, draft, closed, scheduled], now)?.id).toBe("scheduled");
  });
  it("returns nothing when no season is published", () => {
    expect(liveSeason([archived, draft], now)).toBeUndefined();
  });
});
