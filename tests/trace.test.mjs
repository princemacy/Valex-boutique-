import test from "node:test";
import assert from "node:assert/strict";
import {
  classify, device, buildTrace, shouldTraceNotFound, shouldTraceBotPage, sameOriginTelemetry
} from "../server/trace.mjs";

const A = "Mozilla/5.0 (Linux; Android 14; SM-S908B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
const HTML = { accept: "text/html,application/xhtml+xml" };

test("classification des robots connus et des navigateurs humains", () => {
  assert.equal(classify("Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)").actor, "ai");
  assert.equal(classify("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)").actor_name, "Google");
  assert.equal(classify("Mozilla/5.0 (compatible; GoogleOther)").actor_name, "GoogleOther (crawler Google générique)");
  assert.equal(classify("Mozilla/5.0 (compatible; GoogleOther-Image/1.0)").actor_name, "GoogleOther Image");
  assert.equal(classify("Mozilla/5.0 (compatible; Google-Agent)").actor_name, "Agent Google (navigation à la demande)");
  assert.equal(classify("WhatsApp/2.23.20 A").actor, "preview");
  assert.equal(classify("").actor, "suspect");
  assert.equal(classify(A).actor, "human");
});

test("détection appareil, marque, modèle, système et navigateur", () => {
  assert.deepEqual(device(A), {
    brand: "Samsung", model: "SM-S908B", device_type: "mobile",
    os: "Android", browser: "Chrome", browser_version: "130.0"
  });
  const ipad = device("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1");
  assert.equal(ipad.brand, "Apple");
  assert.equal(ipad.device_type, "tablet");
  assert.equal(ipad.os, "iOS");
  assert.equal(device("Mozilla/5.0 (Linux; Android 10; K) Chrome/130.0").model, null);
});

test("aucun email ou téléphone dans les recherches et événements", () => {
  const req = { headers: new Headers({ "user-agent": A }), cf: {} };
  assert.equal(buildTrace(req, { consent: true, search: "a@b.com" }).search, null);
  assert.equal(buildTrace(req, { consent: true, search: "+509 4846 5079" }).search, null);
  assert.equal(buildTrace(req, { consent: true, search: "iphone 13" }).search, "iphone 13");
  const trace = buildTrace(req, {
    consent: true, event: "error", detail: "échec a@b.com 50948465079 /x?token=abc",
    duration_ms: 9e9
  });
  assert.equal(trace.detail, "échec [email] [num] /x");
  assert.equal(trace.duration_ms, 1800000);
  assert.equal(buildTrace(req, { event: "drop table" }).event, "page");
});

test("sans consentement : pas d'identifiant, de route, de modèle ni de localisation fine", () => {
  const req = {
    headers: new Headers({ "user-agent": A, "cf-connecting-ip": "192.0.2.10" }),
    cf: { country: "HT", city: "Cap-Haitien", region: "Nord", regionCode: "ND", postalCode: "1110" }
  };
  const trace = buildTrace(req, {
    consent: false, visitor: "s_session-id", route: "home", model: "SM-S908B",
    city: "Cap-Haitien", source: "campaign"
  });
  assert.equal(trace.actor, "human");
  assert.equal(trace.consent, false);
  assert.equal(trace.visitor, null);
  assert.equal(trace.route, null);
  assert.equal(trace.model, null);
  assert.equal(trace.city, null);
  assert.equal(trace.region, null);
  assert.equal(trace.country, "HT");
  assert.equal(trace.ip, "192.0.2.10");
});

test("avec consentement : géographie réseau et détails d'appareil sont enrichis", () => {
  const req = {
    headers: new Headers({ "user-agent": A, "cf-connecting-ip": "192.0.2.10" }),
    cf: { country: "HT", city: "Cap-Haitien", region: "Nord", regionCode: "ND", postalCode: "1110", timezone: "America/Port-au-Prince" }
  };
  const trace = buildTrace(req, {
    consent: true, visitor: "s_session-id", route: "home", source: "direct",
    referrer_host: "google.com", utm_source: "google", utm_medium: "organic",
    screen: "1080x2400", lang: "fr-HT", net: "4g", mode: "navigateur",
    returning: true
  });
  assert.equal(trace.visitor, "s_session-id");
  assert.equal(trace.route, "home");
  assert.equal(trace.brand, "Samsung");
  assert.equal(trace.device_type, "mobile");
  assert.equal(trace.city, "Cap-Haitien");
  assert.equal(trace.region_code, "ND");
  assert.equal(trace.postal_code, "1110");
  assert.equal(trace.timezone, "America/Port-au-Prince");
  assert.equal(trace.referrer_host, "google.com");
  assert.equal(trace.utm_source, "google");
});

function request(path, headers = {}, method = "GET") {
  return {
    url: "https://valexboutique.store" + path,
    method,
    headers: new Headers({ "user-agent": A, ...headers })
  };
}
const NOT_FOUND = { status: 404 };

test("les 404 suivis sont de vraies navigations HTML humaines", () => {
  assert.equal(shouldTraceNotFound(request("/boutique/inconnue", HTML), NOT_FOUND), true);
  assert.equal(shouldTraceNotFound(request("/p/inconnu", {
    "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", accept: "*/*"
  }), NOT_FOUND), true);
});

test("les sondages, API et fichiers ne deviennent pas des pages vues ni des 404", () => {
  for (const path of [
    "/config.js", "/config.json", "/api/config.json", "/api/env",
    "/rest/v1/ai_conversations", "/auth/v1/settings", "/storage/v1/bucket",
    "/functions/v1/valex-ai", "/media/challenges/", "/v1/keys",
    "/trace.js.map", "/.well-known/openid-configuration", "/erreur/404",
    "/notes.txt", "/.env.local", "/v3/api-docs", "/b/%7Bslug%7D%60", "/p/%7Bidentifiant%7D%60"
  ]) {
    assert.equal(shouldTraceNotFound(request(path, HTML), NOT_FOUND), false, path);
    assert.equal(shouldTraceBotPage(request(path, { ...HTML, "user-agent": "Googlebot/2.1" })), false, path);
  }
});

test("un 404 de ressource ou une signature non navigateur est ignoré", () => {
  assert.equal(shouldTraceNotFound(request("/boutique/inconnue", { accept: "*/*" }), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(request("/boutique/inconnue", {
    ...HTML, "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
  }), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(request("/boutique/inconnue", {
    ...HTML, "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)"
  }), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(request("/boutique/inconnue", HTML, "POST"), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(request("/boutique/inconnue", HTML), { status: 200 }), false);
});

test("les pages robot exigent une signature connue", () => {
  assert.equal(shouldTraceBotPage(request("/", {
    ...HTML, "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)"
  })), true);
  assert.equal(shouldTraceBotPage(request("/", {
    ...HTML, "user-agent": "Mozilla/5.0 (compatible; GPTBot/1.2)"
  })), true);
  assert.equal(shouldTraceBotPage(request("/", { ...HTML, "user-agent": "" })), false);
  assert.equal(shouldTraceBotPage(request("/api/config", {
    ...HTML, "user-agent": "Googlebot/2.1"
  })), false);
  assert.equal(shouldTraceBotPage(request("/", {
    ...HTML, "user-agent": "WhatsApp/2.23.20"
  })), false);
});

test("télémétrie confinée à la même origine", () => {
  assert.equal(sameOriginTelemetry(request("/api/t", { origin: "https://valexboutique.store" }), "https://valexboutique.store"), true);
  assert.equal(sameOriginTelemetry(request("/api/t", { origin: "https://evil.example" }), "https://valexboutique.store"), false);
  assert.equal(sameOriginTelemetry(request("/api/t", { "sec-fetch-site": "same-origin" }), "https://valexboutique.store"), true);
  assert.equal(sameOriginTelemetry(request("/api/t", { referer: "https://valexboutique.store/catalogue" }), "https://valexboutique.store"), true);
  assert.equal(sameOriginTelemetry(request("/api/t"), "https://valexboutique.store"), false);
});

test("le message du visiteur est lu avant la réponse (Cloudflare le ferme ensuite)", async () => {
  const { handleTrace } = await import("../server/trace.mjs");
  const origin = "https://valexboutique.store";
  let answered = false;
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); };
  try {
    const body = JSON.stringify({ consent: true, event: "leave", visitor: "s_abc", route: "home", duration_ms: 4200 });
    const req = {
      url: origin + "/api/t", method: "POST", cf: { country: "HT" },
      headers: new Headers({ "user-agent": A, origin, "cf-connecting-ip": "192.0.2.10" }),
      text: async () => {
        await new Promise((ok) => setTimeout(ok, 5));
        if (answered) throw new TypeError("Can't read from request stream after response has been sent.");
        return body;
      }
    };
    const jobs = [];
    const res = await handleTrace(req, { TRACK_SECRET: "x" }, { waitUntil: (job) => jobs.push(job) }, "https://db", "k");
    answered = true;
    assert.equal(res.status, 204);
    await Promise.all(jobs);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].p.duration_ms, 4200);
    assert.equal(sent[0].p.country, "HT");
    assert.equal(sent[0].p.ip, "192.0.2.10");
  } finally { globalThis.fetch = realFetch; }
});

test("IA, moteurs et scripts sont notés même sans demander du HTML, documents IA compris", () => {
  const any = (path, ua) => shouldTraceBotPage(request(path, { accept: "*/*", "user-agent": ua }));
  assert.equal(any("/p/robe", "Mozilla/5.0 (compatible; GPTBot/1.2)"), true);
  assert.equal(any("/", "Googlebot/2.1"), true);
  assert.equal(any("/", "curl/8.5.0"), true);
  for (const doc of ["/llms.txt", "/llms-full.txt", "/robots.txt", "/sitemap.xml"]) {
    assert.equal(any(doc, "Mozilla/5.0 (compatible; ClaudeBot/1.0)"), true, doc);
    assert.equal(any(doc, A), false, doc);
  }
  for (const path of ["/styles.css", "/trace.js", "/og-image.png", "/rest/v1/x", "/api/t"]) {
    assert.equal(any(path, "curl/8.5.0"), false, path);
  }
  assert.equal(any("/", A), false);
});

test("un terminal ou un script a sa propre catégorie, pas « signature anormale »", () => {
  for (const ua of ["curl/8.5.0", "Wget/1.21", "python-requests/2.32", "Go-http-client/2.0", "node", "axios/1.7.2", "PostmanRuntime/7.39"]) {
    assert.deepEqual(classify(ua), { actor: "bot", actor_name: "Terminal ou script" }, ua);
  }
  assert.equal(classify("x").actor, "suspect");
  assert.equal(classify("Mozilla/5.0 (compatible; AhrefsBot/7.0)").actor_name, "Robot non identifié");
});

test("une panne sans accord garde seulement le nom générique de la page", () => {
  const req = { headers: new Headers({ "user-agent": A, "cf-connecting-ip": "192.0.2.10" }), cf: { country: "HT", asOrganization: "Digicel Haiti" } };
  const blank = buildTrace(req, { consent: false, event: "blank", route: "product", visitor: "s_x", item: "abc", load_ms: 9000 });
  assert.deepEqual([blank.event, blank.route, blank.visitor, blank.item, blank.operator, blank.load_ms], ["blank", "product", null, null, null, null]);
  const ok = buildTrace(req, { consent: true, event: "leave", route: "home", load_ms: 5200.4 });
  assert.deepEqual([ok.operator, ok.load_ms], ["Digicel Haiti", 5200]);
});
