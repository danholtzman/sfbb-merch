import type { CatalogStyle } from "./service";

type Filterable = Pick<CatalogStyle, "name" | "description" | "productCode" | "typeId" | "typeName"> & { colors: { name: string }[] };

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();

/** Items matching every word of the search (in name, description, type, product code or color), of the chosen type when one is chosen. */
export function filterStyles<T extends Filterable>(styles: T[], search: string, typeId: string | null): T[] {
 const words = normalize(search).split(/\s+/).filter(Boolean);
 return styles.filter(style => {
  if (typeId && style.typeId !== typeId) return false;
  if (!words.length) return true;
  const text = normalize([style.name, style.description, style.typeName, style.productCode ?? "", ...style.colors.map(c => c.name)].join(" "));
  return words.every(word => text.includes(word));
 });
}

/** The types the items use, in the order of the types list, with how many items use each. */
export function typesInUse<T extends Pick<CatalogStyle, "typeId" | "typeName">>(styles: T[], order: { id: string }[]): { id: string; name: string; count: number }[] {
 const counts = new Map<string, { id: string; name: string; count: number }>();
 for (const s of styles) { const entry = counts.get(s.typeId) ?? { id: s.typeId, name: s.typeName, count: 0 }; entry.count++; counts.set(s.typeId, entry); }
 const rank = (id: string) => { const i = order.findIndex(t => t.id === id); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
 return [...counts.values()].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
}
