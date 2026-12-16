// VAlex — menus du compte, programme Influenceur / Ambassadeur et zones de livraison.
// Les lectures/écritures du programme passent uniquement par les RPC réels de Supabase.

const rootView = () => document.getElementById("view");
const db = () => window.sb || null;
const ambassadorRoute = () => String(location.hash || "").startsWith("#/programme-ambassadeur");

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function add(parent, child) { parent.appendChild(child); return child; }
function message(parent, text, kind) {
  return add(parent, make("div", text, "valex-status " + (kind || "info")));
}
function card(parent, title, description) {
  const section = add(parent, make("section", null, "card enter"));
  add(section, make("div", title, "card__h"));
  const body = add(section, make("div", null, "card__b"));
  if (description) add(body, make("p", description, "t-small"));
  return { section, body };
}
function field(parent, labelText, id, type, value, placeholder) {
  const wrap = add(parent, make("div", null, "valex-field field"));
  const label = add(wrap, make("label", labelText));
  label.htmlFor = id;
  const input = add(wrap, make(type === "textarea" ? "textarea" : "input"));
  input.id = id;
  if (type !== "textarea") input.type = type || "text";
  input.value = value == null ? "" : String(value);
  if (placeholder) input.placeholder = placeholder;
  return input;
}
function routeLink(href, title, subtitle, glyph) {
  const link = make("a", null, "lrow");
  link.href = href;
  add(link, make("span", glyph || "›", "valex-program-icon"));
  const text = add(link, make("span", null));
  add(text, make("strong", title));
  if (subtitle) add(text, make("em", subtitle));
  add(link, make("span", "›"));
  return link;
}
function enhanceAccount() {
  const host = rootView();
  if (!host || !host.querySelector(".me")) return;
  host.querySelectorAll("#valex-programs").forEach(node => node.remove());
  const menu = host.querySelector(".lcard");
  if (!menu) return;
  [...host.querySelectorAll(".lcard a, .lcard button")].forEach(item => {
    const href = item.getAttribute("href") || "";
    const label = item.textContent || "";
    if (/^#\/pro(?:[/?]|$)/i.test(href) || /VAlex\s+Pro\s+(acheteur|vendeur)/i.test(label)) item.remove();
    if (href === "#/portefeuille" || /^#\/portefeuille(?:[/?]|$)/i.test(href) || /^Mon portefeuille(?:\s|$)/i.test(label)) item.remove();
    if (item.id === "valex-ambassador-link" || item.id === "valex-owner-partnerships-link" ||
        /^#\/(?:programme-ambassadeur|espace-partenaires)(?:[/?]|$)/.test(href)) item.remove();
  });
  const roleLabel = host.querySelector(".t-sub")?.textContent || "";
  const sellerRole = /Compte vendeur/i.test(roleLabel);
  const buyerRole = /Compte acheteur/i.test(roleLabel);
  const partnerHref = sellerRole ? "#/espace-partenaires/gestion" : "#/espace-partenaires";
  const ambassadorLink = routeLink("#/programme-ambassadeur", "Programme Ambassadeur",
    "Candidature, invitations et accès aux boutiques", "★");
  ambassadorLink.id = "valex-ambassador-link";
  const partnerLink = routeLink(partnerHref, "Partenariats & influence",
    "Invitations, négociations et commissions", "◆");
  partnerLink.id = "valex-partner-dashboard-link";
  const messages = menu.querySelector("a[href='#/messages']");
  if (messages) {
    messages.after(ambassadorLink);
    ambassadorLink.after(partnerLink);
  } else {
    menu.appendChild(ambassadorLink);
    menu.appendChild(partnerLink);
  }
  const securityHref = "#/securite-compte";
  if (!menu.querySelector('a[href="' + securityHref + '"]')) {
    const securityLink = routeLink(securityHref, "Sécurité du compte", "Mot de passe et accès", "◈");
    securityLink.id = "valex-account-security-link";
    partnerLink.after(securityLink);
  }
  const buyerProId = "valex-pro-buyer-link";
  const buyerProExisting = menu.querySelector("#" + buyerProId);
  if (buyerRole && !buyerProExisting) {
    const proLink = routeLink("#/abonnement", "VAlex Pro", "Pro acheteur et Pro vendeur", "♛");
    proLink.id = buyerProId;
    const assistantLink = [...menu.querySelectorAll("a")].find(item =>
      (item.getAttribute("href") || "") === "#/assistant" || /Assistant d'achat/i.test(item.textContent || "")
    );
    if (assistantLink) assistantLink.after(proLink);
    else menu.appendChild(proLink);
  } else if (!buyerRole && buyerProExisting) {
    buyerProExisting.remove();
  }
}

function backHeader(title) {
  const bar = document.getElementById("topbar");
  if (!bar) return;
  bar.replaceChildren();
  const back = make("button", "←", "iconbtn");
  back.type = "button";
  back.setAttribute("aria-label", "Retour");
  back.addEventListener("click", () => {
    if (history.length > 1) history.back();
    else location.hash = "#/compte";
  });
  add(bar, back);
  add(bar, make("strong", title));
  add(bar, make("span", null, "topbar__sp"));
}
function setCompteActive() {
  document.querySelectorAll("#tabbar a").forEach((link) => {
    link.classList.toggle("on", link.getAttribute("href") === "#/compte");
  });
}
function parseList(value, limit) {
  return String(value || "").split(",").map((item) => item.trim()).filter(Boolean).slice(0, limit);
}
function humanError(error) {
  const raw = String(error && error.message || "Erreur serveur.");
  if (/permission|denied|refusé|refuse/i.test(raw)) return "Cette action n'est pas autorisée pour ce compte.";
  if (/already|déjà|deja|soumise|submitted/i.test(raw)) return "Cette candidature est déjà envoyée ou verrouillée.";
  return raw;
}
function formatGds(cents) {
  return (Number(cents || 0) / 100).toLocaleString("fr-HT", { maximumFractionDigits: 2 }) + " GDS";
}
async function getCurrentUser(client) {
  const result = await client.auth.getUser();
  if (result.error) throw result.error;
  return result.data && result.data.user ? result.data.user : null;
}

function appStatusLabel(status) {
  return ({
    pending: "En attente d’examen",
    approved: "Approuvée",
    rejected: "À corriger",
    suspended: "Suspendue"
  })[status] || "Brouillon";
}
function ambassadorEmailStatus(status) {
  return ({
    not_sent: "Envoi non confirmé",
    accepted_by_provider: "Demande d’envoi acceptée",
    failed: "Échec de l’envoi"
  })[status] || "Statut d’envoi indisponible";
}
function addProfileLink(parent, profileUrl, label) {
  const url = String(profileUrl || "");
  if (!/^https:\/\/(www\.)?tiktok\.com\/@[A-Za-z0-9._]+\/?$/i.test(url)) {
    add(parent, make("span", label || "Profil TikTok", "t-small"));
    return;
  }
  const link = make("a", label || url, "t-small");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  add(parent, link);
}
async function renderAmbassadorSection(page, client, user, application) {
  const section = card(
    page,
    "Programme Ambassadeur",
    "La candidature Ambassadeur est séparée de la candidature Influenceur. Après approbation, vous pourrez inviter une boutique avec son adresse e-mail. Le propriétaire garde le contrôle et décide lui-même des accès."
  );
  if (!application || application.status === "rejected") {
    const form = add(section.body, make("form", null, "stack"));
    const oldHandle = application?.tiktok_handle || "";
    const oldUrl = application?.profile_url || "";
    const handle = field(form, "Identifiant TikTok", "ambassador-tiktok-handle", "text", oldHandle, "@votrecompte");
    const url = field(form, "Lien de votre profil TikTok", "ambassador-tiktok-url", "url", oldUrl, "https://www.tiktok.com/@votrecompte");
    add(form, make("p", "Utilisez le lien public exact de votre compte TikTok. Une candidature envoyée passe en vérification; elle n’active aucun accès automatiquement.", "t-small"));
    if (application?.review_note) {
      message(form, "Note de VAlex : " + application.review_note, "warning");
    }
    const status = add(form, make("p", "", "t-small"));
    const submit = add(form, make("button", application ? "Renvoyer ma candidature" : "Envoyer ma candidature", "btn btn--pri"));
    submit.type = "submit";
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      status.textContent = "Envoi sécurisé de la candidature…";
      try {
        const { error } = await client.rpc("influencer_ambassador_apply", {
          p_tiktok_handle: handle.value.trim().replace(/^@/, ""),
          p_profile_url: url.value.trim()
        });
        if (error) throw error;
        status.textContent = "Candidature envoyée. Elle attend la décision de l’équipe VAlex.";
        await showAmbassador();
      } catch (error) {
        status.textContent = "Impossible d’envoyer la candidature : " + humanError(error);
        submit.disabled = false;
      }
    });
    return;
  }

  const stateCard = add(section.body, make("div", null, "stack"));
  add(stateCard, make("span", appStatusLabel(application.status), "badge"));
  add(stateCard, make("p", "Profil TikTok : " + application.tiktok_handle, "t-small"));
  addProfileLink(stateCard, application.profile_url, "Ouvrir le profil TikTok");
  if (application.review_note) add(stateCard, make("p", "Note de VAlex : " + application.review_note, "t-small"));

  if (application.status === "pending") {
    message(stateCard, "Votre candidature est en cours d’examen. Les invitations de boutiques seront disponibles après approbation.", "info");
    return;
  }
  if (application.status === "suspended") {
    message(stateCard, "Les actions du programme sont suspendues. Contactez VAlex pour obtenir des précisions.", "warning");
    return;
  }
  if (application.status !== "approved") return;

  const [summaryResult, codeResult, shopsResult, invitationsResult] = await Promise.all([
    client.rpc("influencer_dashboard_summary"),
    client.rpc("influencer_my_referral_code"),
    client.rpc("influencer_my_shops"),
    client.from("influencer_shop_invitations")
      .select("id,email_normalized,status,expires_at,shop_id,email_status,email_sent_at,email_error,created_at")
      .eq("influencer_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30)
  ]);
  for (const result of [summaryResult, codeResult, shopsResult, invitationsResult]) {
    if (result.error) throw result.error;
  }
  const summary = summaryResult.data || {};
  const stats = [
    ["Boutiques autorisées", summary.seller_shops_authorized || 0],
    ["Commandes attribuées", summary.attributed_orders || 0],
    ["Commissions en attente", formatGds(summary.commission_pending_cents)],
    ["Commissions disponibles", formatGds(summary.commission_available_cents)],
    ["Clients parrainés", summary.client_referrals || 0]
  ];
  const grid = add(section.body, make("div", null, "valex-statgrid"));
  stats.forEach(([label, value]) => {
    const item = add(grid, make("div", null, "valex-stat"));
    add(item, make("b", String(value)));
    add(item, make("span", label));
  });

  if (codeResult.data) {
    const codeCard = card(section.body, "Votre code ambassadeur", "Vous pouvez également partager votre code de parrainage client.");
    const code = add(codeCard.body, make("code", String(codeResult.data)));
    code.style.fontSize = "21px";
    code.style.fontWeight = "800";
    const copy = add(codeCard.body, make("button", "Copier le code", "btn btn--sm"));
    copy.type = "button";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(String(codeResult.data));
        copy.textContent = "Code copié";
      } catch (_) {
        copy.textContent = String(codeResult.data);
      }
    });
  }

  const inviteCard = card(
    section.body,
    "Inviter une boutique par e-mail",
    "Saisissez l’adresse que le propriétaire de la boutique vous a communiquée. VAlex envoie une invitation personnelle valable 7 jours. L’envoi accepté par le service ne garantit pas la réception dans la boîte du destinataire."
  );
  const inviteForm = add(inviteCard.body, make("form", null, "stack"));
  const email = field(inviteForm, "Adresse e-mail du propriétaire", "ambassador-shop-email", "email", "", "proprietaire@exemple.com");
  email.required = true;
  email.maxLength = 254;
  email.autocomplete = "email";
  const inviteStatus = add(inviteForm, make("p", "", "t-small"));
  const send = add(inviteForm, make("button", "Envoyer l’invitation VAlex", "btn btn--pri"));
  send.type = "submit";
  inviteForm.addEventListener("submit", async event => {
    event.preventDefault();
    const target = email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) || target.length > 254) {
      inviteStatus.textContent = "Vérifiez l’adresse e-mail.";
      return;
    }
    send.disabled = true;
    inviteStatus.textContent = "Création et envoi de l’invitation…";
    try {
      const response = await client.functions.invoke("valex-influencer-mailer", {
        body: { action: "invite_seller", email: target }
      });
      if (response.error) throw response.error;
      if (!response.data || response.data.ok !== true || !response.data.invitation_id) {
        throw new Error(response.data?.error || "Le serveur n’a pas confirmé l’invitation.");
      }
      inviteStatus.textContent = "Invitation créée. Le service a accepté la demande d’envoi à " + target + ". Le propriétaire doit encore accepter l’invitation.";
      email.value = "";
      await showAmbassador();
    } catch (error) {
      inviteStatus.textContent = "Envoi impossible : " + humanError(error);
      send.disabled = false;
    }
  });

  const invitationCard = card(section.body, "Suivi des invitations envoyées", "L’association d’une boutique et l’autorisation de gestion sont deux étapes distinctes.");
  const invitations = invitationsResult.data || [];
  if (!invitations.length) {
    add(invitationCard.body, make("p", "Aucune invitation envoyée pour le moment.", "t-small"));
  }
  invitations.forEach(invitation => {
    const item = add(invitationCard.body, make("article", null, "card"));
    const body = add(item, make("div", null, "card__b"));
    add(body, make("strong", invitation.email_normalized));
    const state = ({
      pending: "Invitation envoyée · réponse attendue",
      accepted: "Invitation acceptée · boutique à associer",
      shop_created: "Boutique associée · demande d’accès à faire",
      authorized: "Accès accordé par le propriétaire",
      declined: "Invitation refusée",
      expired: "Invitation expirée",
      cancelled: "Invitation annulée"
    })[invitation.status] || String(invitation.status || "État indisponible");
    add(body, make("p", state, "t-small"));
    add(body, make("p", "E-mail : " + ambassadorEmailStatus(invitation.email_status) +
      (invitation.email_sent_at ? " · accepté le " + new Date(invitation.email_sent_at).toLocaleString("fr-FR") : ""), "t-small"));
    add(body, make("p", "Expiration : " + new Date(invitation.expires_at).toLocaleString("fr-FR"), "t-small"));
    if (invitation.email_error) add(body, make("p", "L’envoi a rencontré un problème. Vous pouvez créer une nouvelle invitation après avoir vérifié l’adresse.", "t-small"));
    if (invitation.status === "shop_created" && invitation.shop_id) {
      const accessForm = add(body, make("div", null, "stack"));
      const levelLabel = add(accessForm, make("label", "Niveau d’accès demandé", "field"));
      const level = add(levelLabel, make("select"));
      [
        ["publisher","Publication de produits"],
        ["manager","Gestion de la boutique"],
        ["extended","Gestion étendue"]
      ].forEach(([value,label]) => {
        const option = add(level, make("option", label));
        option.value = value;
      });
      const permissions = [
        ["products.read","Voir les produits"],
        ["products.create","Créer des produits"],
        ["products.update","Modifier les produits"],
        ["products.delete","Supprimer des produits"],
        ["media.manage","Gérer les photos produits"],
        ["metrics.views","Voir les statistiques"],
        ["orders.read","Voir les commandes sans montants"],
        ["orders.customer_name","Voir le nom du client"],
        ["shop.content.update","Modifier le contenu public"]
      ];
      const permissionBox = add(accessForm, make("div", null, "stack"));
      const checks = {};
      permissions.forEach(([key,label]) => {
        const row = add(permissionBox, make("label", null, "check"));
        const input = add(row, make("input"));
        input.type = "checkbox";
        input.value = key;
        input.checked = ["products.read","products.create","products.update","media.manage","metrics.views"].includes(key);
        checks[key] = input;
        add(row, make("span", label));
      });
      const accessStatus = add(accessForm, make("p", "", "t-small"));
      const request = add(accessForm, make("button", "Demander ces autorisations", "btn btn--pri"));
      request.type = "button";
      request.addEventListener("click", async () => {
        const chosen = permissions.filter(([key]) => checks[key].checked).map(([key]) => key);
        if (!chosen.includes("products.read")) {
          accessStatus.textContent = "La consultation des produits est nécessaire.";
          return;
        }
        if (level.value === "publisher" && chosen.some(x => ["orders.read","shop.content.update"].includes(x))) {
          accessStatus.textContent = "Le niveau Publication ne permet pas ces deux autorisations.";
          return;
        }
        if (level.value === "manager" && chosen.includes("shop.content.update")) {
          accessStatus.textContent = "Le niveau Gestion ne permet pas de modifier le contenu public.";
          return;
        }
        request.disabled = true;
        accessStatus.textContent = "Envoi de la demande au propriétaire…";
        try {
          const response = await client.functions.invoke("valex-influencer-mailer", {
            body: {
              action: "request_access",
              invitation_id: invitation.id,
              shop_id: invitation.shop_id,
              access_level: level.value,
              permissions: chosen
            }
          });
          if (response.error) throw response.error;
          if (!response.data || response.data.ok !== true || !response.data.request_id) {
            throw new Error(response.data?.error || "Le serveur n’a pas confirmé la demande.");
          }
          accessStatus.textContent = "Demande envoyée. Aucun accès n’est actif avant la décision du propriétaire.";
          await showAmbassador();
        } catch (error) {
          accessStatus.textContent = "Demande impossible : " + humanError(error);
          request.disabled = false;
        }
      });
    }
  });

  const shopsCard = card(section.body, "Boutiques accompagnées", "Liste des boutiques pour lesquelles le propriétaire a réellement accordé un accès.");
  const shops = shopsResult.data || [];
  if (!shops.length) add(shopsCard.body, make("p", "Aucune boutique autorisée pour le moment.", "t-small"));
  shops.forEach(shop => {
    const item = add(shopsCard.body, make("div", null, "lrow"));
    const text = add(item, make("span", null));
    add(text, make("strong", shop.shop_name || "Boutique VAlex"));
    add(text, make("em", "Accès : " + String(shop.access_level || "inconnu") +
      " · Commission : " + (Number(shop.commission_rate_bps || 0) / 100).toLocaleString("fr-FR") + "%" +
      (shop.commission_ends_at ? " · Fin : " + new Date(shop.commission_ends_at).toLocaleDateString("fr-FR") : "")));
  });
}
async function renderSellerAmbassadorControls(page, client, user) {
  const shopsResult = await client.from("shops")
    .select("id,name")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (shopsResult.error) throw shopsResult.error;
  const shops = shopsResult.data || [];
  if (!shops.length) return;

  const pendingResult = await client.rpc("influencer_seller_pending_requests");
  if (pendingResult.error) throw pendingResult.error;
  const pending = pendingResult.data || [];
  const cardRequests = card(
    page,
    "Demandes reçues pour mes boutiques",
    "Vous pouvez réduire les droits demandés ou refuser. Aucun accès n’est activé avant votre décision."
  );
  if (!pending.length) add(cardRequests.body, make("p", "Aucune demande en attente.", "t-small"));

  pending.forEach(request => {
    const item = add(cardRequests.body, make("article", null, "card"));
    const body = add(item, make("div", null, "card__b"));
    add(body, make("strong", request.influencer_public_name || "Partenaire VAlex"));
    add(body, make("p", "Boutique : " + (request.shop_name || "Boutique VAlex"), "t-small"));
    if (request.influencer_bio) add(body, make("p", request.influencer_bio, "t-small"));
    (request.social_accounts || []).forEach(profile => {
      addProfileLink(body, profile.profile_url, String(profile.platform || "Réseau") + " · " + String(profile.handle || ""));
    });
    const levelLabel = add(body, make("label", "Niveau d’accès accordé", "field"));
    const level = add(levelLabel, make("select"));
    [
      ["publisher","Publication de produits"],
      ["manager","Gestion de la boutique"],
      ["extended","Gestion étendue"]
    ].forEach(([value,label]) => {
      const option = add(level, make("option", label));
      option.value = value;
    });
    level.value = request.requested_access_level || "publisher";
    const permissions = [
      ["products.read","Voir les produits"],
      ["products.create","Créer des produits"],
      ["products.update","Modifier des produits"],
      ["products.delete","Supprimer des produits"],
      ["media.manage","Gérer les photos"],
      ["metrics.views","Voir les statistiques"],
      ["orders.read","Voir les commandes sans montants"],
      ["orders.customer_name","Voir le nom du client"],
      ["shop.content.update","Modifier le contenu public"]
    ];
    const permissionBox = add(body, make("div", null, "stack"));
    const checks = {};
    permissions.forEach(([key,label]) => {
      const row = add(permissionBox, make("label", null, "check"));
      const input = add(row, make("input"));
      input.type = "checkbox";
      input.value = key;
      input.checked = (request.requested_permissions || []).includes(key);
      input.disabled = !(request.requested_permissions || []).includes(key);
      checks[key] = input;
      add(row, make("span", label));
    });
    const note = field(body, "Note facultative", "ambassador-decision-note-" + request.request_id, "text", "", "Précision pour le partenaire");
    const feedback = add(body, make("p", "", "t-small"));
    const actions = add(body, make("div", null, "valex-actions"));
    const approve = add(actions, make("button", "Accorder les droits cochés", "btn btn--pri"));
    const reject = add(actions, make("button", "Refuser", "btn btn--danger"));
    async function decide(approved) {
      const chosen = approved
        ? permissions.filter(([key]) => checks[key].checked).map(([key]) => key)
        : [];
      if (approved && !chosen.includes("products.read")) {
        feedback.textContent = "La consultation des produits est nécessaire.";
        return;
      }
      if (approved && level.value === "publisher" && chosen.some(x => ["orders.read","shop.content.update"].includes(x))) {
        feedback.textContent = "Le niveau Publication ne permet pas ces deux autorisations.";
        return;
      }
      if (approved && level.value === "manager" && chosen.includes("shop.content.update")) {
        feedback.textContent = "Le niveau Gestion ne permet pas de modifier le contenu public.";
        return;
      }
      approve.disabled = true;
      reject.disabled = true;
      feedback.textContent = "Enregistrement de votre décision…";
      try {
        const { error } = await client.rpc("influencer_shop_access_decide", {
          p_request_id: request.request_id,
          p_approve: approved,
          p_access_level: level.value,
          p_permissions: chosen,
          p_note: note.value.trim() || null
        });
        if (error) throw error;
        let notificationNote = "";
        try {
          const sent = await client.functions.invoke("valex-influencer-mailer", {
            body: { action: "access_decision_notice", request_id: request.request_id }
          });
          if (sent.error) throw sent.error;
        } catch (_) {
          notificationNote = " La décision est enregistrée, mais l’e-mail de notification n’a pas été confirmé.";
        }
        message(body, (approved ? "Accès accordé." : "Demande refusée.") + notificationNote, "success");
        await showAmbassador();
      } catch (error) {
        feedback.textContent = "Décision impossible : " + humanError(error);
        approve.disabled = false;
        reject.disabled = false;
      }
    }
    approve.type = "button";
    reject.type = "button";
    approve.addEventListener("click", () => decide(true));
    reject.addEventListener("click", () => decide(false));
  });

  for (const shop of shops) {
    const accessResult = await client.rpc("influencer_seller_access_list", { p_shop_id: shop.id });
    if (accessResult.error) throw accessResult.error;
    const accessCard = card(page, "Accès de " + (shop.name || "ma boutique"), "Les accès peuvent être révoqués à tout moment. Les attributions comptables déjà enregistrées restent traitées séparément.");
    const rows = accessResult.data || [];
    if (!rows.length) {
      add(accessCard.body, make("p", "Aucun accès délégué pour cette boutique.", "t-small"));
      continue;
    }
    rows.forEach(access => {
      const item = add(accessCard.body, make("article", null, "card"));
      const body = add(item, make("div", null, "card__b"));
      add(body, make("strong", access.influencer_public_name || "Partenaire VAlex"));
      add(body, make("p", "Niveau : " + access.access_level + " · État : " + access.access_status, "t-small"));
      add(body, make("p", (access.permissions || []).join(" · ") || "Aucun droit", "t-small"));
      if (access.commission_rate_bps != null) {
        add(body, make("p", "Commission : " + (Number(access.commission_rate_bps) / 100).toLocaleString("fr-FR") + "%" +
          (access.commission_ends_at ? " · Fin : " + new Date(access.commission_ends_at).toLocaleDateString("fr-FR") : ""), "t-small"));
      }
      if (access.access_status === "active") {
        const revoke = add(body, make("button", "Révoquer cet accès", "btn btn--danger"));
        revoke.type = "button";
        revoke.addEventListener("click", async () => {
          if (!window.confirm("Révoquer immédiatement les accès de ce partenaire ?")) return;
          revoke.disabled = true;
          try {
            const { error } = await client.rpc("influencer_shop_access_revoke", {
              p_access_id: access.access_id,
              p_note: "Révoqué par le propriétaire"
            });
            if (error) throw error;
            await showAmbassador();
          } catch (error) {
            message(body, "Révocation impossible : " + humanError(error), "error");
            revoke.disabled = false;
          }
        });
      }
    });
  }
}


function sellerInvitationRoute() {
  return /^#\/invitation-vendeur(?:\?|$)/.test(String(location.hash || ""));
}
function sellerInvitationTokenFromHash() {
  const hash = String(location.hash || "");
  const index = hash.indexOf("?");
  return index < 0 ? "" : new URLSearchParams(hash.slice(index + 1)).get("token") || "";
}
async function showSellerInvitation() {
  if (!sellerInvitationRoute()) return;
  const client = db();
  const host = rootView();
  if (!host) return;
  backHeader("Invitation boutique");
  setCompteActive();
  host.replaceChildren();
  const page = add(host, make("div", null, "valex-program-page valex-seller-invitation-page"));
  const header = add(page, make("div", null, "phead enter"));
  const title = add(header, make("div", null, "phead__t"));
  add(title, make("h1", "Invitation de boutique VAlex"));
  add(title, make("p", "Acceptez avec l’adresse e-mail invitée, puis choisissez la boutique concernée. Aucun accès n’est accordé à l’influenceur sans votre décision.", "t-sub"));

  if (!client) {
    message(page, "Le service de compte n’est pas encore prêt. Rechargez la page.", "error");
    return;
  }
  const loading = add(page, make("div", "Vérification de l’invitation…", "card card__b t-small"));
  try {
    let token = sellerInvitationTokenFromHash();
    const tokenKey = "valex-seller-invitation-token";
    const previousToken = sessionStorage.getItem(tokenKey) || "";
    if (token && !/^[0-9a-f]{64}$/i.test(token)) throw new Error("Le lien d’invitation est invalide.");
    if (token && token !== previousToken) {
      sessionStorage.setItem(tokenKey, token);
      // A new token must never reuse an earlier invitation ID.
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith("valex-seller-invitation-id-")) sessionStorage.removeItem(key);
      }
    }
    if (!token) token = sessionStorage.getItem(tokenKey) || "";

    const user = await getCurrentUser(client);
    if (!user) {
      loading.remove();
      const loginCard = card(page, "Connexion requise", "Connectez-vous ou créez un compte VAlex avec l’adresse e-mail qui a reçu cette invitation. Confirmez cette adresse, puis rouvrez le lien depuis votre e-mail.");
      loginCard.body.appendChild(routeLink("#/compte", "Ouvrir mon compte VAlex", "Utilisez l’adresse e-mail destinataire"));
      return;
    }

    const idKey = "valex-seller-invitation-id-" + user.id;
    let invitationId = sessionStorage.getItem(idKey) || "";
    if (token && !invitationId) {
      const accepted = await client.rpc("influencer_shop_invitation_accept", { p_token: token });
      if (accepted.error) throw accepted.error;
      invitationId = String(accepted.data || "");
      if (!/^[0-9a-f-]{36}$/i.test(invitationId)) throw new Error("Le serveur n’a pas confirmé l’acceptation.");
      sessionStorage.setItem(idKey, invitationId);
    }
    if (!invitationId) {
      loading.remove();
      const unavailable = card(page, "Lien manquant", "Rouvrez le lien personnel reçu par e-mail. Il est nécessaire pour vérifier l’invitation.");
      return;
    }

    const invitationResult = await client.from("influencer_shop_invitations")
      .select("id,email_normalized,status,expires_at,shop_id")
      .eq("id", invitationId)
      .maybeSingle();
    if (invitationResult.error) throw invitationResult.error;
    const invitation = invitationResult.data;
    if (!invitation) throw new Error("Cette invitation n’est pas accessible à ce compte.");
    if (String(invitation.email_normalized || "").toLowerCase() !== String(user.email || "").toLowerCase()) {
      throw new Error("Connectez-vous avec l’adresse e-mail qui a reçu l’invitation.");
    }
    loading.remove();

    const stateCard = card(page, "État de l’invitation", "Votre compte VAlex est le seul à pouvoir accepter cette invitation.");
    add(stateCard.body, make("span", ({
      accepted: "Invitation acceptée",
      shop_created: "Boutique associée",
      authorized: "Accès décidé par le propriétaire",
      declined: "Invitation refusée",
      expired: "Invitation expirée",
      cancelled: "Invitation annulée"
    })[invitation.status] || "Invitation indisponible", "badge"));
    add(stateCard.body, make("p", "Adresse invitée : " + invitation.email_normalized, "t-small"));
    add(stateCard.body, make("p", "Expiration : " + new Date(invitation.expires_at).toLocaleString("fr-FR"), "t-small"));

    if (!["accepted", "shop_created", "authorized"].includes(invitation.status)) {
      message(stateCard.body, "Cette invitation ne peut plus être associée à une boutique. Demandez une nouvelle invitation à votre partenaire.", "warning");
      return;
    }

    if (invitation.status === "shop_created" || invitation.status === "authorized") {
      let shopName = "Votre boutique";
      if (invitation.shop_id) {
        const linked = await client.from("shops").select("id,name")
          .eq("id", invitation.shop_id).eq("owner_id", user.id).maybeSingle();
        if (linked.error) throw linked.error;
        if (linked.data?.name) shopName = linked.data.name;
      }
      const linkedCard = card(page, "Boutique associée", "L’association ne donne aucun accès de gestion. Le partenaire devra demander des autorisations que vous pourrez accepter, réduire ou refuser.");
      add(linkedCard.body, make("strong", shopName));
      message(linkedCard.body, invitation.status === "authorized"
        ? "Vous avez déjà pris une décision sur les autorisations. Vous gardez le droit de les révoquer depuis votre espace Ambassadeur."
        : "Invitation acceptée et boutique associée. Vous recevrez une demande distincte avant tout accès.", "success");
      linkedCard.body.appendChild(routeLink("#/programme-ambassadeur", "Ouvrir la page Ambassadeur", "Gérer les demandes d’accès à vos boutiques"));
      return;
    }

    const shopsResult = await client.from("shops")
      .select("id,name,status,created_at")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30);
    if (shopsResult.error) throw shopsResult.error;
    const shops = shopsResult.data || [];
    const chooseCard = card(
      page,
      shops.length ? "Associer une boutique" : "Créer votre boutique",
      shops.length
        ? "Choisissez uniquement la boutique concernée. Cette étape n’accorde aucun droit au partenaire."
        : "Vous avez accepté l’invitation, mais aucune boutique n’est encore associée à votre compte. Créez votre boutique, puis revenez ici."
    );

    if (!shops.length) {
      chooseCard.body.appendChild(routeLink("#/devenir-vendeur", "Créer ma boutique VAlex", "Vous reviendrez ensuite ici pour terminer l’association"));
      const refresh = add(chooseCard.body, make("button", "J’ai créé ma boutique", "btn btn--pri"));
      refresh.type = "button";
      refresh.addEventListener("click", () => showSellerInvitation());
      return;
    }

    const form = add(chooseCard.body, make("form", null, "stack"));
    const label = add(form, make("label", "Boutique concernée", "field"));
    label.htmlFor = "valex-seller-invitation-shop";
    const select = add(label, make("select"));
    select.id = "valex-seller-invitation-shop";
    shops.forEach(shop => {
      const option = add(select, make("option", (shop.name || "Boutique VAlex") + (shop.status ? " · " + shop.status : "")));
      option.value = shop.id;
    });
    const feedback = add(form, make("p", "", "t-small"));
    const submit = add(form, make("button", "Associer cette boutique", "btn btn--pri"));
    submit.type = "submit";
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      feedback.textContent = "Association sécurisée en cours…";
      try {
        const { error } = await client.rpc("influencer_shop_invitation_complete_setup", {
          p_invitation_id: invitationId,
          p_shop_id: select.value
        });
        if (error) throw error;
        feedback.textContent = "Boutique associée. Aucun accès n’a été accordé au partenaire.";
        await showSellerInvitation();
      } catch (error) {
        feedback.textContent = "Association impossible : " + humanError(error);
        submit.disabled = false;
      }
    });
  } catch (error) {
    loading.remove();
    const errorCard = card(page, "Invitation non finalisée", "L’invitation n’a pas été associée à une boutique.");
    message(errorCard.body, humanError(error), "error");
    errorCard.body.appendChild(routeLink("#/compte", "Retour au compte", "Vérifiez l’adresse e-mail et l’état de votre compte"));
  }
}

async function showAmbassador() {
  if (!ambassadorRoute()) return;
  const client = db();
  const host = rootView();
  if (!host) return;
  backHeader("Influenceur / Ambassadeur");
  setCompteActive();
  host.replaceChildren();
  const page = add(host, make("div", null, "valex-program-page valex-ambassador-page"));
  const header = add(page, make("div", null, "phead enter"));
  const headerText = add(header, make("div", null, "phead__t"));
  add(headerText, make("h1", "Programmes Influenceur & Ambassadeur"));
  add(headerText, make("p", "Deux candidatures distinctes, des invitations réelles et des accès toujours validés par le propriétaire.", "t-sub"));
  const publicMissionsCard = card(page, "Missions publiques", "Découvrez les missions ouvertes ou gérez vos propres missions, vos vidéos et les validations VAlex.");
  add(publicMissionsCard.body, routeLink("#/missions-publiques", "Ouvrir les missions publiques", "Récompenses, objectifs de vues, vidéos et suivi des paiements"));
  if (!client) {
    message(page, "Sèvis la poko pare. Tanpri rechaje paj la.", "error");
    return;
  }
  const loading = add(page, make("div", "Ap chaje pwogram nan…", "card card__b t-small"));
  try {
    const user = await getCurrentUser(client);
    if (!user) {
      loading.remove();
      const login = card(page, "Connexion requise", "Connectez-vous pour déposer ou suivre une candidature.");
      login.body.appendChild(routeLink("#/compte", "Aller à mon compte", "Connexion et création de compte"));
      return;
    }
    const [applicationResult, socialResult, ambassadorResult] = await Promise.all([
      client.from("influencer_applications")
        .select("full_name,public_name,bio,content_categories,audience_country,audience_languages,audience_size_estimate,status,review_note,submitted_at")
        .eq("user_id", user.id).maybeSingle(),
      client.from("influencer_social_accounts")
        .select("platform,handle,profile_url,follower_count,verification_status")
        .eq("user_id", user.id),
      client.from("influencer_ambassador_applications")
        .select("id,tiktok_handle,profile_url,status,review_note,reviewed_at,created_at")
        .eq("user_id", user.id).maybeSingle()
    ]);
    if (applicationResult.error) throw applicationResult.error;
    if (socialResult.error) throw socialResult.error;
    if (ambassadorResult.error) throw ambassadorResult.error;
    const application = applicationResult.data || { status: "draft" };
    const ambassadorApplication = ambassadorResult.data || null;
    const socials = socialResult.data || [];
    const byPlatform = Object.fromEntries(socials.map((item) => [item.platform, item]));
    loading.remove();
    await renderAmbassadorSection(page, client, user, ambassadorApplication);
    await renderSellerAmbassadorControls(page, client, user);

    if (application.status === "verified") {
      const [summaryResult, codeResult, shopsResult] = await Promise.all([
        client.rpc("influencer_dashboard_summary"),
        client.rpc("influencer_my_referral_code"),
        client.rpc("influencer_my_shops")
      ]);
      if (summaryResult.error) throw summaryResult.error;
      const summary = summaryResult.data || {};
      const shops = shopsResult.error ? [] : (shopsResult.data || []);
      const summaryCard = card(page, "Votre espace ambassadeur", "Estatistik sa yo soti dirèkteman nan sèvè VAlex.");
      const grid = add(summaryCard.body, make("div", null, "valex-statgrid"));
      const stats = [
        ["Commissions disponibles", formatGds(summary.commission_available_cents)],
        ["Commissions en attente", formatGds(summary.commission_pending_cents)],
        ["Boutiques accompagnées", summary.seller_shops_authorized || 0],
        ["Commandes attribuées", summary.attributed_orders || 0],
        ["Vues visibles", summary.views_visible || 0],
        ["Parrainages clients", summary.client_referrals || 0]
      ];
      stats.forEach((entry) => {
        const item = add(grid, make("div", null, "valex-stat"));
        add(item, make("b", String(entry[1])));
        add(item, make("span", entry[0]));
      });
      if (!codeResult.error && codeResult.data) {
        const codeCard = card(page, "Votre code ambassadeur", "Pataje kòd sa a selon règ pwogram VAlex yo.");
        const code = add(codeCard.body, make("code", String(codeResult.data)));
        code.style.fontSize = "22px";
        code.style.fontWeight = "800";
        const copy = add(codeCard.body, make("button", "Copier le code", "btn btn--sm"));
        copy.type = "button";
        copy.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(String(codeResult.data));
            copy.textContent = "Code copié";
          } catch (_) {
            copy.textContent = String(codeResult.data);
          }
        });
      }
      const shopsCard = card(page, "Boutiques accompagnées", "Boutik kote sèvè a ba ou aksè reyèlman.");
      if (!shops.length) add(shopsCard.body, make("p", "Ou poko akonpaye okenn boutik.", "t-small"));
      shops.forEach((shop) => {
        const item = add(shopsCard.body, make("div", null, "lrow"));
        const text = add(item, make("span", null));
        add(text, make("strong", shop.shop_name || "Boutique"));
        add(text, make("em", "Accès : " + String(shop.access_level || "inconnu")));
      });
      const unified = card(page, "Espace partenariats & négociation", "Les propositions de commission, contre-propositions, contrats et permissions se gèrent désormais dans un seul espace.");
      add(unified.body, routeLink("#/espace-partenaires", "Ouvrir mon espace partenariats", "Proposer un taux de 2 à 25 % et suivre mes négociations", "◆"));
      return;
    }

    const state = application.status || "draft";
    const title = state === "submitted" ? "Candidature envoyée"
      : state === "rejected" ? "Candidature à corriger" : "Devenir ambassadeur VAlex";
    const intro = state === "submitted"
      ? "Votre candidature est en cours d'examen. Attendez la décision de l'équipe VAlex."
      : state === "rejected"
        ? "L'équipe demande une correction. Mettez à jour les informations puis envoyez à nouveau."
        : "Ou ka sove yon bouyon anvan ou voye kandidati a.";
    const stateCard = card(page, title, intro);
    add(stateCard.body, make("span", state === "submitted" ? "En cours d'examen" : state === "rejected" ? "À corriger" : "Brouillon", "badge"));
    if (application.review_note) add(stateCard.body, make("p", "Note de l'équipe : " + application.review_note, "t-small"));
    if (state === "submitted") return;

    const profileCard = card(page, "Votre profil", "Pa mete modpas, kòd verifikasyon oswa enfòmasyon peman nan fòm sa a.");
    const inputs = {};
    inputs.fullName = field(profileCard.body, "Nom complet", "amb-full-name", "text", application.full_name || "", "Votre nom");
    inputs.publicName = field(profileCard.body, "Nom public", "amb-public-name", "text", application.public_name || "", "Nom affiché");
    inputs.bio = field(profileCard.body, "Présentation", "amb-bio", "textarea", application.bio || "", "Présentez votre activité");
    inputs.categories = field(profileCard.body, "Catégories de contenu", "amb-categories", "text", (application.content_categories || []).join(", "), "Mode, beauté, technologie…");
    inputs.country = field(profileCard.body, "Pays de votre audience", "amb-country", "text", application.audience_country || "Haïti", "Haïti");
    inputs.languages = field(profileCard.body, "Langues de votre audience", "amb-languages", "text", (application.audience_languages || ["ht","fr"]).join(", "), "ht, fr");
    inputs.audience = field(profileCard.body, "Nombre approximatif d'abonnés", "amb-audience", "number", application.audience_size_estimate || "", "Ex. 5000");

    const socialCard = card(page, "Réseaux sociaux", "Ajoute omwen yon pwofil TikTok oswa YouTube pou voye kandidati a.");
    const socialInputs = {};
    ["tiktok", "youtube"].forEach((platform) => {
      const saved = byPlatform[platform] || {};
      add(socialCard.body, make("h3", platform === "tiktok" ? "TikTok" : "YouTube", "t-h3"));
      const handle = field(socialCard.body, "Identifiant / nom d'utilisateur", "amb-" + platform + "-handle", "text", saved.handle || "", "@votrecompte");
      const url = field(socialCard.body, "Lien du profil", "amb-" + platform + "-url", "url", saved.profile_url || "", "https://…");
      const followers = field(socialCard.body, "Abonnés (facultatif)", "amb-" + platform + "-followers", "number", saved.follower_count || "", "5000");
      socialInputs[platform] = { handle, url, followers };
    });

    const statusLine = add(profileCard.body, make("p", "", "t-small"));
    const buttons = add(profileCard.body, make("div", null, "valex-actions"));
    const saveButton = add(buttons, make("button", "Enregistrer le brouillon", "btn btn--pri"));
    const submitButton = add(buttons, make("button", "Envoyer ma candidature", "btn"));
    saveButton.type = "button";
    submitButton.type = "button";
    async function saveAll(submitNow) {
      statusLine.textContent = "Enregistrement…";
      saveButton.disabled = true;
      submitButton.disabled = true;
      try {
        const fullName = inputs.fullName.value.trim();
        const publicName = inputs.publicName.value.trim();
        const categories = parseList(inputs.categories.value, 30);
        const languages = parseList(inputs.languages.value, 10);
        const audience = inputs.audience.value.trim() ? Number(inputs.audience.value) : null;
        const { error: saveError } = await client.rpc("influencer_application_save", {
          p_full_name: fullName,
          p_public_name: publicName,
          p_bio: inputs.bio.value.trim() || null,
          p_content_categories: categories,
          p_audience_country: inputs.country.value.trim() || null,
          p_audience_languages: languages,
          p_audience_size_estimate: audience
        });
        if (saveError) throw saveError;
        for (const platform of ["tiktok", "youtube"]) {
          const values = socialInputs[platform];
          const handle = values.handle.value.trim();
          const url = values.url.value.trim();
          if (!handle && !url) continue;
          if (!handle || !/^https?:\/\//i.test(url)) throw new Error("Complétez le nom et le lien de chaque profil commencé.");
          const followers = values.followers.value.trim() ? Number(values.followers.value) : null;
          if (followers !== null && (!Number.isSafeInteger(followers) || followers < 0)) throw new Error("Le nombre d'abonnés doit être un entier positif.");
          const { error: socialError } = await client.rpc("influencer_social_account_save", {
            p_platform: platform,
            p_handle: handle,
            p_profile_url: url,
            p_follower_count: followers
          });
          if (socialError) throw socialError;
        }
        if (submitNow) {
          const { error: submitError } = await client.rpc("influencer_application_submit");
          if (submitError) throw submitError;
          statusLine.textContent = "Votre candidature a été envoyée.";
        } else {
          statusLine.textContent = "Brouillon enregistré.";
        }
        await showAmbassador();
      } catch (error) {
        statusLine.textContent = "Impossible de terminer : " + humanError(error);
      } finally {
        saveButton.disabled = false;
        submitButton.disabled = false;
      }
    }
    saveButton.addEventListener("click", () => saveAll(false));
    submitButton.addEventListener("click", () => saveAll(true));
    if (window.VAlexLocale) window.VAlexLocale.refresh();
  } catch (error) {
    loading.remove();
    message(page, "Le programme n'a pas pu être chargé : " + humanError(error), "error");
  }
}

function enhanceDeliveryEditor() {
  const deliveryCard = document.getElementById("dfCard");
  if (!deliveryCard || deliveryCard.dataset.valexZonesReady === "1") return;
  deliveryCard.dataset.valexZonesReady = "1";
  const description = deliveryCard.querySelector(".card__b > p");
  if (description) {
    description.textContent = "Indiquez les départements que vous desservez. Laissez vide un département que vous ne livrez pas; mettez 0 si la livraison est gratuite. Choisissez « Retrait sur place uniquement » si vous ne livrez pas.";
  }
  const heading = deliveryCard.querySelector(".card__h h3");
  if (heading) heading.textContent = "Zones livrées et frais";
  const badge = deliveryCard.querySelector(".card__h .badge");
  if (badge) badge.textContent = "Selon vos zones";
  const button = deliveryCard.querySelector("#dfSave");
  if (!button) return;
  button.textContent = "Enregistrer mes zones";
  const status = add(deliveryCard.querySelector(".card__b"), make("p", "", "t-small"));
  button.onclick = async () => {
    button.disabled = true;
    status.textContent = "Enregistrement…";
    try {
      const client = db();
      const authResult = await client.auth.getUser();
      if (authResult.error || !authResult.data.user) throw authResult.error || new Error("Connectez-vous.");
      const shopResult = await client.from("shops").select("id")
        .eq("owner_id", authResult.data.user.id).maybeSingle();
      if (shopResult.error || !shopResult.data) throw shopResult.error || new Error("Boutique introuvable.");
      const modeInput = document.querySelector('#view input[name="dm"]:checked');
      const mode = modeInput ? modeInput.value : "separate";
      const departmentFees = {};
      deliveryCard.querySelectorAll("input[data-dep]").forEach((input) => {
        const raw = input.value.trim();
        if (!raw) return;
        const amount = Number(raw);
        if (!Number.isFinite(amount) || amount < 0) throw new Error("Chaque tarif doit être un nombre positif ou zéro.");
        departmentFees[input.dataset.dep] = Math.round(amount * 100);
      });
      if (mode !== "pickup" && Object.keys(departmentFees).length === 0) {
        throw new Error("Choisissez au moins un département desservi, ou le retrait uniquement.");
      }
      const fee = Number(document.getElementById("dF") && document.getElementById("dF").value || 0);
      if (!Number.isFinite(fee) || fee < 0) throw new Error("Frais habituels invalides.");
      const delay = document.getElementById("dD");
      const zones = document.getElementById("dZ");
      const pickup = document.getElementById("dP");
      const varying = deliveryCard.querySelector("#dfVary");
      const { error } = await client.from("shop_delivery").upsert({
        shop_id: shopResult.data.id,
        mode: mode,
        fee_cents: Math.round(fee * 100),
        delay_label: delay ? delay.value : "48h",
        zones: zones ? zones.value.trim() : null,
        allows_pickup: pickup ? pickup.checked : true,
        dept_fees: departmentFees,
        fees_may_vary: Boolean(varying && varying.checked),
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
      status.textContent = "Zones de livraison enregistrées.";
      if (window.VAlexLocale) window.VAlexLocale.refresh();
    } catch (error) {
      status.textContent = "Impossible d'enregistrer : " + humanError(error);
    } finally {
      button.disabled = false;
    }
  };
}
function rewriteSetupText() {
  const host = rootView();
  if (!host) return;
  host.querySelectorAll('.setupitem[href="#/livraison"]').forEach((link) => {
    const title = link.querySelector("b");
    const description = link.querySelector("em");
    if (title && title.textContent !== "Zones livrées et frais") title.textContent = "Zones livrées et frais";
    if (description && description.textContent !== "Choisissez les départements que vous desservez, ou le retrait uniquement.") {
      description.textContent = "Choisissez les départements que vous desservez, ou le retrait uniquement.";
    }
  });
}
function routeChanged() {
  if (sellerInvitationRoute()) {
    window.setTimeout(() => {
      const host = rootView();
      if (host && !host.querySelector(".valex-seller-invitation-page")) showSellerInvitation();
    }, 400);
    window.setTimeout(() => {
      const host = rootView();
      if (host && !host.querySelector(".valex-seller-invitation-page")) showSellerInvitation();
    }, 1200);
    return;
  }
  if (ambassadorRoute()) {
    window.setTimeout(() => {
      const host = rootView();
      if (host && !host.querySelector(".valex-ambassador-page")) showAmbassador();
    }, 400);
    window.setTimeout(() => {
      const host = rootView();
      if (host && !host.querySelector(".valex-program-page")) showAmbassador();
    }, 1200);
    return;
  }
  if (String(location.hash || "").startsWith("#/compte")) {
    window.setTimeout(enhanceAccount, 0);
  }
}
let observeQueued = false;
const observer = new MutationObserver((mutations) => {
  const relevant = mutations.some((mutation) => [...mutation.addedNodes].some((node) => {
    if (node.nodeType !== 1) return false;
    return node.matches(".me, .lcard, #dfCard, .setupitem") ||
      Boolean(node.querySelector && node.querySelector(".me, #dfCard, .setupitem"));
  }));
  if (!relevant || observeQueued) return;
  observeQueued = true;
  queueMicrotask(() => {
    observeQueued = false;
    enhanceAccount();
    enhanceDeliveryEditor();
    rewriteSetupText();
  });
});
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    observer.observe(document.body, { childList: true, subtree: true });
    routeChanged();
  }, { once: true });
} else {
  observer.observe(document.body, { childList: true, subtree: true });
  routeChanged();
}
window.addEventListener("hashchange", routeChanged);
