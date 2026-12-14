// Helpers purs du tableau de bord IA Acheteur.
// Les montants et statuts proviennent exclusivement des réponses serveur.
export function getBuyerCreditBalance(response) {
  const balances = Array.isArray(response?.balances) ? response.balances : [];
  return balances
    .filter((entry) => entry?.side === "buyer" && entry?.kind === "chat")
    .reduce((total, entry) => {
      const remaining = Number(entry?.remaining);
      return total + (Number.isFinite(remaining) && remaining > 0 ? remaining : 0);
    }, 0);
}

export function getBuyerCosts(costs) {
  if (!Array.isArray(costs)) return [];
  return costs
    .filter((entry) => entry?.side === "buyer" && entry?.kind === "chat")
    .map((entry) => ({
      code: String(entry.code || ""),
      label: String(entry.label || "Opération IA"),
      minimum: entry.cost_min == null || entry.cost_min === "" ? Number.NaN : Number(entry.cost_min),
      maximum: entry.cost_max == null || entry.cost_max === "" ? Number.NaN : Number(entry.cost_max),
    }))
    .filter((entry) =>
      Number.isFinite(entry.minimum) &&
      Number.isFinite(entry.maximum) &&
      entry.minimum >= 0 &&
      entry.maximum >= entry.minimum
    );
}

export function buildUsageSnapshot(conversations, messages, totalMessages = null) {
  const rows = Array.isArray(conversations) ? conversations : [];
  const entries = Array.isArray(messages) ? messages : [];
  const latest = rows.reduce((value, conversation) => {
    const time = Date.parse(conversation?.updated_at || "");
    return Number.isFinite(time) && time > value ? time : value;
  }, 0);
  return {
    conversations: rows.length,
    userMessages: entries.filter((entry) => entry?.role === "user").length,
    assistantMessages: entries.filter((entry) => entry?.role === "assistant").length,
    messages: Number.isInteger(totalMessages) && totalMessages >= 0 ? totalMessages : null,
    latestActivity: latest ? new Date(latest).toISOString() : null,
  };
}

export function buildBuyerAIExport({
  generatedAt,
  plan,
  credits,
  usage,
  conversations,
  messages,
}) {
  return {
    schema: "valex.ai-buyer.export.v1",
    generated_at: generatedAt || new Date().toISOString(),
    scope: {
      included: [
        "Conversations actives retournées par le Hub IA (maximum 80, conformément à son historique actuel).",
        "Jusqu’aux 60 derniers messages accessibles par conversation.",
        "Solde acheteur et statut de plan effectivement lus auprès du serveur.",
      ],
      excluded: [
        "Mémoire et préférences personnelles : aucun contrat de lecture client confirmé dans le dépôt.",
        "Alertes de prix, produits surveillés et historique des prix : aucun contrat de lecture confirmé.",
        "Historique détaillé des mouvements de crédits : aucun flux client de lecture confirmé.",
        "Réglages de comportement, voix et notifications spécifiques à l’IA : aucun contrat client confirmé.",
        "Pièces jointes binaires : seules les métadonnées enregistrées dans les messages sont exportées.",
      ],
      completeness: "partial",
    },
    account: {
      plan: plan ?? null,
      buyer_credits_available: credits == null || !Number.isFinite(Number(credits)) ? null : Number(credits),
    },
    usage: usage || null,
    conversations: Array.isArray(conversations) ? conversations : [],
    messages: Array.isArray(messages) ? messages : [],
  };
}
