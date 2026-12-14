import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const ORIGIN="https://valexboutique.store";
const isR2VideoPath=(path:string)=>{const p=String(path||"").split("/");return p.length===2&&/^r2-[0-9a-f-]{36}\.(?:mp4|webm|mov)$/i.test(p[1]);};
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 const origin=req.headers.get("origin");if(origin&&origin!=="https://valexboutique.store")return json({error:"origin_not_allowed"},403);
 const url=Deno.env.get("SUPABASE_URL"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!serviceKey)return json({error:"server_not_configured"},500);
 let body:any;try{body=await req.json();}catch{return json({error:"invalid_json"},400);}
 const postIds=Array.isArray(body?.postIds)?body.postIds.slice(0,50):[];
 if(!postIds.length||postIds.some((id:unknown)=>typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)))return json({error:"invalid_post_ids"},400);
 const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:posts,error}=await admin.from("video_posts").select("id,storage_path").in("id",postIds).eq("moderation_status","published");
 if(error)return json({error:"published_video_lookup_failed"},500);
 const urls:Record<string,string>={};
 for(const post of posts||[]){if(isR2VideoPath(post.storage_path)){urls[post.id]=ORIGIN+"/media/videos/"+String(post.storage_path).split("/").map(encodeURIComponent).join("/");continue;}const {data,error:signError}=await admin.storage.from("product-videos").createSignedUrl(post.storage_path,3600);if(!signError&&data?.signedUrl)urls[post.id]=data.signedUrl;}
 return json({urls,expiresIn:3600});
});