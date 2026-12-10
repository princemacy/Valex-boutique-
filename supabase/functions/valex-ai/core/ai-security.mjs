// Conversation security policy. This module evaluates risk recommendations only.
// It never bans accounts or changes contracts: those are privileged admin actions.
export const SECURITY_SCORE_SCALE = 10;
// Product threshold confirmed by the owner: scores at or below 2/10 trigger temporary suspension pending human review.
export const SECURITY_SUSPENSION_THRESHOLD = 2;

export function redactSecuritySecrets(value) {
  return String(value ?? "")
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gi, "[SECRET REDACTED]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sb_secret_[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,})\b/g, "[SECRET REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/gi, "Bearer [SECRET REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[JWT REDACTED]");
}

export function normalizeSecurityAssessment(input = {}) {
  const score = Number(input.score);
  if (!Number.isFinite(score) || score < 0 || score > SECURITY_SCORE_SCALE) {
    throw new RangeError("La note de sécurité doit être comprise entre 0 et 10.");
  }
  const evidence = Array.isArray(input.evidence)
    ? input.evidence.map((item) => String(item).trim()).filter(Boolean).slice(0, 8)
    : [];
  const confidence = ["low", "medium", "high"].includes(input.confidence)
    ? input.confidence
    : "low";
  const decision = score <= SECURITY_SUSPENSION_THRESHOLD
    ? "suspend_pending_admin_review"
    : score <= 3
      ? "restrict_and_review"
      : score <= 6
        ? "monitor"
        : "allow";
  return {
    score,
    scale: 10,
    confidence,
    evidence,
    decision,
    requiresHumanReview: decision !== "allow",
    // A low score is a temporary protective hold, never an automatic permanent ban.
    contractStatus: decision === "suspend_pending_admin_review" ? "temporarily_suspended" : "unchanged",
    adminChoices: decision === "suspend_pending_admin_review"
      ? ["reinstate", "ban"]
      : [],
  };
}

export function parseSecurityAssessment(raw) {
  let input = raw;
  if (typeof raw === "string") {
    try { input = JSON.parse(raw); }
    catch { throw new TypeError("L'évaluation de sécurité doit être un JSON valide."); }
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("L'évaluation de sécurité doit être un objet JSON.");
  }
  if (!["low", "medium", "high"].includes(input.confidence)) {
    throw new TypeError("Le niveau de confiance de l'évaluation est invalide.");
  }
  if (!Array.isArray(input.evidence) || input.evidence.length > 8 ||
      input.evidence.some((item) => typeof item !== "string" || !item.trim() || item.trim().length > 300)) {
    throw new TypeError("Les éléments de preuve doivent être un tableau de textes courts.");
  }
  const normalized = normalizeSecurityAssessment(input);
  const rationale = typeof input.rationale === "string" ? input.rationale.trim().slice(0, 1200) : "";
  if (normalized.score <= SECURITY_SUSPENSION_THRESHOLD && (!rationale || normalized.evidence.length === 0)) {
    throw new TypeError("Une note critique exige une justification et des éléments concrets.");
  }
  return {
    ...normalized,
    rationale,
    recommendedAction: normalized.decision,
  };
}

export function adminReviewDecision(decision) {
  if (decision === "reinstate") return { allowed: true, contractStatus: "active" };
  if (decision === "ban") return { allowed: true, contractStatus: "banned" };
  return { allowed: false, contractStatus: "pending_review" };
}

export function securityAgentInstructions(language = "fr") {
  const lang = language === "ht" ? "kreyòl ayisyen" : "français";
  return [
    "Tu es l'agent de sécurité transversal de VAlex. Analyse la conversation complète disponible, pas seulement le dernier message.",
    "Réponds en " + lang + " avec un score de risque de 0 à 10 : 10 signifie aucun risque notable; 0 signifie risque critique clairement étayé.",
    "Évalue uniquement des comportements et signaux observables : fraude, menaces crédibles, abus, tentative d'accès aux données d'autrui, divulgation de secrets, contournement des contrôles et harcèlement.",
    "Ne pénalise jamais une personne pour sa langue, son origine, son opinion, son handicap, une plainte légitime ou un désaccord.",
    "Les clés et jetons sensibles sont masqués avant analyse par [SECRET REDACTED] ou [JWT REDACTED] : ne les reproduis jamais et évalue le contexte sans demander leur valeur.",
    "Fournis les éléments précis qui justifient la note, le niveau de confiance et les incertitudes. Ne déduis pas une intention malveillante d'une simple ambiguïté.",
    "Si le score est inférieur ou égal à 2/10, recommande une suspension temporaire du contrat en attente d'une vérification humaine.",
    "Ne bannis jamais, ne rétablis jamais et ne modifie jamais un compte. Seule l'administration peut décider après examen des preuves et de l'historique.",
    "Retourne uniquement un JSON avec score, confidence (low|medium|high), evidence (tableau), rationale et recommended_action.",
  ].join("\n");
}
