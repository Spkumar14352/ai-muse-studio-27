import { useState } from "react";
import { productRegistry, placeOf, salesFilter, marketingScope, type StoreProductRef, type Scope } from "./product-scope";
import { Icon } from "./icons";
export function ProductCenter({ store, error, setScope, go }: { store: StoreProductRef[] | null; error: string | null; setScope: (scope: Scope) => void; go: (path: string) => void }) {
  const [search, setSearch] = useState("");
  const entries = productRegistry(store ?? []).filter(e => !search.trim() || e.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <main className="grid"><section className="card">
    <header><div><h2><Icon name="portfolio" size={18} />Products & applications</h2><p className="muted small">Shared storefront catalogue and known application destinations. A listing is not proof of a live release or connected analytics.</p></div><a className="btn" href="https://www.prodxstore.com" target="_blank" rel="noopener noreferrer">Open storefront <Icon name="external" size={14} /></a></header>
    {error ? <p role="alert" className="alert">Catalogue unavailable: {error}. Store mappings cannot be verified.</p> : !store ? <p className="muted">Loading catalogue…</p> : null}
    <label>Find product <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products or apps" /></label>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,260px),1fr))",gap:12,marginTop:16}}>
      {entries.map(e => { const filter = salesFilter(e.id, store ?? [], !!store && !error); const marketing = marketingScope(e.id, store ?? []); return <article key={e.id} className="card" style={{minWidth:0,margin:0}}>
        <header><h3>{e.name}</h3><span className={"badge "+(e.mapping==="conflict"?"warn":"")}>{e.mapping==="linked"?"Linked":e.mapping==="conflict"?"Mapping conflict":e.mapping==="catalog-only"?"Catalogue":"Application"}</span></header>
        <p className="small">{e.store ? placeOf(e.store) + (e.store.coming_soon ? " · Coming soon" : "") : error || !store ? "Store status unknown" : "No matching store listing"}</p>
        <p className="small muted">{filter.kind==="unavailable" ? filter.reason : filter.kind==="business"?"CreatorFlow business ledger":"Recorded store revenue"} · {marketing==="unavailable"?"Marketing mapping pending":"Marketing key available"}</p>
        <div className="controls" style={{flexWrap:"wrap"}}>
          {e.website && <a className="btn" href={e.website} target="_blank" rel="noopener noreferrer">Open site <Icon name="external" size={14}/></a>}
          {e.store && !error && <button onClick={()=>{setScope(e.store!.id);go("/commerce/products");}}>Manage listing</button>}
          {filter.kind!=="unavailable" && <button onClick={()=>{setScope(e.id);go("/commerce/revenue");}}>Revenue</button>}
          {store && !error && marketing!=="unavailable" && <button onClick={()=>{setScope(e.id);go("/marketing/campaigns");}}>Marketing</button>}
        </div>
      </article>; })}
    </div>
    {!entries.length && <p className="muted">No matching products.</p>}
  </section></main>;
}
