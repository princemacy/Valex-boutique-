import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const worker = read("site/_worker.js");
const api = read("supabase/functions/valex-product-api/index.ts");
const migration = read("supabase/migrations/20261231235000_official_shop_imports.sql");
const start = worker.indexOf("const appReplacements = ") + "const appReplacements = ".length;
const rows = JSON.parse(worker.slice(start, worker.indexOf("\n  for (let i=0;i<appReplacements.length;i++)", start)).replace(/;$/, ""));
const screen = rows.find(([from]) => from.startsWith("  async delivery(){"))[1];

// Ouvre l'écran Livraison avec un faux navigateur, remplit les champs et enregistre.
async function saveDelivery(delivery, inputs, lowestPrice = 5_000_000) {
  const toasts = [];
  let html = "", saved = null;
  const nodes = {};
  const sb = { from: (table) => table === "shop_delivery"
    ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: delivery }) }) }), upsert: async (row) => { saved = row; return {}; } }
    : (() => { const q = new Proxy({}, { get: (_, key) => key === "limit" ? async () => ({ data: [{ price_cents: lowestPrice }] }) : () => q }); return q; })() };
  const departments = () => [...html.matchAll(/data-vx-dep="([^"]+)"[^>]*value="([^"]*)"/g)]
    .map(([, dep, value]) => ({ dataset: { vxDep: dep }, value: inputs.departments?.[dep] ?? value }));
  const $ = (id) => nodes[id] ??= { value: inputs[id] ?? "", checked: inputs[id] ?? false };
  const context = {
    sb, S: { shop: { id: "shop", department: "Nord" } }, DELAYS: ["48h", "1 à 3 semaines"], $,
    $$: (selector) => selector.includes("data-vx-dep") ? departments() : [],
    document: { querySelector: () => ({ value: "separate" }) },
    esc: String, fromCents: (v) => String(v / 100), toCents: (v) => Math.round(Number(v) * 100) || 0,
    toast: (text) => toasts.push(text), fail: (error) => { throw error; }, busy() {}, flashSaved() {}, now: () => "maintenant", go() {}
  };
  const view = new Function(...Object.keys(context), "return {" + screen.trim().replace(/,$/, "") + "}")(...Object.values(context));
  view.set = (value) => { html = value; };
  await view.delivery();
  await nodes["#dS"].onclick();
  return { saved, toasts, html };
}
const base = { mode: "separate", fee_cents: 15000, delay_label: "1 à 3 semaines", allows_pickup: true, dept_fees: {}, fees_may_vary: false };
const typed = { "#dF": "150", "#dV": true, "#dOtherFee": "300", "#dD": "1 à 3 semaines", "#dP": true };

test("le vendeur peut régler un prix pour chaque département", async () => {
  const { saved, html } = await saveDelivery(base, { ...typed, departments: { Ouest: "500", "Grand'Anse": "0" } });
  assert.equal(saved.fee_cents, 15000);
  assert.equal(Object.keys(saved.dept_fees).length, 9);
  assert.equal(saved.dept_fees.Ouest, 50000);
  assert.equal(saved.dept_fees["Grand'Anse"], 0);
  assert.equal(saved.dept_fees.Sud, 30000);
  assert.ok(!("Nord" in saved.dept_fees));
  assert.match(html, /<option selected>1 à 3 semaines<\/option>/);
});

test("rouvrir puis enregistrer ne perd aucun prix", async () => {
  const fees = Object.fromEntries(["Artibonite", "Centre", "Grand'Anse", "Nippes", "Nord-Est", "Nord-Ouest", "Ouest", "Sud", "Sud-Est"].map((d) => [d, 30000]));
  fees.Artibonite = 20000; fees.Ouest = 50000;
  const { saved, html } = await saveDelivery({ ...base, dept_fees: fees, fees_may_vary: true }, typed);
  assert.deepEqual(saved.dept_fees, fees);
  assert.match(html, /id="dOtherFee"[^>]*value="300"/);
});

test("le plafond de 20 % est supprimé, pour un tarif unique comme par département", async () => {
  const single = await saveDelivery(base, { ...typed, "#dF": "500", "#dV": false }, 200000);
  assert.equal(single.saved.fee_cents, 50000);
  for (const file of ["site/index.html", "site/bulk-product-import.js", "site/publication-2-etapes.js"]) {
    assert.doesNotMatch(read(file), /\*\s?0\.20?\)/, file);
  }
  const rules = read("supabase/migrations/20270101060000_product_fees_and_visibility.sql");
  assert.doesNotMatch(rules, /0\.20/);
});

test("le vendeur règle les frais de chaque produit", () => {
  const form = read("site/publication-2-etapes.js");
  const shipFee = (ship) => new Function("d", form.match(/function shipFee\(\) \{.*\}/)[0] + " return shipFee();")({ ship });
  assert.equal(shipFee(""), null);
  assert.equal(shipFee(undefined), null);
  assert.equal(shipFee("0"), 0);
  assert.equal(shipFee("750"), 750);
  assert.match(form, /id="p2-ship"/);
  assert.match(api, /"search_tags","ship_fee_cents"\]/);
});

test("la photo par lien refuse les adresses internes et exige le droit d'usage", () => {
  const source = api.match(/function publicImageUrl[\s\S]*?\n\}\n/)[0].replace("value:string):URL|null", "value)");
  const check = new Function(source + " return publicImageUrl;")();
  for (const bad of ["http://a.com/x.jpg", "https://127.0.0.1/x", "https://[::1]/x", "https://localhost/x", "https://a.internal/x", "https://u:p@a.com/x", "https://a.com:8080/x", "https://2130706433/x"]) assert.equal(check(bad), null, bad);
  assert.equal(check("https://cdn.exemple.com/x.jpg").hostname, "cdn.exemple.com");
  assert.match(api, /valex_product_api_photo_rights_ok/);
});

test("l'accord de visibilité est demandé avant la première publication", () => {
  const html = read("site/index.html"), form = read("site/publication-2-etapes.js");
  assert.match(html, /askVisibility:V\.askVisibility/);
  assert.match(html, /V\.askVisibility=visibilityAsk/);
  assert.ok(form.indexOf("await ctx.askVisibility()") < form.indexOf("var task = publicationQueue.add("));
});

test("plusieurs baisses de prix sont permises, sans fausse promotion", () => {
  assert.doesNotMatch(migration, /déjà baissé le prix/);
  assert.match(migration, /old\.price_set_at >= interval '7 days'/);
  assert.match(read("site/index.html"), /l\\'ancien prix a duré au moins 7 jours/);
});

test("le délai d'un produit importé existe dans le site et dans le chrono", () => {
  assert.match(read("site/index.html"), /const DELAYS=\[[^\]]*'1 à 3 semaines'/);
  assert.match(migration, /WHEN '1 à 3 semaines' THEN 504/);
});

test("modifier et masquer demandent un accord séparé, jamais coché d'avance", () => {
  assert.match(read("site/oauth-consent.html"), /<input id="allow-update" type="checkbox">/);
  assert.match(read("site/oauth-consent.js"), /allow_update: byId\("allow-update"\)\.checked/);
  assert.match(api, /p_allow_update:allowUpdate/);
  for (const tool of ["valex_product_hide", "valex_product_source_set", "valex_product_source_list"]) {
    assert.ok(api.includes(`name==="${tool}"&&k.scopes.includes("products:update")`), tool);
  }
});

test("le lien et le coût d'achat restent privés", () => {
  assert.match(migration, /REVOKE ALL ON private\.product_sources FROM PUBLIC, anon, authenticated/);
  for (const name of ["source_set", "source_list", "product_hide"]) {
    assert.match(migration, new RegExp(`REVOKE ALL ON FUNCTION public\\.valex_product_api_${name}\\([^)]*\\) FROM PUBLIC, anon, authenticated`));
  }
  assert.doesNotMatch(read("site/index.html"), /product_sources/);
});

test("« 3 à 15 jours » existe dans le site et vaut 15 jours dans le chrono", () => {
  assert.match(read("site/index.html"), /const DELAYS=\[[^\]]*'3 à 15 jours'/);
  assert.match(read("supabase/migrations/20270101100000_delivery_label_3_15_days.sql"), /WHEN '3 à 15 jours' THEN 360/);
});

test("un produit vendu par lot affiche son contenu sans erreur", () => {
  assert.match(read("site/index.html"), /const UNITS=\{[^}]*lot:'Par lot'/);
  assert.match(read("site/index.html"), /!UNITS\[pr\.sell_unit\]/);
});

test("la fiche d'un lot dit combien de pièces le client reçoit", () => {
  const worker = read("site/_worker.js");
  assert.match(worker, /delivery_departments,sell_unit,units_per_pack/);
  assert.match(worker, /Si vous en achetez 2, vous recevez/);
  assert.match(worker, /<\/b> chacune/);
});

test("la présentation de la boutique est en haut et la fiche confiance n'est jamais doublée", () => {
  const html = read("site/index.html");
  assert.ok(html.indexOf('class="shopdesc"') > 0);
  assert.ok(html.indexOf('class="shopdesc"') < html.indexOf(`<div class="shopstats"><span><b>'+(fc||0)`));
  assert.match(html, /const old=\$\('#view \.shoptrust'\); if\(old\)old\.remove\(\);/);
});
