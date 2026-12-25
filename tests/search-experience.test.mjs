import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const html = read("site/index.html");
const css = read("site/app.css");
const start = html.lastIndexOf("  async search(q){");
const end = html.indexOf("\n  async account(){", start);
assert.ok(start >= 0 && end > start, "méthode de recherche active trouvée");
const search = html.slice(start, end);

test("la recherche mobile affiche les produits avant les suggestions de rayons", () => {
  const resultsPosition = search.indexOf('<div id="lst"');
  const suggestionsPosition = search.indexOf('<div id="sugg"');
  assert.ok(resultsPosition >= 0 && suggestionsPosition > resultsPosition);
  assert.match(search, /V\._listing\(listingOptions\)/);
  assert.match(search, /search-hints__rail/);
  assert.match(css, /\.search-hints__rail/);
});

test("les catégories restent accessibles sans masquer les résultats", () => {
  assert.match(search, /<details class="search-subcategories">/);
  assert.match(search, /srow srow--category/);
  assert.match(css, /\.srow--category>span\{display:flex;flex:1;min-width:0;flex-direction:column/);
  assert.match(css, /\.search-subcategories>summary/);
});

test("les quatre modes de recherche sont de petits onglets placés sous le champ", () => {
  for (const [mode,label] of [["p","Produits"],["b","Boutiques"],["v","Vidéos"],["c","Catégories"]]) {
    assert.match(search, new RegExp('data-t="'+mode+'"'));
    assert.match(search, new RegExp('>'+label+'</button>'));
  }
  assert.ok(search.indexOf('class="search--market') < search.indexOf('class="segtabs search-tabs"'));
  assert.doesNotMatch(search, /id="shopMode"/);
  assert.match(css, /\.search-tabs\{display:flex;align-items:stretch;gap:20px/);
  assert.match(css, /\.search-tabs button\.on\{border-bottom-color:var\(--ink\)/);
});

test("la recherche de boutiques ne propose que des boutiques approuvées et actives ayant un catalogue public", () => {
  assert.match(search, /from\('shops'\)[\s\S]*?eq\('status','approved'\)\.eq\('is_active',true\)/);
  assert.match(search, /from\('catalog_products'\)[\s\S]*?select\('shop_id,is_demo'\)/);
  assert.match(search, /shopIds|available/);
  assert.doesNotMatch(search, /from\('shops'\)\s*\.select\('\*'\)/);
});

test("la recherche vidéo limite les publications au statut publié et utilise les URL médias sécurisées", () => {
  assert.match(search, /p_video:true/);
  assert.match(search, /from\('video_posts'\)[\s\S]*?eq\('moderation_status','published'\)/);
  assert.match(search, /valex-public-video-url/);
  assert.match(search, /data-video-search/);
  assert.match(search, /data-video-title=/);
  assert.match(search, /sessionStorage\.setItem\('valex_fq',button\.dataset\.videoTitle\|\|input\.value\.trim\(\)\)/);
  assert.match(search, /go\('#\/videos\/'\+id\)/);
});

test("les résultats vidéo sont annulés lorsqu'une autre recherche ou un autre mode devient actif", () => {
  assert.match(search, /const token=\+\+videoSeq/);
  assert.match(search, /token!==videoSeq/);
  assert.match(search, /activeTab!=='v'/);
  assert.match(search, /location\.hash!==routeToken/);
});

test("le mode catégories affiche des cartes illustrées depuis le catalogue réel", () => {
  assert.match(search, /data-t="c"/);
  assert.match(search, /async function showCategories\(term\)/);
  assert.match(search, /fetchCatalog\(\{limit:200\}\)/);
  assert.match(search, /search-category-grid/);
  assert.match(search, /categoryCatalogPromise=fetchCatalog/);
  assert.match(search, /search-category-card__media/);
  assert.match(css, /\.search-category-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("la rangée de modes reste visible sans saisir de texte et reste compacte sur mobile", () => {
  assert.match(search, /tabs\.hidden=false/);
  assert.match(search, /<nav class="segtabs search-tabs" id="stab"/);
  assert.match(css, /\.search-tabs button\{position:relative;display:block;flex:0 0 auto/);
  assert.match(css, /@media\(max-width:380px\)\{\s*\.search-tabs\{gap:17px\}/);
});

test("les images des cartes de produits et de vidéos gardent une taille régulière sur mobile", () => {
  assert.match(css, /\.pgrid \.pcard__img\{width:100%;aspect-ratio:3\/4;min-height:0\}/);
  assert.match(css, /\.mgrid \.pcard__img\{aspect-ratio:3\/4;min-height:0;overflow:hidden\}/);
  assert.match(css, /\.search-video-card__media\{[^}]*aspect-ratio:3\/4/);
});

test("le tri des catégories ne coupe pas son menu dans la barre horizontale", () => {
  assert.match(css, /#lbar \.sortsel\{height:38px\}/);
  assert.match(css, /#lbar:has\(\.sortsel\[open\]\)\{overflow-x:clip;overflow-y:visible;position:relative;z-index:40\}/);
});
