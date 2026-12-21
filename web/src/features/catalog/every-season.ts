import type { DbTransaction } from "../../server/db";

/**
 * Every-season merchandise: an item with no season (seasonId null) is offered every season.
 * Its StyleSeason rows list the seasons that offer it; a season without a row skips it.
 */

/** Items a season offers to members: its own, and every-season items it doesn't skip. */
export const offeredIn = (seasonId: string) => ({ OR: [{ seasonId }, { seasonId: null, offeredSeasons: { some: { seasonId } } }] });
/** Items a season's admins see: its own, and every every-season item, skipped or not. */
export const listedIn = (seasonId: string) => ({ OR: [{ seasonId }, { seasonId: null }] });
/** A season's own items come first, then every-season items, each in their saved order. */
export function seasonItemsFirst<T extends { seasonId: string | null; position: number; id: string }>(styles: T[]): T[] {
 return [...styles].sort((a, b) => Number(a.seasonId === null) - Number(b.seasonId === null) || a.position - b.position || a.id.localeCompare(b.id));
}
/** The seasons that offer an item: its own season, or each season that offers an every-season item. */
export async function seasonsOfStyle(tx: DbTransaction, styleId: string): Promise<string[]> {
 const style = await tx.merchandiseStyle.findUnique({ where: { id: styleId }, select: { seasonId: true, offeredSeasons: { select: { seasonId: true } } } });
 if (!style) return [];
 return style.seasonId ? [style.seasonId] : style.offeredSeasons.map(s => s.seasonId);
}
/** Seasons a new every-season item starts in: the one being viewed and every draft season. */
export async function startingSeasons(tx: DbTransaction, seasonId: string): Promise<string[]> {
 const drafts = await tx.season.findMany({ where: { lifecycle: "DRAFT" }, select: { id: true } });
 return [...new Set([seasonId, ...drafts.map(s => s.id)])];
}
/** Bumps each season's version, so open bags there are checked again. */
export async function bumpSeasons(tx: DbTransaction, seasonIds: Iterable<string>) {
 for (const id of new Set(seasonIds)) await tx.season.update({ where: { id }, data: { version: { increment: 1 } } });
}
