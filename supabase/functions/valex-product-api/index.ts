import { createClient } from "npm:@supabase/supabase-js@2.45.4";
const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!, SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY")||"";
const admin=createClient(SUPABASE_URL,SERVICE,{auth:{persistSession:false}}), SCOPES=["products:read:public","products:read:owned","products:read:delegated","mcp:products:read","products:create","products:update","products:delete","media:upload","media:delete","mcp:products:write","products:publish","videos:publish"], MCP_LEGACY="2025-03-26", MCP_CURRENT="2026-07-28";
const MAX_PRODUCT_IMAGE_BYTES=3*1024*1024;
const MCP_RESOURCE="https://valexboutique.store/api/product/mcp";
const MCP_RESOURCE_METADATA="https://valexboutique.store/.well-known/oauth-protected-resource/api/product/mcp";
const OAUTH_ISSUER=SUPABASE_URL.replace(/\/$/,"")+"/auth/v1";
const IMAGE_TYPES:Record<string,string>={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
function cors(o:string|null){return{"Access-Control-Allow-Origin":o&&/^https:\/\/(www\.)?valexboutique\.store$/.test(o)?o:"https://valexboutique.store","Access-Control-Allow-Headers":"authorization, apikey, content-type, accept, x-valex-api-key, mcp-protocol-version, mcp-method, mcp-name, idempotency-key","Access-Control-Allow-Methods":"GET, POST, PATCH, DELETE, OPTIONS","Access-Control-Expose-Headers":"Mcp-Session-Id, WWW-Authenticate","Vary":"Origin"}}
function out(d:unknown,s=200,o:string|null=null,h:Record<string,string>={}){return new Response(JSON.stringify(d),{status:s,headers:{...cors(o),...h,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}})}
function fail(m:string,s:number,c:string,o:string|null){return out({error:{message:m,code:c}},s,o)}
function bearer(r:Request){return(r.headers.get("authorization")||"").match(/^Bearer\s+(.+)$/i)?.[1]||""}
function b64(b:Uint8Array){let s="";for(const x of b)s+=String.fromCharCode(x);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"")}
async function hash(v:string){const encoded=new TextEncoder().encode(v),copy=new Uint8Array(encoded.byteLength);copy.set(encoded);const d=await crypto.subtle.digest("SHA-256",copy.buffer);return[...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function user(r:Request){const t=bearer(r);if(!ANON||!t||t.startsWith("vax_live_"))return null;const c=createClient(SUPABASE_URL,ANON,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+t}}});const{data,error}=await c.auth.getUser(t);return error?null:data.user||null}
function jwtClaims(token:string){
 try{
  const part=token.split(".")[1];
  if(!part)return null;
  const base=part.replace(/-/g,"+").replace(/_/g,"/");
  const binary=atob(base+"=".repeat((4-base.length%4)%4));
  const bytes=Uint8Array.from(binary,x=>x.charCodeAt(0));
  const value=JSON.parse(new TextDecoder().decode(bytes));
  return value&&typeof value==="object"&&!Array.isArray(value)?value:null;
 }catch(_){return null}
}
function oauthChallenge(extra:Record<string,string>={}){
 return {
  "WWW-Authenticate":'Bearer resource_metadata="'+MCP_RESOURCE_METADATA+'", scope="email"'+(extra.error?', error="'+extra.error+'"':"")
 };
}
async function oauthKeyAuth(r:Request,o:string|null){
 const token=bearer(r);
 if(!token||token.startsWith("vax_live_")||r.headers.has("x-valex-api-key"))
  return{response:out({error:{message:"Connectez votre compte VAlex pour autoriser cet assistant.",code:"oauth_authorization_required"}},401,o,oauthChallenge())};
 const claims=jwtClaims(token);
 const issuer=OAUTH_ISSUER;
 const aud=claims?.aud;
 const audOk=aud==="authenticated"||(Array.isArray(aud)&&aud.includes("authenticated"));
 const now=Math.floor(Date.now()/1000);
 if(!claims||claims.iss!==issuer||!audOk||claims.role!=="authenticated"||
    typeof (claims.sub||claims.user_id)!=="string"||typeof claims.client_id!=="string"||
    !/^[0-9a-f-]{36}$/i.test(claims.client_id)||
    !Number.isInteger(claims.exp)||claims.exp<=now||
    (claims.nbf!==undefined&&(!Number.isInteger(claims.nbf)||claims.nbf>now))){
  return{response:out({error:{message:"Jeton OAuth VAlex invalide ou expiré.",code:"invalid_oauth_token"}},401,o,oauthChallenge({error:"invalid_token"}))};
 }
 const account=await user(r);
 if(!account||account.id!==(claims.sub||claims.user_id)){
  return{response:out({error:{message:"La session OAuth ne correspond pas au compte VAlex.",code:"oauth_subject_mismatch"}},401,o,oauthChallenge({error:"invalid_token"}))};
 }
 const{data:k,error}=await admin.rpc("valex_product_api_oauth_key_lookup",{p_owner_id:account.id,p_client_id:claims.client_id});
 if(error||!k){
  return{response:out({error:{message:"Cette application n’a pas d’autorisation VAlex active. Reconnectez-la et acceptez l’accès.",code:"oauth_consent_required"}},401,o,oauthChallenge({error:"invalid_token"}))};
 }
 const{data:ok,error:rateError}=await admin.rpc("valex_product_api_consume_rate_limit",{p_api_key_id:k.id,p_limit:k.rate_limit_per_minute});
 if(rateError||ok!==true)return{response:fail("Limite de requêtes atteinte. Réessayez dans une minute.",429,"rate_limit_exceeded",o)};
 await admin.rpc("valex_product_api_key_touch",{p_key_id:k.id});
 return{key:k,account};
}
async function oauthConnectionActivate(r:Request,o:string|null){
 const account=await user(r);
 if(!account)return fail("Connectez-vous à VAlex pour autoriser l’assistant.",401,"authentication_required",o);
 const body:any=await r.json().catch(()=>null);
 const authorizationId=typeof body?.authorization_id==="string"?body.authorization_id.trim():"";
 const allowCreate=body?.allow_create===true,allowPublish=body?.allow_publish===true,allowUpdate=body?.allow_update===true,allowVideos=body?.allow_videos===true;
 if(authorizationId.length<12||authorizationId.length>256)return fail("Demande d’autorisation OAuth invalide.",400,"invalid_authorization_id",o);
 if(body?.allow_create!==undefined&&typeof body.allow_create!=="boolean")return fail("Choix de création invalide.",400,"invalid_permission_choice",o);
 if(body?.allow_publish!==undefined&&typeof body.allow_publish!=="boolean")return fail("Choix de publication invalide.",400,"invalid_permission_choice",o);
 if(body?.allow_videos!==undefined&&typeof body.allow_videos!=="boolean")return fail("Choix de vidéo invalide.",400,"invalid_permission_choice",o);
 if(body?.allow_update!==undefined&&typeof body.allow_update!=="boolean")return fail("Choix de modification invalide.",400,"invalid_permission_choice",o);
 if(allowPublish&&!allowCreate)return fail("Pour autoriser la publication, autorisez aussi la création des brouillons.",400,"publication_requires_creation_scope",o);
 const raw="vax_live_"+b64(crypto.getRandomValues(new Uint8Array(32)));
 const{data,error}=await admin.rpc("valex_product_api_oauth_connection_activate",{
  p_owner_id:account.id,p_authorization_id:authorizationId,p_key_hash:await hash(raw),
  p_allow_create:allowCreate,p_allow_publish:allowPublish,p_allow_update:allowUpdate,p_allow_videos:allowVideos
 });
 if(error){
  const status=error.code==="42501"?403:error.code==="22023"?400:error.code==="23514"?409:503;
  const message=status===403?"L’autorisation doit être approuvée depuis votre compte VAlex et concerner le serveur MCP VAlex.":status===400?"La sélection des autorisations est invalide.":status===409?"Cinq connexions ou clés actives sont déjà associées à votre compte. Révoquez-en une avant d’en ajouter une autre.":"Impossible d’activer cette connexion OAuth. Réessayez depuis la page de consentement.";
  return fail(message,status,status===409?"active_connection_limit_reached":"oauth_connection_activation_failed",o);
 }
 return out({connected:true,connection:data},200,o);
}
async function keyAuth(r:Request,scope:string|string[],o:string|null){const legacy=r.headers.get("x-valex-api-key")||"",token=bearer(r);if(legacy&&token&&legacy!==token)return{response:fail("Deux clés API différentes ont été fournies. Utilisez une seule clé par requête.",400,"conflicting_api_keys",o)};const raw=token||legacy;if(!/^vax_live_[A-Za-z0-9_-]{40,60}$/.test(raw))return{response:out({error:{message:"Clé API absente ou invalide.",code:"invalid_api_key"}},401,o,{"WWW-Authenticate":'Bearer realm="VAlex MCP", error="invalid_token"'})};const{data:k,error}=await admin.rpc("valex_product_api_key_lookup",{p_key_hash:await hash(raw)});if(error||!k)return{response:out({error:{message:"Clé API absente ou invalide.",code:"invalid_api_key"}},401,o,{"WWW-Authenticate":'Bearer realm="VAlex MCP", error="invalid_token"'})};const required=Array.isArray(scope)?scope:[scope];if(!Array.isArray(k.scopes)||!required.some(x=>k.scopes.includes(x)))return{response:out({error:{message:"Autorisation insuffisante.",code:"insufficient_scope"}},403,o,{"WWW-Authenticate":'Bearer realm="VAlex MCP", error="insufficient_scope"'})};const{data:ok,error:e}=await admin.rpc("valex_product_api_consume_rate_limit",{p_api_key_id:k.id,p_limit:k.rate_limit_per_minute});if(e||ok!==true)return{response:fail("Limite de requêtes atteinte. Réessayez dans une minute.",429,"rate_limit_exceeded",o)};await admin.rpc("valex_product_api_key_touch",{p_key_id:k.id});return{key:k}}
async function log(k:any,c:string|null,e:string,s:number){try{await admin.rpc("valex_product_api_log",{p_api_key_id:k.id,p_owner_id:k.owner_id,p_product_code:c,p_endpoint:e,p_http_status:s})}catch(_){}}
async function shaBytes(bytes:Uint8Array){const copy=new Uint8Array(bytes.byteLength);copy.set(bytes);const d=await crypto.subtle.digest("SHA-256",copy.buffer);return[...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,"0")).join("")}
function validImageSignature(bytes:Uint8Array,mime:string){
 if(mime==="image/jpeg")return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
 if(mime==="image/png")return bytes.length>=8&&[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((x,i)=>bytes[i]===x);
 if(mime==="image/webp")return bytes.length>=12&&String.fromCharCode(...bytes.subarray(0,4))==="RIFF"&&String.fromCharCode(...bytes.subarray(8,12))==="WEBP";
 return false;
}
function jsonPayload(value:unknown){return value!==null&&typeof value==="object"&&!Array.isArray(value)}
async function readBounded(r:Request|Response,limit:number):Promise<Uint8Array|null>{
 const reader=r.body?.getReader();if(!reader)return null;
 const chunks:Uint8Array[]=[];let total=0;
 try{
  while(true){
   const part=await reader.read();if(part.done)break;
   const chunk=part.value as Uint8Array;total+=chunk.byteLength;
   if(total>limit){await reader.cancel();return null;}
   chunks.push(chunk);
  }
 }catch(_){return null;}
 const output=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){output.set(chunk,offset);offset+=chunk.byteLength;}
 return output;
}
function apiError(message:string,code:string,status=400){return{status,body:{error:{message,code}}}}
async function createProduct(key:any,payload:any,idempotencyKey:string){
 if(!jsonPayload(payload))return apiError("Le corps doit être un objet JSON.","invalid_product_payload");
 if(!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey||""))return apiError("Ajoutez un en-tête Idempotency-Key unique (8 à 128 caractères).","idempotency_key_required");
 const allowed=["shop_id","title","description","category_id","base_price_cents","stock","condition","audience","occasions","age_group","kid_gender","plus_size","barcode","sell_unit","units_per_pack","minimum_order_quantity","max_per_buyer","piece_mode","included_pieces","delivery_scope","delivery_departments","product_type","color_label","search_tags","ship_fee_cents"];
 if(Object.keys(payload).some(x=>!allowed.includes(x)))return apiError("Un ou plusieurs champs ne sont pas autorisés.","invalid_product_fields");
 const title=String(payload.title||"").trim(),description=String(payload.description||"").trim();
 const price=Number(payload.base_price_cents),stock=payload.stock===undefined?1:Number(payload.stock);
 if(title.length<2||title.length>160||description.length<2||description.length>3000||
   !/^[0-9a-f-]{36}$/i.test(String(payload.category_id||""))||
   !Number.isSafeInteger(price)||price<=0||!Number.isSafeInteger(stock)||stock<0||stock>1000000){
  return apiError("Titre, description, catégorie, prix ou stock invalide.","invalid_product_payload");
 }
 const shopId=String(payload.shop_id||"");
 if(!/^[0-9a-f-]{36}$/i.test(shopId))return apiError("shop_id est requis et doit désigner une boutique VAlex.","invalid_shop_id");
 const clean={...payload,title,description,base_price_cents:price,stock};
 delete clean.shop_id;
 const{data,error}=await admin.rpc("valex_product_api_product_create",{
  p_api_key_id:key.id,p_shop_id:shopId,
  p_idempotency_key:idempotencyKey,p_payload:clean
 });
 if(error)return apiError(/autorisé|autorisation|boutique|permission|bloqué/i.test(error.message||"")?"Cette clé ou ce compte n’est pas autorisé à créer un produit dans cette boutique.":"La création du brouillon a échoué : "+String(error.message||"erreur serveur").slice(0,180),
  error.code==="42501"?"product_create_forbidden":"product_create_failed",error.code==="42501"?403:400);
 return{status:201,body:data};
}
async function addProductImage(key:any,productId:string,bytes:Uint8Array,mime:string){
 if(!/^[0-9a-f-]{36}$/i.test(productId))return apiError("Identifiant de produit invalide.","invalid_product_id");
 const ext=IMAGE_TYPES[mime];
 if(!ext)return apiError("Format photo refusé. Utilisez JPEG, PNG ou WebP.","unsupported_image_type");
 if(!bytes.length||bytes.length>MAX_PRODUCT_IMAGE_BYTES)return apiError("La photo doit peser au maximum 3 Mo.","image_size_invalid",413);
 if(!validImageSignature(bytes,mime))return apiError("Le contenu du fichier ne correspond pas à son format déclaré.","image_signature_mismatch");
 const path=key.owner_id+"/"+crypto.randomUUID()+"."+ext;
 const{data:assetId,error:claimError}=await admin.rpc("valex_product_api_media_claim",{
  p_api_key_id:key.id,p_product_id:productId,p_path:path,p_mime:mime,
  p_bytes:bytes.length,p_sha256:await shaBytes(bytes),p_width:null,p_height:null
 });
 if(claimError||!assetId)return apiError("Réservation de la photo refusée : "+String(claimError?.message||"média indisponible").slice(0,160),
  "media_claim_failed",claimError?.code==="42501"?403:400);
 const{error:uploadError}=await admin.storage.from("media-staging").upload(path,bytes,{
  contentType:mime,cacheControl:"31536000",upsert:false
 });
 if(uploadError){
  await admin.rpc("valex_product_api_media_release",{p_api_key_id:key.id,p_asset_id:assetId,p_reason:"Échec du téléversement API."});
  return apiError("Le téléversement de la photo a échoué.","media_upload_failed",503);
 }
 const{error:attachError}=await admin.rpc("valex_product_api_media_attach",{
  p_api_key_id:key.id,p_asset_id:assetId,p_product_id:productId
 });
 if(attachError){
  await admin.storage.from("media-staging").remove([path]);
  await admin.rpc("valex_product_api_media_release",{p_api_key_id:key.id,p_asset_id:assetId,p_reason:"Échec du rattachement au produit."});
  return apiError("Impossible de rattacher la photo à ce produit.","media_attach_failed",403);
 }
 let moderation:any=null;
 try{
  const moderationHeaders:Record<string,string>={
   "Authorization":"Bearer "+SERVICE,
   "apikey":SERVICE,
   "Content-Type":"application/json"
  };
  if(typeof key.raw_key==="string"&&key.raw_key)moderationHeaders["x-valex-api-key"]=key.raw_key;
  else moderationHeaders["x-valex-api-key-id"]=String(key.id);
  const response=await fetch(SUPABASE_URL+"/functions/v1/valex-auto-moderate",{
   method:"POST",
   headers:moderationHeaders,
   body:JSON.stringify({assetId})
  });
  moderation=await response.json().catch(()=>null);
  if(!response.ok)throw new Error("moderation_http_"+response.status);
 }catch(_){
  return{status:202,body:{object:"valex.product_image",asset_id:assetId,status:"quarantined",published:false,
   message:"La photo a été reçue. Le contrôle automatique est temporairement indisponible; le produit reste en brouillon."}};
 }
 if(moderation?.published!==true||moderation?.status!=="published"){
  return{status:202,body:{object:"valex.product_image",asset_id:assetId,status:moderation?.status||"quarantined",
   published:false,reason:String(moderation?.reason||moderation?.code||"Contrôle en attente").slice(0,240),
   message:"La photo n’est pas approuvée. Le produit reste en brouillon."}};
 }
 const{data:existing,error:existingError}=await admin.from("product_images").select("position").eq("product_id",productId).order("position",{ascending:false}).limit(1);
 if(existingError){
  await admin.storage.from("product-images").remove([path]);
  await admin.rpc("valex_product_api_media_release",{p_api_key_id:key.id,p_asset_id:assetId,p_reason:"Lecture de la galerie impossible après modération."});
  return apiError("Photo contrôlée, mais l’enregistrement de sa position a échoué. Contactez l’assistance.","product_image_index_failed",503);
 }
 const position=(existing?.[0]?.position??-1)+1;
 const{error:imageError}=await admin.from("product_images").insert({
  product_id:productId,storage_path:path,position,is_primary:position===0,color:null,variant_id:null
 });
 if(imageError){
  await admin.storage.from("product-images").remove([path]);
  await admin.rpc("valex_product_api_media_release",{p_api_key_id:key.id,p_asset_id:assetId,p_reason:"Enregistrement de la photo approuvée impossible."});
  return apiError("La photo a été contrôlée mais n’a pas pu être associée à la fiche.","product_image_save_failed",503);
 }
 return{status:201,body:{object:"valex.product_image",asset_id:assetId,status:"approved",published:true,
  image_url:admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,position}};
}
// Lien public en https seulement : ni adresse IP, ni nom interne, ni redirection vers l'un d'eux.
function publicImageUrl(value:string):URL|null{
 try{
  const u=new URL(value),h=u.hostname.toLowerCase();
  if(u.protocol!=="https:"||u.username||u.password||u.port||!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(h)||/(?:^|\.)(?:localhost|local|internal|intranet|lan|home|arpa)$/.test(h))return null;
  return u;
 }catch(_){return null}
}
async function addProductImageFromUrl(key:any,productId:string,value:string){
 if(!/^[0-9a-f-]{36}$/i.test(productId))return apiError("Identifiant de produit invalide.","invalid_product_id");
 let target=publicImageUrl(value);
 if(!target)return apiError("Lien de photo invalide. Utilisez un lien public en https.","invalid_image_url");
 const{data:allowed,error}=await admin.rpc("valex_product_api_photo_rights_ok",{p_api_key_id:key.id,p_product_id:productId});
 if(error||allowed!==true)return apiError("Notez d’abord qui autorise l’usage des photos (photo_rights) pour ce produit.","photo_rights_required",403);
 try{
  for(let hop=0;hop<4;hop++){
   const response:Response=await fetch(target,{redirect:"manual",signal:AbortSignal.timeout(15000),headers:{"Accept":"image/jpeg,image/png,image/webp"}});
   if(response.status>=300&&response.status<400){
    await response.body?.cancel();
    target=publicImageUrl(new URL(response.headers.get("location")||"",target).href);
    if(!target)return apiError("Le lien de la photo redirige vers une adresse refusée.","invalid_image_url");
    continue;
   }
   if(!response.ok){await response.body?.cancel();return apiError("La photo n’a pas pu être téléchargée.","image_download_failed",502);}
   const bytes=await readBounded(response,MAX_PRODUCT_IMAGE_BYTES);
   if(!bytes)return apiError("La photo est vide ou dépasse 3 Mo.","image_size_invalid",413);
   const mime=Object.keys(IMAGE_TYPES).find(x=>validImageSignature(bytes,x));
   if(!mime)return apiError("Format photo refusé. Utilisez JPEG, PNG ou WebP.","unsupported_image_type");
   return await addProductImage(key,productId,bytes,mime);
  }
 }catch(_){return apiError("La photo n’a pas pu être téléchargée.","image_download_failed",502);}
 return apiError("Trop de redirections pour cette photo.","image_download_failed",502);
}
async function publishProduct(key:any,productId:string){
 if(!/^[0-9a-f-]{36}$/i.test(productId))return apiError("Identifiant de produit invalide.","invalid_product_id");
 const{data,error}=await admin.rpc("valex_product_api_product_publish",{p_api_key_id:key.id,p_product_id:productId});
 if(error)return apiError(String(error.message||"Publication refusée").slice(0,220),
  error.code==="42501"?"product_publish_forbidden":"product_publish_failed",error.code==="42501"?403:409);
 return{status:200,body:data};
}
async function ownerProductRpc(name:string,params:Record<string,unknown>,code:string){
 const{data,error}=await admin.rpc(name,params);
 if(error)return apiError(String(error.message||"Action refusée").slice(0,220),error.code==="42501"?code+"_forbidden":code+"_failed",error.code==="42501"?403:400);
 return{status:200,body:data};
}
async function hideProduct(key:any,productId:string){
 if(!/^[0-9a-f-]{36}$/i.test(productId))return apiError("Identifiant de produit invalide.","invalid_product_id");
 return ownerProductRpc("valex_product_api_product_hide",{p_api_key_id:key.id,p_product_id:productId},"product_hide");
}
async function setProductSource(key:any,productId:string,payload:any){
 if(!/^[0-9a-f-]{36}$/i.test(productId))return apiError("Identifiant de produit invalide.","invalid_product_id");
 return ownerProductRpc("valex_product_api_source_set",{p_api_key_id:key.id,p_product_id:productId,p_payload:payload},"product_source");
}
async function listProductSources(key:any,shopId:string,limit:number,offset:number){
 if(!/^[0-9a-f-]{36}$/i.test(shopId))return apiError("Identifiant de boutique invalide.","invalid_shop_id");
 if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0)return apiError("Pagination invalide.","invalid_pagination");
 return ownerProductRpc("valex_product_api_source_list",{p_api_key_id:key.id,p_shop_id:shopId,p_limit:limit,p_offset:offset},"product_source_list");
}
async function listShops(key:any){
 const{data,error}=await admin.rpc("valex_product_api_shop_list",{p_api_key_id:key.id});
 if(error)return apiError(String(error.message||"Lecture des boutiques refusée").slice(0,220),
  error.code==="42501"?"shop_list_forbidden":"shop_list_failed",error.code==="42501"?403:400);
 return{status:200,body:data};
}
async function listProducts(key:any,shopId:string,status:string|null,query:string,limit:number,offset:number){
 if(!/^[0-9a-f-]{36}$/i.test(shopId))return apiError("Identifiant de boutique invalide.","invalid_shop_id");
 if(status!==null&&!["all","draft","published","suspended"].includes(status))return apiError("Filtre de statut invalide.","invalid_product_status");
 if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>100000)return apiError("Pagination invalide (limite 1–100, décalage 0–100000).","invalid_pagination");
 if(query.length>120)return apiError("La recherche est limitée à 120 caractères.","invalid_query");
 const{data,error}=await admin.rpc("valex_product_api_product_list",{
  p_api_key_id:key.id,p_shop_id:shopId,p_status:status,p_query:query||null,p_limit:limit,p_offset:offset
 });
 if(error)return apiError(String(error.message||"Lecture du catalogue refusée").slice(0,220),
  error.code==="42501"?"product_list_forbidden":"product_list_failed",error.code==="42501"?403:400);
 return{status:200,body:data};
}
async function updateProduct(key:any,productId:string,payload:any){
 if(!/^[0-9a-f-]{36}$/i.test(productId))return apiError("Identifiant de produit invalide.","invalid_product_id");
 if(!jsonPayload(payload)||!Object.keys(payload).length)return apiError("Ajoutez au moins un champ à modifier.","empty_product_update");
 const{data,error}=await admin.rpc("valex_product_api_product_update",{p_api_key_id:key.id,p_product_id:productId,p_payload:payload});
 if(error)return apiError(String(error.message||"Modification refusée").slice(0,220),
  error.code==="42501"?"product_update_forbidden":"product_update_failed",error.code==="42501"?403:400);
 return{status:200,body:data};
}
async function updateVariant(key:any,productId:string,variantId:string,payload:any){
 if(!/^[0-9a-f-]{36}$/i.test(productId)||!/^[0-9a-f-]{36}$/i.test(variantId))return apiError("Identifiant de produit ou de variante invalide.","invalid_variant_id");
 if(!jsonPayload(payload)||!Object.keys(payload).length)return apiError("Ajoutez au moins un champ à modifier.","empty_variant_update");
 const{data,error}=await admin.rpc("valex_product_api_variant_update",{p_api_key_id:key.id,p_product_id:productId,p_variant_id:variantId,p_payload:payload});
 if(error)return apiError(String(error.message||"Modification de la variante refusée").slice(0,220),
  error.code==="42501"?"product_update_forbidden":"variant_update_failed",error.code==="42501"?403:400);
 return{status:200,body:data};
}
async function deleteProduct(key:any,productId:string){
 if(!/^[0-9a-f-]{36}$/i.test(productId))return apiError("Identifiant de produit invalide.","invalid_product_id");
 const{data,error}=await admin.rpc("valex_product_api_product_delete",{p_api_key_id:key.id,p_product_id:productId});
 if(error)return apiError(String(error.message||"Suppression refusée").slice(0,220),
  error.code==="42501"?"product_delete_forbidden":"product_delete_failed",error.code==="42501"?403:409);
 let cleanupPending=false;
 for(const bucket of ["product-images","media-staging"]){
  const paths=(Array.isArray(data?.media)?data.media:[]).filter((x:any)=>x&&x.bucket===bucket&&typeof x.path==="string").map((x:any)=>x.path);
  if(paths.length){const{error:removeError}=await admin.storage.from(bucket).remove(paths);if(removeError)cleanupPending=true;}
 }
 return{status:200,body:{...data,media:undefined,media_cleanup_pending:cleanupPending}};
}
async function removeProductImage(key:any,productId:string,imageId:string){
 if(!/^[0-9a-f-]{36}$/i.test(productId)||!/^[0-9a-f-]{36}$/i.test(imageId))return apiError("Identifiant de produit ou de photo invalide.","invalid_image_id");
 const{data,error}=await admin.rpc("valex_product_api_media_delete",{p_api_key_id:key.id,p_product_id:productId,p_image_id:imageId});
 if(error)return apiError(String(error.message||"Suppression de la photo refusée").slice(0,220),
  error.code==="42501"?"media_delete_forbidden":"media_delete_failed",error.code==="42501"?403:409);
 let cleanupPending=false;
 if(data?.bucket==="product-images"&&typeof data.path==="string"){
  const{error:removeError}=await admin.storage.from("product-images").remove([data.path]);
  cleanupPending=Boolean(removeError);
 }
 return{status:200,body:{...data,path:undefined,media_cleanup_pending:cleanupPending}};
}
async function lookup(code:string,key:any){
 if(!/^\d{10}$/.test(code))return{status:400,body:{error:{code:"invalid_product_code",message:"Le code produit doit contenir exactement dix chiffres."}}};
 const{data:p,error}=await admin.from("products").select("id,public_code,shop_id,category_id,title,description,condition,status,base_price_cents,compare_at_cents,has_variants,audience,occasions,age_group,kid_gender,plus_size,color_label,sell_unit,units_per_pack,max_per_buyer,published_at").eq("public_code",code).eq("is_demo",false).maybeSingle();
 if(error)return{status:503,body:{error:{code:"catalog_unavailable",message:"Le catalogue VAlex est momentanément indisponible."}}};
 if(!p)return{status:404,body:{error:{code:"product_not_found",message:"Aucun produit accessible ne correspond à ce code."}}};
 const ownedScope=Array.isArray(key?.scopes)&&key.scopes.includes("products:read:owned");
 const delegatedScope=Array.isArray(key?.scopes)&&key.scopes.includes("products:read:delegated");
 const publicScope=Array.isArray(key?.scopes)&&(key.scopes.includes("products:read:public")||key.scopes.includes("mcp:products:read"));
 const shopResult=await admin.from("shops").select("id,owner_id,name,slug,activity,description,city,department,logo_url,is_verified,status,is_active").eq("id",p.shop_id).maybeSingle();
 if(shopResult.error||!shopResult.data)return{status:404,body:{error:{code:"product_not_found",message:"Ce produit n’est pas actuellement accessible."}}};
 const shop=shopResult.data,isOwner=shop.owner_id===key?.owner_id,isPublished=p.status==="published";
 const publicAccess=isPublished&&publicScope&&shop.status==="approved"&&shop.is_active===true;
 const ownerAccess=ownedScope&&isOwner;
 let delegatedAccess=false;
 if(delegatedScope){const authorized=await admin.rpc("valex_product_api_product_read_authorize",{p_api_key_id:key.id,p_shop_id:p.shop_id});delegatedAccess=!authorized.error&&authorized.data===true;}
 if(!publicAccess&&!ownerAccess&&!delegatedAccess)return{status:404,body:{error:{code:"product_not_found",message:"Aucun produit public ou autorisé ne correspond à ce code."}}};
 const[cat,publicMedia,privateMedia,variants]=await Promise.all([
  admin.from("categories").select("id,label,slug").eq("id",p.category_id).maybeSingle(),
  admin.from("media_assets").select("storage_path,width,height,created_at").eq("product_id",p.id).eq("bucket","product-images").eq("kind","image").eq("status","approved").is("deleted_at",null).order("created_at",{ascending:true}).limit(12),
  ownerAccess?admin.from("media_assets").select("storage_path,width,height,created_at").eq("product_id",p.id).eq("bucket","media-staging").eq("kind","image").eq("status","pending").is("deleted_at",null).order("created_at",{ascending:true}).limit(12):Promise.resolve({data:[],error:null}),
  admin.from("product_variants").select("size,color,price_cents,stock,measures,is_default,position").eq("product_id",p.id).order("position",{ascending:true}).limit(100)
 ]);
 if(cat.error||publicMedia.error||privateMedia.error||variants.error)return{status:503,body:{error:{code:"product_details_unavailable",message:"Les détails du produit sont momentanément indisponibles."}}};
 const images=(publicMedia.data||[]).map((a:any)=>({url:admin.storage.from("product-images").getPublicUrl(a.storage_path).data.publicUrl,width:a.width||null,height:a.height||null,access:"public"}));
 if(ownerAccess){
  const signed=await Promise.all((privateMedia.data||[]).map(async(a:any)=>{const{data,error}=await admin.storage.from("media-staging").createSignedUrl(a.storage_path,300);return !error&&data?.signedUrl?{url:data.signedUrl,width:a.width||null,height:a.height||null,access:"temporary",expires_in_seconds:300}:null}));
  images.push(...signed.filter(Boolean) as any[]);
 }
 const category=cat.data,publicShop=shop.status==="approved"&&shop.is_active===true;
 return{status:200,body:{object:"valex.product",product_code:p.public_code,visibility:ownerAccess&&!publicAccess?"owner_private":"public",
  product:{title:p.title,description:p.description,condition:p.condition,status:p.status,category:category?{name:category.label,slug:category.slug}:null,audience:p.audience,occasions:p.occasions,age_group:p.age_group,kid_gender:p.kid_gender,plus_size:p.plus_size,color:p.color_label,unit:p.sell_unit,units_per_pack:p.units_per_pack,max_per_buyer:p.max_per_buyer,price:{amount_minor:p.base_price_cents,currency:"GDS",compare_at_minor:p.compare_at_cents},variants:(variants.data||[]).map((x:any)=>({size:x.size,color:x.color,price_minor:x.price_cents,stock:x.stock,measures:x.measures,is_default:x.is_default})),images,published_at:p.published_at},
  shop:{name:shop.name,slug:shop.slug,activity:shop.activity,description:shop.description,city:shop.city,department:shop.department,logo_url:shop.logo_url,verified:shop.is_verified,public_url:publicShop?"https://valexboutique.store/#/boutique/"+shop.slug:null},
  links:{product:isPublished&&publicShop?"https://valexboutique.store/#/produit/"+p.id:null},
  usage_notice:ownerAccess?"Accès propriétaire : les images privées peuvent être des liens signés temporaires de cinq minutes. Ne les partagez pas.":"Données publiques VAlex. Le code identifie le produit mais ne donne aucun accès privé."}}
}
async function keys(r:Request,path:string,o:string|null){const u=await user(r);if(!u)return fail("Connectez-vous à VAlex pour gérer vos clés API.",401,"authentication_required",o);const id=path.match(/^\/v1\/keys\/([0-9a-f-]{36})$/i)?.[1];
 if(r.method==="GET"&&!id){const{data,error}=await admin.rpc("valex_product_api_key_list",{p_owner_id:u.id});return error?fail("Liste des clés indisponible.",503,"key_list_unavailable",o):out({keys:data||[]},200,o)}
 if(r.method==="POST"&&!id){const b:any=await r.json().catch(()=>({})),label=String(b.label||"").trim(),rawScopes:unknown[]=Array.isArray(b.scopes)?b.scopes:["products:read:public","mcp:products:read"];if(rawScopes.some(x=>typeof x!=="string"))return fail("Autorisations non valides.",400,"invalid_scopes",o);const scopes=[...new Set(rawScopes as string[])];if(label.length<2||label.length>64)return fail("Le nom doit contenir de 2 à 64 caractères.",400,"invalid_label",o);if(!scopes.length||scopes.some(x=>!SCOPES.includes(x)))return fail("Autorisations non valides.",400,"invalid_scopes",o);if(scopes.includes("media:upload")&&!scopes.some(x=>["products:create","products:update","mcp:products:write"].includes(x)))return fail("L’ajout de photos nécessite la création ou la modification des produits.",400,"invalid_scopes",o);if(scopes.includes("media:delete")&&!scopes.includes("products:update"))return fail("La suppression de photos nécessite le droit de modifier les produits.",400,"invalid_scopes",o);let exp=null;if(b.expires_in_days!==undefined&&b.expires_in_days!==null){const n=Number(b.expires_in_days);if(!Number.isInteger(n)||n<1||n>365)return fail("La durée doit être de 1 à 365 jours.",400,"invalid_expiry",o);exp=new Date(Date.now()+n*86400000).toISOString()}const raw="vax_live_"+b64(crypto.getRandomValues(new Uint8Array(32)));const{data,error}=await admin.rpc("valex_product_api_key_create",{p_owner_id:u.id,p_label:label,p_key_prefix:raw.slice(0,18),p_key_hash:await hash(raw),p_scopes:scopes,p_expires_at:exp});if(error){if(error.code==="23514")return fail("Limite de cinq clés actives atteinte.",409,"active_key_limit",o);if(error.code==="42501")return fail("Une boutique VAlex doit être associée au compte.",403,"shop_required",o);return fail("Création de clé impossible.",503,"key_creation_failed",o)}return out({key:raw,warning:"Copiez cette clé maintenant : elle ne sera plus affichée.",metadata:data},201,o)}
 if(r.method==="DELETE"&&id){const{data,error}=await admin.rpc("valex_product_api_key_revoke",{p_owner_id:u.id,p_key_id:id});if(error)return fail("Révocation impossible.",503,"key_revocation_failed",o);return data?out({revoked:true,id},200,o):fail("Clé introuvable ou déjà révoquée.",404,"key_not_found",o)}
 return fail("Méthode non autorisée.",405,"method_not_allowed",o)}
const result=(id:unknown,r:unknown)=>({jsonrpc:"2.0",id,result:r}),error=(id:unknown,c:number,m:string,data?:unknown)=>({jsonrpc:"2.0",id,error:{code:c,message:m,...(data===undefined?{}:{data})}});
const MCP_LEGACY_VERSIONS=["2025-03-26","2025-06-18","2025-11-25"];
const MCP_VERSIONS=[MCP_CURRENT,...MCP_LEGACY_VERSIONS];
const SERVER_INFO={name:"valex-product-publishing",version:"2.6.1"};
const MCP_INSTRUCTIONS="VAlex : les outils disponibles sont déterminés par les autorisations actives de cette connexion et par les droits actuels du compte dans chaque boutique. L’assistant ne doit jamais présumer qu'une action est permise si l'outil correspondant n'est pas exposé ou si le serveur la refuse. Les descriptions de produits doivent être rédigées en kreyòl ayisyen. La publication est une autorisation distincte réservée au propriétaire de la boutique et reste soumise aux validations VAlex. Les vidéos sont publiées au nom du titulaire du compte après le contrôle automatique VAlex : seulement des vidéos qu’il a le droit d’utiliser, sans filigrane d’une autre plateforme. Ne modifiez, ne supprimez et ne publiez jamais un produit ou une vidéo sans confirmation explicite de l’utilisateur.";
function availableTools(k:any){
 const tools:any[]=[];
 if(k.scopes.includes("mcp:products:read")||k.scopes.includes("products:read:delegated"))tools.push({
  name:"valex_product_lookup",title:"Rechercher un produit VAlex",
  description:"Retrouve un produit VAlex par son code de dix chiffres et retourne les informations auxquelles cette clé peut accéder.",
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{product_code:{type:"string",pattern:"^[0-9]{10}$"}},required:["product_code"],additionalProperties:false}
 });
 if(k.scopes.some((x:string)=>["mcp:products:read","products:read:delegated","mcp:products:write","products:create","products:update","products:delete","media:upload","media:delete","products:publish"].includes(x)))tools.push({
  name:"valex_shop_list",title:"Lister mes boutiques autorisées",
  description:"Retourne uniquement les boutiques accessibles à cette clé, avec leur identifiant destiné aux appels API/MCP et les capacités réellement accordées dans chaque boutique. Les coordonnées personnelles et les données financières ne sont jamais incluses.",
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{},additionalProperties:false}
 });
 if(k.scopes.some((x:string)=>["products:read:delegated","mcp:products:read"].includes(x)))tools.push({
  name:"valex_product_list",title:"Lister les produits d’une boutique",
  description:"Liste les produits de la boutique autorisée, avec identifiants, codes, statuts, prix, stocks et variantes. La lecture des brouillons dépend des droits du propriétaire ou de la délégation active.",
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{
   shop_id:{type:"string",format:"uuid"},status:{type:"string",enum:["all","draft","published","suspended"]},
   query:{type:"string",maxLength:120},limit:{type:"integer",minimum:1,maximum:100},offset:{type:"integer",minimum:0,maximum:100000}
  },required:["shop_id"],additionalProperties:false}
 });
 if(k.scopes.includes("products:create")||k.scopes.includes("mcp:products:write"))tools.push({
  name:"valex_product_create",title:"Créer un brouillon produit",
  description:"Crée un brouillon dans une boutique où le compte de la clé détient products.create. Une clé ne publie pas automatiquement.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{
   shop_id:{type:"string",format:"uuid"},title:{type:"string",minLength:2,maxLength:160},description:{type:"string",minLength:2,maxLength:3000},
   category_id:{type:"string",format:"uuid"},base_price_cents:{type:"integer",minimum:1},stock:{type:"integer",minimum:0},
   condition:{type:"string"},audience:{type:"string",enum:["femme","homme","enfant","mixte"]},product_type:{type:"string",enum:["physical","book","ebook","course"]},
   sell_unit:{type:"string"},minimum_order_quantity:{type:"integer",minimum:1},idempotency_key:{type:"string",minLength:8,maxLength:128},
   ship_fee_cents:{type:["integer","null"],minimum:0,maximum:5000000,description:"Livraison propre à ce produit, en centimes de gourde. 0 = incluse. Absent ou null = frais habituels de la boutique."}
  },required:["shop_id","title","description","category_id","base_price_cents","idempotency_key"],additionalProperties:false}
 });
 if(k.scopes.includes("products:update"))tools.push({
  name:"valex_product_update",title:"Modifier une fiche produit",
  description:"Modifie les champs autorisés d’un produit dans une boutique où le compte détient products.update. Le statut, le propriétaire et les paramètres financiers de la boutique ne peuvent pas être modifiés.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{
   product_id:{type:"string",format:"uuid"},title:{type:"string",minLength:2,maxLength:160},description:{type:"string",minLength:2,maxLength:3000},
   category_id:{type:"string",format:"uuid"},base_price_cents:{type:"integer",minimum:1},compare_at_cents:{type:["integer","null"],minimum:0},
   stock:{type:"integer",minimum:0},condition:{type:"string"},audience:{type:"string"},occasions:{type:"array",items:{type:"string"}},
   age_group:{type:["string","null"]},kid_gender:{type:["string","null"]},plus_size:{type:"boolean"},barcode:{type:["string","null"]},
   sell_unit:{type:"string"},units_per_pack:{type:["integer","null"],minimum:1},max_per_buyer:{type:["integer","null"],minimum:1},
   minimum_order_quantity:{type:"integer",minimum:1},piece_mode:{type:"string"},included_pieces:{type:"array",items:{type:"string"}},
   delivery_scope:{type:"string"},delivery_departments:{type:"array",items:{type:"string"}},
   product_type:{type:"string"},color_label:{type:["string","null"]},search_tags:{type:"array",items:{type:"string"}},
   ship_fee_cents:{type:["integer","null"],minimum:0,maximum:5000000,description:"Livraison propre à ce produit, en centimes de gourde. 0 = incluse. Absent ou null = frais habituels de la boutique."}
  },required:["product_id"],additionalProperties:false}
 });
 if(k.scopes.includes("products:update"))tools.push({
  name:"valex_product_variant_update",title:"Modifier une variante produit",
  description:"Modifie la taille, la couleur, le prix, le stock, les mesures ou les prix par 3 et par 12 d’une variante. Un produit sans taille ni couleur a aussi une variante unique (voir valex_product_list) : utilisez-la pour ses prix par 3 et par 12. Si vous changez le prix à l’unité, revoyez aussi les prix des lots.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{
   product_id:{type:"string",format:"uuid"},variant_id:{type:"string",format:"uuid"},
   size:{type:["string","null"]},color:{type:["string","null"]},price_cents:{type:"integer",minimum:1},
   stock:{type:"integer",minimum:0,maximum:1000000},measures:{type:"object"},
   color_hex:{type:["string","null"],pattern:"^#[0-9A-Fa-f]{6}$"},
   lot3_cents:{type:["integer","null"],minimum:1,description:"Prix TOTAL de 3 pièces, en centimes de gourde, inférieur à 3 fois le prix à l’unité. null = aucun."},lot12_cents:{type:["integer","null"],minimum:1,description:"Prix TOTAL de 12 pièces, en centimes de gourde, inférieur à 12 fois le prix à l’unité. null = aucun."}
  },required:["product_id","variant_id"],additionalProperties:false}
 });
 if(k.scopes.includes("products:update"))tools.push({
  name:"valex_product_hide",title:"Masquer un produit",
  description:"Retire un produit publié de la vente en le remettant en brouillon, sans rien supprimer. valex_product_publish le remet en ligne. Réservé au propriétaire de la boutique.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{product_id:{type:"string",format:"uuid"}},required:["product_id"],additionalProperties:false}
 },{
  name:"valex_product_source_set",title:"Enregistrer l’origine d’un produit importé",
  description:"Enregistre en privé le lien, le vendeur, la variante, le poids et le coût d’achat en cents de dollar d’un produit importé. Un nouvel appel met à jour la date de vérification. Jamais montré aux acheteurs. Réservé au propriétaire.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{
   product_id:{type:"string",format:"uuid"},source_url:{type:"string",pattern:"^https://",maxLength:1000},source_seller:{type:"string",maxLength:160},
   source_variant:{type:"string",maxLength:200},ships_from:{type:"string",maxLength:80},purchase_price_usd_cents:{type:"integer",minimum:1},
   other_costs_usd_cents:{type:"integer",minimum:0},weight_grams:{type:"integer",minimum:1,maximum:500000},
   photo_rights:{type:"string",maxLength:500,description:"Qui autorise l’usage des photos, à quelle adresse ou dans quel message, et à quelle date. Obligatoire avant d’ajouter une photo par lien."}
  },required:["product_id","source_url","purchase_price_usd_cents","weight_grams"],additionalProperties:false}
 },{
  name:"valex_product_source_list",title:"Lister les origines des produits importés",
  description:"Liste les produits importés de la boutique avec leur lien, leur coût, leur statut, leurs ventes et la date de dernière vérification, du plus ancien au plus récent. Sert à éviter les doublons et à revérifier les prix.",
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{shop_id:{type:"string",format:"uuid"},limit:{type:"integer",minimum:1,maximum:100},offset:{type:"integer",minimum:0}},required:["shop_id"],additionalProperties:false}
 });
 if(k.scopes.includes("products:delete"))tools.push({
  name:"valex_product_delete",title:"Supprimer un produit",
  description:"Supprime une fiche dans une boutique où le compte détient products.delete. Cette action est définitive et peut supprimer les avis associés.",
  annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
  inputSchema:{type:"object",properties:{product_id:{type:"string",format:"uuid"}},required:["product_id"],additionalProperties:false}
 });
 if(k.scopes.includes("media:upload")||k.scopes.includes("mcp:products:write"))tools.push({
  name:"valex_product_add_image",title:"Ajouter une photo contrôlée",
  description:"Ajoute une image à un brouillon ou à un produit modifiable. JPEG, PNG ou WebP, 3 Mo maximum. La photo est contrôlée avant sa mise en ligne.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  inputSchema:{type:"object",properties:{product_id:{type:"string",format:"uuid"},mime_type:{type:"string",enum:["image/jpeg","image/png","image/webp"]},image_base64:{type:"string",minLength:32,maxLength:4194304}},required:["product_id","mime_type","image_base64"],additionalProperties:false}
 });
 if(k.scopes.includes("media:upload")||k.scopes.includes("mcp:products:write"))tools.push({
  name:"valex_product_add_image_url",title:"Ajouter une photo par lien",
  description:"Télécharge une photo depuis un lien public https et l’ajoute au produit. JPEG, PNG ou WebP, 3 Mo maximum. Seulement une photo que vous avez le droit d’utiliser. La photo est contrôlée avant sa mise en ligne.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true},
  inputSchema:{type:"object",properties:{product_id:{type:"string",format:"uuid"},image_url:{type:"string",pattern:"^https://",maxLength:2000}},required:["product_id","image_url"],additionalProperties:false}
 });
 if(k.scopes.includes("media:delete"))tools.push({
  name:"valex_product_remove_image",title:"Supprimer une photo produit",
  description:"Supprime une photo d’un produit dans une boutique où le compte détient media.manage. Un produit publié doit conserver au moins une photo approuvée.",
  annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false,openWorldHint:false},
  inputSchema:{type:"object",properties:{product_id:{type:"string",format:"uuid"},image_id:{type:"string",format:"uuid"}},required:["product_id","image_id"],additionalProperties:false}
 });
 if(k.scopes.includes("products:publish"))tools.push({
  name:"valex_product_publish",title:"Publier un brouillon",
  description:"Publie un brouillon uniquement dans une boutique appartenant au propriétaire de la clé et après les validations VAlex.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{product_id:{type:"string",format:"uuid"}},required:["product_id"],additionalProperties:false}
 });
 if(k.scopes.includes("videos:publish"))tools.push({
  name:"valex_video_post",title:"Publier une vidéo",
  description:"Publie une vidéo de tout genre dans le fil VAlex, au nom du titulaire du compte : présentation, conseil, annonce, événement, démonstration, promotion ou vidéo d’un produit. VAlex la télécharge depuis un lien public https donnant directement le fichier (MP4, WebM ou MOV, 30 Mo maximum), la contrôle, puis la met en ligne si elle est acceptée. Une vidéo avec le filigrane d’une autre plateforme (TikTok, CapCut, Instagram…) est refusée. Si le statut est pending, vérifiez avec valex_video_list.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true},
  inputSchema:{type:"object",properties:{
   video_url:{type:"string",pattern:"^https://",maxLength:2000,description:"Lien direct du fichier vidéo, pas la page qui le montre."},
   title:{type:"string",minLength:3,maxLength:100,description:"Facultatif : VAlex propose un titre si absent."},
   caption:{type:"string",maxLength:1000},
   shop_id:{type:"string",format:"uuid",description:"Facultatif : boutique à associer à la vidéo."},
   product_id:{type:"string",format:"uuid",description:"Facultatif : produit publié, sans vidéo, clairement montré dans la vidéo. Sans ce champ, la vidéo est générale."},
   idempotency_key:{type:"string",minLength:8,maxLength:128,description:"Identifiant unique de cet envoi, pour ne jamais publier deux fois."}
  },required:["video_url","idempotency_key"],additionalProperties:false}
 },{
  name:"valex_video_upload_link",title:"Envoyer une vidéo depuis le téléphone",
  description:"Crée un lien VAlex privé à donner à la personne quand sa vidéo est dans son téléphone ou son ordinateur. Elle ouvre le lien, choisit sa vidéo (MP4, WebM ou MOV, 30 Mo maximum) et VAlex la contrôle avant de la publier. Le lien sert une seule fois et expire après 30 minutes. Ne le donnez qu’au titulaire du compte. Vérifiez ensuite avec valex_video_list.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  inputSchema:{type:"object",properties:{
   title:{type:"string",minLength:3,maxLength:100,description:"Facultatif : VAlex propose un titre si absent."},
   caption:{type:"string",maxLength:1000},
   shop_id:{type:"string",format:"uuid",description:"Facultatif : boutique à associer à la vidéo."},
   product_id:{type:"string",format:"uuid",description:"Facultatif : produit publié, sans vidéo, clairement montré dans la vidéo."}
  },additionalProperties:false}
 },{
  name:"valex_video_list",title:"Lister mes vidéos",
  description:"Liste les vidéos du compte avec leur statut (pending, published, rejected, quarantined), la raison du contrôle, les vues et le lien.",
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{post_id:{type:"string",format:"uuid"},limit:{type:"integer",minimum:1,maximum:50},offset:{type:"integer",minimum:0}},additionalProperties:false}
 },{
  name:"valex_video_retry",title:"Relancer le contrôle d’une vidéo",
  description:"Relance le contrôle d’une vidéo envoyée par ce connecteur et restée en attente après une panne technique. Ne change pas une décision déjà prise.",
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:{type:"object",properties:{post_id:{type:"string",format:"uuid"}},required:["post_id"],additionalProperties:false}
 });
 return tools;
}
async function videoWork(key:any,payload:Record<string,unknown>){
 const work=fetch(SUPABASE_URL+"/functions/v1/valex-connector-video",{
  method:"POST",headers:{"Authorization":"Bearer "+SERVICE,"apikey":SERVICE,"Content-Type":"application/json"},
  body:JSON.stringify({...payload,key_id:key.id})
 }).then(async response=>({status:response.status,body:await response.json()})).catch(()=>apiError("La publication de la vidéo est momentanément indisponible.","video_service_unavailable",503));
 (globalThis as any).EdgeRuntime?.waitUntil?.(work);
 let timer:any;
 const slow=new Promise<any>(resolve=>{timer=setTimeout(()=>resolve({status:202,body:{object:"valex.video",status:"pending",
  message:"La vidéo est encore en cours d’envoi ou de contrôle. Vérifiez avec valex_video_list dans une minute ; ne l’envoyez pas avec un autre identifiant."}}),50000)});
 const answer=await Promise.race([work,slow]);clearTimeout(timer);return answer;
}
async function postVideo(key:any,args:any){
 const title=String(args.title||"").trim(),caption=String(args.caption||"").trim(),idem=String(args.idempotency_key||"");
 if(!/^[A-Za-z0-9._:-]{8,128}$/.test(idem))return apiError("Ajoutez un idempotency_key unique (8 à 128 caractères).","idempotency_key_required");
 if((title&&(title.length<3||title.length>100))||caption.length>1000)return apiError("Le titre doit avoir 3 à 100 caractères et la description 1000 au maximum.","invalid_video_payload");
 for(const id of [args.shop_id,args.product_id])if(id!==undefined&&!/^[0-9a-f-]{36}$/i.test(String(id)))return apiError("Identifiant de boutique ou de produit invalide.","invalid_identifier");
 return videoWork(key,{action:"post",video_url:String(args.video_url||""),title,caption,shop_id:args.shop_id,product_id:args.product_id,idempotency_key:idem});
}
const randomSecret=(prefix:string)=>prefix+b64(crypto.getRandomValues(new Uint8Array(32)));
async function videoUploadLink(key:any,args:any){
 const title=String(args.title||"").trim(),caption=String(args.caption||"").trim();
 for(const id of [args.shop_id,args.product_id])if(id!==undefined&&!/^[0-9a-f-]{36}$/i.test(String(id)))return apiError("Identifiant de boutique ou de produit invalide.","invalid_identifier");
 const secret=randomSecret("vvl_");
 const made=await ownerProductRpc("valex_product_api_video_link_create",{p_api_key_id:key.id,p_shop_id:args.shop_id??null,p_product_id:args.product_id??null,
  p_title:title||null,p_caption:caption||null,p_token_hash:await hash(secret)},"video_link");
 if(made.status!==200)return made;
 // Le secret est après le # : il n’est jamais écrit dans les journaux du site.
 return{status:201,body:{object:"valex.video_upload_link",upload_url:"https://valexboutique.store/envoi-video#"+secret,expires_at:(made.body as any)?.expires_at,
  message:"Donnez ce lien à la personne. Il sert une seule fois, pendant 30 minutes."}};
}
// Routes de la page d’envoi : le secret du lien remplace la connexion.
async function videoUploadPage(r:Request,step:string,o:string|null){
 if(o&&o!=="https://valexboutique.store")return fail("Origine non autorisée.",403,"origin_not_allowed",o);
 const bytes=await readBounded(r,2048);
 let body:any=null;try{if(bytes)body=JSON.parse(new TextDecoder().decode(bytes));}catch(_){body=null;}
 const secret=String(body?.token||"");
 if(!/^vvl_[A-Za-z0-9_-]{43}$/.test(secret))return fail("Lien d’envoi invalide.",400,"invalid_upload_link",o);
 const tokenHash=await hash(secret);
 const refused=(e:any)=>fail(String(e?.code||"").startsWith("PT4")?"Trop de vidéos envoyées pour le moment. Réessayez plus tard.":String(e?.message||"Envoi refusé.").slice(0,220),String(e?.code||"").startsWith("PT4")?429:403,"video_upload_refused",o);
 const info=async()=>{const{data}=await admin.rpc("valex_connector_video_link_info",{p_token_hash:tokenHash});return data;};
 if(step==="info"){const data=await info();return data?out(data,200,o):fail("Ce lien n’existe pas ou a expiré. Demandez-en un nouveau à votre assistant.",404,"upload_link_not_found",o);}
 if(step==="start"){
  const extension=String(body?.extension||"");
  if(!["mp4","webm","mov"].includes(extension))return fail("Utilisez une vidéo MP4, WebM ou MOV.",415,"unsupported_video_type",o);
  const ticket=randomSecret("vvt_");
  const{data,error}=await admin.rpc("valex_connector_video_link_start",{p_token_hash:tokenHash,p_extension:extension,p_ticket_hash:await hash(ticket)});
  return error||!data?.post_id?refused(error):out({post_id:data.post_id,ticket},200,o);
 }
 const{data,error}=await admin.rpc("valex_connector_video_link_finish",{p_token_hash:tokenHash,p_ticket:String(body?.ticket||"")});
 if(error||!data?.post_id)return refused(error);
 await videoWork({id:data.key_id},{action:"moderate",post_id:data.post_id,ticket:String(body.ticket)});
 return out(await info(),200,o);
}
async function listVideos(key:any,args:any){
 const limit=Number(args.limit??20),offset=Number(args.offset??0);
 if(args.post_id!==undefined&&!/^[0-9a-f-]{36}$/i.test(String(args.post_id)))return apiError("Identifiant de vidéo invalide.","invalid_video_id");
 if(!Number.isInteger(limit)||limit<1||limit>50||!Number.isInteger(offset)||offset<0)return apiError("Pagination invalide.","invalid_pagination");
 return ownerProductRpc("valex_product_api_video_list",{p_api_key_id:key.id,p_post_id:args.post_id??null,p_limit:limit,p_offset:offset},"video_list");
}
async function runMcpTool(name:string,args:any,k:any){
 let found:any=null;
 if(name==="valex_shop_list"&&k.scopes.some((x:string)=>["mcp:products:read","products:read:delegated","mcp:products:write","products:create","products:update","products:delete","media:upload","media:delete","products:publish"].includes(x))){
  found=await listShops(k);await log(k,null,"mcp:valex_shop_list",found.status);
 }else if(name==="valex_product_list"&&k.scopes.some((x:string)=>["products:read:delegated","mcp:products:read"].includes(x))){
  found=await listProducts(k,String(args.shop_id||""),args.status??null,String(args.query||""),Number(args.limit??20),Number(args.offset??0));
  await log(k,null,"mcp:valex_product_list",found.status);
 }else if(name==="valex_product_lookup"&&(k.scopes.includes("mcp:products:read")||k.scopes.includes("products:read:delegated"))){
  const code=String(args.product_code||"");found=await lookup(code,k);
  await log(k,/^\d{10}$/.test(code)?code:null,"mcp:valex_product_lookup",found.status);
 }else if(name==="valex_product_create"&&(k.scopes.includes("products:create")||k.scopes.includes("mcp:products:write"))){
  const idem=String(args.idempotency_key||""),payload={...args};delete payload.idempotency_key;
  found=await createProduct(k,payload,idem);await log(k,null,"mcp:valex_product_create",found.status);
 }else if(name==="valex_product_update"&&k.scopes.includes("products:update")){
  const payload={...args};delete payload.product_id;
  found=await updateProduct(k,String(args.product_id||""),payload);await log(k,null,"mcp:valex_product_update",found.status);
 }else if(name==="valex_product_variant_update"&&k.scopes.includes("products:update")){
  const payload={...args};delete payload.product_id;delete payload.variant_id;
  found=await updateVariant(k,String(args.product_id||""),String(args.variant_id||""),payload);await log(k,null,"mcp:valex_product_variant_update",found.status);
 }else if(name==="valex_product_hide"&&k.scopes.includes("products:update")){
  found=await hideProduct(k,String(args.product_id||""));await log(k,null,"mcp:valex_product_hide",found.status);
 }else if(name==="valex_product_source_set"&&k.scopes.includes("products:update")){
  const payload={...args};delete payload.product_id;
  found=await setProductSource(k,String(args.product_id||""),payload);await log(k,null,"mcp:valex_product_source_set",found.status);
 }else if(name==="valex_product_source_list"&&k.scopes.includes("products:update")){
  found=await listProductSources(k,String(args.shop_id||""),Number(args.limit??50),Number(args.offset??0));await log(k,null,"mcp:valex_product_source_list",found.status);
 }else if(name==="valex_product_delete"&&k.scopes.includes("products:delete")){
  found=await deleteProduct(k,String(args.product_id||""));await log(k,null,"mcp:valex_product_delete",found.status);
 }else if(name==="valex_product_add_image"&&(k.scopes.includes("media:upload")||k.scopes.includes("mcp:products:write"))){
  const mime=String(args.mime_type||""),encoded=String(args.image_base64||"").replace(/^data:image\/(?:jpeg|png|webp);base64,/i,"").replace(/\s/g,"");
  if(!IMAGE_TYPES[mime]||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)||encoded.length>4194304||encoded.length%4!==0){
   found=apiError("Image base64 ou type MIME invalide.","invalid_image_payload");
  }else{
   try{const binary=atob(encoded),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));found=await addProductImage(k,String(args.product_id||""),bytes,mime);}
   catch(_){found=apiError("Décodage de la photo impossible.","invalid_image_payload");}
  }
  await log(k,null,"mcp:valex_product_add_image",found.status);
 }else if(name==="valex_product_add_image_url"&&(k.scopes.includes("media:upload")||k.scopes.includes("mcp:products:write"))){
  found=await addProductImageFromUrl(k,String(args.product_id||""),String(args.image_url||""));await log(k,null,"mcp:valex_product_add_image_url",found.status);
 }else if(name==="valex_product_remove_image"&&k.scopes.includes("media:delete")){
  found=await removeProductImage(k,String(args.product_id||""),String(args.image_id||""));await log(k,null,"mcp:valex_product_remove_image",found.status);
 }else if(name==="valex_product_publish"&&k.scopes.includes("products:publish")){
  found=await publishProduct(k,String(args.product_id||""));await log(k,null,"mcp:valex_product_publish",found.status);
 }
 else if(name==="valex_video_post"&&k.scopes.includes("videos:publish")){
  found=await postVideo(k,args);await log(k,null,"mcp:valex_video_post",found.status);
 }else if(name==="valex_video_upload_link"&&k.scopes.includes("videos:publish")){
  found=await videoUploadLink(k,args);await log(k,null,"mcp:valex_video_upload_link",found.status);
 }else if(name==="valex_video_list"&&k.scopes.includes("videos:publish")){
  found=await listVideos(k,args);await log(k,null,"mcp:valex_video_list",found.status);
 }else if(name==="valex_video_retry"&&k.scopes.includes("videos:publish")){
  found=/^[0-9a-f-]{36}$/i.test(String(args.post_id||""))?await videoWork(k,{action:"retry",post_id:args.post_id}):apiError("Identifiant de vidéo invalide.","invalid_video_id");
  await log(k,null,"mcp:valex_video_retry",found.status);
 }
 return found;
}
function modernMcpError(id:unknown,code:number,message:string,data?:unknown,o:string|null=null){return out(error(id,code,message,data),400,o)}
async function mcp(r:Request,k:any,o:string|null){
 const requestBytes=await readBounded(r,4300000);
 let b:any=null;
 try{if(requestBytes)b=JSON.parse(new TextDecoder().decode(requestBytes));}catch(_){b=null;}
 if(!b||b.jsonrpc!=="2.0"||typeof b.method!=="string")return out(error(b?.id??null,-32600,"Invalid Request"),400,o);
 const protocolHeader=r.headers.get("mcp-protocol-version")||"";
 const modern=protocolHeader===MCP_CURRENT;
 const bodyMeta=b.params?._meta;
 const bodyVersion=bodyMeta?.["io.modelcontextprotocol/protocolVersion"];
 const headerMethod=r.headers.get("mcp-method")||"";
 const headerName=r.headers.get("mcp-name")||"";
 const accept=(r.headers.get("accept")||"").toLowerCase();
 const notification=typeof b.id==="undefined";
 const modernRequested=modern||b.method==="server/discover"||bodyVersion===MCP_CURRENT;
 if(protocolHeader&&!MCP_VERSIONS.includes(protocolHeader)){
  return modernMcpError(b.id??null,-32022,"Unsupported MCP protocol version.",{supportedVersions:MCP_VERSIONS},o);
 }
 if(modernRequested){
  if(!protocolHeader||!headerMethod||(b.method==="tools/call"&&!headerName)){
   return modernMcpError(b.id??null,-32020,"Missing required MCP HTTP headers.",undefined,o);
  }
  if(headerMethod!==b.method||(b.method==="tools/call"&&headerName!==String(b.params?.name||""))){
   return modernMcpError(b.id??null,-32020,"MCP HTTP headers do not match the request body.",undefined,o);
  }
  if(protocolHeader!==MCP_CURRENT||(!notification&&protocolHeader!==bodyVersion)){
   return modernMcpError(b.id??null,-32020,"MCP protocol version header does not match request metadata.",undefined,o);
  }
  if(!accept.includes("application/json")||!accept.includes("text/event-stream")){
   return modernMcpError(b.id??null,-32020,"Accept must include application/json and text/event-stream.",undefined,o);
  }
  if(!notification&&(!bodyMeta||typeof bodyMeta["io.modelcontextprotocol/clientCapabilities"]!=="object"||
     bodyMeta["io.modelcontextprotocol/clientCapabilities"]===null||
     Array.isArray(bodyMeta["io.modelcontextprotocol/clientCapabilities"]))){
   return modernMcpError(b.id??null,-32602,"Request _meta must include clientCapabilities.",undefined,o);
  }
 }
 const isNotification=typeof b.id==="undefined";
 if(isNotification){
  if(String(b.method).startsWith("notifications/"))return new Response(null,{status:202,headers:cors(o)});
  return new Response(null,{status:202,headers:cors(o)});
 }
 if(modern){
  if(b.method==="server/discover"){
   return out(result(b.id,{
    resultType:"complete",
    supportedVersions:MCP_VERSIONS,
    capabilities:{tools:{}},
    _meta:{"io.modelcontextprotocol/serverInfo":SERVER_INFO},
    instructions:MCP_INSTRUCTIONS,
    ttlMs:0,
    cacheScope:"private"
   }),200,o);
  }
  if(b.method==="tools/list"){
   return out(result(b.id,{
    resultType:"complete",
    _meta:{"io.modelcontextprotocol/serverInfo":SERVER_INFO},
    tools:availableTools(k),
    ttlMs:0,
    cacheScope:"private"
   }),200,o);
  }
  if(b.method==="tools/call"){
   const name=b.params?.name,args=b.params?.arguments||{};
   if(!jsonPayload(args))return out(error(b.id,-32602,"Invalid params: arguments must be an object."),400,o);
   const found=await runMcpTool(String(name||""),args,k);
   if(!found)return out(error(b.id,-32602,"Unknown tool or insufficient scope."),400,o);
   return out(result(b.id,{resultType:"complete",_meta:{"io.modelcontextprotocol/serverInfo":SERVER_INFO},
    content:[{type:"text",text:JSON.stringify(found.body)}],structuredContent:found.body,isError:found.status>=400}),200,o);
  }
  if(b.method==="ping")return out(result(b.id,{resultType:"complete",_meta:{"io.modelcontextprotocol/serverInfo":SERVER_INFO}}),200,o);
  return out(error(b.id,-32601,"Method not found"),404,o);
 }
 // Backwards-compatible 2025-03-26 endpoint and handshake.
 if(b.method.startsWith("notifications/"))return new Response(null,{status:202,headers:cors(o)});
 if(b.method==="initialize"){
  const requested=typeof b.params?.protocolVersion==="string"?b.params.protocolVersion:MCP_LEGACY;
  const negotiated=MCP_LEGACY_VERSIONS.includes(requested)?requested:MCP_LEGACY;
  return out(result(b.id,{
   protocolVersion:negotiated,capabilities:{tools:{}},serverInfo:SERVER_INFO,instructions:MCP_INSTRUCTIONS
  }),200,o,{"MCP-Protocol-Version":negotiated});
 }
 if(b.method==="ping")return out(result(b.id,{}),200,o);
 if(b.method==="tools/list")return out(result(b.id,{tools:availableTools(k)}),200,o);
 if(b.method==="tools/call"){
  const name=b.params?.name,args=b.params?.arguments||{};
  if(!jsonPayload(args))return out(error(b.id,-32602,"Invalid params: arguments must be an object."),200,o);
  const found=await runMcpTool(String(name||""),args,k);
  if(!found)return out(error(b.id,-32602,"Unknown tool or insufficient scope."),200,o);
  return out(result(b.id,{content:[{type:"text",text:JSON.stringify(found.body)}],isError:found.status>=400}),200,o);
 }
 return out(error(b.id,-32601,"Method not found"),200,o);
}
Deno.serve(async(r:Request)=>{const o=r.headers.get("origin"),u=new URL(r.url),parts=u.pathname.split("/").filter(Boolean),marker=parts.lastIndexOf("valex-product-api"),p=marker>=0?"/"+parts.slice(marker+1).join("/"):(u.pathname||"/");if(((p==="/mcp"||/^\/mcp\/[0-9a-f-]{36}$/i.test(p))||p.startsWith("/oauth/connection/"))&&o&&!/^https:\/\/(www\.)?valexboutique\.store$/i.test(o))return out({error:{message:"Origin non autorisée.",code:"origin_not_allowed"}},403,o);if(r.method==="OPTIONS")return new Response(null,{status:204,headers:cors(o)});if((p==="/health"||p==="/")&&r.method==="GET")return out({service:"valex-product-intelligence",status:"ok",version:"1.0.0"},200,o);if(p==="/v1/keys"||p.startsWith("/v1/keys/"))return await keys(r,p,o);if(p==="/v1/products"&&r.method==="POST"){
 const a=await keyAuth(r,["products:create","mcp:products:write"],o);if(a.response)return a.response;
 const contentType=(r.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
 if(contentType!=="application/json")return fail("Utilisez Content-Type: application/json.",415,"unsupported_content_type",o);
 const bodyBytes=await readBounded(r,32768);
 if(!bodyBytes)return fail("Corps JSON absent ou trop volumineux (32 Ko maximum).",413,"request_body_too_large",o);
 let body:any=null;try{body=JSON.parse(new TextDecoder().decode(bodyBytes));}catch(_){return fail("JSON invalide.",400,"invalid_json",o);}
 const idem=r.headers.get("idempotency-key")||"";
 const f=await createProduct(a.key,body,idem);await log(a.key,null,"rest:product_create",f.status);return out(f.body,f.status,o);
}
const videoUploadMatch=p.match(/^\/v1\/video-upload\/(info|start|finish)$/);
if(videoUploadMatch&&r.method==="POST")return await videoUploadPage(r,videoUploadMatch[1],o);
if(p==="/v1/shops"&&r.method==="GET"){
 const a=await keyAuth(r,["products:read:public","products:read:owned","products:read:delegated","mcp:products:read","products:create","products:update","products:delete","media:upload","media:delete","mcp:products:write","products:publish"],o);if(a.response)return a.response;
 const f=await listShops(a.key);await log(a.key,null,"rest:shop_list",f.status);return out(f.body,f.status,o);
}
const shopProductsMatch=p.match(/^\/v1\/shops\/([0-9a-f-]{36})\/products$/i);
if(shopProductsMatch&&r.method==="GET"){
 const a=await keyAuth(r,["products:read:public","products:read:owned","products:read:delegated","mcp:products:read"],o);if(a.response)return a.response;
 const limitRaw=u.searchParams.get("limit"),offsetRaw=u.searchParams.get("offset");
 const limit=limitRaw===null?20:Number(limitRaw),offset=offsetRaw===null?0:Number(offsetRaw);
 const f=await listProducts(a.key,shopProductsMatch[1],u.searchParams.get("status"),u.searchParams.get("q")||"",limit,offset);
 await log(a.key,null,"rest:product_list",f.status);return out(f.body,f.status,o);
}
const variantMatch=p.match(/^\/v1\/products\/([0-9a-f-]{36})\/variants\/([0-9a-f-]{36})$/i);
if(variantMatch&&r.method==="PATCH"){
 const a=await keyAuth(r,"products:update",o);if(a.response)return a.response;
 const contentType=(r.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
 if(contentType!=="application/json")return fail("Utilisez Content-Type: application/json.",415,"unsupported_content_type",o);
 const bodyBytes=await readBounded(r,16384);if(!bodyBytes)return fail("Corps JSON absent ou trop volumineux (16 Ko maximum).",413,"request_body_too_large",o);
 let body:any=null;try{body=JSON.parse(new TextDecoder().decode(bodyBytes));}catch(_){return fail("JSON invalide.",400,"invalid_json",o);}
 const f=await updateVariant(a.key,variantMatch[1],variantMatch[2],body);await log(a.key,null,"rest:variant_update",f.status);return out(f.body,f.status,o);
}
const updateMatch=p.match(/^\/v1\/products\/([0-9a-f-]{36})$/i);
if(updateMatch&&r.method==="PATCH"){
 const a=await keyAuth(r,"products:update",o);if(a.response)return a.response;
 const contentType=(r.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
 if(contentType!=="application/json")return fail("Utilisez Content-Type: application/json.",415,"unsupported_content_type",o);
 const bodyBytes=await readBounded(r,32768);if(!bodyBytes)return fail("Corps JSON absent ou trop volumineux (32 Ko maximum).",413,"request_body_too_large",o);
 let body:any=null;try{body=JSON.parse(new TextDecoder().decode(bodyBytes));}catch(_){return fail("JSON invalide.",400,"invalid_json",o);}
 const f=await updateProduct(a.key,updateMatch[1],body);await log(a.key,null,"rest:product_update",f.status);return out(f.body,f.status,o);
}
if(updateMatch&&r.method==="DELETE"){
 const a=await keyAuth(r,"products:delete",o);if(a.response)return a.response;
 const f=await deleteProduct(a.key,updateMatch[1]);await log(a.key,null,"rest:product_delete",f.status);return out(f.body,f.status,o);
}
const imageDeleteMatch=p.match(/^\/v1\/products\/([0-9a-f-]{36})\/images\/([0-9a-f-]{36})$/i);
if(imageDeleteMatch&&r.method==="DELETE"){
 const a=await keyAuth(r,"media:delete",o);if(a.response)return a.response;
 const f=await removeProductImage(a.key,imageDeleteMatch[1],imageDeleteMatch[2]);await log(a.key,null,"rest:product_remove_image",f.status);return out(f.body,f.status,o);
}
const imageMatch=p.match(/^\/v1\/products\/([0-9a-f-]{36})\/images$/i);
if(imageMatch&&r.method==="POST"){
 const a=await keyAuth(r,["media:upload","mcp:products:write"],o);if(a.response)return a.response;
 const mime=(r.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
 if(!IMAGE_TYPES[mime])return fail("Format photo refusé. Utilisez JPEG, PNG ou WebP.",415,"unsupported_image_type",o);
 const contentLength=Number(r.headers.get("content-length")||0);
 if(contentLength>MAX_PRODUCT_IMAGE_BYTES)return fail("La photo doit peser au maximum 3 Mo.",413,"image_size_invalid",o);
 const bytes=await readBounded(r,MAX_PRODUCT_IMAGE_BYTES);
 if(!bytes)return fail("Photo vide ou supérieure à 3 Mo.",413,"image_size_invalid",o);
 const f=await addProductImage({...a.key,raw_key:r.headers.get("x-valex-api-key")||bearer(r)},imageMatch[1],bytes,mime);await log(a.key,null,"rest:product_add_image",f.status);return out(f.body,f.status,o);
}
const publishMatch=p.match(/^\/v1\/products\/([0-9a-f-]{36})\/publish$/i);
if(publishMatch&&r.method==="POST"){
 const a=await keyAuth(r,"products:publish",o);if(a.response)return a.response;
 const f=await publishProduct(a.key,publishMatch[1]);await log(a.key,null,"rest:product_publish",f.status);return out(f.body,f.status,o);
}
if(p.startsWith("/v1/products/")&&r.method==="GET"){const a=await keyAuth(r,["products:read:public","products:read:owned","products:read:delegated"],o);if(a.response)return a.response;const code=p.split("/")[3]||"",f=await lookup(code,a.key);await log(a.key,/^\d{10}$/.test(code)?code:null,"rest:product_lookup",f.status);return out(f.body,f.status,o)}
if((p==="/.well-known/oauth-protected-resource"||p==="/.well-known/oauth-protected-resource/api/product/mcp")&&r.method==="GET"){
 return out({
  resource:MCP_RESOURCE,
  authorization_servers:[OAUTH_ISSUER],
  scopes_supported:["email"],
  bearer_methods_supported:["header"]
 },200,o,{"Access-Control-Allow-Origin":"*"});
}
if(p==="/oauth/connection/status"&&r.method==="GET"){
 if(o&&o!=="https://valexboutique.store")return fail("Origine non autorisée.",403,"origin_not_allowed",o);
 const account=await user(r);
 if(!account)return fail("Connectez-vous à VAlex pour vérifier cette connexion.",401,"authentication_required",o);
 const authorizationId=u.searchParams.get("authorization_id")||"";
 if(authorizationId.length<12||authorizationId.length>256)return fail("Demande d’autorisation OAuth invalide.",400,"invalid_authorization_id",o);
 const{data,error}=await admin.rpc("valex_product_api_oauth_connection_status",{p_owner_id:account.id,p_authorization_id:authorizationId});
 if(error)return fail("Statut de connexion indisponible.",503,"oauth_status_unavailable",o);
 return out({connected:Boolean(data?.connected),connection:data||null},200,o);
}
if(p==="/oauth/connection/activate"&&r.method==="POST"){
 if(o&&o!=="https://valexboutique.store")return fail("Origine non autorisée.",403,"origin_not_allowed",o);
 return await oauthConnectionActivate(r,o);
}
const personalMcpMatch=p.match(/^\/mcp\/([0-9a-f-]{36})$/i);
if(personalMcpMatch&&r.method==="POST"){
 const a=await keyAuth(r,["mcp:products:read","products:read:delegated","mcp:products:write","products:create","products:update","products:delete","media:upload","media:delete","products:publish","videos:publish"],o);if(a.response)return a.response;
 if(String(a.key.id).toLowerCase()!==personalMcpMatch[1].toLowerCase())
  return fail("Cette adresse MCP appartient à une autre clé de connexion.",403,"personal_connection_mismatch",o);
 return await mcp(r,{...a.key,raw_key:bearer(r)||r.headers.get("x-valex-api-key")||""},o)
}
const isMcpEndpoint=p==="/mcp"||/^\/mcp\/[0-9a-f-]{36}$/i.test(p);
if(p==="/mcp"&&(r.method==="GET"||r.method==="HEAD"))return out({error:{message:"Une autorisation OAuth ou une clé API personnelle est requise.",code:"oauth_authorization_required"}},401,o,oauthChallenge());
if(isMcpEndpoint&&r.method==="GET")return new Response(null,{status:405,headers:{...cors(o),"Allow":"POST, OPTIONS"}});
if(isMcpEndpoint&&r.method!=="POST"&&r.method!=="OPTIONS")return new Response(null,{status:405,headers:{...cors(o),"Allow":"POST, OPTIONS"}});
if(p==="/mcp"&&r.method==="POST"){
 // OAuth is the primary sign-in path. Legacy personal API keys remain a backward-compatible option.
 const token=bearer(r),legacy=r.headers.get("x-valex-api-key")||"";
 if((token&&token.startsWith("vax_live_"))||legacy){
  const a=await keyAuth(r,["mcp:products:read","products:read:delegated","mcp:products:write","products:create","products:update","products:delete","media:upload","media:delete","products:publish","videos:publish"],o);
  if(a.response)return a.response;
  return await mcp(r,{...a.key,raw_key:token||legacy},o);
 }
 const a=await oauthKeyAuth(r,o);
 if(a.response)return a.response;
 return await mcp(r,a.key,o);
 }
return fail("Route introuvable.",404,"not_found",o)});
