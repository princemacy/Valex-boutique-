const PIXABAY_LANGS = new Set([
  "cs", "da", "de", "en", "es", "fr", "id", "it", "hu", "nl",
  "no", "pl", "pt", "ro", "sk", "fi", "sv", "tr", "vi", "bg",
  "ru", "el", "ja", "ko", "zh",
]);

function textValue(value) {
  return String(value == null ? "" : value).normalize("NFKC").trim();
}

/**
 * Normalize a lookup key while keeping the original seller-facing spelling
 * separately. This function must never be used to overwrite display labels.
 */
export function normalizeProductTerm(value) {
  return textValue(value)
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’']/g, " ")
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/**
 * Pixabay does not accept Haitian Creole ("ht") as a lang parameter.
 * Keep the Creole phrase as q and use a supported search-language fallback.
 */
export function pixabayLanguageFor(locale) {
  const value = String(locale || "").toLowerCase().split(/[-_]/)[0];
  return PIXABAY_LANGS.has(value) ? value : "fr";
}

function cleanQuery(value) {
  return textValue(value).replace(/\s+/g, " ").slice(0, 100);
}

/**
 * Return a small deterministic query set to avoid unnecessary provider calls.
 * Exact brand/model terms have priority over generic aliases.
 */
export function buildProductImageQueries(product, maxQueries = 4) {
  const source = product || {};
  const brand = textValue(source.brand);
  const model = textValue(source.model);
  const canonical = textValue(source.canonicalName || source.canonical_name);
  const brandKey = normalizeProductTerm(brand);
  const canonicalKey = normalizeProductTerm(canonical);
  const candidates = [];

  // Never search a brand name by itself: a word such as "Countryside" can
  // return scenery instead of the product. Pair it with the product identity.
  if (brand && model) candidates.push(brand + " " + model);
  if (brand && canonical && !(" " + canonicalKey + " ").includes(" " + brandKey + " ")) {
    candidates.push(brand + " " + canonical);
  }
  if (canonical) candidates.push(canonical);

  const values = [
    ...(Array.isArray(source.verifiedAliases) ? source.verifiedAliases : []),
    ...(Array.isArray(source.aliases) ? source.aliases : []),
    ...(Array.isArray(source.translations) ? source.translations : []),
    ...(Array.isArray(source.searchTerms) ? source.searchTerms : []),
  ];

  for (const item of values) {
    const label = typeof item === "string"
      ? item
      : item && (item.term || item.label || item.value);
    if (label) candidates.push(String(label));
  }

  const seen = new Set();
  const result = [];
  const limit = Math.max(1, Math.min(6, Number(maxQueries) || 4));

  for (const raw of candidates) {
    const query = cleanQuery(raw);
    const key = normalizeProductTerm(query);
    if (!query || !key || seen.has(key)) continue;
    // A one-word brand is not a product query. Keep the full product name
    // and real aliases, but never send the brand alone to image providers.
    if (brandKey && key === brandKey) continue;
    seen.add(key);
    result.push(query);
    if (result.length >= limit) break;
  }

  return result;
}
function tokenSet(value) {
  return new Set(
    normalizeProductTerm(value)
      .split(" ")
      .filter((token) => token.length > 1),
  );
}

function containsPhrase(text, phrase) {
  if (!text || !phrase) return false;
  return (" " + text + " ").includes(" " + phrase + " ");
}

function candidateText(candidate) {
  const tags = Array.isArray(candidate?.tags)
    ? candidate.tags.map((tag) => typeof tag === "string" ? tag : tag?.name || "").join(" ")
    : String(candidate?.tags || "");

  return [
    candidate?.title,
    candidate?.description,
    candidate?.alt,
    candidate?.name,
    tags,
  ].filter(Boolean).join(" ");
}

/**
 * Scores searchable metadata only. This is not visual identity verification.
 * The caller must combine this evidence with image comparison and seller
 * confirmation before classifying a result as the exact product/model.
 */
export function scoreImageCandidate(candidate, product) {
  const source = product || {};
  const title = normalizeProductTerm(candidate?.title || candidate?.name || "");
  const allText = normalizeProductTerm(candidateText(candidate));
  const allTokens = tokenSet(allText);
  const canonical = normalizeProductTerm(source.canonicalName || source.canonical_name || "");
  const productTypeTerms = [
    ...(Array.isArray(source.productTypeTerms) ? source.productTypeTerms : []),
    ...(Array.isArray(source.searchTerms) ? source.searchTerms : []),
    canonical,
  ].flatMap((value) => [...tokenSet(value)]);
  const uniqueTypeTerms = [...new Set(productTypeTerms)].filter((token) => token.length > 2);
  const matchedTypeTerms = uniqueTypeTerms.filter((token) => allTokens.has(token));

  const brand = normalizeProductTerm(source.brand || "");
  const model = normalizeProductTerm(source.model || "");
  const brandMatch = Boolean(brand && containsPhrase(allText, brand));
  const modelExact = Boolean(model && containsPhrase(allText, model));
  const titleHasCanonical = Boolean(canonical && containsPhrase(title, canonical));

  let score = 0;
  if (modelExact) score += 45;
  if (brandMatch) score += 20;
  if (titleHasCanonical) score += 20;
  score += Math.min(15, matchedTypeTerms.length * 3);

  const metadataMatch = modelExact && (!brand || brandMatch)
    ? "model-reference"
    : brandMatch && matchedTypeTerms.length > 0
      ? "brand-family"
      : matchedTypeTerms.length > 0 || titleHasCanonical
        ? "product-type"
        : "weak";

  return {
    score: Math.min(100, score),
    brandMatch,
    modelExact,
    titleHasCanonical,
    matchedTypeTerms,
    metadataMatch,
    visualIdentityVerified: false,
  };
}

/**
 * Only visually checked images of the same product or product family may be
 * shown in product discovery. Generic illustrations, metadata-only matches
 * and unverified references are intentionally excluded.
 */
export function isProductImageCandidate(candidate) {
  const level = String(candidate?.match_level || "");
  const visualScore = Number(candidate?.visual_score);
  return (
    (level === "same_product_candidate" || level === "similar_product") &&
    Number.isFinite(visualScore) &&
    visualScore >= 38
  );
}

/**
 * Count at most one observation per seller account and concept. A database
 * uniqueness constraint must enforce the same policy; this helper also
 * protects analytics against duplicate rows.
 */
export function evaluateTermConsensus(observations, options = {}) {
  const minVoters = Math.max(2, Number(options.minVoters) || 5);
  const minShops = Math.max(2, Number(options.minShops) || 3);
  const minShare = Math.min(1, Math.max(0.5, Number(options.minShare) || 0.7));
  const uniqueVoters = new Map();

  for (const observation of Array.isArray(observations) ? observations : []) {
    const userId = String(observation?.userId || observation?.user_id || "").trim();
    const shopId = String(observation?.shopId || observation?.shop_id || "").trim();
    const term = textValue(observation?.selectedTerm || observation?.selected_term || "");
    const normalized = normalizeProductTerm(term);

    if (!userId || !shopId || !normalized || uniqueVoters.has(userId)) continue;
    uniqueVoters.set(userId, { userId, shopId, term, normalized });
  }

  const votesByTerm = new Map();
  for (const vote of uniqueVoters.values()) {
    const current = votesByTerm.get(vote.normalized) || {
      term: vote.term,
      normalized: vote.normalized,
      voters: 0,
      shops: new Set(),
    };
    current.voters += 1;
    current.shops.add(vote.shopId);
    votesByTerm.set(vote.normalized, current);
  }

  const totalVotes = uniqueVoters.size;
  const distinctShops = new Set([...uniqueVoters.values()].map((vote) => vote.shopId)).size;
  const ranked = [...votesByTerm.values()].sort((a, b) =>
    b.voters - a.voters || a.normalized.localeCompare(b.normalized)
  );
  const winner = ranked[0] || null;
  const winnerShare = totalVotes && winner ? winner.voters / totalVotes : 0;
  const winnerShops = winner ? winner.shops.size : 0;
  const verified = Boolean(
    winner &&
    totalVotes >= minVoters &&
    distinctShops >= minShops &&
    winnerShops >= minShops &&
    winnerShare >= minShare
  );

  return {
    verified,
    canonicalTerm: verified ? winner.term : null,
    suggestedTerm: winner?.term || null,
    totalVotes,
    distinctShops,
    winningVotes: winner?.voters || 0,
    winningShops: winnerShops,
    winnerShare: Number(winnerShare.toFixed(4)),
    threshold: { minVoters, minShops, minShare },
  };
}
