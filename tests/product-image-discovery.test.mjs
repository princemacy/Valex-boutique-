import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProductImageQueries,
  isProductImageCandidate,
  evaluateTermConsensus,
  normalizeProductTerm,
  pixabayLanguageFor,
  scoreImageCandidate,
} from "../supabase/functions/valex-ai/core/product-image-discovery.mjs";

test("term normalization handles Haitian Creole accents, apostrophes and punctuation", () => {
  assert.equal(normalizeProductTerm("  Bwat  telefòn — pou timoun! "), "bwat telefon pou timoun");
  assert.equal(normalizeProductTerm("Kouto demaraj"), "kouto demaraj");
  assert.equal(normalizeProductTerm("l’ouvre-boîte"), "l ouvre boite");
});

test("Pixabay language mapping never sends unsupported Haitian Creole code", () => {
  assert.equal(pixabayLanguageFor("ht"), "fr");
  assert.equal(pixabayLanguageFor("ht-HT"), "fr");
  assert.equal(pixabayLanguageFor("fr"), "fr");
  assert.equal(pixabayLanguageFor("en-US"), "en");
  assert.equal(pixabayLanguageFor("unknown"), "fr");
});

test("query expansion prefers exact model, then canonical name and unique aliases", () => {
  const queries = buildProductImageQueries({
    brand: "Samsung",
    model: "Galaxy A15",
    canonicalName: "Téléphone Samsung Galaxy A15",
    verifiedAliases: ["telefòn Samsung", "Samsung Galaxy A15", "Téléphone Samsung"],
    translations: ["Samsung smartphone"],
  });

  assert.deepEqual(queries, [
    "Samsung Galaxy A15",
    "Téléphone Samsung Galaxy A15",
    "telefòn Samsung",
    "Téléphone Samsung",
  ]);
  assert.ok(queries.every((query) => query.length <= 100));
});

test("a brand name is never searched alone when the product name is known", () => {
  const queries = buildProductImageQueries({
    brand: "Countryside",
    canonicalName: "Carrot Complexion Soap",
    searchTerms: ["Countryside", "carrot soap", "savon carotte"],
  });
  assert.equal(queries[0], "Countryside Carrot Complexion Soap");
  assert.ok(queries.includes("Carrot Complexion Soap"));
  assert.ok(!queries.includes("Countryside"));
  assert.ok(queries.every((query) => query.length <= 100));
});

test("only visually confirmed product images can be included in product results", () => {
  assert.equal(isProductImageCandidate({ match_level: "same_product_candidate", visual_score: 84 }), true);
  assert.equal(isProductImageCandidate({ match_level: "similar_product", visual_score: 50 }), true);
  assert.equal(isProductImageCandidate({ match_level: "illustration_only", visual_score: 99 }), false);
  assert.equal(isProductImageCandidate({ match_level: "metadata_only", visual_score: 92 }), false);
  assert.equal(isProductImageCandidate({ match_level: "unverified_reference", visual_score: 90 }), false);
  assert.equal(isProductImageCandidate({ match_level: "similar_product", visual_score: 20 }), false);
  assert.equal(isProductImageCandidate({ match_level: "similar_product", visual_score: null }), false);
});

test("text-based new-product search also returns only visually reviewed product images", () => {
  assert.match(edge, /async function visuallyRankTextCandidates/);
  assert.match(edge, /image-search-text-v2\|product-only\|/);
  assert.match(edge, /images = \(await visuallyRankTextCandidates/);
  assert.match(edge, /\.filter\(isProductImageCandidate\)/);
  assert.match(publication, /Aucun produit correspondant n’a passé le contrôle visuel/);
  assert.match(publication, /Produit de la même famille · modèle à vérifier/);
  assert.match(publication, /var productImages = \\(Array\\.isArray\\(data\\.images\\)/);
  assert.match(publication, /productImages\\.slice\\(0, 12\\)/);
});

test("candidate metadata score rewards exact brand/model evidence but is not visual proof", () => {
  const product = {
    brand: "Samsung",
    model: "Galaxy A15",
    canonicalName: "Samsung Galaxy A15 smartphone",
    searchTerms: ["smartphone", "telephone portable"],
  };
  const exact = scoreImageCandidate({
    title: "Samsung Galaxy A15 smartphone",
    tags: ["Samsung", "Galaxy A15", "mobile"],
  }, product);
  const generic = scoreImageCandidate({
    title: "smartphone generic photo",
    tags: ["phone"],
  }, product);

  assert.ok(exact.score > generic.score);
  assert.equal(exact.metadataMatch, "model-reference");
  assert.equal(exact.visualIdentityVerified, false);
});

test("term consensus requires enough independent sellers and shops", () => {
  const observations = [
    { userId: "u1", shopId: "s1", selectedTerm: "Kouto demaraj" },
    { userId: "u2", shopId: "s2", selectedTerm: "Kouto demaraj" },
    { userId: "u3", shopId: "s3", selectedTerm: "Kouto demaraj" },
    { userId: "u4", shopId: "s4", selectedTerm: "Kouto demaraj" },
    { userId: "u5", shopId: "s5", selectedTerm: "Ouvre-boîte" },
  ];
  const result = evaluateTermConsensus(observations);

  assert.equal(result.verified, true);
  assert.equal(result.canonicalTerm, "Kouto demaraj");
  assert.equal(result.totalVotes, 5);
  assert.equal(result.distinctShops, 5);
  assert.equal(result.winnerShare, 0.8);
});

test("repeated votes from one account cannot create a majority", () => {
  const observations = [
    { userId: "u1", shopId: "s1", selectedTerm: "Kouto demaraj" },
    { userId: "u1", shopId: "s1", selectedTerm: "Kouto demaraj" },
    { userId: "u1", shopId: "s1", selectedTerm: "Kouto demaraj" },
    { userId: "u2", shopId: "s2", selectedTerm: "Ouvre-boîte" },
    { userId: "u3", shopId: "s3", selectedTerm: "Ouvre-boîte" },
  ];
  const result = evaluateTermConsensus(observations);

  assert.equal(result.totalVotes, 3);
  assert.equal(result.verified, false);
  assert.equal(result.canonicalTerm, null);
});

test("consensus cannot be declared from many accounts in one shop", () => {
  const observations = ["u1", "u2", "u3", "u4", "u5"].map((userId) => ({
    userId,
    shopId: "same-shop",
    selectedTerm: "Bwat telefòn",
  }));

  assert.equal(evaluateTermConsensus(observations).verified, false);
});


import { readFileSync } from "node:fs";
const edge = readFileSync(new URL("../supabase/functions/valex-image-discovery/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261226170000_product_image_discovery.sql", import.meta.url), "utf8");
const luma = readFileSync(new URL("../site/ai-hub.js", import.meta.url), "utf8");
const publication = readFileSync(new URL("../site/publication-2-etapes.js", import.meta.url), "utf8");

test("real discovery endpoint covers all actions and keeps provider keys server-side", () => {
  for (const action of ['"analyze"', '"confirm"', '"enhance"', '"enhance_original"', '"search_text"', '"prepare_pixabay_illustration"']) assert.ok(edge.includes(action));
  assert.match(edge, /admin\.rpc\("vault_get"/);
  assert.match(edge, /https:\/\/pixabay\.com\/api\//);
  assert.match(edge, /https:\/\/google\.serper\.dev\/images/);
  assert.match(edge, /https:\/\/api\.openverse\.org\/v1\/images\//);
  assert.match(edge, /reserve_product_image_discovery/);
  assert.match(edge, /searchProductByText/);
  assert.match(edge, /createPixabayProductComposite/);
  assert.match(edge, /rights_state: "unknown_rights"/);
  assert.match(edge, /daily_search_limit/);
  assert.match(edge, /createIllustrationPreview/);
  assert.doesNotMatch(edge, /FLUX|sellerPhotoEdit|three_variants|new_scene/);
});

test("seller naming is unique per account and consensus requires independent shops", () => {
  assert.match(migration, /unique \(concept_id, user_id\)/i);
  assert.match(edge, /total >= 5 && winningShops >= 3 && share >= 0\.7/);
  assert.match(edge, /already_answered/);
  assert.match(edge, /status: summary\.verified \? "verified" : "provisional"/);
});

test("image search data is private, cached and rate-limited", () => {
  for (const table of [
    "product_image_concepts",
    "product_image_term_votes",
    "product_image_search_cache",
    "product_image_discovery_usage",
  ]) assert.ok(migration.includes(table));
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /grant all on public\.product_image_search_cache to service_role/i);
  assert.match(migration, /reserve_product_image_discovery/);
  assert.match(edge, /24 \* 60 \* 60 \* 1000/);
});

test("Luma search and photo retouch are separate, functional actions", () => {
  const sendStart = luma.indexOf("async function sendMessage(text)");
  const sendEnd = luma.indexOf("async function loadMessages", sendStart);
  const sendBody = luma.slice(sendStart, sendEnd);
  assert.ok(sendStart >= 0 && sendEnd > sendStart);
  assert.match(sendBody, /body\.photo_action = photoActionFor\(question\)/);
  assert.match(sendBody, /client\(\)\.functions\.invoke\(AI_ENDPOINT, \{ body \}\)/);
  assert.doesNotMatch(sendBody, /startImageDiscovery/);
  assert.match(luma, /appendDiscoveryButton\(preview, "Identifier et rechercher"/);
  assert.match(luma, /Cette photo reste trop volumineuse après compression/);
  assert.match(luma, /decodePhotoSource\(file\)/);
  assert.match(luma, /pendingDraftAssistant/);
  assert.match(luma, /Photo jointe :/);
  assert.match(edge, /ImageScript|from "npm:imagescript/);
  assert.match(edge, /ILLUSTRATION EXTERNE/);
  assert.doesNotMatch(luma, /Ouvrir la source|Pixabay ·|Openverse ·|Google Images ·/);
});

test("Google results are never treated as licensed or silently imported", () => {
  assert.match(edge, /license: "Non vérifiée"/);
  assert.match(edge, /rights_state: "unknown_rights"/);
  assert.match(edge, /Pixabay Content License/);
  assert.match(edge, /ILLUSTRATION EXTERNE/);
  assert.doesNotMatch(edge, /admin\.from\("product_images"\)\.insert/);
});


test("shared providers are rate-limited independently of each seller's daily quota", () => {
  assert.match(migration, /product_image_provider_usage/);
  assert.match(migration, /reserve_product_image_provider_request/);
  assert.match(migration, /reserve_product_image_provider_request/);
  assert.match(edge, /p_provider: "pixabay", p_limit: 80/);
  assert.match(edge, /p_provider: "google_images", p_limit: 30/);
  assert.match(edge, /p_provider: "gemini_vision", p_limit: 40/);
  assert.match(edge, /visuallyRankProductCandidates/);
  assert.match(edge, /\.filter\(isProductImageCandidate\)/);
  assert.match(edge, /image-search-v2\|product-only\|/);
});

test("visual ranking cache is tied to the exact uploaded source image", () => {
  assert.match(edge, /const imageFingerprint = await sha\(image\)/);
  assert.match(edge, /image-search-v2\|product-only\|.*imageFingerprint/);
});

test("Luma discovery remains available to a new account without a shop", () => {
  assert.match(edge, /const shop = await resolveShop\(user\.id\)/);
  assert.doesNotMatch(edge, /if \(!shop\) return respond\(req/);
  assert.match(migration, /shop_id uuid references public\.shops\(id\) on delete set null/);
});
