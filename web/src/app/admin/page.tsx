import { Header } from "../../components/Header";
import { requirePageSession } from "../../server/context";
import { db, initializeDatabase } from "../../server/db";
import { bandDate } from "../../domain/clock";
import { createSeasonService } from "../../features/seasons/service";
import { AdminSeasons, type AdminTab } from "../../features/seasons/AdminSeasons";
import { BagProvider } from "../../features/orders/BagProvider";
export const dynamic = "force-dynamic";
const TABS: AdminTab[] = ["orders", "merchandise", "seasons", "artwork", "notifications"];
export default async function AdminPage({ searchParams }: { searchParams: Promise<{ seasonId?: string | string[]; tab?: string | string[] }> }) {
  const session = await requirePageSession("admin");
  const now = new Date();
  await initializeDatabase(db, now);
  const seasons = await createSeasonService().listSeasons({ actor: session.actor, now });
  // The shop's admin bar links here to edit the season being shown.
  const { seasonId, tab } = await searchParams;
  const initialTab = TABS.find(t => t === tab);
  return <BagProvider sessionId={session.actor.sessionId} csrfToken={session.csrfToken}><Header role={session.actor.role} csrfToken={session.csrfToken} active="admin" /><main className="app-content admin-content">
    <AdminSeasons initial={seasons} csrfToken={session.csrfToken} today={bandDate(now)} now={now.toISOString()} initialSeasonId={typeof seasonId === "string" ? seasonId : undefined} initialTab={initialTab} />
  </main></BagProvider>;
}
