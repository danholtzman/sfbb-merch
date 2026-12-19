import { expect, it } from "vitest";
import type { OrderView, OrderLineView, SeasonView } from "../../src/domain/types";
import { billingRows, deliveryRows, productDeliveryRows, manufacturerRows, csvEncode, reportFilename } from "../../src/features/reports/rows";
const line: OrderLineView = { id: "line", styleId: "tee-a", designId: "pair-a", colorId: "blue", sizeId: "large", quantity: 2, unitPriceCents: 2510, styleName: "Classic Tee", designName: "Season pair", colorName: "Blue", colorHex: "#1247ED", sizeLabel: "L", personalization: "" };
const make = (input: Partial<OrderView> = {}): OrderView => ({ id: "order", code: "BR4SS2", seasonId: "season", fullName: "Alex", note: "Pickup", progress: "OPEN", cancelled: false, version: 1, lines: [line], amountOwedCents: 5020, ...input });
it("billing starts with full name and order code, preserves separate orders, and includes totals", () => {
 expect(billingRows([make({ fullName: "Zoe", cancelled: true }), make({ fullName: "Bea", progress: "COMPLETE", amountOwedCents: 999 }), make({ amountOwedCents: 999 }), make({ id:"second",code:"CCC333",note:"Second note",lines:[{...line,quantity:1}] })])).toEqual([
  ["Full name","Order code","Total items","Amount Owed","Paid?","Comment"], ["Alex","BR4SS2","2","50.20","","Pickup"], ["Alex","CCC333","1","25.10","","Second note"], ["Bea","BR4SS2","2","0.00","","Pickup"], [], ["Totals","","5","75.30","",""]
 ]);
});
it("customer fulfillment matches grouped sample rows and combines customer variants across orders", () => {
 const result = deliveryRows([make({ fullName: "Bea", code: "CCC333", progress: "COMPLETE" }), make({ code: "BBB222", progress: "DELIVERED_UNPAID" }), make({ code: "AAA222", lines: [line, { ...line, id: "duplicate", quantity: 1 }, { ...line, id: "historical", colorName: "Old blue", colorHex: "#000080" }] }), make({ cancelled: true })]);
 expect(result).toEqual([["Name","Item","Design","Color","Size","Personalization","Quantity","Fulfilled"], ["Alex","Classic Tee","Season pair","Blue","L","","5",""], ["","Classic Tee","Season pair","Old blue","L","","2",""], [], ["Bea","Classic Tee","Season pair","Blue","L","","2",""]]);
});
it("product fulfillment groups colors and sizes together while separating artwork sets and historical identities",()=>{
 const red={...line,colorId:"red",colorName:"Red",colorHex:"#FF0000",quantity:1};
 const other={...line,designId:"encore",designName:"Encore",quantity:1};
 const orders=[make(),make({code:"NEXT22",lines:[{...line,quantity:1}]}),make({fullName:"Bea",progress:"COMPLETE",lines:[{...line,sizeId:"small",sizeLabel:"S",quantity:1},red]}),make({fullName:"Zoe",progress:"DELIVERED_UNPAID",lines:[other]}),make({cancelled:true})];
 expect(productDeliveryRows(orders)).toEqual([
  ["Item","Design","Color","Size","Personalization","Quantity","Fulfilled"],
  ["Classic Tee","Encore","Blue","L","","1",""],[],
  ["Classic Tee","Season pair","Blue","S","","1",""],
  ["","","Blue","L","","3",""],
  ["","","Red","L","","1",""]
 ]);
 expect(productDeliveryRows([...orders].reverse())).toEqual(productDeliveryRows(orders));
 const distinct=productDeliveryRows([make(),make({lines:[{...line,styleId:"same-name-other-style"}]}),make({lines:[{...line,colorHex:"#000080"}]})]);
 expect(distinct.filter(r=>r[0]==="Classic Tee")).toHaveLength(2);
 expect(distinct.filter(r=>r[5]==="2")).toHaveLength(3);
});
it("shirt ordering matches the sample and retains historical identities across all progress states", () => {
 const orders = [make(), make({ progress: "DELIVERED_UNPAID" }), make({ progress: "COMPLETE" }), make({ lines: [{ ...line, styleId: "tee-b", quantity: 1 }] }), make({ lines: [{ ...line, colorHex: "#000080", quantity: 1 }] }), make({ lines: [{ ...line, styleName: "Another tee", quantity: 1 }] }), make({ cancelled: true })];
 expect(manufacturerRows(orders)).toEqual([["Item","Product code","Design","Color","Size","Personalization","Total","Ordered?"], ["Another tee","","Season pair","Blue","L","","1",""], [], ["Classic Tee","","Season pair","Blue","L","","1",""], ["","","Season pair","Blue","L","","6",""], [], ["Classic Tee","","Season pair","Blue","L","","1",""]]);
 expect(manufacturerRows([...orders].reverse())).toEqual(manufacturerRows(orders));
 const sizes=["3XL","L","XS","2XL","S","XL","M"];
 expect(manufacturerRows([make({lines:sizes.map(size=>({...line,sizeId:size,sizeLabel:size}))})]).slice(1).map(r=>r[4])).toEqual(["XS","S","M","L","XL","2XL","3XL"]);
});
it("product fulfillment combines members and sorts colors then clothing sizes within each artwork section",()=>{
 const sizes=["3XL","L","XS","2XL","S","XL","M"];
 const lines=sizes.map(size=>({...line,sizeId:size,sizeLabel:size,quantity:1}));
 const result=productDeliveryRows([make({fullName:"Zoe",lines}),make({fullName:"Alex",lines:[{...line,sizeId:"S",sizeLabel:"S",quantity:2},{...line,colorId:"black",colorName:"Black",quantity:1}]})]);
 expect(result.slice(1).map(r=>r.slice(2))).toEqual([["Black","L","","1",""],["Blue","XS","","1",""],["Blue","S","","3",""],["Blue","M","","1",""],["Blue","L","","1",""],["Blue","XL","","1",""],["Blue","2XL","","1",""],["Blue","3XL","","1",""]]);
});
it("manufacturer sections sort item, artwork, color and clothing size in that order",()=>{
 const variants=[
  {...line,styleId:"z",styleName:"Z tee"},
  {...line,designId:"z",designName:"Z set",colorName:"Black"},
  {...line,designId:"a",designName:"A set",colorName:"White"},
  ...["L","S","2XL","XS"].map(size=>({...line,designId:"a",designName:"A set",colorName:"Black",sizeId:size,sizeLabel:size}))
 ];
 expect(manufacturerRows([make({lines:variants})]).slice(1)).toEqual([
  ["Classic Tee","","A set","Black","XS","","2",""],["","","A set","Black","S","","2",""],["","","A set","Black","L","","2",""],["","","A set","Black","2XL","","2",""],
  ["","","A set","White","L","","2",""],["","","Z set","Black","L","","2",""],[],["Z tee","","Season pair","Blue","L","","2",""]
 ]);
});
it("manufacturer rows show each item's product code on its first row",()=>{
 const codes=new Map([["tee-a","G500"],["z","PC54"]]);
 const rows=manufacturerRows([make({lines:[line,{...line,sizeId:"S",sizeLabel:"S"},{...line,styleId:"z",styleName:"Z tee"},{...line,styleId:"other",styleName:"Other tee"}]})],codes);
 expect(rows.slice(1).map(r=>r.slice(0,2))).toEqual([["Classic Tee","G500"],["",""],[],["Other tee",""],[],["Z tee","PC54"]]);
});
it("CSV quotes every cell, escapes multiline Unicode text, adds BOM/CRLF and neutralizes formula prefixes including whitespace", () => {
 const bytes = csvEncode([["Name", "Note"], ['Zoë, "Brass"', "Line 1\nLine 2"], ["=SUM(1)", "+1"], ["-1", "@test"], ["\tformula", "\rformula"], ["  =SUM(1)", "0.00"]]);
 expect([...bytes.slice(0,3)]).toEqual([239,187,191]);
 expect(new TextDecoder().decode(bytes)).toBe('"Name","Note"\r\n"Zoë, ""Brass""","Line 1\nLine 2"\r\n"\'=SUM(1)","\'+1"\r\n"\'-1","\'@test"\r\n"\'\tformula","\'\rformula"\r\n"\'  =SUM(1)","0.00"\r\n');
});
it("filenames normalize accented names, cap slugs at 80 characters, include the opening date and fallback safely", () => {
 const season = { name: "Été & Brass / 2027", opensOn: "2027-09-01" } as SeasonView;
 expect(reportFilename(season, "billing")).toBe("sfbb-ete-brass-2027-2027-09-01-billing.csv");
 expect(reportFilename({ ...season, name: "音楽" }, "member-delivery")).toBe("sfbb-season-2027-09-01-fulfillment-by-member.csv");
 expect(reportFilename({ ...season, name: "a".repeat(90) }, "manufacturer-order")).toBe(`sfbb-${"a".repeat(80)}-2027-09-01-manufacturer-order.csv`);
});
it("empty exports contain only their exact header and can aggregate quantities above a single line's bound", () => {
 expect(billingRows([])).toEqual([["Full name","Order code","Total items","Amount Owed","Paid?","Comment"]]);
 expect(productDeliveryRows([])).toEqual([["Item","Design","Color","Size","Personalization","Quantity","Fulfilled"]]);
 expect(deliveryRows([])).toEqual([["Name","Item","Design","Color","Size","Personalization","Quantity","Fulfilled"]]);
 expect(manufacturerRows([])).toEqual([["Item","Product code","Design","Color","Size","Personalization","Total","Ordered?"]]);
 expect(manufacturerRows([make({ lines: [{ ...line, quantity: 2147483647 }] }), make({ lines: [{ ...line, quantity: 2147483647 }] })])[1][6]).toBe("4294967294");
});
it("real DB exports are season scoped, snapshot based, and reject member/revoked sessions", async () => {
 const { testDatabase, seedCatalog, lineData } = await import("../fixtures/database"); const { createReportService } = await import("../../src/features/reports/service"); const { randomUUID } = await import("node:crypto");
 const database = await testDatabase();
 try {
  const first = await seedCatalog(database.client), other = await seedCatalog(database.client);
  const session = await database.client.session.create({ data: { role: "admin", tokenHash: randomUUID(), csrfTokenHash: "a".repeat(64), expiresAt: new Date("2030-01-01") } });
  const ctx = { actor: { role: "admin" as const, sessionId: session.id }, now: new Date("2026-10-14") }, service = createReportService(database.client);
  await database.client.order.create({ data: { seasonId: first.season.id, code: "BR4SS2", fullName: "Chosen", note: "Original", lines: { create: lineData(first) } } });
  await database.client.order.create({ data: { seasonId: other.season.id, code: "BR4SS3", fullName: "Other season", lines: { create: lineData(other) } } });
  await database.client.order.create({ data: { seasonId: first.season.id, code: "BR4SS4", fullName: "Cancelled", cancelled: true, lines: { create: lineData(first) } } });
  await database.client.styleColor.update({ where: { id: first.color.id }, data: { name: "Current", hex: "#000000" } });
  const report = await service.export(ctx,first.season.id,"member-delivery");
  expect(report.filename).toBe("sfbb-test-season-2026-10-01-fulfillment-by-member.csv");
  expect(new TextDecoder().decode(report.bytes)).toBe('"Name","Item","Design","Color","Size","Personalization","Quantity","Fulfilled"\r\n"Chosen","Classic Tee","Season artwork","Blue","L","","2",""\r\n');
  const productReport=await service.export(ctx,first.season.id,"product-delivery");
  expect(productReport.filename).toBe("sfbb-test-season-2026-10-01-fulfillment-by-product.csv");
  expect(new TextDecoder().decode(productReport.bytes)).toBe('"Item","Design","Color","Size","Personalization","Quantity","Fulfilled"\r\n"Classic Tee","Season artwork","Blue","L","","2",""\r\n');
  await expect(service.export({ ...ctx, actor: { ...ctx.actor, role: "member" } },first.season.id,"billing")).rejects.toMatchObject({ status: 403 });
  await database.client.session.delete({ where: { id: session.id } });
  await expect(service.export(ctx,first.season.id,"billing")).rejects.toMatchObject({ status: 401 });
 } finally { await database.close(); }
});
