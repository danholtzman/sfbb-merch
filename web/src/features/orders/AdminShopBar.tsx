"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export type ShopBarSeason = { id: string; name: string; status: string };

/** Admins see this bar above the shop. It switches the shop between the live season and a preview of any other season. Members never see it. */
export function AdminShopBar({ seasons, shownId, liveId }: { seasons: ShopBarSeason[]; shownId: string; liveId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const live = seasons.find(s => s.id === liveId);
  function show(id: string) {
    startTransition(() => router.push(id === liveId ? "/shop" : `/shop?previewSeasonId=${encodeURIComponent(id)}`));
  }
  return <div className="admin-shop-bar" data-testid="admin-shop-bar">
    <div className="admin-shop-bar-inner">
      <span className="admin-shop-bar-label">Admin view</span>
      <label className="admin-shop-bar-picker">Showing
        <select aria-label="Show the shop for" value={shownId} disabled={pending} onChange={e => show(e.target.value)}>
          {!shownId && <option value="">No season</option>}
          {seasons.map(s => <option key={s.id} value={s.id}>{s.name} · {s.id === liveId ? "Live" : s.status}</option>)}
        </select>
      </label>
      <span className="admin-shop-bar-live">{live ? (live.id === shownId ? "This is what members see." : `Members see ${live.name}.`) : "Members don’t see a season yet."}</span>
      {shownId && <Link className="admin-shop-bar-edit" href={`/admin?seasonId=${encodeURIComponent(shownId)}&tab=merchandise`}>Edit merchandise →</Link>}
    </div>
  </div>;
}
