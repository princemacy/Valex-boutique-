// VAlex — reçu détaillé d'un paiement par Carte VAlex.
// Le reçu est lu depuis une RPC serveur qui vérifie systématiquement l'acheteur.
const money = (cents) => {
  const value = Number(cents);
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    .format(value / 100) + " GDS";
};

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

const dateLabel = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long", timeStyle: "short", timeZone: "America/Port-au-Prince",
  }).format(date);
};

const statusInfo = (status) => ({
  paid: ["Paiement confirmé", "paid"],
  partially_refunded: ["Remboursement partiel", "partial"],
  refunded: ["Remboursé", "refunded"],
}[status] || ["Statut enregistré", "pending"]);

function installStyles() {
  if (document.getElementById("va-payment-receipt-style")) return;
  const style = document.createElement("style");
  style.id = "va-payment-receipt-style";
  style.textContent = [
    ".va-receipt{max-width:820px;margin:0 auto;padding:4px 0 26px;color:var(--ink,#20231f)}",
    ".va-receipt-hero{padding:22px 18px;text-align:center;border:1px solid var(--line,#e6e2da);border-radius:18px;background:var(--card,#fff)}",
    ".va-receipt-mark{width:54px;height:54px;margin:0 auto 10px;border-radius:50%;display:grid;place-items:center;background:#eaf7ef;color:#16834a;font-size:27px;font-weight:800}",
    ".va-receipt-hero h1{font-size:23px;line-height:1.2;margin:4px 0 7px}",
    ".va-receipt-ref{font-size:13px;color:var(--ink-2,#696d67);overflow-wrap:anywhere}",
    ".va-receipt-status{display:inline-flex;align-items:center;gap:6px;margin-top:12px;padding:6px 10px;border-radius:99px;background:#eaf7ef;color:#176a40;font-size:12px;font-weight:700}",
    ".va-receipt-status.partial{background:#fff4df;color:#875900}",
    ".va-receipt-status.refunded{background:#fbe9e9;color:#9b3030}",
    ".va-receipt-card{margin-top:12px;border:1px solid var(--line,#e6e2da);border-radius:16px;background:var(--card,#fff);overflow:hidden}",
    ".va-receipt-card h2{font-size:15px;margin:0}",
    ".va-receipt-card-head{padding:14px 16px;border-bottom:1px solid var(--line,#e6e2da);display:flex;align-items:center;justify-content:space-between;gap:10px}",
    ".va-receipt-card-body{padding:14px 16px}",
    ".va-receipt-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}",
    ".va-receipt-field small{display:block;color:var(--ink-2,#73766f);font-size:11px;margin-bottom:3px}",
    ".va-receipt-field strong{display:block;font-size:13px;overflow-wrap:anywhere}",
    ".va-receipt-total{font-size:24px;font-weight:800;letter-spacing:-.03em}",
    ".va-receipt-line{display:flex;justify-content:space-between;gap:12px;padding:8px 0;font-size:13px;border-bottom:1px solid var(--line,#efede8)}",
    ".va-receipt-line:last-child{border-bottom:0}",
    ".va-receipt-line strong{text-align:right;white-space:nowrap}",
    ".va-receipt-line.total{font-size:15px;font-weight:800;padding-top:13px}",
    ".va-receipt-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:10px 0;border-bottom:1px solid var(--line,#efede8)}",
    ".va-receipt-item:last-child{border-bottom:0}",
    ".va-receipt-item strong{display:block;font-size:13px}",
    ".va-receipt-item small{display:block;color:var(--ink-2,#73766f);font-size:11px;margin-top:3px}",
    ".va-receipt-item b{font-size:13px;white-space:nowrap}",
    ".va-receipt-shop{font-size:12px;color:var(--ink-2,#73766f);margin-top:4px}",
    ".va-receipt-note{padding:11px 13px;border-radius:12px;background:var(--surface,#f5f3ef);font-size:12px;line-height:1.55;color:var(--ink-2,#62665f);margin-top:10px}",
    ".va-receipt-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}",
    ".va-receipt-actions .btn{flex:1 1 150px}",
    ".va-receipt-empty{padding:24px;text-align:center}",
    "@media(max-width:420px){.va-receipt-grid{grid-template-columns:1fr 1fr}.va-receipt-hero{padding:18px 12px}.va-receipt-card-body{padding:12px}}",
    "@media print{body *{visibility:hidden!important}#va-payment-receipt,#va-payment-receipt *{visibility:visible!important}#va-payment-receipt{position:absolute!important;left:0!important;top:0!important;width:100%!important;max-width:none!important;padding:0!important;color:#111!important}#va-payment-receipt .va-receipt-actions{display:none!important}#va-payment-receipt .va-receipt-card,#va-payment-receipt .va-receipt-hero{break-inside:avoid;background:#fff!important;border-color:#ddd!important}}",
  ].join("\n");
  document.head.appendChild(style);
}

function renderOrder(order) {
  const items = Array.isArray(order.items) ? order.items : [];
  const lines = items.map((item) => (
    '<div class="va-receipt-item"><span><strong>' + esc(item.title || "Article") +
    '</strong><small>' + esc(item.variant_label || "Article") + " · " +
    (Number(item.quantity) || 0) + " × " + money(item.unit_price_cents) +
    '</small></span><b>' + money(item.line_total_cents) + "</b></div>"
  )).join("");

  const delivery = order.delivery || {};
  const deliveryInfo = order.delivery_mode === "pickup"
    ? '<div class="va-receipt-note">Mode de remise : retrait sur place.</div>'
    : '<div class="va-receipt-note"><strong>Destination de livraison</strong><br>' +
      esc(delivery.recipient || "") +
      (delivery.phone ? " · +509 " + esc(delivery.phone) : "") + "<br>" +
      esc(delivery.city || "") +
      (delivery.department ? ", " + esc(delivery.department) : "") +
      (delivery.landmark ? " · " + esc(delivery.landmark) : "") + "</div>";

  return '<section class="va-receipt-card">' +
    '<div class="va-receipt-card-head"><div><h2>' + esc(order.order_number || "Commande") +
    '</h2><div class="va-receipt-shop">' + esc(order.shop_name || "Boutique VAlex") +
    '</div></div><strong>' + money(order.total_cents) + "</strong></div>" +
    '<div class="va-receipt-card-body">' +
    (lines || '<p class="va-receipt-note">Aucune ligne d’article enregistrée dans ce reçu.</p>') +
    '<div style="margin-top:8px">' +
    '<div class="va-receipt-line"><span>Sous-total des articles</span><strong>' + money(order.subtotal_cents) + "</strong></div>" +
    (Number(order.discount_cents) > 0 ? '<div class="va-receipt-line"><span>Remise</span><strong>− ' + money(order.discount_cents) + "</strong></div>" : "") +
    '<div class="va-receipt-line"><span>Livraison</span><strong>' + (order.delivery_mode === "pickup" ? "Gratuite" : money(order.shipping_cents)) + "</strong></div>" +
    '<div class="va-receipt-line total"><span>Total de la commande</span><strong>' + money(order.total_cents) + "</strong></div></div>" +
    '<div class="va-receipt-note"><strong>Répartition comptable</strong><br>' +
    'Montant vendeur conservé en solde bloqué : <strong>' + money(order.seller_blocked_cents) + "</strong><br>" +
    'Part VAlex conservée en solde bloqué : <strong>' + money(order.platform_fee_cents) + "</strong><br>" +
    "<small>La part VAlex est comprise dans le total payé ; elle n’est pas ajoutée une seconde fois au débit acheteur.</small></div>" +
    (order.delivery_mode ? deliveryInfo : "") +
    "</div></section>";
}

async function render(receiptId) {
  installStyles();
  const host = document.getElementById("view");
  const routeToken = location.hash;
  if (!host) return;

  if (!window.sb) {
    host.innerHTML = '<div class="card"><div class="va-receipt-empty">Le service de compte est momentanément indisponible.</div></div>';
    return;
  }

  host.innerHTML = '<div class="card"><div class="va-receipt-empty">Chargement de votre reçu sécurisé…</div></div>';

  try {
    const { data: authData, error: authError } = await window.sb.auth.getUser();
    if (authError || !authData?.user) {
      host.innerHTML = '<div class="card"><div class="va-receipt-empty"><h2>Connexion requise</h2><p>Connectez-vous pour consulter ce reçu.</p><a class="btn btn--pri" href="#/compte">Mon compte</a></div></div>';
      return;
    }

    const { data, error } = await window.sb.rpc("wallet_payment_receipt_get", {
      p_receipt_id: receiptId,
    });

    if (location.hash !== routeToken) return;

    if (error || !data) {
      host.innerHTML = '<div class="card"><div class="va-receipt-empty"><h2>Reçu introuvable</h2><p>Ce reçu n’existe pas ou n’est pas accessible avec ce compte.</p><a class="btn btn--pri" href="#/mes-commandes">Voir mes commandes</a></div></div>';
      return;
    }

    const details = data.details || {};
    const summary = details.summary || {};
    const buyer = details.buyer || {};
    const orders = Array.isArray(details.orders) ? details.orders : [];
    const status = statusInfo(data.status);
    const historicalNote = details.historical_snapshot
      ? '<div class="va-receipt-note">Ce reçu a été reconstitué à partir des écritures historiques enregistrées par VAlex. Certaines informations de solde antérieures peuvent ne pas être disponibles.</div>'
      : "";
    const refundedNote = Number(data.refunded_cents) > 0
      ? '<div class="va-receipt-note"><strong>Montant remboursé :</strong> ' + money(data.refunded_cents) + '. Le remboursement a été crédité sur votre Carte VAlex.</div>'
      : "";

    host.innerHTML =
      '<main class="va-receipt" id="va-payment-receipt">' +
      '<header class="va-receipt-hero"><div class="va-receipt-mark" aria-hidden="true">' + (data.status === "refunded" ? "↶" : "✓") + '</div>' +
      '<h1>Reçu de paiement</h1><p class="va-receipt-ref">Référence <strong>' + esc(data.receipt_number) + '</strong></p>' +
      '<span class="va-receipt-status ' + status[1] + '">' + esc(status[0]) + '</span>' +
      '<p class="va-receipt-ref" style="margin-top:9px">' + dateLabel(data.created_at) + "</p></header>" +

      '<section class="va-receipt-card"><div class="va-receipt-card-head"><h2>Récapitulatif du paiement</h2>' +
      '<span class="va-receipt-ref">' + orders.length + ' commande' + (orders.length > 1 ? "s" : "") + "</span></div>" +
      '<div class="va-receipt-card-body"><div class="va-receipt-field"><small>Total débité sur votre Carte VAlex</small>' +
      '<div class="va-receipt-total">' + money(data.total_cents) + "</div></div>" +
      '<div class="va-receipt-grid" style="margin-top:15px">' +
      '<div class="va-receipt-field"><small>Moyen de paiement</small><strong>Carte VAlex</strong></div>' +
      '<div class="va-receipt-field"><small>Référence interne</small><strong>' + esc(data.receipt_number) + "</strong></div>" +
      '<div class="va-receipt-field"><small>Solde avant paiement</small><strong>' + (data.balance_before_cents == null ? "Non disponible" : money(data.balance_before_cents)) + "</strong></div>" +
      '<div class="va-receipt-field"><small>Solde après paiement</small><strong>' + (data.balance_after_cents == null ? "Non disponible" : money(data.balance_after_cents)) + "</strong></div></div>" +
      refundedNote + historicalNote + "</div></section>" +

      '<section class="va-receipt-card"><div class="va-receipt-card-head"><h2>Informations de l’acheteur</h2></div>' +
      '<div class="va-receipt-card-body va-receipt-grid">' +
      '<div class="va-receipt-field"><small>Nom</small><strong>' + esc(buyer.name || "Client VAlex") + "</strong></div>" +
      '<div class="va-receipt-field"><small>Téléphone</small><strong>' + esc(buyer.phone || "Non renseigné") + "</strong></div></div></section>" +

      '<div style="margin:18px 2px 9px"><h2 style="font-size:17px">Détail des commandes</h2>' +
      '<p class="va-receipt-ref">Chaque boutique dispose de son propre numéro de commande.</p></div>' +
      orders.map(renderOrder).join("") +

      '<section class="va-receipt-card"><div class="va-receipt-card-head"><h2>Totaux et répartition</h2></div>' +
      '<div class="va-receipt-card-body">' +
      '<div class="va-receipt-line"><span>Sous-total des articles</span><strong>' + money(summary.subtotal_cents) + "</strong></div>" +
      (Number(summary.discount_cents) > 0 ? '<div class="va-receipt-line"><span>Remises</span><strong>− ' + money(summary.discount_cents) + "</strong></div>" : "") +
      '<div class="va-receipt-line"><span>Livraison</span><strong>' + money(summary.shipping_cents) + "</strong></div>" +
      '<div class="va-receipt-line total"><span>Total débité</span><strong>' + money(data.total_cents) + "</strong></div>" +
      '<div class="va-receipt-note">Les montants destinés aux vendeurs et la part VAlex sont conservés en solde bloqué jusqu’à la confirmation de réception. La commission VAlex est déjà incluse dans le total des commandes et n’est pas facturée une deuxième fois à l’acheteur.</div>' +
      "</div></section>" +

      '<div class="va-receipt-actions"><button class="btn btn--pri" id="va-receipt-print" type="button">Imprimer / Enregistrer en PDF</button>' +
      '<button class="btn btn--ghost" id="va-receipt-copy" type="button">Copier la référence</button>' +
      '<a class="btn btn--ghost" href="#/mes-commandes">Retour aux commandes</a></div>' +
      '<p class="va-receipt-ref" style="text-align:center;margin-top:14px">Conservez cette référence pour toute demande auprès de l’assistance VAlex.</p>' +
      "</main>";

    const printButton = document.getElementById("va-receipt-print");
    if (printButton) printButton.addEventListener("click", () => window.print());

    const copyButton = document.getElementById("va-receipt-copy");
    if (copyButton) copyButton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(String(data.receipt_number || ""));
        copyButton.textContent = "Référence copiée";
      } catch {
        copyButton.textContent = "Copie indisponible";
      }
    });
  } catch (_) {
    if (location.hash !== routeToken) return;
    host.innerHTML = '<div class="card"><div class="va-receipt-empty"><h2>Impossible de charger le reçu</h2><p>Réessayez depuis la liste de vos commandes. Le statut du paiement reste conservé sur le serveur VAlex.</p><a class="btn btn--pri" href="#/mes-commandes">Voir mes commandes</a></div></div>';
  }
}

window.VAlexPaymentReceipt = Object.freeze({ render });
