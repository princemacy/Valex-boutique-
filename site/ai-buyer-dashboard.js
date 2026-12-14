import {
  buildBuyerAIExport,
  buildUsageSnapshot,
  getBuyerCosts,
  getBuyerCreditBalance,
} from "./ai-buyer-dashboard-core.mjs";

const ROUTE = "#/ia-acheteur";
const MAX_CONVERSATIONS = 80;
const MAX_MESSAGES_PER_CONVERSATION = 60;
const STYLE_ID = "vab-dashboard-styles";

const FEATURES = [
  ["Comparaison avancée des offres", "Partielle", "Le Hub fournit des résultats de catalogue, mais aucun écran vérifié ne compare encore variantes, livraison, coût total et sources datées."],
  ["Disponibilité et fraîcheur du stock", "Non confirmées", "Le catalogue expose certains stocks, sans contrat de vérification en temps réel ni horodatage fiable présenté à l’acheteur."],
  ["Surveillance des produits", "Non raccordée", "Les produits surveillés et leur état de suspension ne disposent pas encore d’un contrat de lecture client vérifié."],
  ["Alertes et historique des prix", "Non raccordés", "Aucun endpoint client confirmé pour les seuils, les graphiques, les prix minimum/maximum ou les dates de vérification."],
  ["Mémoire et préférences", "Lecture indisponible", "Aucun accès de lecture dédié n’a été confirmé. Aucun contrôle de modification ou de suppression n’est proposé."],
  ["Profils de comportement", "Non raccordés", "Les profils Expert, Conseiller, Assistant discret et Commercial ne sont pas encore reliés à un contrat serveur confirmé."],
  ["Historique détaillé des crédits", "Lecture indisponible", "Le Hub lit le solde et les coûts, mais aucun historique client des mouvements, expirations et renouvellements n’est exposé."],
  ["Langues de conversation", "Partielles", "Le flux actuellement vérifié transmet français ou créole haïtien ; anglais, espagnol et détection complète ne sont pas raccordés à ce parcours."],
  ["Voix en direct", "Indisponible", "Le Hub actuellement livré ne fournit pas de parcours vocal bidirectionnel vérifié."],
  ["Notifications IA", "Non raccordées", "Les réglages globaux VAlex existent, mais pas les catégories, niveaux et règles de priorité propres à l’IA Acheteur."],
  ["Checkout et suivi après commande", "Non raccordés", "Aucune intégration vérifiée ne permet à l’IA d’agir dans le checkout ou de suivre volontairement une commande."],
  ["Activation / désactivation de l’IA", "Non disponible", "Aucun mécanisme de suspension de l’IA Acheteur avec conservation des données n’est exposé dans le frontend actuel."],
];

let snapshot = null;
let requestVersion = 0;
let printNode = null;
let rootObserver = null;

const $ = (selector, parent = document) => parent.querySelector(selector);
const escapeHTML = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const money = (value) => Number(value || 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const dateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })
    : "Non disponible";
};
const client = () => {
  if (!window.sb) throw new Error("Le service VAlex n’est pas prêt. Rechargez la page.");
  return window.sb;
};
const currentRoute = () => (location.hash || "").split("?")[0];

function addStyles() {
  if ($( "#" + STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .vab{max-width:1080px;margin:0 auto;padding:18px 14px 42px;color:#171717}
    .vab *{box-sizing:border-box}
    .vab-hero{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;flex-wrap:wrap;background:#fff;border:1px solid #e9e5df;border-radius:18px;padding:20px;margin-bottom:14px}
    .vab-hero h1{font-size:25px;line-height:1.15;margin:0 0 8px;color:#171717}
    .vab-hero p{margin:0;color:#686868;line-height:1.5;max-width:660px}
    .vab-actions{display:flex;gap:8px;flex-wrap:wrap}
    .vab-btn{display:inline-flex;align-items:center;justify-content:center;min-height:40px;border:1px solid #dedbd6;border-radius:10px;padding:9px 13px;background:#fff;color:#222;text-decoration:none;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .vab-btn.primary{background:#ff6a00;border-color:#ff6a00;color:#fff}
    .vab-btn:disabled{opacity:.55;cursor:not-allowed}
    .vab-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:14px 0}
    .vab-card{background:#fff;border:1px solid #e9e5df;border-radius:14px;padding:15px;min-width:0}
    .vab-stat-label{display:block;color:#777;font-size:12px;margin-bottom:7px}
    .vab-stat-value{display:block;color:#171717;font-size:23px;font-weight:750;overflow-wrap:anywhere}
    .vab-muted{color:#777;font-size:12px;line-height:1.5}
    .vab-section{margin:16px 0}
    .vab-section h2{font-size:17px;margin:0 0 9px}
    .vab-columns{display:grid;grid-template-columns:1.1fr .9fr;gap:12px}
    .vab-list{display:grid;gap:8px}
    .vab-row{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:10px 0;border-top:1px solid #f0ede9}
    .vab-row:first-child{border-top:0}
    .vab-row strong{display:block;font-size:13px;overflow-wrap:anywhere}
    .vab-row small{display:block;color:#777;margin-top:4px;line-height:1.4}
    .vab-status{display:inline-block;border-radius:100px;background:#f2f0ec;padding:4px 8px;color:#555;font-size:11px;white-space:nowrap}
    .vab-warning{border:1px solid #eadfce;border-radius:12px;padding:12px;color:#6e563a;background:#fffdfa;font-size:13px;line-height:1.5}
    .vab-empty{padding:12px;border:1px dashed #ddd8d1;border-radius:10px;color:#777;font-size:13px}
    .vab-feature-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
    .vab-feature{padding:12px;background:#fff;border:1px solid #e9e5df;border-radius:12px}
    .vab-feature strong{display:block;font-size:13px;margin-bottom:5px}
    .vab-feature p{margin:0;color:#777;font-size:12px;line-height:1.5}
    .vab-feature .vab-status{margin-bottom:8px}
    .vab-credit-cost{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid #f0ede9;font-size:12px}
    .vab-credit-cost:last-child{border-bottom:0}
    .vab-error{color:#a12c22}
    .vab-foot{margin-top:12px;color:#777;font-size:11px;line-height:1.5}
    #vab-print-report{display:none}
    @media(max-width:760px){.vab-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.vab-columns{grid-template-columns:1fr}}
    @media(max-width:420px){.vab{padding:12px 10px 30px}.vab-hero{padding:15px}.vab-hero h1{font-size:22px}.vab-grid{gap:8px}.vab-stat-value{font-size:20px}.vab-actions{width:100%}.vab-btn{flex:1}}
    @media print{
      body.vab-printing *{visibility:hidden!important}
      body.vab-printing #vab-print-report,body.vab-printing #vab-print-report *{visibility:visible!important}
      body.vab-printing #vab-print-report{display:block!important;position:absolute!important;left:0!important;top:0!important;width:100%!important;padding:18px!important;background:#fff!important;color:#111!important}
      body.vab-printing #vab-print-report h1{font-size:20px}
      body.vab-printing #vab-print-report h2{font-size:15px;margin:18px 0 7px}
      body.vab-printing #vab-print-report p,body.vab-printing #vab-print-report li{font-size:10px;line-height:1.45}
      body.vab-printing #vab-print-report .vab-print-item{border-top:1px solid #ddd;padding:7px 0;break-inside:avoid}
      body.vab-printing #vab-print-report .vab-print-message{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0 8px 10px}
    }
  `;
  document.head.appendChild(style);
}

function renderLoading(root) {
  root.innerHTML = '<main class="vab"><section class="vab-hero"><div><h1>Mon IA Acheteur</h1><p>Chargement des informations privées de votre compte VAlex…</p></div></section><div class="vab-empty" role="status">Connexion sécurisée en cours…</div></main>';
}

function renderSignedOut(root) {
  root.innerHTML = '<main class="vab"><section class="vab-hero"><div><h1>Mon IA Acheteur</h1><p>Connectez-vous à votre compte VAlex pour consulter vos conversations et vos crédits.</p></div><a class="vab-btn primary" href="#/compte">Se connecter</a></section></main>';
}

function renderError(root, error) {
  root.innerHTML = '<main class="vab"><section class="vab-hero"><div><h1>Mon IA Acheteur</h1><p>Les données n’ont pas pu être chargées.</p></div><a class="vab-btn" href="#/assistant">Ouvrir le Hub IA</a></section><div class="vab-warning vab-error" role="alert">' + escapeHTML(error?.message || "Service indisponible.") + '</div></main>';
}

function renderDashboard(root, data) {
  const usage = data.usage;
  const conversationRows = data.conversations.length
    ? data.conversations.map((conversation) => `
      <div class="vab-row">
        <div><strong>${escapeHTML(conversation.title || "Conversation")}</strong><small>${escapeHTML(dateTime(conversation.updated_at))} · ${escapeHTML(conversation.assistant_mode || "assistant")}</small></div>
        <span class="vab-status">Enregistrée</span>
      </div>`).join("")
    : '<div class="vab-empty">Aucune conversation active trouvée dans votre historique.</div>';
  const costs = data.costs.length
    ? data.costs.map((cost) => `
      <div class="vab-credit-cost"><span>${escapeHTML(cost.label)}</span><strong>${cost.minimum === cost.maximum ? money(cost.minimum) : money(cost.minimum) + "–" + money(cost.maximum)} crédits</strong></div>`).join("")
    : '<div class="vab-empty">Les coûts d’utilisation ne sont pas disponibles actuellement.</div>';
  const packs = data.packs.length
    ? data.packs.map((pack) => `
      <div class="vab-credit-cost"><span>${escapeHTML(pack.credits)} crédits</span><strong>${money(pack.price_gds)} GDS</strong></div>`).join("")
    : data.packsError ? '<div class="vab-empty">La liste des packs acheteur n’a pas pu être vérifiée.</div>' : '<div class="vab-empty">Aucun pack acheteur actif n’est retourné par le serveur.</div>';
  const features = FEATURES.map(([name, status, description]) => `
    <article class="vab-feature">
      <span class="vab-status">${escapeHTML(status)}</span>
      <strong>${escapeHTML(name)}</strong>
      <p>${escapeHTML(description)}</p>
    </article>`).join("");
  const planLabel = data.plan === true ? "VAlex Pro" : data.plan === false ? "Gratuit" : "Non vérifié";
  const planNote = data.plan === true
    ? "Statut acheteur Pro confirmé par le serveur."
    : data.plan === false
      ? "Aucun abonnement acheteur Pro actif n’a été retourné par le serveur."
      : "Statut Pro indisponible : aucune conclusion sur votre abonnement.";
  const creditLabel = data.credits == null ? "—" : money(data.credits);
  const messageLabel = usage.messages == null ? "—" : money(usage.messages);
  root.innerHTML = `
    <main class="vab" id="vab-dashboard">
      <section class="vab-hero">
        <div><h1>Mon IA Acheteur</h1><p>Historique, crédits et statut de votre accès IA. Les données affichées ici sont lues depuis les interfaces VAlex déjà disponibles ; aucune donnée simulée n’est ajoutée.</p></div>
        <div class="vab-actions">
          <a class="vab-btn primary" href="#/assistant">Ouvrir l’assistant</a>
          <a class="vab-btn" href="#/abonnement">Offres Pro</a>
        </div>
      </section>
      <div class="vab-warning">Les sections qui suivent comme non raccordées ne déclenchent aucun appel fictif. Leur activation nécessite un contrat serveur adapté et des contrôles de permissions.</div>
      <section class="vab-grid" aria-label="Statistiques IA">
        <article class="vab-card"><span class="vab-stat-label">Conversations actives</span><strong class="vab-stat-value">${money(usage.conversations)}</strong><span class="vab-muted">Maximum ${MAX_CONVERSATIONS} visibles, comme dans le Hub IA.</span></article>
        <article class="vab-card"><span class="vab-stat-label">Messages enregistrés</span><strong class="vab-stat-value">${messageLabel}</strong><span class="vab-muted">Dans les conversations actives chargées.</span></article>
        <article class="vab-card"><span class="vab-stat-label">Crédits acheteur</span><strong class="vab-stat-value">${creditLabel}</strong><span class="vab-muted">${data.creditError ? "Solde non vérifié." : "Solde restant lu via my_credits."}</span></article>
        <article class="vab-card"><span class="vab-stat-label">Votre formule</span><strong class="vab-stat-value">${escapeHTML(planLabel)}</strong><span class="vab-muted">${escapeHTML(planNote)}</span></article>
      </section>
      <section class="vab-columns">
        <article class="vab-card vab-section">
          <h2>Historique des conversations</h2>
          <p class="vab-muted">Dernière activité : ${escapeHTML(dateTime(usage.latestActivity))}. Le compteur porte sur les messages accessibles aux règles du compte.</p>
          <div class="vab-list">${conversationRows}</div>
          <p class="vab-foot">L’historique affiché reprend les conversations non archivées du Hub IA. Le Hub peut charger jusqu’à 80 conversations et jusqu’à 60 messages par conversation.</p>
        </article>
        <article class="vab-card vab-section">
          <h2>Coût des opérations acheteur</h2>
          <p class="vab-muted">Tarifs retournés par le serveur VAlex, pas fixés dans le navigateur.</p>
          ${costs}
          <h2 style="margin-top:18px">Packs affichés par le serveur</h2>
          ${packs}
          <p class="vab-foot">L’achat de crédits n’est pas lancé depuis ce tableau de bord. Le Hub IA actuel affiche également les packs sans activer leur paiement. La page VAlex Pro présente les offres, mais la sélection n’y déclenche pas encore de paiement.</p>
        </article>
      </section>
      <section class="vab-section">
        <h2>Fonctions et réglages confirmés dans le cahier IA Acheteur</h2>
        <div class="vab-feature-grid">${features}</div>
      </section>
      <section class="vab-card vab-section">
        <h2>Confidentialité et mémoire</h2>
        <p class="vab-muted">Les conversations chargées sont limitées à votre session authentifiée et aux règles d’accès de VAlex. La mémoire et les préférences personnelles ne sont pas interrogées par cette page. Elles ne peuvent donc être ni affichées, ni modifiées, ni supprimées ici. Aucun transfert de mémoire vers une boutique n’est effectué.</p>
      </section>
      <section class="vab-card vab-section">
        <h2>Export des données accessibles</h2>
        <p class="vab-muted">L’export JSON contient les conversations actives affichées par le Hub IA et jusqu’aux 60 derniers messages de chacune, avec le solde et le statut de plan lus au moment de l’export. Un rapport imprimable peut être enregistré en PDF depuis le navigateur. Ces exports sont partiels : la mémoire, les préférences, alertes et le grand livre de crédits ne sont pas accessibles via les contrats client identifiés.</p>
        <div class="vab-actions">
          <button class="vab-btn primary" type="button" data-vab-action="json">Exporter en JSON</button>
          <button class="vab-btn" type="button" data-vab-action="pdf">Rapport imprimable / PDF</button>
          <a class="vab-btn" href="#/preferences-notifications">Préférences VAlex</a>
        </div>
        <p class="vab-foot">Les préférences VAlex existantes ne configurent pas les catégories de notifications propres à l’IA Acheteur. Leur lien est donné séparément pour éviter toute confusion.</p>
        <p class="vab-foot" id="vab-export-status" role="status"></p>
      </section>
      <p class="vab-foot">Dernière lecture : ${escapeHTML(dateTime(data.loadedAt))}. Les informations indisponibles restent explicitement non confirmées.</p>
    </main>`;
  bindActions(root);
}

function bindActions(root) {
  if (root.__vabBound) return;
  root.__vabBound = true;
  root.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-vab-action]");
    if (!button) return;
    event.preventDefault();
    if (!snapshot || button.disabled) return;
    const status = $("#vab-export-status", root);
    button.disabled = true;
    if (status) status.textContent = "Préparation de l’export depuis votre historique VAlex…";
    try {
      const messages = await loadExportMessages(snapshot.conversations);
      const usage = buildUsageSnapshot(snapshot.conversations, messages, snapshot.usage.messages);
      const payload = buildBuyerAIExport({
        generatedAt: new Date().toISOString(),
        plan: snapshot.plan,
        credits: snapshot.credits,
        usage,
        conversations: snapshot.conversations,
        messages,
      });
      if (button.dataset.vabAction === "json") {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "valex-ia-acheteur-export.json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (status) status.textContent = "Export JSON préparé. Il contient uniquement les données réellement accessibles indiquées dans le fichier.";
      } else {
        openPrintableReport(payload);
        if (status) status.textContent = "Rapport prêt. Dans la fenêtre d’impression, choisissez « Enregistrer au format PDF » si cette option est proposée par votre appareil.";
      }
    } catch (error) {
      if (status) {
        status.classList.add("vab-error");
        status.textContent = error?.message || "Export impossible. Aucune donnée n’a été supprimée.";
      }
    } finally {
      button.disabled = false;
    }
  });
}

async function loadExportMessages(conversations) {
  const database = client();
  const messages = [];
  const rows = Array.isArray(conversations) ? conversations : [];
  for (let index = 0; index < rows.length; index += 4) {
    const group = rows.slice(index, index + 4);
    const batch = await Promise.all(group.map(async (conversation) => {
      const { data, error } = await database.from("ai_conversation_messages")
        .select("id,conversation_id,role,content,metadata,created_at")
        .eq("conversation_id", conversation.id)
        .order("created_at", { ascending: false })
        .limit(MAX_MESSAGES_PER_CONVERSATION);
      if (error) throw error;
      return (data || []).reverse();
    }));
    batch.forEach((entries) => messages.push(...entries));
  }
  return messages;
}

function openPrintableReport(payload) {
  if (printNode) printNode.remove();
  const messagesByConversation = new Map();
  payload.messages.forEach((message) => {
    const list = messagesByConversation.get(message.conversation_id) || [];
    list.push(message);
    messagesByConversation.set(message.conversation_id, list);
  });
  const blocks = payload.conversations.map((conversation) => {
    const messages = messagesByConversation.get(conversation.id) || [];
    const body = messages.map((message) => `
      <div class="vab-print-item">
        <strong>${escapeHTML(message.role === "user" ? "Vous" : "Assistant")} · ${escapeHTML(dateTime(message.created_at))}</strong>
        <p class="vab-print-message">${escapeHTML(message.content || (message.metadata?.attachment ? "[Pièce jointe non incluse]" : ""))}</p>
      </div>`).join("");
    return `<section class="vab-print-item"><h2>${escapeHTML(conversation.title || "Conversation")}</h2><p>${escapeHTML(dateTime(conversation.updated_at))} · ${messages.length} message(s) exporté(s)</p>${body || "<p>Aucun message accessible.</p>"}</section>`;
  }).join("");
  printNode = document.createElement("section");
  printNode.id = "vab-print-report";
  printNode.innerHTML = `
    <h1>VAlex — Export IA Acheteur</h1>
    <p>Généré le ${escapeHTML(dateTime(payload.generated_at))}. Formule : ${escapeHTML(payload.account.plan === true ? "VAlex Pro" : payload.account.plan === false ? "Gratuit" : "Non vérifiée")}.</p>
    <p>Crédits acheteur disponibles : ${escapeHTML(payload.account.buyer_credits_available == null ? "Non vérifié" : money(payload.account.buyer_credits_available))}.</p>
    <p>Portée partielle : conversations actives du Hub IA (80 maximum), 60 derniers messages par conversation. Les alertes, la mémoire, les préférences et le grand livre des crédits ne sont pas inclus, car aucun accès client vérifié n’a été trouvé dans le code audité.</p>
    <h2>Conversations</h2>${blocks || "<p>Aucune conversation accessible.</p>"}
  `;
  document.body.appendChild(printNode);
  document.body.classList.add("vab-printing");
  const cleanup = () => {
    document.body.classList.remove("vab-printing");
    if (printNode) printNode.remove();
    printNode = null;
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
  window.setTimeout(() => {
    if (document.body.classList.contains("vab-printing")) cleanup();
  }, 30000);
}

async function fetchDashboardData(user) {
  const database = client();
  const [creditResult, planResult, conversationsResult, packsResult] = await Promise.allSettled([
    database.rpc("my_credits"),
    database.functions.invoke("valex-ai", { body: { task: "persona_status" } }),
    database.from("ai_conversations")
      .select("id,title,updated_at,assistant_mode")
      .eq("user_id", user.id)
      .is("archived_at", null)
      .order("updated_at", { ascending: false })
      .limit(MAX_CONVERSATIONS),
    database.from("credit_packs")
      .select("credits,price_gds")
      .eq("side", "buyer")
      .eq("kind", "chat")
      .eq("active", true)
      .order("price_gds", { ascending: true }),
  ]);

  const creditResponse = creditResult.status === "fulfilled" ? creditResult.value : null;
  const planResponse = planResult.status === "fulfilled" ? planResult.value : null;
  const conversationsResponse = conversationsResult.status === "fulfilled" ? conversationsResult.value : null;
  const packsResponse = packsResult.status === "fulfilled" ? packsResult.value : null;

  if (creditResponse?.error) console.warn("[VAlex IA Acheteur] Solde non disponible.", creditResponse.error);
  if (planResponse?.error) console.warn("[VAlex IA Acheteur] Statut Pro non disponible.", planResponse.error);
  if (conversationsResponse?.error) throw conversationsResponse.error;

  const conversations = conversationsResponse?.data || [];
  const conversationIds = conversations.map((conversation) => conversation.id).filter(Boolean);
  let messageCount = null;
  if (conversationIds.length) {
    const countResponse = await database.from("ai_conversation_messages")
      .select("id", { count: "exact", head: true })
      .in("conversation_id", conversationIds);
    if (!countResponse.error && Number.isInteger(countResponse.count)) messageCount = countResponse.count;
  } else {
    messageCount = 0;
  }

  const planData = planResponse?.data || null;
  const credits = creditResponse && !creditResponse.error && Array.isArray(creditResponse.data?.balances)
    ? getBuyerCreditBalance(creditResponse.data)
    : null;
  const costs = getBuyerCosts(planData?.costs);
  const packs = packsResponse && !packsResponse.error ? (packsResponse.data || []) : [];
  const usage = buildUsageSnapshot(conversations, [], messageCount);

  return {
    conversations,
    usage,
    credits,
    creditError: !creditResponse || Boolean(creditResponse.error) || !Array.isArray(creditResponse.data?.balances),
    plan: planResponse && !planResponse.error && typeof planData?.pro_buyer === "boolean"
      ? planData.pro_buyer
      : null,
    costs,
    packs,
    packsError: !packsResponse || Boolean(packsResponse.error),
    loadedAt: new Date().toISOString(),
  };
}

async function render() {
  if (currentRoute() !== ROUTE) return;
  const root = $("#view");
  if (!root) return;
  addStyles();
  const version = ++requestVersion;
  root.dataset.vabRoute = ROUTE;
  renderLoading(root);
  try {
    const auth = await client().auth.getUser();
    if (version !== requestVersion || currentRoute() !== ROUTE) return;
    if (auth.error) throw auth.error;
    if (!auth.data?.user) {
      snapshot = null;
      renderSignedOut(root);
      return;
    }
    const data = await fetchDashboardData(auth.data.user);
    if (version !== requestVersion || currentRoute() !== ROUTE) return;
    snapshot = data;
    renderDashboard(root, data);
  } catch (error) {
    if (version !== requestVersion || currentRoute() !== ROUTE) return;
    snapshot = null;
    renderError(root, error);
  }
}

function scheduleRender() {
  if (currentRoute() !== ROUTE) return;
  const root = $("#view");
  if (root?.querySelector(".vab")) return;
  window.setTimeout(() => {
    if (currentRoute() === ROUTE) render();
  }, 80);
}

function mount() {
  addStyles();
  window.addEventListener("hashchange", () => {
    if (currentRoute() === ROUTE) render();
    else {
      requestVersion += 1;
      snapshot = null;
    }
  });
  const root = $("#view");
  if (root && !rootObserver) {
    rootObserver = new MutationObserver(() => {
      if (currentRoute() === ROUTE && !root.querySelector(".vab")) {
        scheduleRender();
      }
    });
    rootObserver.observe(root, { childList: true, subtree: true });
  }
  if (currentRoute() === ROUTE) render();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mount, { once: true });
} else {
  mount();
}

window.VAlexBuyerAIDashboard = { render, refresh: render };
