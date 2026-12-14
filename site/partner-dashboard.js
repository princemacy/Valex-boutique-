/* VAlex — Espace partenaires. Interface reliée aux RPC et tables seller_partner_* existants. */
(() => {
  "use strict";
  const ROOT = () => document.getElementById("view");
  const DB = () => window.sb || null;
  const PARTNER_ROUTE = "#/espace-partenaires";
  const OWNER_ROUTE = "#/espace-partenaires/gestion";
  const INVITE_ROUTE = "#/invitation-partenaire";
  const PERMISSIONS = [
    ["products.read", "Consulter le catalogue"],
    ["products.create", "Créer des produits"],
    ["products.update", "Modifier les produits"],
    ["products.delete", "Supprimer des produits"],
    ["media.manage", "Gérer les photos des produits"],
    ["metrics.views", "Voir les statistiques de vues"],
    ["orders.read", "Consulter les commandes (sans montants)"],
    ["orders.customer_name", "Voir le nom du client"],
    ["shop.content.update", "Modifier le contenu public de la boutique"]
  ];
  const FORBIDDEN = [
    "Accéder aux paiements et aux montants encaissés du vendeur",
    "Consulter ou modifier le portefeuille du vendeur",
    "Effectuer des retraits ou consulter des coordonnées bancaires",
    "Transférer la propriété ou prendre possession de la boutique",
    "Supprimer le compte du propriétaire ou modifier sa sécurité",
    "S’accorder soi-même des autorisations"
  ];
  const S = { mode: "partner", tab: "overview", filter: "all", query: "", expanded: null, data: null, user: null, loading: false, activeShopId: null, drawerKeyBound: false };
  const $ = (s, p = document) => p.querySelector(s);
  const el = (tag, value, cls) => {
    const n = document.createElement(tag);
    if (value !== undefined && value !== null) n.textContent = String(value);
    if (cls) n.className = cls;
    return n;
  };
  const add = (p, c) => (p.appendChild(c), c);
  const button = (label, cls, action) => {
    const b = el("button", label, "btn " + (cls || ""));
    b.type = "button";
    if (action) b.addEventListener("click", action);
    return b;
  };
  const link = (label, href, cls) => {
    const a = el("a", label, "btn " + (cls || ""));
    a.href = href;
    return a;
  };
  const money = cents => (Number(cents || 0) / 100).toLocaleString("fr-HT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " GDS";
  const date = value => value ? new Date(value).toLocaleDateString("fr-HT", { day: "2-digit", month: "short", year: "numeric" }) : "—";
  const safeError = e => String(e && e.message || "Erreur inattendue").replace(/\s+/g, " ").slice(0, 240);
  const statusText = s => ({
    active: "Actif", pending: "En attente", accepted: "Acceptée", declined: "Refusée",
    cancelled: "Annulée", expired: "Expiré", revoked: "Révoqué", renewed: "Renouvelé", approved: "Publiée",
    rejected: "Refusée", draft: "Brouillon", suspended: "Suspendu"
  }[s] || s || "—");
  const statusClass = s => ["active", "accepted", "approved"].includes(s) ? "good" :
    ["pending", "draft"].includes(s) ? "wait" : ["revoked", "expired", "declined", "cancelled", "rejected", "suspended"].includes(s) ? "muted" : "info";
  const emailStatusText = s => ({
    not_sent: "E-mail non envoyé",
    failed: "Échec d’envoi — nouvelle tentative possible",
    accepted_by_provider: "Accepté par Brevo — livraison à confirmer",
    sent: "Envoyé — livraison à confirmer",
    delivered: "Livré à la boîte du destinataire",
    opened: "E-mail ouvert",
    clicked: "Lien de l’e-mail cliqué",
    deferred: "Livraison différée",
    soft_bounce: "Refus temporaire du serveur destinataire",
    hard_bounce: "Adresse rejetée définitivement",
    blocked: "Message bloqué par Brevo",
    spam: "Signalé comme indésirable",
    invalid: "Adresse invalide",
    error: "Erreur de livraison"
  }[s] || "Statut e-mail à vérifier");
  function pill(label, kind) { return el("span", label, "partner-pill " + (kind || "info")); }
  function card(host, title, subtitle, cls) {
    const c = add(host, el("section", null, "partner-card " + (cls || "")));
    const head = add(c, el("div", null, "partner-card__head"));
    add(head, el("h2", title));
    if (subtitle) add(head, el("p", subtitle, "partner-muted"));
    return add(c, el("div", null, "partner-card__body"));
  }
  function empty(host, title, detail, action) {
    const box = add(host, el("div", null, "partner-empty"));
    add(box, el("strong", title));
    if (detail) add(box, el("p", detail));
    if (action) add(box, action);
    return box;
  }
  function status(host, text, kind = "info") { add(host, el("div", text, "partner-notice " + kind)); }
  function statGrid(host, items) {
    const grid = add(host, el("div", null, "partner-statgrid"));
    items.forEach(([label, value, note]) => {
      const item = add(grid, el("article", null, "partner-stat"));
      add(item, el("span", label));
      add(item, el("strong", value));
      if (note) add(item, el("small", note));
    });
  }
  function renderTopDashboard(host, d) {
    const a = d.summary.agreements || {}, inv = d.summary.invitations || {}, c = d.summary.commissions || {};
    const seller = S.mode === "seller";
    const activeAgreements = d.agreements.filter(x =>
      (seller ? x.seller_id === S.user.id : x.partner_id === S.user.id) &&
      x.status === "active" &&
      (!x.starts_at || new Date(x.starts_at).getTime() <= Date.now()) &&
      (!x.ends_at || new Date(x.ends_at).getTime() > Date.now())
    );
    const rightsCount = activeAgreements.reduce((sum, x) =>
      sum + (Array.isArray(x.permissions) ? x.permissions.length : 0), 0);
    const top = add(host, el("section", null, "partner-top-dashboard"));
    const head = add(top, el("div", null, "partner-top-dashboard__head"));
    const headingCopy = add(head, el("div", null, "partner-top-dashboard__copy"));
    add(headingCopy, el("span", seller ? "ESPACE PROPRIÉTAIRE" : "ESPACE PARTENAIRE", "partner-eyebrow"));
    add(headingCopy, el("h2", seller ? "Votre activité partenariats" : "Votre activité partenaire"));
    add(headingCopy, el("p", seller
      ? "Les indicateurs sont calculés depuis vos invitations, contrats et commissions enregistrés."
      : "Vos contrats, accès, commandes attribuées et commissions réellement enregistrés."));
    const refreshed = d.summary.generated_at
      ? "Actualisé le " + new Date(d.summary.generated_at).toLocaleString("fr-HT", { day:"2-digit", month:"short", hour:"2-digit", minute:"2-digit" })
      : "Données du compte connecté";
    add(head, el("span", refreshed, "partner-dashboard-updated"));
    const fmt = value => Number(value || 0).toLocaleString("fr-HT");
    statGrid(top, seller ? [
      ["Partenariats actifs", fmt(a.active_seller), "Contrats actuellement valides"],
      ["Invitations en attente", fmt(inv.pending), "Réponses encore attendues"],
      ["Commandes attribuées", fmt(c.seller_orders), "Commandes liées au registre partenaire"],
      ["Commissions à suivre", money(c.seller_partner_pending_cents), "Montants en attente de règlement"]
    ] : [
      ["Partenariats actifs", fmt(a.active_partner), "Contrats actuellement valides"],
      ["Commandes attribuées", fmt(c.partner_orders), "Commandes liées à vos contrats"],
      ["Commissions en attente", money(c.partner_pending_cents), "Montants non encore crédités"],
      ["Commissions créditées", money(c.partner_credited_cents), "Écritures confirmées au registre"]
    ]);
    const journey = add(top, el("section", null, "partner-progress"));
    const journeyHead = add(journey, el("div", null, "partner-progress__head"));
    add(journeyHead, el("div", "PARCOURS RÉEL", "partner-eyebrow"));
    add(journeyHead, el("h3", seller ? "Du premier contact à la vente attribuée" : "De votre contrat aux résultats"));
    const steps = seller ? [
      ["Invitations envoyées", fmt(inv.sent), "Créées depuis vos boutiques"],
      ["Contrats acceptés", fmt(inv.accepted), "Acceptations enregistrées"],
      ["Droits actifs", fmt(rightsCount), "Permissions sur contrats actifs"],
      ["Commandes attribuées", fmt(c.seller_orders), "Commandes reconnues par VAlex"]
    ] : [
      ["Contrats reçus", fmt(a.as_partner), "Contrats liés à votre compte"],
      ["Partenariats actifs", fmt(a.active_partner), "Contrats actuellement valides"],
      ["Droits actifs", fmt(rightsCount), "Permissions accordées par les propriétaires"],
      ["Commandes attribuées", fmt(c.partner_orders), "Commandes reconnues par VAlex"]
    ];
    const track = add(journey, el("div", null, "partner-progress__steps"));
    steps.forEach(([label, value, detail], index) => {
      const item = add(track, el("article", null, "partner-progress__step" + (Number(value.replace(/\s/g, "")) > 0 ? " is-active" : "")));
      add(item, el("span", String(index + 1).padStart(2, "0"), "partner-progress__number"));
      add(item, el("strong", value, "partner-progress__value"));
      add(item, el("span", label, "partner-progress__label"));
      add(item, el("small", detail));
    });
    if (seller && !Number(inv.sent || 0)) {
      add(journey, el("p", "Aucune invitation n’a encore été créée depuis ce compte. Le parcours commencera à la première invitation.", "partner-muted"));
    } else if (!seller && !Number(a.as_partner || 0)) {
      add(journey, el("p", "Aucun contrat partenaire n’est encore associé à ce compte. Les étapes se mettront à jour dès la réception d’une invitation acceptée.", "partner-muted"));
    }
  }
  function avatar(host, shop) {
    if (shop.logo_url && /^https:\/\//i.test(shop.logo_url)) {
      const img = add(host, el("img", null, "partner-avatar"));
      img.src = shop.logo_url; img.alt = "Logo " + (shop.name || "boutique"); img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
    } else {
      const initials = (shop.name || "V").trim().split(/\s+/).slice(0, 2).map(x => x[0]).join("").toUpperCase();
      add(host, el("span", initials, "partner-avatar partner-avatar--initials"));
    }
  }
  function isOverviewTab(tab) { return tab === "overview"; }
  function pageFrame(title, description, withDashboardMenu = true, showIntro = true) {
    const top = document.getElementById("topbar");
    if (top) {
      top.replaceChildren();
      add(top, el("strong", title, "partner-topbar-title"));
      add(top, el("span", null, "topbar__sp"));
      if (withDashboardMenu) {
        const menu = button("", "partner-menu-trigger", () => setDashboardDrawer(true));
        menu.hidden = true;
        menu.setAttribute("aria-label", "Ouvrir le tableau de bord");
        menu.setAttribute("aria-expanded", "false");
        menu.setAttribute("aria-controls", "partner-dashboard-drawer");
        menu.title = "Tableau de bord";
        const bars = add(menu, el("span", null, "partner-menu-trigger__bars"));
        for (let i = 0; i < 3; i++) add(bars, el("span"));
        add(top, menu);
      }
    }
    const host = ROOT();
    if (!host) return null;
    host.replaceChildren();
    const page = add(host, el("div", null, "partner-page"));
    if (showIntro) {
      const intro = add(page, el("header", null, "partner-page__intro"));
      const copy = add(intro, el("div", null));
      add(copy, el("p", "VALEX · ESPACE PARTENAIRES", "partner-eyebrow"));
      add(copy, el("h1", title));
      add(copy, el("p", description, "partner-page__description"));
    }
    return page;
  }
  function setDashboardDrawer(open) {
    const layer = $(".partner-drawer-layer");
    const top = document.getElementById("topbar");
    const trigger = top && $(".partner-menu-trigger", top);
    if (!layer) return;
    layer.classList.toggle("is-open", !!open);
    layer.setAttribute("aria-hidden", open ? "false" : "true");
    if (trigger) trigger.setAttribute("aria-expanded", open ? "true" : "false");
    document.body.style.overflow = open ? "hidden" : "";
    if (open) {
      const close = $(".partner-drawer__close", layer);
      if (close) close.focus();
      if (!S.drawerKeyBound) {
        S.drawerKeyBound = true;
        document.addEventListener("keydown", event => {
          if (event.key === "Escape" && $(".partner-drawer-layer.is-open")) setDashboardDrawer(false);
        });
      }
    } else if (trigger) {
      trigger.focus();
    }
  }
  async function currentUser(client) {
    const r = await client.auth.getUser();
    if (r.error) throw r.error;
    return r.data && r.data.user || null;
  }
  async function loadData(client, uid) {
    const [summary, agreements, invitations, shops, renewals] = await Promise.all([
      client.rpc("seller_partner_dashboard_summary"),
      client.from("seller_partner_agreements")
        .select("id,shop_id,seller_id,partner_id,commission_rate_bps,term_days,status,permissions,starts_at,ends_at,accepted_at,revoked_at,invitation_id,created_at")
        .or("seller_id.eq." + uid + ",partner_id.eq." + uid)
        .order("created_at", { ascending: false }).limit(100),
      client.from("seller_partner_invitations")
        .select("id,shop_id,seller_id,invited_email,status,expires_at,accepted_by,accepted_at,created_at,email_status,email_message_id,email_sent_at,email_delivered_at,email_last_event_at,email_error")
        .eq("seller_id", uid).order("created_at", { ascending: false }).limit(100),
      client.from("shops")
        .select("id,name,slug,activity,description,department,city,logo_url,is_active,status,is_verified,approved_at,rejected_reason,created_at")
        .eq("owner_id", uid).order("created_at", { ascending: false }).limit(100),
      client.from("seller_partner_renewal_requests")
        .select("id,agreement_id,shop_id,seller_id,partner_id,requested_by,status,expires_at,created_at,decided_at")
        .or("seller_id.eq." + uid + ",partner_id.eq." + uid)
        .order("created_at", { ascending: false }).limit(100)
    ]);
    for (const r of [summary, agreements, invitations, shops, renewals]) if (r.error) throw r.error;
    const shopNames = {};
    const partnerShops = [];
    const partnerContexts = {};
    (shops.data || []).forEach(x => { shopNames[x.id] = x.name; });
    const now = Date.now();
    const activePartnerAgreements = (agreements.data || []).filter(x => x.partner_id === uid && x.status === "active" && new Date(x.starts_at).getTime() <= now && new Date(x.ends_at).getTime() > now);
    for (const agreement of activePartnerAgreements) {
      const context = await client.rpc("seller_partner_shop_context", { p_shop_id: agreement.shop_id });
      if (context.error) throw context.error;
      if (context.data && context.data.shop) {
        partnerContexts[agreement.shop_id] = context.data;
        partnerShops.push(context.data.shop);
        shopNames[agreement.shop_id] = context.data.shop.name;
      }
    }
    return {
      summary: summary.data || {}, agreements: agreements.data || [],
      invitations: invitations.data || [], shops: shops.data || [],
      renewals: renewals.data || [], partnerShops, partnerContexts, shopNames
    };
  }
  function availableModes(d, uid) {
    const seller = d.shops.length > 0 || d.agreements.some(x => x.seller_id === uid) || d.invitations.length > 0;
    const partner = d.agreements.some(x => x.partner_id === uid);
    return { seller, partner };
  }
  function tabsFor(mode) {
    return mode === "seller"
      ? [["overview","Vue d’ensemble"],["invite", "Envoyer une invitation"],["invitations","Invitations"],["requests","Demandes reçues"],["directory","Annuaire"],["history","Historique"],["collaborations","Collaborations"],["shops","Boutiques"],["commissions","Commissions"],["apk","APK"],["rules","Règles & accès"],["api","IA & API"]]
      : [["overview","Vue d’ensemble"],["shops","Mes boutiques"],["directory","Recherche partenaires"],["become","Devenir partenaire"],["received","Invitations reçues"],["requests","Mes demandes"],["history","Historique"],["catalogue","Catalogue"],["statistics","Statistiques"],["orders","Commandes"],["content","Contenu boutique"],["contracts","Mes contrats"],["rights","Mes droits"],["commissions","Commissions"],["apk","APK"]];
  }
  function renderNav(page, modes) {
    const modeRow = add(page, el("div", null, "partner-toolbar"));
    add(modeRow, el("span", S.mode === "seller" ? "Gestion propriétaire" : "Espace partenaire", "partner-mode-label"));
    const shell = add(page, el("div", null, "partner-shell"));
    const content = add(shell, el("main", null, "partner-content"));
    const layer = add(page, el("div", null, "partner-drawer-layer"));
    layer.setAttribute("aria-hidden", "true");
    const backdrop = add(layer, button("Fermer le tableau de bord", "partner-drawer-backdrop", () => setDashboardDrawer(false)));
    backdrop.setAttribute("aria-label", "Fermer le tableau de bord");
    const panel = add(layer, el("aside", null, "partner-drawer"));
    panel.id = "partner-dashboard-drawer";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Tableau de bord partenaire");
    const head = add(panel, el("div", null, "partner-drawer__head"));
    const brand = add(head, el("div", null, "partner-drawer__brand"));
    add(brand, el("span", "VALEX", "partner-drawer__wordmark"));
    add(brand, el("span", "TABLEAU DE BORD", "partner-drawer__eyebrow"));
    add(head, button("×", "partner-drawer__close", () => setDashboardDrawer(false)));
    const context = add(panel, el("p", S.mode === "seller" ? "Gestion de vos boutiques et de vos partenaires." : "Accédez à vos collaborations et à vos outils autorisés.", "partner-drawer__context"));
    const trigger = $(".partner-menu-trigger", document.getElementById("topbar") || document);
    if (trigger) trigger.hidden = false;
    const nav = add(panel, el("nav", null, "partner-drawer__nav"));
    nav.setAttribute("aria-label", "Rubriques du tableau de bord");
    tabsFor(S.mode).forEach(([key, label], index) => {
      const b = button("", "partner-drawer__item" + (S.tab === key ? " is-active" : ""), () => {
        setDashboardDrawer(false);
        S.expanded = null;
        const base = S.mode === "seller" ? OWNER_ROUTE : PARTNER_ROUTE;
        location.hash = key === "overview" ? base : base + "/" + key;
      });
      add(b, el("span", String(index + 1).padStart(2, "0"), "partner-drawer__index"));
      add(b, el("span", label, "partner-drawer__label"));
      if (S.tab === key) add(b, el("span", "●", "partner-drawer__active-dot"));
      b.setAttribute("aria-current", S.tab === key ? "page" : "false");
      add(nav, b);
    });
    const footer = add(panel, el("div", null, "partner-drawer__footer"));
    add(footer, el("p", "Retour vers votre espace VAlex principal", "partner-drawer__hint"));
    add(footer, button("←  Retour à VAlex", "partner-drawer__back", () => {
      setDashboardDrawer(false);
      location.hash = "#/compte";
    }));
    return { content, drawer: panel };
  }
  let renderCurrent = () => {};
  async function createAndSendInvitation(client, shopId, email, feedback, submitButton) {
    const normalized = String(email || "").trim().toLowerCase();
    if (!shopId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      feedback.textContent = "Choisissez une boutique et saisissez une adresse e-mail valide.";
      feedback.className = "partner-form-feedback error"; return false;
    }
    submitButton.disabled = true;
    feedback.textContent = "Création sécurisée de l’invitation…";
    feedback.className = "partner-form-feedback";
    try {
      const created = await client.rpc("seller_partner_invite_create", { p_shop_id: shopId, p_email: normalized });
      if (created.error) throw created.error;
      const invitation = created.data;
      if (!invitation || !invitation.invitation_id || !invitation.token) throw new Error("Le serveur n’a pas retourné une invitation exploitable.");
      const sent = await client.functions.invoke("valex-influencer-mailer", {
        body: { action: "invite_partner", invitation_id: invitation.invitation_id, token: invitation.token }
      });
      if (sent.error || !sent.data || sent.data.ok !== true) {
        const detail = sent.error || sent.data && sent.data.error || "Le service e-mail n’a pas confirmé l’envoi.";
        feedback.textContent = "Invitation non confirmée comme envoyée : " + safeError(detail) + ". Vérifiez son statut avant de recommencer.";
        feedback.className = "partner-form-feedback error";
        return false;
      }
      feedback.textContent = "Brevo a accepté le message pour " + normalized + ". La livraison sera confirmée séparément dans le suivi de l’invitation · expiration " + date(invitation.expires_at) + ".";
      feedback.className = "partner-form-feedback success";
      return true;
    } catch (e) {
      feedback.textContent = "Échec de l’invitation : " + safeError(e);
      feedback.className = "partner-form-feedback error";
      return false;
    } finally { submitButton.disabled = false; }
  }
  function invitationComposer(host, client, shops) {
    const body = card(host, "Nouvelle invitation", "Une invitation est liée à une seule boutique. Pour plusieurs boutiques, créez une invitation distincte pour chacune.");
    if (!shops.length) {
      empty(body, "Aucune boutique propriétaire disponible", "Ouvrez d’abord votre boutique VAlex pour pouvoir inviter un partenaire.", link("Ouvrir une boutique", "#/devenir-vendeur", "btn--primary"));
      return;
    }
    const form = add(body, el("form", null, "partner-form"));
    add(form, el("label", "Boutique à associer"));
    const select = add(form, el("select"));
    select.setAttribute("aria-label", "Boutique à associer");
    shops.forEach(s => { const opt = add(select, el("option", s.name || "Boutique")); opt.value = s.id; });
    add(form, el("label", "Adresse e-mail du partenaire"));
    const email = add(form, el("input"));
    email.type = "email"; email.required = true; email.maxLength = 254;
    email.placeholder = "partenaire@exemple.com"; email.autocomplete = "email";
    add(form, el("p", "Le destinataire doit utiliser cette adresse confirmée sur son compte VAlex.", "partner-muted"));
    const feedback = add(form, el("p", "", "partner-form-feedback"));
    const submit = add(form, button("Envoyer l’invitation", "btn--primary"));
    submit.addEventListener("click", async e => {
      e.preventDefault();
      const ok = await createAndSendInvitation(client, select.value, email.value, feedback, submit);
      await refreshData();
      if (ok) email.value = "";
    });
    form.addEventListener("submit", e => e.preventDefault());
  }
  async function suspendAgreement(id) {
    const reason = window.prompt("Motif de suspension (obligatoire, 5 à 500 caractères) :");
    if (reason === null) return;
    if (reason.trim().length < 5 || reason.trim().length > 500) {
      window.alert("Le motif doit contenir entre 5 et 500 caractères.");
      return;
    }
    if (!window.confirm("Suspendre immédiatement les accès de ce partenaire ? Les commissions liées aux commandes créées avant la suspension restent traitées selon le contrat.")) return;
    try {
      const r = await DB().rpc("seller_partner_suspend", { p_agreement_id: id, p_reason: reason.trim() });
      if (r.error) throw r.error;
      if (r.data !== true) throw new Error("Le contrat n’a pas pu être suspendu.");
      S.expanded = null; await refreshData();
    } catch (e) { window.alert("Suspension impossible : " + safeError(e)); }
  }
  async function resumeAgreement(id) {
    if (!window.confirm("Réactiver les autorisations précédemment accordées à ce partenaire ?")) return;
    try {
      const r = await DB().rpc("seller_partner_resume", { p_agreement_id: id });
      if (r.error) throw r.error;
      if (r.data !== true) throw new Error("Le contrat n’a pas pu être réactivé. Vérifiez sa date d’échéance.");
      await refreshData();
    } catch (e) { window.alert("Réactivation impossible : " + safeError(e)); }
  }
  async function requestAgreementRenewal(id) {
    if (!window.confirm("Proposer au partenaire un renouvellement aux mêmes conditions contractuelles ? Le nouveau contrat ne sera actif qu’après son acceptation.")) return;
    try {
      const r = await DB().rpc("seller_partner_renewal_request", { p_agreement_id: id });
      if (r.error) throw r.error;
      if (!r.data) throw new Error("La demande de renouvellement n’a pas été créée.");
      await refreshData();
    } catch (e) { window.alert("Renouvellement impossible : " + safeError(e)); }
  }
  async function decideAgreementRenewal(id, accept) {
    if (accept && !window.confirm("Accepter le renouvellement du contrat aux mêmes conditions et avec les autorisations précédemment convenues ?")) return;
    try {
      const r = await DB().rpc("seller_partner_renewal_decide", { p_request_id: id, p_accept: !!accept });
      if (r.error) throw r.error;
      if (accept && !r.data) throw new Error("Le renouvellement a expiré ou n’a pas pu être confirmé.");
      await refreshData();
    } catch (e) { window.alert("Décision impossible : " + safeError(e)); }
  }
  async function cancelAgreementRenewal(id) {
    if (!window.confirm("Annuler cette proposition de renouvellement ? Le contrat actuel reste soumis à sa date d’échéance.")) return;
    try {
      const r = await DB().rpc("seller_partner_renewal_cancel", { p_request_id: id });
      if (r.error) throw r.error;
      if (r.data !== true) throw new Error("La proposition n’est plus en attente.");
      await refreshData();
    } catch (e) { window.alert("Annulation impossible : " + safeError(e)); }
  }
  function agreementCard(host, agreement, shopName, ownerMode, partnerLabel) {
    const box = add(host, el("article", null, "partner-record"));
    const top = add(box, el("div", null, "partner-record__top"));
    const identity = add(top, el("div", null, "partner-record__identity"));
    add(identity, el("h3", shopName || "Boutique VAlex"));
    const rate = (Number(agreement.commission_rate_bps || 0) / 100).toLocaleString("fr-FR") + " %";
    add(identity, el("p", (ownerMode ? "Partenariat vendeur" : "Votre partenariat") + " · " + rate + " · " + Number(agreement.term_days || 365) + " jours"));
    if (ownerMode && partnerLabel) add(identity, el("p", "Partenaire : " + partnerLabel));
    const effectiveStatus = ["active","suspended"].includes(agreement.status) && agreement.ends_at && new Date(agreement.ends_at).getTime() <= Date.now() ? "expired" : agreement.status;
    add(top, pill(statusText(effectiveStatus), statusClass(effectiveStatus)));
    const meta = add(box, el("div", null, "partner-record__meta"));
    [["Début", date(agreement.starts_at)], ["Fin", date(agreement.ends_at)], ["Accepté le", date(agreement.accepted_at)]].forEach(([k, v]) => {
      const item = add(meta, el("div", null, "partner-meta"));
      add(item, el("span", k)); add(item, el("strong", v));
    });
    const permissions = add(box, el("div", null, "partner-record__permissions"));
    add(permissions, el("strong", "Autorisations actuellement accordées"));
    const names = (agreement.permissions || []).map(key => PERMISSIONS.find(x => x[0] === key)?.[1] || key);
    add(permissions, el("p", names.length ? names.join(" · ") : "Aucune autorisation. Le partenaire ne peut pas encore gérer la boutique."));
    const pendingRenewal = (S.data && S.data.renewals || []).find(x =>
      x.agreement_id === agreement.id && x.status === "pending" && new Date(x.expires_at).getTime() > Date.now()
    );
    if (pendingRenewal) {
      status(box, ownerMode
        ? "Proposition de renouvellement envoyée. Le partenaire doit encore répondre."
        : "Le propriétaire propose de renouveler ce contrat pour une année supplémentaire.", "info");
    }
    const actionStatus = effectiveStatus;
    if (ownerMode) {
      const actions = add(box, el("div", null, "partner-record__actions"));
      if (actionStatus === "active") {
        add(actions, button(S.expanded === agreement.id ? "Fermer les réglages" : "Gérer les autorisations", "btn--primary", () => {
          S.expanded = S.expanded === agreement.id ? null : agreement.id; renderCurrent();
        }));
        add(actions, button("Suspendre temporairement", "btn--quiet", () => suspendAgreement(agreement.id)));
        add(actions, button("Révoquer définitivement", "btn--danger", () => revokeAgreement(agreement.id)));
      } else if (actionStatus === "suspended") {
        add(actions, button("Réactiver le partenariat", "btn--primary", () => resumeAgreement(agreement.id)));
        add(actions, button("Révoquer définitivement", "btn--danger", () => revokeAgreement(agreement.id)));
      }
      const canRenew = ["active","expired"].includes(actionStatus) &&
        (actionStatus === "expired" || new Date(agreement.ends_at).getTime() <= Date.now() + 30 * 86400000);
      if (canRenew && !pendingRenewal) {
        add(actions, button("Proposer un renouvellement", "btn--quiet", () => requestAgreementRenewal(agreement.id)));
      }
      if (pendingRenewal) {
        add(actions, button("Annuler le renouvellement", "btn--quiet", () => cancelAgreementRenewal(pendingRenewal.id)));
      }
      if (S.expanded === agreement.id && actionStatus === "active") permissionEditor(box, agreement);
    } else if (pendingRenewal) {
      const actions = add(box, el("div", null, "partner-record__actions"));
      add(actions, button("Accepter le renouvellement", "btn--primary", () => decideAgreementRenewal(pendingRenewal.id, true)));
      add(actions, button("Refuser", "btn--quiet", () => decideAgreementRenewal(pendingRenewal.id, false)));
    }
    return box;
  }
  function permissionEditor(host, agreement) {
    const editor = add(host, el("section", null, "partner-permission-editor"));
    add(editor, el("h4", "Autorisations par boutique"));
    add(editor, el("p", "Cochez uniquement les tâches que vous confiez à ce partenaire. Les refus sont appliqués par les règles du serveur.", "partner-muted"));
    const grid = add(editor, el("div", null, "partner-permission-grid"));
    const selected = new Set(agreement.permissions || []);
    const inputs = [];
    const inputMap = {};
    PERMISSIONS.forEach(([key, label]) => {
      const row = add(grid, el("label", null, "partner-permission"));
      const input = add(row, el("input")); input.type = "checkbox"; input.checked = selected.has(key);
      input.value = key; inputs.push(input); inputMap[key] = input; add(row, el("span", label));
      input.addEventListener("change", () => {
        if (input.checked && ["products.create","products.update","products.delete","media.manage"].includes(key) && inputMap["products.read"]) inputMap["products.read"].checked = true;
        if (input.checked && ["products.create","products.delete","media.manage"].includes(key) && inputMap["products.update"]) inputMap["products.update"].checked = true;
        if (key === "products.read" && !input.checked) ["products.create","products.update","products.delete","media.manage"].forEach(k => { if (inputMap[k]) inputMap[k].checked = false; });
        if (key === "products.update" && !input.checked) ["products.create","products.delete","media.manage"].forEach(k => { if (inputMap[k]) inputMap[k].checked = false; });
        if (key === "orders.read" && !input.checked && inputMap["orders.customer_name"]) inputMap["orders.customer_name"].checked = false;
        if (key === "orders.customer_name" && input.checked && inputMap["orders.read"]) inputMap["orders.read"].checked = true;
      });
    });
    const feedback = add(editor, el("p", "", "partner-form-feedback"));
    const save = add(editor, button("Enregistrer les autorisations", "btn--primary", async () => {
      save.disabled = true; feedback.textContent = "Enregistrement sécurisé…";
      try {
        const r = await DB().rpc("seller_partner_permissions_set", {
          p_agreement_id: agreement.id, p_permissions: inputs.filter(x => x.checked).map(x => x.value)
        });
        if (r.error) throw r.error;
        if (r.data !== true) throw new Error("Le serveur a refusé cette modification.");
        feedback.textContent = "Autorisations enregistrées et appliquées par le serveur.";
        feedback.className = "partner-form-feedback success";
        await refreshData();
      } catch (e) {
        feedback.textContent = "Échec : " + safeError(e);
        feedback.className = "partner-form-feedback error";
      } finally { save.disabled = false; }
    }));
  }
  async function revokeAgreement(id) {
    if (!window.confirm("Révoquer immédiatement l’accès à cette boutique ? Les commissions déjà acquises et l’historique comptable restent traités selon le contrat.")) return;
    try {
      const r = await DB().rpc("seller_partner_revoke", { p_agreement_id: id, p_reason: "Révocation depuis l’espace partenaires" });
      if (r.error) throw r.error;
      if (r.data !== true) throw new Error("Le partenariat n’a pas pu être révoqué.");
      S.expanded = null; await refreshData();
    } catch (e) { window.alert("Révocation impossible : " + safeError(e)); }
  }
  function renderOverview(host, d) {
    const a = d.summary.agreements || {}, inv = d.summary.invitations || {}, c = d.summary.commissions || {};
    const seller = S.mode === "seller";

    if (Number(a.expiring_30_days || 0) > 0) status(host, Number(a.expiring_30_days) + " partenariat(s) arrivent à échéance dans les 30 prochains jours. Consultez les contrats pour anticiper la suite.", "warning");
    if (!seller && Number(c.partner_refund_debt_cents || 0) > 0) status(host, "Ajustement de remboursement enregistré : " + money(c.partner_refund_debt_cents) + ". Il sera traité par le registre de commissions VAlex.", "warning");
    if (seller && Number(inv.pending || 0) > 0) status(host, Number(inv.pending) + " invitation(s) attendent encore une réponse. Vous pouvez consulter leur statut ou les renvoyer.", "info");
    if (seller) {
      const recent = card(host, "Collaborations récentes", "Vue rapide des contrats liés à vos boutiques.");
      const own = d.agreements.filter(x => x.seller_id === S.user.id).slice(0, 4);
      if (!own.length) empty(recent, "Aucun partenariat accepté", "Envoyez une invitation pour commencer une collaboration.");
      own.forEach(x => { const invitation = d.invitations.find(i => i.id === x.invitation_id); agreementCard(recent, x, d.shopNames[x.shop_id], true, invitation && invitation.invited_email); });
      add(recent, button("Voir toutes les collaborations", "btn--quiet", () => { location.hash = OWNER_ROUTE + "/collaborations"; }));
    } else {
      const recent = card(host, "Boutiques associées", "Les boutiques visibles sont celles publiées et actives.");
      const active = d.agreements.filter(x => x.partner_id === S.user.id && x.status === "active");
      const visible = d.partnerShops.filter(x => x.status === "approved" && x.is_active !== false);
      if (!visible.length) empty(recent, "Aucune vitrine active", active.length ? "Votre contrat existe, mais la boutique n’est pas actuellement visible au public." : "Vous n’avez pas encore de collaboration active.");
      visible.slice(0, 3).forEach(s => shopCard(recent, s, false));
      add(recent, button("Voir mes boutiques", "btn--quiet", () => { location.hash = PARTNER_ROUTE + "/shops"; }));
    }
    if (seller) {
      const invite = card(host, "Inviter un partenaire", "Créez une invitation distincte pour chaque boutique et suivez sa livraison.");
      add(invite, button("Envoyer une invitation →", "btn--primary", () => { location.hash = OWNER_ROUTE + "/invite"; }));
    }
    const quick = card(host, "Repères importants", "Les règles financières et les limites d’accès sont appliquées côté serveur.");
    add(quick, el("p", "Le taux de commission et la durée sont ceux inscrits dans chaque contrat. Les autorisations restent désactivées tant que le propriétaire ne les a pas accordées.", "partner-muted"));
    add(quick, el("p", "Les montants affichés proviennent du registre comptable VAlex. Aucun solde vendeur ni retrait du propriétaire n’est exposé ici.", "partner-muted"));
  }
  async function submitShopForReview(shopId) {
    if (!window.confirm("Renvoyer cette boutique à l’équipe VAlex pour une nouvelle validation ? Elle ne sera pas publiée avant l’approbation de VAlex.")) return;
    try {
      const r = await DB().rpc("seller_partner_shop_submit_for_review", { p_shop_id: shopId });
      if (r.error) throw r.error;
      if (r.data !== true) throw new Error("Le serveur n’a pas confirmé la soumission.");
      await refreshData();
    } catch (e) {
      window.alert("Soumission impossible : " + safeError(e));
    }
  }
  function shopCard(host, shop, ownerMode, onManage) {
    const row = add(host, el("article", null, "partner-shop"));
    avatar(row, shop);
    const info = add(row, el("div", null, "partner-shop__info"));
    add(info, el("h3", shop.name || "Boutique VAlex"));
    const shopMeta = [shop.activity, shop.city || shop.department, shop.is_verified ? "Vérifiée par VAlex" : ""].filter(Boolean).join(" · ");
    add(info, el("p", shopMeta || "Boutique VAlex"));
    const state = shop.status === "approved" && shop.is_active !== false ? "Boutique publiée" : shop.status === "rejected" ? "À corriger" : shop.status === "approved" ? "Désactivée" : statusText(shop.status);
    add(info, pill(state, statusClass(shop.status)));
    if (ownerMode && shop.status === "rejected" && shop.rejected_reason) add(info, el("p", "Motif de refus : " + shop.rejected_reason, "partner-muted"));
    const actions = add(row, el("div", null, "partner-shop__actions"));
    if (shop.slug && shop.status === "approved" && shop.is_active !== false) add(actions, link("Voir la vitrine", "#/boutique/" + encodeURIComponent(shop.slug), "btn--primary"));
    if (ownerMode) add(actions, link("Gérer la boutique", "#/ma-boutique", "btn--quiet"));
    if (ownerMode && shop.status === "rejected") add(actions, button("Renvoyer en validation", "btn--primary", () => submitShopForReview(shop.id)));
    if (onManage) add(actions, button("Ouvrir l’espace de travail", "btn--primary", onManage));
    if (!ownerMode && (!shop.slug || shop.status !== "approved" || shop.is_active === false)) add(actions, el("span", "Vitrine non publiée", "partner-muted"));
  }
  function renderShops(host, d) {
    const seller = S.mode === "seller";
    const body = card(host, seller ? "Vos boutiques VAlex" : "Boutiques partenaires", seller ? "État de publication et accès rapide à la gestion de vos boutiques." : "Seules les boutiques approuvées et actives sont présentées comme vitrines publiques.");
    if (seller) {
      if (!d.shops.length) empty(body, "Vous n’avez pas encore de boutique", "Ouvrez une boutique VAlex avant d’inviter un partenaire.", link("Ouvrir une boutique", "#/devenir-vendeur", "btn--primary"));
      d.shops.forEach(s => shopCard(body, s, true));
    } else {
      const active = d.agreements.filter(x => x.partner_id === S.user.id && x.status === "active");
      const shops = active.map(x => d.partnerContexts[x.shop_id] && d.partnerContexts[x.shop_id].shop).filter(Boolean);
      if (!shops.length) empty(body, "Aucune boutique partenaire active", "Les boutiques liées à un contrat actif apparaîtront ici, même si leur vitrine est encore privée.");
      shops.forEach(s => {
        const permissions = new Set((d.partnerContexts[s.id] && d.partnerContexts[s.id].permissions) || []);
        const canWork = ["products.read","products.create","products.update","orders.read","shop.content.update"].some(key => permissions.has(key));
        const destination = permissions.has("products.read") || permissions.has("products.create") || permissions.has("products.update")
          ? "catalogue" : permissions.has("orders.read") ? "orders" : "content";
        shopCard(body, s, false, canWork ? () => {
          S.activeShopId = s.id; S.tab = destination; renderCurrent();
        } : null);
      });
    }
  }
  function renderCollaborations(host, d) {
    const body = card(host, "Collaborations", "Chaque contrat est indépendant et lié à une boutique précise.");
    const filters = add(body, el("div", null, "partner-filters"));
    [["all", "Toutes"], ["active", "Actives"], ["revoked", "Révoquées"], ["expired", "Expirées"]].forEach(([key, label]) => {
      add(filters, button(label, S.filter === key ? "is-selected" : "", () => { S.filter = key; renderCurrent(); }));
    });
    const q = add(body, el("input", null, "partner-search"));
    q.type = "search"; q.placeholder = "Rechercher une boutique ou un partenaire…"; q.value = S.query;
    q.addEventListener("input", () => { S.query = q.value; const list = $(".partner-record-list", body); if (list) fill(); });
    const list = add(body, el("div", null, "partner-record-list"));
    function fill() {
      list.replaceChildren();
      const rows = d.agreements.filter(x => x.seller_id === S.user.id)
        .filter(x => {
          if (S.filter === "all") return true;
          if (S.filter === "expired") return x.status === "expired" || (x.ends_at && new Date(x.ends_at).getTime() <= Date.now());
          if (S.filter === "active") return x.status === "active" && x.ends_at && new Date(x.ends_at).getTime() > Date.now();
          return x.status === S.filter;
        })
        .filter(x => {
          const invitation = d.invitations.find(i => i.id === x.invitation_id);
          const needle = S.query.toLowerCase();
          return (d.shopNames[x.shop_id] || "").toLowerCase().includes(needle) || String(invitation && invitation.invited_email || "").toLowerCase().includes(needle);
        });
      if (!rows.length) empty(list, "Aucun résultat", "Essayez un autre filtre ou une autre recherche.");
      rows.forEach(x => { const invitation = d.invitations.find(i => i.id === x.invitation_id); agreementCard(list, x, d.shopNames[x.shop_id], true, invitation && invitation.invited_email); });
    }
    fill();
  }
  function renderInvitationStages(host, inv, agreement) {
    const emailDone = ["accepted_by_provider","sent","delivered","opened","clicked"].includes(inv.email_status);
    const delivered = ["delivered","opened","clicked"].includes(inv.email_status);
    const accepted = !!agreement;
    const rights = !!agreement && Array.isArray(agreement.permissions) && agreement.permissions.length > 0;
    const stages = [
      ["Invitation créée", true],
      ["E-mail pris en charge", emailDone],
      ["E-mail livré", delivered],
      ["Contrat accepté", accepted],
      ["Droits attribués", rights],
      ["Accès activé", rights && agreement.status === "active"]
    ];
    const timeline = add(host, el("div", null, "partner-invite__timeline"));
    stages.forEach(([label, done], i) => {
      const item = add(timeline, el("div", null, "partner-invite__stage" + (done ? " is-done" : "")));
      add(item, el("span", done ? "✓" : String(i + 1), "partner-invite__stage-number"));
      add(item, el("strong", label));
      add(item, el("small", done ? "Terminé" : "En attente"));
    });
  }
  async function verifyPartnerEmail(client, invitationId, trigger) {
    trigger.disabled = true;
    trigger.textContent = "Vérification…";
    try {
      const result = await client.functions.invoke("valex-influencer-mailer", {
        body: { action: "check_partner_email_status", invitation_id: invitationId }
      });
      if (result.error || !result.data || result.data.ok !== true) {
        throw result.error || new Error(result.data && result.data.error || "Statut e-mail indisponible.");
      }
      await refreshData();
    } catch (e) {
      trigger.disabled = false;
      trigger.textContent = "Vérifier la livraison";
      window.alert("Vérification impossible : " + safeError(e));
    }
  }
  function renderInvitations(host, client, d) {
    const body = card(host, "Suivi des invitations", "Suivez chaque étape, de l’envoi du message jusqu’à l’activation réelle des droits.");
    const rows = d.invitations;
    if (!rows.length) empty(body, "Aucune invitation", "Les invitations envoyées par vos boutiques apparaîtront ici.");
    rows.forEach(inv => {
      const row = add(body, el("article", null, "partner-invite"));
      const info = add(row, el("div", null, "partner-invite__info"));
      const agreement = d.agreements.find(x => x.invitation_id === inv.id);
      add(info, el("strong", inv.invited_email));
      add(info, el("p", (d.shopNames[inv.shop_id] || "Boutique") + " · créée le " + date(inv.created_at) + " · expire le " + date(inv.expires_at)));
      add(row, pill(statusText(inv.status), statusClass(inv.status)));
      add(row, pill(emailStatusText(inv.email_status || "not_sent"), ["delivered","opened","clicked"].includes(inv.email_status) ? "good" : ["failed","hard_bounce","blocked","error"].includes(inv.email_status) ? "muted" : "wait"));
      renderInvitationStages(info, inv, agreement);
      if (inv.email_error) add(info, el("small", "Détail : " + inv.email_error, "partner-email-error"));
      if (inv.status === "pending" && new Date(inv.expires_at) > new Date()) {
        const actions = add(row, el("div", null, "partner-invite__actions"));
        if (["accepted_by_provider","sent","deferred","soft_bounce"].includes(inv.email_status)) {
          add(actions, button("Vérifier la livraison", "btn--quiet", e => verifyPartnerEmail(client, inv.id, e.currentTarget)));
        } else if (["not_sent","failed"].includes(inv.email_status || "not_sent")) {
          add(actions, button("Réessayer l’envoi", "btn--quiet", async () => {
            const ok = window.confirm("Créer un nouveau lien et réessayer l’envoi à " + inv.invited_email + " ? L’ancien lien en attente sera invalidé.");
            if (!ok) return;
            const feedback = el("p", "", "partner-form-feedback");
            add(info, feedback);
            const fake = button("Envoi…", "btn--primary"); fake.disabled = true;
            await createAndSendInvitation(client, inv.shop_id, inv.invited_email, feedback, fake);
            await refreshData();
          }));
        } else if (["hard_bounce","invalid","blocked"].includes(inv.email_status)) {
          add(info, el("small", "Cette adresse a été rejetée. Corrigez l’adresse dans le formulaire avant de créer une nouvelle invitation.", "partner-email-error"));
        }
        add(actions, button("Annuler", "btn--danger", async () => {
          if (!window.confirm("Annuler cette invitation ? Son lien ne pourra plus être utilisé.")) return;
          try {
            const r = await client.rpc("seller_partner_invitation_cancel", { p_invitation_id: inv.id });
            if (r.error) throw r.error;
            if (r.data !== true) throw new Error("Cette invitation a déjà été traitée ou ne peut plus être annulée.");
            await refreshData();
          } catch (e) { window.alert("Annulation impossible : " + safeError(e)); }
        }));
      }
    });
  }
  async function commissionRows(client, side) {
    const r = await client.rpc("seller_partner_commission_history", { p_side: side, p_limit: 100 });
    if (r.error) throw r.error;
    return r.data || [];
  }
  async function renderCommissions(host, client) {
    const seller = S.mode === "seller";
    const rows = await commissionRows(client, seller ? "seller" : "partner");
    const body = card(host, seller ? "Commissions partenaires" : "Mes commissions", "Historique issu du registre comptable VAlex. Les montants sont affichés en gourdes.");
    const total = rows.reduce((sum, x) => sum + Number(x.net_cents || 0), 0);
    const pending = rows.filter(x => x.status === "pending").reduce((sum, x) => sum + Number(x.net_cents || 0), 0);
    const credited = rows.filter(x => x.credited).reduce((sum, x) => sum + Number(x.net_cents || 0), 0);
    statGrid(body, [["Net historique", money(total)], ["En attente", money(pending)], ["Créditées", money(credited)]]);
    if (!rows.length) { empty(body, "Aucune commission enregistrée", "Les commissions apparaîtront après les ventes attribuées et leur validation par le système VAlex."); return; }
    rows.forEach(r => {
      const item = add(body, el("article", null, "partner-commission"));
      const details = add(item, el("div", null, "partner-commission__details"));
      add(details, el("strong", r.shop_name || "Boutique VAlex"));
      add(details, el("p", date(r.created_at) + " · " + statusText(r.status) + (r.rate_bps ? " · " + (Number(r.rate_bps) / 100) + " %" : "")));
      const amount = add(item, el("div", null, "partner-commission__amount"));
      add(amount, el("strong", money(r.net_cents)));
      add(amount, pill(r.credited ? "Créditée au portefeuille" : r.status === "pending" ? "En attente" : "État comptable", r.credited ? "good" : "wait"));
      if (Number(r.reversed_cents || 0) > 0 || Number(r.offset_cents || 0) > 0) {
        add(item, el("small", "Ajustements · remboursements : " + money(r.reversed_cents) + " · compensations : " + money(r.offset_cents), "partner-muted"));
      }
    });
    if (!seller) add(body, link("Ouvrir mon portefeuille VAlex", "#/portefeuille", "btn--primary"));
    else add(body, el("p", "Les montants affichés correspondent aux commissions partenaires. Les frais de plateforme sont comptabilisés séparément.", "partner-muted"));
  }
  function selectedPartnerContext(d) {
    const active = d.agreements.filter(x => x.partner_id === S.user.id && x.status === "active");
    if (!active.length) return null;
    if (!S.activeShopId || !d.partnerContexts[S.activeShopId]) S.activeShopId = active[0].shop_id;
    return d.partnerContexts[S.activeShopId] || null;
  }
  async function openPartnerWorkspace(shopId, route) {
    if (!window.VAlexPartnerBridge || typeof window.VAlexPartnerBridge.openShop !== "function") {
      window.alert("Le module de gestion partenaire n’est pas encore disponible. Rechargez la page.");
      return;
    }
    try { await window.VAlexPartnerBridge.openShop(shopId, route || "#/produits"); }
    catch (e) { window.alert("Ouverture impossible : " + safeError(e)); }
  }
  async function renderCatalogue(host, client, d) {
    const context = selectedPartnerContext(d);
    const body = card(host, "Catalogue de la boutique", "Le catalogue utilise l’éditeur VAlex existant et les autorisations enregistrées sur ce contrat.");
    if (!context) { empty(body, "Aucune boutique active", "Sélectionnez une boutique active dans « Mes boutiques »."); return; }
    const perms = new Set(context.permissions || []);
    const shop = context.shop;
    add(body, el("p", shop.name + " · " + statusText(shop.status), "partner-muted"));
    if (!perms.has("products.read")) {
      status(body, "La consultation du catalogue n’est pas autorisée pour cette boutique.", "warning");
      if (perms.has("products.create")) add(body, button("Créer un produit brouillon", "btn--primary", () => openPartnerWorkspace(shop.id, "#/produits/nouveau")));
      return;
    }
    const result = await client.from("products")
      .select("id,public_code,title,status,base_price_cents,created_at,product_variants(stock)")
      .eq("shop_id", shop.id).order("created_at", { ascending: false }).limit(100);
    if (result.error) { status(body, "Catalogue indisponible : " + safeError(result.error), "error"); return; }
    const rows = result.data || [];
    statGrid(body, [["Produits", rows.length], ["Publiés", rows.filter(x => x.status === "published").length], ["Brouillons", rows.filter(x => x.status === "draft").length]]);
    if (!rows.length) empty(body, "Catalogue vide", "Ajoutez votre premier produit si le propriétaire vous a accordé cette permission.");
    rows.forEach(p => {
      const row = add(body, el("article", null, "partner-record"));
      const top = add(row, el("div", null, "partner-record__top"));
      const info = add(top, el("div", null, "partner-record__identity"));
      add(info, el("h3", p.title));
      const stock = (p.product_variants || []).reduce((sum, v) => sum + Number(v.stock || 0), 0);
      add(info, el("p", statusText(p.status) + " · stock " + stock + " · " + money(p.base_price_cents)));
      add(info, el("p", "Code VAlex : " + (p.public_code || "—"), "partner-muted"));
      if (p.public_code) add(row, button("Copier le code", "btn--quiet", async () => {
        try { await navigator.clipboard.writeText(String(p.public_code)); status(body, "Code " + p.public_code + " copié.", "success"); }
        catch (_) { status(body, "Copie indisponible. Sélectionnez le code affiché.", "warning"); }
      }));
      add(top, pill(statusText(p.status), statusClass(p.status)));
      if (perms.has("products.update")) add(row, button("Modifier dans VAlex", "btn--quiet", () => openPartnerWorkspace(shop.id, "#/produits/" + encodeURIComponent(p.id))));
    });
    const actions = add(body, el("div", null, "partner-actions"));
    if (perms.has("products.create")) add(actions, button("Ajouter un produit", "btn--primary", () => openPartnerWorkspace(shop.id, "#/produits/nouveau")));
    if (perms.has("products.update") || perms.has("products.create")) add(actions, button("Ouvrir le gestionnaire complet", "btn--quiet", () => openPartnerWorkspace(shop.id, "#/produits")));
    if (perms.has("media.manage")) add(body, el("p", "La gestion des photos est activée pour ce contrat et reste contrôlée par les règles de stockage VAlex.", "partner-muted"));
  }
  async function renderOrders(host, client, d) {
    const context = selectedPartnerContext(d);
    const body = card(host, "Commandes de la boutique", "Affichage limité : référence, état, date, nom autorisé et articles. Aucun montant, paiement, téléphone ou adresse n’est transmis.");
    if (!context) { empty(body, "Aucune boutique active", "Sélectionnez une boutique active dans « Mes boutiques »."); return; }
    if (!(context.permissions || []).includes("orders.read")) {
      status(body, "Le propriétaire ne vous a pas autorisé à consulter les commandes.", "warning"); return;
    }
    const r = await client.rpc("seller_partner_shop_orders", { p_shop_id: context.shop.id });
    if (r.error) { status(body, "Impossible de charger les commandes : " + safeError(r.error), "error"); return; }
    const rows = r.data || [];
    if (!rows.length) { empty(body, "Aucune commande accessible", "Les commandes autorisées apparaîtront ici."); return; }
    rows.forEach(o => {
      const row = add(body, el("article", null, "partner-record"));
      const top = add(row, el("div", null, "partner-record__top"));
      const identity = add(top, el("div", null, "partner-record__identity"));
      add(identity, el("h3", o.order_number || "Commande VAlex"));
      add(identity, el("p", date(o.order_created_at) + " · " + (o.customer_name || "Client VAlex")));
      add(top, pill(statusText(o.order_status), statusClass(o.order_status)));
      const items = (o.items || []).map(x => (x.title || "Article") + " × " + Number(x.quantity || 0)).join(" · ");
      add(row, el("p", items || "Détail des articles indisponible.", "partner-muted"));
    });
  }
  async function renderContent(host, client, d) {
    const context = selectedPartnerContext(d);
    const body = card(host, "Contenu public de la boutique", "Vous pouvez modifier uniquement les champs publics autorisés. La publication et l’approbation restent sous le contrôle du propriétaire et de VAlex.");
    if (!context) { empty(body, "Aucune boutique active", "Sélectionnez une boutique active dans « Mes boutiques »."); return; }
    if (!(context.permissions || []).includes("shop.content.update")) {
      status(body, "La modification du contenu de cette boutique ne vous est pas autorisée.", "warning"); return;
    }
    const shop = context.shop;
    const form = add(body, el("form", null, "partner-form"));
    const fields = [["name","Nom de la boutique",shop.name],["activity","Activité",shop.activity || ""],["description","Description",shop.description || ""],["logo_url","URL du logo",shop.logo_url || ""],["banner_url","URL de la bannière",shop.banner_url || ""]];
    const inputs = {};
    fields.forEach(([key,label,value]) => {
      add(form, el("label", label));
      const input = add(form, el(key === "description" ? "textarea" : "input"));
      input.name = key; input.value = value || ""; input.maxLength = key === "description" ? 4000 : key === "name" ? 120 : 1000;
      if (key === "description") { input.rows = 4; input.style.resize = "vertical"; }
      if (key.endsWith("_url")) { input.type = "url"; input.placeholder = "https://…"; }
      inputs[key] = input;
    });
    const feedback = add(form, el("p", "", "partner-form-feedback"));
    const save = add(form, button("Enregistrer le contenu", "btn--primary", async e => {
      e.preventDefault(); save.disabled = true; feedback.textContent = "Enregistrement sécurisé…";
      try {
        const r = await client.rpc("seller_partner_shop_content_update", {
          p_shop_id: shop.id, p_name: inputs.name.value.trim() || null,
          p_activity: inputs.activity.value.trim() || null, p_description: inputs.description.value,
          p_logo_url: inputs.logo_url.value.trim() || null, p_banner_url: inputs.banner_url.value.trim() || null
        });
        if (r.error) throw r.error;
        if (r.data !== true) throw new Error("Le serveur n’a confirmé aucune modification.");
        feedback.textContent = "Contenu enregistré. Le statut de publication n’a pas été modifié.";
        feedback.className = "partner-form-feedback success";
        await refreshData();
      } catch (err) {
        feedback.textContent = "Échec : " + safeError(err);
        feedback.className = "partner-form-feedback error";
      } finally { save.disabled = false; }
    }));
    form.addEventListener("submit", e => e.preventDefault());
  }
  function renderContracts(host, d) {
    const body = card(host, "Mes contrats", "Contrats acceptés avec les boutiques qui vous ont invité.");
    const rows = d.agreements.filter(x => x.partner_id === S.user.id);
    if (!rows.length) empty(body, "Aucun contrat partenaire", "Lorsqu’un propriétaire vous invitera, vous pourrez examiner et accepter les conditions depuis le lien reçu par e-mail.");
    rows.forEach(x => agreementCard(body, x, d.shopNames[x.shop_id], false));
  }
  function renderRules(host) {
    const allowed = card(host, "Autorisations possibles", "Le propriétaire active les droits séparément pour chaque boutique. Une acceptation de contrat n’active aucun droit automatiquement.");
    const grid = add(allowed, el("div", null, "partner-rule-grid"));
    PERMISSIONS.forEach(([key, label]) => {
      const item = add(grid, el("div", null, "partner-rule"));
      add(item, el("span", key, "partner-rule__key"));
      add(item, el("strong", label));
    });
    const forbidden = card(host, "Limites absolues", "Ces accès ne sont jamais accordés au partenaire, même sur demande.");
    FORBIDDEN.forEach(x => add(forbidden, el("p", "— " + x, "partner-forbidden")));
    const terms = card(host, "Conditions financières et durée", "Paramètres fixés par le contrat VAlex en vigueur.");
    statGrid(terms, [["Taux partenaire", "Selon contrat"], ["Durée", "Selon contrat"], ["Calcul", "Registre VAlex", "Montants calculés côté serveur"]]);
    add(terms, el("p", "Les commissions sont calculées, ajustées après remboursements et créditées par le serveur. L’interface ne calcule ni ne modifie les montants comptables.", "partner-muted"));
  }
  async function renderMetrics(host, client, d) {
    const context = selectedPartnerContext(d);
    const body = card(host, "Statistiques de performance", "Vues réellement enregistrées par VAlex pour les produits de la boutique sélectionnée.");
    if (!context) { empty(body, "Aucune boutique active", "Les statistiques apparaîtront après l’activation d’un partenariat."); return; }
    if (!(context.permissions || []).includes("metrics.views")) {
      status(body, "Le propriétaire ne vous a pas accordé l’accès aux statistiques de vues.", "warning");
      return;
    }
    const result = await client.rpc("influencer_shop_views", { p_shop_id: context.shop.id });
    if (result.error) { status(body, "Statistiques indisponibles : " + safeError(result.error), "error"); return; }
    const rows = result.data || [];
    const total = rows.reduce((sum, x) => sum + Number(x.view_count || 0), 0);
    statGrid(body, [["Vues enregistrées", total.toLocaleString("fr-HT")], ["Produits suivis", rows.length], ["Produit le plus vu", rows[0] ? Number(rows[0].view_count || 0).toLocaleString("fr-HT") : "—"]]);
    if (!rows.length) { empty(body, "Aucune vue enregistrée", "Les compteurs s’afficheront dès que des produits recevront des visites."); return; }
    rows.forEach((product, index) => {
      const item = add(body, el("article", null, "partner-record"));
      const top = add(item, el("div", null, "partner-record__top"));
      const identity = add(top, el("div", null, "partner-record__identity"));
      add(identity, el("h3", product.product_title || "Produit VAlex"));
      add(identity, el("p", "Rang " + (index + 1) + " · " + Number(product.view_count || 0).toLocaleString("fr-HT") + " vue(s)"));
      add(top, pill("Données VAlex", "info"));
    });
  }
  function renderRights(host, d) {
    const body = card(host, "Mes droits et accès", "Cette page affiche uniquement les permissions réellement accordées par le propriétaire et actives côté serveur.");
    const active = d.agreements.filter(x => x.partner_id === S.user.id && x.status === "active" && new Date(x.starts_at).getTime() <= Date.now() && new Date(x.ends_at).getTime() > Date.now());
    if (!active.length) { empty(body, "Aucun contrat actif", "Acceptez une invitation valide pour commencer une collaboration."); return; }
    const destinations = {
      "products.read": ["catalogue", "Ouvrir le catalogue"],
      "products.create": ["catalogue", "Créer un produit"],
      "products.update": ["catalogue", "Modifier le catalogue"],
      "products.delete": ["catalogue", "Gérer les produits"],
      "media.manage": ["catalogue", "Gérer les photos"],
      "metrics.views": ["statistics", "Voir les statistiques"],
      "orders.read": ["orders", "Consulter les commandes"],
      "shop.content.update": ["content", "Modifier le contenu"]
    };
    active.forEach(agreement => {
      const context = d.partnerContexts[agreement.shop_id];
      const permissions = context && Array.isArray(context.permissions) ? context.permissions : (agreement.permissions || []);
      const shopName = d.shopNames[agreement.shop_id] || "Boutique VAlex";
      const section = card(body, shopName, "Contrat jusqu’au " + date(agreement.ends_at) + " · commission " + (Number(agreement.commission_rate_bps || 0) / 100) + " %");
      if (!permissions.length) {
        status(section, "Contrat accepté. Aucun droit n’a encore été activé par le propriétaire.", "warning");
        return;
      }
      const grid = add(section, el("div", null, "partner-rights-grid"));
      permissions.forEach(key => {
        const label = PERMISSIONS.find(x => x[0] === key)?.[1] || key;
        const item = add(grid, el("article", null, "partner-right-card"));
        add(item, pill("Accordé", "good"));
        add(item, el("strong", label));
        const destination = destinations[key];
        if (destination) add(item, button(destination[1], "btn--quiet", () => {
          S.activeShopId = agreement.shop_id;
          S.tab = destination[0];
          renderCurrent();
        }));
      });
    });
  }
  async function renderApiAccess(host, client) {
    const body = card(host, "VAlex Product Intelligence", "Un identifiant permanent pour chaque produit, et des accès IA contrôlés par votre compte.");
    const API = "https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-product-api";
    const endpoints = add(body, el("div", null, "partner-api-endpoints"));
    add(endpoints, el("p", "API REST : " + API + "/v1/products/{code}", "partner-muted"));
    add(endpoints, el("p", "Serveur MCP : " + API + "/mcp", "partner-muted"));
    add(endpoints, el("p", "Clés privées, révocables, cinq clés actives maximum et 60 requêtes/minute par clé.", "partner-muted"));
    async function request(path, method = "GET", payload) {
      const sr = await client.auth.getSession(), session = sr && sr.data && sr.data.session;
      if (!session || !session.access_token) throw new Error("Votre session a expiré. Reconnectez-vous.");
      const response = await fetch(API + path, { method, headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" }, body: payload ? JSON.stringify(payload) : undefined });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error && data.error.message || "La demande API a échoué (" + response.status + ").");
      return data;
    }
    const products = card(body, "Codes de vos produits", "Copiez le code à dix chiffres pour demander à une IA de retrouver un produit.");
    try {
      const shopsResult = await client.from("shops").select("id,name").eq("owner_id", S.user.id);
      if (shopsResult.error) throw shopsResult.error;
      const shops = shopsResult.data || [];
      if (!shops.length) empty(products, "Aucune boutique associée", "Créez ou activez une boutique pour obtenir les codes de ses produits.");
      else {
        const ids = shops.map(x => x.id), names = Object.fromEntries(shops.map(x => [x.id, x.name]));
        const result = await client.from("products").select("id,public_code,title,status,shop_id,created_at").in("shop_id", ids).order("created_at", { ascending: false }).limit(200);
        if (result.error) throw result.error;
        const rows = result.data || [];
        if (!rows.length) empty(products, "Aucun produit", "Les codes apparaîtront automatiquement à la création des produits.");
        rows.forEach(p => {
          const item = add(products, el("article", null, "partner-record")), top = add(item, el("div", null, "partner-record__top"));
          const info = add(top, el("div", null, "partner-record__identity"));
          add(info, el("strong", p.title)); add(info, el("p", (names[p.shop_id] || "Boutique VAlex") + " · " + statusText(p.status), "partner-muted"));
          add(info, el("p", "Code : " + (p.public_code || "En cours d’attribution"), "partner-muted"));
          if (p.public_code) add(top, button("Copier", "btn--quiet", async () => {
            try { await navigator.clipboard.writeText(String(p.public_code)); status(products, "Code " + p.public_code + " copié.", "success"); }
            catch (_) { status(products, "Copie indisponible. Sélectionnez le code affiché.", "warning"); }
          }));
        });
      }
    } catch (e) { status(products, "Impossible de charger vos codes : " + safeError(e), "error"); }
    const keysCard = card(body, "Clés d’accès IA", "Créez une clé par intégration et révoquez-la dès que nécessaire.");
    const form = add(keysCard, el("div", null, "partner-api-key-form")), label = add(form, el("input"));
    label.type = "text"; label.maxLength = 64; label.placeholder = "Nom de la clé (ex. ChatGPT personnel)"; label.setAttribute("aria-label", "Nom de la clé API");
    const expiry = add(form, el("select"));
    [["90","90 jours"],["30","30 jours"],["180","180 jours"],["365","1 an"],["0","Sans expiration"]].forEach(([v,t]) => { const op = el("option", t); op.value = v; expiry.appendChild(op); }); expiry.value = "90";
    const scopes = add(form, el("div", null, "partner-api-scopes"));
    const restLabel = add(scopes, el("label", "Lecture des produits publics (REST)")), rest = add(restLabel, el("input")); rest.type = "checkbox"; rest.checked = true;
    const ownedLabel = add(scopes, el("label", "Accès à mes brouillons et photos privées (mes boutiques uniquement)")), owned = add(ownedLabel, el("input")); owned.type = "checkbox"; owned.checked = false;
    const mcpLabel = add(scopes, el("label", "Connexion MCP pour les IA compatibles")), mcp = add(mcpLabel, el("input")); mcp.type = "checkbox"; mcp.checked = true;
    const feedback = add(keysCard, el("p", "", "partner-form-feedback")), list = add(keysCard, el("div", null, "partner-api-key-list"));
    async function loadKeys() {
      list.replaceChildren();
      try {
        const result = await request("/v1/keys"), rows = result.keys || [];
        if (!rows.length) { empty(list, "Aucune clé API", "Créez votre première clé pour connecter une IA."); return; }
        rows.forEach(k => {
          const item = add(list, el("article", null, "partner-record")), top = add(item, el("div", null, "partner-record__top"));
          const info = add(top, el("div", null, "partner-record__identity"));
          add(info, el("strong", k.label)); add(info, el("p", k.key_prefix + "… · " + (k.revoked_at ? "Révoquée" : k.expires_at && new Date(k.expires_at) < new Date() ? "Expirée" : "Active"), "partner-muted"));
          add(info, el("p", "Autorisations : " + (k.scopes || []).join(", "), "partner-muted"));
          add(info, el("p", "Dernière utilisation : " + (k.last_used_at ? date(k.last_used_at) : "Jamais"), "partner-muted"));
          if (!k.revoked_at && (!k.expires_at || new Date(k.expires_at) > new Date())) add(top, button("Révoquer", "btn--quiet", async () => {
            if (!confirm("Révoquer cette clé ? Les connexions qui l’utilisent cesseront immédiatement de fonctionner.")) return;
            try { await request("/v1/keys/" + encodeURIComponent(k.id), "DELETE"); status(keysCard, "Clé révoquée.", "success"); await loadKeys(); }
            catch (e) { status(keysCard, safeError(e), "error"); }
          }));
        });
      } catch (e) { status(list, "Chargement des clés impossible : " + safeError(e), "error"); }
    }
    const create = button("Créer une clé API", "btn--primary", async () => {
      create.disabled = true; feedback.textContent = "Création sécurisée de la clé…";
      try {
        const selected = []; if (rest.checked) selected.push("products:read:public"); if (owned.checked) selected.push("products:read:owned"); if (mcp.checked) selected.push("mcp:products:read");
        if (!selected.length) throw new Error("Sélectionnez au moins une autorisation.");
        const result = await request("/v1/keys", "POST", { label: label.value, scopes: selected, expires_in_days: Number(expiry.value) || null });
        const reveal = add(keysCard, el("div", null, "partner-api-key-reveal"));
        add(reveal, el("strong", "Votre clé privée — affichée une seule fois")); add(reveal, el("code", result.key));
        add(reveal, button("Copier la clé", "btn--primary", async () => {
          try { await navigator.clipboard.writeText(result.key); feedback.textContent = "Clé copiée. Conservez-la dans un gestionnaire de mots de passe."; }
          catch (_) { feedback.textContent = "Copie impossible. Sélectionnez manuellement la clé affichée."; }
        }));
        add(reveal, el("p", "Ne partagez jamais cette clé dans une conversation publique, une capture d’écran ou du code côté navigateur.", "partner-muted"));
        feedback.textContent = "Clé créée. Elle ne sera plus affichée après fermeture de cette page."; feedback.className = "partner-form-feedback success"; label.value = "";
        await loadKeys();
      } catch (e) { feedback.textContent = safeError(e); feedback.className = "partner-form-feedback error"; }
      finally { create.disabled = false; }
    });
    add(form, create); await loadKeys();
  }
  async function refreshData() {
    if (!S.user) return;
    const client = DB();
    S.data = await loadData(client, S.user.id);
    renderCurrent();
  }

  async function renderPartnerDirectory(host,client){
    const body=card(host,"Annuaire des boutiques partenaires","Seules les boutiques approuvées et les propriétaires ayant activé leur visibilité apparaissent ici.");
    if(S.mode==="seller"){const label=add(body,el("label","Rendre mes boutiques visibles dans l’annuaire","partner-directory-visibility"));const t=add(label,el("input"));t.type="checkbox";t.disabled=true;try{const v=await client.rpc("seller_partner_directory_visibility_get");if(v.error)throw v.error;t.checked=v.data===true;t.disabled=false;}catch(e){status(body,"Visibilité indisponible : "+safeError(e),"warning");}t.addEventListener("change",async()=>{t.disabled=true;try{const r=await client.rpc("seller_partner_directory_visibility_set",{p_visible:t.checked});if(r.error)throw r.error;status(body,t.checked?"Vos boutiques sont visibles.":"Vos boutiques ne sont plus visibles.","success");}catch(e){t.checked=!t.checked;status(body,"Modification impossible : "+safeError(e),"error");}finally{t.disabled=false;}});}
    const controls=add(body,el("div",null,"partner-directory-controls")),q=add(controls,el("input"));q.type="search";q.maxLength=80;q.placeholder="Nom, activité, ville ou département…";const go=add(controls,button("Rechercher","btn--primary")),results=add(body,el("div",null,"partner-directory-results"));let offset=0,busy=false;
    const load=async reset=>{if(busy)return;busy=true;go.disabled=true;if(reset){offset=0;results.replaceChildren();}try{const r=await client.rpc("seller_partner_directory_search",{p_query:q.value.trim(),p_limit:20,p_offset:offset});if(r.error)throw r.error;const rows=r.data||[];if(reset&&!rows.length)empty(results,"Aucune boutique trouvée","Les propriétaires non visibles restent absents de l’annuaire.");rows.forEach(x=>{const item=add(results,el("article",null,"partner-directory-card")),h=add(item,el("div",null,"partner-directory-card__heading"));if(x.logo_url){const img=add(h,el("img"));img.src=x.logo_url;img.alt="";img.loading="lazy";}const c=add(h,el("div"));add(c,el("strong",x.shop_name||"Boutique VAlex"));add(c,el("p",[x.owner_display_name,x.owner_username?"@"+x.owner_username:"",x.activity,[x.city,x.department].filter(Boolean).join(", ")].filter(Boolean).join(" · "),"partner-muted"));if(x.description)add(item,el("p",String(x.description).slice(0,220),"partner-muted"));if(S.mode!=="seller")add(item,button("Demander à devenir partenaire","btn--primary",async ev=>{const b=ev.currentTarget;b.disabled=true;try{const c=await client.rpc("seller_partner_request_create",{p_shop_id:x.shop_id});if(c.error)throw c.error;status(item,"Demande envoyée. Si le propriétaire l’accepte, vous recevrez une invitation officielle à accepter.","success");}catch(e){status(item,"Demande impossible : "+safeError(e),"error");}finally{b.disabled=false;}}));});offset+=rows.length;const old=$(".partner-directory-more",body);if(old)old.remove();if(rows.length===20)add(body,button("Afficher plus","btn--quiet partner-directory-more",()=>load(false)));}catch(e){status(results,"Annuaire indisponible : "+safeError(e),"error");}finally{busy=false;go.disabled=false;}};go.addEventListener("click",()=>load(true));q.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();load(true);}});await load(true);
  }
  async function renderPartnerRequests(host,client){
    const seller=S.mode==="seller",body=card(host,seller?"Demandes reçues":"Mes demandes de partenariat",seller?"L’acceptation crée une invitation officielle. Elle n’active pas directement le contrat.":"Suivez ou annulez vos demandes envoyées.");const r=await client.rpc("seller_partner_request_list");if(r.error){status(body,"Demandes indisponibles : "+safeError(r.error),"error");return;}const rows=(r.data||[]).filter(x=>x.side===(seller?"seller":"requester"));if(!rows.length){empty(body,"Aucune demande","Les demandes de partenariat apparaîtront ici.");return;}rows.forEach(x=>{const item=add(body,el("article",null,"partner-directory-card"));add(item,el("strong",x.shop_name||"Boutique VAlex"));add(item,el("p",(seller?"Candidat : "+(x.requester_display_name||x.requester_username||"Compte VAlex"):"Propriétaire : "+(x.seller_display_name||"Compte VAlex"))+" · "+date(x.created_at),"partner-muted"));add(item,pill(statusText(x.status),statusClass(x.status)));if(seller&&x.status==="pending")add(item,button("Accepter et envoyer l’invitation","btn--primary",async ev=>{const b=ev.currentTarget;b.disabled=true;try{const d=await client.rpc("seller_partner_request_decide",{p_request_id:x.request_id,p_accept:true});if(d.error)throw d.error;const inv=d.data&&d.data.invitation;if(!inv||!inv.invitation_id||!inv.token)throw new Error("La demande a expiré ou l’invitation n’a pas été créée.");const mail=await client.functions.invoke("valex-influencer-mailer",{body:{action:"invite_partner",invitation_id:inv.invitation_id,token:inv.token}});if(mail.error||!mail.data||mail.data.ok!==true)throw new Error("Invitation créée mais e-mail non confirmé. Vérifiez le suivi avant de recommencer.");status(item,"Invitation envoyée. Le candidat doit encore accepter les conditions.","success");}catch(e){status(item,"Traitement impossible : "+safeError(e),"error");}finally{b.disabled=false;}}));if(seller&&x.status==="pending")add(item,button("Refuser","btn--quiet",async ev=>{const b=ev.currentTarget;b.disabled=true;try{const d=await client.rpc("seller_partner_request_decide",{p_request_id:x.request_id,p_accept:false});if(d.error)throw d.error;status(item,"Demande refusée.","success");if(window.VAlexPartnerDashboard)await window.VAlexPartnerDashboard.refresh();}catch(e){status(item,"Refus impossible : "+safeError(e),"error");}finally{b.disabled=false;}}));if(!seller&&x.status==="pending")add(item,button("Annuler ma demande","btn--quiet",async ev=>{const b=ev.currentTarget;b.disabled=true;try{const d=await client.rpc("seller_partner_request_cancel",{p_request_id:x.request_id});if(d.error)throw d.error;if(!d.data)throw new Error("La demande ne peut plus être annulée.");status(item,"Demande annulée.","success");if(window.VAlexPartnerDashboard)await window.VAlexPartnerDashboard.refresh();}catch(e){status(item,"Annulation impossible : "+safeError(e),"error");}finally{b.disabled=false;}}));});
  }
  async function renderReceivedPartnerInvitations(host,client){const body=card(host,"Invitations reçues","Liste liée à l’adresse e-mail confirmée. Le jeton personnel n’est jamais exposé ici.");const r=await client.rpc("seller_partner_invitations_received");if(r.error){status(body,"Invitations indisponibles : "+safeError(r.error),"error");return;}const rows=r.data||[];if(!rows.length){empty(body,"Aucune invitation reçue","Les invitations adressées à votre e-mail confirmé apparaîtront ici.");return;}rows.forEach(x=>{const item=add(body,el("article",null,"partner-directory-card"));add(item,el("strong",x.shop_name||"Boutique VAlex"));add(item,el("p","Propriétaire : "+(x.seller_display_name||"Compte VAlex")+" · "+date(x.created_at),"partner-muted"));add(item,pill(statusText(x.status),statusClass(x.status)));add(item,el("p","Expiration : "+date(x.expires_at)+" · E-mail : "+(x.email_status||"non envoyé"),"partner-muted"));if(x.status==="pending")add(item,el("p","Ouvrez le lien personnel reçu par e-mail pour lire les conditions et accepter l’invitation.","partner-muted"));});}
  function renderBecomePartner(host){const body=card(host,"Devenir partenaire","1. Découvrez les boutiques visibles. 2. Consultez leurs informations publiques. 3. Envoyez une demande. 4. Si elle est acceptée, recevez puis acceptez l’invitation officielle VAlex.");add(body,button("Découvrir les boutiques","btn--primary",()=>{location.hash=PARTNER_ROUTE+"/directory";}));}
  function renderPartnerHistory(host,d){const body=card(host,"Historique des partenariats","Historique des invitations et contrats disponibles pour votre compte.");const rows=[];(d.invitations||[]).forEach(x=>rows.push({at:x.created_at,title:"Invitation à "+(x.invited_email||"un partenaire"),meta:((d.shopNames||{})[x.shop_id]||"Boutique")+" · "+statusText(x.status)}));(d.agreements||[]).forEach(x=>rows.push({at:x.created_at||x.accepted_at,title:"Contrat partenaire",meta:((d.shopNames||{})[x.shop_id]||"Boutique")+" · "+statusText(x.status)}));rows.sort((a,b)=>new Date(b.at||0)-new Date(a.at||0));if(!rows.length){empty(body,"Aucun historique","Les événements apparaîtront ici.");return;}rows.slice(0,100).forEach(x=>{const item=add(body,el("article",null,"partner-directory-history"));add(item,el("strong",x.title));add(item,el("p",x.meta+" · "+date(x.at),"partner-muted"));});}
  async function renderPartnerApk(host){const body=card(host,"Application Android VAlex","Téléchargez uniquement une version officielle publiée.");let info=null;try{const r=await fetch("/apk/latest.json",{cache:"no-store",headers:{accept:"application/json"}});if(r.ok&&(r.headers.get("content-type")||"").includes("json"))info=await r.json();}catch(_){}const valid=info&&info.version&&typeof info.url==="string"&&/^\/apk\/[A-Za-z0-9._-]+\.apk$/.test(info.url)&&/^[a-f0-9]{64}$/i.test(String(info.sha256||""));if(!valid){empty(body,"Aucun APK officiel publié","Aucun lien ne sera affiché sans fichier et empreinte SHA-256 valides.");return;}try{const h=await fetch(info.url,{method:"HEAD",cache:"no-store"});if(!h.ok)throw new Error();}catch(_){empty(body,"APK indisponible","Le fichier n’a pas pu être vérifié.");return;}statGrid(body,[["Version",String(info.version)],["Publication",date(info.published_at)],["Android minimum",String(info.min_android||"—")]]);add(body,el("code",String(info.sha256),"partner-directory-hash"));add(body,link("Télécharger l’APK officiel",info.url,"btn--primary"));}

  async function renderDashboard(forcedMode) {
    const client = DB();
    if (!client) {
      const page = pageFrame("Espace partenaires", "Gestion sécurisée de vos collaborations VAlex.");
      if (page) status(page, "Connexion VAlex indisponible. Rechargez la page et réessayez.", "error");
      return;
    }
    const page = pageFrame(
      forcedMode === "seller" ? "Gestion des partenariats" : "Espace partenaires",
      forcedMode === "seller" ? "Gérez les invitations, les contrats et les permissions accordées à vos partenaires." : "Un espace réservé aux partenaires pour suivre vos collaborations, performances et accès.",
      true,
      isOverviewTab(S.tab)
    );
    if (!page) return;
    try {
      S.user = await currentUser(client);
      if (!S.user) {
        const body = card(page, "Connexion requise", "Connectez-vous à votre compte VAlex pour accéder à vos partenariats.");
        add(body, link("Aller à mon compte", "#/compte", "btn--primary"));
        return;
      }
      S.data = await loadData(client, S.user.id);
      const modes = availableModes(S.data, S.user.id);
      const requestedMode = forcedMode === "seller" ? "seller" : "partner";
      if (requestedMode === "seller" && !modes.seller) {
        status(page, "Cette page de gestion est réservée au propriétaire d’une boutique VAlex.", "error");
        return;
      }
      S.mode = requestedMode;
      renderCurrent = () => {
        const frame = ROOT();
        if (!frame || !S.data || !S.user) return;
        const pageNode = $(".partner-page", frame);
        if (!pageNode) return;
        setDashboardDrawer(false);
        const existingShell = $(".partner-shell", pageNode);
        if (existingShell) existingShell.remove();
        const existingToolbar = $(".partner-toolbar", pageNode);
        if (existingToolbar) existingToolbar.remove();
        const existingTop = $(".partner-top-dashboard", pageNode);
        if (existingTop) existingTop.remove();
        const existingDrawer = $(".partner-drawer-layer", pageNode);
        if (existingDrawer) existingDrawer.remove();
        const layout = renderNav(pageNode, modes);
        if (isOverviewTab(S.tab)) renderTopDashboard(layout.content, S.data);
        const heading = add(layout.content, el("div", null, "partner-view-heading"));
        const labels = {
          overview: ["Vue d’ensemble", "Un aperçu fiable de votre activité."],
          invite: ["Envoyer une invitation", "Invitez un partenaire sur une boutique que vous possédez."],
          collaborations: ["Collaborations", "Contrats et autorisations liés à vos boutiques."],
          shops: [S.mode === "seller" ? "Vos boutiques" : "Mes boutiques partenaires", "État de publication et accès aux vitrines."],
          invitations: ["Invitations", "Envoyez, suivez et gérez les invitations partenaires."],
          contracts: ["Mes contrats", "Consultez vos engagements et autorisations."],
          catalogue: ["Catalogue", "Consultez ou gérez les produits selon les droits du propriétaire."],
          orders: ["Commandes", "Consultez uniquement les informations explicitement autorisées."],
          content: ["Contenu boutique", "Modifiez les informations publiques si ce droit vous a été accordé."],
          statistics: ["Statistiques", "Consultez les vues réelles des produits si ce droit vous a été accordé."],
          rights: ["Mes droits", "Consultez les permissions réellement activées et ouvrez les outils autorisés."],
          commissions: ["Commissions", "Suivi des montants inscrits au registre VAlex."],
          directory: ["Annuaire des boutiques partenaires", "Découvrez les boutiques qui ont choisi d’être visibles."],
          requests: [S.mode === "seller" ? "Demandes reçues" : "Mes demandes", "Suivez les demandes de partenariat."],
          received: ["Invitations reçues", "Invitations envoyées à votre adresse confirmée."],
          become: ["Devenir partenaire", "Découvrez comment rejoindre une boutique."],
          history: ["Historique", "Invitations et contrats liés à votre compte."],
          apk: ["Application Android", "Téléchargez uniquement l’APK officiel vérifié."],
          rules: ["Règles & accès", "Périmètre des droits, limites et conditions."],
          api: ["IA & API", "Codes produits, accès IA et gestion sécurisée de vos clés API."]
        };
        add(heading, el("h2", labels[S.tab]?.[0] || "Espace partenaires"));
        add(heading, el("p", labels[S.tab]?.[1] || ""));
        const view = add(layout.content, el("div", null, "partner-view"));
        if (S.tab === "overview") renderOverview(view, S.data);
        else if (S.tab === "invite" && S.mode === "seller") invitationComposer(view, client, S.data.shops);
        else if (S.tab === "collaborations" && S.mode === "seller") renderCollaborations(view, S.data);
        else if (S.tab === "shops") renderShops(view, S.data);
        else if (S.tab === "invitations" && S.mode === "seller") renderInvitations(view, client, S.data);
        else if (S.tab === "contracts" && S.mode === "partner") renderContracts(view, S.data);
        else if (S.tab === "catalogue" && S.mode === "partner") renderCatalogue(view, client, S.data).catch(e => status(view, "Catalogue indisponible : " + safeError(e), "error"));
        else if (S.tab === "orders" && S.mode === "partner") renderOrders(view, client, S.data).catch(e => status(view, "Commandes indisponibles : " + safeError(e), "error"));
        else if (S.tab === "content" && S.mode === "partner") renderContent(view, client, S.data).catch(e => status(view, "Contenu boutique indisponible : " + safeError(e), "error"));
        else if (S.tab === "statistics" && S.mode === "partner") renderMetrics(view, client, S.data).catch(e => status(view, "Statistiques indisponibles : " + safeError(e), "error"));
        else if (S.tab === "rights" && S.mode === "partner") renderRights(view, S.data);
        else if (S.tab === "commissions") renderCommissions(view, client).catch(e => status(view, "Impossible de charger les commissions : " + safeError(e), "error"));
        else if (S.tab === "directory") renderPartnerDirectory(view, client).catch(e => status(view, "Annuaire indisponible : " + safeError(e), "error"));
        else if (S.tab === "requests") renderPartnerRequests(view, client).catch(e => status(view, "Demandes indisponibles : " + safeError(e), "error"));
        else if (S.tab === "received" && S.mode === "partner") renderReceivedPartnerInvitations(view, client).catch(e => status(view, "Invitations reçues indisponibles : " + safeError(e), "error"));
        else if (S.tab === "become" && S.mode === "partner") renderBecomePartner(view);
        else if (S.tab === "history") renderPartnerHistory(view, S.data);
        else if (S.tab === "apk") renderPartnerApk(view).catch(e => status(view, "APK indisponible : " + safeError(e), "error"));
        else if (S.tab === "rules" && S.mode === "seller") renderRules(view);
        else if (S.tab === "api" && S.mode === "seller") renderApiAccess(view, client).catch(e => status(view, "Espace IA & API indisponible : " + safeError(e), "error"));
        else renderOverview(view, S.data);
        if (window.VAlexLocale) window.VAlexLocale.refresh();
      };
      if (!tabsFor(S.mode).some(x => x[0] === S.tab)) S.tab = "overview";
      renderCurrent();
    } catch (e) {
      status(page, "Le tableau de bord n’a pas pu charger les données : " + safeError(e), "error");
    }
  }
  async function invitationPage() {
    const page = pageFrame("Invitation partenaire", "Examinez les conditions avant de confirmer votre collaboration.", false);
    if (!page) return;
    const token = new URLSearchParams(String(location.hash).split("?")[1] || "").get("token") || "";
    const client = DB();
    if (!token || !/^[0-9a-f]{64}$/i.test(token)) { status(page, "Lien d’invitation invalide ou incomplet.", "error"); return; }
    const body = card(page, "Conditions du partenariat", "Invitation personnelle, à usage unique et valable 72 heures.");
    const flow = card(body, "Étapes après réception", "Votre accès se débloque progressivement, sans ouvrir les données privées du vendeur.");
    const flowGrid = add(flow, el("div", null, "partner-invite__timeline"));
    [["Invitation reçue", true], ["Connexion au compte VAlex", false], ["Contrat accepté", false], ["Droits attribués par le propriétaire", false], ["Accès aux outils autorisés", false]].forEach(([label, done], i) => {
      const item = add(flowGrid, el("div", null, "partner-invite__stage" + (done ? " is-done" : "")));
      add(item, el("span", done ? "✓" : String(i + 1), "partner-invite__stage-number"));
      add(item, el("strong", label));
      add(item, el("small", done ? "Terminé" : "À venir"));
    });
    statGrid(body, [["Commission", "Selon contrat"], ["Durée", "Selon contrat"], ["Permissions au départ", "Aucune"], ["Accès financier", "Non autorisé"]]);
    add(body, el("p", "Après acceptation, le propriétaire choisit séparément les autorisations. Les paiements, retraits, soldes vendeur et coordonnées bancaires restent exclus.", "partner-muted"));
    if (!client) { status(body, "Connexion VAlex indisponible. Réessayez plus tard.", "error"); return; }
    let user = null;
    try { user = await currentUser(client); } catch (_) {}
    if (!user) {
      status(body, "Connectez-vous avec l’adresse e-mail confirmée qui a reçu cette invitation, puis rouvrez le lien.", "warning");
      add(body, link("Se connecter à VAlex", "#/compte", "btn--primary"));
      return;
    }
    if (!user.email_confirmed_at) {
      status(body, "Votre adresse e-mail VAlex doit être confirmée avant de signer ce contrat.", "warning");
      add(body, link("Confirmer mon adresse e-mail", "#/compte", "btn--primary"));
      return;
    }
    const feedback = add(body, el("p", "", "partner-form-feedback"));
    const actions = add(body, el("div", null, "partner-actions"));
    const accept = add(actions, button("Accepter le contrat", "btn--primary"));
    const decline = add(actions, button("Refuser", "btn--quiet"));
    async function decide(yes) {
      accept.disabled = decline.disabled = true;
      feedback.textContent = "Enregistrement de votre décision…";
      try {
        const r = await client.rpc("seller_partner_invitation_decide", { p_token: token, p_accept: yes, p_permissions: [] });
        if (r.error) throw r.error;
        feedback.textContent = yes ? "Contrat accepté. Aucun accès boutique n’est activé avant l’accord explicite du propriétaire." : "Invitation refusée.";
        feedback.className = "partner-form-feedback success";
        if (yes) { S.mode = "partner"; S.tab = "rights"; window.VAlexPartnerMode = "partner"; location.hash = PARTNER_ROUTE; }
      } catch (e) {
        feedback.textContent = "Impossible de traiter l’invitation : " + safeError(e);
        feedback.className = "partner-form-feedback error";
        accept.disabled = decline.disabled = false;
      }
    }
    accept.addEventListener("click", () => decide(true));
    decline.addEventListener("click", () => decide(false));
  }
  function route() {
    const hash = String(location.hash || "");
    const pageFor = base => {
      const suffix = hash.slice(base.length).replace(/^\/+/, "").split(/[?#]/)[0];
      return suffix || "overview";
    };
    if (hash === OWNER_ROUTE || hash.startsWith(OWNER_ROUTE + "/")) {
      S.tab = pageFor(OWNER_ROUTE);
      renderDashboard("seller");
    } else if (hash === PARTNER_ROUTE || hash.startsWith(PARTNER_ROUTE + "/")) {
      S.tab = pageFor(PARTNER_ROUTE);
      renderDashboard("partner");
    } else if (hash.startsWith(INVITE_ROUTE)) invitationPage();
    else if ($(".partner-drawer-layer")) setDashboardDrawer(false);
  }
  window.VAlexPartnerDashboard = { render: renderDashboard, refresh: refreshData };
  window.addEventListener("hashchange", route);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", route, { once: true });
  else route();
})();