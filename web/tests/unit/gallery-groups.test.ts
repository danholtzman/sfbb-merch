import { describe, expect, it } from "vitest";
import type { ArtworkUsage, ArtworkView } from "../../src/domain/types";
import { groupGallery, startsCollapsed } from "../../src/features/artwork/gallery-groups";

const use = (seasonId: string, styleId: string, side: "front" | "back" = "front"): ArtworkUsage => ({ seasonId, seasonName: `Season ${seasonId}`, published: false, styleId, styleName: styleId, designId: `${styleId}-design`, designName: "Design", side });
const art = (id: string, usage: ArtworkUsage[] = []): ArtworkView => ({ id, name: id, assetId: id, url: `/api/assets/${id}`, width: 1, height: 1, createdAt: "2026-01-01T00:00:00.000Z", usage });
const seasons = [{ id: "s1", name: "2025 season", status: "Closed" }, { id: "s2", name: "2026 season", status: "Orders open" }, { id: "s3", name: "2027 Spring", status: "Draft" }];

describe("artwork gallery grouped by season", () => {
 it("puts unused artwork first, then seasons newest first, leaving out seasons without artwork", () => {
  const groups = groupGallery([art("fresh"), art("crest", [use("s2", "tee")]), art("old", [use("s1", "hoodie")])], seasons);
  expect(groups.map(g => g.title)).toEqual(["Not used yet", "2026 season", "2025 season"]);
  expect(groups[0].cards.map(c => c.artwork.id)).toEqual(["fresh"]);
 });
 it("shows shared artwork in every season using it, counting that season's items and naming the others", () => {
  const crest = art("crest", [use("s1", "a"), use("s2", "b"), use("s2", "c"), use("s2", "c", "back"), use("s3", "d")]);
  const [spring, current, old] = groupGallery([crest], seasons);
  expect(spring.cards[0]).toMatchObject({ itemCount: 1, otherSeasons: ["2026 season", "2025 season"] });
  expect(current.cards[0]).toMatchObject({ itemCount: 2, otherSeasons: ["2027 Spring", "2025 season"] });
  expect(old.cards[0].otherSeasons).toEqual(["2027 Spring", "2026 season"]);
 });
 it("omits the unused group when everything is used and collapses closed seasons", () => {
  const groups = groupGallery([art("a", [use("s1", "x")]), art("b", [use("s3", "y")])], seasons);
  expect(groups.map(g => g.key)).toEqual(["s3", "s1"]);
  expect(groups.map(startsCollapsed)).toEqual([false, true]);
 });
});
