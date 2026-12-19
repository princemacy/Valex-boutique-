const PLATFORM_HOSTS = {
  tiktok: ["tiktok.com"],
  instagram: ["instagram.com"],
  youtube: ["youtube.com"],
  facebook: ["facebook.com", "fb.com"],
  twitch: ["twitch.tv"],
  x: ["x.com", "twitter.com"],
};

function cleanHandle(value) {
  return String(value || "").trim().replace(/^@/, "").toLowerCase();
}

function hostMatches(host, allowed) {
  return allowed.some(domain => host === domain || host.endsWith("." + domain));
}

export function validateAmbassadorProfile(platform, handle, profileUrl) {
  const key = String(platform || "").toLowerCase();
  const allowed = PLATFORM_HOSTS[key];
  if (!allowed) return { ok: false, reason: "Plateforme non prise en charge." };

  let url;
  try {
    url = new URL(String(profileUrl || "").trim());
  } catch {
    return { ok: false, reason: "Lien de profil illisible." };
  }
  if (url.protocol !== "https:" || !hostMatches(url.hostname.toLowerCase(), allowed) ||
      url.username || url.password || url.port) {
    return { ok: false, reason: "Le domaine du lien ne correspond pas à la plateforme choisie." };
  }

  const expected = cleanHandle(handle);
  if (!expected) return { ok: false, reason: "Identifiant social absent." };

  let parts;
  try {
    parts = decodeURIComponent(url.pathname).split("/").filter(Boolean);
  } catch {
    return { ok: false, reason: "Le chemin du profil contient un caractère invalide." };
  }

  const first = String(parts[0] || "");
  let candidate = "";
  if (key === "youtube") {
    if (parts.length === 1 && first.startsWith("@")) candidate = first.slice(1);
    else if (parts.length === 2 && ["channel", "c", "user"].includes(first.toLowerCase())) candidate = parts[1] || "";
  } else if (key === "facebook" && first.toLowerCase() === "profile.php") {
    candidate = parts.length === 1 ? (url.searchParams.get("id") || "") : "";
  } else if (key === "instagram" && first === "_u") {
    candidate = parts.length === 2 ? (parts[1] || "") : "";
  } else if (key === "tiktok") {
    candidate = parts.length === 1 && first.startsWith("@") ? first.slice(1) : "";
  } else {
    candidate = parts.length === 1 ? first : "";
  }

  const actual = cleanHandle(candidate);
  if (!actual || actual !== expected) {
    return { ok: false, reason: "Le nom d’utilisateur ne correspond pas au lien fourni." };
  }

  // Tracking parameters from profile-share links do not change the identity of the profile.
  // Keep only the Facebook profile ID when the platform uses profile.php?id=...
  if (key === "facebook" && first.toLowerCase() === "profile.php") {
    const id = url.searchParams.get("id");
    url.search = id ? "?id=" + encodeURIComponent(id) : "";
  } else {
    url.search = "";
  }
  url.hash = "";
  return { ok: true, normalizedUrl: url.toString(), normalizedHandle: expected };
}

function safeText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function decideAmbassadorReview({ application, searchResults, assessment }) {
  if (!application || typeof application !== "object") {
    return { status: "manual_review", confidence: null, summary_fr: "Dossier incomplet : vérification humaine nécessaire.", admin_notes_fr: "Données de candidature absentes.", evidence: [] };
  }
  const data = application.application_data && typeof application.application_data === "object"
    ? application.application_data : {};
  const profile = validateAmbassadorProfile(data.platform, data.handle, data.profile_url);
  const termsAccepted = data.partnership_rules_accepted === true &&
    data.partnership_rules_version === "2026-12-18-v2";
  const shopCategories = Array.isArray(data.preferred_shop_categories)
    ? data.preferred_shop_categories.filter(x => typeof x === "string").slice(0, 9) : [];
  const objectives = Array.isArray(data.partnership_objectives)
    ? data.partnership_objectives.filter(x => typeof x === "string").slice(0, 6) : [];
  const primaryObjective = String(data.primary_partnership_objective || "");
  const shopSearchStatus = String(data.shop_search_status || "");
  const campaignPlanReady = termsAccepted &&
    shopCategories.length > 0 &&
    objectives.includes(primaryObjective) &&
    ["not_yet", "identified_no_agreement", "contacted_waiting"].includes(shopSearchStatus) &&
    typeof data.store_content_plan === "string" &&
    data.store_content_plan.trim().length >= 40 &&
    ["monthly_2_3", "weekly_1_2", "weekly_3_4", "flexible"].includes(data.posting_frequency);
  const results = Array.isArray(searchResults) ? searchResults.slice(0, 8) : [];
  const evidence = results.map((result, index) => ({
    index,
    title: safeText(result?.title, 240),
    url: safeText(result?.url, 600),
    snippet: safeText(result?.content ?? result?.snippet, 900),
  })).filter(item => item.url || item.snippet);
  const confidence = Number(assessment?.confidence);
  const normalizedConfidence = Number.isFinite(confidence) && confidence >= 0 && confidence <= 1
    ? Number(confidence.toFixed(3)) : null;
  const summary = safeText(assessment?.summary_fr, 1200);
  const notes = safeText(assessment?.admin_notes_fr, 2500);
  const recommendation = String(assessment?.recommendation || "").toLowerCase();
  const profileMatch = assessment?.profile_match === true;
  const contentFit = assessment?.content_fit === true;
  const flags = Array.isArray(assessment?.risk_flags)
    ? assessment.risk_flags.map(x => safeText(x, 100)).filter(Boolean).slice(0, 8)
    : ["Réponse du modèle sans liste de risques valide."];

  const exactProfileEvidence = evidence.some(item => {
    try {
      const u = new URL(item.url);
      return profile.ok && u.protocol === "https:" &&
        u.hostname.toLowerCase() === new URL(profile.normalizedUrl).hostname.toLowerCase() &&
        u.pathname.replace(/\/+$/, "").toLowerCase() === new URL(profile.normalizedUrl).pathname.replace(/\/+$/, "").toLowerCase();
    } catch {
      return false;
    }
  });

  const noMaterialRisk = flags.length === 0;
  const canApprove = profile.ok &&
    campaignPlanReady &&
    results.length > 0 &&
    exactProfileEvidence &&
    profileMatch &&
    contentFit &&
    recommendation === "approve" &&
    normalizedConfidence !== null &&
    normalizedConfidence >= 0.92 &&
    noMaterialRisk;

  if (canApprove) {
    return {
      status: "approved",
      confidence: normalizedConfidence,
      summary_fr: summary || "Le profil public correspond au compte déclaré et le projet de collaboration est cohérent.",
      admin_notes_fr: notes || "Vérification automatique favorable. Aucune limite minimale d’abonnés n’a été appliquée.",
      evidence,
    };
  }

  const reasons = [];
  if (!profile.ok) reasons.push(profile.reason);
  if (!termsAccepted) reasons.push("L’acceptation de la version actuelle des règles de partenariat n’est pas enregistrée.");
  if (!shopCategories.length) reasons.push("Les catégories de boutiques à parrainer ne sont pas renseignées.");
  if (!objectives.length || !objectives.includes(primaryObjective)) reasons.push("L’objectif principal du partenariat est absent ou incohérent.");
  if (!["not_yet", "identified_no_agreement", "contacted_waiting"].includes(shopSearchStatus)) reasons.push("Le statut de recherche de boutique n’est pas renseigné.");
  if (typeof data.store_content_plan !== "string" || data.store_content_plan.trim().length < 40) {
    reasons.push("Le plan de contenu destiné aux boutiques partenaires est incomplet.");
  }
  if (!["monthly_2_3", "weekly_1_2", "weekly_3_4", "flexible"].includes(data.posting_frequency)) {
    reasons.push("Le rythme de publication proposé n’est pas renseigné.");
  }
  if (!exactProfileEvidence) reasons.push("Aucun résultat public ne confirme directement le profil indiqué.");
  if (!profileMatch) reasons.push("La correspondance entre le profil public et le compte déclaré n’est pas établie.");
  if (!contentFit) reasons.push("La cohérence du contenu et de l’objectif nécessite une vérification.");
  if (recommendation === "reject") reasons.push("Le modèle recommande un refus, qui doit être confirmé par un administrateur.");
  if (flags.length) reasons.push("Des signaux de risque ou des informations contradictoires nécessitent un examen humain.");
  if (normalizedConfidence === null || normalizedConfidence < 0.92) reasons.push("Le niveau de certitude ne permet pas une décision automatique.");
  return {
    status: "manual_review",
    confidence: normalizedConfidence,
    summary_fr: summary || "Des éléments du dossier ne peuvent pas être confirmés automatiquement.",
    admin_notes_fr: [notes, ...reasons].filter(Boolean).join(" ").slice(0, 3000) ||
      "Vérification humaine nécessaire. Aucun refus automatique n’a été prononcé.",
    evidence,
  };
}
