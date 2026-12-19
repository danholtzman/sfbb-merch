import type { OrderView, OrderLineView, SeasonView } from "../../domain/types";
import { cartTotal } from "../orders/cart";
export type Report = "billing" | "member-delivery" | "product-delivery" | "manufacturer-order";
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const sortedOrders = (orders: OrderView[]) => orders.filter(o => !o.cancelled).sort((a,b) => compare(a.fullName, b.fullName) || compare(a.code,b.code) || compare(a.id,b.id));
export function decimalCents(cents: bigint): string { return `${cents/100n}.${(cents%100n).toString().padStart(2,"0")}`; }
export function moneyLabel(cents: bigint): string { return `$${(cents/100n).toLocaleString("en-US")}.${(cents%100n).toString().padStart(2,"0")}`; }
export function dashboardMetrics(orders: OrderView[]) {
 const active = orders.filter(o => !o.cancelled);
 return { activeOrders: active.length, itemsToFulfill: active.filter(o => o.progress === "OPEN").reduce((sum,o) => sum+o.lines.reduce((q,l) => q+BigInt(l.quantity),0n),0n), amountOwedCents: active.filter(o => o.progress !== "COMPLETE").reduce((sum,o) => sum+BigInt(cartTotal(o.lines)),0n) };
}
// Names are the only collected customer identifier. Match exact names only;
// never merge different spellings using fuzzy/case-insensitive matching.
function customers(orders: OrderView[]) {
 const result = new Map<string,OrderView[]>();
 for (const order of sortedOrders(orders)) { const existing=result.get(order.fullName) ?? []; existing.push(order); result.set(order.fullName,existing); }
 return result;
}
export function billingRows(orders: OrderView[]): string[][] {
 const rows: string[][] = [["Full name","Order code","Total items","Amount Owed","Paid?","Comment"]];
 let totalQuantity=0n, totalOwed=0n;
 for (const order of sortedOrders(orders)) {
  const quantity=order.lines.reduce((sum,line)=>sum+BigInt(line.quantity),0n);
  const owed=order.progress==="COMPLETE" ? 0n : BigInt(cartTotal(order.lines));
  rows.push([order.fullName,order.code,quantity.toString(),decimalCents(owed),"",order.note]);totalQuantity+=quantity;totalOwed+=owed;
 }
 if (rows.length>1) rows.push([],["Totals","",totalQuantity.toString(),decimalCents(totalOwed),"",""]);
 return rows;
}
// Stable IDs and ordered snapshots define a variant; price/progress do not.
function identity(l: OrderLineView): string { return JSON.stringify([l.styleId,l.designId,l.colorId,l.sizeId,l.styleName,l.designName,l.colorName,l.colorHex,l.sizeLabel,l.personalization]); }
function group(lines: OrderLineView[]) {
 const result = new Map<string,{ line: OrderLineView; quantity: bigint }>();
 for (const line of lines) { const key = identity(line), previous = result.get(key); result.set(key, { line: previous?.line ?? line, quantity: (previous?.quantity ?? 0n)+BigInt(line.quantity) }); }
 return result;
}
function sizeRank(label: string): number {
 const standard=["XXXS","XXS","XS","S","M","L","XL","2XL","3XL","4XL","5XL","6XL"];
 const normalized=label.toUpperCase().replace(/\s/g,"").replace(/^(\d+)X$/, "$1XL").replace(/^XXL$/,"2XL").replace(/^XXXL$/,"3XL");
 const index=standard.indexOf(normalized);return index<0 ? standard.length : index;
}
function variantCompare(a: OrderLineView,b: OrderLineView): number {
 for (const field of ["styleName","colorName","designName"] as const) { const result=compare(a[field],b[field]);if(result)return result; }
 return sizeRank(a.sizeLabel)-sizeRank(b.sizeLabel) || compare(a.sizeLabel,b.sizeLabel) || compare(a.personalization,b.personalization) || compare(identity(a),identity(b));
}
function sortedGroups(lines: OrderLineView[]) { return [...group(lines).values()].sort((a,b)=>variantCompare(a.line,b.line)); }
export function deliveryRows(orders: OrderView[]): string[][] {
 const rows: string[][]=[["Name","Item","Design","Color","Size","Personalization","Quantity","Fulfilled"]];
 for (const [name,customerOrders] of customers(orders)) {
  const variants=sortedGroups(customerOrders.flatMap(o=>o.lines));if(!variants.length)continue;
  if(rows.length>1)rows.push([]);
  variants.forEach(({line,quantity},index)=>rows.push([index===0 ? name : "",line.styleName,line.designName,line.colorName,line.sizeLabel,line.personalization,quantity.toString(),""]));
 }
 return rows;
}
// These exports sort artwork before color; member fulfillment retains its existing order.
function productVariantCompare(a: OrderLineView,b: OrderLineView): number {
 return compare(a.designName,b.designName) || variantCompare(a,b);
}
export function productDeliveryRows(orders: OrderView[]): string[][] {
 const rows:string[][]=[["Item","Design","Color","Size","Personalization","Quantity","Fulfilled"]];
 const sections=new Map<string,{line:OrderLineView;lines:OrderLineView[]}>();
 for(const order of sortedOrders(orders)) for(const line of order.lines) {
  const key=JSON.stringify([line.styleId,line.designId,line.styleName,line.designName]);
  const section=sections.get(key) ?? {line,lines:[]};section.lines.push(line);sections.set(key,section);
 }
 const sorted=[...sections.entries()].sort(([ka,a],[kb,b])=>compare(a.line.styleName,b.line.styleName)||compare(a.line.designName,b.line.designName)||compare(ka,kb));
 for(const [,section] of sorted) {
  if(rows.length>1)rows.push([]);
  sortedGroups(section.lines).forEach(({line,quantity},index)=>rows.push([index===0 ? section.line.styleName : "",index===0 ? section.line.designName : "",line.colorName,line.sizeLabel,line.personalization,quantity.toString(),""]));
 }
 return rows;
}
/** productCodes maps a style ID to its current manufacturer product code. */
export function manufacturerRows(orders: OrderView[], productCodes: ReadonlyMap<string,string> = new Map()): string[][] {
 const rows:string[][]=[["Item","Product code","Design","Color","Size","Personalization","Total","Ordered?"]];
 const sections=new Map<string,{line:OrderLineView;lines:OrderLineView[]}>();
 for(const order of sortedOrders(orders)) for(const line of order.lines) {
  const key=JSON.stringify([line.styleId,line.styleName]),section=sections.get(key) ?? {line,lines:[]};
  section.lines.push(line);sections.set(key,section);
 }
 const sorted=[...sections.entries()].sort(([ka,a],[kb,b])=>compare(a.line.styleName,b.line.styleName)||compare(ka,kb));
 for(const [,section] of sorted) {
  if(rows.length>1)rows.push([]);
  [...group(section.lines).values()].sort((a,b)=>productVariantCompare(a.line,b.line)).forEach(({line,quantity},index)=>rows.push([index===0 ? section.line.styleName : "",index===0 ? productCodes.get(section.line.styleId) ?? "" : "",line.designName,line.colorName,line.sizeLabel,line.personalization,quantity.toString(),""]));
 }
 return rows;
}
export function csvEncode(rows: string[][]): Uint8Array {
 const cell = (value: string) => { const safe = /^[\t\r]|^\s*[=+\-@]/.test(value) ? `'${value}` : value; return `"${safe.replaceAll('"','""')}"`; };
 return new TextEncoder().encode("\uFEFF"+rows.map(row => row.map(cell).join(",")).join("\r\n")+"\r\n");
}
export function reportFilename(season: SeasonView, report: Report): string {
 const slug = season.name.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,80).replace(/-+$/g,"") || "season";
 const suffix = report === "product-delivery" ? "fulfillment-by-product" : report === "member-delivery" ? "fulfillment-by-member" : report;
 return `sfbb-${slug}-${season.opensOn}-${suffix}.csv`;
}
