import { notFound } from "next/navigation";
import { Header } from "../../../components/Header";
import { requirePageSession } from "../../../server/context";
import { createMemberData } from "../../../features/orders/member-data";
import { Shop } from "../../../features/orders/Shop";
import { idSchema } from "../../../domain/schemas";
import { createSeasonService } from "../../../features/seasons/service";
import { liveSeason } from "../../../features/seasons/clock";
import { AdminShopBar } from "../../../features/orders/AdminShopBar";
export const dynamic = "force-dynamic";
export default async function ShopPage({ searchParams }: { searchParams: Promise<{ previewSeasonId?: string | string[] }> }) {
 const session = await requirePageSession(); const { previewSeasonId } = await searchParams;
 if (previewSeasonId !== undefined && (session.actor.role !== "admin" || !idSchema.safeParse(previewSeasonId).success)) notFound();
 const now = new Date();
 const data = await createMemberData().shop({ actor: session.actor, now }, previewSeasonId as string | undefined).catch(error => { if (error.status === 404) notFound(); throw error; });
 // Admins get a bar to switch between the live shop and a preview of any season.
 const seasons = session.actor.role === "admin" ? await createSeasonService().listSeasons({ actor: session.actor, now }) : null;
 return <><Header role={session.actor.role} csrfToken={session.csrfToken} active="shop" />{seasons && <AdminShopBar seasons={seasons.map(s => ({ id: s.id, name: s.name, status: s.status }))} shownId={data.season?.id ?? ""} liveId={liveSeason(seasons, now)?.id ?? ""} />}<main className="app-content member-content"><Shop initial={data} /></main></>;
}
