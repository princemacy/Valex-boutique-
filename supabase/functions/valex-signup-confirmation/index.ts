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
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function validEmail(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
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

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function metadataFrom(value: unknown, email: string) {
  const input = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const role = input.role === "seller" ? "seller" : "buyer";
  const short = (key: string, max: number) =>
    typeof input[key] === "string" ? String(input[key]).trim().slice(0, max) : "";

  return {
    role,
    first_name: short("first_name", 80),
    last_name: short("last_name", 80),
    phone: short("phone", 32),
    department: short("department", 80),
    username: short("username", 32) || null,
  };
}

async function getMailSettings() {
  const { data, error } = await db.rpc("vault_get", {
    p_names: ["brevo", "brevo_sender", "valex_email"],
  });
  if (error || !data) throw new Error("email_provider_unavailable");

  const secrets = data as {
    brevo?: string;
    brevo_sender?: string;
    valex_email?: string;
  };
  const apiKey = secrets.brevo ?? "";
  const sender = (secrets.brevo_sender ?? "").trim();
  const replyTo = (secrets.valex_email ?? "").trim();

  if (!apiKey.startsWith("xkeysib-") || !validEmail(sender)) {
    throw new Error("email_provider_not_configured");
  }
  return { apiKey, sender, replyTo };
}

async function sendConfirmationCode(email: string, code: string) {
  const { apiKey, sender, replyTo } = await getMailSettings();

  const htmlContent = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:28px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#20242a">',
    '<main style="max-width:540px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:30px">',
    '<div style="font-size:22px;font-weight:800;color:#17263e">VAlex Boutique</div>',
    '<h1 style="font-size:22px;line-height:1.35;margin:26px 0 12px;color:#17263e">Confirmez votre adresse e-mail</h1>',
    '<p style="font-size:15px;line-height:1.65">Saisissez ce code dans la page de connexion VAlex pour activer votre compte.</p>',
    '<div style="margin:28px 0;text-align:center;padding:18px;background:#f7f5ef;border-radius:12px">',
    '<span style="font-size:32px;letter-spacing:8px;font-weight:800;color:#9b7627">',
    escapeHtml(code),
    '</span></div>',
    '<p style="font-size:14px;line-height:1.65">Ce code expire dans <strong>10 minutes</strong> et peut être utilisé une seule fois. Après cinq essais incorrects, demandez un nouveau code.</p>',
    '<p style="font-size:13px;line-height:1.6;color:#687385">Si vous n’êtes pas à l’origine de cette inscription, ignorez cet e-mail. Ne communiquez jamais ce code.</p>',
    '<p style="margin-top:28px"><a href="https://valexboutique.store" style="color:#9b7627;font-weight:700">Ouvrir VAlex Boutique</a></p>',
    '</main></body></html>',
  ].join("");

  const textContent = [
    "VAlex Boutique — Confirmation de votre adresse e-mail",
    "",
    "Saisissez ce code dans la page de connexion VAlex : " + code,
    "Le code expire dans 10 minutes et ne peut être utilisé qu'une seule fois.",
    "Après cinq essais incorrects, demandez un nouveau code.",
    "",
    "Si vous n'êtes pas à l'origine de cette inscription, ignorez cet e-mail.",
    "Ne communiquez jamais ce code.",
    "",
    SITE_ORIGIN,
  ].join("\n");

  const payload: Record<string, unknown> = {
    sender: { name: "VAlex Boutique", email: sender },
    to: [{ email }],
    subject: "Confirmez votre adresse e-mail — VAlex",
    htmlContent,
    textContent,
    tags: ["valex-securite", "signup-confirmation"],
  };
  if (validEmail(replyTo)) {
    payload.replyTo = { email: replyTo, name: "Assistance VAlex" };
  }

  const response = await fetch(BREVO_API, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "accept": "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result?.messageId !== "string") {
    throw new Error("email_delivery_failed");
  }
}

function clientIp(req: Request): string | null {
  const direct = req.headers.get("cf-connecting-ip")?.trim();
  if (direct && direct.length <= 100) return direct;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded && forwarded.length <= 100 ? forwarded : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const origin = req.headers.get("origin");
  if (origin !== SITE_ORIGIN) return json({ error: "origin_not_allowed" }, 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_request" }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";

  if (action === "signup" || action === "resend") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!validEmail(email) || password.length < 8 || password.length > 128) {
      return json({ error: "Vérifiez l'adresse e-mail et le mot de passe." }, 400);
    }

    try {
      const { data: allowed, error: rateError } = await db.rpc(
        "valex_signup_confirmation_reserve",
        { p_email: email, p_client_ip: clientIp(req) },
      );
      if (rateError) throw new Error("signup_rate_limit_unavailable");
      if (allowed !== true) {
        return json({
          ok: false,
          error: "Attendez au moins une minute avant de demander un autre code.",
        }, 429);
      }

      if (action === "signup") {
        const userMetadata = metadataFrom(body.user_metadata, email);
        // Admin creation deliberately leaves the email unconfirmed. The only
        // activation path is the one-time code delivered by Brevo below.
        const { error: createError } = await db.auth.admin.createUser({
          email,
          password,
          email_confirm: false,
          user_metadata: userMetadata,
        });
        // A repeated request is allowed only when the private SQL routine
        // below can verify the same password against an existing unconfirmed
        // user. This makes retries safe after a temporary Brevo delivery error.
        if (createError) {
          console.warn("valex-signup-confirmation-create-retry", createError.code || "create_failed");
        }
      }

      const code = randomCode();
      const { data: rows, error: storeError } = await db.rpc(
        "valex_signup_confirmation_store",
        { p_email: email, p_password: password, p_code: code },
      );
      if (storeError) throw new Error("signup_confirmation_store_failed");

      const row = Array.isArray(rows) ? rows[0] : rows;
      if (!row?.recipient_email || !row?.user_id) {
        return json({
          ok: false,
          error: "Impossible de confirmer cette adresse avec ces informations. Vérifiez l’e-mail et le mot de passe, puis réessayez.",
        }, 400);
      }

      await sendConfirmationCode(row.recipient_email, code);
      return json({
        ok: true,
        message: "Si cette adresse est en attente de confirmation, un code vient d'être envoyé.",
      });
    } catch (error) {
      const detail = error instanceof Error ? error.name : "Error";
      console.error("valex-signup-confirmation-issue-failed", detail);
      return json({
        ok: false,
        error: "Le code n'a pas pu être envoyé. Vous pourrez demander un nouvel envoi depuis la connexion.",
      }, 503);
    }
  }

  if (action === "verify") {
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    if (!validEmail(email) || !/^[A-Z0-9]{6}$/.test(code)) {
      return json({ ok: false, error: "Code invalide ou expiré." }, 400);
    }

    try {
      const { data: userId, error: verifyError } = await db.rpc(
        "valex_signup_confirmation_verify",
        { p_email: email, p_code: code },
      );
      if (verifyError || typeof userId !== "string") {
        return json({ ok: false, error: "Code incorrect, expiré ou déjà utilisé." }, 400);
      }

      const { error: updateError } = await db.auth.admin.updateUserById(userId, {
        email_confirm: true,
      });
      if (updateError) throw new Error("signup_confirmation_finalize_failed");

      return json({ ok: true, user_id: userId });
    } catch (error) {
      const detail = error instanceof Error ? error.name : "Error";
      console.error("valex-signup-confirmation-verify-failed", detail);
      return json({
        ok: false,
        error: "La confirmation n'a pas pu être finalisée. Demandez un nouveau code.",
      }, 503);
    }
  }

  return json({ error: "unknown_action" }, 400);
});
