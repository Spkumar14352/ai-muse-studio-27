# M5B — Social Media Account Integration

## Scope
HQ Marketing now displays the signed-in administrator's existing CreatorFlow YouTube channels, Facebook Pages and Instagram professional accounts. The existing CreatorFlow Connections page remains the single place for authorization, reconnection and disconnection. Use the same account on both surfaces. No new database tables, paid AI calls, publishing calls, scheduling calls or credential changes.

The authenticated HQ endpoint requires an administrator role and filters account queries by the JWT user ID. Lists contain only display information and permission/expiry indicators; credentials are decrypted only on the server, for an explicit verification request. Verification performs GET requests to the official YouTube Data API and Meta Graph API. It never refreshes, changes, or posts to a social account. Errors are sanitized; a provider outage is not success. The result is ephemeral, not an approval or publishing authorization.

## Setup (manual, if not configured already)
- CreatorFlow admin Integrations: configure the Google OAuth client and Meta app, enable each provider, and set the existing server-only OAuth encryption key. Do not rotate an existing key without a credential migration.
- Google: enable YouTube Data API v3, configure OAuth consent and register `https://creatorflowai.prodxstore.com/api/public/oauth/youtube/callback` as an authorized redirect URI. The owner must authorize the intended YouTube channel.
- Meta: configure Facebook Login and applicable reviewed scopes. Register `https://creatorflowai.prodxstore.com/api/public/oauth/facebook/callback` and `https://creatorflowai.prodxstore.com/api/public/oauth/instagram/callback`. Instagram uses the existing Facebook Login flow, not Instagram Login: a linked professional account and Page access are needed. Facebook supports Pages, not personal profiles.
- Confirm actual provider configuration in the consoles; app review, consent screen testing limits and platform requirements remain applicable.
- HQ > Marketing > Social accounts > Manage connections. Return and Refresh, then Verify account explicitly. Verification uses provider quota; no paid AI API is involved.

## Verification and limitations
- YouTube: channels.list with mine=true checks identity only; actual scopes from the OAuth token response are recorded at consent, but no upload API is exercised. Old grants or absent scope responses are shown as unconfirmed.
- Meta: me/permissions and me/accounts confirm required grants, matching destination ID and Page content tasks. An omitted destination on a paginated response is inconclusive. No content-publishing permission is exercised by a write. Results do not guarantee future posting success or App Review approval.
- Expired/near-expiry or rejected credentials require reconnect in this phase. Existing publishing refresh logic remains unchanged. No cross-user or product-to-destination binding is added.
- Callback state is consumed once for the matching platform with a ten-minute age limit. Requested scopes are not treated as granted. Provider failures no longer echo raw upstream details into the redirect.
- M5C must separately bind approved content to an explicit destination, revalidate permissions, and enforce approval and idempotency before enabling any publishing.

## Local tests
`node --test hq/tests/*.node-test.ts`: 46 tests (7 new), including provider mock responses. No real social account, network request, paid API, or posting was used in those tests. Preview deployment and real OAuth consent are distinct checks.

## Official references
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://developers.google.com/youtube/v3/docs/channels/list
- https://developers.facebook.com/docs/pages-api/
- https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/
