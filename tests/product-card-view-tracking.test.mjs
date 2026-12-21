import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");

test("les cartes catalogue visibles activent le suivi de vues dans le bindCards final", () => {
  const start = html.lastIndexOf("bindCards=function(){");
  const end = html.indexOf("\n};", start);
  assert.ok(start >= 0 && end > start, "le dernier bindCards doit être trouvé");
  const finalBind = html.slice(start, end + 3);

  assert.match(html, /function observeProductCardViews\(\)/);
  assert.match(finalBind, /document\.querySelectorAll\('\.pcard'\)\.forEach/);
  assert.match(finalBind, /document\.querySelectorAll\('\.qplus'\)\.forEach/);
  assert.match(finalBind, /observeProductCardViews\(\)/);
  assert.match(html, /PRODUCT_CARD_VIEW_IO\.observe\(card\)/);
  assert.match(html, /entry\.intersectionRatio>=\.55/);
});

test("un ajout rapide au panier compte aussi une vue sans ouvrir la fiche produit", () => {
  const start = html.indexOf("async function quickAdd(pid,btn){");
  const end = html.indexOf("\n\n/* bloc propre à chaque onglet", start);
  assert.ok(start >= 0 && end > start, "quickAdd doit être trouvé");
  const quickAdd = html.slice(start, end);

  const viewCall = quickAdd.indexOf("countContentView('product',pid)");
  const variantRead = quickAdd.indexOf("sb.from('product_variants')");
  assert.ok(viewCall >= 0, "le clic sur l'ajout rapide compte une vue");
  assert.ok(variantRead > viewCall, "la vue est enregistrée sans attendre l'ouverture de la fiche");
});

test("l'ouverture de la fiche produit conserve son comptage et le serveur déduplique", () => {
  const productMethodStart = html.lastIndexOf("async product(id){");
  const productMethodEnd = html.indexOf("\n  async shopPage", productMethodStart);
  assert.ok(productMethodStart >= 0 && productMethodEnd > productMethodStart, "méthode principale de fiche produit trouvée");
  const productMethod = html.slice(productMethodStart, productMethodEnd);
  assert.match(productMethod, /countContentView\('product',id\)/);

  const helperStart = html.indexOf("async function countContentView(type,id)");
  const helperEnd = html.indexOf("\nfunction downloadExcelCsv", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, "helper de comptage trouvé");
  const helper = html.slice(helperStart, helperEnd);
  assert.match(helper, /sb\.rpc\('count_content_view',args\)/);
  assert.match(helper, /p_visitor:analyticsVisitorId\(\)/);
});
