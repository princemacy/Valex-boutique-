export const SHOP_AUTO_APPROVE_MIN = 0.70;
export const SHOP_AUTO_REJECT_MIN = 0.97;

const REJECTION_FLAGS = new Set([
  "prohibited_goods",
  "illegal_drugs",
  "firearms_or_explosives",
  "tobacco_or_nicotine",
  "sexual_exploitation",
  "clear_scam",
  "fraudulent_activity",
  "explicit_counterfeit_sales",
]);

export function chooseShopReviewOutcome(value = {}) {
  const confidence = Number(value.confidence);
  const score = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0;
  const decision = String(value.decision || "").trim().toLowerCase();
  const flags = Array.isArray(value.risk_flags)
    ? value.risk_flags.map((x) => String(x || "").trim().toLowerCase())
    : [];
  const reason = String(value.reason || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);

  if (decision === "approve" && score >= SHOP_AUTO_APPROVE_MIN) {
    return { state: "approved", confidence: score, reason: reason || "Dossier commercial conforme.", riskFlags: flags };
  }

  if (decision === "reject" && score >= SHOP_AUTO_REJECT_MIN && flags.some((flag) => REJECTION_FLAGS.has(flag))) {
    return { state: "rejected", confidence: score, reason: reason || "Activité explicitement interdite par les règles VAlex.", riskFlags: flags };
  }

  return {
    state: "manual_review",
    confidence: score,
    reason: reason || "Le dossier présente un risque sérieux que seule l'équipe VAlex peut trancher.",
    riskFlags: flags,
  };
}
