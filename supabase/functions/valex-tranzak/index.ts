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
  if (!/^VALEX-(?:WALLET|ORDER|AD)-[A-Za-z0-9-]{8,80}$/.test(reference)) throw new Error("Référence de paiement invalide.");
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
    const feeCents = Math.round(amountCents * 300 / 10000);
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

const TREASURY_API = "https://api.tranzak.co/api/treasury/v1";

type TreasuryResult = { payload: Record<string, unknown>; data: Record<string, unknown> };
async function treasuryCall(apiKey: string, path: string, method = "GET", body?: unknown): Promise<TreasuryResult> {
  let response: Response;
  try {
    response = await fetch(TREASURY_API + path, {
      method,
      headers: {
        "X-API-Key": apiKey,
        "Accept": "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Le service de retrait est momentanément injoignable. Votre portefeuille VALEX n’a pas été débité.");
  }
  const payload = asObject(await response.json().catch(() => ({})));
  if (!response.ok || payload.success === false) {
    const code = String(payload.error ?? payload.code ?? "");
    const error = new Error(
      code === "payouts_not_enabled_for_key"
        ? "Les retraits Tranzak ne sont pas encore autorisés pour le compte VALEX. Aucun montant n’a été débité."
        : code === "insufficient_wallet_balance"
          ? "Les fonds de retrait sont temporairement insuffisants pour ce réseau. Votre portefeuille VALEX n’a pas été débité."
          : String(payload.message ?? "Tranzak ne peut pas traiter ce retrait pour le moment.")
    ) as Error & { status?: number; code?: string; payload?: Record<string, unknown> };
    error.status = response.status;
    error.code = code;
    error.payload = payload;
    throw error;
  }
  return { payload, data: asObject(payload.data ?? payload) };
}

async function settleWalletWithdrawal(
  id: string,
  status: "processing" | "paid" | "rejected",
  details: { providerId?: string; reference?: string; providerStatus?: string; note?: string } = {},
) {
  const { data, error } = await db.rpc("buyer_wallet_withdraw_settle", {
    p_id: id,
    p_status: status,
    p_provider_withdrawal_id: details.providerId ?? null,
    p_provider_reference: details.reference ?? null,
    p_provider_status: details.providerStatus ?? null,
    p_note: details.note ?? null,
  });
  if (error) {
    console.error("VALEX_TRANZAK_WITHDRAWAL_SETTLEMENT_FAILED", JSON.stringify({ withdrawal_id: id, status, code: error.code ?? null }));
    throw new Error("Le résultat du retrait est en cours de rapprochement. Ne soumettez pas une deuxième demande.");
  }
  return data;
}

function payoutDetails(payload: Record<string, unknown>): Record<string, unknown> {
  return asObject(payload.payout ?? payload.data ?? payload);
}

async function settleTranzakPayout(withdrawal: Record<string, unknown>, payout: Record<string, unknown>) {
  const payoutId = String(payout.payout_id ?? "");
  const reference = String(payout.reference ?? withdrawal.provider_reference ?? "");
  const network = String(payout.network ?? "");
  const receiver = String(payout.receiver ?? "").replace(/[^0-9]/g, "");
  const expectedReceiver = String(withdrawal.phone ?? "").replace(/[^0-9]/g, "");
  const amountCents = cents(payout.amount);
  const expectedAmount = Number(withdrawal.amount_cents);
  const currency = String(payout.currency ?? "");
  const status = String(payout.status ?? "");
  if (!payoutId || !reference || reference !== String(withdrawal.provider_reference ?? "") ||
      network !== String(withdrawal.method ?? "") || receiver !== expectedReceiver ||
      amountCents !== expectedAmount || currency !== "HTG") {
    throw new Error("La réponse de décaissement Tranzak ne correspond pas à la demande VALEX.");
  }
  if (status === "completed") {
    return await settleWalletWithdrawal(String(withdrawal.id), "paid", {
      providerId: payoutId, reference, providerStatus: status, note: "Décaissement Tranzak confirmé.",
    });
  }
  if (status === "failed" && String(payout.refund_status ?? "") === "refunded") {
    return await settleWalletWithdrawal(String(withdrawal.id), "rejected", {
      providerId: payoutId, reference, providerStatus: status,
      note: "Tranzak confirme l’échec et le retour des fonds dans son portefeuille de décaissement.",
    });
  }
  return await settleWalletWithdrawal(String(withdrawal.id), "processing", {
    providerId: payoutId, reference, providerStatus: status || "pending",
    note: status === "failed"
      ? "Échec reçu, mais le remboursement du portefeuille Tranzak n’est pas encore confirmé."
      : "Décaissement Tranzak accepté; confirmation finale en attente.",
  });
}

async function findWithdrawalByReference(reference: string, userId?: string) {
  let query = db.from("buyer_wallet_withdrawals")
    .select("id,user_id,idempotency_key,amount_cents,fee_cents,method,phone,status,provider_reference,provider_withdrawal_id,provider_status")
    .eq("provider_reference", reference);
  if (userId) query = query.eq("user_id", userId);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error("Impossible de lire le suivi du retrait.");
  return data;
}

async function walletWithdrawCreate(req: Request, body: Record<string, unknown>, userId: string) {
  const origin = req.headers.get("origin");
  const amountCents = cents(body.amount_gds);
  const idempotencyKey = String(body.idempotency_key ?? "").trim();
  if (amountCents === null || amountCents < 7500 || amountCents > 7500000 ||
      !Number.isInteger(amountCents / 100) ||
      !/^[A-Za-z0-9_-]{12,120}$/.test(idempotencyKey)) {
    return out({ ok: false, error: "Retrait autorisé : 75 à 75 000 GDS, en gourdes entières." }, 422, origin);
  }

  const payoutMethod = await db.from("buyer_wallet_payout_methods")
    .select("method,phone").eq("user_id", userId).maybeSingle();
  const savedPhone = String(payoutMethod.data?.phone ?? "");
  if (payoutMethod.error || !payoutMethod.data ||
      !["moncash", "natcash"].includes(String(payoutMethod.data.method)) ||
      savedPhone.length !== 12 || !savedPhone.startsWith("+509") || !/^[0-9]{8}$/.test(savedPhone.slice(4))) {
    return out({ ok: false, error: "Enregistrez un numéro MonCash ou NatCash valide avant le retrait." }, 422, origin);
  }
  const method = String(payoutMethod.data.method) as Method;
  const phone = String(payoutMethod.data.phone);
  const receiver = phone.replace(/[^0-9]/g, "");

  const same = await db.from("buyer_wallet_withdrawals")
    .select("id,user_id,idempotency_key,amount_cents,fee_cents,method,phone,status,provider_reference,provider_withdrawal_id,provider_status")
    .eq("user_id", userId).eq("idempotency_key", idempotencyKey).maybeSingle();
  if (same.error) return out({ ok: false, error: "Impossible de vérifier cette demande de retrait." }, 503, origin);
  if (same.data) {
    const row = same.data;
    if (Number(row.amount_cents) !== amountCents || row.method !== method || row.phone !== phone) {
      return out({ ok: false, error: "Cette clé correspond déjà à une autre demande de retrait." }, 409, origin);
    }
    if (row.status === "paid" || row.status === "rejected" || row.status === "cancelled") {
      return out({ ok: row.status === "paid", status: row.status, request_id: row.id, payout_amount_gds: row.status === "paid" ? amountCents / 100 : 0 }, 200, origin);
    }
    const ref = String(row.provider_reference ?? "");
    if (ref) {
      try {
        const config = await activeConfig();
        if (config.env !== "live") throw new Error("Les retraits ne sont disponibles qu’en environnement Live.");
        const existing = await treasuryCall(config.apiKey, "/payouts/reference/" + encodeURIComponent(ref));
        const payout = payoutDetails(existing.payload);
        const settled = await settleTranzakPayout(row, payout);
        return out({ ok: true, status: String(settled?.status ?? row.status), request_id: row.id, reference: ref, payout_amount_gds: amountCents / 100, reused: true }, 200, origin);
      } catch (error) {
        const status = Number((error as Error & { status?: number }).status ?? 0);
        const code = String((error as Error & { code?: string }).code ?? "");
        if (status === 404) {
          return out({ ok: true, status: row.status, request_id: row.id, reference: ref, message: "Cette demande doit être rapprochée avant toute nouvelle tentative. Ne la soumettez pas à nouveau." }, 202, origin);
        }
        return out({ ok: true, status: row.status, request_id: row.id, reference: ref, message: (error as Error).message || "Retrait en cours de vérification." }, 202, origin);
      }
    }
    return out({ ok: true, status: row.status, request_id: row.id, message: "Cette demande est déjà enregistrée et doit être rapprochée. Ne la soumettez pas à nouveau." }, 202, origin);
  }

  const active = await db.from("buyer_wallet_withdrawals")
    .select("id,status,method,amount_cents,provider_reference")
    .eq("user_id", userId).in("status", ["requested", "processing"])
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (active.error) return out({ ok: false, error: "Impossible de vérifier les retraits en cours." }, 503, origin);
  if (active.data) {
    return out({ ok: false, status: "processing", error: "Un retrait précédent est encore en cours. Attendez sa confirmation avant d’en créer un autre." }, 409, origin);
  }

  const config = await activeConfig();
  if (config.env !== "live") {
    return out({ ok: false, error: "Les retraits réels nécessitent une clé Tranzak Live." }, 503, origin);
  }
  const feeCents = Math.round(amountCents * 500 / 10000);
  const totalWalletDebit = amountCents + feeCents;
  const wallet = await db.from("wallet_accounts").select("available_cents").eq("user_id", userId).maybeSingle();
  if (wallet.error) {
    return out({ ok: false, error: "Impossible de vérifier le solde disponible VALEX. Aucun montant n’a été débité." }, 503, origin);
  }

  let availableCents = wallet.data ? Number(wallet.data.available_cents) : null;
  if (availableCents === null) {
    // Deploy-before-migration compatibility: read the legacy balance only when
    // no unified account exists yet. The migration creates a wallet_accounts
    // row for every legacy buyer wallet and revokes all writes to buyer_wallets.
    const legacy = await db.from("buyer_wallets").select("balance_cents").eq("user_id", userId).maybeSingle();
    if (legacy.error) {
      return out({ ok: false, error: "Impossible de vérifier le solde disponible VALEX. Aucun montant n’a été débité." }, 503, origin);
    }
    availableCents = legacy.data ? Number(legacy.data.balance_cents) : 0;

    // A concurrent migration may have created the unified account while the
    // legacy lookup waited for the table lock. Prefer the newly committed account.
    if (!legacy.data || availableCents === 0) {
      const retry = await db.from("wallet_accounts").select("available_cents").eq("user_id", userId).maybeSingle();
      if (!retry.error && retry.data) availableCents = Number(retry.data.available_cents);
    }
  }

  if (!Number.isFinite(availableCents) || availableCents < totalWalletDebit) {
    return out({ ok: false, error: "Solde VALEX insuffisant pour le montant demandé et les frais VALEX de 5 %." }, 422, origin);
  }

  // Preflight is deliberately before the VALEX debit: a disabled Tranzak Payouts key,
  // frozen treasury, missing network or insufficient prepaid network wallet cannot charge the user.
  let balance: Record<string, unknown>;
  try {
    const response = await treasuryCall(config.apiKey, "/balance");
    balance = response.data;
  } catch (error) {
    const status = Number((error as Error & { status?: number }).status ?? 0);
    const code = String((error as Error & { code?: string }).code ?? "");
    console.warn("VALEX_TRANZAK_PAYOUT_PREFLIGHT_FAILED", JSON.stringify({ status, code, method }));
    return out({
      ok: false,
      code: code || null,
      debited: false,
      error: (error as Error).message || "Le retrait Tranzak est indisponible. Aucun montant n’a été débité.",
    }, status >= 400 && status <= 599 ? status : 503, origin);
  }
  const networks = Array.isArray(balance.networks) ? balance.networks.map(String) : [];
  const wallets = asObject(balance.wallets);
  const minimums = asObject(balance.minimums);
  const minGds = Number(minimums[method] ?? 25);
  const walletFunds = Number(wallets[method] ?? 0);
  const amountGds = amountCents / 100;
  if (balance.treasury_status !== "active" || balance.payouts_frozen === true || !networks.includes(method)) {
    return out({ ok: false, error: "Les retraits ne sont pas activés pour ce réseau sur le compte VALEX. Aucun montant n’a été débité." }, 503, origin);
  }
  if (!Number.isFinite(minGds) || amountGds < minGds) {
    return out({ ok: false, error: "Le minimum Tranzak pour ce réseau est de " + String(minGds) + " GDS." }, 422, origin);
  }
  const remainingToday = Number(balance.remaining_today ?? 0);
  if (Number.isFinite(remainingToday) && remainingToday < amountGds) {
    return out({ ok: false, error: "La limite quotidienne de retrait Tranzak est atteinte. Aucun montant n’a été débité." }, 422, origin);
  }

  const reference = "VALEX-WD-" + idempotencyKey.slice(0, 80);
  let authorization: Record<string, unknown>;
  try {
    const result = await treasuryCall(config.apiKey, "/payouts/authorize", "POST", {
      amount: amountGds,
      network: method,
      receiver,
      reference,
      description: "VALEX portefeuille utilisateur",
    });
    authorization = asObject(result.data.authorization ?? result.payload.authorization ?? result.data);
  } catch (error) {
    const status = Number((error as Error & { status?: number }).status ?? 0);
    const code = String((error as Error & { code?: string }).code ?? "");
    console.warn("VALEX_TRANZAK_PAYOUT_AUTHORIZE_FAILED", JSON.stringify({ status, code, method }));
    return out({
      ok: false,
      code: code || null,
      debited: false,
      error: (error as Error).message || "Tranzak n’a pas autorisé ce retrait. Aucun montant n’a été débité.",
    }, status >= 400 && status <= 599 ? status : 503, origin);
  }

  const token = String(authorization.authorization_token ?? "");
  const quoteAmount = cents(authorization.amount);
  const providerFee = cents(authorization.fee);
  const totalDebited = cents(authorization.total_debited);
  if (!token || quoteAmount !== amountCents || providerFee === null || totalDebited !== amountCents + providerFee ||
      String(authorization.network ?? "") !== method ||
      String(authorization.receiver ?? "").replace(/[^0-9]/g, "") !== receiver ||
      String(authorization.currency ?? "") !== "HTG") {
    return out({ ok: false, error: "Le devis de retrait Tranzak n’a pas pu être vérifié. Aucun montant VALEX n’a été débité." }, 502, origin);
  }
  if (walletFunds < totalDebited / 100) {
    return out({ ok: false, error: "Le portefeuille de décaissement " + (method === "moncash" ? "MonCash" : "NatCash") + " ne dispose pas des fonds nécessaires. Aucun montant VALEX n’a été débité." }, 402, origin);
  }

  const created = await db.rpc("buyer_wallet_withdraw_create", {
    p_user: userId,
    p_key: idempotencyKey,
    p_amount_cents: amountCents,
    p_method: method,
    p_phone: phone,
    p_fee_cents: 0,
  });
  if (created.error || !created.data?.ok) {
    return out({ ok: false, error: created.error?.message || "Le retrait n’a pas pu être enregistré. Aucun versement externe n’a été lancé." }, 422, origin);
  }
  const requestId = String(created.data.request_id ?? "");
  if (!requestId) return out({ ok: false, error: "Référence interne de retrait absente." }, 503, origin);
  const rowQuery = await db.from("buyer_wallet_withdrawals")
    .select("id,user_id,idempotency_key,amount_cents,fee_cents,method,phone,status,provider_reference,provider_withdrawal_id,provider_status")
    .eq("id", requestId).eq("user_id", userId).single();
  if (rowQuery.error || !rowQuery.data) {
    return out({ ok: true, status: "processing", request_id: requestId, reference, message: "Le retrait est enregistré et doit être rapproché. Ne soumettez pas une deuxième demande." }, 202, origin);
  }
  const row = rowQuery.data;
  if (row.status === "paid" || row.status === "rejected") {
    return out({ ok: row.status === "paid", status: row.status, request_id: requestId, reference, payout_amount_gds: row.status === "paid" ? amountGds : 0 }, 200, origin);
  }
  await db.from("buyer_wallet_withdrawals").update({
    provider_reference: reference,
    provider_status: "authorized",
    admin_note: "Autorisation Tranzak obtenue; envoi du décaissement en cours.",
    updated_at: new Date().toISOString(),
  }).eq("id", requestId).in("status", ["requested", "processing"]);

  let payoutPayload: Record<string, unknown> | null = null;
  let payoutError: unknown = null;
  // The authorization token is single-use: never retry POST /payouts after an
  // uncertain response. Reconcile by merchant reference instead.
  try {
    const result = await treasuryCall(config.apiKey, "/payouts", "POST", { authorization_token: token });
    payoutPayload = payoutDetails(result.payload);
  } catch (error) {
    payoutError = error;
    const code = String((error as Error & { code?: string }).code ?? "");
    if (code === "reference_already_used") {
      try {
        const existing = await treasuryCall(config.apiKey, "/payouts/reference/" + encodeURIComponent(reference));
        payoutPayload = payoutDetails(existing.payload);
      } catch { /* keep processing; never resubmit a one-time token */ }
    }
  }
  if (!payoutPayload) {
    const status = Number((payoutError as Error & { status?: number } | undefined)?.status ?? 0);
    const code = String((payoutError as Error & { code?: string } | undefined)?.code ?? "");
    if (status >= 400 && status < 500 && code !== "payouts_not_enabled_for_key") {
      await settleWalletWithdrawal(requestId, "rejected", {
        reference, providerStatus: code || "payout_request_rejected",
        note: "Tranzak a refusé le décaissement avant son exécution. Remboursement VALEX intégral.",
      });
      return out({ ok: false, status: "rejected", refunded: true, reference: requestId, error: "Tranzak a refusé le décaissement. Les fonds VALEX ont été restitués." }, 422, origin);
    }
    await settleWalletWithdrawal(requestId, "processing", {
      reference, providerStatus: code || "submission_unknown",
      note: "La réponse finale de Tranzak est incertaine; aucun nouveau décaissement ne sera lancé.",
    });
    return out({ ok: true, status: "processing", request_id: requestId, reference: requestId, message: "Le retrait est en cours de confirmation. Ne créez pas une deuxième demande." }, 202, origin);
  }

  // The freshly inserted row does not yet contain the provider reference fetched above.
  // Supply the verified reference to settlement so a completed first response can settle safely.
  const rowForSettlement = { ...row, provider_reference: reference };
  const settled = await settleTranzakPayout(rowForSettlement, payoutPayload);
  const payoutStatus = String(payoutPayload.status ?? "processing");
  return out({
    ok: true,
    status: String(settled?.status ?? payoutStatus),
    request_id: requestId,
    reference: requestId,
    payout_amount_gds: amountGds,
    provider_fee_gds: providerFee / 100,
    message: payoutStatus === "completed"
      ? "Le retrait est confirmé."
      : "Le retrait est accepté et attend la confirmation finale. Ne soumettez pas une deuxième demande.",
  }, payoutStatus === "completed" ? 200 : 202, origin);
}

async function walletWithdrawStatus(req: Request, body: Record<string, unknown>, userId: string) {
  const id = String(body.withdrawal_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return out({ error: "Référence de retrait invalide." }, 400, req.headers.get("origin"));
  const { data: row, error } = await db.from("buyer_wallet_withdrawals")
    .select("id,user_id,amount_cents,fee_cents,method,phone,status,provider_reference,provider_withdrawal_id,provider_status")
    .eq("id", id).eq("user_id", userId).maybeSingle();
  if (error || !row) return out({ error: "Retrait introuvable." }, 404, req.headers.get("origin"));
  if (["paid", "rejected", "cancelled"].includes(String(row.status))) return out({ ...row, ok: row.status === "paid" }, 200, req.headers.get("origin"));
  const reference = String(row.provider_reference ?? "");
  if (!reference) return out({ ...row, ok: true, message: "Demande enregistrée; rapprochement en attente." }, 202, req.headers.get("origin"));
  const config = await activeConfig();
  if (config.env !== "live") return out({ error: "Suivi de retrait Live indisponible." }, 503, req.headers.get("origin"));
  try {
    const result = await treasuryCall(config.apiKey, "/payouts/reference/" + encodeURIComponent(reference));
    const settled = await settleTranzakPayout(row, payoutDetails(result.payload));
    return out({ ...row, ...asObject(settled), ok: true }, 200, req.headers.get("origin"));
  } catch (error) {
    return out({ ...row, ok: true, status: row.status, message: (error as Error).message || "Le retrait reste en vérification." }, 202, req.headers.get("origin"));
  }
}

async function settleTranzakPayoutWebhook(eventName: string, data: Record<string, unknown>) {
  const reference = String(data.reference ?? "");
  const payoutId = String(data.payout_id ?? "");
  if (!reference || !payoutId) throw new Error("Événement de décaissement incomplet.");
  const row = await findWithdrawalByReference(reference);
  if (!row) throw new Error("Aucun retrait VALEX ne correspond à ce décaissement.");
  const status = String(data.status ?? "");
  const network = String(data.network ?? "");
  const receiver = String(data.receiver ?? "").replace(/[^0-9]/g, "");
  const amountCents = cents(data.amount);
  if (network !== String(row.method) ||
      receiver !== String(row.phone).replace(/[^0-9]/g, "") ||
      amountCents !== Number(row.amount_cents) ||
      String(data.currency ?? "") !== "HTG") {
    throw new Error("Les informations du webhook de retrait ne correspondent pas à la demande VALEX.");
  }
  if (eventName === "payout.completed" && status === "completed") {
    return await settleWalletWithdrawal(String(row.id), "paid", {
      providerId: payoutId, reference, providerStatus: status,
      note: "Webhook signé Tranzak : décaissement terminé.",
    });
  }
  if (eventName === "payout.failed" && status === "failed" && String(data.refund_status ?? "") === "refunded") {
    return await settleWalletWithdrawal(String(row.id), "rejected", {
      providerId: payoutId, reference, providerStatus: status,
      note: "Webhook signé Tranzak : décaissement échoué et fonds retournés au portefeuille Tranzak.",
    });
  }
  return await settleWalletWithdrawal(String(row.id), "processing", {
    providerId: payoutId, reference, providerStatus: status || "pending",
    note: "Webhook Tranzak reçu; remboursement externe non confirmé, aucune restitution VALEX automatique.",
  });
}

async function settleAdPayment(attempt: Record<string, unknown>, payment: PaymentData) {
  const paymentId = String(attempt.provider_payment_id ?? "");
  const reference = String(attempt.provider_reference ?? "");
  const method = String(attempt.payment_method ?? "") as Method;
  const amountCents = Number(attempt.amount_cents);
  await verifyPaymentMatches(payment, { paymentId, reference, method, amountCents });
  const paymentStatus = String(payment.status ?? "");
  if (paymentStatus !== "completed" && paymentStatus !== "failed") return { status: "pending", paid: false };
  const eventType = paymentStatus === "completed" ? "payment.succeeded" : "payment.failed";
  const eventId = paymentId + ":" + (paymentStatus === "completed" ? "payment.success" : "payment.failed");
  const processorFee = paymentStatus === "completed" ? await feeSettings(method, amountCents) : 0;
  const { data, error } = await db.rpc("ad_payment_settle", {
    p_attempt_id: String(attempt.id),
    p_environment: String(attempt.environment),
    p_event_id: eventId,
    p_event_type: eventType,
    p_payment_id: paymentId,
    p_reference: reference,
    p_method: method,
    p_amount_cents: amountCents,
    p_fee_cents: processorFee,
  });
  if (error) {
    console.error("VALEX_TRANZAK_AD_SETTLE_FAILED", JSON.stringify({ attempt_id: attempt.id, code: error.code ?? null }));
    throw new Error("Le paiement publicitaire est confirmé, mais son règlement doit être réconcilié. Ne repayez pas.");
  }
  return { status: String(data ?? (paymentStatus === "completed" ? "paid" : "failed")), paid: paymentStatus === "completed" };
}

async function adPaymentCreate(req: Request, body: Record<string, unknown>, userId: string) {
  const shopId = String(body.shop_id ?? "");
  const tier = String(body.tier ?? "");
  const duration = Number(body.duration_hours);
  const method = String(body.method ?? "moncash") as Method;
  const title = String(body.title ?? "").trim();
  const imagePath = String(body.image_path ?? "").trim();
  const targetUrl = String(body.target_url ?? "").trim();
  const key = String(body.idempotency_key ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(shopId) || !["premium", "standard"].includes(tier) ||
      ![1, 24, 168, 720, 2160].includes(duration) || !["moncash", "natcash"].includes(method) ||
      title.length < 3 || imagePath.length < 3 || !/^[A-Za-z0-9_-]{12,120}$/.test(key)) {
    return out({ error: "Paramètres de publicité ou de paiement invalides." }, 422, req.headers.get("origin"));
  }
  const config = await activeConfig();
  const prepared = await db.rpc("ad_payment_prepare", {
    p_user: userId,
    p_shop: shopId,
    p_tier: tier,
    p_duration_hours: duration,
    p_title: title,
    p_image_path: imagePath,
    p_target_url: targetUrl || null,
    p_method: method,
    p_environment: config.env,
    p_idempotency_key: key,
  });
  if (prepared.error || !prepared.data?.attempt_id) {
    return out({ error: prepared.error?.message || "Impossible de préparer le paiement publicitaire." }, 422, req.headers.get("origin"));
  }
  const attemptId = String(prepared.data.attempt_id);
  const existing = await db.from("ad_payment_attempts")
    .select("id,campaign_id,user_id,provider,checkout_method,payment_method,environment,amount_cents,status,idempotency_key,provider_payment_id,provider_reference,checkout_url")
    .eq("id", attemptId).eq("user_id", userId).maybeSingle();
  if (existing.error || !existing.data) return out({ error: "Tentative publicitaire introuvable." }, 503, req.headers.get("origin"));
  const attempt = existing.data;
  if (attempt.status === "paid") return out({ status: "paid", campaign_id: attempt.campaign_id, reused: true }, 200, req.headers.get("origin"));
  if (attempt.checkout_url && attempt.provider_payment_id && attempt.status === "pending") {
    return out({ status: "pending", campaign_id: attempt.campaign_id, checkout_url: attempt.checkout_url, payment_id: attempt.provider_payment_id, reused: true }, 200, req.headers.get("origin"));
  }
  const customer = await profileFor(userId);
  const reference = String(attempt.provider_reference || ("VALEX-AD-" + attempt.id.replace(/-/g, "")));
  let session: Awaited<ReturnType<typeof createSession>>;
  try {
    const raw = await apiCall(config.apiKey, "/payments/reference/" + encodeURIComponent(reference));
    const payment = unwrapPayment(raw);
    const id = String(payment.transaction_id ?? "");
    if (!id) throw new Error("Référence publicitaire existante sans transaction; vérification requise.");
    const paymentUrl = safePaymentUrl(payment.payment_url);
    if (cents(payment.amount) !== Number(attempt.amount_cents) || String(payment.reference) !== reference || String(payment.currency) !== "HTG" || !paymentUrl) {
      throw new Error("La session publicitaire retrouvée ne correspond pas au montant VALEX.");
    }
    session = { paymentId: id, sessionId: String(payment.session_id ?? ""), paymentUrl, reference };
  } catch (lookupError) {
    const status = Number((lookupError as Error & { status?: number }).status ?? 0);
    if (status !== 404) return out({ status: "review", campaign_id: attempt.campaign_id, error: "La tentative publicitaire doit être rapprochée avant toute nouvelle création." }, 409, req.headers.get("origin"));
    session = await createSession(config.apiKey, {
      amountCents: Number(attempt.amount_cents),
      method,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      reference,
      description: "VAlex · publicité boutique",
      metadata: { valex_ad_attempt_id: attempt.id, valex_ad_campaign_id: attempt.campaign_id, valex_buyer_id: userId, purpose: "advertising" },
      idempotencyKey: "valex-ad-" + attempt.id,
      env: config.env,
    });
  }
  const { error: saveError } = await db.from("ad_payment_attempts").update({
    provider_payment_id: session.paymentId,
    provider_reference: session.reference,
    checkout_url: session.paymentUrl,
    status: "pending",
    updated_at: new Date().toISOString(),
  }).eq("id", attempt.id).eq("user_id", userId);
  if (saveError) return out({ status: "review", campaign_id: attempt.campaign_id, error: "La session existe, mais son suivi reste en cours d’enregistrement. Ne relancez pas le paiement." }, 503, req.headers.get("origin"));
  return out({ status: "pending", campaign_id: attempt.campaign_id, checkout_url: session.paymentUrl, payment_id: session.paymentId, amount_cents: attempt.amount_cents, reference: session.reference, reused: false }, 200, req.headers.get("origin"));
}

async function adPaymentStatus(req: Request, body: Record<string, unknown>, userId: string) {
  const key = String(body.idempotency_key ?? "");
  if (!/^[A-Za-z0-9_-]{12,120}$/.test(key)) return out({ error: "Référence publicitaire invalide." }, 400, req.headers.get("origin"));
  const { data: attempt, error } = await db.from("ad_payment_attempts")
    .select("id,campaign_id,user_id,provider,environment,payment_method,amount_cents,status,idempotency_key,provider_payment_id,provider_reference,checkout_url,provider_fee_cents,provider_net_cents")
    .eq("user_id", userId).eq("provider", "tranzak").eq("idempotency_key", key).maybeSingle();
  if (error || !attempt) return out({ error: "Paiement publicitaire introuvable." }, 404, req.headers.get("origin"));
  if (["paid", "failed", "expired", "refunded_to_wallet"].includes(String(attempt.status))) {
    return out({ status: attempt.status, campaign_id: attempt.campaign_id, paid: attempt.status === "paid" }, 200, req.headers.get("origin"));
  }
  if (!attempt.provider_payment_id) return out({ status: attempt.status, campaign_id: attempt.campaign_id, paid: false, checkout_url: attempt.checkout_url }, 202, req.headers.get("origin"));
  const cfg = await configForExisting(String(attempt.environment) as Env);
  const payment = await paymentById(cfg.apiKey, String(attempt.provider_payment_id));
  const settled = await settleAdPayment(attempt, payment);
  return out({ status: settled.status, campaign_id: attempt.campaign_id, paid: settled.paid }, 200, req.headers.get("origin"));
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

  const { data: adAttempt, error: adAttemptError } = await db.from("ad_payment_attempts")
    .select("id,campaign_id,user_id,provider,environment,payment_method,amount_cents,status,provider_payment_id,provider_reference,provider_fee_cents,provider_net_cents")
    .eq("provider", "tranzak").eq("provider_payment_id", paymentId).maybeSingle();
  if (adAttemptError) throw new Error("Impossible de retrouver la campagne publicitaire Tranzak.");
  if (adAttempt) {
    if (adAttempt.environment !== env || adAttempt.provider_reference !== reference) throw new Error("Référence de paiement publicitaire incohérente.");
    return await settleAdPayment(adAttempt, payment);
  }
  throw new Error("Aucun paiement VAlex ne correspond à cette transaction Tranzak.");
}
async function environmentForPayment(paymentId: string): Promise<Env | null> {
  const [topup, group, adAttempt] = await Promise.all([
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
    db.from("ad_payment_attempts")
      .select("environment")
      .eq("provider", "tranzak")
      .eq("provider_payment_id", paymentId)
      .maybeSingle(),
  ]);
  if (topup.error || group.error || adAttempt.error) {
    throw new Error("Impossible de déterminer l’environnement du paiement Tranzak.");
  }
  const values = [topup.data?.environment, group.data?.environment, adAttempt.data?.environment]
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
  if (eventName === "payout.completed" || eventName === "payout.failed") {
    // Payouts are Live-only: a Test signing secret must never settle a real withdrawal.
    if (!liveSignatureValid) {
      return out({ error: "Un événement de décaissement doit être signé avec le secret Live." }, 401);
    }
    try {
      const settled = await settleTranzakPayoutWebhook(eventName, data);
      return out({ received: true, settlement: settled }, 200);
    } catch (error) {
      console.error("VALEX_TRANZAK_PAYOUT_WEBHOOK_RECONCILE_FAILED", JSON.stringify({
        event: eventName,
        code: String((error as Error & { code?: string }).code ?? ""),
      }));
      return out({ error: "Le décaissement reçu doit être rapproché. Tranzak peut renvoyer cette notification." }, 503);
    }
  }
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
    const action = String(body.action ?? "");
    if (["create", "buyer_wallet_topup_create", "buyer_wallet_withdraw_create", "ad_payment_create"].includes(action)) {
      return out({ error: "Ce prestataire est en pause. Aucune nouvelle opération ne peut y être créée." }, 410, origin);
    }
    if (body.action === "create") return await createOrder(req, body, user.id);
    if (body.action === "status") return await orderStatus(req, body, user.id);
    if (body.action === "buyer_wallet_topup_create") return await createWalletTopup(req, body, user.id);
    if (body.action === "buyer_wallet_topup_status") return await topupStatus(req, body, user.id);
    if (body.action === "buyer_wallet_withdraw_create") return await walletWithdrawCreate(req, body, user.id);
    if (body.action === "buyer_wallet_withdraw_status") return await walletWithdrawStatus(req, body, user.id);
    if (body.action === "ad_payment_create") return await adPaymentCreate(req, body, user.id);
    if (body.action === "ad_payment_status") return await adPaymentStatus(req, body, user.id);
    return out({ error: "Action Tranzak inconnue." }, 400, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur serveur.";
    const status = Number((error as Error & { status?: number }).status ?? 503);
    return out({ error: message }, status >= 400 && status <= 599 ? status : 503, req.headers.get("origin"));
  }
});
