// VAlex - logique pure des notifications applicatives.
// Aucun acces reseau, aucun secret. Importe par l'Edge Function et les tests.
//
// Le texte est rendu ici, en francais, avec echappement HTML. Les valeurs
// numeriques restent en centimes entiers jusqu'a l'affichage.

const TITLE_MAX = 120;
const BODY_MAX = 500;

const RULES = {
  "order.paid": {
    kind: "order",
    title: "Paiement confirme",
    body: (c) =>
      `La commande ${orderRef(c)} est payee. Vous pouvez la preparer.`,
  },
  "order.accepted_by_seller": {
    kind: "order",
    title: "Commande acceptee",
    body: (c) => `Le vendeur a accepte la commande ${orderRef(c)}.`,
  },
  "order.ready_for_pickup": {
    kind: "order",
    title: "Commande prete",
    body: (c) =>
      `La commande ${orderRef(c)} est prete. Presentez votre code de retrait.`,
  },
  "order.in_transit": {
    kind: "order",
    title: "Commande expediee",
    body: (c) => `La commande ${orderRef(c)} est en cours de livraison.`,
  },
  "order.delivered_pending_confirmation": {
    kind: "order",
    title: "Confirmez la reception",
    body: (c) =>
      `La commande ${orderRef(c)} a ete remise. Confirmez avec votre code.`,
  },
  "order.confirmed_received": {
    kind: "order",
    title: "Reception confirmee",
    body: (c) => `La commande ${orderRef(c)} est terminee. Merci.`,
  },
  "order.cancelled": {
    kind: "order",
    title: "Commande annulee",
    body: (c) => `La commande ${orderRef(c)} a ete annulee.`,
  },
  "order.dispute_opened": {
    kind: "order",
    title: "Litige ouvert",
    body: (c) =>
      `Un litige est ouvert sur la commande ${orderRef(c)}. Les fonds restent bloques.`,
  },
  "order.dispute_resolved": {
    kind: "order",
    title: "Litige resolu",
    body: (c) =>
      `Le litige de la commande ${orderRef(c)} est resolu : ${decision(c)}.`,
  },
  "payment.failed": {
    kind: "money",
    title: "Paiement echoue",
    body: (c) =>
      `Le paiement de la commande ${orderRef(c)} n'a pas abouti. Aucun montant n'a ete preleve.`,
  },
  "withdrawal.requested": {
    kind: "money",
    title: "Nouvelle demande de retrait",
    body: (c) =>
      `Retrait de ${formatHtg(c.amount_cents)} demande par un vendeur.`,
  },
  "withdrawal.approved": {
    kind: "money",
    title: "Retrait approuve",
    body: (c) =>
      `Votre retrait de ${formatHtg(c.amount_cents)} est approuve et sera traite.`,
  },
  "withdrawal.rejected": {
    kind: "money",
    title: "Retrait refuse",
    body: (c) =>
      `Votre retrait de ${formatHtg(c.amount_cents)} a ete refuse. Le montant est rendu au solde disponible.`,
  },
  "withdrawal.paid": {
    kind: "money",
    title: "Retrait paye",
    body: (c) =>
      `Votre retrait de ${formatHtg(c.amount_cents)} a ete paye.`,
  },
  "withdrawal.failed": {
    kind: "money",
    title: "Retrait echoue",
    body: (c) =>
      `Le paiement de votre retrait de ${formatHtg(c.amount_cents)} a echoue. Le support est informe.`,
  },
  "ad.approved": {
    kind: "ads",
    title: "Publicite approuvee",
    body: (c) =>
      `Votre publicite ${adRef(c)} est approuvee et entre dans sa file.`,
  },
  "ad.rejected": {
    kind: "ads",
    title: "Publicite refusee",
    body: (c) =>
      `Votre publicite ${adRef(c)} est refusee : ${reason(c)}.`,
  },
  "ad.expired": {
    kind: "ads",
    title: "Publicite terminee",
    body: (c) => `Votre publicite ${adRef(c)} est arrivee a son terme.`,
  },
  "support.opened": {
    kind: "support",
    title: "Ticket ouvert",
    body: (c) => `Votre ticket ${ticketRef(c)} est enregistre.`,
  },
  "support.replied": {
    kind: "support",
    title: "Nouvelle reponse",
    body: (c) => `Une reponse est disponible sur le ticket ${ticketRef(c)}.`,
  },
  "support.assigned": {
    kind: "support",
    title: "Ticket assigne",
    body: (c) => `Le ticket ${ticketRef(c)} vous est assigne.`,
  },
  "support.closed": {
    kind: "support",
    title: "Ticket clos",
    body: (c) => `Le ticket ${ticketRef(c)} est clos.`,
  },
  "storage.approved": {
    kind: "storage",
    title: "Media approuve",
    body: (c) => `Le media ${assetRef(c)} est approuve.`,
  },
  "storage.rejected": {
    kind: "storage",
    title: "Media refuse",
    body: (c) =>
      `Le media ${assetRef(c)} est refuse : ${reason(c)}. Les octets sont rendus au quota.`,
  },
  "security.alert": {
    kind: "security",
    title: "Alerte de securite",
    body: (c) => `Evenement sensible : ${reason(c)}.`,
  },
};

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatHtg(cents) {
  if (cents === null || cents === undefined || cents === "") {
    return "montant inconnu";
  }
  const n = Number(cents);
  if (!Number.isSafeInteger(n) || n < 0) return "montant inconnu";
  const units = Math.floor(n / 100);
  const rest = String(n % 100).padStart(2, "0");
  const grouped = String(units).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${grouped},${rest} HTG`;
}

function orderRef(c) {
  return escapeHtml(c?.order_number || "votre commande");
}
function adRef(c) {
  return escapeHtml(c?.campaign_title || "votre publicite");
}
function ticketRef(c) {
  return escapeHtml(c?.ticket_number || "votre ticket");
}
function assetRef(c) {
  return escapeHtml(c?.asset_name || "votre media");
}
function reason(c) {
  return escapeHtml(c?.reason || "motif non precise");
}
function decision(c) {
  return escapeHtml(c?.decision || "decision enregistree");
}

export function entityIdOf(context) {
  const c = context ?? {};
  const id =
    c.entity_id ??
    c.order_id ??
    c.campaign_id ??
    c.ticket_id ??
    c.withdrawal_id ??
    c.asset_id ??
    null;
  if (id === null || id === undefined) return "global";
  return String(id);
}

export function dedupeKeyFor(eventName, context, recipientId) {
  const event = String(eventName ?? "").trim().toLowerCase();
  if (!event) throw new Error("evenement_invalide");
  if (!recipientId) throw new Error("destinataire_invalide");
  const suffix = context?.dedupe_suffix
    ? `:${String(context.dedupe_suffix).slice(0, 64)}`
    : "";
  return `notify:${event}:${entityIdOf(context)}:${recipientId}${suffix}`;
}

function sanitizeData(value, depth = 0) {
  if (depth > 2) return null;
  if (value === null) return null;
  if (["string", "number", "boolean"].includes(typeof value)) {
    if (typeof value === "string") return value.slice(0, 500);
    if (typeof value === "number" && !Number.isFinite(value)) return null;
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((v) => sanitizeData(v, depth + 1));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value).slice(0, 20)) {
      if (!/^[a-z0-9_]{1,40}$/i.test(k)) continue;
      out[k] = sanitizeData(v, depth + 1);
    }
    return out;
  }
  return null;
}

// Renvoie null pour un evenement inconnu : l'appelant decide de ne rien
// envoyer plutot que d'inventer un message.
/**
 * @param {{
 *   eventName?: string,
 *   context?: Record<string, any>,
 *   recipientId?: string
 * }} [input]
 * @returns {{
 *   userId: string,
 *   kind: string,
 *   title: string,
 *   body: string,
 *   dedupeKey: string,
 *   data: Record<string, any> | null
 * } | null}
 */
export function buildNotification({ eventName, context = {}, recipientId } = {}) {
  const event = String(eventName ?? "").trim().toLowerCase();
  const rule = RULES[event];
  if (!rule) return null;
  if (!recipientId || typeof recipientId !== "string") {
    throw new Error("destinataire_invalide");
  }
  const title = escapeHtml(rule.title).slice(0, TITLE_MAX);
  const body = String(rule.body(context ?? {})).slice(0, BODY_MAX);
  return {
    userId: recipientId,
    kind: rule.kind,
    title,
    body,
    dedupeKey: dedupeKeyFor(event, context, recipientId),
    data: sanitizeData({
      event,
      entity_id: entityIdOf(context),
      ...(context?.data ?? {}),
    }),
  };
}

export function supportedEvents() {
  return Object.keys(RULES).sort();
}
