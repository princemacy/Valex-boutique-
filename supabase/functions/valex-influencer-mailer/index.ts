import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SITE_URL = "https://valexboutique.store";
const BREVO_API = "https://api.brevo.com/v3/smtp/email";
const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const ALLOWED_ORIGINS = new Set([
  "https://valexboutique.store",
  "https://www.valexboutique.store",
  "https://qg.valexboutique.store",
  "https://9726c8f3-valexboutique.valexboutique01.workers.dev",
  "https://b0ee1b78-valexboutique.valexboutique01.workers.dev",
  "https://2ab76820-valexboutique.valexboutique01.workers.dev",
]);
const PERMISSION_LABELS: Record<string, string> = {
  "products.read": "Consulter le catalogue",
  "products.create": "Créer des produits",
  "products.update": "Modifier les produits",
  "products.delete": "Supprimer les produits",
  "media.manage": "Gérer les photos des produits",
  "metrics.views": "Voir les statistiques de vues",
  "orders.read": "Voir les commandes sans montants",
  "orders.customer_name": "Voir le nom du client",
  "shop.content.update": "Modifier le contenu public de la boutique",
};
function makeHeaders(origin: string) {
  const h = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "vary": "Origin",
  });
  if (ALLOWED_ORIGINS.has(origin)) {
    h.set("access-control-allow-origin", origin);
    h.set("access-control-allow-headers", "authorization, content-type, apikey, x-client-info, x-supabase-api-version");
    h.set("access-control-allow-methods", "POST, OPTIONS");
  }
  return h;
}
function json(body: unknown, status = 200, origin = "") {
  return new Response(JSON.stringify(body), { status, headers: makeHeaders(origin) });
}
function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]!);
}
function validEmail(v: unknown): v is string {
  return typeof v === "string" && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}
function safeText(v: unknown, max = 180): string {
  return String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max);
}
async function readSecrets() {
  const { data, error } = await admin.rpc("vault_get", {
    p_names: ["brevo", "brevo_sender", "valex_email"],
  });
  if (error || !data) throw new Error("Secrets email non disponibles.");
  return data as Record<string, string>;
}
async function emailGate() {
  const { data, error } = await admin.from("app_settings")
    .select("key,value")
    .in("key", ["transactional_email", "influencer_email_enabled"]);
  if (error) throw new Error("Impossible de lire la configuration email.");
  const flags = new Map((data ?? []).map((x: any) => [x.key, x.value]));
  return flags.get("transactional_email") === "on" &&
    flags.get("influencer_email_enabled") === "on";
}
async function sendEmail(
  secrets: Record<string, string>,
  to: string,
  toName: string,
  subject: string,
  heading: string,
  paragraphs: string[],
  ctaLabel: string,
  ctaUrl: string,
  tag: string,
) {
  const key = secrets.brevo ?? "";
  const sender = (secrets.brevo_sender ?? "").trim();
  const replyTo = (secrets.valex_email ?? "").trim();
  if (!key.startsWith("xkeysib-") || !validEmail(sender)) throw new Error("Configuration Brevo invalide.");
  const safeSubject = safeText(subject, 120) || "Message VAlex";
  const recipientName = safeText(toName, 100);
  const body = paragraphs.map((p) =>
    '<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#283548">' + esc(p) + "</p>"
  ).join("");
  const htmlContent = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background:#f3f5f8;font-family:Arial,Helvetica,sans-serif;color:#17263b">',
    '<div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e3e7ed;border-radius:16px;overflow:hidden">',
    '<header style="padding:22px 26px;background:#132a4a;color:#fff">',
    '<div style="font-size:21px;font-weight:700">VAlex Boutique</div>',
    '<div style="margin-top:5px;font-size:12px;color:#e3e9f2">Programme de collaboration</div></header>',
    '<main style="padding:28px 26px">',
    '<p style="margin:0 0 14px;color:#5a6573;font-size:14px">' + (recipientName ? "Bonjour " + esc(recipientName) + "," : "Bonjour,") + '</p>',
    '<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:#132a4a">' + esc(heading) + "</h1>",
    body,
    '<a href="' + esc(ctaUrl) + '" style="display:inline-block;margin:8px 0 6px;padding:13px 19px;border-radius:9px;background:#c9a227;color:#132a4a;text-decoration:none;font-weight:700">' + esc(ctaLabel) + "</a>",
    "</main><footer style='padding:18px 26px;border-top:1px solid #e5e8ee;color:#737e8c;font-size:12px;line-height:1.6'>",
    "Message de service VAlex. Ne partagez pas les liens de validation. Les invitations expirent et ne sont utilisables qu’une fois.",
    "</footer></div></body></html>",
  ].join("");
  const textContent = [
    "VAlex Boutique — " + safeSubject, "",
    (recipientName ? "Bonjour " + recipientName + "," : "Bonjour,"), "", heading, "",
    ...paragraphs, "", ctaLabel + " : " + ctaUrl, "",
    "Message de service VAlex. Ne partagez pas les liens de validation.",
  ].join("\n");
  const recipient: Record<string, string> = { email: to };
  if (recipientName) recipient.name = recipientName;
  const payload: Record<string, unknown> = {
    sender: { name: "VAlex Boutique", email: sender },
    to: [recipient],
    subject: safeSubject, htmlContent, textContent,
    tags: ["valex-influencer", tag],
  };
  if (validEmail(replyTo)) payload.replyTo = { email: replyTo, name: "Assistance VAlex" };
  const response = await fetch(BREVO_API, {
    method: "POST",
    headers: { "api-key": key, "accept": "application/json", "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result?.messageId !== "string") {
    throw new Error("Brevo a refuse l envoi (" + response.status + ").");
  }
  return result.messageId as string;
}
async function userClientFromRequest(req: Request) {
  const authorization = req.headers.get("authorization") ?? "";
  if (!/^Bearer\s+\S+/i.test(authorization)) return { error: "Session manquante." } as const;
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  if (!publishableKey) return { error: "Cle publique Supabase indisponible." } as const;
  const client = createClient(SUPABASE_URL, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return { error: "Session VAlex invalide." } as const;
  return { client, user: data.user } as const;
}
async function cancelSellerInvitation(id: string, reason?: unknown) {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: "cancelled",
    updated_at: now,
  };
  if (reason !== undefined) {
    patch.email_status = "failed";
    patch.email_error = "L’envoi du message n’a pas pu être confirmé.";
    patch.email_last_event_at = now;
  }
  await admin.from("influencer_shop_invitations").update(patch)
    .eq("id", id).eq("status", "pending");
}
async function cancelClientInvitation(id: string) {
  await admin.from("influencer_client_invitations").update({
    status: "cancelled", updated_at: new Date().toISOString(),
  }).eq("id", id).eq("status", "pending");
}
async function handle(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: makeHeaders(origin) });
  if (req.method !== "POST") return json({ error: "Methode non autorisee." }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origine non autorisee." }, 403, origin);

  let body: any;
  try {
    const raw = await req.text();
    if (raw.length > 12000) return json({ error: "Requete trop volumineuse." }, 413, origin);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "JSON invalide." }, 400, origin);
  }
  const action = safeText(body?.action, 50);
  const serviceAuthorization = "Bearer " + SERVICE_ROLE;
  const internalDecisionMail = action === "ambassador_review_notice" &&
    SERVICE_ROLE.length > 0 &&
    (req.headers.get("authorization") ?? "") === serviceAuthorization;
  const userAuth = internalDecisionMail ? null : await userClientFromRequest(req);
  if (!internalDecisionMail && (!userAuth || "error" in userAuth)) {
    return json({ error: userAuth && "error" in userAuth ? userAuth.error : "Session manquante." }, 401, origin);
  }
  const auth: { client: typeof admin; user: { id: string }; internal: boolean } = {
    client: internalDecisionMail ? admin : (userAuth as any).client,
    user: internalDecisionMail ? { id: "internal-service-role" } : (userAuth as any).user,
    internal: internalDecisionMail,
  };

  let enabled = false;
  try { enabled = await emailGate(); }
  catch { return json({ error: "Service email temporairement indisponible." }, 503, origin); }
  if (!enabled) {
    return json({
      error: "Les e-mails du programme influenceur ne sont pas encore ouverts. Aucun message n’a ete envoye.",
      email_enabled: false,
    }, 423, origin);
  }

  let secrets: Record<string, string>;
  try {
    secrets = await readSecrets();
  } catch {
    return json({
      error: "Configuration email temporairement indisponible. Aucun message n’a ete envoye.",
      email_enabled: true,
    }, 503, origin);
  }

  try {
    if (action === "ambassador_review_notice") {
      if (!auth.internal) {
        const { data: isAdmin, error: adminError } = await auth.client.rpc("is_admin");
        if (adminError || isAdmin !== true) {
          return json({ error: "Décision réservée à l’administration VAlex." }, 403, origin);
        }
      }
      const applicationId = safeText(body?.application_id, 60);
      if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
        return json({ error: "Candidature invalide." }, 400, origin);
      }
      const { data: application, error: applicationError } = await admin
        .from("influencer_ambassador_applications")
        .select("id,user_id,status,review_note,application_data,approval_email_status")
        .eq("id", applicationId)
        .maybeSingle();
      if (applicationError || !application || !["approved", "rejected"].includes(application.status)) {
        return json({ error: "Aucune décision définitive n’a été trouvée pour cette candidature." }, 409, origin);
      }
      if (application.approval_email_status === "accepted_by_provider" && body?.force !== true) {
        return json({ ok: true, email_status: "accepted_by_provider", already_sent: true }, 200, origin);
      }
      const { data: targetUser, error: targetError } = await admin.auth.admin.getUserById(application.user_id);
      const target = targetUser?.user?.email ?? "";
      if (targetError || !validEmail(target) || !targetUser?.user?.email_confirmed_at) {
        await admin.from("influencer_ambassador_applications").update({
          approval_email_status: "failed",
          approval_email_error: "Adresse e-mail confirmée indisponible.",
        }).eq("id", application.id);
        return json({ error: "L’adresse e-mail confirmée du candidat est indisponible." }, 409, origin);
      }
      const data = application.application_data && typeof application.application_data === "object"
        ? application.application_data as Record<string, unknown> : {};
      const candidateName = safeText(data.full_name, 100) || "candidat VAlex";
      const approved = application.status === "approved";
      const link = approved
        ? SITE_URL + "/ambassadeur-install.html"
        : SITE_URL + "/#/programme-ambassadeur";
      const paragraphs = approved
        ? [
            "Votre candidature au programme Ambassadeur VAlex a été approuvée.",
            "Ouvrez le lien ci-dessous pour installer l’application Ambassadeur VAlex. Son nom et son icône sont distincts de ceux de VAlex Boutique.",
            "Après l’installation, connectez-vous avec le compte VAlex utilisé pour déposer votre candidature.",
          ]
        : [
            "Votre candidature au programme Ambassadeur VAlex n’a pas été acceptée en l’état.",
            application.review_note
              ? "Précision de l’équipe VAlex : " + safeText(application.review_note, 500)
              : "Vous pouvez consulter votre espace Ambassadeur pour prendre connaissance de la suite à donner.",
            "Aucun accès ambassadeur n’est activé. Vous pourrez corriger les informations demandées et renvoyer votre candidature lorsque cela sera possible.",
          ];
      try {
        const messageId = await sendEmail(
          secrets,
          target,
          candidateName,
          approved ? "Votre candidature Ambassadeur VAlex est approuvée" : "Mise à jour de votre candidature Ambassadeur VAlex",
          approved ? "Bienvenue dans le programme Ambassadeur VAlex" : "Votre candidature nécessite une mise à jour",
          paragraphs,
          approved ? "Installer Ambassadeur VAlex" : "Consulter ma candidature",
          link,
          approved ? "ambassador-approved" : "ambassador-review-result",
        );
        const sentAt = new Date().toISOString();
        const { error: trackingError } = await admin.from("influencer_ambassador_applications").update({
          approval_email_status: "accepted_by_provider",
          approval_email_message_id: messageId,
          approval_email_sent_at: sentAt,
          approval_email_error: null,
          updated_at: sentAt,
        }).eq("id", application.id);
        return json({
          ok: true,
          email_status: "accepted_by_provider",
          delivery_confirmed: false,
          tracking_saved: !trackingError,
        }, 200, origin);
      } catch (_) {
        await admin.from("influencer_ambassador_applications").update({
          approval_email_status: "failed",
          approval_email_error: "L’envoi du message de décision n’a pas pu être confirmé.",
          updated_at: new Date().toISOString(),
        }).eq("id", application.id);
        return json({ error: "La décision est enregistrée, mais l’e-mail n’a pas pu être envoyé. Vous pouvez réessayer depuis le QG." }, 502, origin);
      }
    }

    if (action === "invite_partner") {
      const invitationId = safeText(body?.invitation_id, 60);
      const token = typeof body?.token === "string" ? body.token : "";
      if (!/^[0-9a-f-]{36}$/i.test(invitationId) || !/^[0-9a-f]{64}$/i.test(token)) return json({ error: "Invitation invalide." }, 400, origin);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const hashHex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
      const { data: invitation, error: inviteError } = await admin.from("seller_partner_invitations")
        .select("id,shop_id,seller_id,invited_email,status,token_hash,expires_at").eq("id", invitationId).maybeSingle();
      if (inviteError || !invitation || invitation.seller_id !== auth.user.id || invitation.status !== "pending" ||
          new Date(invitation.expires_at).getTime() <= Date.now() || invitation.token_hash !== hashHex)
        return json({ error: "Invitation non valide, expirée ou non autorisée." }, 403, origin);
      const [{ data: shop }, { data: seller }] = await Promise.all([
        admin.from("shops").select("name").eq("id", invitation.shop_id).maybeSingle(),
        admin.auth.admin.getUserById(invitation.seller_id),
      ]);
      const sellerName = safeText(seller?.user?.user_metadata?.full_name, 100) || safeText(seller?.user?.email, 100) || "Un vendeur VAlex";
      const inviteUrl = SITE_URL + "/#/invitation-partenaire?token=" + encodeURIComponent(token);
      let messageId = "";
      try {
        messageId = await sendEmail(secrets, invitation.invited_email, "",
          "Invitation à un partenariat VAlex Boutique", "Vous êtes invité à devenir partenaire",
          [
            sellerName + " vous invite à collaborer sur la boutique « " + safeText(shop?.name, 120) + " ».",
            "Le contrat prévoit une commission obligatoire de 5 % et une durée initiale d’un an, renouvelable explicitement.",
            "Connectez-vous avec cette adresse e-mail confirmée et examinez les conditions. Après acceptation, le propriétaire vous attribuera les permissions nécessaires ; vous pourrez ensuite consulter vos droits et accéder uniquement aux outils autorisés.",
            "Vos commissions VAlex seront consultables dans le portefeuille de votre compte. Aucun numéro de téléphone ni compte MonCash/NatCash n’est requis pour recevoir les commissions dans VAlex.",
            "Ce lien est personnel, à usage unique et expire le " + new Date(invitation.expires_at).toLocaleDateString("fr-FR") + ".",
          ], "Examiner et accepter", inviteUrl, "seller-partner-invitation");
      } catch (e) {
        const failure = e instanceof Error ? safeText(e.message, 240) : "Échec de l’envoi du message.";
        await admin.from("seller_partner_invitations").update({
          email_status: "failed",
          email_error: failure,
          email_last_event_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }).eq("id", invitation.id).eq("status", "pending");
        // Keep the invitation pending so the owner can retry without losing the audit trail.
        throw e;
      }
      const { error: trackingError } = await admin.from("seller_partner_invitations").update({
        email_status: "accepted_by_provider",
        email_message_id: messageId,
        email_sent_at: new Date().toISOString(),
        email_last_event_at: new Date().toISOString(),
        email_error: null,
        updated_at: new Date().toISOString()
      }).eq("id", invitation.id).eq("status", "pending");
      if (trackingError) console.error("partner email tracking update failed", trackingError.message);
      return json({ ok: true, invitation_id: invitation.id, expires_at: invitation.expires_at, provider_status: "accepted", delivery_confirmed: false }, 200, origin);
    }

    if (action === "check_partner_email_status") {
      const invitationId = safeText(body?.invitation_id, 60);
      if (!/^[0-9a-f-]{36}$/i.test(invitationId)) return json({ error: "Invitation invalide." }, 400, origin);
      const { data: invitation, error: lookupError } = await admin.from("seller_partner_invitations")
        .select("id,seller_id,email_message_id,email_status").eq("id", invitationId).maybeSingle();
      if (lookupError || !invitation || invitation.seller_id !== auth.user.id) {
        return json({ error: "Invitation introuvable ou non autorisée." }, 403, origin);
      }
      if (!invitation.email_message_id) {
        return json({ ok: true, email_status: invitation.email_status || "not_sent", delivery_confirmed: false }, 200, origin);
      }
      const endpoint = new URL("https://api.brevo.com/v3/smtp/statistics/events");
      endpoint.searchParams.set("messageId", invitation.email_message_id);
      endpoint.searchParams.set("days", "30");
      endpoint.searchParams.set("limit", "20");
      const response = await fetch(endpoint, {
        method: "GET",
        headers: { "api-key": secrets.brevo, "accept": "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      const report = await response.json().catch(() => ({}));
      if (!response.ok) return json({ error: "Brevo ne peut pas encore vérifier la livraison (" + response.status + ")." }, 502, origin);
      const events = Array.isArray(report?.events) ? report.events : [];
      const normalized = events.map((event: any) => ({
        kind: String(event?.event || "").toLowerCase().replace(/[^a-z]/g, ""),
        date: event?.date || null,
        reason: safeText(event?.reason, 180),
      }));
      const has = (kind: string) => normalized.some((event: any) => event.kind === kind);
      let emailStatus = invitation.email_status || "accepted_by_provider";
      if (has("clicked") || has("click")) emailStatus = "clicked";
      else if (has("opened") || has("open")) emailStatus = "opened";
      else if (has("delivered")) emailStatus = "delivered";
      else if (has("hardbounce")) emailStatus = "hard_bounce";
      else if (has("softbounce")) emailStatus = "soft_bounce";
      else if (has("blocked")) emailStatus = "blocked";
      else if (has("invalidemail") || has("invalid")) emailStatus = "invalid";
      else if (has("spam")) emailStatus = "spam";
      else if (has("deferred")) emailStatus = "deferred";
      else if (has("error")) emailStatus = "error";
      else if (has("sent") || has("request")) emailStatus = "sent";
      const latest = normalized.map((event: any) => event.date ? new Date(event.date).getTime() : 0)
        .filter((time: number) => Number.isFinite(time) && time > 0).sort((a: number, b: number) => b - a)[0];
      const deliveryEvent = normalized.find((event: any) => event.kind === "delivered") ||
        normalized.find((event: any) => event.kind === "opened" || event.kind === "open" || event.kind === "clicked" || event.kind === "click");
      const deliveryTime = deliveryEvent?.date ? new Date(deliveryEvent.date).getTime() : latest;
      const delivered = ["delivered", "opened", "clicked"].includes(emailStatus);
      const failure = ["hard_bounce", "soft_bounce", "blocked", "invalid", "spam", "error"].includes(emailStatus);
      const reason = normalized.find((event: any) => event.reason)?.reason || null;
      const { error: updateError } = await admin.from("seller_partner_invitations").update({
        email_status: emailStatus,
        email_delivered_at: delivered ? (deliveryTime ? new Date(deliveryTime).toISOString() : new Date().toISOString()) : null,
        email_last_event_at: latest ? new Date(latest).toISOString() : new Date().toISOString(),
        email_error: failure ? (reason || emailStatus) : null,
        updated_at: new Date().toISOString()
      }).eq("id", invitation.id).eq("seller_id", auth.user.id);
      if (updateError) return json({ error: "Statut reçu, mais impossible de l’enregistrer." }, 500, origin);
      return json({ ok: true, email_status: emailStatus, delivery_confirmed: delivered, last_event_at: latest ? new Date(latest).toISOString() : null }, 200, origin);
    }

    if (action === "invite_client") {
      if (!validEmail(body?.email)) return json({ error: "Adresse e-mail invalide." }, 400, origin);
      const { data: invitation, error } = await auth.client.rpc("influencer_client_invite_create", {
        p_email: body.email,
      });
      if (error || !invitation?.token || !invitation?.invitation_id) {
        return json({ error: error?.message || "Invitation client impossible." }, 400, origin);
      }
      const [{ data: app }, { data: ambassador }] = await Promise.all([
        admin.from("influencer_applications")
          .select("public_name").eq("user_id", auth.user.id).eq("status", "verified").maybeSingle(),
        admin.from("influencer_ambassador_applications")
          .select("tiktok_handle").eq("user_id", auth.user.id).eq("status", "approved").maybeSingle(),
      ]);
      const applicantName = safeText(app?.public_name, 100) ||
        (ambassador?.tiktok_handle ? "Ambassadeur @" + safeText(ambassador.tiktok_handle, 80) : "Un partenaire VAlex approuvé");
      try {
        const link = SITE_URL + "/#/invitation-client?token=" + encodeURIComponent(invitation.token);
        await sendEmail(
          secrets, invitation.email, "",
          "Vous êtes invité à découvrir VAlex Boutique",
          "Une personne vous invite sur VAlex",
          [
            applicantName + " vous invite à découvrir VAlex Boutique.",
            "Ouvrez le lien, créez votre compte ou connectez-vous avec cette adresse e-mail, puis confirmez-la pour accepter le parrainage.",
            "Cette invitation est personnelle, expire dans 7 jours et ne peut être acceptée qu’une seule fois.",
          ],
          "Accepter l’invitation", link, "client-referral-invitation",
        );
      } catch (e) {
        await cancelClientInvitation(invitation.invitation_id);
        throw e;
      }
      return json({ ok: true, invitation_id: invitation.invitation_id, expires_at: invitation.expires_at }, 200, origin);
    }

    if (action === "invite_seller") {
      if (!validEmail(body?.email)) return json({ error: "Adresse e-mail invalide." }, 400, origin);
      const { data: invitation, error } = await auth.client.rpc("influencer_shop_invite_create", {
        p_email: body.email,
      });
      if (error || !invitation?.token || !invitation?.invitation_id) {
        return json({ error: error?.message || "Invitation vendeur impossible." }, 400, origin);
      }
      const [{ data: app }, { data: ambassador }] = await Promise.all([
        admin.from("influencer_applications")
          .select("public_name").eq("user_id", auth.user.id).eq("status", "verified").maybeSingle(),
        admin.from("influencer_ambassador_applications")
          .select("tiktok_handle").eq("user_id", auth.user.id).eq("status", "approved").maybeSingle(),
      ]);
      const applicantName = safeText(app?.public_name, 100) ||
        (ambassador?.tiktok_handle ? "Ambassadeur @" + safeText(ambassador.tiktok_handle, 80) : "Un partenaire VAlex approuvé");
      try {
        const link = SITE_URL + "/#/invitation-vendeur?token=" + encodeURIComponent(invitation.token);
        const messageId = await sendEmail(
          secrets, invitation.email, "",
          "Vous êtes invité à rejoindre VAlex Boutique",
          "Une personne souhaite vous accompagner sur VAlex",
          [
            applicantName + " vous invite à rejoindre VAlex Boutique et à associer votre boutique existante ou celle que vous allez créer.",
            "Vous gardez le contrôle de votre compte et déciderez séparément si vous autorisez ensuite cette personne à gérer certains éléments de votre boutique.",
            "L’accès à votre boutique ne sera jamais ouvert sans votre accord.",
          ],
          "Consulter l’invitation", link, "seller-invitation",
        );
        const sentAt = new Date().toISOString();
        const { error: trackingError } = await admin.from("influencer_shop_invitations").update({
          email_status: "accepted_by_provider",
          email_message_id: messageId,
          email_sent_at: sentAt,
          email_last_event_at: sentAt,
          email_error: null,
          updated_at: sentAt,
        }).eq("id", invitation.invitation_id).eq("influencer_id", auth.user.id);
        return json({
          ok: true,
          invitation_id: invitation.invitation_id,
          expires_at: invitation.expires_at,
          email_status: "accepted_by_provider",
          email_tracking_saved: !trackingError,
        }, 200, origin);
      } catch (e) {
        await cancelSellerInvitation(invitation.invitation_id, e instanceof Error ? e.message : "Échec d’envoi.");
        throw e;
      }
    }

    if (action === "request_access") {
      const { data: requestId, error } = await auth.client.rpc("influencer_shop_request_access", {
        p_invitation_id: body?.invitation_id,
        p_shop_id: body?.shop_id,
        p_requested_access_level: body?.access_level ?? "publisher",
        p_requested_permissions: body?.permissions ?? [
          "products.read", "products.create", "products.update", "media.manage", "metrics.views",
        ],
      });
      if (error || !requestId) return json({ error: error?.message || "Demande d’accès impossible." }, 400, origin);

      const { data: request } = await admin.from("influencer_shop_access_requests")
        .select("id,seller_id,influencer_id,shop_id,requested_access_level,requested_permissions")
        .eq("id", requestId).maybeSingle();
      if (!request) return json({ error: "Demande créée, mais destinataire introuvable." }, 202, origin);

      const [{ data: app }, { data: ambassador }, { data: shop }, { data: seller }] = await Promise.all([
        admin.from("influencer_applications").select("public_name").eq("user_id", request.influencer_id).eq("status", "verified").maybeSingle(),
        admin.from("influencer_ambassador_applications").select("tiktok_handle").eq("user_id", request.influencer_id).eq("status", "approved").maybeSingle(),
        admin.from("shops").select("name").eq("id", request.shop_id).maybeSingle(),
        admin.auth.admin.getUserById(request.seller_id),
      ]);
      const applicantName = safeText(app?.public_name, 100) ||
        (ambassador?.tiktok_handle ? "Ambassadeur @" + safeText(ambassador.tiktok_handle, 80) : "Un partenaire VAlex approuvé");
      const sellerEmail = seller?.user?.email ?? "";
      if (!validEmail(sellerEmail) || !seller?.user?.email_confirmed_at) {
        await admin.from("influencer_shop_access_requests").update({ status: "cancelled" }).eq("id", requestId);
        return json({ error: "Le vendeur doit confirmer son adresse e-mail avant de recevoir la demande." }, 409, origin);
      }
      const permissions = (request.requested_permissions as string[])
        .map((p) => PERMISSION_LABELS[p] || p).join(" • ");
      const link = SITE_URL + "/#/consentement-influenceur?request=" + encodeURIComponent(requestId);
      try {
        await sendEmail(
          secrets, sellerEmail, "",
          "Demande d’accès à votre boutique VAlex",
          "Un influenceur demande votre autorisation",
          [
            applicantName + " souhaite travailler sur la boutique « " + safeText(shop?.name, 120) + " ».",
            "Niveau demandé : " + request.requested_access_level + ".",
            "Autorisations proposées : " + permissions + ".",
            "Vous pouvez accepter, réduire les permissions ou refuser. Aucun accès ne sera accordé avant votre décision.",
            "Les paiements, montants encaissés, soldes, retraits et informations bancaires restent hors de portée de l’influenceur.",
          ],
          "Examiner la demande", link, "seller-access-consent",
        );
      } catch (e) {
        await admin.from("influencer_shop_access_requests").update({ status: "cancelled" }).eq("id", requestId);
        throw e;
      }
      return json({ ok: true, request_id: requestId }, 200, origin);
    }

    if (action === "access_decision_notice") {
      const requestId = safeText(body?.request_id, 60);
      if (!/^[0-9a-f-]{36}$/i.test(requestId)) return json({ error: "Demande invalide." }, 400, origin);
      const { data: request } = await admin.from("influencer_shop_access_requests")
        .select("id,seller_id,influencer_id,shop_id,status")
        .eq("id", requestId).maybeSingle();
      if (!request || request.seller_id !== auth.user.id || !["approved", "rejected"].includes(request.status)) {
        return json({ error: "Aucune décision vendeur valide trouvée." }, 403, origin);
      }
      const [{ data: app }, { data: ambassador }, { data: shop }, { data: influencer }] = await Promise.all([
        admin.from("influencer_applications").select("public_name").eq("user_id", request.influencer_id).eq("status", "verified").maybeSingle(),
        admin.from("influencer_ambassador_applications").select("tiktok_handle").eq("user_id", request.influencer_id).eq("status", "approved").maybeSingle(),
        admin.from("shops").select("name").eq("id", request.shop_id).maybeSingle(),
        admin.auth.admin.getUserById(request.influencer_id),
      ]);
      const target = influencer?.user?.email ?? "";
      if (!validEmail(target)) return json({ error: "Adresse du partenaire indisponible." }, 409, origin);
      const applicantName = safeText(app?.public_name, 100) ||
        (ambassador?.tiktok_handle ? "Ambassadeur @" + safeText(ambassador.tiktok_handle, 80) : "Partenaire VALEX");
      let commissionParagraph = "";
      if (request.status === "approved") {
        const { data: attribution, error: attributionError } = await admin
          .from("influencer_shop_attributions")
          .select("commission_rate_bps")
          .eq("access_request_id", requestId)
          .maybeSingle();
        const rate = Number(attribution?.commission_rate_bps);
        if (attributionError || !Number.isInteger(rate) || rate < 200 || rate > 2500) {
          return json({ error: "Le taux de commission choisi par le vendeur n’a pas pu être vérifié." }, 409, origin);
        }
        commissionParagraph = "Le vendeur a choisi une commission de " +
          (rate / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
          " % sur les ventes effectivement payées, après réductions et hors frais de livraison. Aucune commission n’est due sur une commande annulée ou remboursée.";
      }
      await sendEmail(
        secrets, target, applicantName,
        request.status === "approved" ? "Accès accordé à une boutique VAlex" : "Demande d’accès refusée",
        request.status === "approved" ? "Le vendeur a accepté la collaboration" : "Le vendeur a refusé la demande",
        [
          "La décision concerne la boutique « " + safeText(shop?.name, 120) + " ».",
          ...(commissionParagraph ? [commissionParagraph] : []),
          request.status === "approved"
            ? "Les autorisations accordées sont maintenant visibles dans votre espace Ambassadeur."
            : "Aucun accès à cette boutique n’a été ouvert.",
        ],
        "Ouvrir mon espace ambassadeur", SITE_URL + "/#/programme-ambassadeur", "access-decision",
      );
      return json({ ok: true }, 200, origin);
    }

    return json({ error: "Action inconnue." }, 400, origin);
  } catch (_) {
    // Do not expose provider names, vendor responses, request IDs or secret configuration to the browser.
    return json({
      error: "L’opération n’a pas pu être finalisée. Vérifiez les informations puis réessayez."
    }, 502, origin);
  }
}
Deno.serve(handle);
