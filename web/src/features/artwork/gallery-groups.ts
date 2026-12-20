import type { ArtworkView, Id } from "../../domain/types";
/** The season fields the gallery needs to group artwork; list them oldest first, as the admin season list does. */
export type GallerySeason = { id: Id; name: string; status: string };
export type GalleryCard = { artwork: ArtworkView; itemCount: number; otherSeasons: string[] };
export type GalleryGroup = { key: string; title: string; status: string | null; cards: GalleryCard[] };
export const UNUSED_GROUP = "unused";
const itemCount = (usage: ArtworkView["usage"]) => new Set(usage.map(u => u.styleId)).size;
/**
 * Groups gallery artwork by the seasons whose items use it in a design, newest season first, after a
 * "Not used yet" group. Artwork used in several seasons appears in each of them; each card counts only
 * that season's items and names the other seasons. Seasons without artwork are left out.
 */
export function groupGallery(items: ArtworkView[], seasons: GallerySeason[]): GalleryGroup[] {
 const order: GallerySeason[] = [...seasons].reverse();
 for (const u of items.flatMap(a => a.usage)) if (!order.some(s => s.id === u.seasonId)) order.push({ id: u.seasonId, name: u.seasonName, status: "" });
 const rank = new Map(order.map((s, i) => [s.id, i]));
 const unused: GalleryGroup = { key: UNUSED_GROUP, title: "Not used yet", status: null, cards: items.filter(a => !a.usage.length).map(artwork => ({ artwork, itemCount: 0, otherSeasons: [] })) };
 const seasonGroups = order.map((season): GalleryGroup => ({ key: season.id, title: season.name, status: season.status || null, cards: items.filter(a => a.usage.some(u => u.seasonId === season.id)).map(artwork => {
  const others = [...new Set(artwork.usage.map(u => u.seasonId))].filter(id => id !== season.id).sort((a, b) => rank.get(a)! - rank.get(b)!);
  return { artwork, itemCount: itemCount(artwork.usage.filter(u => u.seasonId === season.id)), otherSeasons: others.map(id => order[rank.get(id)!].name) };
 }) })).filter(g => g.cards.length);
 return [...(unused.cards.length ? [unused] : []), ...seasonGroups];
}
/** Closed and archived seasons start collapsed so current work stays at the top. */
export const startsCollapsed = (group: GalleryGroup) => group.status === "Closed" || group.status === "Archived";
