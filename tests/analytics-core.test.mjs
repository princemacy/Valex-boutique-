import test from "node:test";
import assert from "node:assert/strict";
import {
  buildClientAnalyticsContext,
  classifyAIAgent,
  isAIDocumentRequest,
  publicPageCategory,
  referrerHost,
  routeNameFromHash,
  routeNameFromHref
} from "../site/analytics-core.mjs";

test("les routes SPA sont ramenées à des catégories sans identifiant", () => {
  assert.equal(routeNameFromHash("#/"), "home");
  assert.equal(routeNameFromHash("#/produit/11111111-1111-4111-8111-111111111111?source=qr"), "product");
  assert.equal(routeNameFromHash("#/boutique/ma-boutique"), "shop");
  assert.equal(routeNameFromHash("#/compte?tab=profil"), "account");
  assert.equal(routeNameFromHref("#/panier"), "cart");
  assert.equal(routeNameFromHref("https://valexboutique.store/#/commandes?id=secret"), "orders");
});

test("le contexte humain reste grossier et ne révèle pas le modèle matériel", () => {
  const context = buildClientAnalyticsContext({
    userAgent: "Mozilla/5.0 (Linux; Android 15; SM-G998U1) AppleWebKit/537.36 Chrome/131.0.0.0 SamsungBrowser/28.0 Mobile Safari/537.36",
    platform: "Android",
    mobile: true,
    width: 412,
    language: "fr-HT"
  });
  assert.deepEqual(context, {
    device_class: "phone",
    platform_family: "android",
    browser_family: "samsung_internet",
    viewport_class: "small",
    language: "fr"
  });
  assert.equal(Object.hasOwn(context, "device_model"), false);
  assert.equal(Object.hasOwn(context, "user_agent"), false);
});

test("la provenance conserve uniquement l'hôte et distingue le trafic direct", () => {
  assert.equal(referrerHost("", "valexboutique.store"), "direct");
  assert.equal(referrerHost("https://valexboutique.store/catalogue?email=a@b.test", "valexboutique.store"), "internal");
  assert.equal(referrerHost("https://example.org/path?token=secret", "valexboutique.store"), "example.org");
  assert.equal(referrerHost("https://random.customer.example.org/path?id=secret", "valexboutique.store"), "example.org");
  assert.equal(referrerHost("https://shop.valexboutique.store/path", "valexboutique.store"), "internal");
  assert.equal(referrerHost("https://192.0.2.10/path", "valexboutique.store"), "external");
  assert.equal(referrerHost("https://store.customer.example.co.uk/path", "valexboutique.store"), "example.co.uk");
});

test("les crawlers OpenAI et Perplexity sont étiquetés sans inventer un modèle", () => {
  assert.deepEqual(classifyAIAgent("Mozilla/5.0 compatible; GPTBot/1.4"), {
    agent: "openai_gptbot",
    accessMode: "training_crawl",
    evidence: "user_agent_claim",
    cloudflareCategory: null
  });
  assert.equal(classifyAIAgent("Mozilla/5.0 compatible; OAI-SearchBot/1.4").accessMode, "ai_search_crawl");
  assert.equal(classifyAIAgent("Mozilla/5.0 compatible; ChatGPT-User/1.0").accessMode, "user_triggered_fetch");
  assert.equal(classifyAIAgent("Mozilla/5.0 compatible; ClaudeBot/1.0").accessMode, "training_crawl");
  assert.equal(classifyAIAgent("Mozilla/5.0 compatible; Claude-SearchBot/1.0").accessMode, "ai_search_crawl");
  assert.equal(classifyAIAgent("Mozilla/5.0 compatible; Claude-User/1.0").accessMode, "user_triggered_fetch");
  assert.equal(classifyAIAgent("Mozilla/5.0 compatible; PerplexityBot/1.0").agent, "perplexity_bot");
  assert.equal(classifyAIAgent("Mozilla/5.0 compatible; Perplexity-User/1.0").accessMode, "user_triggered_fetch");
  assert.equal(classifyAIAgent("Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36"), null);
});

test("les catégories Cloudflare vérifiées sont distinguées des simples déclarations User-Agent", () => {
  const verified = classifyAIAgent("Mozilla/5.0", {
    verifiedBotCategory: "AI Assistant",
    botManagement: { verifiedBot: true }
  });
  assert.deepEqual(verified, {
    agent: "cloudflare_verified_ai_agent",
    accessMode: "user_triggered_assistant",
    evidence: "cloudflare_verified",
    cloudflareCategory: "AI Assistant"
  });
  assert.equal(classifyAIAgent("Mozilla/5.0", {
    verifiedBotCategory: "Search Engine Crawler",
    botManagement: { verifiedBot: true }
  }), null);
});

test("les journaux de robots ne gardent qu'une catégorie de page publique", () => {
  assert.equal(publicPageCategory("valexboutique.store", "/"), "home");
  assert.equal(publicPageCategory("confidentialite.valexboutique.store", "/"), "legal");
  assert.equal(publicPageCategory("valexboutique.store", "/p/11111111-1111-4111-8111-111111111111"), "product");
  assert.equal(publicPageCategory("valexboutique.store", "/b/ma-boutique"), "shop");
  assert.equal(publicPageCategory("valexboutique.store", "/llms.txt"), "llms");
  assert.equal(publicPageCategory("valexboutique.store", "/api/private?token=secret"), null);
  assert.equal(publicPageCategory("valexboutique.store", "/p/secret-token"), null);
});

test("les requêtes d'agent enregistrées sont des documents GET ou HEAD", () => {
  assert.equal(isAIDocumentRequest("GET"), true);
  assert.equal(isAIDocumentRequest("HEAD"), true);
  assert.equal(isAIDocumentRequest("POST"), false);
  assert.equal(isAIDocumentRequest("DELETE"), false);
});
