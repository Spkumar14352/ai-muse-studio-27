import test from "node:test";
import assert from "node:assert/strict";
import { buildCalendar, CHANNELS, estimateCost, istDate, ownerObservation, parseRupees, sourceUrl, summarizeReport, validDate } from "../src/campaign-intelligence.ts";
import { PRODUCTS, template } from "../src/marketing-profile.ts";
const fixture = { id: "report-1", topic: "Fixture", created_at: "2026-12-29T12:00:00Z", sources: ["youtube_data_api:v3", "ai_estimate:v2"], findings: {
  evidenceMode: "mixed", generatedAt: "2026-12-29T11:59:00Z", similarContent: [
    { platform: "YouTube", title: "Fixture video", url: "https://www.youtube.com/watch?v=abcdef01234", metric: "12K views" },
    { platform: "YouTube", title: "Duplicate", url: "https://youtu.be/abcdef01234", metric: "12K views" },
    { platform: "YouTube", title: "No metric", url: "https://www.youtube.com/watch?v=abcdef01235", metric: "0 views" },
    { platform: "Instagram", title: "Wrong platform", url: "https://www.youtube.com/watch?v=abcdef01236", metric: "1M views" },
    { platform: "YouTube", title: "Bad link", url: "https://example.com/watch?v=abcdef01234", metric: "3M views" },
  ], actionable: { hooks: ["Example hook", 10] },
} };
test("saved evidence requires source marker, mode, timestamp and valid video URL", () => {
  const r = summarizeReport(fixture)!;
  assert.equal(r.mode, "mixed"); assert.equal(r.evidence.length, 2);
  assert.equal(r.evidence[0].metric, "12K views"); assert.equal(r.evidence[1].metric, null);
  assert.equal(r.evidence[0].observedAt, "2026-12-29T11:59:00.000Z");
  assert.equal(r.evidence[0].mode, "saved_youtube_snapshot");
  assert.deepEqual(r.ideas, ["Example hook"]);
  assert.equal(summarizeReport({...fixture, sources: []})?.evidence.length, 0);
  assert.equal(summarizeReport({...fixture, findings: {...fixture.findings, evidenceMode: "ai_estimate"}})?.mode, "ai_estimate");
  assert.equal(summarizeReport({...fixture, findings: {...fixture.findings, generatedAt: "invalid"}})?.evidence.length, 0);
  assert.equal(summarizeReport(null), null);
});
test("unsupported and misleading URL forms rejected, tracking stripped", () => {
  for (const u of ["javascript:alert(1)", "http://youtube.com/watch?v=abcdef01234", "https://youtube.com.evil.test/watch?v=abcdef01234", "https://user@youtube.com/watch?v=abcdef01234", "https://youtube.com/watch?v=short"]) assert.equal(sourceUrl(u, "youtube"), null);
  assert.equal(sourceUrl("https://youtube.com/shorts/abcdef01234?si=track", "youtube"), "https://www.youtube.com/watch?v=abcdef01234");
  assert.equal(sourceUrl("https://www.instagram.com/reel/Ab_c/?igsh=track", "instagram"), "https://www.instagram.com/reel/Ab_c/");
  assert.equal(sourceUrl("https://instagram.com/accounts/login/", "instagram"), null);
});
test("owner observations remain unverified and cannot have future dates", () => {
  const url = "https://instagram.com/reel/abc/";
  const o = ownerObservation("instagram", url, "2026-12-29", "Fast opening", "2026-12-30")!;
  assert.equal(o.mode, "owner_observation"); assert.equal(o.metric, null);
  assert.equal(ownerObservation("instagram", url, "2026-12-31", "note", "2026-12-30"), null);
  assert.equal(ownerObservation("instagram", url, "2026-02-30", "note", "2026-12-30"), null);
  assert.equal(ownerObservation("instagram", url, "2026-12-29", " ", "2026-12-30"), null);
});
test("30 unique days and 30 format/theme pairs across year boundary, correct product and CTA", () => {
  for (const key of Object.keys(PRODUCTS) as (keyof typeof PRODUCTS)[]) {
    for (const language of ["en", "te"] as const) {
      const p = {...template(key), language, cta: "Fixture CTA", destination: "https://example.com"};
      const rows = buildCalendar(p, "2026-12-30", [...CHANNELS]);
      assert.equal(rows.length, 30); assert.equal(new Set(rows.map(r => r.date)).size, 30);
      assert.equal(rows[29].date, "2027-01-28"); assert.equal(new Set(rows.map(r => r.theme + r.format)).size, 30);
      assert.ok(rows.every(r=>r.productKey===key && r.language===language && r.cta===p.cta && r.status==="draft" && r.seconds===30));
      if (language === "te") assert.ok(rows.every(r=>/[ఀ-౿]/.test(r.hook)));
    }
  }
});
test("invalid dates/platforms rejected; IST changes at local midnight", () => {
  assert.equal(validDate("2026-02-29"), false); assert.equal(validDate("2028-02-29"), true);
  assert.throws(()=>buildCalendar(template("creatorflow"), "2026-02-30", [...CHANNELS]));
  assert.throws(()=>buildCalendar(template("creatorflow"), "2026-12-30", []));
  assert.equal(istDate(new Date("2026-12-30T18:29:59Z")), "2026-12-30");
  assert.equal(istDate(new Date("2026-12-30T18:30:00Z")), "2026-12-31");
});
test("budget is exact INR paise, missing inputs never estimated", () => {
  assert.equal(parseRupees("12.05"), 1205); assert.equal(parseRupees("0"), 0);
  for (const v of ["", "-1", "1e3", "NaN", "1.123", "1,000"]) assert.equal(parseRupees(v), null);
  assert.deepEqual(estimateCost("12.05", "361.50", 30), {perVideoPaise:1205,budgetPaise:36150,totalPaise:36150,videos:30,withinBudget:true});
  assert.equal(estimateCost("12.05","361.49",30)?.withinBudget,false);
  assert.equal(estimateCost("","5000",30),null); assert.equal(estimateCost("1","5000",31),null);
});
