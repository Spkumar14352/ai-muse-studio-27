# Marketing automation — M3 creative orchestration

Status: code implemented; 19 fixture tests passed; application builds and staging acceptance pending.

## Owner workflow

HQ > Marketing > choose owned Brand Kit > complete and save product brief > select M2 calendar dates and destinations > Creative studio. Pick a calendar item, 30-second or extended 60-second duration, one of three original product-specific hooks, and one exact fact line from the saved brief. Generate a six-beat portrait storyboard (hook, problem, solution, demo, payoff, CTA). The scene timeline is contiguous and totals exactly the selected duration. The narration and CTA use the selected language/templates and operator-confirmed fact/CTA verbatim; the chosen fact is not translated or independently verified. Hook variants use product-specific questions, relatable pain and a theme-linked curiosity question; the format/theme is carried into the visual plan, not an AI-optimized full script.

Preview a selected scene in a portrait layout with proposed overlay. Attach owned PNG/JPEG/WebP (up to 20 MiB) or MP4/WebM (up to 200 MiB) per scene; preview only via local object URL. Local file MIME/size/name checks are not file-content validation. No uploads or storage writes, and no provider calls. Mark media usage rights only after selection. Changing inputs marks the draft stale and blocks export until regenerated, which clears old local media selection and rights attestation. Nothing is approved.

Draft QA checks timeline, fact/CTA exactness, local media metadata and demo presence, owner rights attestation, approximate narration fit, language and overlay length. Human review required for claims, authentic media, actual caption timing, language/pronunciation, destination and final render. Imported or tampered JSON must not be trusted by any future privileged worker; revalidate kit ownership, revision, facts, assets and approval.

Export unapproved JSON creative draft (brief snapshot, kit/revision, platform intentions, exact scene timeline, narration, caption, cover, media manifest and findings) and SRT draft subtitles with scene-level timecodes. Media bytes are not included, and local file names are not durable identifiers; the actual owned assets need upload/verification in M4. Existing promo-video scene shape is available in promoSceneHandoff for future integration; the existing hidden promo feature and paid server functionality are unchanged. These exports are planning inputs, not a rendered video, synchronized captions, completed review, queued post or publishing approval. The plan is session-only unless exported.

## Verification

Node 24: `node --test hq/tests/*.node-test.ts` — 19/19 passed (6 M3 + 13 M1/M2 regressions). M3 fixture tests cover all four products, both languages, both runtimes, six contiguous scenes, quote-exact fact and CTA, three hooks, invalid release/goal, wrong calendar/product/CTA, URL and duration rejection, media validation, QA blockers/review, SRT and promo scene handoff. No paid provider calls. M2 Vercel statuses for both apps were success when M3 started.

Full HQ/root dependency install, typecheck, lint, application build and browser QA not executed locally (dependencies unavailable). Required staged acceptance: verify route/HQ build; select saved brief and calendar, test Telugu/English script review and realistic speech duration; select genuine sample images/clips, verify browser preview and URL cleanup; confirm stale draft export disabled after option changes; verify actual SRT import and JSON contents; verify current owner checks/brief gating and regression on existing HQ, Research and publishing. No new DB schema, secrets, credit/pricing changes, messages, social posts or production deployment were initiated. Configured GitHub previews may run automatically.

## Next

M4 durable generation/render orchestration: persistent campaign/asset records and validated upload, owner authorization, cost/credit preflight, gated provider calls, job lifecycle/idempotency and durable render, actual audio/subtitle alignment and final video inspection. M5 exact-version approval and publishing still required. No paid generation or authorization bypass is introduced by M3.
