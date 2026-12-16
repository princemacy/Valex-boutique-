import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=(path)=>readFileSync(new URL(path,import.meta.url),"utf8");
test("les vidéos produit passent par la publication libre et le classement automatique IA",()=>{
 const migration=read("../supabase/migrations/20261212113000_private_product_video_pipeline_and_seller_delivery_fee.sql");
 const site=read("../site/index.html"),edge=read("../supabase/functions/valex-auto-moderate/index.ts"),manualEdge=read("../supabase/functions/valex-media-moderation/index.ts");
 assert.match(migration,/'video-staging'/);assert.match(migration,/'product-videos-public'/);assert.match(migration,/video_staging_owner_insert/);assert.match(migration,/video_staging_owner_read/);
 assert.match(site,/uploadR2Video\(file,'post',postId,contentType\)/);assert.match(site,/moderateVideoRequestWithRetry\(\{postId\}\)/);assert.match(site,/shop_id:eligibleShop/);
 assert.match(site,/id="vpType"/);
 assert.match(site,/value="product"/);
 assert.match(site,/value="general"/);
 assert.match(site,/publication_type:publicationType/);
 assert.match(site,/id="videoProductSelect"/);
 assert.match(site,/requested_product_id:selectedProductId/);
 assert.match(site,/Description et hashtags/);
 assert.doesNotMatch(site,/publishProductVideo|vpP|readVideoDuration/);
 assert.match(site,/videoUrl\(p\.video_path\)/);assert.match(edge,/asset\.kind === "video"/);assert.match(edge,/destination === "product-videos-public"/);assert.match(manualEdge,/r2VideoAction\("publish", assetId, token\)/);assert.match(edge,/video_path: asset\.storage_path/);
});
test("standalone video posts are served by short-lived signed URLs only after publication",()=>{
 const edge=read("../supabase/functions/valex-public-video-url/index.ts"),site=read("../site/index.html");
 assert.match(edge,/eq\("moderation_status","published"\)/);assert.match(edge,/createSignedUrl\(post\.storage_path,3600\)/);assert.match(site,/valex-public-video-url/);
});
test("seller delivery is a fixed seller-set fee with a 20 percent cap and no department grid",()=>{
 const migration=read("../supabase/migrations/20261212113000_private_product_video_pipeline_and_seller_delivery_fee.sql"),site=read("../site/index.html");
 assert.match(migration,/shop_delivery_no_department_grid/);assert.match(site,/20 % du prix unitaire le plus bas/);assert.match(site,/Vos frais ne peuvent pas dépasser 20 %/);assert.doesNotMatch(site,/Frais de livraison par département/);
});
test("moderators can preview staged product videos before making a human decision",()=>{
 const core=read("../site/moderation-core.mjs"),site=read("../site/index.html");
 assert.match(core,/media\.kind === "video" && media\.bucket === "video-staging"/);
 assert.match(site,/\['media-staging','video-staging'\]\.includes\(m\.bucket\)/);
 assert.match(site,/m\.kind==='video'[\s\S]*<video src=/);
});

test("seller delivery is charged only in separate mode and the database enforces the 20 percent order ceiling",()=>{
 const order=read("../supabase/migrations/20261212115000_charge_delivery_only_in_separate_mode.sql");
 const site=read("../site/index.html");
 assert.match(order,/in \('separate','zones'\)/);
 assert.match(site,/const base=def&&d\.mode==='separate'/);
 assert.match(site,/Number\(d\.shipFee\)>minUnitPrice\*0\.20/);
});

test("database rejects seller and product delivery fees above 20 percent of the lowest unit price",()=>{
 const migration=read("../supabase/migrations/20261212117000_enforce_seller_delivery_fee_cap.sql");
 assert.match(migration,/CREATE TRIGGER shop_delivery_fee_cap/);
 assert.match(migration,/CREATE TRIGGER products_shipping_fee_cap/);
 assert.match(migration,/CREATE TRIGGER product_variants_shipping_fee_cap/);
 assert.match(migration,/floor\(v_min_price::numeric\*0\.20\)/);
 assert.match(migration,/Les frais de livraison ne peuvent pas dépasser 20%%/);
});
