import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const ORIGIN = "https://qg.valexboutique.store";
const PROJECT_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(PROJECT_URL, SERVICE_KEY, { auth: { persistSession: false } });

const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function safeText(value: unknown, max = 120): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function getModelList(payload: any): string[] {
  const items = payload?.data ?? payload?.models ?? payload?.result ??
    payload?.providers?.opencode?.models ?? payload?.providers?.["opencode-zen"]?.models;
  if (Array.isArray(items)) return items.map((item: any) => safeText(
    typeof item === "string" ? item : (item?.id || item?.name || item?.model), 100,
  )).filter(Boolean).slice(0, 5);
  if (items && typeof items === "object") return Object.keys(items).slice(0, 5).map((name) => safeText(name, 100));
  return [];
}
function countModels(payload: any): number | null {
  const items = payload?.data ?? payload?.models ?? payload?.result ??
    payload?.providers?.opencode?.models ?? payload?.providers?.["opencode-zen"]?.models;
  if (Array.isArray(items)) return items.length;
  if (items && typeof items === "object") return Object.keys(items).length;
  return null;
}
function providerStatus(status: number): string {
  if (status === 401 || status === 403) return "invalid_or_forbidden";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "provider_error";
  return "unavailable";
}
async function fetchJson(url: string, requestHeaders: Record<string, string>, timeout = 7000) {
  const response = await fetch(url, { headers: requestHeaders, signal: AbortSignal.timeout(timeout) });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}
async function testList(
  keys: string[],
  url: string,
  headerForKey: (key: string) => Record<string, string> = (key) => ({ Authorization: "Bearer " + key, Accept: "application/json" }),
) {
  if (!keys.length) return { status: "missing_key", model_count: null, http_status: null, checked: false };
  let lastStatus = "unavailable";
  let httpStatus: number | null = null;
  for (const key of keys) {
    try {
      const { response, payload } = await fetchJson(url, headerForKey(key));
      httpStatus = response.status;
      if (response.ok) return { status: "connected", model_count: countModels(payload), models: getModelList(payload), http_status: response.status, checked: true };
      lastStatus = providerStatus(response.status);
      if (response.status !== 401 && response.status !== 403) break;
    } catch (_) {
      lastStatus = "timeout_or_unavailable";
    }
  }
  return { status: lastStatus, model_count: null, http_status: httpStatus, checked: true };
}
function keyList(secrets: Record<string, string>, names: string[]): string[] {
  return names.map((name) => secrets[name]).filter((value) => typeof value === "string" && value.length > 10);
}
async function loadSecrets() {
  const names = [
    "gemini", "gemini_old", "google_2", "groq", "groq_2", "groq_3", "groq_api_key", "mistral", "mistral_2", "mistral_3",
    "openrouter", "openrouter_credits_management_key", "nvidia", "sambanova", "cloudflare_account", "cloudflare_token", "cloudflare_analytics_read_token",
    "cloudflare_account_2", "cloudflare_token_2_id", "cloudflare_token_3", "cloudflare_token_3_id",
    "siliconflow", "zai", "opencode", "opencode_api_key", "tavily", "serper", "exa",
    "firecrawl", "firecrawl_2", "jina", "assemblyai", "deepgram", "deepgram_2", "elevenlabs",
    "pixabay", "unsplash", "pollinations", "chutes", "cohere", "hf", "ocrspace", "geoapify",
  ];
  const { data, error } = await admin.rpc("vault_get", { p_names: names });
  if (error) throw new Error("vault_read_failed");
  return (data || {}) as Record<string, string>;
}
async function requireQG(request: Request) {
  if (request.headers.get("origin") !== ORIGIN) return { error: json({ error: "Origin QG non autorisée." }, 403) };
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) return { error: json({ error: "Session requise." }, 401) };
  const userClient = createClient(PROJECT_URL, ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const [{ data: userData, error: userError }, { data: isAdmin }, { data: aal }] = await Promise.all([
    userClient.auth.getUser(token),
    userClient.rpc("is_admin"),
    userClient.rpc("current_aal"),
  ]);
  if (userError || !userData?.user) return { error: json({ error: "Session invalide ou expirée." }, 401) };
  if (isAdmin !== true || aal !== "aal2") return { error: json({ error: "Accès réservé au QG administrateur avec MFA AAL2." }, 403) };
  const { data: profile } = await admin.from("profiles").select("is_blocked").eq("id", userData.user.id).maybeSingle();
  if (profile?.is_blocked) return { error: json({ error: "Compte bloqué." }, 403) };
  return { userId: userData.user.id, userClient };
}

const TRAFFIC_QUERY = [
  "query QGTraffic($zoneTag: string, $filter: ZoneHttpRequestsAdaptiveGroupsFilter_InputObject) {",
  " viewer { zones(filter: { zoneTag: $zoneTag }) {",
  "  summary: httpRequestsAdaptiveGroups(limit: 1, filter: $filter) { count sum { visits edgeResponseBytes } }",
  "  countries: httpRequestsAdaptiveGroups(limit: 15, orderBy: [count_DESC], filter: $filter) { count sum { visits } dimensions { clientCountryName } }",
  "  devices: httpRequestsAdaptiveGroups(limit: 10, orderBy: [count_DESC], filter: $filter) { count dimensions { clientDeviceType } }",
  "  pages: httpRequestsAdaptiveGroups(limit: 30, orderBy: [count_DESC], filter: $filter) { count sum { visits } dimensions { clientRequestPath } }",
  "  browsers: httpRequestsAdaptiveGroups(limit: 12, orderBy: [count_DESC], filter: $filter) { count dimensions { userAgentBrowser } }",
  "  systems: httpRequestsAdaptiveGroups(limit: 12, orderBy: [count_DESC], filter: $filter) { count dimensions { userAgentOs } }",
  "  daily: httpRequestsAdaptiveGroups(limit: 32, orderBy: [date_ASC], filter: $filter) { count sum { visits } dimensions { date } }",
  " } }",
  "}",
].join("\n");

async function traffic(daysValue: unknown, userClient: any) {
  const days = Math.max(1, Math.min(30, Math.floor(Number(daysValue) || 30)));
  const until = new Date();
  until.setUTCHours(0, 0, 0, 0);
  until.setUTCDate(until.getUTCDate() + 1);
  const since = new Date(until.getTime() - days * 86400000);

  // First-party analytics is independent of Cloudflare's Analytics API token.
  // Always retrieve it, even when Cloudflare zone.analytics.read is missing.
  const { data: firstParty, error: activityError } = await userClient.rpc("admin_qg_activity_traffic", {
    p_since: since.toISOString(),
    p_until: until.toISOString(),
  });
  if (activityError) throw new Error("activity_telemetry_read_failed");

  let cloudflare: any = {
    status: "unavailable",
    error: "cloudflare_analytics_credentials_missing",
    requests: null,
    visits: null,
    response_bytes: null,
    countries: [],
    devices: [],
    pages: [],
    browsers: [],
    systems: [],
    daily: [],
    required_permission: "Zone Analytics Read",
  };

  try {
    const secrets = await loadSecrets();
    const token = secrets.cloudflare_analytics_read_token || secrets.cloudflare_token_3 || secrets.cloudflare_token;
    const accountId = secrets.cloudflare_token_3_id || secrets.cloudflare_account_2 || secrets.cloudflare_account;
    if (!token || !accountId) throw new Error("cloudflare_analytics_credentials_missing");

    const filter = {
      datetime_geq: since.toISOString(),
      datetime_lt: until.toISOString(),
      requestSource: "eyeball",
      clientRequestHttpHost: "valexboutique.store",
    };
    const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: TRAFFIC_QUERY, variables: { zoneTag: "ce5b0e54f1451c64d5b7dcd8760fde68", filter } }),
      signal: AbortSignal.timeout(15000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.errors?.length) {
      const message = safeText(payload?.errors?.[0]?.message || ("Cloudflare HTTP " + response.status), 200);
      if (/zone\.analytics\.read|does not have permission/i.test(message)) {
        throw new Error("cloudflare_analytics_permission_missing");
      }
      throw new Error("cloudflare_analytics_failed:" + message);
    }
    const zone = payload?.data?.viewer?.zones?.[0];
    if (!zone) throw new Error("cloudflare_analytics_empty");
    const summary = zone.summary?.[0] || {};
    const mapRows = (items: any[], dimension: string, includeVisits = false) =>
      (items || []).map((item: any) => ({
        name: safeText(item?.dimensions?.[dimension] || "Inconnu", 160),
        requests: Number(item?.count || 0),
        ...(includeVisits ? { visits: Number(item?.sum?.visits || 0) } : {}),
      }));
    const pages = mapRows(zone.pages, "clientRequestPath", true)
      .filter((item) => Number(item.visits || 0) > 0 && item.name.startsWith("/"))
      .slice(0, 20);
    cloudflare = {
      status: "connected",
      error: null,
      required_permission: "Zone Analytics Read",
      requests: Number(summary.count || 0),
      visits: Number(summary.sum?.visits || 0),
      response_bytes: Number(summary.sum?.edgeResponseBytes || 0),
      countries: mapRows(zone.countries, "clientCountryName", true),
      devices: mapRows(zone.devices, "clientDeviceType"),
      pages,
      browsers: mapRows(zone.browsers, "userAgentBrowser"),
      systems: mapRows(zone.systems, "userAgentOs"),
      daily: (zone.daily || []).map((item: any) => ({
        date: safeText(item?.dimensions?.date, 20),
        requests: Number(item?.count || 0),
        visits: Number(item?.sum?.visits || 0),
      })),
    };
  } catch (error) {
    const message = safeText((error as Error)?.message || error, 220);
    cloudflare = {
      ...cloudflare,
      status: message === "cloudflare_analytics_permission_missing" ? "permission_missing" : "unavailable",
      error: message,
    };
  }

  return {
    generated_at: new Date().toISOString(),
    days,
    since: since.toISOString(),
    until: until.toISOString(),
    cloudflare,
    first_party: firstParty || {
      recorded_events: 0, session_ids: 0, sources: [], referrers: [], campaigns: [], mediums: [], pages: [],
      attribution_note: "Aucune donnée first-party disponible pour cette période.",
    },
  };
}

type ProviderDef = {
  id: string; label: string; family: string; key_names: string[]; extra_key_names?: string[];
  route: boolean; endpoint?: string; header?: string; quota_endpoint?: boolean; read_only_check?: boolean;
};

function dateInHaiti() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Port-au-Prince", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (key: string) => parts.find((part) => part.type === key)?.value || "00";
  return get("year") + "-" + get("month") + "-" + get("day");
}

async function aiHealth(userClient: any) {
  const secrets = await loadSecrets();
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data: logs, error: logError } = await admin
    .from("ai_log")
    .select("provider,ok,created_at")
    .gte("created_at", since30)
    .limit(10000);
  if (logError) throw new Error("ai_usage_read_failed");
  const usage = new Map<string, { calls: number; failures: number; last_used: string | null }>();
  for (const log of logs || []) {
    const key = String(log.provider || "non_identifié").split(":")[0];
    const item = usage.get(key) || { calls: 0, failures: 0, last_used: null };
    item.calls++;
    if (log.ok === false) item.failures++;
    if (!item.last_used || String(log.created_at) > item.last_used) item.last_used = String(log.created_at);
    usage.set(key, item);
  }

  const defs: ProviderDef[] = [
    { id: "gemini", label: "Google Gemini", family: "Texte · Vision", key_names: ["gemini", "gemini_old"], extra_key_names: ["google_2"], route: true, endpoint: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", header: "google" },
    { id: "groq", label: "Groq", family: "Texte · LLM", key_names: ["groq", "groq_2", "groq_3"], extra_key_names: ["groq_api_key"], route: true, endpoint: "https://api.groq.com/openai/v1/models" },
    { id: "mistral", label: "Mistral", family: "Texte · LLM", key_names: ["mistral", "mistral_2", "mistral_3"], route: true, endpoint: "https://api.mistral.ai/v1/models" },
    { id: "openrouter", label: "OpenRouter", family: "Texte · LLM multi-modèles", key_names: ["openrouter"], route: true, endpoint: "https://openrouter.ai/api/v1/models", quota_endpoint: true },
    { id: "nvidia", label: "NVIDIA NIM", family: "Texte · LLM", key_names: ["nvidia"], route: true, endpoint: "https://integrate.api.nvidia.com/v1/models" },
    { id: "sambanova", label: "SambaNova", family: "Texte · LLM", key_names: ["sambanova"], route: true, endpoint: "https://api.sambanova.ai/v1/models" },
    { id: "cloudflare", label: "Cloudflare Workers AI", family: "Texte · Vision · Génération d’images", key_names: ["cloudflare_token_3", "cloudflare_token"], route: true },
    { id: "siliconflow", label: "SiliconFlow", family: "Texte · LLM", key_names: ["siliconflow"], route: true, endpoint: "https://api.siliconflow.cn/v1/models" },
    { id: "zai", label: "Z.ai", family: "Texte · LLM", key_names: ["zai"], route: true, endpoint: "https://api.z.ai/api/paas/v4/models" },
    { id: "opencode", label: "OpenCode Zen", family: "Texte · LLM", key_names: ["opencode", "opencode_api_key"], route: true, endpoint: "https://opencode.ai/console/api/v1/models" },
    { id: "tavily", label: "Tavily", family: "Recherche web", key_names: ["tavily"], route: true, read_only_check: false },
    { id: "serper", label: "Serper · Google Images", family: "Recherche web · Recherche d’images", key_names: ["serper"], route: true, read_only_check: false },
    { id: "exa", label: "Exa", family: "Recherche web", key_names: ["exa"], route: true, read_only_check: false },
    { id: "firecrawl", label: "Firecrawl", family: "Recherche · Extraction web", key_names: ["firecrawl", "firecrawl_2"], route: true, read_only_check: false },
    { id: "jina", label: "Jina AI", family: "Recherche · Extraction", key_names: ["jina"], route: true, read_only_check: false },
    { id: "assemblyai", label: "AssemblyAI", family: "Audio · Transcription", key_names: ["assemblyai"], route: false, read_only_check: false },
    { id: "deepgram", label: "Deepgram", family: "Audio · Transcription", key_names: ["deepgram", "deepgram_2"], route: false, read_only_check: false },
    { id: "elevenlabs", label: "ElevenLabs", family: "Audio · Voix générée", key_names: ["elevenlabs"], route: false, read_only_check: false },
    { id: "pixabay", label: "Pixabay", family: "Catalogue de médias · Images", key_names: ["pixabay"], route: true, read_only_check: false },
    { id: "unsplash", label: "Unsplash", family: "Catalogue de médias · Images", key_names: ["unsplash"], route: false, read_only_check: false },
    { id: "pollinations", label: "Pollinations", family: "Génération de médias", key_names: ["pollinations"], route: false, read_only_check: false },
    { id: "chutes", label: "Chutes", family: "Texte · LLM", key_names: ["chutes"], route: false, read_only_check: false },
    { id: "cohere", label: "Cohere", family: "Texte · Embeddings", key_names: ["cohere"], route: false, read_only_check: false },
    { id: "hf", label: "Hugging Face", family: "Modèles · Inférence", key_names: ["hf"], route: false, read_only_check: false },
    { id: "ocrspace", label: "OCR.Space", family: "OCR · Extraction de texte", key_names: ["ocrspace"], route: false, read_only_check: false },
    { id: "geoapify", label: "Geoapify", family: "Géocodage · Cartographie", key_names: ["geoapify"], route: false, read_only_check: false },
  ];

  const providers = await Promise.all(defs.map(async (def) => {
    let secretNames = def.key_names.filter((name) => typeof secrets[name] === "string" && secrets[name].length > 10);
    const extraSecretNames = (def.extra_key_names || []).filter((name) => typeof secrets[name] === "string" && secrets[name].length > 10);
    if (def.id === "cloudflare" && secrets.cloudflare_token_3) secretNames = ["cloudflare_token_3"];
    if (def.id === "opencode" && !secretNames.length && Deno.env.get("OPENCODE_API_KEY")) secretNames = ["OPENCODE_API_KEY"];
    const configured = secretNames.length > 0 || extraSecretNames.length > 0;
    const activeConfigured = secretNames.length > 0;
    let check: any = {
      status: activeConfigured ? "configured_not_tested" : (extraSecretNames.length ? "auxiliary_key_not_used_in_router" : "missing_key"),
      model_count: null, http_status: null, checked: false
    };
    let quota: any = null;

    if (activeConfigured && def.read_only_check !== false) {
      if (def.id === "cloudflare") {
        const token = secrets.cloudflare_token_3 || secrets.cloudflare_token;
        const accountId = secrets.cloudflare_token_3_id || secrets.cloudflare_account_2 || secrets.cloudflare_account;
        if (!accountId) {
          check = { status: "missing_account_id", model_count: null, http_status: null, checked: false };
        } else {
          try {
            const { response, payload } = await fetchJson(
              "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) + "/ai/models/search?per_page=5",
              { Authorization: "Bearer " + token, Accept: "application/json" },
            );
            check = response.ok && payload?.success !== false
              ? { status: "connected", model_count: Array.isArray(payload?.result) ? payload.result.length : null, http_status: response.status, checked: true }
              : { status: providerStatus(response.status), model_count: null, http_status: response.status, checked: true };
          } catch (_) {
            check = { status: "timeout_or_unavailable", model_count: null, http_status: null, checked: true };
          }
        }
      } else {
        const keys = keyList(secrets, def.key_names);
        if (def.id === "opencode" && !keys.length && Deno.env.get("OPENCODE_API_KEY")) keys.push(Deno.env.get("OPENCODE_API_KEY")!);
        check = await testList(keys, def.endpoint!, (key): Record<string, string> =>
          def.header === "google"
            ? { "x-goog-api-key": key, Accept: "application/json" }
            : { Authorization: "Bearer " + key, Accept: "application/json" });
        if (def.quota_endpoint && check.status === "connected") {
          try {
            const key = secrets.openrouter;
            const { response, payload } = await fetchJson("https://openrouter.ai/api/v1/key", { Authorization: "Bearer " + key, Accept: "application/json" });
            if (response.ok && payload?.data) {
              const d = payload.data;
              quota = {
                source: "OpenRouter GET /api/v1/key",
                usage_usd: Number(d.usage || 0),
                usage_daily_usd: Number(d.usage_daily || 0),
                usage_weekly_usd: Number(d.usage_weekly || 0),
                usage_monthly_usd: Number(d.usage_monthly || 0),
                limit_usd: d.limit === null ? null : Number(d.limit),
                remaining_usd: d.limit_remaining === null ? null : Number(d.limit_remaining),
                limit_reset: d.limit_reset || null,
                free_model_daily_requests: d.free_model_daily_requests || null,
                budgets: Array.isArray(d.budgets) ? d.budgets.slice(0, 8).map((b: any) => ({
                  scope: safeText(b.scope, 80),
                  limit_usd: Number(b.limit_usd || 0),
                  spend_usd: Number(b.spend_usd || 0),
                  remaining_usd: Number(b.remaining_usd || 0),
                  reset_interval: b.reset_interval || null,
                  resets_at: b.resets_at || null,
                })) : [],
                effective_budget: d.effective_budget ? {
                  scope: safeText(d.effective_budget.scope, 80),
                  limit_usd: Number(d.effective_budget.limit_usd || 0),
                  spend_usd: Number(d.effective_budget.spend_usd || 0),
                  remaining_usd: Number(d.effective_budget.remaining_usd || 0),
                  resets_at: d.effective_budget.resets_at || null,
                } : null,
              };
            } else {
              quota = { status: providerStatus(response.status), source: "OpenRouter /api/v1/key" };
            }
            // Account-wide credits require a separate Management API key;
            // a standard inference key must never be treated as an account balance credential.
            const managementKey = secrets.openrouter_credits_management_key;
            if (!managementKey) {
              quota = { ...quota, account_credits: { status: "management_key_missing" } };
            } else {
              try {
                const { response: creditsResponse, payload: creditsPayload } = await fetchJson(
                  "https://openrouter.ai/api/v1/credits",
                  { Authorization: "Bearer " + managementKey, Accept: "application/json" },
                );
                if (creditsResponse.ok && creditsPayload?.data) {
                  const totalCredits = Number(creditsPayload.data.total_credits || 0);
                  const totalUsage = Number(creditsPayload.data.total_usage || 0);
                  quota = {
                    ...quota,
                    account_credits: {
                      status: "available",
                      total_credits_usd: totalCredits,
                      total_usage_usd: totalUsage,
                      remaining_usd: Math.max(0, totalCredits - totalUsage),
                      source: "OpenRouter GET /api/v1/credits",
                    },
                  };
                } else {
                  quota = {
                    ...quota,
                    account_credits: {
                      status: providerStatus(creditsResponse.status),
                      source: "OpenRouter GET /api/v1/credits",
                    },
                  };
                }
              } catch (_) {
                quota = { ...quota, account_credits: { status: "unavailable", source: "OpenRouter GET /api/v1/credits" } };
              }
            }
          } catch (_) {
            quota = { status: "unavailable", source: "OpenRouter /api/v1/key" };
          }
        }
      }
    }

    const use = usage.get(def.id) || { calls: 0, failures: 0, last_used: null };
    const usageTracked = !["pixabay", "serper"].includes(def.id);
    const spendLimits: { remaining: number; limit: number }[] = [];
    if (quota?.remaining_usd != null && quota?.limit_usd != null && Number(quota.limit_usd) > 0) {
      spendLimits.push({ remaining: Number(quota.remaining_usd), limit: Number(quota.limit_usd) });
    }
    if (quota?.effective_budget?.remaining_usd != null && Number(quota.effective_budget.limit_usd) > 0) {
      spendLimits.push({ remaining: Number(quota.effective_budget.remaining_usd), limit: Number(quota.effective_budget.limit_usd) });
    }
    const quotaStatus = spendLimits.some((item) => item.remaining <= 0)
      ? "exhausted"
      : spendLimits.some((item) => item.remaining / item.limit <= 0.1)
        ? "low"
        : spendLimits.length ? "available" : "not_exposed";
    const freeDaily = quota?.free_model_daily_requests;
    const freeModelQuotaStatus = freeDaily?.remaining == null || Number(freeDaily.limit) <= 0
      ? "not_exposed"
      : Number(freeDaily.remaining) <= 0
        ? "exhausted"
        : Number(freeDaily.remaining) / Number(freeDaily.limit) <= 0.1
          ? "low"
          : "available";
    return {
      id: def.id, name: def.label, family: def.family, configured,
      credential_slots: secretNames.length, extra_credential_slots: extraSecretNames.length,
      in_router: def.route, status: check.status, quota_status: quotaStatus,
      free_model_quota_status: freeModelQuotaStatus,
      live_checked: check.checked, http_status: check.http_status,
      model_count: check.model_count, models: check.models || [],
      calls_30d: usageTracked ? use.calls : null, failures_30d: usageTracked ? use.failures : null,
      last_used: usageTracked ? use.last_used : null, quota,
    };
  }));

  const { data: internalQuota, error: quotaError } = await userClient.rpc("admin_qg_internal_quota_state");
  if (quotaError) throw new Error("internal_quota_read_failed");
  const briaCalls = Number(internalQuota?.bria_calls || 0);
  const providerWindows = internalQuota?.provider_windows || {};
  const rateDefinitions = [
    { id: "gemini_vision", name: "Gemini Vision", family: "Vision", limit: 40, window_seconds: 60 },
    { id: "pixabay", name: "Pixabay", family: "Images", limit: 80, window_seconds: 60 },
    { id: "google_images", name: "Google Images", family: "Recherche d’images", limit: 30, window_seconds: 60 },
  ];
  const rateWindows = rateDefinitions.map((definition) => {
    const current = providerWindows[definition.id] || {};
    const age = current.window_started_at ? Date.now() - new Date(current.window_started_at).getTime() : Number.POSITIVE_INFINITY;
    const used = age < definition.window_seconds * 1000 ? Number(current.requests || 0) : 0;
    return {
      name: definition.name, family: definition.family, used, limit: definition.limit,
      remaining: Math.max(0, definition.limit - used), window_seconds: definition.window_seconds,
      reset_at: age < definition.window_seconds * 1000 && current.window_started_at
        ? new Date(new Date(current.window_started_at).getTime() + definition.window_seconds * 1000).toISOString() : null,
    };
  });
  const discoveryDaily = internalQuota?.image_discovery_daily || { requests: 0, active_users: 0, max_user_requests: 0 };

  // Specific model pipelines that share provider credentials are explicit here,
  // so a model family is not mistaken for a separate paid API key.
  providers.push({
    id: "bria_background", name: "Bria · suppression de fond", family: "Vision · Détourage",
    configured: Boolean(secrets.cloudflare_token_3 || secrets.cloudflare_token),
    credential_slots: 0, extra_credential_slots: 0, in_router: false,
    status: "via_cloudflare_workers_ai", quota_status: "not_exposed",
    free_model_quota_status: "not_exposed", live_checked: false, http_status: null, model_count: null, models: [],
    calls_30d: null, failures_30d: null, last_used: null, quota: null,
  });
  providers.push({
    id: "flux_image", name: "FLUX.2 Klein 4B", family: "Génération d’images",
    configured: Boolean(secrets.cloudflare_token_3 || secrets.cloudflare_token),
    credential_slots: 0, extra_credential_slots: 0, in_router: false,
    status: "via_cloudflare_workers_ai", quota_status: "not_exposed",
    free_model_quota_status: "not_exposed", live_checked: false, http_status: null, model_count: null, models: [],
    calls_30d: null, failures_30d: null, last_used: null, quota: null,
  });

  return {
    generated_at: new Date().toISOString(),
    window_days: 30,
    providers,
    internal_quotas: {
      daily: [
        { name: "Détourage Bria", family: "Image", used: briaCalls, limit: 25, remaining: Math.max(0, 25 - briaCalls), reset: "Minuit · heure d’Haïti", note: "Compteur quotidien partagé avec FLUX.2 Klein ; plafond appliqué selon l’action." },
        { name: "Génération FLUX.2 Klein", family: "Image", used: briaCalls, limit: 20, remaining: Math.max(0, 20 - briaCalls), reset: "Minuit · heure d’Haïti", note: "Même compteur quotidien partagé avec Bria ; plafond appliqué selon l’action." },
        { name: "Recherche d’images catalogue", family: "Recherche visuelle", used: Number(discoveryDaily.max_user_requests || 0), limit: 12, remaining: Math.max(0,12-Number(discoveryDaily.max_user_requests || 0)), reset: "Minuit · heure d’Haïti", note: "Usage total : " + Number(discoveryDaily.requests || 0) + " recherches pour " + Number(discoveryDaily.active_users || 0) + " utilisateurs actifs aujourd’hui ; le restant affiché concerne l’utilisateur le plus sollicité." },
      ],
      rate_windows: rateWindows,
    },
    quota_note: "Un fournisseur peut avoir une clé configurée sans exposer son quota restant via une API de lecture. Dans ce cas le quota reste « non communiqué » et n’est jamais inventé.",
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  try {
    const auth = await requireQG(request);
    if (auth.error) return auth.error;
    const body = await request.json().catch(() => ({}));
    const scope = safeText(body?.scope, 30);
    if (scope === "traffic") return json(await traffic(body?.days, auth.userClient));
    if (scope === "ai") return json(await aiHealth(auth.userClient));
    return json({ error: "Section inconnue." }, 400);
  } catch (error) {
    const message = safeText((error as Error)?.message || error, 300);
    return json({ error: message }, 500);
  }
});
