# M8 — Audience campaign pilot (no live posting)
## Scope
M7 merged before development. M8 implements a three-reel campaign planning pack in HQ > Marketing > Campaign intelligence using a saved, valid owned product brief. There is no new database schema, provider, credit purchase, OAuth connection, cron activation, or actual posting. Existing M5/M6 approval and dry-run controls remain unchanged.

The pilot selects days 1, 8 and 13 of the existing 30-day calendar with distinct hooks and up to three verified facts from the saved brief. Each selection is built with the same calendar/creative primitives used by the hosted render route. It preserves kit/revision, language, release, selected destinations and CTA; the pilot pack is a JSON draft, not a render import or schedule. It resets its attestation on kit/revision/date/channel changes. Operator must recreate the explicit day/hook/fact selection in Creative Studio, upload licensed assets, and follow the existing render/approval flow. No generation or API call is triggered by exporting the pack. Metrics stay null/unreported. Operator-entered budget is not a provider-cost guarantee.

## Pilot priorities
| Product | Goal after owner re-verification | Required evidence |
|---|---|---|
| AI Business Automation Blueprint | Sales | Active Store mapping, current offer and functioning landing/checkout, actual product preview |
| Shubhodayam | Beta tester recruitment | Current Play Console test status, eligibility and correct opt-in link |
| ProdX Split | Pre-launch awareness | Current preview screens and truthful release status |
| CreatorFlow AI | Awareness | Current screenshots of available functionality |

First choice is the eBook. The owner's existing Mission 10 launch kit (23 Dec 2026) and Product_Description.md (9 Dec 2026) describe the product and audience; the known public promotional artwork is in Spkumar14352/ProdxStore-Store, pay/assets/blueprint-bundle-v1.webp, blob ab1353439aeed883711209cec5aa79dc8f196307. Artwork inspected: 20 workflow guides, 50 AI prompts, 10 agent templates, 10 n8n JSON starters. These are artwork claims; the operator must reverify the current bundle before release. The live landing page could not be verified, so no price, discount, earnings, deadline, live checkout claim, or current availability is promoted. No paid product PDF or private customer information is included in the draft preview.

## Offline concrete draft
A 30-second silent portrait cut of the first eBook concept uses the reviewed existing promotional artwork with original static typography and captions:
- 0–3s hook: Which task do you repeat every day?
- 3–8s process: identify a task, draft and human review.
- 8–14s product cover and 20 workflow guides.
- 14–20s product bundle and prompt/agent templates.
- 20–25s n8n starters and setup caveat.
- 25–30s cover and landing domain, not a confirmed checkout.
The draft is intentionally marked NOT APPROVED. It has no synthetic voice, copyrighted music, or actual narrated demonstration. It is a silent preview of copy and asset placement, not the final finished reel. Reproduce offline from the exact existing asset:
```sh
python scripts/marketing/blueprint_pilot_preview.py /path/to/blueprint-bundle-v1.webp /path/to/preview.mp4
```
Requires Pillow, FFmpeg and DejaVu Sans. No provider calls. The script refuses a different image hash to prevent unsupported product artwork claims.

## Acceptance sequence
1. Confirm product facts and current destination in HQ; select actual mapped Store product and release status; save the brief.
2. Choose an IST calendar start, channels, and inspect the three draft concepts. Export only after reviewing the brief. Choose one concept and use its day, 30s duration, hook and fact in Creative Studio.
3. Attach owned visuals, narration if desired, and licensed audio only if desired. Review actual output. Preview must not be confused with final product/offer verification.
4. Submit the exact hosted render to approval, approve/reject after viewing, create a manual dry-run schedule with the correct test destination, then simulate. Check approval invalidation and no duplicate execution. No actual post is sent.
5. Confirm external analytics remain unknown. Only enter manually verified external metrics if a real post later occurs separately. Never convert a simulated attempt to a sale, impressions or a live published post.

Local HQ tests: 74 passing (70 previous + 4 M8). Regression covers source engine equivalence, all product/locale bindings, unknown metrics, compatibility and invalid input. The actual local silent draft is separate from hosted render/approval; live authenticated workflow, channel account authorization, live CTA/checkout, final creative review and publication approval remain operator tasks.

Offline preview verified via ffprobe: H.264, 1080×1920, 30 fps, exactly 30 seconds/900 frames, 511010 bytes, no audio stream. Checked representative frames from all six scenes for readability and layout. A human must still verify the updated offer and destination, add genuine demonstration footage/narration if needed, and approve final playback.
