import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const importer = () => read("site/bulk-product-import.js");

test("the seller bulk importer is loaded without changing the main SPA bundle", () => {
  const publication = read("site/publication-2-etapes.js");
  const worker = read("site/sw.js");
  assert.match(publication, /bulk-product-import\.js\?v=20270101-frais1/);
  assert.match(publication, /data-valex-bulk-import/);
  assert.match(worker, /valex-static-v133/);
  assert.match(worker, /bulk-product-import\.js\?v=20270101-frais1/);
});

test("bulk import is capped at five physical products and validates the sale price, stock, minimum and category unit", () => {
  const js = importer();
  assert.match(js, /MAX_BATCH = 5/);
  assert.match(js, /items\.length > MAX_BATCH/);
  assert.match(js, /product_types \|\| \[\]\)\.includes\("physical"\)/);
  assert.match(js, /price_gds/);
  assert.match(js, /minimum > stock/);
  assert.match(js, /category\.sale_units \|\| \[\]\)\.includes\(unit\)/);
  assert.match(js, /image_prefix/);
});

test("each batch run is scoped to the real authenticated owner of an approved active shop", () => {
  const js = importer();
  assert.match(js, /db\.auth\.getUser\(\)/);
  assert.match(js, /\.eq\("owner_id", user\.id\)/);
  assert.match(js, /\.eq\("status", "approved"\)/);
  assert.match(js, /\.eq\("is_active", true\)/);
  assert.match(js, /shop\.owner_id !== user\.id/);
  assert.match(js, /db\.rpc\("shop_missing"/);
  assert.doesNotMatch(js, /SUPABASE_SERVICE_ROLE_KEY|service_role|auth\.admin|set_config\(['"]request\.jwt/);
});

test("image upload uses the private quota-backed media pipeline and existing AI moderation", () => {
  const js = importer();
  assert.match(js, /db\.rpc\("storage_claim"/);
  assert.match(js, /db\.storage\.from\("media-staging"\)\.upload/);
  assert.match(js, /db\.rpc\("storage_attach_product"/);
  assert.match(js, /db\.rpc\("storage_set_publish_bucket"/);
  assert.match(js, /db\.functions\.invoke\("valex-auto-moderate"/);
  assert.match(js, /moderation\?\.status !== "published"/);
  assert.match(js, /MAX_IMAGE_BYTES = 3 \* 1024 \* 1024/);
  assert.match(js, /createImageBitmap/);
});

test("a product is published only after all its images pass moderation and product_images are recorded", () => {
  const js = importer();
  const moderation = js.indexOf('db.functions.invoke("valex-auto-moderate"');
  const imageInsert = js.indexOf('db.from("product_images").insert');
  const publish = js.indexOf('status: "published", published_at: new Date().toISOString()');
  assert.ok(moderation >= 0 && imageInsert > moderation && publish > imageInsert);
  assert.match(js, /status: "draft", published_at: null/);
  assert.match(js, /status: "published", published_at: new Date\(\)\.toISOString\(\)/);
  assert.match(js, /status: "draft", productId/);
});

test("the importer prevents accidental duplicate titles and never changes global fees", () => {
  const js = importer();
  assert.match(js, /\.eq\("title", product\.title\)/);
  assert.match(js, /Une fiche portant déjà ce titre existe/);
  assert.match(js, /ne modifie ni les commissions, ni les frais de boutique, ni les paramètres de paiement/);
});

test("the seller product list exposes the batch import entry point", () => {
  const js = importer();
  assert.match(js, /Importer jusqu’à 5 produits/);
  assert.match(js, /data-valex-bulk-import/);
  assert.match(js, /href = ROUTE/);
});
