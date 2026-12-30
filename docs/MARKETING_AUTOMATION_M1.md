# Marketing automation M1 — multi-product briefs

Status: implemented on a review branch; runtime and staging acceptance pending.

## Scope

HQ gains a Marketing tab, with four fixed starting product identities (CreatorFlow AI, Shubhodayam, ProdX Split, AI Business Automation Blueprint). Select an owned Brand Kit dedicated to one product, an active business from the existing HQ registry, optional mapped Store product, language, owner-confirmed release status, audience, facts and CTA/destination. No assumed launch status, price, availability, website, tester invitation or sales claim. The preview checklist is NOT a publish approval. No AI, paid generation, publishing, schedule, new service, schema or credit change is introduced.

## Data and security

One versioned draft per owned kit in existing brand_kits.metadata.hqMarketingProfile. Existing metadata is retained; normal Brand Kit server upsert preserves the reserved field and checks updated_at to avoid clobbering concurrent updates. The HQ API checks authenticated admin role on every request, checks user ownership for kit reads and writes, validates active business and mapped product, and uses optimistic revision checks. Kit names, colors and reference counts are displayed; reference content is not fetched. The product preset is locked after first save for a kit; use a different kit for a different product. Missing profile values are drafts, not defaults to use in generation.

The metadata is owner-editable under existing RLS and is not an authoritative authorization store. Future M2+ server actions must validate the product, kit, assets, release facts and owner approval again; do not treat this draft as approval. A dedicated campaign/version record will be needed for durable campaigns and publishing. No real media upload/rights certification or product-specific asset library is implemented in M1; reference selection is at kit level.

## Local verification

Command: node --test hq/tests/marketing-profile.node-test.ts (Node 24). Seven tests passed, covering presets, malformed profiles, URL validation, mapping isolation, release/goal check, Store mapping requirement, metadata preservation. Mock/catalog fixtures only. The main route tree was updated to register the new route; TanStack generator, full typecheck, lint, application builds and browser tests have not been run because repository dependency installation was not available in the execution environment. No live Supabase data was read or changed.

## Required staging acceptance before merge/deployment

1. Run root lint/typecheck/tests/build and HQ tsc/build; verify generated route tree with the existing generator and all CI checks.
2. Use two staging users: unauthenticated request must fail; non-admin must be denied; admin A can list/save only their own kit; admin B cannot read or overwrite A's kit. Test direct POST attempts, incorrect revision, wrong Store mapping, inactive business and CORS.
3. Create dedicated kits for each product, confirm mapping in HQ Portfolio, save and reload each brief, verify no overwrites across products, test ordinary Brand Kit edits and simultaneous saves; inspect preserved metadata.
4. Verify responsive HQ, keyboard controls, existing CreatorFlow default brand behavior, reports, portfolio and all existing publishing workflows. Confirm owner facts, genuine app media, rights and destination before campaign use.
5. M1 is not production-complete until these pass. Do not merge/deploy or run paid generation automatically.

Next phase: M2 trend/campaign intelligence, after review and baseline acceptance.
