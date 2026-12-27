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
  assert.match(search, /categoryCatalogPromise=warmCategoryCatalog\(\)/);
  assert.match(search, /categoryViewCacheReady\(\)/);
  assert.match(search, /search-category-grid/);
  assert.match(html, /function warmCategoryCatalog\(\)/);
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

test("le tri reste accessible dans le bouton unique Trier et filtrer", () => {
  const listingStart=html.indexOf("async _listing(o){");
  const listingEnd=html.indexOf("\n  async rayon(slug){",listingStart);
  assert.ok(listingStart>=0&&listingEnd>listingStart);
  const listing=html.slice(listingStart,listingEnd);
  const barStart=listing.indexOf("const paintBar=()=>");
  const sheetStart=listing.indexOf("function sheet(){");
  const sheetEnd=listing.indexOf("o.setSub=s=>",sheetStart);
  const paintBar=listing.slice(barStart,sheetStart);
  const filterSheet=listing.slice(sheetStart,sheetEnd);
  assert.match(paintBar,/id="fBtn"/);
  assert.match(paintBar,/Trier et filtrer/);
  assert.doesNotMatch(paintBar,/details class="sortsel"|data-sort/);
  assert.match(filterSheet,/title:'Trier et filtrer'/);
  assert.match(filterSheet,/id="fSort"/);
  assert.match(filterSheet,/SORTS\\.map/);
  assert.match(filterSheet,/f\\.sort=\\$\\('#fSort'\\)\\.value/);
  assert.match(filterSheet,/f\\.sort='pert'/);
  assert.match(css,/#lbar #fBtn/);
  assert.match(css,/#lbar\\.lbar\\{[^}]*flex-wrap:wrap[^}]*overflow:visible!important/);
  assert.match(css,/#lst\\{position:relative;z-index:0;clear:both/);
});

test("la recherche conserve une grille produit régulière sans recharger les anciennes cartes", () => {
  assert.match(search, /keepPrevious:true/);
  assert.match(search, /renderGrid:list=>'<div class="search-product-grid">/);
  assert.match(html, /o\.keepPrevious&&host\.dataset\.catalogReady==='1'/);
  assert.match(html, /mountProgressiveProducts\(host,list,\{\},routeToken,undefined,nextPageLoader,o\.renderGrid\)/);
  assert.match(html, /if\(renderBatch\)/);
  assert.match(html, /current\.appendChild\(incoming\.firstChild\)/);
  assert.match(css, /\.search-product-grid\{[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.search-product-grid \.pcard__img\{[\s\S]*?aspect-ratio:4\/5/);
});

test("toucher la barre de recherche ne déclenche pas à lui seul une navigation", () => {
  const home=html.slice(html.indexOf("async home(){"),html.indexOf("async explore(){"));
  const explore=html.slice(html.indexOf("async explore(){"),html.indexOf("async rayon(slug){"));
  assert.doesNotMatch(home+explore, /addEventListener\('focus',[\s\S]{0,140}go\('#\/recherche/);
  assert.doesNotMatch(search, /input\.focus\(\)/);
  const headerSearch=html.slice(html.indexOf("function searchHead(){"),html.indexOf("\n}",html.indexOf("function searchHead(){")));
  assert.match(headerSearch, /<button class="sbar" id="sbar">/);
  assert.match(headerSearch, /\$\('#sbar'\)\.onclick=\(\)=>go\('#\/recherche'\)/);
  assert.doesNotMatch(headerSearch, /<label class="sbar sbar--input"|sbarInput/);
  assert.doesNotMatch(css, /\.sbar--input/);
});

test("la page catégories réutilise le catalogue et ne recharge pas au changement de rayon", () => {
  const start=html.indexOf("async categories(sel){");
  const end=html.indexOf("/* LISTE AVEC TRI ET FILTRES",start);
  const categoryView=html.slice(start,end);
  assert.match(categoryView, /categoryViewCacheReady\(\)/);
  assert.match(categoryView, /warmCategoryCatalog\(\)/);
  assert.match(categoryView, /renderSelection\(button\.dataset\.c\)/);
  assert.doesNotMatch(categoryView, /this\.categories\(button\.dataset\.c\)/);
  assert.match(html, /warmCategoryCatalog\(\)\.catch\(error=>console\.warn/);
});
