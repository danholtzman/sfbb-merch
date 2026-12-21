"use client";
import { useState } from "react";
import { seasonStatusClass } from "../seasons/clock";
import type { CatalogStyle } from "./service";

/** The season fields the Seasons section needs, oldest first as the admin season list gives them. */
export type SeasonChoice = { id: string; name: string; status: string };

/** Add merchandise: offer the new item every season instead of only in this one. */
export function EverySeasonOption({ checked, seasonName, onChange }: { checked: boolean; seasonName: string; onChange: (checked: boolean) => void }) {
 return <section className="form-section every-season-settings"><h3>Seasons</h3>
  <label className={`checkbox-label every-season-option${checked ? " checked" : ""}`}><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /><span><strong>Offer every season</strong><small>{checked ? `It shows in ${seasonName}, in every draft season, and in each new season you create. You can skip it in a season later under Manage merchandise.` : `Off: it belongs to ${seasonName} only. Turn this on for things like a water bottle that you sell every season.`}</small></span></label>
 </section>;
}

/**
 * Manage merchandise › Seasons. "Offer every season" moves the item out of its season so
 * every season offers it; each season's checkbox offers it there or skips it.
 */
export function StyleSeasons({ style, seasonId, seasons, onEverySeason, onOffered }: { style: CatalogStyle; seasonId: string; seasons: SeasonChoice[]; onEverySeason: (on: boolean) => Promise<void>; onOffered: (seasonId: string, offered: boolean) => Promise<void> }) {
 const [confirmOff, setConfirmOff] = useState(false);
 const here = seasons.find(s => s.id === seasonId)?.name ?? "this season";
 const others = seasons.filter(s => s.id !== seasonId && style.offeredSeasonIds.includes(s.id)).map(s => s.name);
 return <section className="form-section every-season-settings"><h3>Seasons</h3>
  {confirmOff ? <div className="inline-confirm"><h4>Offer {style.name} in {here} only?</h4>
   <p>{style.name} stays in {here}{others.length ? ` and leaves ${others.join(", ")}` : ""}. New seasons won’t get it. You can’t do this while another season has orders for it; uncheck seasons to skip them instead.</p>
   <div className="dialog-actions"><button type="button" className="danger" onClick={() => { setConfirmOff(false); void onEverySeason(false); }}>{here} only</button><button type="button" className="secondary" onClick={() => setConfirmOff(false)}>Keep every season</button></div></div>
   : <label className={`checkbox-label every-season-option${style.everySeason ? " checked" : ""}`}><input type="checkbox" checked={style.everySeason} onChange={e => { if (e.target.checked) void onEverySeason(true); else setConfirmOff(true); }} /><span><strong>Offer every season</strong><small>{style.everySeason ? "New seasons offer it automatically. Changes here (price, photos, colors) apply in every season. Past orders keep what members ordered." : `Off: ${style.name} belongs to ${here} only. Turn this on to offer it in every season, such as a water bottle.`}</small></span></label>}
  {style.everySeason && <>
   <p className="field-help">Uncheck a season to skip {style.name} there. Members don’t see it in a skipped season’s shop; orders already placed stay as they are.</p>
   <ul className="season-offers" aria-label={`Seasons that offer ${style.name}`}>{[...seasons].reverse().map(s => {
    const offered = style.offeredSeasonIds.includes(s.id);
    return <li key={s.id} className={s.id === seasonId ? "here" : undefined}><label className="checkbox-label"><input type="checkbox" checked={offered} onChange={e => void onOffered(s.id, e.target.checked)} /><strong>{s.name}</strong></label><span className={seasonStatusClass(s.status)}>{s.status}</span><span className="season-offer-note">{s.id === seasonId ? "This season" : offered ? "" : "Skipped"}</span></li>;
   })}</ul>
  </>}
 </section>;
}
