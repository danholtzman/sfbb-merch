import { bandDate } from "../../domain/clock";
import type { SeasonView } from "../../domain/types";
export function isOrderingOpen(season: SeasonView, now: Date): boolean {
  const today = bandDate(now);
  return season.lifecycle === "PUBLISHED" && season.opensOn <= today && today <= season.closesOn;
}
export function seasonStatus(season: SeasonView, now: Date): string {
  if (season.lifecycle === "DRAFT") return "Draft";
  if (season.lifecycle === "ARCHIVED") return "Archived";
  if (isOrderingOpen(season, now)) return "Orders open";
  return bandDate(now) < season.opensOn ? "Scheduled" : "Closed";
}
/** Badge color for a season status: green while orders are open, yellow before they open, red once closed or archived. */
export function seasonStatusClass(status: string): string {
  if (status === "Orders open") return "status-badge status-green";
  if (status === "Closed" || status === "Archived") return "status-badge status-red";
  return "status-badge status-yellow";
}
/** The season the dashboard shows first: the first one open for orders, else the one with the latest time window (latest opening date, then latest closing date, then the earliest created). */
export function preferredSeason(seasons: SeasonView[], now: Date): SeasonView | undefined {
  return seasons.find(s => isOrderingOpen(s, now)) ?? seasons.reduce<SeasonView | undefined>((best, s) => !best || s.opensOn > best.opensOn || (s.opensOn === best.opensOn && s.closesOn > best.closesOn) ? s : best, undefined);
}
/** The season members see in the shop: the published season open for orders, else the published season that opens latest. Matches the member shop's own choice. */
export function liveSeason<T extends SeasonView>(seasons: T[], now: Date): T | undefined {
  const published = seasons.filter(s => s.lifecycle === "PUBLISHED").sort((a, b) => b.opensOn.localeCompare(a.opensOn) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return published.find(s => isOrderingOpen(s, now)) ?? published[0];
}
