import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { ORIGINS, RP_ID, toB64u, verifyAssertion, verifyRegistration } from "./verify.mjs";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowed = new Set<string>(ORIGINS);
const out = (data: unknown, status = 200, origin: string | null = null) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin",
    ...(origin && allowed.has(origin) ? {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    } : {}),
  },
});

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return out({}, origin && allowed.has(origin) ? 200 : 403, origin);
  if (req.method !== "POST" || !origin || !allowed.has(origin)) return out({ error: "refused" }, 403, origin);
  try {
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (!token || authError || !auth.user) return out({ error: "login" }, 401, origin);
    const user = auth.user.id;
    const b = await req.json().catch(() => null) as Record<string, any> | null;
    if (!b) return out({ error: "invalid" }, 400, origin);
    const call = async (name: string, args: Record<string, unknown>) => {
      const { data, error } = await db.rpc(name, { p_user: user, ...args });
      if (error) throw new Error(name);
      return data as Record<string, any>;
    };
    const challenge = () => toB64u(crypto.getRandomValues(new Uint8Array(32)));

    if (b.action === "register_options") {
      const c = challenge();
      const r = await call("passkey_begin_register", { p_secret: String(b.secret ?? ""), p_challenge: c });
      if (!r.ok) return out(r, 200, origin);
      return out({ ok: true, challenge: c, rp_id: RP_ID, user_id: toB64u(new TextEncoder().encode(user)), name: r.name, exclude: r.credentials }, 200, origin);
    }
    if (b.action === "register_verify") {
      const c = await call("passkey_take_challenge", { p_kind: "register" });
      if (!c?.challenge) return out({ ok: false, error: "expired" }, 200, origin);
      let v;
      try { v = await verifyRegistration(b.credential ?? {}, c.challenge); }
      catch { return out({ ok: false, error: "invalid" }, 200, origin); }
      return out(await call("passkey_store", { p_id: v.id, p_key: v.publicKey, p_alg: v.alg, p_count: v.count, p_label: String(b.label ?? "").slice(0, 60) }), 200, origin);
    }
    if (b.action === "proof_options") {
      const c = challenge();
      const r = await call("passkey_begin_proof", {
        p_challenge: c, p_action: String(b.operation ?? ""), p_amount_cents: Number(b.amount_cents), p_target: b.target ? String(b.target).slice(0, 120) : null,
      });
      return out(r.ok ? { ok: true, challenge: c, rp_id: RP_ID, allow: r.credentials } : r, 200, origin);
    }
    if (b.action === "proof_verify") {
      const c = await call("passkey_take_challenge", { p_kind: "proof" });
      if (!c?.challenge) return out({ ok: false, error: "expired" }, 200, origin);
      const id = String(b.credential?.id ?? "").slice(0, 1400);
      const stored = await call("passkey_get", { p_id: id });
      if (!stored?.public_key) return out({ ok: false, error: "unknown" }, 200, origin);
      let v;
      try { v = await verifyAssertion(b.credential, c.challenge, stored as any); }
      catch { return out({ ok: false, error: "invalid" }, 200, origin); }
      return out(await call("passkey_grant_proof", { p_id: id, p_count: v.count, p_action: c.action, p_amount_cents: c.amount_cents, p_target: c.target }), 200, origin);
    }
    return out({ error: "unknown_action" }, 400, origin);
  } catch (e) {
    console.error("[VALEX_PASSKEY]", String((e as Error).message || e).slice(0, 120));
    return out({ error: "unavailable" }, 503, origin);
  }
});
