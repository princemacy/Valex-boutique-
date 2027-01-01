import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// Désabonnement des emails d'information. Sans connexion : le lien personnel suffit.
// verify_jwt = false : les messageries appellent cette adresse directement (RFC 8058).
const SITE = "https://valexboutique.store";
const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
  auth: { persistSession: false, autoRefreshToken: false },
});
const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
  const token = new URL(req.url).searchParams.get("t") ?? "";

  // Ouvrir le lien ne désabonne pas : certaines messageries visitent les liens toutes seules.
  if (req.method === "GET" || req.method === "HEAD") {
    const target = SITE + "/desabonnement" + (UUID.test(token) ? "?t=" + token : "");
    return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!UUID.test(token)) return json({ error: "link" }, 400);

  let subscribed = false;
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const body = await req.json().catch(() => null);
    if (!body || typeof body.subscribed !== "boolean") return json({ error: "body" }, 400);
    subscribed = body.subscribed;
  }
  const { data, error } = await db.rpc("marketing_email_choice", { p_token: token, p_subscribed: subscribed });
  if (error) {
    console.error("valex-unsubscribe", error.code ?? "error");
    return json({ error: "server" }, 503);
  }
  return data === true ? json({ ok: true, subscribed }) : json({ error: "link" }, 404);
});
