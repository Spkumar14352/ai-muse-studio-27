import { useState, useRef } from "react";
import { productRegistry, placeOf, salesFilter, marketingScope, type StoreProductRef, type Scope, type RegistryEntry } from "./product-scope";
import { listingAction, releasePatch, hiddenAppDraft, RELEASE_MODES, releaseMode, type ReleaseMode } from "./release-lifecycle.mjs";
import { supabase } from "./supabase";
import { Icon } from "./icons";

function ReleaseEditor({ row, done, cancel }: { row: StoreProductRef; done: () => void; cancel: () => void }) {
  const [mode, setMode] = useState<"keep" | ReleaseMode>("keep");
  const [destination, setDestination] = useState(row.external_checkout_url ?? "");
  const [active, setActive] = useState(row.is_active);
  const [visible, setVisible] = useState(row.show_in_store);
  const [featured, setFeatured] = useState(!!row.featured);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const current = releaseMode(row);
  let patch: ReturnType<typeof releasePatch> | null = null, invalid = "";
  if (mode !== "keep") { try { patch = releasePatch(mode, destination); } catch(e) { invalid = (e as Error).message; } }
  const preview = listingAction({ ...row, ...patch, is_active:active, show_in_store:visible });
  async function save() {
    if (lock.current || !confirmed || invalid) return;
    lock.current=true;setBusy(true);setError("");
    try {
      const update = { ...(patch ?? {}), is_active:active, show_in_store:visible, featured, updated_at:new Date().toISOString() };
      let query = supabase.from("pxs_products").update(update).eq("id",row.id);
      query = row.updated_at ? query.eq("updated_at",row.updated_at) : query.is("updated_at",null);
      const {data,error:err}=await query.select("id").maybeSingle();
      if(err) throw new Error(err.message);
      if(!data) throw new Error("Listing changed or is no longer accessible. Cancel and refresh before saving.");
      done();
    }catch(e){setError((e as Error).message);}
    finally {lock.current=false;setBusy(false);}
  }
  return <section className="card">
    <header><div><h2>Release & visibility — {row.name}</h2><p className="muted small">Changes affect the public catalogue. Prices, sales-enabled flag, order history and existing fulfillment are not edited here.</p></div><button disabled={busy} onClick={cancel}>Cancel</button></header>
    <fieldset disabled={busy} style={{display:"grid",gap:12,border:0,padding:0,minWidth:0}}>
      <label>Public action<select value={mode} onChange={e=>{setMode(e.target.value as "keep"|ReleaseMode);setConfirmed(false);}}>
        <option value="keep">Keep current — {current==="legacy"?"Existing checkout / destination":RELEASE_MODES[current]}</option>
        {Object.entries(RELEASE_MODES).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
      {mode!=="keep"&&mode!=="coming_soon"&&<label>Public action URL<input type="url" value={destination} onChange={e=>{setDestination(e.target.value);setConfirmed(false);}} placeholder="https://…"/></label>}
      {mode!=="keep"&&<p className="alert">This app action replaces the public checkout destination and locks new central checkout purchases. Only choose it for non-store-sale releases. Use a public link, never a private test invitation or credential.</p>}
      <label className="check"><input type="checkbox" checked={active} onChange={e=>{setActive(e.target.checked);setConfirmed(false);}}/> Active (turning off also stops new central checkout)</label>
      <label className="check"><input type="checkbox" checked={visible} onChange={e=>{setVisible(e.target.checked);setConfirmed(false);}}/> Show on ProdXStore (hiding alone does not stop a direct checkout link)</label>
      <label className="check"><input type="checkbox" checked={featured} onChange={e=>{setFeatured(e.target.checked);setConfirmed(false);}}/> Featured in catalogue</label>
      <div className="card" style={{margin:0}}><b>Storefront preview</b><p>{active&&visible?"Listed":"Not listed"} · {preview.label}</p>{preview.url&&<p className="small" style={{overflowWrap:"anywhere"}}>{preview.url}</p>}{!preview.commercial&&<p className="muted small">No store purchase price shown for this action.</p>}</div>
      {invalid&&<p role="alert" className="tone-bad">{invalid}</p>}
      {error&&<p role="alert" className="alert">{error}</p>}
      <label className="check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I verified this listing and destination, and approve these visibility/action changes.</label>
      <button className="primary-sm" disabled={!confirmed||!!invalid||busy} onClick={()=>void save()}>{busy?"Saving…":"Save release settings"}</button>
    </fieldset>
  </section>;
}

export function ProductCenter({ store, error, setScope, go, refresh }: { store: StoreProductRef[] | null; error: string | null; setScope: (scope: Scope) => void; go: (path: string) => void; refresh: () => void }) {
  const [search, setSearch] = useState("");
  const [editing,setEditing]=useState<StoreProductRef|null>(null);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState("");
  const lock=useRef(false);
  const entries = productRegistry(store ?? []).filter(e => !search.trim() || e.name.toLowerCase().includes(search.trim().toLowerCase()));
  async function createDraft(e:RegistryEntry) {
    if(lock.current || !store || error || e.mapping!=="app-only" || !e.app) return;
    if(!window.confirm("Create a hidden, inactive catalogue draft for "+e.name+"? It will not be listed or sellable."))return;
    lock.current=true;setBusy(e.id);setNotice("");
    try {
      const {data,error:err}=await supabase.from("pxs_products").insert(hiddenAppDraft(e.app.key,e.name,e.website)).select("id").single();
      if(err||!data)throw new Error(err?.message||"Draft could not be confirmed.");
      setNotice("Hidden draft created. Refreshing catalogue; edit content before making it public.");refresh();
    }catch(err){setNotice((err as Error).message);}
    finally{lock.current=false;setBusy("");}
  }
  return <main className="grid">
    {editing&&<ReleaseEditor key={editing.id} row={editing} cancel={()=>setEditing(null)} done={()=>{setEditing(null);setNotice("Release settings saved. Refreshing catalogue.");refresh();}}/>}
    <section className="card">
    <header><div><h2><Icon name="portfolio" size={18} />Products & applications</h2><p className="muted small">Shared catalogue and public release controls. A listing is not proof of a live release or connected analytics.</p></div><a className="btn" href="https://www.prodxstore.com" target="_blank" rel="noopener noreferrer">Open storefront <Icon name="external" size={14} /></a></header>
    {notice&&<p role="status" className="alert">{notice}</p>}
    {error ? <p role="alert" className="alert">Catalogue unavailable: {error}. Store mappings cannot be verified.</p> : !store ? <p className="muted">Loading catalogue…</p> : null}
    <label>Find product <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products or apps" /></label>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,260px),1fr))",gap:12,marginTop:16}}>
      {entries.map(e => { const filter = salesFilter(e.id, store ?? [], !!store && !error); const marketing = marketingScope(e.id, store ?? []); const action=e.store?listingAction(e.store):null; return <article key={e.id} className="card" style={{minWidth:0,margin:0}}>
        <header><h3>{e.name}</h3><span className={"badge "+(e.mapping==="conflict"?"warn":"")}>{e.mapping==="linked"?"Linked":e.mapping==="conflict"?"Mapping conflict":e.mapping==="catalog-only"?"Catalogue":"Application"}</span></header>
        <p className="small">{e.store ? placeOf(e.store) + " · " + (releaseMode(e.store)==="legacy"?"Existing checkout":RELEASE_MODES[releaseMode(e.store) as ReleaseMode]) : error || !store ? "Store status unknown" : e.mapping==="conflict"?"Ambiguous store listing":"No matching store listing"}</p>
        <p className="small muted">{filter.kind==="unavailable" ? filter.reason : filter.kind==="business"?"CreatorFlow business ledger":"Recorded store revenue"} · {marketing==="unavailable"?"Marketing mapping pending":"Marketing key available"}</p>
        <div className="controls" style={{flexWrap:"wrap"}}>
          {e.website && <a className="btn" href={e.website} target="_blank" rel="noopener noreferrer">Open site <Icon name="external" size={14}/></a>}
          {action?.url&&<a className="btn" href={action.url} target="_blank" rel="noopener noreferrer">{action.label}</a>}
          {e.store && !error && <><button onClick={()=>{setScope(e.store!.id);go("/commerce/products");}}>Manage listing</button><button onClick={()=>setEditing(e.store!)}>Release settings</button>{e.store.is_active&&e.store.show_in_store&&<a className="btn" href={"https://www.prodxstore.com/product/"+encodeURIComponent(e.store.slug)} target="_blank" rel="noopener noreferrer">Public listing</a>}</>}
          {!e.store&&e.mapping==="app-only"&&store&&!error&&<button disabled={!!busy} onClick={()=>void createDraft(e)}>{busy===e.id?"Creating…":"Create hidden draft"}</button>}
          {filter.kind!=="unavailable" && <button onClick={()=>{setScope(e.id);go("/commerce/revenue");}}>Revenue</button>}
          {store && !error && marketing!=="unavailable" && <button onClick={()=>{setScope(e.id);go("/marketing/campaigns");}}>Marketing</button>}
        </div>
      </article>; })}
    </div>
    {!entries.length && <p className="muted">No matching products.</p>}
  </section></main>;
}
