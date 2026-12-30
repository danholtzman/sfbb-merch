"use client";
import { useEffect, useRef, useState } from "react";
import { linePrice, priceRange, sizePrice } from "../../domain/pricing";
import type { StyleView } from "../../domain/types";
import { normalizedName } from "../../domain/schemas";
import type { ShopData } from "./member-data";
import { useBag } from "./BagProvider";
import { formatUsd } from "../../domain/money";
import { checkPersonalization } from "../merch-types/personalization";
import { DEFAULT_SIZE_LABEL, lineNames, lowerLabel } from "../merch-types/options";
import { ImageZoomDialog } from "./ImageZoom";
import { prefetchComposite } from "../artwork/ShirtComposite";
import { sizedUrl } from "../artwork/image-loading";
import { loadArtwork } from "../artwork/artwork-fit";
import { seasonStatusClass } from "../seasons/clock";
import { designOnColor } from "../artwork/swaps";
import { matchingDesign, shopCards, type ShopCard, type Swatch } from "../catalog/groups";
import { ProductPreview, ViewToggle, availableViews, viewLabel, type ProductView } from "./ProductPreview";
export function displayDate(date: string) { return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)); }
export function Shop({ initial }: { initial: ShopData }) {
 const bag = useBag();
 useEffect(() => { if (bag.ready) bag.configure(initial.preview ? initial : bag.state.editing?.catalog ?? initial); }, [initial, bag.ready]); // eslint-disable-line react-hooks/exhaustive-deps
 const data = bag.state.editing ? bag.data ?? bag.state.editing.catalog : bag.data ?? initial;
 // All items first, then one tab per merchandise type. Older saved catalogs carry no type list, so it falls back to the items' own types.
 const types = data.types ?? [...new Map(data.styles.map(s => [s.typeId, { id: s.typeId, name: s.typeName }])).values()];
 const [chosenType, setChosenType] = useState("");
 // Empty means All, which is also where a chosen type that left the lineup falls back to.
 const activeType = types.length > 1 && types.some(t => t.id === chosenType) ? chosenType : "";
 // Under All, items follow the order of the tabs.
 const typeOrder = new Map(types.map((t, i) => [t.id, i]));
 const styles = [...data.styles].sort((a, b) => (typeOrder.get(a.typeId) ?? types.length) - (typeOrder.get(b.typeId) ?? types.length));
 // Grouped items share one card, so the tabs count cards.
 const cards = shopCards(styles, data.groups);
 const tabs = [{ id: "", name: "All", count: cards.length }, ...types.map(t => ({ ...t, count: cards.filter(c => c.styles[0].typeId === t.id).length }))];
 const tabsRef = useRef<HTMLDivElement>(null), lineupRef = useRef<HTMLDivElement>(null);
 function chooseType(id: string) {
  setChosenType(id);
  // When the tabs are pinned, jump back to the top of the lineup so the new type starts in view.
  const bar = tabsRef.current, lineup = lineupRef.current;
  if (bar && lineup && lineup.getBoundingClientRect().top < bar.getBoundingClientRect().bottom) window.scrollTo({ top: window.scrollY + lineup.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - 16 });
 }
 return <section className="member-shop">
  {bag.state.editing && <div className="preview-notice"><strong>Editing order {bag.state.editing.code}</strong><p>Adjust your bag, then check out to save changes to this order.</p><button className="text-button" onClick={() => { bag.dispatch({ type: "CLEAR" }); bag.configure(initial); }}>Discard changes</button></div>}
  {data.preview && <div className="preview-notice"><strong>Preview only — checkout unavailable</strong><p>Try a test bag for this season. Members can order once it is published and its ordering window is open.</p></div>}
  {data.season ? <>
   <div className="section-heading lineup-heading"><h1>{data.season.name}</h1></div>
   <p className="season-line"><span className={data.preview ? "status-badge status-yellow" : seasonStatusClass(data.status)}>{data.preview ? "Season preview" : data.status}</span><span>Through {displayDate(data.season.closesOn)}</span>{data.season.announcement && <span className="season-announcement">{data.season.announcement}</span>}</p>
   {data.styles.some(s => s.supportsArtwork) && <p className="artwork-disclaimer">Pictures are mockups. The size and placement of artwork and logos are approximate and may vary on the finished item.</p>}
   {types.length > 1 && <div className="type-tabs" ref={tabsRef}><div className="type-filter"><span className="type-filter-label" id="type-filter-label">Shop by type</span><div className="type-filter-options" role="tablist" aria-labelledby="type-filter-label">{tabs.map(t => <button key={t.id || "all"} type="button" role="tab" id={`type-tab-${t.id || "all"}`} aria-controls="type-panel" aria-selected={t.id === activeType} className="type-tab" onClick={() => chooseType(t.id)}>{t.name}<span className="type-count" aria-hidden="true">{t.count}</span></button>)}</div></div></div>}
   <div className="product-grid" ref={lineupRef} {...(types.length > 1 ? { id: "type-panel", role: "tabpanel", "aria-labelledby": `type-tab-${activeType || "all"}` } : {})}>{cards.map(card => <Product key={`${data.season!.id}:${card.key}`} card={card} data={data} hidden={!!activeType && card.styles[0].typeId !== activeType} />)}</div>
   {!data.styles.length && <p className="empty-state">No items have been added to this collection.</p>}
  </> : <><h1>Season shop</h1><p>No collection is available yet.</p></>}
 </section>;
}
/** One shop card. On a grouped card, the chosen color decides which item the card shows and adds to the bag. */
function Product({ card, data, hidden = false }: { card: ShopCard<StyleView>; data: ShopData; hidden?: boolean }) {
 const bag = useBag(); const [colorId, setColorId] = useState(card.swatches[0]?.color.id ?? "");
 const swatch = card.swatches.find(s => s.color.id === colorId) ?? card.swatches[0], style = swatch?.style ?? card.styles[0], color = swatch?.color;
 const [designId, setDesignId] = useState(style.designs[0]?.id ?? ""), [notice, setNotice] = useState(""), [sizeId, setSizeId] = useState(""), [personalization, setPersonalization] = useState(""), [quantity, setQuantity] = useState("1"), [chosenView, setView] = useState<ProductView>("front"), [error, setError] = useState(""), [message, setMessage] = useState(""), [zooming, setZooming] = useState(false);
 const design = style.supportsArtwork ? style.designs.find(d => d.id === designId) ?? style.designs[0] : null;
 const range = priceRange(style), variesBySize = range.min !== range.max;
 // "optional", "+$10.00" or both, shown beside the personalization label.
 const extraCost = style.personalization?.priceCents ?? 0, personalizationNote = [style.personalization?.required ? "" : "optional", extraCost > 0 ? `+${formatUsd(extraCost)}` : ""].filter(Boolean).join(", ");
 // Items of a type without sizes or colors have one of each, which members don't choose.
 const sizeChoice = style.sizeLabel === DEFAULT_SIZE_LABEL ? "your size" : lowerLabel(style.sizeLabel);
 // A view the chosen color or design lacks falls back to the front photo.
 const views = availableViews(style, color, design), view = views.includes(chosenView) ? chosenView : "front", revision = data.season?.version ?? 0;
 // Start loading a color or design as soon as the member points at it, so it is usually ready by the click.
 function prefetch(nextColorId: string, nextDesignId: string | null, item = style) {
  if (view === "front-design" || view === "back-design") { const next = designOnColor(item.artworkSwaps, item.designs.find(d => d.id === nextDesignId), nextColorId), asset = view === "front-design" ? next?.frontAssetId : next?.backAssetId; if (asset) void loadArtwork(sizedUrl(`/api/assets/${asset}`, "preview")); return; }
  prefetchComposite(item.id, nextDesignId, nextColorId, view === "back" ? "back" : "front", revision);
 }
 function prefetchDesigns() { if (color) for (const d of style.designs) if (d.id !== design?.id) prefetch(color.id, d.id); }
 /** The design this swatch's item would show: the chosen one, or its closest match on another item. */
 function designFor(item: StyleView) { return item.id === style.id ? design : item.supportsArtwork ? matchingDesign(item, design) ?? item.designs[0] ?? null : null; }
 function prefetchSwatch(next: Swatch<StyleView>) { prefetch(next.color.id, designFor(next.style)?.id ?? null, next.style); }
 /** Another item's color keeps the member's design and size where that item has them, and says what changed where it doesn't. */
 function chooseColor(next: Swatch<StyleView>) {
  setColorId(next.color.id); setNotice("");
  if (next.style.id === style.id) return;
  const nextDesign = designFor(next.style), size = style.sizes.find(s => s.id === sizeId), nextSize = size && next.style.sizes.find(s => normalizedName(s.label) === normalizedName(size.label)), changes: string[] = [];
  if (design && nextDesign && !matchingDesign(next.style, design)) changes.push(`${next.color.name} doesn’t come with ${design.name}, so it shows ${nextDesign.name}.`);
  if (size && style.hasSizes && !nextSize) changes.push(`${next.color.name} doesn’t come in ${size.label}. Select another ${lowerLabel(next.style.sizeLabel)}.`);
  setDesignId(nextDesign?.id ?? ""); setSizeId(nextSize?.id ?? ""); setNotice(changes.join(" ")); setError(""); setMessage("");
 }
 function add() {
  setError(""); setMessage(""); const size = style.hasSizes ? style.sizes.find(s => s.id === sizeId) : style.sizes[0], qty = Number(quantity);
  if (!size) { setError(`Select ${sizeChoice} before adding this item.`); return; }
  if (!/^\d+$/.test(quantity) || !Number.isInteger(qty) || qty < 1 || qty > 2147483647) { setError("Qty must be a positive whole number."); return; }
  if (!color || design === undefined) { setError("This item is currently unavailable."); return; }
  const text = checkPersonalization(style.personalization, style.personalization ? personalization : "");
  if ("error" in text) { setError(text.error); return; }
  try { bag.dispatch({ type: "ADD", line: { key: crypto.randomUUID(), styleId: style.id, designId: design?.id ?? null, colorId: color.id, sizeId: size.id, quantity: qty, unitPriceCents: linePrice(style, size, text.text), styleName: style.name, designName: design?.name ?? "", ...lineNames(style, color, size), colorHex: color.hex, personalization: text.text } }); setPersonalization(""); setMessage(`${qty} added to your bag.`); }
  catch (e) { setError((e as Error).message); }
 }
 return <article className="product" aria-label={style.name} hidden={hidden}>
  <div className="product-image">{color && design !== undefined && <><ProductPreview style={style} color={color} design={design} view={view} revision={revision} /><button type="button" className="zoom-trigger" aria-label={`Zoom in on ${viewLabel(style, color, view)}`} onClick={() => setZooming(true)}><span aria-hidden="true"><svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="7" cy="7" r="5" /><path d="m11 11 4 4M7 5v4M5 7h4" /></svg>Zoom</span></button></>}<ViewToggle views={views} view={view} onView={setView} /></div>
  <span className="product-type">{style.typeName}</span><div className="product-head"><h3>{style.name}</h3><strong>{variesBySize ? `From ${formatUsd(range.min)}` : formatUsd(range.min)}</strong></div><p>{style.description}</p>
  {style.manufacturerUrl && <p><a href={style.manufacturerUrl} target="_blank" rel="noopener noreferrer">View manufacturer details ↗</a></p>}
  {style.hasColors && <div className="color-row" role="group" aria-label="Color">{card.swatches.map(s => <button key={s.color.id} className="swatch" style={{ backgroundColor: s.color.hex }} aria-label={s.color.name} aria-pressed={color?.id === s.color.id} onPointerEnter={() => prefetchSwatch(s)} onFocus={() => prefetchSwatch(s)} onClick={() => chooseColor(s)} />)}<span>{color?.name}</span></div>}
  {style.supportsArtwork && style.designs.length > 1 && <label className="product-design">Design<select value={design?.id ?? ""} onPointerDown={prefetchDesigns} onFocus={prefetchDesigns} onChange={e => { setDesignId(e.target.value); setNotice(""); }}>{style.designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
  {style.personalization && <div className="product-personalization"><label>{style.personalization.label}{personalizationNote && ` (${personalizationNote})`}<input maxLength={style.personalization.maxLength} required={style.personalization.required} aria-describedby={`personalization-help-${style.id}`} placeholder="Example: Alex M." value={personalization} onChange={e => setPersonalization(e.target.value)} /></label><small id={`personalization-help-${style.id}`}>{extraCost > 0 && `Adds ${formatUsd(extraCost)} to each item. `}Up to {style.personalization.maxLength} characters. We add this text to your item.</small></div>}
  {card.styles.length > 1 && <div className="color-notice" role="status">{notice}</div>}
  <div className={`product-controls${style.hasSizes ? "" : " no-size"}`}>{style.hasSizes && <select aria-label={style.sizeLabel} value={sizeId} onChange={e => { setSizeId(e.target.value); setNotice(""); }}><option value="">Select {sizeChoice}</option>{style.sizes.map(s => <option key={s.id} value={s.id}>{variesBySize ? `${s.label} · ${formatUsd(sizePrice(style, s))}` : s.label}</option>)}</select>}<label className="product-quantity">Qty<input type="number" min="1" max="2147483647" step="1" inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value)} /></label><button className="add-button" disabled={!bag.ready || (!data.open && !data.preview)} onClick={add}>Add +</button></div>
  {error && <p className="form-error" role="alert">{error}</p>}<span className="add-message" role="status">{message}</span>
  {zooming && color && design !== undefined && <ImageZoomDialog title={style.name} views={views} view={view} onView={setView} resetKey={`${view}:${color.id}:${design?.id ?? ""}`} onClose={() => setZooming(false)}><ProductPreview style={style} color={color} design={design} view={view} revision={revision} size="full" /></ImageZoomDialog>}
 </article>;
}
