import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("le parrainage et les codes partenaires ont disparu de l'interface", () => {
  const html = read("site/index.html");
  for (const old of ["#/parrainage", "V.referral", "my_referral", "admin_referral_", "my_partner_codes",
    "redeem_partner_code", "redeem_promo_code", "f_ref", "valex_ref"]) {
    assert.ok(!html.includes(old), "reste de parrainage : " + old);
  }
  for (const page of ["site/faq.html", "site/faq-source.htm", "site/llms-full.txt", "site/shop-create-validation.js"]) {
    assert.doesNotMatch(read(page), /parrain|filleul/i, page);
  }
});

test("le partenaire vendeur à 5 % n'a plus de pages, et le Worker sert exactement le même fichier", () => {
  const file = read("site/influencer-program.js");
  for (const old of ["programme-partenaire", "espace-partenaire-boutique", "portefeuille-partenaire", "seller_partner_invite_create"]) {
    assert.ok(!file.includes(old), "ancienne page partenaire : " + old);
  }
  const line = read("site/_worker.js").split("\n").find((l) => l.startsWith("const INFLUENCER_UI_JS="));
  assert.equal(JSON.parse(line.slice("const INFLUENCER_UI_JS=".length).replace(/;\s*$/, "")), file);
});

test("un vendeur garde le menu de sa boutique sur VAlex Pro", () => {
  const html = read("site/index.html");
  assert.match(html, /VENDOR\.includes\(seg\)\|\|\(seg==='abonnement'&&!!S\.user&&!!S\.shop&&!S\.partnerContext\)/);
  assert.match(html, /\['#\/abonnement','crown','VAlex Pro',''\]/);
});

test("le fil vidéo partage une seule demande de classement au démarrage", async () => {
  const html = read("site/index.html");
  const start = html.indexOf("let feedRankingShared=null;");
  const source = html.slice(start, html.indexOf("const V={", start));
  let calls = 0;
  const S = { user: null };
  const sb = { rpc: async () => ({ data: [++calls], error: null }) };
  const shared = new Function("S", "sb", source + "return sharedFeedRanking;")(S, sb);
  const [a, b] = await Promise.all([shared("v1"), shared("v1")]);
  assert.equal(calls, 1);
  assert.equal(a, b);
  S.user = { id: "u1" };
  await shared("v1");
  assert.equal(calls, 2, "une personne connectée reçoit son propre classement");
});

test("aucune date de gratuité dépassée n'est écrite en dur", () => {
  for (const page of ["site/index.html", "site/faq.html", "site/faq-source.htm", "site/infos/apropos.html", "site/llms-full.txt"]) {
    assert.doesNotMatch(read(page), /[Gg]ratuite?s? jusqu(?:\\?'|’)au 31 décembre 2026/, page);
  }
  assert.ok(existsSync(new URL("../site/video-experience.js", import.meta.url)));
});
