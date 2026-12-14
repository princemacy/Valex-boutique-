/* VAlex — Tableau de bord IA Acheteur (tranche 1, lecture seule).
   Route : #/ai-acheteur
   Aucune donnée fictive, aucun achat, aucun débit, aucun taux ni prix en dur.
   Les fonctions sans contrat backend confirmé restent explicitement indisponibles. */
const AI_ENDPOINT = "valex-ai";
const ROUTE = "#/ai-acheteur";
const CSS = [
  ".vab{position:fixed;inset:0;z-index:95;background:#FFFCF7;overflow:auto;overscroll-behavior:contain;color:#17223B;font:14px/1.5 system-ui,-apple-system,sans-serif}",
  ".vab[hidden]{display:none!important}",
  ".vab-top{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:10px;padding:12px 14px;background:#FFFCF7;border-bottom:1px solid #E8E4DE}",
  ".vab-top h1{flex:1;margin:0;font-size:17px}",
  ".vab-x{width:40px;height:40px;border:1px solid #E8E4DE;border-radius:12px;background:#fff;font-size:18px;cursor:pointer}",
  ".vab-body{max-width:760px;margin:0 auto;padding:12px 14px calc(28px + env(safe-area-inset-bottom,0px))}",
  ".vab-sec{border:1px solid #E8E4DE;border-radius:14px;padding:13px;margin:0 0 12px;background:#fff}",
  ".vab-sec h2{margin:0 0 8px;font-size:15px}",
  ".vab-line{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:9px 0;border-bottom:1px solid #F0F0EF}",
  ".vab-line:last-child{border-bottom:0}",
  ".vab-na{color:#667085;font-size:13px;line-height:1.5}",
  ".vab-badge{font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;background:#F2F3F5;color:#667085;white-space:nowrap}",
  ".vab-badge.on{background:#FFF3D1;color:#91670C}",
  ".vab-btn{display:inline-flex;align-items:center;justify-content:center;margin-top:8px;min-height:40px;padding:9px 12px;border:1px solid #D9DDE4;border-radius:10px;background:#fff;color:#17223B;font-weight:700;text-decoration:none;cursor:pointer}",
  ".vab-btn:disabled{opacity:.5;cursor:not-allowed}",
  ".vab-err{color:#B42318;font-size:13px}",
  ".vab-note{padding:10px 12px;border-radius:10px;background:#F6F6F6;color:#525866;font-size:13px}",
  ".vab-entry{display:flex;align-items:center;gap:10px}",
  ".vab-entry span{display:flex;flex-direction:column;min-width:0}",
  ".vab-entry em{font-size:12px;font-style:normal;color:#767676}",
  "@media(min-width:900px){.vab-body{padding-top:18px}.vab-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.vab-grid .vab-sec{margin:0}}"
].join("");
const UNAVAILABLE = [
  ["Comparaison des produits", "Prix, variantes, frais de livraison, coût total, sources et recommandations vérifiées."],
  ["Disponibilité et fraîcheur du stock", "Stock confirmé ou ancien, source et dernière vérification."],
  ["Alertes de prix", "Surveillance, prix cible, baisse minimale, historique et graphique."],
  ["Produits surveillés", "Surveillance active, suspendue (crédits insuffisants) ou reprise selon Q160."],
  ["Historique des crédits", "Mouvements, crédits expirés et prochaine date de renouvellement."],
  ["Préférences et mémoire", "Consultation en lecture seule. Aucune modification ni suppression ne sera proposée."],
  ["Profils de comportement", "Expert, Conseiller, Assistant discret et Commercial, avec acceptation du client."],
  ["Style de communication", "Réglages explicitement approuvés du style de réponse, sans éditeur illimité ni modification de mémoire."],
  ["Historique des profils", "Profils utilisés et dates, sans raisons des suggestions."],
  ["Voix et langue", "Quatre langues demandées, détection automatique et conversation vocale bidirectionnelle en direct."],
  ["Checkout assisté", "Vérification des variantes, quantités, adresse, frais et erreurs avant paiement."],
  ["Assistance après commande", "Suivi, retards et contact vendeur uniquement avec votre autorisation."],
  ["Notifications IA", "Alertes VAlex + push (Q149), catégories indépendantes, quatre niveaux et déduplication critique."],
  ["Activer ou désactiver l’IA", "Désactivation sans suppression des conversations, préférences ni mémoire."],
  ["Export complet et PDF", "L’export complet (alertes, préférences et mémoire) et le PDF attendent le contrat serveur."]
];
function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value != null) node.textContent = value;
  return node;
}
function line(label, value) {
  const row = el("div", "vab-line");
  row.append(el("span", "", label), el("strong", "", value));
  return row;
}
function section(title) {
  const node = el("section", "vab-sec");
  node.append(el("h2", "", title));
  return node;
}
function addAccountEntry() {
  const route = (location.hash || "").slice(2).split(/[/?]/)[0].toLowerCase();
  if (route !== "compte") return;
  const assistant = document.querySelector('#view .lcard a.lrow[href="#/assistant"]');
  const card = assistant?.closest(".lcard");
  if (!assistant || !card || card.querySelector('a.lrow[href="#/ai-acheteur"]')) return;
  const entry = document.createElement("a");
  const icon = (path, width = 1.7) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + width +
    '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
  entry.className = "lrow";
  entry.href = ROUTE;
  entry.setAttribute("aria-label", "Ouvrir le tableau de bord IA Acheteur");
  entry.innerHTML =
    icon('<path d="M12 3 13.5 8.5 19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/>', 1.6) +
    '<span>IA Acheteur<em>Crédits, utilisation et fonctionnalités</em></span>' +
    icon('<path d="m9 18 6-6-6-6"/>', 2);
  const pro = card.querySelector('a.lrow[href="#/abonnement"]');
  (pro || assistant).insertAdjacentElement("afterend", entry);
}
function mountBuyerAIDashboard() {
  if (document.getElementById("vab-root")) return;
  const style = el("style");
  style.id = "vab-style";
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = el("div", "vab");
  root.id = "vab-root";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Tableau de bord IA Acheteur");
  const top = el("header", "vab-top");
  const title = el("h1", "", "IA Acheteur");
  const close = el("button", "vab-x", "✕");
  close.type = "button";
  close.setAttribute("aria-label", "Fermer");
  top.append(title, close);
  const body = el("div", "vab-body");
  body.setAttribute("aria-live", "polite");
  root.append(top, body);
  document.body.appendChild(root);
  const client = () => {
    if (!window.sb) throw new Error("Le service VAlex n’est pas prêt. Rechargez la page.");
    return window.sb;
  };
  let previousOverflow = "";
  let loadVersion = 0;
  async function load() {
    const version = ++loadVersion;
    body.replaceChildren(el("p", "vab-na", "Chargement…"));
    try {
      const { data: sessionData, error: sessionError } = await client().auth.getSession();
      if (sessionError) throw sessionError;
      const user = sessionData?.session?.user;
      if (!user?.id) throw new Error("Connectez-vous dans Mon compte pour voir ce tableau de bord.");
      const [credits, packs, persona, convCount] = await Promise.allSettled([
        client().rpc("my_credits"),
        client().from("credit_packs").select("code,side,kind,credits,price_gds").eq("active", true).eq("side", "buyer").eq("kind", "chat").order("price_gds", { ascending: true }),
        client().functions.invoke(AI_ENDPOINT, { body: { task: "persona_status" } }),
        client().from("ai_conversations").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("archived_at", null)
      ]);
      if (version !== loadVersion || root.hidden) return;
      body.replaceChildren();
      const grid = el("div", "vab-grid");
      body.appendChild(grid);
      renderCredits(credits, persona, grid);
      renderPlan(persona, grid);
      renderUsage(convCount, grid);
      renderPacks(packs, grid);
      renderExport(user.id, body);
      renderUnavailable(body);
    } catch (error) {
      if (version !== loadVersion || root.hidden) return;
      body.replaceChildren(el("p", "vab-err", error.message || "Impossible de charger le tableau de bord."));
    }
  }
  function failed(result) {
    return result.status === "rejected" || Boolean(result.value?.error);
  }
  function renderCredits(credits, persona, host) {
    const sec = section("Crédits acheteur");
    if (failed(credits) || !Array.isArray(credits.value.data?.balances)) {
      sec.appendChild(el("p", "vab-err", "Solde indisponible pour le moment."));
    } else {
      const balances = credits.value.data.balances;
      const total = balances.filter((b) => b.side === "buyer" && b.kind === "chat")
        .reduce((sum, b) => sum + (Number(b.remaining) || 0), 0);
      sec.appendChild(line("Solde disponible", String(total) + " crédits"));
    }
    const costs = !failed(persona) && Array.isArray(persona.value.data?.costs) ? persona.value.data.costs : [];
    const buyerCosts = costs.filter((cost) => cost.side === "buyer" && cost.kind === "chat");
    if (buyerCosts.length) {
      buyerCosts.forEach((cost) => {
        const min = Number(cost.cost_min);
        const max = Number(cost.cost_max);
        const label = Number.isFinite(min) && Number.isFinite(max) && min === max
          ? min + " crédits"
          : (Number.isFinite(min) && Number.isFinite(max) ? min + "–" + max + " crédits" : "Non communiqué");
        sec.appendChild(line(cost.label || "Opération", label));
      });
    } else {
      sec.appendChild(el("p", "vab-na", "Coût des actions : non communiqué par le serveur."));
    }
    sec.appendChild(el("p", "vab-na", "Le débit suit les règles du serveur. Aucun achat n’est lancé depuis cet écran."));
    host.appendChild(sec);
  }
  function renderPlan(persona, host) {
    const sec = section("Plan Pro acheteur");
    if (failed(persona) || !persona.value.data) {
      sec.appendChild(el("p", "vab-err", "Statut Pro indisponible pour le moment."));
    } else {
      const pro = persona.value.data.pro_buyer === true;
      const row = el("div", "vab-line");
      row.append(el("span", "", "Statut"), el("span", "vab-badge" + (pro ? " on" : ""), pro ? "VAlex Pro actif" : "Gratuit"));
      sec.appendChild(row);
    }
    const link = el("a", "vab-btn", "Gérer VAlex Pro");
    link.href = "#/abonnement";
    sec.appendChild(link);
    host.appendChild(sec);
  }
  function renderUsage(result, host) {
    const sec = section("Statistiques d’utilisation");
    if (failed(result) || result.value.count == null) sec.appendChild(el("p", "vab-err", "Statistiques indisponibles pour le moment."));
    else sec.appendChild(line("Conversations enregistrées", String(result.value.count)));
    host.appendChild(sec);
  }
  function renderPacks(result, host) {
    const sec = section("Packs de crédits");
    if (failed(result) || !Array.isArray(result.value.data)) {
      sec.appendChild(el("p", "vab-err", "Packs indisponibles pour le moment."));
    } else if (!result.value.data.length) {
      sec.appendChild(el("p", "vab-na", "Aucun pack disponible."));
    } else {
      result.value.data.forEach((pack) => {
        const price = Number(pack.price_gds);
        sec.appendChild(line(String(pack.credits) + " crédits", Number.isFinite(price) ? price.toLocaleString("fr-FR") + " GDS" : "Prix indisponible"));
      });
      const buy = el("button", "vab-btn", "Achat bientôt disponible");
      buy.type = "button";
      buy.disabled = true;
      buy.title = "Aucun achat n’est déclenché depuis ce tableau de bord.";
      sec.appendChild(buy);
    }
    host.appendChild(sec);
  }
  function renderExport(userId, host) {
    const sec = section("Export des données");
    sec.appendChild(el("p", "vab-na", "Disponible actuellement : export JSON des conversations déjà enregistrées côté serveur uniquement. Les anciens historiques encore présents dans le navigateur ne sont pas inclus. L’export complet et le PDF restent indisponibles."));
    const btn = el("button", "vab-btn", "Exporter mes conversations (JSON)");
    btn.type = "button";
    const msg = el("p", "vab-na", "");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      msg.textContent = "Export en cours…";
      try {
        const { data: conversations, error } = await client().from("ai_conversations")
          .select("id,title,created_at,updated_at,assistant_mode")
          .eq("user_id", userId)
          .order("updated_at", { ascending: false })
          .limit(500);
        if (error) throw error;
        const output = [];
        for (const conversation of conversations || []) {
          const { data: messages, error: messagesError } = await client().from("ai_conversation_messages")
            .select("role,content,created_at")
            .eq("user_id", userId)
            .eq("conversation_id", conversation.id)
            .order("created_at", { ascending: true });
          if (messagesError) throw messagesError;
          output.push({ ...conversation, messages: messages || [] });
        }
        const payload = {
          exported_at: new Date().toISOString(),
          scope: "conversations_only",
          possible_truncation: (conversations || []).length === 500,
          conversations: output
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "valex-ia-conversations.json";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        msg.textContent = payload.possible_truncation
          ? "Export terminé. Il contient au maximum 500 conversations ; d’autres conversations peuvent exister."
          : "Export terminé.";
      } catch (error) {
        msg.textContent = error.message || "L’export a échoué.";
        msg.className = "vab-err";
      } finally {
        btn.disabled = false;
      }
    });
    sec.append(btn, msg);
    host.appendChild(sec);
  }
  function renderUnavailable(host) {
    UNAVAILABLE.forEach(([name, description]) => {
      const sec = section(name);
      const row = el("div", "vab-line");
      row.append(el("span", "vab-na", description), el("span", "vab-badge", "Indisponible"));
      sec.appendChild(row);
      host.appendChild(sec);
    });
  }
  function sync() {
    if (location.hash === ROUTE) {
      if (root.hidden) previousOverflow = document.body.style.overflow;
      root.hidden = false;
      document.body.style.overflow = "hidden";
      load();
      close.focus({ preventScroll: true });
    } else {
      if (!root.hidden) {
        root.hidden = true;
        document.body.style.overflow = previousOverflow;
        loadVersion++;
      }
    }
  }
  close.addEventListener("click", () => { location.hash = "#/compte"; });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !root.hidden) location.hash = "#/compte";
  });
  window.addEventListener("hashchange", sync);
  const view = document.getElementById("view");
  if (view && !view.__vaBuyerAIEntryObserver) {
    view.__vaBuyerAIEntryObserver = new MutationObserver(addAccountEntry);
    view.__vaBuyerAIEntryObserver.observe(view, { childList: true, subtree: true });
  }
  window.addEventListener("hashchange", addAccountEntry);
  addAccountEntry();
  sync();
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountBuyerAIDashboard, { once: true });
} else {
  mountBuyerAIDashboard();
}
export { mountBuyerAIDashboard };