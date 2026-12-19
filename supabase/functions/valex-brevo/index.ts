import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const BREVO_API = "https://api.brevo.com/v3/smtp/email";
const SITE_URL = "https://valexboutique.store";
const DISPATCH_HEADER = "x-valex-brevo-dispatch-key";
function isTransactionalKind(kind: string): boolean {
  const productEmailKinds = new Set([
    "product_first_published",
    "product_price_drop",
    "product_back_in_stock",
    "product_trending",
    "product_popular",
    "product_low_stock",
    "product_out_of_stock",
  ]);
  return /^(order|money|support|security|ads|storage)$/.test(kind)
    || /^(order_|money_|payment_|withdrawal_|refund_|dispute_|support_|security_|ad_|storage_|challenge_|influencer_)/.test(kind)
    || productEmailKinds.has(kind);
}
function kindLabel(kind: string): string {
  if (/^(order_)/.test(kind)) return "commande";
  if (/^(money_|payment_|withdrawal_|refund_)/.test(kind)) return "paiement et portefeuille";
  if (/^(dispute_)/.test(kind)) return "litige";
  if (/^(support_)/.test(kind)) return "assistance";
  if (/^(security_)/.test(kind)) return "sécurité";
  if (/^(ad_)/.test(kind)) return "publicité";
  if (/^(storage_)/.test(kind)) return "média";
  if (/^(product_)/.test(kind)) return "produit";
  if (/^(challenge_|influencer_)/.test(kind)) return "défi et programme influenceur";
  return kind;
}

type QueueRow = {
  outbox_id: number;
  notification_id: string;
  user_id: string;
  recipient_email: string | null;
  recipient_name: string | null;
  notification_kind: string;
  notification_title: string;
  notification_body: string | null;
  notification_data: Record<string, unknown> | null;
  attempts: number;
};

type BrevoSecrets = {
  brevo?: string;
  brevo_sender?: string;
  brevo_dispatch_key?: string;
  valex_email?: string;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function validEmail(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function subjectFor(row: QueueRow): string {
  const title = String(row.notification_title ?? "Notification VAlex").trim();
  return title.slice(0, 120) || "Notification VAlex";
}

function emailContent(row: QueueRow) {
  const title = escapeHtml(subjectFor(row));
  const name = escapeHtml(row.recipient_name || "Client VAlex");
  const body = escapeHtml(row.notification_body || "Une activité récente concerne votre compte VAlex.");
  const kind = isTransactionalKind(row.notification_kind) ? kindLabel(row.notification_kind) : "compte";
  const rawPath = row.notification_data?.url;
  const safePath = typeof rawPath === "string" && rawPath.startsWith("/") && !rawPath.startsWith("//") && !rawPath.includes("\\") && !/[\u0000-\u001f\u007f]/.test(rawPath) ? rawPath.slice(0, 300) : "/";
  const actionUrl = new URL(safePath, SITE_URL).toString();
  const htmlContent = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#20242a">',
    '<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden">',
    '<div style="padding:22px 26px;background:#142b4a;color:#fff">',
    '<div style="font-size:20px;font-weight:700">VAlex Boutique</div>',
    '<div style="margin-top:5px;font-size:12px;color:#dbe4ef">Votre marketplace haïtienne</div></div>',
    '<main style="padding:28px 26px">',
    '<p style="margin:0 0 12px;color:#5b6470;font-size:14px">Bonjour ' + name + ',</p>',
    '<h1 style="margin:0 0 16px;font-size:21px;line-height:1.35;color:#15263e">' + title + '</h1>',
    '<p style="margin:0 0 24px;font-size:15px;line-height:1.65;white-space:pre-wrap">' + body + '</p>',
    '<a href="' + escapeHtml(actionUrl) + '" style="display:inline-block;padding:12px 18px;background:#c99a32;color:#17263b;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px">Ouvrir VAlex Boutique</a>',
    '</main><footer style="padding:18px 26px;border-top:1px solid #e5e7eb;color:#77808b;font-size:12px;line-height:1.6">',
    'Ce message est une notification liée à votre compte VAlex (' + escapeHtml(kind) + '). Il ne s’agit pas d’un message publicitaire.',
    '</footer></div></body></html>',
  ].join("");
  const textContent = [
    "VAlex Boutique — " + subjectFor(row),
    "",
    "Bonjour " + (row.recipient_name || "Client VAlex") + ",",
    "",
    row.notification_body || "Une activité récente concerne votre compte VAlex.",
    "",
    "Consulter votre compte : " + actionUrl,
    "",
    "Ce message est une notification liée à votre compte, pas un message publicitaire.",
  ].join("\n");
  return { subject: subjectFor(row), htmlContent, textContent };
}

async function getSecrets(): Promise<BrevoSecrets> {
  const { data, error } = await db.rpc("vault_get", {
    p_names: ["brevo", "brevo_sender", "brevo_dispatch_key", "valex_email"],
  });
  if (error || !data) throw new Error("Secrets Brevo indisponibles dans Vault.");
  return data as BrevoSecrets;
}

async function finish(
  id: number,
  options: { messageId?: string; error?: string; retryable?: boolean; skipped?: boolean },
) {
  const { data, error } = await db.rpc("email_outbox_finish", {
    p_outbox_id: id,
    p_provider_message_id: options.messageId ?? null,
    p_error: options.error ?? null,
    p_retryable: options.retryable ?? true,
    p_skipped: options.skipped ?? false,
  });
  if (error) throw new Error("Impossible de mettre à jour la file email.");
  return data;
}

async function dispatch(batchSize: number) {
  const { data: flag, error: flagError } = await db
    .from("app_settings")
    .select("value")
    .eq("key", "transactional_email")
    .maybeSingle();
  if (flagError) throw new Error("Impossible de lire le verrou email.");
  if (flag?.value !== "on") {
    return { enabled: false, claimed: 0, sent: 0, retry: 0, failed: 0, skipped: 0 };
  }

  const secrets = await getSecrets();
  const apiKey = secrets.brevo ?? "";
  const senderEmail = (secrets.brevo_sender ?? "").trim();
  const replyEmail = (secrets.valex_email ?? "").trim();

  if (!apiKey.startsWith("xkeysib-") || !validEmail(senderEmail)) {
    throw new Error("Clé API ou adresse expéditeur Brevo invalide.");
  }

  const { data: claimed, error: claimError } = await db.rpc("email_outbox_claim", {
    p_limit: batchSize,
  });
  if (claimError) throw new Error("Impossible de réserver la file transactionnelle.");

  const rows = (claimed ?? []) as QueueRow[];
  const totals = { enabled: true, claimed: rows.length, sent: 0, retry: 0, failed: 0, skipped: 0 };

  for (const row of rows) {
    if (!validEmail(row.recipient_email)) {
      try {
        const state = await finish(row.outbox_id, {
          skipped: true,
          retryable: false,
          error: "Adresse du destinataire absente ou invalide.",
        });
        if (state === "skipped") totals.skipped++;
        else totals.failed++;
      } catch {
        totals.failed++;
      }
      continue;
    }

    if (!isTransactionalKind(row.notification_kind)) {
      try {
        await finish(row.outbox_id, {
          skipped: true,
          retryable: false,
          error: "Catégorie non autorisée pour les emails transactionnels.",
        });
        totals.skipped++;
      } catch {
        totals.failed++;
      }
      continue;
    }

    const content = emailContent(row);
    const payload: Record<string, unknown> = {
      sender: { name: "VAlex Boutique", email: senderEmail },
      to: [{ email: row.recipient_email, name: row.recipient_name || "Client VAlex" }],
      subject: content.subject,
      htmlContent: content.htmlContent,
      textContent: content.textContent,
      tags: ["valex-transactionnel", "valex-" + row.notification_kind],
      headers: { "X-Mailin-custom": "valex_notification_id:" + row.notification_id },
    };
    if (validEmail(replyEmail)) {
      payload.replyTo = { email: replyEmail, name: "Assistance VAlex" };
    }

    try {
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
      const messageId = typeof result?.messageId === "string" ? result.messageId : "";

      if (response.ok && messageId) {
        const state = await finish(row.outbox_id, { messageId });
        if (state === "sent") totals.sent++;
        else totals.failed++;
      } else {
        const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
        const errorCode = "Brevo HTTP " + response.status;
        const state = await finish(row.outbox_id, { error: errorCode, retryable });
        if (state === "retry") totals.retry++;
        else if (state === "skipped") totals.skipped++;
        else totals.failed++;
      }
    } catch (error) {
      const detail = error instanceof Error ? error.name : "Erreur réseau";
      try {
        const state = await finish(row.outbox_id, {
          error: "Échec réseau Brevo (" + detail + ").",
          retryable: true,
        });
        if (state === "retry") totals.retry++;
        else totals.failed++;
      } catch {
        totals.failed++;
      }
    }
  }
  return totals;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Méthode invalide." }, 405);
  const provided = req.headers.get(DISPATCH_HEADER) ?? "";
  let secrets: BrevoSecrets;
  try {
    secrets = await getSecrets();
  } catch {
    return json({ error: "Dispatcher non configuré." }, 503);
  }
  if (!safeEqual(secrets.brevo_dispatch_key ?? "", provided)) {
    return json({ error: "Accès refusé." }, 403);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON invalide." }, 400);
  }
  const batch = Number(body.batch_size ?? 10);
  if (!Number.isInteger(batch) || batch < 1 || batch > 10) {
    return json({ error: "Taille du lot invalide." }, 400);
  }

  try {
    return json(await dispatch(batch));
  } catch (error) {
    const raw = error instanceof Error ? error.message : "unknown_error";
    const safe = raw
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
      .replace(/(?:xkeysib-|kbr_sk_live_|kbr_sk_test_)[A-Za-z0-9_-]+/g, "[secret]")
      .replace(/[\r\n\t\p{Cc}]/gu, " ")
      .slice(0, 180);
    console.error("valex-brevo-dispatch-failed", error instanceof Error ? error.name : "Error", safe);
    return json({ error: "Échec du traitement des emails transactionnels." }, 503);
  }
});