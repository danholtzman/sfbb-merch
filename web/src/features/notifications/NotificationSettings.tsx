"use client";
import { useEffect, useState, type FormEvent } from "react";
import { catalogRequest } from "../catalog/api";
import { ErrorMessage, type SeasonError } from "../seasons/SeasonDialog";
import { MAX_NOTIFICATION_RECIPIENTS, NOTIFICATION_EVENTS, type NotificationRecipientView, type NotificationSettingsView } from "./events";
type Row = NotificationRecipientView & { key: number };
let nextKey = 0;
const row = (r: Partial<NotificationRecipientView> = {}): Row => ({ key: nextKey++, email: "", newOrders: true, orderEdited: false, orderCancelled: false, ...r });
const same = (a: NotificationRecipientView[], b: NotificationRecipientView[]) => JSON.stringify(a) === JSON.stringify(b);
const strip = (rows: Row[]): NotificationRecipientView[] => rows.map(({ email, newOrders, orderEdited, orderCancelled }) => ({ email: email.trim(), newOrders, orderEdited, orderCancelled }));
export function NotificationSettings({ csrfToken }: { csrfToken: string }) {
 const [saved, setSaved] = useState<NotificationSettingsView | null>(null), [rows, setRows] = useState<Row[]>([]);
 const [busy, setBusy] = useState(false), [error, setError] = useState<SeasonError | null>(null), [message, setMessage] = useState("");
 function load(settings: NotificationSettingsView) { setSaved(settings); setRows(settings.recipients.map(r => row(r))); }
 useEffect(() => { let active = true; catalogRequest<NotificationSettingsView>(csrfToken, "/api/admin/notifications").then(s => { if (active) load(s); }).catch(e => { if (active) setError(e); }); return () => { active = false; }; }, [csrfToken]);
 const update = (key: number, change: Partial<NotificationRecipientView>) => { setMessage(""); setRows(current => current.map(r => r.key === key ? { ...r, ...change } : r)); };
 const remove = (key: number) => { setMessage(""); setRows(current => current.filter(r => r.key !== key)); };
 // Empty rows are dropped on save so an unused "Add email" doesn't block saving.
 const pending = strip(rows).filter(r => r.email), dirty = saved ? !same(pending, saved.recipients) : false;
 function save(event: FormEvent) {
  event.preventDefault(); setBusy(true); setError(null); setMessage("");
  catalogRequest<NotificationSettingsView>(csrfToken, "/api/admin/notifications", "PUT", { recipients: pending })
   .then(s => { load(s); setMessage("Saved notification emails"); }).catch(e => setError(e)).finally(() => setBusy(false));
 }
 return <section className="notification-settings" aria-busy={!saved}>
  <div className="table-toolbar"><h2>Order notification emails</h2></div>
  <p className="field-help">Choose who gets an email when members order, change or cancel in the shop. Each change sends one email, addressed to the first checked address with the rest copied. Changes you make in the admin panel don’t send email.</p>
  {saved && !saved.emailConfigured && <p className="form-error" role="alert">Email sending isn’t set up on the server yet, so nothing will be sent. Set RESEND_API_KEY and RESEND_FROM_EMAIL, then restart the app.</p>}
  {saved ? <form onSubmit={save}>
   <div className="orders-table-wrap"><table className="orders-table notification-table"><thead><tr><th>EMAIL ADDRESS</th>{NOTIFICATION_EVENTS.map(e => <th key={e.key} title={e.help}>{e.label.toUpperCase()}</th>)}<th><span className="visually-hidden">Remove</span></th></tr></thead>
    <tbody>{rows.map((r, i) => <tr key={r.key}>
     <td><input type="email" required maxLength={254} autoComplete="off" aria-label={`Email address ${i + 1}`} placeholder="name@example.com" value={r.email} onChange={e => update(r.key, { email: e.target.value })} /></td>
     {NOTIFICATION_EVENTS.map(e => <td key={e.key}><label className="notification-check"><input type="checkbox" checked={r[e.key]} onChange={c => update(r.key, { [e.key]: c.target.checked })} /><span className="visually-hidden">{e.label} for {r.email || `email address ${i + 1}`}</span></label></td>)}
     <td><button type="button" className="text-button" aria-label={`Remove ${r.email || `email address ${i + 1}`}`} onClick={() => remove(r.key)}>Remove</button></td>
    </tr>)}{!rows.length && <tr><td colSpan={NOTIFICATION_EVENTS.length + 2}>No one gets order emails yet. Add an email address to start.</td></tr>}</tbody></table></div>
   <ErrorMessage error={error} />{message && <p role="status" className="saved-message">{message}</p>}
   <div className="dialog-actions"><button type="button" className="secondary" disabled={busy || rows.length >= MAX_NOTIFICATION_RECIPIENTS} onClick={() => { setMessage(""); setRows(current => [...current, row()]); }}>+ Add email</button><button type="submit" className="primary" disabled={busy || !dirty}>{busy ? "Saving…" : "Save"}</button></div>
  </form> : error ? <ErrorMessage error={error} /> : <p>Loading notification settings…</p>}
 </section>;
}
