"use client";
import { useState } from "react";
import type { ArtworkView } from "../../domain/types";
import { ArtworkPicker } from "../artwork/ArtworkPicker";
export type DesignDraft = { key: string; id?: string; name: string; frontArtworkId: string | null; backArtworkId: string | null; frontAssetId?: string | null; backAssetId?: string | null };
/**
 * The designs an item offers. Each design has a name and front/back artwork
 * picked from the gallery. Members choose a design only when there are several.
 */
export function DesignRows({ rows, gallery, disabled = false, lockedIds = [], itemName, seasonId, title, otherCount = 0, onChange, onRename, onAdd, onRemove, onUpload }: {
 /** title: a heading other than "Designs", which also drops the general help. otherCount: the item's other designs, such as season designs. */
 title?: string; otherCount?: number;
 rows: DesignDraft[]; gallery: ArtworkView[] | null; disabled?: boolean; lockedIds?: string[]; itemName?: string; seasonId?: string;
 onChange: (row: DesignDraft, patch: Partial<DesignDraft>) => Promise<void> | void;
 /** Called when a name edit is finished; defaults to onChange. */
 onRename?: (row: DesignDraft, name: string) => Promise<void> | void;
 /** Leave out to hide "+ Add design". */ onAdd?: () => Promise<void> | void; onRemove: (row: DesignDraft) => Promise<void> | void;
 onUpload: (file: File) => Promise<ArtworkView>;
}) {
 return <section className="form-section design-rows"><h3>{title ?? "Designs"}</h3>
  {title ? <p className="field-help">Front artwork is needed before the season is published.</p> : <p className="field-help">Members choose a design when there is more than one. Front artwork is needed before the season is published; back artwork is optional. Choose artwork from the gallery or upload new artwork there.</p>}
  {rows.map((row, index) => <fieldset className="design-row" key={row.key} aria-label={`Design ${index + 1}`}>
   <div className="design-row-heading">
    <NameField row={row} disabled={disabled} onCommit={name => (onRename ?? ((r, n) => onChange(r, { name: n })))(row, name)} />
    {rows.length + otherCount > 1 && <button type="button" className="text-button" disabled={disabled || (!!row.id && lockedIds.includes(row.id))} title={row.id && lockedIds.includes(row.id) ? "Used by an order" : undefined} onClick={() => void onRemove(row)}>Remove design</button>}
   </div>
   {row.id && lockedIds.includes(row.id) && rows.length + otherCount > 1 && <p className="field-help">This design is used by an order, so it can’t be removed.</p>}
   <div className="artwork-slots">
    <ArtworkPicker label="Front artwork" value={row.frontArtworkId} assetId={row.frontAssetId} gallery={gallery} disabled={disabled} seasonId={seasonId} context={[itemName, row.name].filter(Boolean).join(" · ")} onChange={id => onChange(row, { frontArtworkId: id })} onUpload={onUpload} />
    <ArtworkPicker label="Back artwork" optional value={row.backArtworkId} assetId={row.backAssetId} gallery={gallery} disabled={disabled} seasonId={seasonId} context={[itemName, row.name].filter(Boolean).join(" · ")} onChange={id => onChange(row, { backArtworkId: id })} onUpload={onUpload} />
   </div>
  </fieldset>)}
  {onAdd && <button type="button" className="text-button add-design" disabled={disabled || rows.length + otherCount >= 100} onClick={() => void onAdd()}>+ Add design</button>}
 </section>;
}
function NameField({ row, disabled, onCommit }: { row: DesignDraft; disabled: boolean; onCommit: (name: string) => Promise<void> | void }) {
 const [name, setName] = useState(row.name);
 const [synced, setSynced] = useState(row.name);
 if (row.name !== synced) { setSynced(row.name); setName(row.name); }
 return <label>Design name<input required maxLength={60} value={name} disabled={disabled} onChange={e => setName(e.target.value)} onBlur={() => { if (name.trim() && name !== row.name) void onCommit(name); }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} /></label>;
}
/** A name not yet used by the item's designs, like "Design 2". */
export function nextDesignName(rows: DesignDraft[]) {
 const taken = new Set(rows.map(r => r.name.trim().toLowerCase()));
 for (let n = rows.length + 1; ; n++) if (!taken.has(`design ${n}`)) return `Design ${n}`;
}
