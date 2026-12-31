# ProdX HQ M13A — product registry foundation
Base: PR #119 merge 2d5a94f6465026ef8a348a6fffa09bd5e18140ea.
 
## Scope
- Commerce → Product center combines real pxs_products UUIDs with the known independent application destinations audited from Vercel. All store rows (including hidden and switched-off) remain visible to admins. ProdX Split has no invented public URL.
- Existing catalogue landing_url is the explicit link to a canonical audited app root; the Blueprint slug is also confirmed in the current payment routing. Store UUID is the stable commerce identity; application keys are independent. Mutable display names never identify a product. Ambiguous links (multiple catalogue rows, or conflicting slug and URL) are quarantined; no guessing. To repair, review the existing listing's URL and slug in Products; no records are automatically edited.
- The single product selector and search palette now expose store rows and independent applications, retaining old marketing keys and existing bookmarks. Unknown, deleted, conflicting, external-checkout and not-yet-connected sales sources cannot silently fall back to portfolio totals. CreatorFlow has the existing explicit business ledger. "All" remains an explicit selection.
- Store transaction/order filtering uses UUIDs (a payment without a product UUID can use its linked main order), not name matching. Order drill-down retains the complete order including add-ons; use the existing portfolio ledger for item-level revenue. Unmapped legacy sales remain visible under All products. Product-specific daily series is not claimed until the API can provide it; portfolio-wide costs and subscriptions are not presented as product-specific.
- Marketing's four existing supported keys are unchanged; unmatched catalogue products show a mapping-pending state, not another product's marketing workspace. Scoped planning prevents showing another product's editable brief; unsaved drafts remain until explicitly changed.
- No DB migrations, catalogue edits, new provider calls, secret changes, payments, deployments to production, or actual posts. Registry is read-only projection of current catalogue + maintained canonical application manifest, not a new authoritative database. M13B can introduce persistent owner-managed app mapping and release/publishing controls; M13C extends server-side campaign identities beyond the four protected keys. Existing account and app database boundaries remain intact.

## Verification
- HQ Node test suite: 123/123 passed including product resolution, rename stability, conflicting mapping, stale/unknown scopes, external links and regression suites.
- Preview build and authenticated live UAT are separate. Owner should review Product Center, actual catalogue UUID/URL matches, an app with no sales source, CreatorFlow business revenue, store order/refund drill-downs, legacy bookmarks, scope switch with dirty marketing brief, and mobile layout before merge.
- Unknown source does not mean zero sales. Public listing flags do not establish release or payment readiness.
- Rollback: revert PR. No schema or data rollback.
