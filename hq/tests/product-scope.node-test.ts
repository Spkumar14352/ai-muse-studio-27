import test from "node:test";
import assert from "node:assert/strict";
import { marketingScope, onWebsite, placeOf, salesFilter, storeProduct, productRegistry, resolveProduct, safeWebsite, type StoreProductRef } from "../src/product-scope.ts";
const p = (id:string,name:string,patch:Partial<StoreProductRef>={}):StoreProductRef=>({id,name,slug:"slug-"+id,is_active:true,show_in_store:true,currency:"INR",...patch});
const store=[
 p("1","Renamed creator app",{landing_url:"https://creatorflowai.prodxstore.com/"}),
 p("2","Mega AI Prompt Vault"),
 p("3","Renamed book",{slug:"ai-business-automation-blueprint",show_in_store:false}),
 p("4","14,000+ Printable Worksheets",{is_active:false,show_in_store:false}),
];
test("only active listed products count as on the website",()=>{
 assert.deepEqual(store.filter(onWebsite).map(x=>x.id),["1","2"]);
 assert.deepEqual(store.map(placeOf),["On prodxstore.com","On prodxstore.com","Not on the website","Switched off"]);
});
test("unmapped application, unknown key, catalog outage never resolve to all sales",()=>{
 for(const k of ["shubhodayam","prodx-split","deleted-id","first-job"])assert.equal(salesFilter(k,store).kind,"unavailable");
 assert.equal(salesFilter("1",store,false).kind,"unavailable");
 assert.deepEqual(salesFilter("all",store),{kind:"all"});
});
test("explicit identity survives display-name changes and old marketing keys",()=>{
 assert.equal(storeProduct("ai-blueprint",store)?.id,"3");
 assert.equal(marketingScope("3",store),"ai-blueprint");
 assert.equal(marketingScope("shubhodayam",store),"shubhodayam");
 assert.equal(marketingScope("2",store),"unavailable");
 assert.equal(marketingScope("missing",store),"unavailable");
 assert.deepEqual(salesFilter("1",store),{kind:"business",id:"creatorflow"});
 assert.deepEqual(salesFilter("creatorflow",store),{kind:"business",id:"creatorflow"});
 assert.deepEqual(salesFilter("2",store),{kind:"product",id:"2",name:"Mega AI Prompt Vault"});
});
test("matching names or lookalike websites never establish identity",()=>{
 const rows=[p("x","CreatorFlow AI"),p("y","Other",{landing_url:"https://creatorflowai.prodxstore.com.evil.test/"}),p("z","Other",{landing_url:"https://creatorflowai.prodxstore.com/another"})];
 for(const row of rows){assert.equal(resolveProduct(row.id,rows)?.mapping,"catalog-only");assert.equal(marketingScope(row.id,rows),"unavailable");}
 assert.equal(safeWebsite("javascript:alert(1)"),null);
 assert.equal(safeWebsite("https://user:pass@prodxstore.com"),null);
});
test("duplicate or conflicting evidence is quarantined, not guessed",()=>{
 const rows=[...store,p("duplicate","Copy",{landing_url:"https://creatorflowai.prodxstore.com"})];
 for(const k of ["1","duplicate","creatorflow"]){assert.equal(resolveProduct(k,rows)?.mapping,"conflict");assert.equal(salesFilter(k,rows).kind,"unavailable");assert.equal(marketingScope(k,rows),"unavailable");}
 const conflicting=[p("x","Crossed",{slug:"ai-business-automation-blueprint",landing_url:"https://creatorflowai.prodxstore.com"})];
 assert.equal(resolveProduct("x",conflicting)?.mapping,"conflict");
});
test("registry includes all catalogue UUIDs and independent applications without duplicating linked identities",()=>{
 const all=productRegistry(store);
 assert.equal(new Set(all.map(x=>x.id)).size,all.length);
 assert.equal(all.filter(x=>x.app?.key==="creatorflow").length,1);
 assert.equal(all.find(x=>x.id==="prodx-split")?.website,null);
 assert.equal(all.find(x=>x.id==="shubhodayam")?.mapping,"app-only");
 assert.ok(all.some(x=>x.id==="4"));
});
test("external and coming-soon listings are not treated as zero-revenue stores",()=>{
 for(const patch of [{external_checkout_url:"https://superprofile.bio/test"},{coming_soon:true},{currency:"USD"},{external_checkout_url:"javascript:alert(1)"}]){
  assert.equal(salesFilter("x",[p("x","Other",patch)]).kind,"unavailable");
 }
 assert.equal(salesFilter("x",[p("x","Other",{external_checkout_url:"https://pay.prodxstore.com/checkout/x"})]).kind,"product");
});
