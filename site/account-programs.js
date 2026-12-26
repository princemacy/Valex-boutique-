// VAlex — menus du compte, programme Ambassadeur et zones de livraison.
// Les lectures/écritures du programme passent uniquement par les RPC réels de Supabase.

const rootView = () => document.getElementById("view");
const db = () => window.sb || null;
const ambassadorRoute = () => { const hash = String(location.hash || ""); return hash.startsWith("#/programme-ambassadeur") || hash.startsWith("#/gestion-acces"); };
const accessManagementRoute = () => String(location.hash || "").startsWith("#/gestion-acces");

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
  const ambassadorLink = routeLink("#/programme-ambassadeur", "Espace Ambassadeur",
    "Votre tableau de bord et vos collaborations VAlex", "★");
  ambassadorLink.id = "valex-ambassador-link";
  const messages = menu.querySelector("a[href='#/messages']");
  if (messages) messages.after(ambassadorLink);
  else menu.appendChild(ambassadorLink);
  const securityHref = "#/securite-compte";
  if (!menu.querySelector('a[href="' + securityHref + '"]')) {
    const securityLink = routeLink(securityHref, "Sécurité du compte", "Mot de passe et accès", "◈");
    securityLink.id = "valex-account-security-link";
    ambassadorLink.after(securityLink);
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

const AMBASSADOR_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
function normalizeAmbassadorText(value) {
  return String(value == null ? "" : value).replace(/[\t\n\r \u00a0\u200b\u202f]+/g, " ").trim();
}
function normalizeHaitiPhoneDigits(value) {
  let digits = String(value == null ? "" : value).replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("509")) digits = digits.slice(3);
  return digits.slice(0, 8);
}
function ambassadorDraftKey(userId) {
  return "valex-ambassador-draft-v1:" + String(userId || "");
}
function loadAmbassadorDraft(userId) {
  if (!userId) return null;
  const key = ambassadorDraftKey(userId);
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return null;
    const draft = JSON.parse(stored);
    const savedAt = Number(draft && draft.savedAt);
    if (!draft || draft.version !== 1 || !Number.isFinite(savedAt) ||
        savedAt > Date.now() + 60000 || Date.now() - savedAt > AMBASSADOR_DRAFT_TTL_MS ||
        !draft.values || typeof draft.values !== "object" || Array.isArray(draft.values)) {
      localStorage.removeItem(key);
      return null;
    }
    return draft.values;
  } catch {
    return null;
  }
}
function saveAmbassadorDraft(userId, values) {
  if (!userId) return false;
  try {
    localStorage.setItem(ambassadorDraftKey(userId), JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      values
    }));
    return true;
  } catch {
    return false;
  }
}
function clearAmbassadorDraft(userId) {
  if (!userId) return;
  try { localStorage.removeItem(ambassadorDraftKey(userId)); } catch {}
}
function reportAmbassadorFieldError(form, input, summary, text) {
  form.querySelectorAll(".field.is-bad").forEach(wrapper => {
    wrapper.classList.remove("is-bad");
    wrapper.querySelectorAll(".err").forEach(error => error.remove());
  });
  form.querySelectorAll('[aria-invalid="true"]').forEach(control => control.removeAttribute("aria-invalid"));
  const wrapper = input && input.closest ? input.closest(".field") : null;
  if (wrapper && input) {
    const error = make("p", text, "err");
    error.id = (input.id || "ambassador-field") + "-error";
    wrapper.appendChild(error);
    wrapper.classList.add("is-bad");
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", error.id);
  }
  summary.textContent = text;
  summary.hidden = false;
  if (input && input.scrollIntoView) input.scrollIntoView({ behavior: "smooth", block: "center" });
  if (input && input.focus) input.focus({ preventScroll: true });
}
function clearAmbassadorFieldError(input, summary) {
  const wrapper = input && input.closest ? input.closest(".field") : null;
  if (wrapper) {
    wrapper.classList.remove("is-bad");
    wrapper.querySelectorAll(".err").forEach(error => error.remove());
  }
  if (input) {
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }
  summary.hidden = true;
  summary.textContent = "";
}
async function getCurrentUser(client) {
  const auth = client && client.auth;
  if (!auth || typeof auth.getSession !== "function" || typeof auth.getUser !== "function") return null;

  // Android WebView keeps its own Supabase storage; it does not inherit Chrome's session.
  const sessionResult = await auth.getSession();
  if (sessionResult.error) throw sessionResult.error;
  if (!sessionResult.data?.session?.access_token) return null;

  const result = await auth.getUser();
  if (result.error) {
    if (/auth session missing|session missing/i.test(String(result.error.message || ""))) return null;
    throw result.error;
  }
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
  if (!/^https:\/\//i.test(url)) {
    add(parent, make("span", label || "Profil social", "t-small"));
    return;
  }
  const link = make("a", label || url, "t-small");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  add(parent, link);
}

function normalizeAmbassadorProfileUrl(value, platform, handle) {
  let raw = String(value || "").trim().replace(/\s+/g, "");
  if (!raw) throw new Error("Ajoutez le lien public de votre profil.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = "https://" + raw;

  let url;
  try { url = new URL(raw); }
  catch { throw new Error("Ce lien n’est pas lisible. Copiez le lien de votre profil depuis le réseau social."); }

  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new Error("Utilisez le lien HTTPS public de votre profil, sans identifiant ni port.");
  }

  const host = url.hostname.toLowerCase();
  const domains = {
    tiktok: ["tiktok.com"],
    instagram: ["instagram.com"],
    youtube: ["youtube.com"],
    facebook: ["facebook.com", "fb.com"],
    twitch: ["twitch.tv"],
    x: ["x.com", "twitter.com"]
  };
  const allowed = domains[String(platform || "").toLowerCase()] || [];
  if (!allowed.some(domain => host === domain || host.endsWith("." + domain))) {
    throw new Error("Le domaine du lien ne correspond pas à la plateforme sélectionnée.");
  }

  let parts;
  try {
    parts = decodeURIComponent(url.pathname).split("/").filter(Boolean);
  } catch {
    throw new Error("Le chemin de ce lien contient un caractère invalide. Copiez à nouveau le lien du profil.");
  }
  const expected = String(handle || "").trim().replace(/^@/, "").toLowerCase();
  let candidate = "";

  switch (String(platform || "").toLowerCase()) {
    case "tiktok":
      candidate = parts.length === 1 && parts[0]?.startsWith("@") ? parts[0].slice(1) : "";
      break;
    case "instagram":
      candidate = parts[0] === "_u" && parts.length === 2
        ? (parts[1] || "")
        : (parts.length === 1 ? (parts[0] || "") : "");
      break;
    case "youtube":
      if (parts.length === 1 && parts[0]?.startsWith("@")) candidate = parts[0].slice(1);
      else if (parts.length === 2 && ["channel", "c", "user"].includes((parts[0] || "").toLowerCase())) candidate = parts[1] || "";
      break;
    case "facebook":
      if (parts.length === 1 && (parts[0] || "").toLowerCase() === "profile.php") candidate = url.searchParams.get("id") || "";
      else candidate = parts.length === 1 ? (parts[0] || "") : "";
      break;
    case "twitch":
    case "x":
      candidate = parts.length === 1 ? (parts[0] || "") : "";
      break;
  }

  if (!candidate || candidate.toLowerCase() !== expected) {
    throw new Error("Le nom du compte ne correspond pas au profil indiqué. Vérifiez le nom d’utilisateur et copiez le lien de votre page de profil, pas celui d’une vidéo.");
  }

  // Remove social-network tracking parameters. Facebook profile.php keeps its ID query.
  if (!(String(platform).toLowerCase() === "facebook" && parts[0]?.toLowerCase() === "profile.php")) {
    url.search = "";
  }
  url.hash = "";
  return url.toString();
}
async function renderAmbassadorSection(page, client, user, application) {
  const RULES_VERSION = "2026-12-18-v2";
  const isApproved = application?.status === "approved";
  const section = card(
    page,
    isApproved ? "Tableau de bord Ambassadeur" : "Votre candidature Ambassadeur",
    isApproved
      ? "Votre accès Ambassadeur est actif. Retrouvez ici vos résultats, vos invitations et vos boutiques autorisées."
      : "Présentez votre profil, les boutiques que vous souhaitez promouvoir et le contenu concret que vous comptez créer. Vous pouvez postuler même sans avoir encore trouvé de boutique partenaire."
  );
  if (isApproved) {
    const apiLink = routeLink(
      "#/espace-partenaires/api",
      "Configurer mes accès API et MCP",
      "Connecter un outil autorisé pour préparer des fiches produit dans les boutiques qui vous ont donné accès.",
      "⌘"
    );
    apiLink.id = "valex-ambassador-api-link";
    add(section.body, apiLink);
  }
  const existingData = application?.application_data && typeof application.application_data === "object"
    ? application.application_data : {};
  const needsRulesUpdate = application?.status === "pending" &&
    (existingData.partnership_rules_accepted !== true || existingData.partnership_rules_version !== RULES_VERSION);
  if (!application || application.status === "rejected" || needsRulesUpdate) {
    const localDraft = loadAmbassadorDraft(user?.id);
    const saved = { ...existingData, ...(localDraft || {}) };
    const form = add(section.body, make("form", null, "stack"));
    form.noValidate = true;
    const formErrorSummary = add(form, make("div", "", "valex-form-error-summary"));
    formErrorSummary.id = "ambassador-form-error-summary";
    formErrorSummary.setAttribute("role", "alert");
    formErrorSummary.setAttribute("aria-live", "assertive");
    formErrorSummary.hidden = true;
    const draftStatus = add(form, make("p",
      localDraft ? "Brouillon restauré depuis cet appareil." : "Vos changements seront enregistrés automatiquement sur cet appareil pendant 7 jours.",
      "t-small"));
    if (needsRulesUpdate) {
      message(form, "Les règles de partenariat ont été mises à jour. Votre candidature reste enregistrée, mais vous devez lire et accepter la nouvelle version pour poursuivre son examen.", "warning");
    }
    const accountEmail = String(user?.email || "").trim();

    const identityCard = card(form, "1. Vos coordonnées", "Utilisez des coordonnées auxquelles VAlex pourra vous joindre.");
    const fullName = field(identityCard.body, "Nom et prénom", "ambassador-full-name", "text", saved.full_name || "", "Votre nom complet");
    fullName.required = true;
    fullName.maxLength = 160;
    fullName.autocomplete = "name";
    const phoneWrap = add(identityCard.body, make("div", null, "valex-field field ambassador-phone-field"));
    const phoneLabel = add(phoneWrap, make("label", "Numéro de téléphone WhatsApp ou appel"));
    phoneLabel.htmlFor = "ambassador-phone";
    const phoneControl = add(phoneWrap, make("div", null, "tel ambassador-phone-control"));
    const phonePrefix = add(phoneControl, make("span", "+509", "ambassador-phone-prefix"));
    phonePrefix.setAttribute("aria-hidden", "true");
    const phone = add(phoneControl, make("input"));
    phone.id = "ambassador-phone";
    phone.type = "tel";
    phone.inputMode = "numeric";
    phone.autocomplete = "tel-national";
    phone.placeholder = "1234 5678";
    phone.value = normalizeHaitiPhoneDigits(saved.phone || "");
    phone.required = true;
    phone.maxLength = 8;
    phone.minLength = 8;
    phone.pattern = "[0-9]{8}";
    phone.setAttribute("aria-label", "Huit chiffres après le préfixe +509");
    phone.dataset.invalidPaste = "false";
    phone.addEventListener("input", () => {
      const digits = String(phone.value || "").replace(/\D/g, "");
      phone.value = digits.slice(0, 8);
      phone.dataset.invalidPaste = "false";
    });
    phone.addEventListener("paste", event => {
      const digits = String(event.clipboardData?.getData("text") || "").replace(/\D/g, "");
      if (digits.length <= 8) return;
      event.preventDefault();
      const fullHaitiNumber = digits.length === 11 && digits.startsWith("509");
      phone.value = fullHaitiNumber ? digits.slice(3) : "";
      phone.dispatchEvent(new Event("input", { bubbles: true }));
      if (!fullHaitiNumber) phone.dataset.invalidPaste = "true";
    });
    const emailWrap = add(identityCard.body, make("div", null, "valex-field field"));
    const emailLabel = add(emailWrap, make("label", "Adresse e-mail de réponse"));
    const email = add(emailWrap, make("input"));
    email.type = "email";
    email.value = accountEmail;
    email.readOnly = true;
    email.autocomplete = "email";
    emailLabel.htmlFor = "ambassador-account-email";
    email.id = "ambassador-account-email";
    add(emailWrap, make("p", "La décision et, en cas d’acceptation, le lien d’installation seront envoyés à cette adresse. Modifiez-la dans votre compte si elle n’est plus correcte.", "t-small"));
    const country = field(identityCard.body, "Pays de résidence", "ambassador-country", "text", saved.country || "Haïti", "Haïti");
    country.required = true;
    country.maxLength = 80;
    const city = field(identityCard.body, "Ville / commune", "ambassador-city", "text", saved.city || "", "Ex. Cap-Haïtien");
    city.required = true;
    city.maxLength = 100;

    const profileCard = card(form, "2. Votre profil et votre audience", "Indiquez où vous publiez et quel public vous touchez déjà. Aucun minimum d’abonnés n’est imposé.");
    const categoryWrap = add(profileCard.body, make("div", null, "valex-field field"));
    const categoryLabel = add(categoryWrap, make("label", "Quel est votre univers de contenu principal ?"));
    categoryLabel.htmlFor = "ambassador-category";
    const category = add(categoryWrap, make("select"));
    category.id = "ambassador-category";
    category.required = true;
    [
      ["","Choisir une catégorie"],
      ["mode","Mode et vêtements"],
      ["technologie","Technologie"],
      ["gaming","Jeux vidéo et gaming"],
      ["cuisine","Cuisine et gastronomie"],
      ["musique","Musique et divertissement"],
      ["humour","Humour et lifestyle"],
      ["sport","Sport et fitness"],
      ["education","Éducation et conseils"],
      ["autre","Autre"]
    ].forEach(([value,label]) => {
      const option = add(category, make("option", label));
      option.value = value;
    });
    category.value = saved.activity_category || "";

    const socialCard = card(profileCard.body, "Votre réseau social principal", "Choisissez la plateforme où vous êtes le plus actif. Le lien doit ouvrir directement votre profil.");
    const platformLabel = add(socialCard.body, make("label", "Plateforme", "field"));
    platformLabel.htmlFor = "ambassador-platform";
    const platform = add(platformLabel, make("select"));
    platform.id = "ambassador-platform";
    platform.required = true;
    [
      ["","Choisir une plateforme"],
      ["tiktok","TikTok"],
      ["instagram","Instagram"],
      ["youtube","YouTube"],
      ["facebook","Facebook"],
      ["twitch","Twitch"],
      ["x","X"]
    ].forEach(([value,label]) => {
      const option = add(platform, make("option", label));
      option.value = value;
    });
    platform.value = saved.platform || "";
    const handle = field(socialCard.body, "Nom d’utilisateur / identifiant du compte", "ambassador-handle", "text", saved.handle || "", "@votrecompte");
    handle.required = true;
    handle.maxLength = 100;
    const url = field(socialCard.body, "Lien direct vers votre profil", "ambassador-profile-url", "text", saved.profile_url || "", "Collez le lien de partage de votre profil");
    url.required = true;
    url.maxLength = 500;
    url.inputMode = "url";
    url.autocapitalize = "off";
    url.autocomplete = "url";
    url.spellcheck = false;
    add(socialCard.body, make("p", "Les paramètres de partage ajoutés automatiquement par le réseau social sont acceptés. VAlex vérifiera le domaine, le compte et le profil public.", "t-small"));
    const followers = field(socialCard.body, "Nombre actuel d’abonnés", "ambassador-followers", "number", saved.follower_count ?? "", "Ex. 2500");
    followers.required = true;
    followers.min = "0";
    followers.max = "1000000000";
    followers.step = "1";
    add(socialCard.body, make("p", "Indiquez le nombre réellement affiché sur votre profil. Il sert à comprendre votre audience, pas à appliquer un seuil minimum.", "t-small"));
    const description = field(profileCard.body, "Quel contenu publiez-vous habituellement ?", "ambassador-content-description", "textarea", saved.content_description || "", "Décrivez vos sujets, votre style, les formats que vous utilisez et les personnes que vous touchez.");
    description.required = true;
    description.maxLength = 1000;
    description.minLength = 20;

    const projectCard = card(
      form,
      "3. Les boutiques et produits que vous souhaitez promouvoir",
      "Vous n’avez pas besoin d’avoir déjà trouvé, contacté ou choisi une boutique. Indiquez les secteurs qui vous intéressent ; les boutiques concrètes et les autorisations seront définies séparément avec leurs propriétaires."
    );
    const shopStatusWrap = add(projectCard.body, make("div", null, "valex-field field"));
    const shopStatusLabel = add(shopStatusWrap, make("label", "Avez-vous déjà identifié une boutique que vous aimeriez parrainer ?"));
    shopStatusLabel.htmlFor = "ambassador-shop-search-status";
    const shopStatus = add(shopStatusWrap, make("select"));
    shopStatus.id = "ambassador-shop-search-status";
    shopStatus.required = true;
    [
      ["","Choisir une réponse"],
      ["not_yet","Non, pas encore. Je souhaite trouver des boutiques sur VAlex."],
      ["identified_no_agreement","Oui, j’ai repéré une boutique, mais aucun accord n’est conclu."],
      ["contacted_waiting","Oui, j’ai déjà échangé avec un vendeur et j’attends sa réponse."]
    ].forEach(([value,label]) => {
      const option = add(shopStatus, make("option", label));
      option.value = value;
    });
    shopStatus.value = saved.shop_search_status || "not_yet";

    const shopName = field(projectCard.body, "Nom de la boutique repérée, si vous en avez une (facultatif)", "ambassador-shop-interest-name", "text", saved.shop_interest_name || "", "Nom de la boutique ou laissez vide");
    shopName.maxLength = 160;

    const shopCategoryCard = card(projectCard.body, "Quels types de boutiques aimeriez-vous parrainer ?", "Sélectionnez les catégories qui vous correspondent. Ces choix indiquent vos préférences ; ils ne vous associent pas automatiquement à une boutique.");
    const shopCategoryGroup = add(shopCategoryCard.body, make("div", null, "valex-field field ambassador-choice-group"));
    const shopCategoryOptions = [
      ["mode","Vêtements"],
      ["chaussures","Chaussures"],
      ["sacs","Sacs et accessoires"],
      ["tech","Téléphones et électronique"],
      ["beaute","Beauté et soins"],
      ["maison","Maison et cuisine"],
      ["bebe","Bébé et enfant"],
      ["autre","Sport, livres et autres produits"],
      ["all","Je suis ouvert(e) à toutes les catégories"]
    ];
    const shopCategories = {};
    shopCategoryOptions.forEach(([value,label]) => {
      const row = add(shopCategoryGroup, make("label", null, "check"));
      const input = add(row, make("input"));
      input.type = "checkbox";
      input.value = value;
      input.checked = Array.isArray(saved.preferred_shop_categories) && saved.preferred_shop_categories.includes(value);
      shopCategories[value] = input;
      add(row, make("span", label));
    });
    shopCategories.all.addEventListener("change", () => {
      if (shopCategories.all.checked) {
        Object.entries(shopCategories).forEach(([key,input]) => { if (key !== "all") input.checked = false; });
      }
    });
    Object.entries(shopCategories).forEach(([key,input]) => {
      if (key !== "all") input.addEventListener("change", () => { if (input.checked) shopCategories.all.checked = false; });
    });

    const frequencyWrap = add(projectCard.body, make("div", null, "valex-field field"));
    const frequencyLabel = add(frequencyWrap, make("label", "Quel rythme de publication pouvez-vous raisonnablement tenir ?"));
    frequencyLabel.htmlFor = "ambassador-posting-frequency";
    const frequency = add(frequencyWrap, make("select"));
    frequency.id = "ambassador-posting-frequency";
    frequency.required = true;
    [
      ["","Choisir un rythme"],
      ["monthly_2_3","2 à 3 publications par mois"],
      ["weekly_1_2","1 à 2 publications par semaine"],
      ["weekly_3_4","3 à 4 publications par semaine"],
      ["flexible","Rythme flexible selon les campagnes"]
    ].forEach(([value,label]) => {
      const option = add(frequency, make("option", label));
      option.value = value;
    });
    frequency.value = saved.posting_frequency || "";

    const objectiveCard = card(projectCard.body, "Votre objectif", "Définissez le résultat que vous souhaitez obtenir et le plan concret que vous suivrez pour promouvoir les boutiques.");
    const objectiveLabel = add(objectiveCard.body, make("label", "Objectif prioritaire", "field"));
    objectiveLabel.htmlFor = "ambassador-primary-objective";
    const primaryObjective = add(objectiveLabel, make("select"));
    primaryObjective.id = "ambassador-primary-objective";
    primaryObjective.required = true;
    const objectiveOptions = [
      ["","Choisir un objectif"],
      ["brand_awareness","Faire connaître les boutiques et leurs marques"],
      ["shop_visits","Amener des visiteurs vers les boutiques"],
      ["sales","Générer des ventes attribuables et suivies"],
      ["product_demonstrations","Montrer comment les produits fonctionnent ou s’utilisent"],
      ["product_launches","Présenter les nouveautés et les lancements"],
      ["community_trust","Créer une relation de confiance entre ma communauté et les boutiques"]
    ];
    objectiveOptions.forEach(([value,label]) => {
      const option = add(primaryObjective, make("option", label));
      option.value = value;
    });
    primaryObjective.value = saved.primary_partnership_objective || (Array.isArray(saved.partnership_objectives) ? saved.partnership_objectives[0] || "" : "");
    const goal = field(
      objectiveCard.body,
      "Expliquez votre objectif et votre plan de promotion",
      "ambassador-goal",
      "textarea",
      saved.collaboration_goal || saved.store_content_plan || "",
      "Décrivez en une seule réponse le public que vous souhaitez toucher, les contenus que vous allez créer et la manière dont vous présenterez les boutiques et leurs produits."
    );
    goal.required = true;
    goal.maxLength = 1500;
    goal.minLength = 40;

    const methodsCard = card(form, "4. Les formats que vous êtes prêt(e) à utiliser", "Sélectionnez uniquement les actions que vous êtes réellement en mesure de réaliser.");
    const methods = {};
    const methodsGroup = add(methodsCard.body, make("div", null, "valex-field field ambassador-choice-group"));
    [
      ["videos","Vidéos de présentation ou de démonstration"],
      ["stories","Stories et publications régulières"],
      ["live","Diffusions en direct"],
      ["reviews","Avis et tests honnêtes de produits"],
      ["community","Partage auprès de ma communauté"],
      ["discounts","Partage de codes ou liens promotionnels VAlex"]
    ].forEach(([value,label]) => {
      const row = add(methodsGroup, make("label", null, "check"));
      const input = add(row, make("input"));
      input.type = "checkbox";
      input.value = value;
      input.checked = Array.isArray(saved.promotion_methods) && saved.promotion_methods.includes(value);
      methods[value] = input;
      add(row, make("span", label));
    });

    const rulesCard = card(form, "5. Règles de partenariat Ambassadeur VAlex", "La participation au programme suppose le respect de ces règles. Lisez-les attentivement avant de déposer votre candidature.");
    const rules = [
      "Informations exactes : fournir des renseignements sincères, un profil social réel et des coordonnées valides. Ne pas gonfler artificiellement ses statistiques et signaler toute modification importante.",
      "Pas de boutique obligatoire à ce stade : les catégories sélectionnées expriment vos préférences uniquement. Elles ne constituent ni un partenariat conclu, ni une autorisation de publier pour une boutique.",
      "Accord préalable du vendeur : ne présenter une boutique comme partenaire et ne publier au nom d’une boutique qu’après son accord explicite et après avoir reçu les autorisations correspondantes dans VAlex.",
      "Produits et offres véridiques : reprendre les prix, caractéristiques, disponibilités et conditions confirmés par le vendeur. Ne jamais inventer une réduction, une garantie, une performance, un avis ou une promesse de résultat.",
      "Avis honnêtes : ne pas publier de faux témoignage ni prétendre avoir utilisé un produit si ce n’est pas le cas. Distinguer une expérience personnelle d’une simple présentation commerciale.",
      "Transparence du partenariat : signaler clairement à l’audience les contenus sponsorisés, les liens affiliés et la possibilité de toucher une commission, conformément aux règles du réseau social concerné.",
      "Respect des lois et des plateformes : respecter les lois applicables, les règles des réseaux sociaux, les droits d’auteur, les marques et la vie privée. Ne pas promouvoir de produits interdits ou non autorisés.",
      "Contenu responsable : ne pas publier de contenu trompeur, frauduleux, haineux, harcelant, diffamatoire, discriminatoire ou illicite, ni utiliser des méthodes de spam.",
      "Aucune manipulation : ne pas acheter de faux abonnés ou interactions, fabriquer des commandes, s’auto-attribuer artificiellement des ventes, détourner des codes ou liens, ni manipuler le suivi des commissions.",
      "Confidentialité des clients et vendeurs : ne pas copier, partager, vendre ou utiliser les informations privées des clients, des commandes ou des boutiques en dehors des autorisations accordées.",
      "Sécurité des accès : garder ses identifiants et liens d’invitation confidentiels, ne pas partager son compte et signaler rapidement toute utilisation suspecte ou compromission.",
      "Commissions : le vendeur choisit le taux de chaque boutique entre 2 % et 25 % et doit le présenter avant l’autorisation. Les commissions sont calculées sur les ventes effectivement payées, après réductions et hors frais de livraison. Les commandes annulées ou remboursées ne génèrent aucune commission. Aucun revenu n’est garanti.",
      "Autonomie des vendeurs : chaque propriétaire reste libre d’accepter ou de refuser une collaboration, de limiter les autorisations et de les retirer. L’approbation VAlex ne donne automatiquement accès à aucune boutique.",
      "Contrôle du programme : VAlex peut demander des précisions, différer une décision ou suspendre/retirer l’accès au programme en cas d’informations fausses, de fraude, d’abus ou de non-respect des présentes règles."
    ];
    rules.forEach((rule,index) => add(rulesCard.body, make("p", (index+1)+". "+rule, "t-small")));
    add(rulesCard.body, make("p", "La commission et les permissions sont définies séparément pour chaque boutique ; l’acceptation de ces règles ne remplace jamais l’accord du vendeur.", "t-small"));

    const truthField = add(form, make("div", null, "valex-field field ambassador-check-field"));
    const truthRow = add(truthField, make("label", null, "check"));
    const truth = add(truthRow, make("input"));
    truth.type = "checkbox";
    truth.checked = saved.truthful_information === true;
    truth.required = true;
    add(truthRow, make("span", "Je certifie que les renseignements fournis sont exacts et que le compte social présenté m’appartient ou que je suis autorisé(e) à le représenter."));

    const termsField = add(form, make("div", null, "valex-field field ambassador-check-field"));
    const termsRow = add(termsField, make("label", null, "check"));
    const termsAccepted = add(termsRow, make("input"));
    termsAccepted.type = "checkbox";
    termsAccepted.checked = saved.partnership_rules_accepted === true && saved.partnership_rules_version === RULES_VERSION;
    termsAccepted.required = true;
    add(termsRow, make("span", "J’ai lu, compris et j’accepte les Règles de partenariat Ambassadeur VAlex. Je comprends qu’une candidature acceptée ne garantit ni partenariat avec une boutique ni revenu."));

    if (application?.review_note) message(form, "Précision demandée par VAlex : " + application.review_note, "warning");
    const timing = add(form, make("div", null, "valex-status info"));
    add(timing, make("strong", "Délais de réponse"));
    add(timing, make("p", "Après l’envoi, votre candidature sera examinée. La réponse sera envoyée à votre adresse e-mail, généralement en moins de 12 heures. Si des vérifications supplémentaires sont nécessaires, le traitement peut prendre environ 24 heures ou davantage. Pensez à vérifier aussi vos courriers indésirables.", "t-small"));
    add(timing, make("p", "En cas d’acceptation, un second e-mail vous indiquera comment installer l’application Ambassadeur VAlex.", "t-small"));

    const status = add(form, make("p", "", "t-small"));
    const draftValues = () => ({
      full_name: fullName.value,
      phone: phone.value,
      country: country.value,
      city: city.value,
      activity_category: category.value,
      platform: platform.value,
      handle: handle.value,
      profile_url: url.value,
      follower_count: followers.value,
      content_description: description.value,
      shop_search_status: shopStatus.value,
      shop_interest_name: shopName.value,
      preferred_shop_categories: Object.keys(shopCategories).filter(key => shopCategories[key].checked),
      posting_frequency: frequency.value,
      primary_partnership_objective: primaryObjective.value,
      collaboration_goal: goal.value,
      store_content_plan: goal.value,
      promotion_methods: Object.keys(methods).filter(key => methods[key].checked),
      truthful_information: truth.checked,
      partnership_rules_accepted: termsAccepted.checked,
      partnership_rules_version: termsAccepted.checked ? RULES_VERSION : ""
    });
    const persistDraft = () => {
      const stored = saveAmbassadorDraft(user?.id, draftValues());
      draftStatus.textContent = stored
        ? "Brouillon enregistré sur cet appareil pendant 7 jours."
        : "La sauvegarde locale n’est pas disponible sur cet appareil. Gardez cette page ouverte avant d’envoyer.";
    };
    form.addEventListener("input", event => {
      if (event.target && event.target.closest && event.target.closest(".field")) {
        clearAmbassadorFieldError(event.target, formErrorSummary);
      }
      persistDraft();
    });
    form.addEventListener("change", event => {
      if (event.target && event.target.closest && event.target.closest(".field")) {
        clearAmbassadorFieldError(event.target, formErrorSummary);
      }
      persistDraft();
    });
    const submit = add(form, make("button", application ? "Renvoyer ma candidature" : "Envoyer ma candidature", "btn btn--pri"));
    submit.type = "submit";
    form.addEventListener("submit", async event => {
      event.preventDefault();
      formErrorSummary.hidden = true;
      formErrorSummary.textContent = "";
      const fail = (input, text) => {
        reportAmbassadorFieldError(form, input, formErrorSummary, text);
        return false;
      };
      const normalizeField = input => {
        input.value = normalizeAmbassadorText(input.value);
        return input.value;
      };
      const cleanFullName = normalizeField(fullName);
      const cleanCountry = normalizeField(country);
      const cleanCity = normalizeField(city);
      const cleanHandle = normalizeField(handle).replace(/^@/, "");
      handle.value = cleanHandle;
      normalizeField(url);
      normalizeField(shopName);
      const cleanDescription = normalizeField(description);
      const cleanGoal = normalizeField(goal);

      if (!accountEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail)) {
        return fail(email, "Ajoutez une adresse e-mail valide à votre compte avant de postuler.");
      }
      if (cleanFullName.length < 2 || cleanFullName.length > 160) {
        return fail(fullName, "Indiquez votre nom complet (au moins 2 caractères utiles).");
      }
      if (phone.dataset.invalidPaste === "true" || !/^[0-9]{8}$/.test(phone.value)) {
        return fail(phone, "Entrez exactement 8 chiffres après le préfixe +509.");
      }
      if (cleanCountry.length < 2 || cleanCountry.length > 80) {
        return fail(country, "Indiquez votre pays de résidence.");
      }
      if (cleanCity.length < 2 || cleanCity.length > 100) {
        return fail(city, "Indiquez votre ville ou commune.");
      }
      if (!category.value) return fail(category, "Choisissez votre univers de contenu principal.");
      if (!platform.value) return fail(platform, "Choisissez votre réseau social principal.");
      if (!cleanHandle || cleanHandle.length > 100) return fail(handle, "Indiquez l’identifiant de votre compte social.");
      if (!description.value || cleanDescription.length < 20) {
        return fail(description, "Décrivez votre activité en au moins 20 caractères utiles.");
      }
      if (!/^\d+$/.test(String(followers.value || "").trim())) {
        return fail(followers, "Indiquez un nombre entier d’abonnés.");
      }
      const followerCount = Number(followers.value);
      if (!Number.isSafeInteger(followerCount) || followerCount < 0 || followerCount > 1000000000) {
        return fail(followers, "Le nombre d’abonnés doit être un nombre entier valide.");
      }
      let normalizedProfileUrl = "";
      try {
        normalizedProfileUrl = normalizeAmbassadorProfileUrl(url.value, platform.value, cleanHandle);
        url.value = normalizedProfileUrl;
      } catch (validationError) {
        return fail(url, validationError.message || "Vérifiez le lien de votre profil.");
      }

      const selectedMethods = Object.keys(methods).filter(key => methods[key].checked);
      const selectedShopCategories = Object.keys(shopCategories).filter(key => shopCategories[key].checked);
      if (!shopStatus.value) return fail(shopStatus, "Indiquez si vous avez déjà identifié une boutique.");
      if (!selectedShopCategories.length) return fail(shopCategories.mode, "Choisissez au moins un type de boutique que vous aimeriez parrainer.");
      if (selectedShopCategories.includes("all") && selectedShopCategories.length !== 1) {
        return fail(shopCategories.all, "Si vous choisissez toutes les catégories, désélectionnez les autres.");
      }
      if (!frequency.value) return fail(frequency, "Choisissez un rythme de publication réaliste.");
      if (!primaryObjective.value) return fail(primaryObjective, "Choisissez votre objectif principal de partenariat.");
      if (!cleanGoal || cleanGoal.length < 40) {
        return fail(goal, "Le plan doit contenir au moins 40 caractères utiles (les espaces répétés ne comptent pas).");
      }
      if (!selectedMethods.length) {
        return fail(methods.videos, "Sélectionnez au moins un format de promotion que vous pouvez réaliser.");
      }
      if (!truth.checked) return fail(truth, "Confirmez l’exactitude des renseignements et votre autorisation sur ce compte.");
      if (!termsAccepted.checked) {
        return fail(termsAccepted, "Vous devez accepter les Règles de partenariat Ambassadeur VAlex pour envoyer votre candidature.");
      }
      const invalidControl = form.querySelector(":invalid");
      if (invalidControl) {
        const messageText = invalidControl.validity.valueMissing
          ? "Ce champ est obligatoire."
          : "Vérifiez le format et la longueur de cette information.";
        return fail(invalidControl, messageText);
      }

      const payload = {
        full_name: cleanFullName,
        phone: "+509" + phone.value,
        country: cleanCountry,
        city: cleanCity,
        activity_category: category.value,
        platform: platform.value,
        handle: cleanHandle,
        profile_url: normalizedProfileUrl,
        follower_count: followerCount,
        content_description: cleanDescription,
        collaboration_goal: cleanGoal,
        promotion_methods: selectedMethods,
        shop_search_status: shopStatus.value,
        shop_interest_name: shopName.value,
        preferred_shop_categories: selectedShopCategories,
        product_interests: "",
        store_content_plan: cleanGoal,
        posting_frequency: frequency.value,
        primary_partnership_objective: primaryObjective.value,
        partnership_objectives: [primaryObjective.value],
        truthful_information: truth.checked,
        partnership_rules_accepted: termsAccepted.checked,
        partnership_rules_version: RULES_VERSION
      };
      submit.disabled = true;
      status.textContent = "Envoi sécurisé de votre candidature…";
      try {
        const { data: applicationId, error } = await client.rpc("influencer_ambassador_apply_v2", { p_payload: payload });
        if (error) throw error;
        clearAmbassadorDraft(user?.id);
        status.textContent = "Candidature envoyée. Surveillez votre boîte e-mail pour recevoir la décision de VAlex.";
        if (typeof applicationId === "string" && /^[0-9a-f-]{36}$/i.test(applicationId)) {
          try {
            await client.functions.invoke("valex-ambassador-review", {
              body: { application_id: applicationId }
            });
          } catch {
            // La candidature reste enregistrée et peut être examinée dans le QG.
          }
        }
        await showAmbassador();
      } catch (error) {
        const raw = String(error && error.message || "");
        const fieldError = /numéro de téléphone/i.test(raw) ? [phone, raw] :
          /nom complet/i.test(raw) ? [fullName, raw] :
          /pays de résidence/i.test(raw) ? [country, raw] :
          /ville ou commune/i.test(raw) ? [city, raw] :
          /décrivez votre activité/i.test(raw) ? [description, raw] :
          /objectif|contenus prévus/i.test(raw) ? [goal, raw] :
          /lien.*profil|plateforme/i.test(raw) ? [url, raw] : null;
        if (fieldError) fail(fieldError[0], humanError(error));
        else {
          formErrorSummary.textContent = "Impossible d’envoyer la candidature : " + humanError(error);
          formErrorSummary.hidden = false;
          status.textContent = "Vérifiez les informations puis réessayez.";
        }
        submit.disabled = false;
      }
    });
    return;
  }

  const stateCard = add(section.body, make("div", null, "stack"));
  add(stateCard, make("span", appStatusLabel(application.status), "badge"));
  const details = application.application_data && typeof application.application_data === "object"
    ? application.application_data : {};
  add(stateCard, make("p", "Plateforme : " + String(details.platform || (application.tiktok_handle ? "TikTok" : "—")), "t-small"));
  add(stateCard, make("p", "Compte : @" + String(details.handle || application.tiktok_handle || "—"), "t-small"));
  if (details.follower_count !== undefined) add(stateCard, make("p", "Audience déclarée : " + Number(details.follower_count).toLocaleString("fr-FR") + " abonnés", "t-small"));
  addProfileLink(stateCard, details.profile_url || application.profile_url, "Ouvrir le profil social");
  if (application.review_note) add(stateCard, make("p", "Note de VAlex : " + application.review_note, "t-small"));

  if (application.status === "pending") {
    message(stateCard, "Votre candidature a bien été reçue. La réponse sera envoyée à " + String(details.account_email || user?.email || "votre adresse e-mail") + " généralement en moins de 12 heures. Si des vérifications supplémentaires sont nécessaires, le délai peut atteindre 24 heures ou davantage. Pensez à vérifier vos courriers indésirables.", "info");
    return;
  }
  if (application.status === "suspended") {
    message(stateCard, "Les actions du programme sont suspendues. Contactez VAlex pour obtenir des précisions.", "warning");
    return;
  }
  if (application.status !== "approved") return;
  const responseEmail = String(details.account_email || user?.email || "votre adresse e-mail");
  if (application.approval_email_status === "accepted_by_provider") {
    message(stateCard, "Votre candidature est approuvée. Vérifiez votre boîte e-mail à l’adresse " + responseEmail + ", ainsi que vos courriers indésirables. Le service d’envoi a accepté le message contenant le lien d’installation d’Ambassadeur VAlex ; cela ne confirme pas encore son arrivée dans votre boîte.", "success");
  } else {
    message(stateCard, "Votre candidature est approuvée. L’envoi du lien d’installation à " + responseEmail + " n’est pas encore confirmé. Contactez l’assistance VAlex pour recevoir le lien officiel.", "warning");
  }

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
async function renderSellerAmbassadorControls(page, client, user, options = {}) {
  const shopsResult = await client.from("shops")
    .select("id,name")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (shopsResult.error) throw shopsResult.error;
  const shops = shopsResult.data || [];

  if (!options.accessOnly) {
    const installCard = card(
      page,
      "Application VAlex — Gestion des accès",
      "Retrouvez vos autorisations depuis une application installée sur votre téléphone. L’installation se fait une seule fois."
    );
    if (window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true) {
      add(installCard.body, make("p", "L’application est ouverte en mode installé sur cet appareil.", "t-small"));
    } else {
      const installLink = add(installCard.body, make("a", "Installer l’application", "btn btn--pri"));
      installLink.href = "/gestion-acces-install.html";
    }
  }

  if (!shops.length) {
    const emptyCard = card(page, "Mes boutiques", "Les boutiques que vous possédez apparaîtront ici.");
    add(emptyCard.body, make("p", "Aucune boutique disponible pour gérer des autorisations.", "t-small"));
    add(emptyCard.body, routeLink("#/devenir-vendeur", "Créer ma boutique", "Vous pourrez ensuite gérer les demandes de partenaires."));
    return;
  }

  const pendingResult = await client.rpc("influencer_seller_pending_requests");
  if (pendingResult.error) throw pendingResult.error;
  const pending = pendingResult.data || [];
  const cardRequests = card(
    page,
    "Demandes reçues pour mes boutiques",
    "Vous choisissez vous-même les droits accordés et le taux de commission. Le taux est libre entre 2,00 % et 25,00 % inclus ; aucune valeur n’est imposée."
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
    add(body, make("p",
      "Commission sur les ventes réellement payées : montant des produits après réductions, hors frais de livraison. Aucune commission sur les commandes annulées ou remboursées.",
      "t-small"
    ));
    const commissionRate = field(
      body,
      "Taux de commission que vous choisissez (%)",
      "ambassador-commission-rate-" + request.request_id,
      "number",
      "",
      "Entre 2 et 25"
    );
    commissionRate.min = "2";
    commissionRate.max = "25";
    commissionRate.step = "0.01";
    commissionRate.required = true;
    commissionRate.inputMode = "decimal";
    add(body, make("p", "Saisissez librement votre taux au centième entre 2,00 % et 25,00 %.", "t-small"));
    const note = field(body, "Note facultative", "ambassador-decision-note-" + request.request_id, "text", "", "Précision pour le partenaire");
    const feedback = add(body, make("p", "", "t-small"));
    const actions = add(body, make("div", null, "valex-actions"));
    const approve = add(actions, make("button", "Accorder les droits cochés", "btn btn--pri"));
    const reject = add(actions, make("button", "Refuser", "btn btn--danger"));
    async function decide(approved) {
      const chosen = approved
        ? permissions.filter(([key]) => checks[key].checked).map(([key]) => key)
        : [];
      let commissionRateBps = null;
      if (approved) {
        const percentage = Number(String(commissionRate.value || "").trim().replace(",", "."));
        const basisPoints = Math.round(percentage * 100);
        if (!Number.isFinite(percentage) || basisPoints < 200 || basisPoints > 2500 ||
            Math.abs(percentage * 100 - basisPoints) > 0.000001) {
          feedback.textContent = "Choisissez un taux compris entre 2,00 % et 25,00 %, avec au maximum deux décimales.";
          commissionRate.focus();
          return;
        }
        commissionRateBps = basisPoints;
      }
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
          p_commission_rate_bps: commissionRateBps,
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
        const decisionText = approved
          ? "Accès accordé. Taux choisi : " + (commissionRateBps / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " %."
          : "Demande refusée.";
        message(body, decisionText + notificationNote, "success");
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

  const permissionLabels = Object.fromEntries([
    ["products.read","Voir les produits"],
    ["products.create","Créer des produits"],
    ["products.update","Modifier des produits"],
    ["products.delete","Supprimer des produits"],
    ["media.manage","Gérer les photos"],
    ["metrics.views","Voir les statistiques"],
    ["orders.read","Voir les commandes sans montants"],
    ["orders.customer_name","Voir le nom du client"],
    ["shop.content.update","Modifier le contenu public"]
  ]);
  const permissionChoices = Object.entries(permissionLabels);
  const levelLabels = {
    publisher: "Publication de produits",
    manager: "Gestion de la boutique",
    extended: "Gestion étendue"
  };
  const statusLabels = { active: "Actif", suspended: "Suspendu", revoked: "Révoqué", expired: "Expiré" };

  for (const shop of shops) {
    const accessResult = await client.rpc("influencer_seller_access_management_list", { p_shop_id: shop.id });
    if (accessResult.error) throw accessResult.error;
    const accessCard = card(
      page,
      "Autorisations — " + (shop.name || "ma boutique"),
      "Seul le propriétaire décide des accès. Vous pouvez ajuster les droits autorisés ou révoquer un accès à tout moment. Les commissions déjà acquises et leur historique restent distincts."
    );
    const rows = accessResult.data || [];
    if (!rows.length) {
      add(accessCard.body, make("p", "Aucun accès délégué pour cette boutique.", "t-small"));
      continue;
    }
    rows.forEach(access => {
      const item = add(accessCard.body, make("article", null, "card"));
      const body = add(item, make("div", null, "card__b"));
      add(body, make("strong", access.influencer_public_name || "Partenaire VAlex"));
      add(body, make("p", "Niveau : " + (levelLabels[access.access_level] || "Non défini") + " · État : " + (statusLabels[access.access_status] || access.access_status || "Indisponible"), "t-small"));
      const currentPermissions = Array.isArray(access.permissions) ? access.permissions : [];
      add(body, make("p", currentPermissions.length
        ? "Droits actifs : " + currentPermissions.map(key => permissionLabels[key] || "Autorisation").join(" · ")
        : "Aucun droit actif.", "t-small"));
      if (access.influencer_bio) add(body, make("p", access.influencer_bio, "t-small"));
      (access.social_accounts || []).forEach(profile => {
        addProfileLink(body, profile.profile_url, String(profile.platform || "Réseau") + " · " + String(profile.handle || ""));
      });
      if (access.commission_rate_bps != null) {
        add(body, make("p", "Commission : " + (Number(access.commission_rate_bps) / 100).toLocaleString("fr-FR") + "%" +
          (access.commission_ends_at ? " · Fin : " + new Date(access.commission_ends_at).toLocaleDateString("fr-FR") : ""), "t-small"));
      }
      if (access.access_status !== "active") return;

      const requestedPermissions = Array.isArray(access.requested_permissions) ? access.requested_permissions : [];
      const editActions = add(body, make("div", null, "valex-actions"));
      const edit = add(editActions, make("button", "Modifier les autorisations", "btn"));
      edit.type = "button";
      edit.disabled = requestedPermissions.length === 0;
      if (!requestedPermissions.length) {
        add(body, make("p", "La demande initiale de ce partenariat n’est plus disponible. Vous pouvez toujours révoquer l’accès ; les nouveaux droits nécessitent une nouvelle demande.", "t-small"));
      }
      const revoke = add(editActions, make("button", "Révoquer l’accès", "btn btn--danger"));
      revoke.type = "button";

      const editor = add(body, make("section", null, "seller-access-editor stack"));
      editor.hidden = true;
      add(editor, make("p",
        "Activez ou retirez uniquement les autorisations demandées à l’origine. Pour ajouter un droit qui n’a pas été demandé, le partenaire devra soumettre une nouvelle demande. La consultation des produits reste obligatoire.",
        "t-small"
      ));
      const levelWrap = add(editor, make("div", null, "valex-field field"));
      const levelLabel = add(levelWrap, make("label", "Niveau d’accès"));
      levelLabel.htmlFor = "seller-access-level-" + access.access_id;
      const level = add(levelWrap, make("select"));
      level.id = levelLabel.htmlFor;
      for (const [value,label] of Object.entries(levelLabels)) {
        const option = add(level, make("option", label));
        option.value = value;
      }
      level.value = access.access_level || "publisher";

      const checks = {};
      const permissionBox = add(editor, make("div", null, "stack"));
      permissionChoices.forEach(([key,label]) => {
        const row = add(permissionBox, make("label", null, "check"));
        const input = add(row, make("input"));
        input.type = "checkbox";
        input.value = key;
        input.checked = currentPermissions.includes(key);
        input.disabled = !requestedPermissions.includes(key);
        checks[key] = input;
        add(row, make("span", label));
      });
      const note = field(editor, "Motif de la modification (facultatif)", "seller-access-note-" + access.access_id, "text", "", "Ex. : autoriser la préparation des commandes");
      const feedback = add(editor, make("p", "", "t-small"));
      const editorActions = add(editor, make("div", null, "valex-actions"));
      const save = add(editorActions, make("button", "Enregistrer les autorisations", "btn btn--pri"));
      save.type = "button";
      const cancel = add(editorActions, make("button", "Annuler", "btn"));
      cancel.type = "button";

      function syncPermissionAvailability() {
        const restricted = level.value === "publisher"
          ? ["orders.read","orders.customer_name","shop.content.update"]
          : level.value === "manager"
            ? ["shop.content.update"]
            : [];
        restricted.forEach(key => {
          if (checks[key]) {
            checks[key].checked = false;
            checks[key].disabled = true;
          }
        });
        permissionChoices.forEach(([key]) => {
          if (!restricted.includes(key)) checks[key].disabled = !requestedPermissions.includes(key);
        });
      }
      level.addEventListener("change", syncPermissionAvailability);
      syncPermissionAvailability();

      edit.addEventListener("click", () => {
        editor.hidden = !editor.hidden;
        if (!editor.hidden) {
          if (!requestedPermissions.length) {
            feedback.textContent = "La demande initiale n’est pas disponible pour cet ancien accès. Pour ajouter des droits, demandez une nouvelle demande au partenaire.";
          }
          editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
      cancel.addEventListener("click", () => {
        editor.hidden = true;
        feedback.textContent = "";
      });
      save.addEventListener("click", async () => {
        const chosen = permissionChoices.filter(([key]) => checks[key]?.checked).map(([key]) => key);
        if (!chosen.includes("products.read")) {
          feedback.textContent = "La consultation des produits est obligatoire.";
          return;
        }
        if (chosen.some(key => !requestedPermissions.includes(key))) {
          feedback.textContent = "Un droit sélectionné n’a pas été demandé initialement.";
          return;
        }
        if (level.value === "publisher" && chosen.some(key => ["orders.read","orders.customer_name","shop.content.update"].includes(key))) {
          feedback.textContent = "Le niveau Publication ne permet pas l’accès aux commandes ou la modification du contenu public.";
          return;
        }
        if (level.value === "manager" && chosen.includes("shop.content.update")) {
          feedback.textContent = "Le niveau Gestion ne permet pas de modifier le contenu public.";
          return;
        }
        if (chosen.includes("orders.customer_name") && !chosen.includes("orders.read")) {
          feedback.textContent = "L’affichage du nom du client nécessite aussi la consultation des commandes.";
          return;
        }
        save.disabled = true;
        feedback.textContent = "Enregistrement et application des nouveaux droits…";
        try {
          const result = await client.rpc("influencer_shop_access_adjust", {
            p_access_id: access.access_id,
            p_access_level: level.value,
            p_permissions: chosen,
            p_note: note.value.trim() || null
          });
          if (result.error) throw result.error;
          if (result.data !== true) throw new Error("Le serveur n’a pas confirmé la modification.");
          await showAmbassador();
        } catch (error) {
          feedback.textContent = "Modification impossible : " + humanError(error);
        } finally {
          save.disabled = false;
        }
      });

      revoke.addEventListener("click", async () => {
        if (!window.confirm("Révoquer immédiatement les autorisations de ce partenaire ? Il perdra l’accès à cette boutique. Les commissions déjà acquises et leur historique seront conservés.")) return;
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
        ? "Vous avez déjà pris une décision sur les autorisations. Vous pouvez les modifier ou les révoquer depuis votre espace de gestion."
        : "Invitation acceptée et boutique associée. Aucun accès n’est actif avant votre accord explicite sur les autorisations.", "success");
      const accessActions = add(linkedCard.body, make("div", null, "valex-actions"));
      const manageAccess = add(accessActions, make("a", "Gérer les autorisations", "btn btn--pri"));
      manageAccess.href = "#/gestion-acces";
      const installAccess = add(accessActions, make("a", "Installer l’application", "btn"));
      installAccess.href = "/gestion-acces-install.html";
      add(linkedCard.body, make("p", "L’application de gestion peut être installée une seule fois sur cet appareil. Vous retrouverez ensuite les autorisations de vos partenaires depuis son icône.", "t-small"));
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
  const accessOnly = accessManagementRoute();
  backHeader(accessOnly ? "Gestion des accès" : "Programme Ambassadeur");
  setCompteActive();
  host.replaceChildren();
  const page = add(host, make("div", null, accessOnly ? "valex-program-page valex-access-management-page" : "valex-program-page valex-ambassador-page"));
  const hero = add(page, make("div", null, "phead enter"));
  const logo = add(hero, make("img"));
  logo.src = accessOnly ? "/icon-192.png" : "/ambassador-icon.svg";
  logo.alt = accessOnly ? "Logo VAlex" : "Logo Ambassadeur VAlex";
  logo.width = 54;
  logo.height = 54;
  logo.style.cssText = "width:54px;height:54px;object-fit:contain;border-radius:14px;flex:0 0 auto";
  const headerText = add(hero, make("div", null, "phead__t"));
  add(headerText, make("h1", accessOnly ? "Gestion des accès" : "Programme Ambassadeur"));
  add(headerText, make("p", accessOnly ? "Gérez les autorisations accordées aux partenaires de vos boutiques. Modifiez leurs droits ou révoquez leur accès." : "Une candidature claire, un examen individuel et un espace réservé aux ambassadeurs approuvés.", "t-sub"));
  if (!client) {
    message(page, "Le service de compte n’est pas encore prêt. Rechargez la page.", "error");
    return;
  }
  const loading = add(page, make("div", accessOnly ? "Chargement de vos autorisations…" : "Chargement du programme…", "card card__b t-small"));
  try {
    const user = await getCurrentUser(client);
    if (!user) {
      loading.remove();
      const login = card(page, "Connexion requise", accessOnly
        ? "Connectez-vous à votre compte VAlex pour gérer les autorisations de vos boutiques."
        : "Connectez-vous à votre compte VAlex pour accéder à votre espace Ambassadeur.");
      login.body.appendChild(routeLink("#/compte", "Ouvrir mon compte VAlex", "Connexion et création de compte"));
      return;
    }
    let application = null;
    if (!accessOnly) {
      const result = await client.from("influencer_ambassador_applications")
        .select("id,tiktok_handle,profile_url,application_data,status,review_note,reviewed_at,approval_email_status,approval_email_sent_at,created_at")
        .eq("user_id", user.id).maybeSingle();
      if (result.error) throw result.error;
      application = result.data || null;
    }
    loading.remove();

    if (application?.status === "approved") {
      backHeader("Tableau de bord Ambassadeur");
      const heading = hero.querySelector("h1");
      if (heading) heading.textContent = "Tableau de bord Ambassadeur";
      const subtitle = hero.querySelector(".t-sub");
      if (subtitle) subtitle.textContent = "Votre accès est approuvé. Gérez votre activité et vos collaborations VAlex.";
    }
    if (!accessOnly) await renderAmbassadorSection(page, client, user, application);
    await renderSellerAmbassadorControls(page, client, user, { accessOnly });
    if (window.VAlexLocale) window.VAlexLocale.refresh();
  } catch (error) {
    loading.remove();
    message(page, "Le programme n’a pas pu être chargé : " + humanError(error), "error");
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
    const pageSelector = accessManagementRoute() ? ".valex-access-management-page" : ".valex-ambassador-page";
    window.setTimeout(() => {
      const host = rootView();
      if (host && !host.querySelector(pageSelector)) showAmbassador();
    }, 400);
    window.setTimeout(() => {
      const host = rootView();
      if (host && !host.querySelector(pageSelector)) showAmbassador();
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
