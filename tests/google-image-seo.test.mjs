import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");

test("public product pages expose every approved catalogue image in crawlable HTML", () => {
  assert.match(worker, /select=id,title,description,condition,min_price_cents,cover_path,image_paths/);
  assert.match(worker, /const imageUrls = \[\.\.\.new Set\(\(Array\.isArray\(p\.image_paths\)/);
  assert.match(worker, /<figure><img src=/);
  assert.match(worker, /alt=.*vue/);
  assert.match(worker, /"@type": "Product"/);
});

test("public product category pages are server-rendered from published catalogue records", () => {
  assert.match(worker, /u\.pathname\.match\(\/\^\\\/categorie\\\//);
  assert.match(worker, /catalog_products\?category_slug=eq\./);
  assert.match(worker, /"@type": "CollectionPage"/);
  assert.match(worker, /"@type": "ItemList"/);
});

test("shops expose their published products with real image elements and context", () => {
  assert.match(worker, /select=id,title,description,min_price_cents,cover_path,image_paths,category_label/);
  assert.match(worker, /alt="\$\{esc\(p\.title\)\} — \$\{esc\(s\.name\)\}"/);
});

test("empty approved public shops stay accessible but are not indexed", () => {
  assert.match(worker, /if \(prods\.length === 0\) out\.headers\.set\("X-Robots-Tag", "noindex, follow"\)/);
});

test("sitemap includes image extension entries and populated category URLs", () => {
  assert.match(worker, /xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
  assert.match(worker, /<image:image><image:loc>/);
  assert.match(worker, /\/categorie\//);
  assert.match(worker, /imageNodes\(Array\.isArray\(p\.image_paths/);
});

test("the SEO HTML is present in the initial application viewport, not only noscript", () => {
  assert.match(worker, /\.on\("#view", \{ element\(e\) \{ if \(body\) e\.setInnerContent\(body, \{ html: true \}\); \} \}\)/);
});

test("homepage publishes a real featured-product gallery and brand aliases", () => {
  assert.match(worker, /const homeCatalog =/);
  assert.match(worker, /e\.setInnerContent\(homeCatalog, \{ html: true \}\)/);
  assert.match(worker, /robes pour femme, vêtements, chaussures, montres et accessoires/);
  assert.match(worker, /"alternateName":\["VAlex","VAlex Boutique Haiti"\]/);
  assert.match(worker, /const imageMeta=featuredImages\.map/);
});

test("public product images use the VAlex host and a bucket-allowlisted proxy", () => {
  assert.match(worker, /const img = \(bucket, p, origin = ""\)/);
  assert.match(worker, /\/media\/public\//);
  assert.match(worker, /u\.pathname\.startsWith\("\/media\/public\/"\)/);
  assert.match(worker, /new Set\(\["product-images", "shop-logos"\]\)/);
  assert.match(worker, /\/storage\/v1\/object\/public\/\W*\+ bucket/);
  assert.match(worker, /image\/jpeg.*image\/png.*image\/webp/s);
});

test("product URLs use descriptive slugs while preserving their stable UUID and legacy redirects", () => {
  assert.match(worker, /const seoSlug = value =>/);
  assert.match(worker, /const productPath = product => "\/p\/" \+ seoSlug\(product\.title\) \+ "-" \+ product\.id/);
  assert.match(worker, /u\.pathname\.match\(\/\^\\\/p\\\//);
  assert.match(worker, /Response\.redirect\(url \+ u\.search, 301\)/);
  assert.match(worker, /u\.origin \+ productPath\(p\)/);
});

test("public product rayons have server-rendered landing pages and appear in the sitemap", () => {
  assert.match(worker, /u\.pathname\.match\(\/\^\\\/rayon\\\//);
  assert.match(worker, /catalog_products\?rayon_slug=eq\./);
  assert.match(worker, /const rayonUrls = \[\.\.\.rayonMap\.entries\(\)\]/);
  assert.match(worker, /\.\.\.rayonUrls/);
  assert.match(worker, /Catégories du rayon/);
});

test("product structured data declares the real condition from the public catalogue", () => {
  assert.match(worker, /condition,min_price_cents/);
  assert.match(worker, /itemCondition:/);
  assert.match(worker, /schema\.org\/NewCondition/);
});

test("all server-rendered public catalog pages allow large image previews", () => {
  assert.match(worker, /name="robots" content="index,follow,max-image-preview:large"/);
});

const sellerForm = readFileSync(new URL("../site/publication-2-etapes.js", import.meta.url), "utf8");

test("seller publication encourages descriptive titles and useful product photo galleries", () => {
  assert.match(sellerForm, /4 à 6 photos nettes/);
  assert.match(sellerForm, /type de produit, marque si elle est authentique, couleur ou modèle/);
  assert.match(sellerForm, /d\.imgs\.length < 8/);
});
