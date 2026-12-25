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

test("les modes produits et vidéos sont séparés de la recherche boutique compacte", () => {
  assert.match(search, /data-t="p"/);
  assert.match(search, /data-t="v"/);
  assert.doesNotMatch(search, /data-t="b"/);
  assert.match(search, /id="shopMode" class="search-shop-mode"/);
  assert.match(search, /aria-label="Rechercher une boutique"/);
  assert.match(css, /\.search-shop-mode\.is-active/);
  assert.match(css, /\.search-tabs button\.on/);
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

test("les images des cartes de produits et de vidéos gardent une taille régulière sur mobile", () => {
  assert.match(css, /\.pgrid \.pcard__img\{width:100%;aspect-ratio:3\/4;min-height:0\}/);
  assert.match(css, /\.mgrid \.pcard__img\{aspect-ratio:3\/4;min-height:0;overflow:hidden\}/);
  assert.match(css, /\.search-video-card__media\{[^}]*aspect-ratio:3\/4/);
});

test("le tri des catégories ne coupe pas son menu dans la barre horizontale", () => {
  assert.match(css, /#lbar \.sortsel\{height:38px\}/);
  assert.match(css, /#lbar:has\(\.sortsel\[open\]\)\{overflow-x:clip;overflow-y:visible;position:relative;z-index:40\}/);
});
