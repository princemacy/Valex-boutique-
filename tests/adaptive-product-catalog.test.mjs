// PR validation marker: adaptive catalog regression suite.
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
  assert.match(migration, /private\.influencer_shop_has_permission\(p\.shop_id,'media\.manage'\)/);
});

test("checkout keeps services out of cart orders and requires VAlex payment for digital content", () => {
  assert.match(migration, /if has_service then raise exception/);
  assert.match(migration, /if has_digital and p_payment<>'online' then raise exception/);
  assert.match(migration, /if v\.ptype='digital' and p_payment<>'online' then raise exception/);
  assert.match(migration, /if v\.ptype='physical' then\s+update product_variants set stock = stock - q/);
  assert.match(migration, /where pr\.product_type='physical'/);
  assert.match(migration, /product_type, digital_kind, course_instructor, course_outline, unit_price_cents/);
  assert.match(migration, /pr\.max_per_buyer as pmax/);
  assert.match(migration, /pg_advisory_xact_lock\(hashtext\(me::text\),hashtext\(v\.product_id::text\)\)/);
  assert.match(migration, /n_bought \+ q > v\.pmax/);
  assert.match(migration, /case when p_pickup or not has_physical then 'pickup' else 'delivery' end/);
  assert.match(migration, /where pr\.product_type='physical'/);
});

test("digital access is granted by verified payment without changing logistics or seller payout status", () => {
  assert.match(migration, /oi\.product_type='digital'/);
  assert.match(migration, /o\.payment_status IN \('received','paid'\)/);
  assert.match(migration, /o\.fulfillment_state NOT IN \('refund_pending','refunded','cancelled','expired'\)/);
  assert.doesNotMatch(migration, /complete_digital_order_after_payment/);
  assert.doesNotMatch(migration, /SET status='delivered'/);
  assert.match(migration, /guard_last_published_digital_asset/);
  assert.match(migration, /doit conserver au moins un fichier actif/);
});

test("seller form offers type-specific fields, private digital assets and variant-specific photos", () => {
  assert.match(site, /id="pType"/);
  assert.match(site, /productType==='service'/);
  assert.match(site, /productType==='digital'/);
  assert.match(site, /value="paper_book"/);
  assert.match(site, /const fields=\[hasTitle,hasPrice,hasCover,hasDescription\]/);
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

test("paper books, e-books and training courses have separate metadata and catalog categories", () => {
  assert.match(migration, /book_author text/);
  assert.match(migration, /book_isbn text/);
  assert.match(migration, /course_instructor text/);
  assert.match(migration, /course_outline jsonb/);
  assert.match(migration, /numerique-livres/);
  assert.match(migration, /numerique-formations/);
  assert.match(migration, /livres-scolaires/);
  assert.match(migration, /course_outline_array_check/);
  assert.match(site, /bookMetadataPanel/);
  assert.match(site, /courseOutlinePanel/);
  assert.match(site, /bookDetailsHtml/);
  assert.match(site, /courseOutlineHtml/);
});

test("photos are part of the main form and every variant can own its own images", () => {
  const formStart = site.indexOf("async productForm(id){");
  const formEnd = site.indexOf("\n  orders(){", formStart);
  const form = site.slice(formStart, formEnd);
  const tabStart = form.indexOf('role="tablist"');
  const tabEnd = form.indexOf('<div class="card enter"', tabStart);
  const tabBar = form.slice(tabStart, tabEnd);
  assert.doesNotMatch(tabBar, /data-t="pho"/);
  assert.match(form, /productPhotosPanel\(\)/);
  assert.match(form, /data-pvariant=/);
  assert.match(form, /\$\$\('\[data-pvariant\]'\)/);
  assert.match(form, /\$\$\('\[data-rmdigital\]'\)/);
  assert.match(form, /variantKey/);
  assert.match(form, /variant_id:variantId/);
  assert.match(site, /variant_id===sel\.id/);
  const uploadIndex = form.indexOf("for(const fileRow of d.digitalFiles.filter");
  const removeIndex = form.indexOf("for(const file of d.removedDigitalFiles");
  assert.ok(uploadIndex >= 0 && removeIndex > uploadIndex, "new files must be uploaded before old files are removed");
  assert.match(form, /\$\$\('\[data-pvariant\]'\)/);
  assert.match(form, /\$\$\('\[data-rmi\]'\)/);
});

test("digital product replacement keeps at least one active private file while published", () => {
  assert.match(migration, /BEFORE DELETE ON public\.product_digital_assets/);
  assert.match(migration, /BEFORE UPDATE OF is_active ON public\.product_digital_assets/);
  assert.match(migration, /NOT EXISTS \([\s\S]*?product_digital_assets a[\s\S]*?a\.id<>OLD\.id/);
  assert.match(site, /Fichiers à livrer après paiement/);
});

test("catalog cards identify books, e-books and courses instead of showing physical stock status", () => {
  assert.match(site, /Livre papier/);
  assert.match(site, /Formation/);
  assert.match(site, /E-book/);
  assert.match(site, /else if\(!isDigital&&!isService&&!p\.total_stock\)/);
});

test("order items preserve digital type and the course syllabus at purchase time", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS digital_kind text NOT NULL DEFAULT 'file'/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS course_outline jsonb NOT NULL DEFAULT '\[\]'::jsonb/);
  assert.match(migration, /pr\.digital_kind as dkind/);
  assert.match(migration, /pr\.course_outline as course_outline/);
  assert.match(migration, /coalesce\(v\.course_outline,'\[\]'::jsonb\)/);
  assert.match(site, /const courseCard=courseItems\.length/);
  assert.match(site, /item\.course_outline/);
  assert.match(site, /J'ai accédé au contenu numérique/);
});

test("paid digital products and their files cannot be deleted out from under existing buyers", () => {
  assert.match(migration, /guard_digital_product_delete_with_orders/);
  assert.match(migration, /products_guard_digital_delete_with_orders/);
  assert.match(migration, /Cette fiche a déjà généré une commande numérique/);
  assert.match(migration, /Ce fichier a déjà été acheté/);
  assert.match(migration, /SECURITY DEFINER[\s\S]*?guard_last_published_digital_asset/);
});

test("seller digital-order actions do not ask for physical shipment", () => {
  const sellerStart = site.indexOf("  async orders(){");
  const sellerEnd = site.indexOf("\n  async settings(){", sellerStart);
  const seller = site.slice(sellerStart, sellerEnd);
  assert.match(seller, /const digitalOnly=/);
  assert.match(seller, /Contenu numérique/);
  assert.match(seller, /Téléchargement accessible après confirmation du paiement/);
  assert.match(seller, /!digitalOnly&&\['pending','confirmed'\]\.includes\(o\.status\)/);
  assert.match(seller, /Confirmer l’accès \(code\)/);
});

test("the buyer digital download card is not appended twice", () => {
  assert.match(site, /const digitalCard=digitalProductIds\.length/);
  assert.doesNotMatch(site, /valexDigitalOrderFiles/);
});

test("digital course information is snapshotted on order lines and survives catalog edits", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS digital_kind text NOT NULL DEFAULT 'file'/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS course_instructor text/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS course_outline jsonb NOT NULL DEFAULT '\[\]'::jsonb/);
  assert.match(migration, /pr\.digital_kind as dkind/);
  assert.match(migration, /pr\.course_instructor as course_instructor/);
  assert.match(migration, /pr\.course_outline as course_outline/);
  assert.match(migration, /product_type, digital_kind, course_instructor, course_outline, unit_price_cents/);
  assert.match(site, /const courseCard=courseItems\.length/);
  assert.match(site, /item\.course_outline/);
  assert.match(site, /J'ai accédé au contenu numérique/);
});

test("digital products and their files cannot be deleted out from under paid buyers", () => {
  assert.match(migration, /guard_digital_product_delete_with_orders/);
  assert.match(migration, /products_guard_digital_delete_with_orders/);
  assert.match(migration, /Cette fiche a déjà généré une commande numérique/);
  assert.match(migration, /Ce fichier a déjà été acheté/);
  assert.match(migration, /SECURITY DEFINER[\s\S]*?guard_last_published_digital_asset/);
  const formStart=site.indexOf("async productForm(id){");
  const formEnd=site.indexOf("\n  orders(){",formStart);
  const form=site.slice(formStart,formEnd);
  const removeStart=form.indexOf("for(const file of d.removedDigitalFiles");
  const removeEnd=form.indexOf("let autoPublished=false",removeStart);
  const removal=form.slice(removeStart,removeEnd);
  assert.ok(removal.indexOf("product_digital_assets').delete()") < removal.indexOf(".storage.from('digital-deliveries').remove("));
});

test("digital order history gives the buyer access without a duplicate detail-page block", () => {
  const orderStart=site.indexOf("async orderDetail(id){");
  const orderEnd=site.indexOf("\n  /* ---------- COMMANDES (vendeur) ---------- */",orderStart);
  const order=site.slice(orderStart,orderEnd);
  assert.match(order,/const digitalPaid=/);
  assert.match(order,/createSignedUrl\(asset\.storage_path,120\)/);
  assert.match(order,/const digitalCard=digitalProductIds\.length/);
  assert.match(order,/const courseCard=courseItems\.length/);
  assert.doesNotMatch(site,/valexDigitalOrderFiles/);
});

test("turning off variants keeps their photos visible as general product photos", () => {
  const formStart=site.indexOf("async productForm(id){");
  const formEnd=site.indexOf("\n  orders(){",formStart);
  const form=site.slice(formStart,formEnd);
  assert.match(form,/if\(!d\.has_variants\)\{[\\s\\S]*?d\.imgs\.forEach\(im=>\{im\.variantKey=''\;\}\)/);
  assert.match(form,/else if\(d\.productType!=='physical'\)\{[\\s\\S]*?d\.imgs\.forEach\(im=>\{im\.variantKey=''\;\}\)/);
});

