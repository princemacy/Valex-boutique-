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
  let programs = host.querySelector("#valex-programs");
  if (!programs) {
    programs = make("div", null, "lcard enter valex-programs");
    programs.id = "valex-programs";
    const heading = make("div", null, "lrow valex-programs__heading");
    add(heading, make("span", "Programmes VAlex"));
    add(programs, heading);
    const anchor = host.querySelector(".tri");
    if (anchor) host.insertBefore(programs, anchor);
    else host.querySelector(".me").after(programs);
  }

  // Supprimer les anciennes lignes séparées « Pro acheteur » et « Pro vendeur »,
  // même si elles portent encore des paramètres historiques dans leur URL.
  const legacyProItems = [...host.querySelectorAll(".lcard a, .lcard button")].filter((item) => {
    if (item.closest("#valex-programs") === programs) return false;
    const href = item.getAttribute("href") || "";
    return /^#\/pro(?:[/?]|$)/i.test(href) ||
      /VAlex\s+Pro\s+(acheteur|vendeur)/i.test(item.textContent || "");
  });
  legacyProItems.forEach((item) => item.remove());

  // Une seule entrée ouvre l'écran VAlex Pro qui contient les deux onglets.
  const existingPro = programs.querySelector('a[href^="#/pro"]');
  const unifiedPro = routeLink("#/pro", "VAlex Pro", "Plans acheteur et vendeur");
  if (existingPro) existingPro.replaceWith(unifiedPro);
  else programs.appendChild(unifiedPro);
  if (!programs.querySelector('a[href="#/programme-ambassadeur"]')) {
    programs.appendChild(routeLink(
      "#/programme-ambassadeur",
      "Influenceur / Ambassadeur",
      "Candidature, collaborations et suivi",
      "★"
    ));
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
async function showAmbassador() {
  if (!ambassadorRoute()) return;
  const client = db();
  const host = rootView();
  if (!host) return;
  backHeader("Influenceur / Ambassadeur");
  setCompteActive();
  host.replaceChildren();
  const page = add(host, make("div", null, "valex-program-page"));
  const header = add(page, make("div", null, "phead enter"));
  const headerText = add(header, make("div", null, "phead__t"));
  add(headerText, make("h1", "Programme Influenceur & Ambassadeur"));
  add(headerText, make("p", "Prezante pwofil ou, voye kandidati ou epi suiv repons VAlex.", "t-sub"));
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
    const [applicationResult, socialResult] = await Promise.all([
      client.from("influencer_applications")
        .select("full_name,public_name,bio,content_categories,audience_country,audience_languages,audience_size_estimate,status,review_note,submitted_at")
        .eq("user_id", user.id).maybeSingle(),
      client.from("influencer_social_accounts")
        .select("platform,handle,profile_url,follower_count,verification_status")
        .eq("user_id", user.id)
    ]);
    if (applicationResult.error) throw applicationResult.error;
    if (socialResult.error) throw socialResult.error;
    const application = applicationResult.data || { status: "draft" };
    const socials = socialResult.data || [];
    const byPlatform = Object.fromEntries(socials.map((item) => [item.platform, item]));
    loading.remove();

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
let checkoutHoldPending = false;
async function showCheckoutHold() {
  if (!String(location.hash || "").startsWith("#/commander")) return;
  const host = rootView();
  if (!host || host.querySelector(".valex-checkout-hold") || checkoutHoldPending) return;
  checkoutHoldPending = true;

  const client = db();
  let reason = "Le paiement central VAlex n'est pas encore disponible dans cette version du parcours.";
  if (client) {
    try {
      const [flagResult, providerResult] = await Promise.all([
        client.from("app_settings").select("value").eq("key", "online_pay").maybeSingle(),
        client.from("payment_providers").select("mode,active").eq("code", "kobara").maybeSingle()
      ]);
      if (flagResult.error || providerResult.error) {
        reason = "VAlex ne peut pas vérifier l'état du paiement. Aucune commande ne sera envoyée.";
      } else if (!flagResult.data || flagResult.data.value !== "on") {
        reason = "Le paiement central VAlex est désactivé dans la configuration.";
      } else if (!providerResult.data || providerResult.data.active !== true) {
        reason = "Kobara n'est pas activé pour les paiements VAlex.";
      } else {
        reason = "La configuration Kobara est activée, mais ce formulaire n'est pas encore relié au nouveau flux de paiement groupé. Le paiement reste bloqué par sécurité.";
      }
    } catch (_) {
      reason = "L'état du paiement n'a pas pu être vérifié. Aucune commande ne sera envoyée.";
    }
  }

  if (!String(location.hash || "").startsWith("#/commander")) { checkoutHoldPending = false; return; }
  if (host.querySelector(".valex-checkout-hold")) { checkoutHoldPending = false; return; }
  host.replaceChildren();
  const page = add(host, make("div", null, "valex-program-page valex-checkout-hold"));
  const heading = add(page, make("div", null, "phead enter"));
  const title = add(heading, make("div", null, "phead__t"));
  add(title, make("h1", "Peman an poko disponib"));
  add(title, make("p", "Paiement non disponible pour le moment", "t-sub"));

  const status = card(page, "Pwoteksyon peman VAlex", "VAlex p ap konfime okenn kòmand pandan peman santral la poko pare.");
  message(status.body, reason, "warning");
  add(status.body, make("p", "Pa voye lajan dirèkteman bay yon vandè sou demann yon ekran VAlex. Sa pa ta yon peman pwoteje pa VAlex.", "t-small"));
  add(status.body, make("p", "Ne transférez pas d'argent directement au vendeur depuis ce parcours. Le paiement direct ne bénéficie pas de la protection du paiement central VAlex.", "t-small"));

  const methods = card(page, "Mwayen peman VAlex ki prevwa", "Yo ap parèt lè Kobara ak peman santral la aktive epi verifye.");
  for (const item of [
    ["MonCash", "/moncash.svg"],
    ["NatCash", "/natcash.svg"]
  ]) {
    const row = add(methods.body, make("div", null, "lrow"));
    const logo = add(row, make("img"));
    logo.src = item[1];
    logo.alt = item[0];
    logo.width = 34;
    logo.height = 34;
    logo.style.objectFit = "contain";
    add(row, make("span", item[0] + " · bientôt disponible"));
  }
  const back = add(page, make("a", "Retounen nan panyen", "btn btn--pri"));
  back.href = "#/panier";
  const backFr = add(page, make("p", "Retourner au panier. Vos articles y restent enregistrés.", "t-small"));
  backFr.style.marginTop = "10px";
  if (window.VAlexLocale) window.VAlexLocale.refresh();
  checkoutHoldPending = false;
}

function routeChanged() {
  if (String(location.hash || "").startsWith("#/commander")) {
    window.setTimeout(showCheckoutHold, 500);
    window.setTimeout(showCheckoutHold, 1400);
    return;
  }
  if (ambassadorRoute()) {
    window.setTimeout(() => {
      const host = rootView();
      if (host && !host.querySelector(".valex-program-page")) showAmbassador();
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
function observe() {
  enhanceAccount();
  enhanceDeliveryEditor();
  rewriteSetupText();
  if (String(location.hash || "").startsWith("#/commander")) showCheckoutHold();
}
const observer = new MutationObserver(observe);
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
