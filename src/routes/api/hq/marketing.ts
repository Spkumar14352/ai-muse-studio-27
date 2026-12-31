import { createFileRoute } from "@tanstack/react-router";
import { marketingReadiness, readMarketingBody } from "@/lib/hq/marketing-readiness.server";
import { getUserIdFromRequest } from "@/lib/route-auth.server";
import { parseProfile, readProfile, mergeProfile, matchingProduct, type Catalog } from "../../../../hq/src/marketing-profile";

import { summarizeReport, type ResearchReport } from "../../../../hq/src/campaign-intelligence";

const DEFAULT_ORIGINS = [
  "https://hq.prodxstore.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const extra = (process.env.HQ_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...DEFAULT_ORIGINS, ...extra].includes(origin) ? origin : null;
}

function json(request: Request, body: unknown, status = 200): Response {
  const origin = allowedOrigin(request);
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    },
  });
}


export const Route = createFileRoute("/api/hq/marketing")({
  server: { handlers: {
    OPTIONS: async ({ request }) => {
      const origin = allowedOrigin(request);
      return new Response(null, { status: origin ? 204 : 403, headers: origin ? {
        "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, content-type", Vary: "Origin",
      } : {} });
    },
    // Dedicated machine-readable report only. Separate secret and role check; it cannot invoke POST actions.
    GET: async ({ request }) => {
      if(request.headers.has("origin")||new URL(request.url).search) return json(request,{ok:false,error:"Forbidden"},403);
      try {
        const {reportOwner,getDailyPilotReport}=await import("@/lib/hq/daily-pilot-report.server");
        const owner=reportOwner(request.headers.get("authorization"));
        if(!owner)return json(request,{ok:false,error:"Unauthorized"},401);
        const core=await import("@/lib/agents/core.server");
        const result=await getDailyPilotReport(await core.admin(),owner);
        return json(request,result.body,result.status);
      } catch { return json(request,{ok:false,error:"Daily report unavailable"},503); }
    },
    POST: async ({ request }) => {
      const fail = (error: string, status = 400) => json(request, { ok: false, error }, status);
      if (request.headers.has("origin") && !allowedOrigin(request)) return fail("Origin not allowed", 403);
      try {
        const userId = await getUserIdFromRequest(request);
        if (!userId) return fail("Unauthorized", 401);
        const core = await import("@/lib/agents/core.server");
        const db = await core.admin();
        const { data: isAdmin, error: roleError } = await db.rpc("has_role", { _user_id: userId, _role: "admin" });
        if (roleError || isAdmin !== true) return fail("Forbidden", 403);
        const parsed = await readMarketingBody(request);
        if (!parsed.ok) return fail(parsed.error, parsed.status);
        const body = parsed.body as { action?: string; kitId?: string; revision?: string; profile?: unknown };
        if (typeof body.action !== "string" || !["readiness", "list", "save", "research", "render-availability", "render-list", "render-submit", "render-status", "render-cancel", "render-retry", "media-quote", "media-generate", "media-status", "approval-list", "approval-detail", "approval-acceptance", "approval-live-pilot", "pilot-daily-report", "approval-campaign-record", "approval-campaign-remove", "approval-publish-status", "approval-publish-start", "approval-publish-continue", "approval-submit", "approval-approve", "approval-request-changes", "approval-reject", "approval-revoke", "social-list", "social-verify", "schedule-list", "schedule-options", "schedule-create", "schedule-run", "schedule-cancel", "schedule-auto-enable", "schedule-auto-disable", "analytics-list", "analytics-record", "analytics-remove"].includes(body.action ?? "")) return fail("Unknown action");
        if(body.action==="pilot-daily-report"){
          const {getDailyPilotReport}=await import("@/lib/hq/daily-pilot-report.server");
          const result=await getDailyPilotReport(db,userId);
          return json(request,result.body,result.status);
        }
        if (body.action === "readiness") return json(request, { ok: true, ...marketingReadiness(userId) });
        if (body.action?.startsWith("analytics-")) {
          const { marketingAnalytics } = await import("@/lib/hq/marketing-analytics.server");
          const result = await marketingAnalytics(db, userId, body as Record<string, unknown>);
          return json(request, result.body, result.status);
        }
        if (body.action?.startsWith("social-")) {
          const { marketingSocial } = await import("@/lib/hq/marketing-social.server");
          const result = await marketingSocial(db, userId, body as Record<string, unknown>);
          return json(request, result.body, result.status);
        }
        const [businesses, products, mappings] = await Promise.all([
          db.from("hq_businesses").select("id,name,status").order("name"),
          db.from("pxs_products").select("id,name").order("name"),
          db.from("hq_product_business").select("product_id,business_id"),
        ]);
        if (businesses.error || products.error || mappings.error) return fail("Could not load product registry", 500);
        const map = new Map<string, string>(((mappings.data ?? []) as { product_id: string; business_id: string }[]).map(row => [row.product_id, row.business_id]));
        const catalog = {
          businesses: (businesses.data ?? []) as Catalog["businesses"],
          products: ((products.data ?? []) as { id: string; name: string }[]).map(row => ({ id: row.id, name: row.name, businessId: map.get(row.id) ?? "prodx-digital" })),
        };
        if (body.action?.startsWith("approval-") || body.action?.startsWith("schedule-")) {
          const { marketingApproval } = await import("@/lib/hq/marketing-approval.server");
          const result = await marketingApproval(db, userId, body as Record<string, unknown>, catalog);
          return json(request, result.body, result.status);
        }
        if (body.action?.startsWith("media-")) {
          const { marketingMedia } = await import("@/lib/hq/marketing-media.server");
          const result = await marketingMedia(db, userId, body as Record<string, unknown>, catalog, request);
          return json(request, result.body, result.status);
        }
        if (body.action?.startsWith("render-")) {
          const { marketingRender } = await import("@/lib/hq/marketing-render.server");
          const result = await marketingRender(db, userId, body as Record<string, unknown>, catalog);
          return json(request, result.body, result.status);
        }
        if (body.action === "list") {
          const kits = await db.from("brand_kits").select("id,name,metadata,updated_at,primary_color,secondary_color").eq("user_id", userId).order("name");
          if (kits.error) return fail("Could not load brand kits", 500);
          const result: Catalog = { ...catalog, kits: ((kits.data ?? []) as (Omit<Catalog["kits"][number], "profile" | "referenceCount"> & { metadata: unknown })[]).map(k => {
            const meta = k.metadata as { referenceImages?: unknown; referenceDocs?: unknown } | null;
            return { id: k.id, name: k.name || "Unnamed kit", updated_at: k.updated_at, profile: readProfile(k.metadata),
              primary_color: k.primary_color, secondary_color: k.secondary_color,
              referenceCount: (Array.isArray(meta?.referenceImages) ? meta.referenceImages.length : 0)
                + (Array.isArray(meta?.referenceDocs) ? meta.referenceDocs.length : 0) };
          }) };
          return json(request, { ok: true, ...result });
        }
        // Reuse saved research only: no provider calls, no new credits, owner-scoped.
        if (body.action === "research") {
          if (typeof body.kitId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.kitId) || typeof body.revision !== "string") return fail("Invalid brand kit");
          const { data: kit, error: kitError } = await db.from("brand_kits").select("metadata,updated_at").eq("id", body.kitId).eq("user_id", userId).maybeSingle();
          if (kitError) return fail("Could not load selected kit", 500);
          if (!kit) return fail("Brand kit not found", 404);
          if (kit.updated_at !== body.revision) return fail("Brief changed. Reload before planning.", 409);
          const profile = readProfile(kit.metadata);
          if (!profile || matchingProduct(profile, catalog)) return fail("Save a valid product brief first");
          const { data: reports, error: researchError } = await db.from("research_reports")
            .select("id,topic,created_at,sources,findings").eq("user_id", userId)
            .order("created_at", { ascending: false }).limit(20);
          if (researchError) return fail("Could not load saved research reports", 500);
          return json(request, { ok: true, reports: ((reports ?? []) as unknown[]).map(summarizeReport).filter((r): r is ResearchReport => r !== null) });
        }
        const profile = parseProfile(body.profile);
        if (!profile || typeof body.kitId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.kitId) || typeof body.revision !== "string") return fail("Invalid draft or brand kit");
        const mapping = matchingProduct(profile, catalog);
        if (mapping) return fail(mapping);
        const { data: kit, error: kitError } = await db.from("brand_kits").select("id,metadata,updated_at").eq("user_id", userId).eq("id", body.kitId).maybeSingle();
        if (kitError) return fail("Could not load selected kit", 500);
        if (!kit) return fail("Brand kit not found", 404);
        if (kit.updated_at !== body.revision) return fail("Draft changed. Reload before editing.", 409);
        const previous = readProfile(kit.metadata);
        if (previous && previous.productKey !== profile.productKey) return fail("This kit belongs to another product; use a dedicated kit.", 409);
        const { data: saved, error: saveError } = await db.from("brand_kits")
          .update({ metadata: mergeProfile(kit.metadata, profile) } as never)
          .eq("id", kit.id).eq("user_id", userId).eq("updated_at", kit.updated_at).select("id,updated_at").maybeSingle();
        if (saveError) return fail("Could not save draft", 500);
        if (!saved) return fail("Draft changed. Reload before editing.", 409);
        return json(request, { ok: true, revision: saved.updated_at, profile });
      } catch (e) {
        return e instanceof SyntaxError ? fail("Invalid JSON") : fail("Marketing request failed", 500);
      }
    },
  } },
});




