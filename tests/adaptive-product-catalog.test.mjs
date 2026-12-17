import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

const site = read("site/index.html");
const migration = read("supabase/migrations/20261217160000_adaptive_product_catalog.sql");

test("catalog defines physical, digital and service products without reclassifying existing products", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS product_type text NOT NULL DEFAULT 'physical'/);
  assert.match(migration, /CHECK \(product_type IN \('physical','digital','service'\)\)/);
  assert.match(migration, /La catégorie choisie ne correspond pas au type de fiche/);
  assert.match(migration, /Un produit physique doit être placé dans un rayon physique/);
  assert.match(migration, /numerique/);
  assert.match(migration, /services/);
});

test("digital files are private, bounded, owner-managed and buyer-gated", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.product_digital_assets/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /digital_deliveries_owner_insert/);
  assert.match(migration, /digital_deliveries_authorized_read/);
  assert.match(migration, /digital_deliveries_owner_delete/);
  assert.match(migration, /VALUES \(\s*'digital-deliveries','digital-deliveries',false,104857600/);
  assert.match(migration, /o\.payment_status IN \('received','paid'\)/);
  assert.match(migration, /o\.fulfillment_state NOT IN \('refund_pending','refunded','cancelled','expired'\)/);
  assert.match(migration, /oi\.product_type='digital'/);
});

test("checkout keeps services out of cart orders and requires VAlex payment for digital content", () => {
  assert.match(migration, /if has_service then raise exception/);
  assert.match(migration, /if has_digital and p_payment<>'online' then raise exception/);
  assert.match(migration, /if v\.ptype='digital' and p_payment<>'online' then raise exception/);
  assert.match(migration, /if v\.ptype='physical' then\s+update product_variants set stock = stock - q/);
  assert.match(migration, /where pr\.product_type='physical'/);
  assert.match(migration, /product_type, unit_price_cents/);
  assert.match(migration, /pr\.max_per_buyer as pmax/);
  assert.match(migration, /pg_advisory_xact_lock\(hashtext\(me::text\),hashtext\(v\.product_id::text\)\)/);
  assert.match(migration, /n_bought \+ q > v\.pmax/);
  assert.match(migration, /Contenu numérique rendu disponible après confirmation du paiement/);
});

test("digital fulfilment is triggered only after a newly confirmed payment and is based on the order snapshot", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION private\.complete_digital_order_after_payment/);
  assert.match(migration, /NEW\.payment_status IN \('received','paid'\)/);
  assert.match(migration, /OLD\.payment_status NOT IN \('received','paid'\)/);
  assert.match(migration, /oi\.product_type='digital'/);
  assert.match(migration, /oi\.product_type<>'digital'/);
  assert.match(migration, /fulfillment_state='confirmed_received'/);
});

test("seller form offers type-specific fields, private digital assets and variant-specific photos", () => {
  assert.match(site, /id="pType"/);
  assert.match(site, /productType==='service'/);
  assert.match(site, /productType==='digital'/);
  assert.match(site, /pDigitalFiles/);
  assert.match(site, /digital-deliveries/);
  assert.match(site, /variantKey/);
  assert.match(site, /variant_id:variantId/);
  assert.match(site, /pendingDigitalUpload/);
  assert.match(site, /max_per_buyer:d\.productType==='digital'\?1/);
  assert.match(site, /Ce fichier numérique est déjà présent dans votre panier/);
});

test("active product and checkout flows keep digital purchases on the central payment path", () => {
  assert.match(site, /V\.checkout = async function/);
  assert.match(site, /const digitalOnly = groups\[id\]\.items\.length > 0/);
  assert.match(site, /states\[id\] = \{[\s\S]{0,160}digitalOnly: digitalOnly/);
  assert.match(site, /checkout_place_order_group_v2/);
  assert.match(site, /checkout_place_order_group/);
  assert.match(site, /p\.product_type==='digital'/);
  assert.match(site, /digitalFilesHtml/);
  assert.match(site, /product_digital_assets/);
});

test("service listings cannot be quick-added as physical stock", () => {
  assert.match(site, /p\.rayon_slug==='services'/);
  assert.match(site, /p\.rayon_slug!=='services'/);
  assert.match(site, /Contacter la boutique/);
});

test("adding a replacement file does not unpublish an already-published digital product", () => {
  assert.match(site, /const keepDraft=status==='published'&&\(!p\|\|p\.status!=='published'\)&&waitingForAi/);
  assert.match(site, /const saveAsDraft=keepDraft\|\|\(pendingDigitalUpload&&\(!p\|\|p\.status!=='published'\)\)/);
  assert.match(site, /if\(status==='published'&&saveAsDraft&&mediaModeration\.pending===0&&mediaModeration\.rejected===0&&mediaModeration\.approved>0\)/);
});
