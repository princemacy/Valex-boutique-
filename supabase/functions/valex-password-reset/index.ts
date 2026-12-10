import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SITE_ORIGIN = "https://valexboutique.store";
const BREVO_API = "https://api.brevo.com/v3/smtp/email";
const db = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const corsHeaders = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function validEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

function randomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const out: string[] = [];
  const bytes = new Uint8Array(12);
  while (out.length < 6) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte >= 256 - (256 % alphabet.length)) continue;
      out.push(alphabet[byte % alphabet.length]);
      if (out.length === 6) break;
    }
  }
  return out.join("");
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

async function sendCode(email: string, code: string) {
  const { data, error } = await db.rpc("vault_get", {
    p_names: ["brevo", "brevo_sender", "valex_email"],
  });
  if (error || !data) throw new Error("email_provider_unavailable");
  const secrets = data as { brevo?: string; brevo_sender?: string; valex_email?: string };
  const apiKey = secrets.brevo ?? "";
  const sender = (secrets.brevo_sender ?? "").trim();
  const replyTo = (secrets.valex_email ?? "").trim();
  if (!apiKey.startsWith("xkeysib-") || !validEmail(sender)) {
    throw new Error("email_provider_not_configured");
  }

  const htmlContent = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"></head>',
    '<body style="margin:0;padding:28px;background:#f5f6f8;font-family:Arial,sans-serif;color:#17243a">',
    '<main style="max-width:520px;margin:auto;background:#fff;border:1px solid #e7e9ed;border-radius:16px;padding:30px">',
    '<div style="font-size:20px;font-weight:700">VAlex Boutique</div>',
    '<h1 style="font-size:22px;margin:26px 0 12px">Réinitialisation de votre mot de passe</h1>',
    '<p>Vous avez demandé à modifier le mot de passe de votre compte VAlex.</p>',
    '<p style="margin:26px 0;text-align:center;font-size:34px;letter-spacing:8px;font-weight:800;color:#b48728">',
    escapeHtml(code), '</p>',
    '<p>Ce code expire dans <strong>10 minutes</strong> et ne peut être utilisé qu’une seule fois. Vous disposez de cinq tentatives maximum.</p>',
    '<p>Si vous n’êtes pas à l’origine de cette demande, ignorez cet email. Votre mot de passe ne sera pas modifié.</p>',
    '<p style="margin-top:28px;color:#7b8492;font-size:12px">Pour votre sécurité, ne communiquez jamais ce code.</p>',
    '</main></body></html>',
  ].join("");
  const textContent = [
    "VAlex Boutique — Réinitialisation du mot de passe",
    "",
    "Votre code de vérification : " + code,
    "Expiration : 10 minutes. Une seule utilisation, cinq tentatives maximum.",
    "",
    "Si vous n'avez pas demandé cette opération, ignorez ce message.",
  ].join("\n");

  const payload: Record<string, unknown> = {
    sender: { name: "VAlex Boutique", email: sender },
    to: [{ email }],
    subject: "Votre code de réinitialisation VAlex",
    htmlContent,
    textContent,
    tags: ["valex-securite", "password-reset"],
  };
  if (validEmail(replyTo)) payload.replyTo = { email: replyTo, name: "Assistance VAlex" };

  const response = await fetch(BREVO_API, {
    method: "POST",
    headers: { "api-key": apiKey, "accept": "application/json", "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("email_delivery_failed");
  const result = await response.json().catch(() => ({}));
  if (typeof result?.messageId !== "string") throw new Error("email_delivery_unconfirmed");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== SITE_ORIGIN) return json({ error: "origin_not_allowed" }, 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_request" }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";
  try {
    if (action === "request") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!validEmail(email)) return json({ error: "Adresse e-mail invalide." }, 400);
      const code = randomCode();
      const { data, error } = await db.rpc("valex_password_reset_issue", {
        p_email: email,
        p_code: code,
      });
      if (error) throw new Error("reset_request_failed");
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.accepted) {
        return json({ ok: false, error: "Veuillez attendre au moins 60 secondes avant de demander un nouveau code." });
      }
      if (row?.recipient_email) {
        try {
          await sendCode(row.recipient_email, code);
        } catch {
          // Réponse identique pour une adresse existante ou non : ne pas révéler l’existence d’un compte.
        }
      }
      return json({
        ok: true,
        message: "Si un compte confirmé existe pour cette adresse, un code de vérification vient d’être envoyé.",
      });
    }

    if (action === "verify") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
      if (!validEmail(email) || !/^[A-Z0-9]{6}$/.test(code)) {
        return json({ error: "Code invalide ou expiré. Vérifiez les caractères saisis." }, 400);
      }
      const resetToken = randomToken();
      const { data, error } = await db.rpc("valex_password_reset_verify", {
        p_email: email,
        p_code: code,
        p_reset_token: resetToken,
      });
      if (error || !data) return json({ error: "Code incorrect, expiré ou déjà utilisé." }, 400);
      return json({ ok: true, reset_token: resetToken });
    }

    if (action === "set-password") {
      const resetToken = typeof body.reset_token === "string" ? body.reset_token : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (!/^[a-f0-9]{64}$/.test(resetToken) || password.length < 12 || password.length > 128) {
        return json({ error: "Mot de passe invalide : utilisez entre 12 et 128 caractères." }, 400);
      }
      const { data: userId, error: claimError } = await db.rpc("valex_password_reset_claim", {
        p_reset_token: resetToken,
      });
      if (claimError || !userId) return json({ error: "La vérification a expiré. Demandez un nouveau code." }, 400);

      const { error: updateError } = await db.auth.admin.updateUserById(userId, { password });
      if (updateError) {
        return json({ error: "Le mot de passe n’a pas pu être modifié. Demandez un nouveau code et réessayez." }, 503);
      }
      const { data: finished, error: finishError } = await db.rpc("valex_password_reset_finish", {
        p_reset_token: resetToken,
      });
      if (finishError || finished !== true) {
        return json({ error: "Le mot de passe a été modifié, mais la finalisation de la demande doit être vérifiée." }, 503);
      }
      return json({ ok: true, message: "Votre mot de passe a été réinitialisé avec succès." });
    }

    return json({ error: "Action inconnue." }, 400);
  } catch {
    return json({ error: "Service temporairement indisponible. Réessayez dans quelques instants." }, 503);
  }
});
