// VAlex - logique pure de facturation des taches IA par credits.
// Aucun acces reseau, aucun secret, aucune dependance Deno ou Node.
// Le cout est toujours impose par le serveur : credit_costs.cost_min, jamais
// par le client. Le client ne peut donc ni choisir ni diminuer le prix.
//
// Cycle d'une tache facturee :
//   1. svc_credit_reserve  (avant l'appel IA, cle d'idempotence unique)
//   2. appel IA
//   3. succes  -> svc_pro_quota_consume si un quota Pro couvre la tache,
//                 puis svc_credit_release ; sinon svc_credit_capture
//      echec   -> svc_credit_release
// Capture et liberation sont idempotentes par identifiant de reservation.

const BILLED_TASKS = new Set(["assistant", "seller", "describe", "clean_photo", "seller_photo", "support", "translate", "moderate", "scan_fraud", "shop_layout"]);

// Toutes les actions IA utilisent le meme portefeuille de credits.
// Les couts sont definis exclusivement dans credit_costs cote serveur.

// Publication par photo avant l'ouverture de la boutique : essais a vie.
export const DESCRIBE_FREE_LIFETIME = 5;

export const FREE_TASKS = Object.freeze(new Set());

const RESERVE_ERRORS = Object.freeze({
  insufficient: Object.freeze({
    status: 402,
    code: "insufficient_credits",
    message: (d) =>
      `Credits IA insuffisants : il faut ${d?.cost ?? "?"} credit(s), vous en avez ${d?.available ?? "?"}. Rechargez vos credits depuis votre compte.`,
  }),
  account_suspended: Object.freeze({
    status: 403,
    code: "account_suspended",
    message: () => "Ce compte est suspendu.",
  }),
  no_shop: Object.freeze({
    status: 400,
    code: "no_shop",
    message: () => "Ouvrez d'abord votre boutique pour utiliser cet outil.",
  }),
  unknown_operation: Object.freeze({
    status: 503,
    code: "billing_config",
    message: () => "Le service de credits est momentanement indisponible. Reessayez plus tard.",
  }),
  invalid_amount: Object.freeze({
    status: 503,
    code: "billing_config",
    message: () => "Le service de credits est momentanement indisponible. Reessayez plus tard.",
  }),
  unknown_user: Object.freeze({
    status: 401,
    code: "unknown_user",
    message: () => "Connectez-vous pour utiliser l'assistant VAlex.",
  }),
  idempotency_key_required: Object.freeze({
    status: 500,
    code: "billing_config",
    message: () => "Le service de credits est momentanement indisponible. Reessayez plus tard.",
  }),
});

export function isBilledTask(task) {
  return BILLED_TASKS.has(String(task || ""));
}

export function isFreeTask(task) {
  return FREE_TASKS.has(String(task || ""));
}

/**
 * Choisit l'operation de facturation cote serveur.
 * Le client ne fournit jamais ni le cout ni l'operation.
 *
 * @param {string} task
 * @param {{hasImage?: boolean, wantsWeb?: boolean, hasShop?: boolean, isProBuyer?: boolean, isProSeller?: boolean, assistantPersona?: string, photoAction?: string}} opts
 * @returns {{side: "buyer"|"seller", kind: "chat"|"photo", op: string}|null}
 */
export function billingFor(task, opts = {}) {
  const hasImage = Boolean(opts.hasImage);
  const wantsWeb = Boolean(opts.wantsWeb);
  const hasShop = Boolean(opts.hasShop);
  const isProBuyer = Boolean(opts.isProBuyer);
  const isProSeller = Boolean(opts.isProSeller);
  const assistantPersona = String(opts.assistantPersona || "maky").toLowerCase();
  const photoAction = String(opts.photoAction || "light_enhance");

  switch (String(task || "")) {
    case "assistant":
      // Les assistants Pro utilisent une operation distincte : le prix serveur
      // couvre le modele premium sans toucher aux soldes ou packs existants.
      if (wantsWeb && isProBuyer) {
        return { side: "buyer", kind: "chat", op: "buyer_deep_search" };
      }
      if (hasImage) {
        return { side: "buyer", kind: "chat", op: "buyer_visual_search" };
      }
      if (isProBuyer && assistantPersona === "macy") return { side: "buyer", kind: "chat", op: "buyer_macy" };
      if (isProBuyer && assistantPersona === "ulyss") return { side: "buyer", kind: "chat", op: "buyer_ulyss" };
      return { side: "buyer", kind: "chat", op: "buyer_question" };
    case "seller":
      if (isProSeller && assistantPersona === "macy") return { side: "seller", kind: "chat", op: "seller_macy" };
      if (isProSeller && assistantPersona === "ulyss") return { side: "seller", kind: "chat", op: "seller_ulyss" };
      return { side: "seller", kind: "chat", op: "seller_question" };
    case "support": return { side: "buyer", kind: "chat", op: "buyer_support" };
    case "translate": return { side: "buyer", kind: "chat", op: "buyer_translate" };
    case "moderate": return { side: "seller", kind: "chat", op: "seller_moderate" };
    case "scan_fraud": return { side: "seller", kind: "chat", op: "seller_fraud_scan" };
    case "shop_layout": return { side: "seller", kind: "chat", op: "seller_shop_layout" };
    case "describe":
      // Avant l'ouverture de la boutique, la redaction reste un essai gratuit
      // limite (voir DESCRIBE_FREE_LIFETIME), car svc_credit_reserve exige une
      // boutique pour le portefeuille vendeur.
      return hasShop ? { side: "seller", kind: "chat", op: "seller_question" } : null;
    case "clean_photo":
      return { side: "seller", kind: "photo", op: photoAction === "remove_background" ? "photo_remove_bg" : "photo_light_enhance" };
    case "seller_photo": {
      const operations = { light_enhance: "photo_light_enhance", new_scene: "photo_new_scene", pro_background: "photo_pro_background", protected_retouch: "photo_protected_retouch", three_variants: "photo_three_variants", remove_background: "photo_remove_bg" };
      const op = operations[photoAction];
      return op && hasShop ? { side: "seller", kind: "photo", op } : null;
    }
    default:
      return null;
  }
}

/**
 * Cle d'idempotence interne. Elle est prefixee par l'utilisateur : une cle
 * fournie par un client ne peut donc jamais rejouer la reservation d'un autre
 * compte. L'alea rend chaque requete distincte ; capture et liberation restent
 * idempotentes par identifiant de reservation.
 */
export function makeIdempotencyKey(userId, op, uuid) {
  const user = String(userId || "").trim();
  const operation = String(op || "").trim();
  if (!user || !operation) throw new Error("identite de facturation incomplete");
  const random = typeof uuid === "string" && uuid.length >= 8
    ? uuid
    : typeof uuid === "function"
      ? String(uuid())
      : defaultUuid();
  if (!random || random.length < 8) throw new Error("cle d'idempotence invalide");
  return `${user}:${operation}:${random}`.slice(0, 240);
}

function defaultUuid() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const a = Math.random().toString(36).slice(2);
  const b = Date.now().toString(36);
  const d = Math.random().toString(36).slice(2);
  return `${a}${b}${d}`;
}

function rpcErrorText(error) {
  if (!error) return "erreur inconnue";
  if (typeof error === "string") return error;
  return String(error.message || error.error_description || error.code || "erreur inconnue");
}

async function rpc(admin, name, args) {
  try {
    const out = await admin.rpc(name, args);
    if (!out || typeof out !== "object") {
      return { ok: false, error: "reponse vide" };
    }
    if (out.error) return { ok: false, error: rpcErrorText(out.error) };
    return { ok: true, data: out.data };
  } catch (error) {
    return { ok: false, error: rpcErrorText(error) };
  }
}

export async function resolveComplexityAmount(admin, { billing, complexity = "low" }) {
  if (!billing?.op || !["low", "medium", "high"].includes(complexity)) {
    return { ok: false, error: "invalid_complexity_pricing" };
  }
  try {
    const { data, error } = await admin
      .from("credit_costs")
      .select("cost_min,cost_max")
      .eq("code", billing.op)
      .eq("side", billing.side)
      .eq("kind", billing.kind)
      .eq("active", true)
      .maybeSingle();
    if (error || !data) return { ok: false, error: "pricing_unavailable" };
    const min = Number(data.cost_min);
    const max = Number(data.cost_max);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min) {
      return { ok: false, error: "invalid_pricing_band" };
    }
    const amount = complexity === "high" ? max
      : complexity === "medium" ? Math.ceil((min + max) / 2)
        : min;
    return { ok: true, amount, min, max, complexity };
  } catch {
    return { ok: false, error: "pricing_unavailable" };
  }
}

export async function reserveCredits(admin, { userId, side, kind, op, idempotencyKey, amount }) {
  return rpc(admin, "svc_credit_reserve", {
    p_user: userId,
    p_side: side,
    p_kind: kind,
    p_op: op,
    p_idem: idempotencyKey,
    p_amount: Number.isInteger(amount) ? amount : null,
  });
}

export async function captureCredits(admin, holdId) {
  const out = await rpc(admin, "svc_credit_capture", { p_hold: holdId });
  if (!out.ok) return { ok: false, error: out.error };
  const data = out.data || {};
  return { ok: data.ok !== false, data, error: data.ok === false ? String(data.error || "capture_refusee") : null };
}

export async function releaseCredits(admin, holdId, reason = "failed") {
  const out = await rpc(admin, "svc_credit_release", { p_hold: holdId, p_reason: reason });
  if (!out.ok) return { ok: false, error: out.error };
  const data = out.data || {};
  return { ok: data.ok !== false, data, error: data.ok === false ? String(data.error || "release_refusee") : null };
}

export async function consumeProQuota(admin, { userId, metric, amount = 1 }) {
  const out = await rpc(admin, "svc_pro_quota_consume", {
    p_user: userId,
    p_metric: metric,
    p_amount: amount,
  });
  if (!out.ok) return false;
  return Boolean(out.data && out.data.ok === true);
}

function reserveFailure(data) {
  const raw = String(data?.error || "billing_refused");
  const spec = RESERVE_ERRORS[raw] || {
    status: 503,
    code: "billing_unavailable",
    message: () => "Le service de credits est momentanement indisponible. Reessayez plus tard.",
  };
  return {
    ok: false,
    status: spec.status,
    code: spec.code,
    body: {
      error: spec.message(data),
      code: spec.code,
      ...(raw === "insufficient"
        ? { available: Number(data?.available) || 0, cost: Number(data?.cost) || 0, limit: true }
        : {}),
    },
  };
}

/**
 * Execute une tache IA facturee avec reservation prealable.
 * `run` est appele seulement si les credits ont ete reellement reserves.
 *
 * @param {{
 *   admin: {rpc: Function},
 *   userId: string,
 *   billing: {side: string, kind: string, op: string},
 *   run: () => Promise<unknown>,
 *   quota?: () => Promise<boolean>,
 *   idempotencyKey?: string,
 *   complexity?: "low"|"medium"|"high",
 * }} input
 */
export async function runBilledCall({ admin, userId, billing, run, quota, idempotencyKey, complexity }) {
  if (!billing || !billing.op) {
    return {
      ok: false,
      status: 500,
      code: "billing_config",
      body: { error: "Le service de credits est momentanement indisponible. Reessayez plus tard.", code: "billing_config" },
    };
  }

  const key = idempotencyKey || makeIdempotencyKey(userId, billing.op);
  let amount;
  if (complexity) {
    const pricing = await resolveComplexityAmount(admin, { billing, complexity });
    if (!pricing.ok) {
      return {
        ok: false,
        status: 503,
        code: "billing_config",
        body: { error: "La grille de coûts IA est indisponible. Aucun appel IA n'a été lancé.", code: "billing_config" },
      };
    }
    amount = pricing.amount;
  }
  const reserved = await reserveCredits(admin, {
    userId,
    side: billing.side,
    kind: billing.kind,
    op: billing.op,
    idempotencyKey: key,
    amount,
  });

  if (!reserved.ok) {
    return {
      ok: false,
      status: 503,
      code: "billing_unavailable",
      body: { error: "Le service de credits est momentanement indisponible. Reessayez plus tard.", code: "billing_unavailable" },
    };
  }

  const data = reserved.data || {};
  if (data.ok === false) return reserveFailure(data);

  if (data.status !== "reserved") {
    // Une reservation deja capturee ou liberee ne doit jamais financer un
    // nouvel appel IA : cela reviendrait a offrir le service.
    return {
      ok: false,
      status: 409,
      code: "hold_not_usable",
      body: {
        error: "Cette demande a deja ete traitee. Relancez l'action.",
        code: "hold_not_usable",
      },
    };
  }

  const holdId = data.hold_id;
  const cost = Number(data.cost) || 0;

  let out;
  try {
    out = await run();
  } catch (error) {
    await releaseCredits(admin, holdId, "ai_failed");
    throw error;
  }

  if (typeof quota === "function") {
    let usedQuota = false;
    try {
      usedQuota = Boolean(await quota());
    } catch {
      usedQuota = false;
    }
    if (usedQuota) {
      const released = await releaseCredits(admin, holdId, "pro_quota");
      return {
        ok: true,
        out,
        holdId,
        cost: 0,
        charged: 0,
        quota: true,
        settled: released.ok ? "quota" : "quota_release_failed",
      };
    }
  }

  const captured = await captureCredits(admin, holdId);
  // Une capture peut echouer sur une coupure reseau alors que la reservation
  // existe toujours. Une seule reprise est sure : la capture est idempotente
  // par identifiant de reservation.
  const capturedFinal = captured.ok ? captured : await captureCredits(admin, holdId);
  return {
    ok: true,
    out,
    holdId,
    cost,
    charged: capturedFinal.ok ? cost : 0,
    quota: false,
    settled: capturedFinal.ok ? "captured" : "capture_failed",
  };
}

/**
 * Reserve atomiquement un quota non facture dans ai_usage avant d'appeler
 * le fournisseur. Le verrou et le plafond sont appliques en base, pas dans
 * une lecture suivie d'un upsert client qui est vulnerable aux courses.
 */
export async function takeFreeQuota(admin, { userId, task, limit, lifetime = false, today }) {
  const cap = Number(limit);
  if (!Number.isFinite(cap) || cap <= 0) {
    return { ok: false, status: 403, code: "pro_required", used: 0, limit: 0, bump: async () => {}, release: async () => false };
  }

  const day = today || new Date().toISOString().slice(0, 10);
  try {
    const { data, error } = await admin.rpc("svc_ai_usage_reserve", {
      p_user: userId,
      p_task: task,
      p_limit: cap,
      p_day: day,
      p_lifetime: Boolean(lifetime),
    });
    if (error || !data || typeof data !== "object") {
      return { ok: false, status: 503, code: "quota_unavailable", used: 0, limit: cap, bump: async () => {}, release: async () => false };
    }
    if (data.ok !== true) {
      return {
        ok: false,
        status: data.code === "limit_reached" ? 429 : 503,
        code: String(data.code || "quota_unavailable"),
        used: Number(data.used) || 0,
        limit: cap,
        bump: async () => {},
        release: async () => false,
      };
    }

    // La reservation a deja ete incrementee en base. bump() est conserve pour
    // compatibilite avec le flux appelant, mais ne fait aucune seconde ecriture.
    let releaseAttempted = false;
    return {
      ok: true,
      used: Math.max(0, Number(data.used) || 0),
      limit: cap,
      bump: async () => {},
      release: async () => {
        // Ne jamais retenter une liberation dont la reponse reseau est incertaine :
        // une double decrementation pourrait accorder un quota supplementaire.
        if (releaseAttempted) return false;
        releaseAttempted = true;
        try {
          const result = await admin.rpc("svc_ai_usage_release", {
            p_user: userId,
            p_task: task,
            p_day: day,
          });
          return !result?.error && result?.data?.ok === true;
        } catch {
          return false;
        }
      },
    };
  } catch {
    return { ok: false, status: 503, code: "quota_unavailable", used: 0, limit: cap, bump: async () => {}, release: async () => false };
  }
}

/** Solde personnel (hors pools de groupe), pour l'affichage uniquement. */
export async function personalBalance(admin, userId, side) {
  try {
    const { data, error } = await admin
      .from("credit_lots")
      .select("remaining")
      .eq("user_id", userId)
      .eq("side", side)
      .gt("remaining", 0);
    if (error) return null;
    return (Array.isArray(data) ? data : []).reduce((total, row) => total + (Number(row?.remaining) || 0), 0);
  } catch {
    return null;
  }
}
