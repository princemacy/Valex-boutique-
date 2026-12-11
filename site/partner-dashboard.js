/* VAlex — Espace partenaires. Interface reliée aux RPC et tables seller_partner_* existants. */
(() => {
  "use strict";
  const ROOT = () => document.getElementById("view");
  const DB = () => window.sb || null;
  const PARTNER_ROUTE = "#/espace-partenaires";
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
  const S = { mode: "seller", tab: "overview", filter: "all", query: "", expanded: null, data: null, user: null, loading: false, activeShopId: null };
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
    cancelled: "Annulée", expired: "Expiré", revoked: "Révoqué", approved: "Publiée",
    rejected: "Refusée", draft: "Brouillon", suspended: "Suspendu"
  }[s] || s || "—");
  const statusClass = s => ["active", "accepted", "approved"].includes(s) ? "good" :
    ["pending", "draft"].includes(s) ? "wait" : ["revoked", "expired", "declined", "cancelled", "rejected", "suspended"].includes(s) ? "muted" : "info";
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
  function pageFrame(title, description) {
    const top = document.getElementById("topbar");
    if (top) {
      top.replaceChildren();
      const back = button("←", "iconbtn", () => { location.hash = "#/compte"; });
      back.setAttribute("aria-label", "Retour au compte");
      add(top, back); add(top, el("strong", title)); add(top, el("span", null, "topbar__sp"));
    }
    const host = ROOT();
    if (!host) return null;
    host.replaceChildren();
    const page = add(host, el("div", null, "partner-page"));
    const intro = add(page, el("header", null, "partner-page__intro"));
    const copy = add(intro, el("div", null));
    add(copy, el("p", "VALEX · ESPACE PARTENAIRES", "partner-eyebrow"));
    add(copy, el("h1", title));
    add(copy, el("p", description, "partner-page__description"));
    return page;
  }
  async function currentUser(client) {
    const r = await client.auth.getUser();
    if (r.error) throw r.error;
    return r.data && r.data.user || null;
  }
  async function loadData(client, uid) {
    const [summary, agreements, invitations, shops] = await Promise.all([
      client.rpc("seller_partner_dashboard_summary"),
      client.from("seller_partner_agreements")
        .select("id,shop_id,seller_id,partner_id,commission_rate_bps,term_days,status,permissions,starts_at,ends_at,accepted_at,revoked_at,invitation_id,created_at")
        .or("seller_id.eq." + uid + ",partner_id.eq." + uid)
        .order("created_at", { ascending: false }).limit(100),
      client.from("seller_partner_invitations")
        .select("id,shop_id,seller_id,invited_email,status,expires_at,accepted_by,accepted_at,created_at")
        .eq("seller_id", uid).order("created_at", { ascending: false }).limit(100),
      client.from("shops")
        .select("id,name,slug,activity,description,department,city,logo_url,is_active,status,is_verified,approved_at,rejected_reason,created_at")
        .eq("owner_id", uid).order("created_at", { ascending: false }).limit(100)
    ]);
    for (const r of [summary, agreements, invitations, shops]) if (r.error) throw r.error;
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
      partnerShops, partnerContexts, shopNames
    };
  }
  function availableModes(d, uid) {
    const seller = d.shops.length > 0 || d.agreements.some(x => x.seller_id === uid) || d.invitations.length > 0;
    const partner = d.agreements.some(x => x.partner_id === uid);
    return { seller, partner };
  }
  function tabsFor(mode) {
    return mode === "seller"
      ? [["overview", "Vue d’ensemble"], ["collaborations", "Collaborations"], ["shops", "Boutiques"], ["invitations", "Invitations"], ["messages", "Messages"], ["commissions", "Commissions"], ["rules", "Règles & accès"]]
      : [["overview", "Vue d’ensemble"], ["shops", "Mes boutiques"], ["catalogue", "Catalogue"], ["orders", "Commandes"], ["content", "Contenu boutique"], ["contracts", "Mes contrats"], ["messages", "Messages"], ["commissions", "Commissions"], ["rules", "Règles & accès"]];
  }
  function renderNav(page, modes) {
    const modeRow = add(page, el("div", null, "partner-toolbar"));
    const shell = add(page, el("div", null, "partner-shell"));
    const nav = add(shell, el("nav", null, "partner-nav"));
    nav.setAttribute("aria-label", "Navigation de l’espace partenaires");
    const content = add(shell, el("main", null, "partner-content"));
    if (modes.seller && modes.partner) {
      const switcher = add(modeRow, el("div", null, "partner-mode-switch"));
      [["seller", "Espace propriétaire"], ["partner", "Espace partenaire"]].forEach(([key, label]) => {
        const b = button(label, S.mode === key ? "is-selected" : "", () => {
          S.mode = key; window.VAlexPartnerMode = key; S.tab = "overview"; renderCurrent();
        });
        add(switcher, b);
      });
    } else {
      add(modeRow, el("span", S.mode === "seller" ? "Gestion de vos partenariats" : "Suivi de vos collaborations", "partner-mode-label"));
    }
    const tabs = tabsFor(S.mode);
    tabs.forEach(([key, label]) => {
      const b = button(label, "partner-nav__item" + (S.tab === key ? " is-active" : ""), () => {
        S.tab = key; S.expanded = null; renderCurrent();
      });
      b.setAttribute("aria-current", S.tab === key ? "page" : "false");
      add(nav, b);
    });
    return { nav, content };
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
      feedback.textContent = "E-mail confirmé par le service d’envoi. Invitation envoyée à " + normalized + " · expiration " + date(invitation.expires_at) + ".";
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
      if (ok) { email.value = ""; await refreshData(); }
    });
    form.addEventListener("submit", e => e.preventDefault());
  }
  function agreementCard(host, agreement, shopName, ownerMode, partnerLabel) {
    const box = add(host, el("article", null, "partner-record"));
    const top = add(box, el("div", null, "partner-record__top"));
    const identity = add(top, el("div", null, "partner-record__identity"));
    add(identity, el("h3", shopName || "Boutique VAlex"));
    const rate = (Number(agreement.commission_rate_bps || 0) / 100).toLocaleString("fr-FR") + " %";
    add(identity, el("p", (ownerMode ? "Partenariat vendeur" : "Votre partenariat") + " · " + rate + " · " + Number(agreement.term_days || 365) + " jours"));
    if (ownerMode && partnerLabel) add(identity, el("p", "Partenaire : " + partnerLabel));
    const effectiveStatus = agreement.status === "active" && agreement.ends_at && new Date(agreement.ends_at).getTime() <= Date.now() ? "expired" : agreement.status;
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
    if (ownerMode && agreement.status === "active") {
      const actions = add(box, el("div", null, "partner-record__actions"));
      add(actions, button(S.expanded === agreement.id ? "Fermer les réglages" : "Gérer les autorisations", "btn--primary", () => {
        S.expanded = S.expanded === agreement.id ? null : agreement.id; renderCurrent();
      }));
      add(actions, button("Révoquer l’accès", "btn--danger", () => revokeAgreement(agreement.id)));
      if (S.expanded === agreement.id) permissionEditor(box, agreement);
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
    const intro = card(host, seller ? "Votre activité partenaire" : "Votre activité de partenaire", "Chiffres calculés à partir des contrats et du registre VAlex.");
    statGrid(intro, seller ? [
      ["Partenariats actifs", Number(a.active_seller || 0), "Contrats en cours"],
      ["Invitations en attente", Number(inv.pending || 0), "À confirmer par les destinataires"],
      ["Commissions à suivre", money(c.seller_partner_pending_cents), "Coût partenaire en attente"],
      ["Boutiques gérées", d.shops.length, "Boutiques dont vous êtes propriétaire"]
    ] : [
      ["Boutiques partenaires", Number(a.active_partner || 0), "Contrats actifs"],
      ["Commandes attribuées", Number(c.partner_orders || 0), "Selon le registre VAlex"],
      ["Commissions en attente", money(c.partner_pending_cents), "Non encore créditées"],
      ["Commissions créditées", money(c.partner_credited_cents), "Écritures enregistrées dans VAlex"]
    ]);
    if (Number(a.expiring_30_days || 0) > 0) status(host, Number(a.expiring_30_days) + " partenariat(s) arrivent à échéance dans les 30 prochains jours. Consultez les contrats pour anticiper la suite.", "warning");
    if (!seller && Number(c.partner_refund_debt_cents || 0) > 0) status(host, "Ajustement de remboursement enregistré : " + money(c.partner_refund_debt_cents) + ". Il sera traité par le registre de commissions VAlex.", "warning");
    if (seller && Number(inv.pending || 0) > 0) status(host, Number(inv.pending) + " invitation(s) attendent encore une réponse. Vous pouvez consulter leur statut ou les renvoyer.", "info");
    if (seller) {
      const recent = card(host, "Collaborations récentes", "Vue rapide des contrats liés à vos boutiques.");
      const own = d.agreements.filter(x => x.seller_id === S.user.id).slice(0, 4);
      if (!own.length) empty(recent, "Aucun partenariat accepté", "Envoyez une invitation pour commencer une collaboration.");
      own.forEach(x => { const invitation = d.invitations.find(i => i.id === x.invitation_id); agreementCard(recent, x, d.shopNames[x.shop_id], true, invitation && invitation.invited_email); });
      add(recent, button("Voir toutes les collaborations", "btn--quiet", () => { S.tab = "collaborations"; renderCurrent(); }));
    } else {
      const recent = card(host, "Boutiques associées", "Les boutiques visibles sont celles publiées et actives.");
      const active = d.agreements.filter(x => x.partner_id === S.user.id && x.status === "active");
      const visible = d.partnerShops.filter(x => x.status === "approved" && x.is_active !== false);
      if (!visible.length) empty(recent, "Aucune vitrine active", active.length ? "Votre contrat existe, mais la boutique n’est pas actuellement visible au public." : "Vous n’avez pas encore de collaboration active.");
      visible.slice(0, 3).forEach(s => shopCard(recent, s, false));
      add(recent, button("Voir mes boutiques", "btn--quiet", () => { S.tab = "shops"; renderCurrent(); }));
    }
    const quick = card(host, "Repères importants", "Les règles financières et les limites d’accès sont appliquées côté serveur.");
    add(quick, el("p", "Commission contractuelle : 5 % · durée initiale : 365 jours · autorisations désactivées à l’acceptation jusqu’à validation du propriétaire.", "partner-muted"));
    add(quick, el("p", "La commission partenaire et les frais de plateforme VAlex de 0,50 % sont deux éléments distincts.", "partner-muted"));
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
  function renderInvitations(host, client, d) {
    invitationComposer(host, client, d.shops);
    const body = card(host, "Invitations envoyées", "Historique des invitations créées par vos boutiques.");
    const rows = d.invitations;
    if (!rows.length) empty(body, "Aucune invitation", "Les invitations envoyées apparaîtront ici.");
    rows.forEach(inv => {
      const row = add(body, el("article", null, "partner-invite"));
      const info = add(row, el("div", null, "partner-invite__info"));
      add(info, el("strong", inv.invited_email));
      add(info, el("p", (d.shopNames[inv.shop_id] || "Boutique") + " · créée le " + date(inv.created_at) + " · expire le " + date(inv.expires_at)));
      add(row, pill(statusText(inv.status), statusClass(inv.status)));
      if (inv.status === "pending" && new Date(inv.expires_at) > new Date()) {
        const actions = add(row, el("div", null, "partner-invite__actions"));
        add(actions, button("Renvoyer l’e-mail", "btn--quiet", async () => {
          const ok = window.confirm("Créer un nouveau lien et renvoyer l’invitation à " + inv.invited_email + " ? L’ancien lien en attente sera invalidé.");
          if (!ok) return;
          const feedback = el("p", "", "partner-form-feedback");
          add(info, feedback);
          const fake = button("Envoi…", "btn--primary"); fake.disabled = true;
          const sent = await createAndSendInvitation(client, inv.shop_id, inv.invited_email, feedback, fake);
          if (sent) await refreshData();
        }));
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
    else add(body, el("p", "Les montants affichés sont des commissions partenaires, distinctes des frais de plateforme VAlex de 0,50 %.", "partner-muted"));
  }
  function renderMessages(host) {
    const body = card(host, "Messagerie VAlex", "La messagerie existante est réutilisée : aucun second système de conversations ni copie des messages n’est créé dans l’espace partenaires.");
    add(body, el("p", "Ouvrez vos conversations VAlex pour échanger avec le propriétaire ou le partenaire. Les accès restent soumis aux règles de la messagerie principale.", "partner-muted"));
    add(body, link("Ouvrir la messagerie VAlex", "#/messages", "btn--primary"));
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
      .select("id,title,status,base_price_cents,created_at,product_variants(stock)")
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
    statGrid(terms, [["Commission partenaire", "5 %"], ["Durée initiale", "365 jours"], ["Frais de plateforme", "0,50 %", "Distincts de la commission partenaire"]]);
    add(terms, el("p", "Les commissions sont calculées, ajustées après remboursements et créditées par le serveur. L’interface ne calcule ni ne modifie les montants comptables.", "partner-muted"));
  }
  async function refreshData() {
    if (!S.user) return;
    const client = DB();
    S.data = await loadData(client, S.user.id);
    renderCurrent();
  }
  async function renderDashboard(forcedMode) {
    const client = DB();
    if (!client) {
      const page = pageFrame("Espace partenaires", "Gestion sécurisée de vos collaborations VAlex.");
      if (page) status(page, "Connexion VAlex indisponible. Rechargez la page et réessayez.", "error");
      return;
    }
    const page = pageFrame("Espace partenaires", "Un espace distinct pour gérer vos collaborations, boutiques et commissions.");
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
      if (!modes.seller && !modes.partner) {
        S.mode = S.data.shops.length ? "seller" : "partner";
      } else if (forcedMode && modes[forcedMode]) {
        S.mode = forcedMode;
      } else if (window.VAlexPartnerMode && modes[window.VAlexPartnerMode]) {
        S.mode = window.VAlexPartnerMode;
      } else if (modes.seller) S.mode = "seller";
      else S.mode = "partner";
      renderCurrent = () => {
        const frame = ROOT();
        if (!frame || !S.data || !S.user) return;
        const pageNode = $(".partner-page", frame);
        if (!pageNode) return;
        const existingShell = $(".partner-shell", pageNode);
        if (existingShell) existingShell.remove();
        const existingToolbar = $(".partner-toolbar", pageNode);
        if (existingToolbar) existingToolbar.remove();
        const layout = renderNav(pageNode, modes);
        const heading = add(layout.content, el("div", null, "partner-view-heading"));
        const labels = {
          overview: ["Vue d’ensemble", "Un aperçu fiable de votre activité."],
          collaborations: ["Collaborations", "Contrats et autorisations liés à vos boutiques."],
          shops: [S.mode === "seller" ? "Vos boutiques" : "Mes boutiques partenaires", "État de publication et accès aux vitrines."],
          invitations: ["Invitations", "Envoyez, suivez et gérez les invitations partenaires."],
          contracts: ["Mes contrats", "Consultez vos engagements et autorisations."],
          catalogue: ["Catalogue", "Consultez ou gérez les produits selon les droits du propriétaire."],
          orders: ["Commandes", "Consultez uniquement les informations explicitement autorisées."],
          content: ["Contenu boutique", "Modifiez les informations publiques si ce droit vous a été accordé."],
          messages: ["Messages", "Accédez à la messagerie VAlex existante."],
          commissions: ["Commissions", "Suivi des montants inscrits au registre VAlex."],
          rules: ["Règles & accès", "Périmètre des droits, limites et conditions."]
        };
        add(heading, el("h2", labels[S.tab]?.[0] || "Espace partenaires"));
        add(heading, el("p", labels[S.tab]?.[1] || ""));
        const view = add(layout.content, el("div", null, "partner-view"));
        if (S.tab === "overview") renderOverview(view, S.data);
        else if (S.tab === "collaborations" && S.mode === "seller") renderCollaborations(view, S.data);
        else if (S.tab === "shops") renderShops(view, S.data);
        else if (S.tab === "invitations" && S.mode === "seller") renderInvitations(view, client, S.data);
        else if (S.tab === "contracts" && S.mode === "partner") renderContracts(view, S.data);
        else if (S.tab === "catalogue" && S.mode === "partner") renderCatalogue(view, client, S.data).catch(e => status(view, "Catalogue indisponible : " + safeError(e), "error"));
        else if (S.tab === "orders" && S.mode === "partner") renderOrders(view, client, S.data).catch(e => status(view, "Commandes indisponibles : " + safeError(e), "error"));
        else if (S.tab === "content" && S.mode === "partner") renderContent(view, client, S.data).catch(e => status(view, "Contenu boutique indisponible : " + safeError(e), "error"));
        else if (S.tab === "messages") renderMessages(view);
        else if (S.tab === "commissions") renderCommissions(view, client).catch(e => status(view, "Impossible de charger les commissions : " + safeError(e), "error"));
        else if (S.tab === "rules") renderRules(view);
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
    const page = pageFrame("Invitation partenaire", "Examinez les conditions avant de confirmer votre collaboration.");
    if (!page) return;
    const token = new URLSearchParams(String(location.hash).split("?")[1] || "").get("token") || "";
    const client = DB();
    if (!token || !/^[0-9a-f]{64}$/i.test(token)) { status(page, "Lien d’invitation invalide ou incomplet.", "error"); return; }
    const body = card(page, "Conditions du partenariat", "Invitation personnelle, à usage unique et valable 72 heures.");
    statGrid(body, [["Commission", "5 %"], ["Durée initiale", "365 jours"], ["Permissions au départ", "Aucune"], ["Versement", "Portefeuille VAlex"]]);
    add(body, el("p", "Après acceptation, le propriétaire choisit séparément les autorisations. Les paiements, retraits, soldes vendeur et coordonnées bancaires restent exclus.", "partner-muted"));
    if (!client) { status(body, "Connexion VAlex indisponible. Réessayez plus tard.", "error"); return; }
    let user = null;
    try { user = await currentUser(client); } catch (_) {}
    if (!user) {
      status(body, "Connectez-vous avec l’adresse e-mail confirmée qui a reçu cette invitation, puis rouvrez le lien.", "warning");
      add(body, link("Se connecter à VAlex", "#/compte", "btn--primary"));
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
        if (yes) { S.mode = "partner"; window.VAlexPartnerMode = "partner"; location.hash = PARTNER_ROUTE; }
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
    if (hash.startsWith(PARTNER_ROUTE)) renderDashboard();
    else if (hash.startsWith(INVITE_ROUTE)) invitationPage();
  }
  window.VAlexPartnerDashboard = { render: renderDashboard, refresh: refreshData };
  window.addEventListener("hashchange", route);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", route, { once: true });
  else route();
})();