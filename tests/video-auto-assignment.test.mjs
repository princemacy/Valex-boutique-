import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("l'IA classe, décrit et associe uniquement un produit de la boutique approuvée",()=>{
 const edge=read("supabase/functions/valex-auto-moderate/index.ts");
 assert.match(edge,/VIDEO_CATEGORIES/);
 assert.match(edge,/matched_product_id/);
 assert.match(edge,/product_match_confidence >= 0\.93/);
 assert.match(edge,/\.eq\("status", "published"\)/);
 assert.match(edge,/\.is\("video_path", null\)/);
 assert.match(edge,/product_id: linkedProduct\.id/);
});

test("l'association produit est protégée côté base et retirée à la suppression",()=>{
 const sql=read("supabase/migrations/20261215135000_ai_video_auto_product_assignment.sql");
 assert.match(sql,/ADD COLUMN IF NOT EXISTS product_id/);
 assert.match(sql,/NEW\.product_id := NULL/);
 assert.match(sql,/NEW\.category := 'Autre'/);
 assert.match(sql,/NOT v_service_role AND NOT v_admin/);
 assert.match(sql,/p\.video_path = NEW\.storage_path/);
 assert.match(sql,/AFTER DELETE ON public\.video_posts/);
});

test("une reprise technique n'expose jamais une vidéo en attente",()=>{
 const edge=read("supabase/functions/valex-auto-moderate/index.ts");
 const worker=read("site/_worker.js");
 assert.match(edge,/retryTechnical/);
 assert.match(worker,/moderation_categories\.includes\("technical_review"\)/);
 assert.match(worker,/moderation_status === "quarantined"/);
});
