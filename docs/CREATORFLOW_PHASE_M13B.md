# M13B — HQ ↔ ProdXStore release management
Base: PR #121 merge ce141f817c80d1b2fb2e1ded2ee9a1422d212342.
 
## Scope
Commerce → Product Center:
- Create hidden draft for an unmapped known application using reserved ecosystem-<app-key> slug, inactive, unlisted, sales disabled and coming-soon checkout lock. Existing schema requires price_paise > 0; 1 paise is a non-sale storage placeholder, never a public advertised price. No new product records are created automatically.
- Release settings edits current catalogue UUID, with optimistic updated_at guard, explicit owner confirmation, and preview of public action/visibility. Keep existing checkout is the default and does not overwrite CTA or checkout destination. Opting into a managed app action replaces the public destination and requires explicit confirmation; keep pricing, sales_enabled, and historical orders intact.
- Managed actions: Coming soon (no link), Request early access, Join closed testing, Launch app, Download app and View app plans. Existing cta_text stores exact human label, external_checkout_url stores action URL; coming_soon=true is the deliberate existing checkout lock in all non-store-sale modes. Public visibility is independent from checkout enablement. No automatic tester recruitment, no app-store publication, no real payments.
- Store catalogue editor preserves managed release lock, refuses stale saves, refreshes global product selector after record changes. Product new form defaults hidden/inactive. Public actions require valid HTTPS.
- Independent storefront PR implements shared lifecycle helper, price/action rendering, catalogue refresh, featured visibility. Deploy storefront first then HQ. No schema change or backend function deploy required. Existing legacy payment flow retained; transitioning a managed app to a paid central digital product requires separately reviewed checkout/delivery configuration, not a release toggle.
- 129 HQ Node tests, 5 storefront contract tests (both use identical helper; test counts verified in local runs). Build verification via Vercel previews. Authenticated live catalog edit and public readback pending owner UAT.

## Owner verification after both PRs are deployed
1. In HQ Commerce → Product Center, inspect actual store rows. Create hidden draft for ProdX Split only if desired; no visible listing/checkout.
2. Edit description/artwork through Manage listing. Use Release settings to choose Coming soon, confirm and make listed if desired. Verify public product card has status only and no paid CTA.
3. For Shubhodayam, only choose Join closed testing with an intentionally public eligibility/testing destination; do not expose private invitation/token. For a live web app choose Launch app and its public HTTPS URL.
4. Check Blueprint/other legacy checkout links without initiating purchases. Confirm hiding a product removes it after storefront refresh; preserve existing orders.
5. Rollback: revert both PRs, but for already edited managed rows first restore intended listing fields through HQ/admin. Do not clear checkout locks blindly. No migrations applied or records modified in this phase.
