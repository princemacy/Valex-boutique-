import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const html = read("site/index.html");
const migration = read("supabase/migrations/20261220193000_public_views_catalog_search_excel_messages.sql");
const migrationV2 = read("supabase/migrations/20261224180000_catalog_search_tags_and_categories.sql");

test("product and standalone-video views are counted as qualified, daily-deduplicated views", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS views bigint NOT NULL DEFAULT 0/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS private\.content_view_dedup/);
  assert.match(migration, /PRIMARY KEY \(content_type, content_id, view_day, viewer_hash\)/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.count_content_view/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.count_content_view/);
  assert.match(migration, /private\.take_limit/);
  assert.match(migration, /interval '10 minutes'/);
  assert.match(migration, /FROM public\.catalog_products cp/);
  assert.match(html, /PRODUCT_CARD_VIEW_IO/);
  assert.match(html, /PRODUCT_CARD_VIEW_DELAY_MS=200/);
  assert.match(html, /PRODUCT_CARD_VIEW_THRESHOLD=\.35/);
  assert.match(html, /function productCardVisibleRatio\(card\)/);
  assert.match(html, /data-share-channel="whatsapp"/);
  assert.match(html, /data-share-channel="facebook"/);
  assert.match(html, /data-share-channel="instagram"/);
  assert.match(html, /data-share-channel="tiktok"/);
  assert.match(html, /navigator\.share\(\{title:shareTitle,text:shareTitle,url:shareUrl\}\)/);
  assert.match(html, /failure\.name='CatalogLoadError'/);
  assert.match(html, /Impossible de charger ces produits/);
  assert.match(html, /data-catalog-retry/);
  assert.match(html, /countContentView\('product',id\)/);
  assert.match(html, /state\.watchMs>=2200/);
  assert.match(html, /countContentView\('video',id\)/);
  assert.match(html, /feed__views/);
  const helperStart = html.indexOf("async function countContentView");
  const helperEnd = html.indexOf("\nfunction downloadExcelCsv", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helper = html.slice(helperStart, helperEnd);
  assert.match(helper, /sb\.rpc\('count_view',\{p:id\}\)/);
  assert.doesNotMatch(helper, /countContentView\('product',id\)/);
  const quickAddStart=html.indexOf("document.querySelectorAll('.qadd').forEach");
  const quickAddEnd=html.indexOf("observeProductCardViews();",quickAddStart);
  assert.ok(quickAddStart>=0&&quickAddEnd>quickAddStart);
  const quickAdd=html.slice(quickAddStart,quickAddEnd);
  assert.ok(quickAdd.includes("if(productId)countContentView('product',productId);"));
  assert.ok(quickAdd.indexOf("countContentView('product',productId)")<quickAdd.indexOf("sb.from('product_variants')"));
});

test("seller statistics ignore stale asynchronous responses after navigation or period changes", () => {
  const start = html.indexOf("let shopStatsRequestId=0;");
  const end = html.indexOf("async function forgotPw", start);
  assert.ok(start >= 0 && end > start, "seller statistics module is present");
  const stats = html.slice(start, end);
  assert.ok(stats.includes("let days=Number(sessionStorage.getItem('valex_sd')||30);"));
  assert.ok(stats.includes("if(![7,30,90].includes(days)||(days===90&&!isPro(S.shop.pro_until)))"));
  assert.ok(stats.includes("const renderId=++shopStatsRequestId"));
  assert.ok(stats.includes("const routeToken=location.hash"));
  assert.ok(stats.includes("if(renderId!==shopStatsRequestId||location.hash!==routeToken)return;"));
  assert.ok(stats.includes("if(!statsHost||renderId!==shopStatsRequestId||location.hash!==routeToken)return;"));
  assert.ok(stats.includes("const statsHost=$('#sres');"));
});
test("catalog search supports real server-side sorting and useful filters", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.catalog_search/);
  assert.match(migration, /p_min_price bigint/);
  assert.match(migration, /p_max_price bigint/);
  assert.match(migration, /p_bundle_offer boolean/);
  assert.match(migration, /WHEN p_sort = 'best_selling'/);
  assert.match(migration, /WHEN p_sort = 'most_viewed'/);
  assert.match(migration, /WHEN p_sort = 'top_rated'/);
  assert.match(html, /\['vues','Plus consultés'\]/);
  assert.match(html, /\['notes','Mieux notés'\]/);
  assert.match(html, /\['deals','Meilleures réductions'\]/);
  assert.match(html, /sb\.rpc\('catalog_search_v2'/);
  for (const filter of ["fVerified", "fVideo", "fBundle", "fRating", "fPromo", "fStock"]) {
    assert.ok(html.includes(filter), "missing search filter: " + filter);
  }
});

test("Excel-compatible exports include inventory and statistics data", () => {
  assert.match(html, /function downloadExcelCsv/);
  assert.match(html, /const csv='\\uFEFF'/);
  assert.match(html, /join\('\\r\\n'\)/);
  assert.match(html, /exportProductsExcel/);
  assert.match(html, /exportStatsExcel/);
  assert.match(html, /Code-barres/);
  assert.match(html, /Ventes \(GDS\)/);
});

test("private conversations accept and safely render Excel and CSV attachments", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS attachment_filename text/);
  assert.match(migration, /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  assert.match(migration, /application\/vnd\.ms-excel/);
  assert.match(migration, /message_attachments_upload_sender/);
  assert.match(html, /accept="image\/\*,audio\/\*,\.xlsx,\.xls,\.csv/);
  assert.match(html, /spreadsheetMimeByExt/);
  assert.match(html, /isMessageSpreadsheet/);
  assert.match(html, /attachment_filename:attachmentFilename/);
  assert.match(html, /class="msg-document"/);
  assert.match(html, /Document Excel/);
});

test("catalog v2 supports prefix search, AI tags, delivery filters and expanded categories", () => {
  assert.ok(migrationV2.includes("ADD COLUMN IF NOT EXISTS search_tags text[]"));
  assert.match(migrationV2, /products_search_tags_gin_idx/);
  assert.ok(migrationV2.includes("CREATE OR REPLACE FUNCTION public.catalog_search_v2"));
  assert.match(migrationV2, /SECURITY INVOKER/);
  assert.match(migrationV2, /p_delivery_24h boolean/);
  assert.match(migrationV2, /p_delivery_48h boolean/);
  assert.match(migrationV2, /p_free_delivery boolean/);
  assert.match(migrationV2, /p_badged boolean/);
  assert.match(migrationV2, /mode-manteaux-vestes/);
  assert.match(migrationV2, /alimentation-boissons/);
  assert.match(migrationV2, /auto-pieces/);
  assert.match(migrationV2, /sport-fitness/);
  assert.ok(migrationV2.includes("char_length(btrim(p_text)) = 1"));
  assert.ok(html.includes("max-height:min(68vh,560px)"));
  assert.ok(html.includes('id="fSort"'));
  assert.ok(html.includes("SORTS.map(([k,l])"));
  assert.ok(html.includes("Trier et filtrer"));
  assert.ok(html.includes("f.sort=$('#fSort').value"));
  assert.match(html, /p_delivery_24h/);
  assert.match(html, /p_free_delivery/);
  assert.equal((html.match(/q\.addEventListener\('focus'/g) || []).length, 0);
  assert.match(html, /function categoryMatches\(term\)/);
  assert.match(html, /searchTimer=setTimeout/);
  assert.ok(html.includes('<details class="search-subcategories">'));
  assert.ok(html.includes('<div class="search-subcategory-list">'));
  const publish = read("site/publication-2-etapes.js");
  assert.match(publish, /search_tags: searchTags/);
  const ai = read("supabase/functions/valex-ai/index.ts");
  const sw = read("site/sw.js");
  assert.ok(publish.includes('ctx.callAI("classify_product"'));
  assert.match(publish, /search_tags: searchTags/);
  assert.match(publish, /selected_category_label/);
  assert.match(ai, /search_tags/);
  assert.match(ai, /N'ajoute jamais une marque/);
  assert.match(sw, /valex-static-v138/);
});

test("un produit affiché à l'écran compte comme une vue, où qu'il apparaisse", () => {
  const start = html.indexOf("function startProductCardViews()");
  assert.ok(start > 0);
  const starter = html.slice(start, html.indexOf("\nstartProductCardViews();", start));
  // Branché sur la page, pas sur bindCards : une redéfinition de bindCards avait coupé le comptage.
  assert.match(starter, /new MutationObserver\(look\)\.observe\(document\.body/);
  assert.match(html, /\nstartProductCardViews\(\);/);
  assert.match(html, /sb\.rpc\('count_product_views',\{p_ids:/);
  const sql = read("supabase/migrations/20270102170000_product_views_on_screen.sql");
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.count_product_views/);
  assert.match(sql, /content_view_dedup/);
  assert.match(sql, /cardinality\(p_ids\) > 60/);
  assert.match(sql, /TO anon, authenticated, service_role/);
});
