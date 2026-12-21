"use client";
import { useState } from "react";
import { AdminOrders } from "../orders/AdminOrders";
import { StyleList } from "../catalog/StyleList";
import { ArtworkGallery } from "../artwork/ArtworkGallery";
import { NotificationSettings } from "../notifications/NotificationSettings";
import { SeasonList, seasonDates } from "./SeasonList";
import { SeasonDialog, ErrorMessage, type SeasonError } from "./SeasonDialog";
import { liveSeason, preferredSeason, seasonStatusClass } from "./clock";
import type { SeasonSummary } from "./service";
import type { CreateSeasonInput, SeasonSettingsInput } from "./validation";
function clearSeasonWork() {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try { window[name].removeItem("sfbb:cart"); window[name].removeItem("sfbb:editing-order"); } catch { /* Storage may be disabled. */ }
  }
  window.dispatchEvent(new Event("sfbb:season-change"));
}
export type AdminTab = "orders" | "merchandise" | "seasons" | "artwork" | "notifications";
// Orders and Merchandise belong to the selected season; the rest apply across every season.
const SEASON_TABS = ["orders", "merchandise"] as const;
const SITE_TABS = ["seasons", "artwork", "notifications"] as const;
const TAB_LABELS: Record<AdminTab, string> = { orders: "Orders", merchandise: "Merchandise", seasons: "Seasons", artwork: "Artwork", notifications: "Notifications" };
/** previewHref opens the shop for a season: the live shop for the season members see, otherwise an admin preview. */
export function previewHref(season: SeasonSummary, seasons: SeasonSummary[], now: Date) { return liveSeason(seasons, now)?.id === season.id ? "/shop" : `/shop?previewSeasonId=${season.id}`; }
export function AdminSeasons({ initial, csrfToken, today, now, initialSeasonId, initialTab }: { initial: SeasonSummary[]; csrfToken: string; today: string; now: string; initialSeasonId?: string; initialTab?: AdminTab }) {
  const [seasons, setSeasons] = useState(initial);
  const [selectedId, setSelectedId] = useState(initial.find(s => s.id === initialSeasonId)?.id ?? preferredSeason(initial, new Date(now))?.id ?? "");
  const [tab, setTab] = useState<AdminTab>(initialTab ?? "orders");
  const [dialog, setDialog] = useState<{ season: SeasonSummary | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SeasonError | null>(null);
  const selected = seasons.find(s => s.id === selectedId);
  async function request<T>(url: string, method = "GET", input?: unknown): Promise<T> {
    let response: Response;
    try { response = await fetch(url, { method, cache: "no-store", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken }, ...(input ? { body: JSON.stringify(input) } : {}) }); }
    catch { throw { message: "Unable to reach the site. Please try again." }; }
    const payload = await response.json();
    if (!response.ok) throw payload.error;
    return payload.data as T;
  }
  async function refresh() { const list = await request<SeasonSummary[]>("/api/admin/seasons"); setSeasons(list); return list; }
  function select(id: string) { if (id !== selectedId) { clearSeasonWork(); setSelectedId(id); } }
  async function save(input: CreateSeasonInput | SeasonSettingsInput) {
    const editing = dialog?.season;
    const saved = await request<SeasonSummary>(editing ? `/api/admin/seasons/${editing.id}` : "/api/admin/seasons", editing ? "PATCH" : "POST", editing ? { ...input, expectedVersion: editing.version } : input);
    await refresh(); select(saved.id); setDialog(null); setError(null);
    if (!editing) setTab("merchandise");
  }
  async function remove(force?: { confirmName: string }) {
    const season = dialog!.season!;
    const result = await request<{ selectedSeasonId: string }>(`/api/admin/seasons/${season.id}`, "DELETE", { expectedVersion: season.version, ...(force ? { force: true, confirmName: force.confirmName } : {}) });
    await refresh(); clearSeasonWork(); setSelectedId(result.selectedSeasonId); setDialog(null); setTab("seasons"); setError(null);
  }
  async function publish(season: SeasonSummary) {
    setBusy(true); setError(null);
    try { await request(`/api/admin/seasons/${season.id}/publish`, "POST", { expectedVersion: season.version }); await refresh(); }
    catch (e) { setError(e as SeasonError); } finally { setBusy(false); }
  }
  const seasonTab = tab === "orders" || tab === "merchandise";
  const navButton = (t: AdminTab) => <button key={t} type="button" role="tab" id={`tab-${t}`} aria-controls={`panel-${t}`} aria-selected={tab === t} onClick={() => { setTab(t); setError(null); }}>{TAB_LABELS[t]}</button>;
  return <section className="admin-dashboard"><h1>Merchandise admin</h1>
    <div className="admin-layout">
      <nav className="admin-nav" aria-label="Administration">
        <div className="admin-nav-group">
          <span className="admin-nav-label" id="admin-nav-season">This season</span>
          {selected ? <div className="season-context" data-testid="season-context"><select aria-label="Switch season" value={selectedId} onChange={e => select(e.target.value)}>{seasons.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select><div className="season-context-meta"><span className={seasonStatusClass(selected.status)}>{selected.status}</span><small>{seasonDates(selected)}</small></div><a className="secondary season-context-preview" href={previewHref(selected, seasons, new Date(now))}>Preview shop ↗</a></div> : <p className="season-context-empty">No seasons yet. Create one under Seasons.</p>}
          <div role="tablist" aria-labelledby="admin-nav-season" className="admin-tabs">{SEASON_TABS.map(navButton)}</div>
        </div>
        <div className="admin-nav-group">
          <span className="admin-nav-label" id="admin-nav-all">All seasons</span>
          <div role="tablist" aria-labelledby="admin-nav-all" className="admin-tabs">{SITE_TABS.map(navButton)}</div>
        </div>
      </nav>
      <div className="admin-main">
        {seasonTab && selected && <div className="admin-main-heading"><h2>{TAB_LABELS[tab]}</h2><p>{selected.name} · {seasonDates(selected)}</p>{tab === "merchandise" && <a className="secondary admin-heading-preview" href={previewHref(selected, seasons, new Date(now))}>Preview shop ↗</a>}</div>}
        <ErrorMessage error={error} />
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "notifications" ? <NotificationSettings csrfToken={csrfToken} /> : tab === "artwork" ? <ArtworkGallery csrfToken={csrfToken} seasons={seasons} /> : tab === "seasons" ? <SeasonList seasons={seasons} onNew={() => setDialog({ season: null })} onManage={season => { select(season.id); setDialog({ season }); }} onPublish={s => void publish(s)} busy={busy} /> : tab === "merchandise" && selected ? <StyleList key={selected.id} seasonId={selected.id} seasons={seasons} csrfToken={csrfToken} onCatalogChanged={refresh} /> : <AdminOrders key={selected?.id ?? "empty"} season={selected!} csrfToken={csrfToken} onOrdersChanged={refresh} />}
        </div>
      </div>
    </div>
    {dialog && <SeasonDialog key={dialog.season?.id ?? "new"} season={dialog.season} seasons={seasons} today={today} onClose={() => setDialog(null)} onSubmit={save} onDelete={remove} />}
  </section>;
}
