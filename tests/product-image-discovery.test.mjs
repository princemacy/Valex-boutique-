import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProductImageQueries,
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
