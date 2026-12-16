import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const API = "https://api.tranzak.co/api/gateway/v1";
const ORIGINS = new Set([
  "https://valexboutique.store",
  "https://www.valexboutique.store",
  "https://valexboutique01.pages.dev",
]);
type Env = "test" | "live";
type Method = "moncash" | "natcash";
type PaymentData = Record<string, unknown>;

function out(body: unknown, status = 200, origin?: string | null) {
  const h = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  if (origin && ORIGINS.has(origin)) {
    h.set("access-control-allow-origin", origin);
    h.set("vary", "Origin");
    h.set("access-control-allow-headers", "authorization, apikey, content-type, x-client-info");
    h.set("access-control-allow-methods", "POST, OPTIONS");
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: h });
}
function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function cents(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const amount = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  return Number.isSafeInteger(amount) && amount <= 100000000 ? amount : null;
}
function asAmount(centsValue: number): number {
  return Number((centsValue / 100).toFixed(2));
}
function safePaymentUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048) return "";
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    const safeTranzakHost = host === "tranzak.co" || host.endsWith(".tranzak.co");
    const safeTranzakCheckout = safeTranzakHost && u.pathname.startsWith("/commerce/pay/");
    const safeMoncashHost = host === "sandbox.moncashbutton.digicelgroup.com" ||
      host === "moncashbutton.digicelgroup.com";
    const moncashTokens = u.searchParams.getAll("token");
    const safeMoncashRedirect = safeMoncashHost &&
      u.pathname === "/Moncash-middleware/Payment/Redirect" &&
      moncashTokens.length === 1 &&
      moncashTokens[0].length >= 8 &&
      moncashTokens[0].length <= 512;
    // NatCash checkout is served on this exact Natcom-owned host and root path.
    // Keep the query string intact because it carries the hosted payment session.
    const safeNatcashRedirect = host === "merchantpay.natcom.com.ht" &&
      u.pathname === "/" && u.search.length > 1;
    return u.protocol === "https:" && !u.username && !u.password && !u.port && !u.hash &&
      (safeTranzakCheckout || safeMoncashRedirect || safeNatcashRedirect) ? u.toString() : "";
  } catch {
    return "";
  }
}
function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hmacHex(secret: string, raw: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bodyBuffer = new ArrayBuffer(raw.byteLength);
  new Uint8Array(bodyBuffer).set(raw);
  return bytesToHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, bodyBuffer)));
}
async function vault(names: string[]): Promise<Record<string, string>> {
  const { data, error } = await db.rpc("vault_get", { p_names: names });
  if (error) throw new Error("Les secrets Tranzak ne sont pas accessibles côté serveur.");
  return (data ?? {}) as Record<string, string>;
}
async function config(env: Env): Promise<{ apiKey: string; env: Env }> {
  const name = "tranzak_sk_" + env;
  const secrets = await vault([name]);
  const apiKey = String(secrets[name] ?? "");
  const prefix = env === "live" ? "tk_live_" : "tk_test_";
  if (!apiKey.startsWith(prefix)) throw new Error("La clé API Tranzak est absente ou ne correspond pas à l’environnement demandé.");
  return { apiKey, env };
}
async function activeConfig(): Promise<{ apiKey: string; env: Env }> {
  const { data, error } = await db.from("payment_providers")
    .select("mode,active").eq("code", "tranzak").maybeSingle();
  if (error || !data || data.active !== true || !["live", "test"].includes(data.mode)) {
    throw new Error("Tranzak n’est pas activé dans les réglages de paiement VAlex.");
  }
  const { data: setting, error: settingError } = await db.from("app_settings")
    .select("value").eq("key", "online_pay").maybeSingle();
  if (settingError || setting?.value !== "on") throw new Error("Les paiements VAlex sont temporairement désactivés.");
  return await config(data.mode as Env);
}
async function userFrom(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  return !error && data.user ? data.user : null;
}
async function profileFor(userId: string) {
  const [{ data: profile }, { data: auth }] = await Promise.all([
    db.from("profiles").select("first_name,last_name,phone").eq("id", userId).maybeSingle(),
    db.auth.admin.getUserById(userId),
  ]);
  const rawPhone = String(profile?.phone ?? "").replace(/\D/g, "");
  const phone = rawPhone.startsWith("509") && rawPhone.length === 11 ? rawPhone.slice(3) : rawPhone;
  if (phone.length !== 8) throw new Error("Ajoutez un numéro haïtien valide de 8 chiffres à votre profil avant de payer.");
  const email = auth?.user?.email;
  if (!email) throw new Error("Votre compte doit posséder une adresse email valide.");
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim() || "Client VAlex";
  return { name, email, phone: "+509" + phone };
}
async function apiCall(apiKey: string, path: string, method = "GET", body?: unknown, idempotencyKey?: string) {
  const headers: Record<string, string> = { "X-Api-Key": apiKey, "Accept": "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  let response: Response;
  try {
    response = await fetch(API + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Connexion à Tranzak impossible. La tentative reste enregistrée pour éviter un double paiement.");
  }
  const raw = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errorCode = String(asObject(raw).error ?? asObject(raw).code ?? "");
    console.warn("VALEX_TRANZAK_API_REJECT", JSON.stringify({ status: response.status, code: errorCode.slice(0, 80), path }));
    const message = response.status === 403
      ? "Tranzak n’a pas autorisé ce moyen de paiement pour ce compte."
      : response.status === 422
        ? "Tranzak a refusé les paramètres du paiement. Vérifiez le montant et le moyen choisi."
        : "Tranzak n’a pas pu traiter la demande. Le statut sera vérifié avant toute nouvelle tentative.";
    const error = new Error(message);
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return asObject(raw);
}
function unwrapPayment(raw: Record<string, unknown>): PaymentData {
  return asObject(raw.data ?? raw.payment ?? raw.session ?? raw);
}
async function createSession(
  apiKey: string,
  input: {
    amountCents: number;
    method: Method;
    name: string;
    email: string;
    phone: string;
    reference: string;
    description: string;
    metadata: Record<string, unknown>;
    idempotencyKey: string;
    env: Env;
  },
) {
  const raw = await apiCall(apiKey, "/checkout-sessions", "POST", {
    amount: asAmount(input.amountCents),
    currency: "HTG",
    payment_method: input.method,
    customer_name: input.name,
    customer_email: input.email,
    customer_phone: input.phone,
    reference: input.reference,
    description: input.description,
    metadata: input.metadata,
    platform: "valex",
    platform_version: "1.0",
  }, input.idempotencyKey);

  // A checkout creation can return its transaction and session identifiers
  // before the redirect URL is populated. Recover the same session by its
  // session_id; never create a second session to obtain a missing URL.
  const created = unwrapPayment(raw);
  let p: Record<string, unknown> = { ...created };
  let recoveredBySessionLookup = false;
  const initialSessionId = String(created.session_id ?? "");
  if (!safePaymentUrl(created.payment_url) && /^[A-Za-z0-9_-]{5,80}$/.test(initialSessionId)) {
    try {
      const detailRaw = await apiCall(
        apiKey,
        "/checkout-sessions/" + encodeURIComponent(initialSessionId),
      );
      const detail = unwrapPayment(detailRaw);
      p = { ...created, ...detail };
      recoveredBySessionLookup = true;
    } catch (error) {
      const status = Number((error as Error & { status?: number }).status ?? 0);
      console.warn("VALEX_TRANZAK_SESSION_LOOKUP_RECOVERY_FAILED", JSON.stringify({
        hasSessionId: true,
        status: Number.isFinite(status) ? status : 0,
      }));
    }
  }

  const paymentId = String(p.transaction_id ?? created.transaction_id ?? "");
  const sessionId = String(p.session_id ?? created.session_id ?? "");
  const paymentUrl = safePaymentUrl(p.payment_url);
  const actualAmount = cents(p.amount);
  const actualMethod = String(p.payment_method ?? "");
  const actualReference = String(p.reference ?? "");
  const actualCurrency = String(p.currency ?? "");
  const testMode = typeof p.test_mode === "boolean" ? p.test_mode : null;
  const valid = Boolean(paymentId && sessionId && paymentUrl) &&
    actualAmount === input.amountCents &&
    actualMethod === input.method &&
    actualReference === input.reference &&
    actualCurrency === "HTG" &&
    (testMode === null || testMode === (input.env === "test"));
  if (!valid) {
    let paymentUrlHost = "";
    let paymentUrlPathPrefix = "";
    try {
      const parsed = new URL(String(p.payment_url ?? ""));
      paymentUrlHost = parsed.hostname.toLowerCase();
      paymentUrlPathPrefix = parsed.pathname.split("/").slice(0, 3).join("/");
    } catch {
      // Do not log the raw URL or any query token.
    }
    console.error("VALEX_TRANZAK_SESSION_MISMATCH", JSON.stringify({
      hasPaymentId: Boolean(paymentId),
      hasSessionId: Boolean(sessionId),
      hasPaymentUrl: Boolean(paymentUrl),
      hasRawPaymentUrl: Boolean(p.payment_url),
      paymentUrlHost,
      paymentUrlPathPrefix,
      recoveredBySessionLookup,
      amountMatches: actualAmount === input.amountCents,
      methodMatches: actualMethod === input.method,
      referenceMatches: actualReference === input.reference,
      currency: actualCurrency,
      testMode,
      expectedEnv: input.env,
    }));
    throw new Error("Le lien de paiement n’a pas pu être validé. La même tentative est conservée et sera récupérée sans créer de doublon.");
  }
  return {
    paymentId,
    sessionId,
    paymentUrl,
    reference: actualReference,
  };
}
async function groupForBuyer(id: string, buyer: string) {
  const { data, error } = await db.from("checkout_groups")
    .select("id,buyer_id,provider,method,currency,amount_cents,status,environment,idempotency_key,provider_payment_id,provider_reference,checkout_url,expires_at,metadata")
    .eq("id", id).eq("buyer_id", buyer).maybeSingle();
  if (error) throw new Error("Impossible de lire le paiement demandé.");
  return data;
}
async function paymentById(apiKey: string, id: string) {
  if (!/^[A-Za-z0-9_-]{5,80}$/.test(id)) throw new Error("Identifiant Tranzak invalide.");
  let raw = await apiCall(apiKey, "/payments/" + encodeURIComponent(id));
  let p = unwrapPayment(raw);
  const status = String(p.status ?? "");
  if (status === "pending" || status === "processing") {
    await apiCall(apiKey, "/payments/" + encodeURIComponent(id) + "/verify", "POST", {});
    raw = await apiCall(apiKey, "/payments/" + encodeURIComponent(id));
    p = unwrapPayment(raw);
  }
  return p;
}
async function paymentByReference(apiKey: string, reference: string) {
  if (!/^VALEX-(?:WALLET|ORDER)-[A-Za-z0-9-]{8,80}$/.test(reference)) throw new Error("Référence de paiement invalide.");
  const raw = await apiCall(apiKey, "/payments/reference/" + encodeURIComponent(reference));
  return unwrapPayment(raw);
}
async function feeSettings(method: Method, amountCents: number) {
  const keys = ["tranzak_moncash_fee_bps", "tranzak_natcash_fee_bps", "tranzak_natcash_min_fee_cents"];
  const { data, error } = await db.from("app_settings").select("key,value").in("key", keys);
  if (error) throw new Error("Impossible de lire les paramètres de frais Tranzak.");
  const values: Record<string, string> = {};
  for (const row of data ?? []) values[String(row.key)] = String(row.value);
  const bpsRaw = method === "moncash" ? values.tranzak_moncash_fee_bps : values.tranzak_natcash_fee_bps;
  const bps = Number(bpsRaw ?? "450");
  const natMinimum = Number(values.tranzak_natcash_min_fee_cents ?? "2000");
  if (!Number.isInteger(bps) || bps < 0 || bps > 2000 || !Number.isInteger(natMinimum) || natMinimum < 0) {
    throw new Error("Les paramètres de frais Tranzak sont invalides.");
  }
  const percentageFee = Math.round(amountCents * bps / 10000);
  return method === "natcash" ? Math.max(percentageFee, natMinimum) : percentageFee;
}
async function verifyPaymentMatches(
  payment: PaymentData,
  expected: { paymentId: string; reference: string; method: Method; amountCents: number },
) {
  const actualId = String(payment.transaction_id ?? "");
  const actualReference = String(payment.reference ?? "");
  const actualMethod = String(payment.payment_method ?? "");
  const actualCurrency = String(payment.currency ?? "");
  const actualAmount = cents(payment.amount);
  if (actualId !== expected.paymentId ||
      actualReference !== expected.reference ||
      actualMethod !== expected.method ||
      actualCurrency !== "HTG" ||
      actualAmount !== expected.amountCents) {
    console.warn("VALEX_TRANZAK_PAYMENT_MISMATCH", JSON.stringify({
      idMatches: actualId === expected.paymentId,
      referenceMatches: actualReference === expected.reference,
      methodMatches: actualMethod === expected.method,
      currency: actualCurrency,
      amountMatches: actualAmount === expected.amountCents,
    }));
    throw new Error("Les données retournées par Tranzak ne correspondent pas au paiement initial. Aucun portefeuille ni commande n’a été crédité.");
  }
}
async function settleWalletTopup(topup: Record<string, unknown>, payment: PaymentData) {
  const paymentId = String(topup.provider_payment_id ?? "");
  const reference = String(topup.provider_reference ?? "");
  const method = String(topup.method ?? "") as Method;
  const amountCents = Number(topup.charge_amount_cents);
  await verifyPaymentMatches(payment, { paymentId, reference, method, amountCents });
  const status = String(payment.status ?? "");
  if (status !== "completed" && status !== "failed") {
    return { status: "pending", paid: false };
  }
  const eventType = status === "completed" ? "payment.succeeded" : "payment.failed";
  const eventId = paymentId + ":" + (status === "completed" ? "payment.success" : "payment.failed");
  const processorFee = status === "completed" ? await feeSettings(method, amountCents) : 0;
  const { data, error } = await db.rpc("buyer_wallet_topup_settle_v2", {
    p_topup_id: String(topup.id),
    p_environment: String(topup.environment),
    p_event_id: eventId,
    p_event_type: eventType,
    p_payment_id: paymentId,
    p_reference: reference,
    p_method: method,
    p_amount_cents: amountCents,
    p_provider: "tranzak",
    p_provider_fee_cents: processorFee,
  });
  if (error) {
    console.error("VALEX_TRANZAK_WALLET_SETTLE_FAILED", JSON.stringify({ topup_id: topup.id, code: error.code ?? null }));
    throw new Error("Le paiement est confirmé par Tranzak, mais le portefeuille n’a pas encore été mis à jour. Ne relancez pas le paiement; contactez VAlex.");
  }
  return { status: String(data ?? (status === "completed" ? "paid" : "failed")), paid: status === "completed" };
}
async function settleOrderGroup(group: Record<string, unknown>, payment: PaymentData) {
  const paymentId = String(group.provider_payment_id ?? "");
  const reference = String(group.provider_reference ?? "");
  const method = String(group.method ?? "") as Method;
  const amountCents = Number(group.amount_cents);
  await verifyPaymentMatches(payment, { paymentId, reference, method, amountCents });
  const status = String(payment.status ?? "");
  if (status !== "completed" && status !== "failed") {
    return { status: "pending", paid: false };
  }
  const eventType = status === "completed" ? "payment.succeeded" : "payment.failed";
  const eventId = paymentId + ":" + (status === "completed" ? "payment.success" : "payment.failed");
  const processorFee = status === "completed" ? await feeSettings(method, amountCents) : 0;
  const netCents = amountCents - processorFee;
  const { data, error } = await db.rpc("checkout_group_settle_v2", {
    p_checkout_group_id: String(group.id),
    p_environment: String(group.environment),
    p_event_id: eventId,
    p_event_type: eventType,
    p_payment_id: paymentId,
    p_provider_reference: reference,
    p_method: method,
    p_currency: "HTG",
    p_amount_cents: amountCents,
    p_fee_cents: processorFee,
    p_net_cents: netCents,
    p_provider: "tranzak",
  });
  if (error) {
    console.error("VALEX_TRANZAK_ORDER_SETTLE_FAILED", JSON.stringify({ checkout_group_id: group.id, code: error.code ?? null }));
    throw new Error("Le paiement est confirmé par Tranzak, mais le règlement de la commande doit être réconcilié. Ne payez pas une deuxième fois.");
  }
  return { status: String(data ?? (status === "completed" ? "paid" : "failed")), paid: status === "completed" };
}
async function createOrder(req: Request, body: Record<string, unknown>, userId: string) {
  const id = String(body.checkout_group_id ?? "");
  const method = String(body.method ?? "") as Method;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["moncash", "natcash"].includes(method)) {
    return out({ error: "Choisissez un moyen de paiement Tranzak valide." }, 400, req.headers.get("origin"));
  }
  const group = await groupForBuyer(id, userId);
  if (!group) return out({ error: "Paiement introuvable." }, 404, req.headers.get("origin"));
  if (group.provider !== "tranzak" || group.method !== method || group.currency !== "HTG") {
    return out({ error: "Les informations du paiement ne correspondent pas au panier." }, 409, req.headers.get("origin"));
  }
  if (["paid", "failed", "expired", "refunded"].includes(String(group.status))) {
    return out({ error: "Ce paiement n’est plus ouvert.", status: group.status }, 409, req.headers.get("origin"));
  }
  if (group.status === "pending" && group.checkout_url && group.provider_payment_id) {
    return out({ checkout_url: group.checkout_url, payment_id: group.provider_payment_id, reference: group.provider_reference, reused: true }, 200, req.headers.get("origin"));
  }
  const { data: provider, error: providerError } = await db.from("payment_providers")
    .select("mode,active").eq("code", "tranzak").maybeSingle();
  if (providerError || !provider?.active || provider.mode !== group.environment) {
    return out({ error: "Tranzak n’est pas encore activé pour ce paiement." }, 503, req.headers.get("origin"));
  }
  const config = await activeConfig();
  if (config.env !== group.environment) return out({ error: "L’environnement Tranzak ne correspond pas au paiement." }, 409, req.headers.get("origin"));
  const customer = await profileFor(userId);
  const reference = String(group.provider_reference || ("VALEX-ORDER-" + String(group.id).replace(/-/g, "")));
  const { error: reserveError } = await db.from("checkout_groups")
    .update({ provider_reference: reference, status: "pending", updated_at: new Date().toISOString() })
    .eq("id", id).eq("buyer_id", userId).eq("provider", "tranzak").in("status", ["created", "pending"]);
  if (reserveError) return out({ error: "Impossible de réserver cette tentative de paiement. Réessayez sans créer une seconde commande." }, 503, req.headers.get("origin"));
  const session = await createSession(config.apiKey, {
    amountCents: Number(group.amount_cents),
    method,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    reference,
    description: "VAlex · paiement groupé " + id,
    metadata: { valex_checkout_group_id: id, valex_buyer_id: userId, purpose: "order_checkout" },
    idempotencyKey: "valex-order-" + id,
    env: config.env,
  });
  const { error: saveError } = await db.from("checkout_groups").update({
    provider_payment_id: session.paymentId,
    provider_reference: session.reference,
    checkout_url: session.paymentUrl,
    status: "pending",
    metadata: { ...asObject(group.metadata), tranzak_session_id: session.sessionId },
    updated_at: new Date().toISOString(),
  }).eq("id", id).eq("buyer_id", userId).eq("provider", "tranzak");
  if (saveError) {
    console.error("VALEX_TRANZAK_ORDER_SAVE_FAILED", JSON.stringify({ checkout_group_id: id }));
    return out({ error: "La session Tranzak existe, mais son suivi reste en cours d’enregistrement. Ne relancez pas la commande." }, 503, req.headers.get("origin"));
  }
  return out({ checkout_url: session.paymentUrl, payment_id: session.paymentId, reference, reused: false }, 200, req.headers.get("origin"));
}
async function orderStatus(req: Request, body: Record<string, unknown>, userId: string) {
  const id = String(body.checkout_group_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return out({ error: "Référence de paiement invalide." }, 400, req.headers.get("origin"));
  const group = await groupForBuyer(id, userId);
  if (!group || group.provider !== "tranzak") return out({ error: "Paiement Tranzak introuvable." }, 404, req.headers.get("origin"));
  if (group.status === "paid" || ["failed", "expired"].includes(String(group.status))) {
    return out({ status: group.status, paid: group.status === "paid", expires_at: group.expires_at }, 200, req.headers.get("origin"));
  }
  if (!group.provider_payment_id || !group.provider_reference) {
    return out({ status: group.status, paid: false, message: "La session n’est pas encore enregistrée chez Tranzak. Réessayez la vérification sans relancer de paiement." }, 200, req.headers.get("origin"));
  }
  const config = await configForExisting(String(group.environment) as Env);
  const payment = await paymentById(config.apiKey, String(group.provider_payment_id));
  const settled = await settleOrderGroup(group, payment);
  return out({ ...settled, expires_at: group.expires_at }, 200, req.headers.get("origin"));
}
async function createWalletTopup(req: Request, body: Record<string, unknown>, userId: string) {
  const amountCents = cents(body.amount_gds);
  const method = String(body.method ?? "moncash") as Method;
  const idempotencyKey = String(body.idempotency_key ?? crypto.randomUUID()).trim();
  if (amountCents === null || amountCents < 10000 || amountCents > 100000000 ||
      !["moncash", "natcash"].includes(method) ||
      !/^[A-Za-z0-9_-]{12,120}$/.test(idempotencyKey)) {
    return out({ error: "Recharge invalide. Montant autorisé : 100 à 1 000 000 HTG." }, 422, req.headers.get("origin"));
  }
  const config = await activeConfig();
  const customer = await profileFor(userId);
  const topupSelect = "id,user_id,provider,environment,method,status,provider_payment_id,provider_reference,checkout_url,provider_session_id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,idempotency_key,expires_at,paid_at,provider_event_id";
  const [sameIntentResult, activeResult] = await Promise.all([
    db.from("buyer_wallet_topups").select(topupSelect)
      .eq("user_id", userId).eq("idempotency_key", idempotencyKey).maybeSingle(),
    db.from("buyer_wallet_topups").select(topupSelect)
      .eq("user_id", userId).in("status", ["created", "pending", "review"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (sameIntentResult.error || activeResult.error) {
    return out({ error: "Impossible de vérifier une recharge déjà en cours." }, 503, req.headers.get("origin"));
  }
  const sameIntent = sameIntentResult.data;
  const activeTopup = activeResult.data;
  if (sameIntent && (sameIntent.provider !== "tranzak" ||
      Number(sameIntent.amount_cents) !== amountCents || sameIntent.method !== method)) {
    return out({ error: "Cette demande de recharge ne correspond plus à son opération initiale." }, 409, req.headers.get("origin"));
  }
  if (sameIntent && (sameIntent.status === "paid" || sameIntent.paid_at || sameIntent.provider_event_id)) {
    return out({ error: "Cette opération a déjà été clôturée. Consultez son statut dans l’historique." }, 409, req.headers.get("origin"));
  }
  if (sameIntent && ["failed", "expired"].includes(String(sameIntent.status))) {
    const expiresAt = Date.parse(String(sameIntent.expires_at ?? ""));
    if (sameIntent.provider_payment_id || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      return out({ error: "Cette tentative est clôturée. Actualisez le portefeuille avant de commencer une nouvelle recharge." }, 409, req.headers.get("origin"));
    }
    // A local timeout happened before VAlex saved the gateway IDs. Reuse the
    // same topup row and the same gateway idempotency key to recover that session.
  }
  if (activeTopup && (!sameIntent || activeTopup.id !== sameIntent.id)) {
    return out({ error: "Une recharge précédente est encore en cours. Vérifiez son statut avant d’en démarrer une autre." }, 409, req.headers.get("origin"));
  }
  const existing = sameIntent ?? activeTopup;
  if (existing?.status === "pending" && existing.checkout_url) {
    return out({
      topup_id: existing.id, checkout_url: existing.checkout_url, payment_id: existing.provider_payment_id,
      amount_cents: existing.amount_cents, fee_cents: existing.fee_cents,
      charge_amount_cents: existing.charge_amount_cents, net_amount_cents: existing.net_amount_cents,
      status: "pending", reused: true,
    }, 200, req.headers.get("origin"));
  }
  let topup: Record<string, unknown>;
  if (existing) {
    topup = existing;
  } else {
    const feeCents = Math.round(amountCents * 500 / 10000);
    const netCents = amountCents - feeCents;
    const referenceId = crypto.randomUUID();
    const { data, error } = await db.from("buyer_wallet_topups").insert({
      user_id: userId,
      amount_cents: amountCents,
      environment: config.env,
      method,
      status: "created",
      fee_cents: feeCents,
      charge_amount_cents: amountCents,
      net_amount_cents: netCents,
      idempotency_key: idempotencyKey,
      provider: "tranzak",
      provider_reference: "VALEX-WALLET-" + referenceId.replace(/-/g, ""),
      expires_at: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
    }).select("id,user_id,provider,environment,method,status,provider_payment_id,provider_reference,checkout_url,provider_session_id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,idempotency_key,expires_at").single();
    if (error || !data) return out({ error: "Impossible d’enregistrer la recharge dans VAlex." }, 503, req.headers.get("origin"));
    topup = data;
  }
  const reference = String(topup.provider_reference ?? "");
  if (topup.provider_payment_id && topup.checkout_url) {
    return out({ topup_id: topup.id, checkout_url: topup.checkout_url, payment_id: topup.provider_payment_id, amount_cents: topup.amount_cents, fee_cents: topup.fee_cents, charge_amount_cents: topup.charge_amount_cents, net_amount_cents: topup.net_amount_cents, status: topup.status, reused: true }, 200, req.headers.get("origin"));
  }
  let session: Awaited<ReturnType<typeof createSession>>;
  try {
    const rawExisting = await apiCall(config.apiKey, "/payments/reference/" + encodeURIComponent(reference));
    const p = unwrapPayment(rawExisting);
    const paymentId = String(p.transaction_id ?? "");
    if (paymentId) {
      const paymentAmount = cents(p.amount);
      const urlFromSession = String(p.payment_url ?? "");
      const safeUrl = safePaymentUrl(urlFromSession);
      if (paymentAmount !== Number(topup.charge_amount_cents) || String(p.currency) !== "HTG" || String(p.reference) !== reference || !safeUrl) {
        throw new Error("La session retrouvée ne correspond pas à la recharge VAlex.");
      }
      session = { paymentId, sessionId: String(topup.provider_session_id ?? ""), paymentUrl: safeUrl, reference };
    } else {
      throw new Error("La transaction existante doit être rapprochée avant toute nouvelle tentative.");
    }
  } catch (lookupError) {
    const status = (lookupError as Error & { status?: number }).status;
    if (status !== 404) {
      return out({ topup_id: topup.id, status: topup.status, error: "Une tentative précédente doit être vérifiée avant la création d’un nouveau paiement." }, 409, req.headers.get("origin"));
    }
    try {
      session = await createSession(config.apiKey, {
        amountCents: Number(topup.charge_amount_cents),
        method,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        reference,
        description: "VAlex · recharge portefeuille acheteur",
        metadata: { valex_buyer_wallet_topup_id: topup.id, valex_buyer_id: userId, purpose: "buyer_wallet_funding" },
        idempotencyKey: "valex-wallet-" + String(topup.id),
        env: config.env,
      });
    } catch (error) {
      return out({ topup_id: topup.id, status: "review", error: error instanceof Error ? error.message : "Création de session impossible." }, 503, req.headers.get("origin"));
    }
  }
  const { error: saveError } = await db.from("buyer_wallet_topups").update({
    provider_payment_id: session.paymentId,
    provider_session_id: session.sessionId || null,
    provider_reference: session.reference,
    checkout_url: session.paymentUrl,
    status: "pending",
  }).eq("id", topup.id).eq("user_id", userId);
  if (saveError) return out({ topup_id: topup.id, status: "review", error: "La session existe, mais son suivi est en cours d’enregistrement. Ne relancez pas la recharge." }, 503, req.headers.get("origin"));
  return out({
    topup_id: topup.id, checkout_url: session.paymentUrl, payment_id: session.paymentId,
    amount_cents: topup.amount_cents, fee_cents: topup.fee_cents,
    charge_amount_cents: topup.charge_amount_cents, net_amount_cents: topup.net_amount_cents,
    status: "pending", reused: false,
  }, 200, req.headers.get("origin"));
}
async function configForExisting(env: Env) {
  if (env !== "live" && env !== "test") throw new Error("Environnement Tranzak invalide.");
  return await config(env);
}
async function topupStatus(req: Request, body: Record<string, unknown>, userId: string) {
  const id = String(body.topup_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return out({ error: "Référence de recharge invalide." }, 400, req.headers.get("origin"));
  const { data: topup, error } = await db.from("buyer_wallet_topups")
    .select("id,user_id,provider,environment,method,status,provider_payment_id,provider_reference,checkout_url,provider_session_id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,provider_fee_cents,expires_at,created_at,paid_at,provider_event_id")
    .eq("id", id).eq("user_id", userId).eq("provider", "tranzak").maybeSingle();
  if (error || !topup) return out({ error: "Recharge introuvable." }, 404, req.headers.get("origin"));

  const createdAt = Date.parse(String(topup.created_at ?? ""));
  const timedOut = Number.isFinite(createdAt) && Date.now() - createdAt >= 10 * 60 * 1000;
  const closeAsUnconfirmed = async () => {
    const { data: closed, error: closeError } = await db.from("buyer_wallet_topups")
      .update({ status: "failed" })
      .eq("id", id).eq("user_id", userId)
      .in("status", ["created", "pending", "review"])
      .is("paid_at", null).is("provider_event_id", null)
      .select("id,status").maybeSingle();
    if (closeError) throw new Error("Le délai de confirmation est dépassé, mais le statut n’a pas pu être enregistré.");
    if (closed) return { ...topup, ...closed };
    const { data: latest, error: latestError } = await db.from("buyer_wallet_topups")
      .select("id,status,paid_at,provider_event_id")
      .eq("id", id).eq("user_id", userId).maybeSingle();
    if (latestError || !latest) throw new Error("Impossible de confirmer le statut de la recharge.");
    return { ...topup, ...latest };
  };

  if (topup.status === "paid" || ["failed", "expired"].includes(String(topup.status))) {
    const { data: wallet } = await db.rpc("my_buyer_wallet");
    return out({ ...topup, paid: topup.status === "paid", wallet }, 200, req.headers.get("origin"));
  }

  if (!topup.provider_payment_id) {
    const result = timedOut && !topup.paid_at && !topup.provider_event_id
      ? await closeAsUnconfirmed()
      : topup;
    const { data: wallet } = await db.rpc("my_buyer_wallet");
    return out({ ...result, paid: false, wallet,
      message: result.status === "failed"
        ? "Échec — paiement non confirmé dans les 10 minutes."
        : "La session n’est pas encore enregistrée. Ne relancez pas le paiement."
    }, 200, req.headers.get("origin"));
  }

  let payment: PaymentData;
  try {
    const cfg = await configForExisting(String(topup.environment) as Env);
    payment = await paymentById(cfg.apiKey, String(topup.provider_payment_id));
  } catch (error) {
    if (!timedOut || topup.paid_at || topup.provider_event_id) throw error;
    const result = await closeAsUnconfirmed();
    const { data: wallet } = await db.rpc("my_buyer_wallet");
    return out({ ...result, paid: false, wallet, message: "Échec — aucune confirmation reçue dans les 10 minutes." }, 200, req.headers.get("origin"));
  }

  const settled = await settleWalletTopup(topup, payment);
  if (settled.status === "pending" && timedOut && !topup.paid_at && !topup.provider_event_id) {
    const result = await closeAsUnconfirmed();
    const { data: wallet } = await db.rpc("my_buyer_wallet");
    return out({ ...result, paid: false, wallet, message: "Échec — aucune confirmation reçue dans les 10 minutes." }, 200, req.headers.get("origin"));
  }

  const { data: latest } = await db.from("buyer_wallet_topups")
    .select("id,status,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,provider_fee_cents,paid_at")
    .eq("id", id).maybeSingle();
  const { data: wallet } = await db.rpc("my_buyer_wallet");
  return out({ ...(latest ?? topup), ...settled, paid: String(latest?.status ?? settled.status) === "paid", wallet }, 200, req.headers.get("origin"));
}
async function settleFromVerifiedPayment(payment: PaymentData, env: Env) {
  const paymentId = String(payment.transaction_id ?? "");
  const reference = String(payment.reference ?? "");
  if (!paymentId || !reference) throw new Error("Paiement Tranzak incomplet.");
  const { data: topup } = await db.from("buyer_wallet_topups")
    .select("id,user_id,provider,environment,method,status,provider_payment_id,provider_reference,amount_cents,charge_amount_cents,net_amount_cents,fee_cents")
    .eq("provider", "tranzak").eq("provider_payment_id", paymentId).maybeSingle();
  if (topup) {
    if (topup.environment !== env || topup.provider_reference !== reference) throw new Error("Référence Tranzak incohérente.");
    return await settleWalletTopup(topup, payment);
  }
  const { data: group } = await db.from("checkout_groups")
    .select("id,buyer_id,provider,method,currency,amount_cents,status,environment,provider_payment_id,provider_reference,expires_at,metadata")
    .eq("provider", "tranzak").eq("provider_payment_id", paymentId).maybeSingle();
  if (group) {
    if (group.environment !== env || group.provider_reference !== reference) throw new Error("Référence Tranzak incohérente.");
    return await settleOrderGroup(group, payment);
  }
  throw new Error("Aucun paiement VAlex ne correspond à cette transaction Tranzak.");
}
async function environmentForPayment(paymentId: string): Promise<Env | null> {
  const [topup, group] = await Promise.all([
    db.from("buyer_wallet_topups")
      .select("environment")
      .eq("provider", "tranzak")
      .eq("provider_payment_id", paymentId)
      .maybeSingle(),
    db.from("checkout_groups")
      .select("environment")
      .eq("provider", "tranzak")
      .eq("provider_payment_id", paymentId)
      .maybeSingle(),
  ]);
  if (topup.error || group.error) {
    throw new Error("Impossible de déterminer l’environnement du paiement Tranzak.");
  }
  const values = [topup.data?.environment, group.data?.environment]
    .filter((value): value is string => typeof value === "string" && value.length > 0);
  const unique = [...new Set(values)];
  if (unique.length !== 1 || (unique[0] !== "live" && unique[0] !== "test")) return null;
  return unique[0] as Env;
}
async function webhook(req: Request) {
  if (req.method !== "POST") return out({ error: "Méthode invalide." }, 405);
  const signature = String(req.headers.get("X-Tranzak-Signature") ?? "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(signature)) return out({ error: "Signature Tranzak invalide." }, 401);
  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.length > 262144) return out({ error: "Webhook trop volumineux." }, 413);
  const secrets = await vault([
    "tranzak_webhook_secret",
    "tranzak_webhook_secret_live",
    "tranzak_webhook_secret_test",
  ]);
  const commonSecret = String(
    secrets.tranzak_webhook_secret ??
    Deno.env.get("TRANZAK_WEBHOOK_SECRET") ??
    ""
  );
  const liveSecret = String(
    secrets.tranzak_webhook_secret_live ??
    Deno.env.get("TRANZAK_WEBHOOK_SECRET_LIVE") ??
    commonSecret
  );
  const testSecret = String(
    secrets.tranzak_webhook_secret_test ??
    Deno.env.get("TRANZAK_WEBHOOK_SECRET_TEST") ??
    commonSecret
  );
  if (!liveSecret && !testSecret) return out({ error: "Secret de webhook Tranzak non configuré dans Supabase Vault." }, 503);
  const [liveExpected, testExpected] = await Promise.all([
    liveSecret ? hmacHex(liveSecret, raw) : Promise.resolve(""),
    testSecret ? hmacHex(testSecret, raw) : Promise.resolve(""),
  ]);
  const liveSignatureValid = Boolean(liveSecret) && equalHex(signature, liveExpected);
  const testSignatureValid = Boolean(testSecret) && equalHex(signature, testExpected);
  if (!liveSignatureValid && !testSignatureValid) return out({ error: "Signature Tranzak invalide." }, 401);
  let event: Record<string, unknown>;
  try {
    event = asObject(JSON.parse(new TextDecoder().decode(raw)));
  } catch {
    return out({ error: "Contenu de webhook invalide." }, 400);
  }
  const eventName = String(req.headers.get("X-Tranzak-Event") ?? event.event ?? "");
  const data = asObject(event.data);
  const paymentId = String(data.transaction_id ?? "");
  if (!paymentId || !["payment.success", "payment.failed", "payment.refunded"].includes(eventName)) {
    return out({ received: true, ignored: true }, 200);
  }

  // One Tranzak website has one webhook secret shared by its test and live API keys.
  // If both signatures match, recover the environment from the VAlex payment row;
  // never guess "live" merely because that comparison happens first.
  const bothEnvironmentsMatch = liveSignatureValid && testSignatureValid;
  const env: Env | null = bothEnvironmentsMatch
    ? await environmentForPayment(paymentId)
    : liveSignatureValid ? "live" : "test";
  if (!env) {
    console.warn("VALEX_TRANZAK_WEBHOOK_ENV_UNRESOLVED", JSON.stringify({ hasPaymentId: Boolean(paymentId) }));
    return out({ error: "Environnement du paiement Tranzak introuvable. La notification doit être réessayée." }, 503);
  }
  const cfg = await configForExisting(env);
  const payment = await paymentById(cfg.apiKey, paymentId);
  const result = await settleFromVerifiedPayment(payment, env);
  if (eventName === "payment.refunded") {
    console.warn("VALEX_TRANZAK_REFUND_EVENT_REQUIRES_MANUAL_REVIEW", JSON.stringify({ payment_id: paymentId }));
    return out({ received: true, status: "review_required" }, 200);
  }
  return out({ received: true, ...result }, 200);
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return origin && ORIGINS.has(origin) ? out({}, 204, origin) : new Response(null, { status: 403 });
  try {
    const url = new URL(req.url);
    if (url.searchParams.get("hook") === "1") return await webhook(req);
    if (req.method !== "POST") return out({ error: "Méthode invalide." }, 405, origin);
    if (origin && !ORIGINS.has(origin)) return out({ error: "Origine non autorisée." }, 403);
    const user = await userFrom(req);
    if (!user) return out({ error: "Connectez-vous pour continuer." }, 401, origin);
    let body: Record<string, unknown>;
    try { body = asObject(await req.json()); } catch { return out({ error: "Requête JSON invalide." }, 400, origin); }
    if (body.action === "create") return await createOrder(req, body, user.id);
    if (body.action === "status") return await orderStatus(req, body, user.id);
    if (body.action === "buyer_wallet_topup_create") return await createWalletTopup(req, body, user.id);
    if (body.action === "buyer_wallet_topup_status") return await topupStatus(req, body, user.id);
    return out({ error: "Action Tranzak inconnue." }, 400, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur serveur.";
    const status = Number((error as Error & { status?: number }).status ?? 503);
    return out({ error: message }, status >= 400 && status <= 599 ? status : 503, req.headers.get("origin"));
  }
});
