import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://valexboutique.store",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function randomTicket() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function hashTicket(ticket: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!bearer) return json({ error: "Connectez-vous à VAlex pour utiliser la dictée vocale." }, 401);

  const { data: authData, error: authError } = await admin.auth.getUser(bearer);
  const user = authData?.user;
  if (authError || !user) return json({ error: "Votre session VAlex doit être renouvelée." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Requête vocale invalide." }, 400);
  }

  if (body.action === "cancel") {
    const sessionId = String(body.session_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return json({ error: "Session vocale invalide." }, 400);

    const { data: session, error } = await admin
      .from("ai_voice_sessions")
      .select("id,status")
      .eq("id", sessionId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) return json({ error: "Impossible de vérifier la session vocale." }, 503);
    if (!session) return json({ ok: true });
    if (session.status === "reserved") {
      const { data: settled, error: settleError } = await admin.rpc("svc_ai_voice_session_settle", {
        p_session_id: session.id,
        p_success: false,
        p_used_ms: 0,
        p_audio_bytes: 0,
        p_error_code: "cancelled",
      });
      if (settleError || !settled?.ok) return json({ error: "La réservation vocale n’a pas pu être libérée." }, 503);
    }
    return json({ ok: true });
  }

  if (body.action !== "prepare") return json({ error: "Action vocale inconnue." }, 400);

  const mode = String(body.assistant_mode || "");
  if (mode !== "buyer" && mode !== "seller") {
    return json({ error: "Choisissez l’assistant acheteur ou boutique." }, 400);
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("is_blocked")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile) return json({ error: "Impossible de vérifier votre compte VAlex." }, 503);
  if (profile.is_blocked) return json({ error: "Ce compte ne peut pas utiliser l’assistant vocal." }, 403);

  const ticket = randomTicket();
  const ticketHash = await hashTicket(ticket);
  const { data: reservation, error: reserveError } = await admin.rpc("svc_ai_voice_session_start", {
    p_user: user.id,
    p_mode: mode,
    p_ticket_hash: ticketHash,
  });

  if (reserveError) return json({ error: "La réservation du service vocal est momentanément indisponible." }, 503);
  if (!reservation?.ok) {
    const code = String(reservation?.error || "");
    const messages: Record<string, string> = {
      insufficient: "Un crédit vocal est nécessaire pour démarrer une dictée de 60 secondes.",
      account_suspended: "Ce compte ne peut pas utiliser l’assistant vocal.",
      no_shop: "L’assistant vocal boutique est réservé aux comptes qui possèdent une boutique.",
      voice_session_exists: "Une session vocale est déjà active. Terminez-la avant d’en démarrer une autre.",
      invalid_voice_request: "La demande vocale est invalide.",
    };
    const status = code === "insufficient" ? 402 : code === "voice_session_exists" ? 409 : 403;
    return json({ error: messages[code] || "La session vocale n’a pas pu être réservée.", code }, status);
  }

  return json({
    ok: true,
    session_id: reservation.session_id,
    ticket,
    max_duration_seconds: 60,
    reserved_credits: reservation.reserved_credits || 0,
    pro_quota_reserved: reservation.pro_quota_reserved === true,
    usage_note: reservation.pro_quota_reserved === true
      ? "Cette dictée de 60 secondes maximum est couverte par votre quota vocal VAlex Pro."
      : "1 crédit est réservé pour une dictée de 60 secondes maximum. La réponse IA reste facturée selon le tarif normal de l’assistant.",
  });
});
