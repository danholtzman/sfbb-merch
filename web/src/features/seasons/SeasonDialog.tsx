"use client";
import { useState, type FormEvent } from "react";
import { Modal } from "../../components/Modal";
import type { SeasonSummary } from "./service";
import type { CreateSeasonInput, SeasonSettingsInput } from "./validation";
export type SeasonError = { message: string; code?: string; fields?: Record<string, string> };
export function ErrorMessage({ error }: { error: SeasonError | null }) {
  return error ? <div role="alert" className="form-error"><p>{error.message}</p>{error.fields && <ul>{Object.entries(error.fields).map(([key, value]) => <li key={key}>{value}</li>)}</ul>}</div> : null;
}
export function SeasonDialog({ season, seasons, today, onClose, onSubmit, onDelete }: {
  season: SeasonSummary | null; seasons: SeasonSummary[]; today: string; onClose: () => void;
  onSubmit: (input: CreateSeasonInput | SeasonSettingsInput) => Promise<void>; onDelete: (force?: { confirmName: string }) => Promise<void>;
}) {
  const [values, setValues] = useState<SeasonSettingsInput>({ name: season?.name ?? "", opensOn: season?.opensOn ?? today, closesOn: season?.closesOn ?? today, announcement: season?.announcement ?? "" });
  const [copyFromSeasonId, setCopyFromSeasonId] = useState("");
  const [reuseArtwork, setReuseArtwork] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false), [confirmName, setConfirmName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SeasonError | null>(null);
  async function run(work: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await work(); } catch (e) { setError(e as SeasonError); } finally { setBusy(false); }
  }
  function submit(event: FormEvent) { event.preventDefault(); void run(() => onSubmit(season ? values : { ...values, copyFromSeasonId: copyFromSeasonId || null, reuseArtwork: !!copyFromSeasonId && reuseArtwork })); }
  const orders = season?.orderCount ?? 0, open = season?.openOrderCount ?? 0, force = orders > 0;
  const keep = () => { setConfirmDelete(false); setConfirmName(""); setError(null); };
  return <Modal title={confirmDelete ? `${force ? "Force delete" : "Delete"} ${season!.name}?` : season ? `Manage ${season.name}` : "Create a new season"} onClose={onClose} busy={busy}>
    {confirmDelete && !force ? <><p>Delete “{season!.name}” and its merchandise, designs, and placements? Artwork stays in the gallery. This cannot be undone. At least one season must remain.</p>
      <ErrorMessage error={error} /><div className="dialog-actions"><button type="button" className="danger" disabled={busy} onClick={() => void run(() => onDelete())}>Yes, delete season</button><button type="button" className="secondary" disabled={busy} onClick={keep}>Keep season</button></div></> :
    confirmDelete ? <>{open > 0 ? <p className="form-error" role="alert">“{season!.name}” has {open} order{open === 1 ? "" : "s"} that {open === 1 ? "is" : "are"} not complete or cancelled. Mark {open === 1 ? "it" : "them"} complete or cancel {open === 1 ? "it" : "them"} on the Orders tab before you force delete this season.</p> : <>
      <p>“{season!.name}” has <strong>{orders} order{orders === 1 ? "" : "s"}</strong>, all complete or cancelled. Force delete permanently removes the season, every one of its orders, and its merchandise, designs, and placements. Artwork stays in the gallery.</p>
      <p><strong>This cannot be undone.</strong> Only a backup can bring the orders back. Download any CSV exports you need first.</p>
      <label>Type the season name to confirm<input autoFocus autoComplete="off" value={confirmName} placeholder={season!.name} onChange={e => setConfirmName(e.target.value)} /></label></>}
      <ErrorMessage error={error} /><div className="dialog-actions"><button type="button" className="danger" disabled={busy || open > 0 || confirmName.trim() !== season!.name} onClick={() => void run(() => onDelete({ confirmName: confirmName.trim() }))}>{busy ? "Deleting…" : `Force delete season and ${orders} order${orders === 1 ? "" : "s"}`}</button><button type="button" className="secondary" disabled={busy} onClick={keep}>Keep season</button></div></> :
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>Season name<input autoFocus required maxLength={80} value={values.name} onChange={e => setValues({ ...values, name: e.target.value })} /></label>
          <div className="form-row"><label>Opens on<input type="date" required value={values.opensOn} onChange={e => setValues({ ...values, opensOn: e.target.value })} /></label>
            <label>Closes on<input type="date" required min={values.opensOn} value={values.closesOn} onChange={e => setValues({ ...values, closesOn: e.target.value })} /></label></div>
          <p className="field-help">Dates are inclusive and use San Francisco time.</p>
          <label>Member announcement<textarea rows={3} maxLength={2000} value={values.announcement} onChange={e => setValues({ ...values, announcement: e.target.value })} /></label>
          {!season && <><label>Starting merchandise<select value={copyFromSeasonId} onChange={e => { setCopyFromSeasonId(e.target.value); setReuseArtwork(false); }}><option value="">Start with no merchandise</option>{seasons.map(s => <option key={s.id} value={s.id}>Copy from {s.name}</option>)}</select></label>
            <label className="checkbox-label"><input type="checkbox" disabled={!copyFromSeasonId} checked={reuseArtwork} onChange={e => setReuseArtwork(e.target.checked)} />Also copy each design’s artwork and placements</label>
            <p className="field-help">Copies merchandise with its types, personalization, colors, sizes, prices, and blank photos. Designs are copied by name; their artwork and placements carry over only if you check the box, otherwise you choose artwork from the gallery. Orders are never copied. The new season starts as a draft.</p></>}
        </fieldset>
        <ErrorMessage error={error} />
        <div className="dialog-actions"><button className="primary" disabled={busy} type="submit">{busy ? "Saving…" : season ? "Save season" : "Create season"}</button><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button>
          {season && <button type="button" className="danger delete-season" disabled={busy} onClick={() => { setConfirmDelete(true); setError(null); }}>{season.orderCount ? "Force delete season" : "Delete season"}</button>}</div>
      </form>}
  </Modal>;
}
