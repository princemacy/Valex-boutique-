import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
const ORIGINS = new Set([
  "https://valexboutique.store",
  "https://www.valexboutique.store",
  "https://valexboutique01.pages.dev",
]);
type Env = "test" | "live";
type Method = "moncash" | "natcash";
type TopupMethod = Method | "card";
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const WALLET_TOPUP_TIMEOUT_MS = 3 * 60 * 1000;

function out(body: unknown, status=200, origin?: string|null) {
  const h = new Headers(headers);
  if (origin && ORIGINS.has(origin)) {
    h.set("Access-Control-Allow-Origin", origin);
    h.set("Vary", "Origin");
    h.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    h.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return new Response(status===204 ? null : JSON.stringify(body), { status, headers:h });
}
function moneyCents(v: unknown): number|null {
  const n=Number(v);
  return Number.isFinite(n)&&n>=0&&n<=100_000_000 ? Math.round(n*100) : null;
}
function returnUrl(v: unknown): string|null {
  if(typeof v!=="string"||v.length>2048)return null;
  try { const u=new URL(v); return u.protocol==="https:"&&ORIGINS.has(u.origin)?u.toString():null; } catch { return null; }
}
function validKobaraCheckoutUrl(v: unknown): boolean {
  if(typeof v!=="string"||v.length>2048)return false;
  try {
    const u=new URL(v);
    const safeProtocol=u.protocol==="https:"&&!u.username&&!u.password&&!u.port;
    if(!safeProtocol)return false;
    const host=u.hostname.toLowerCase();
    const isKobara=host==="kobara.app"||host.endsWith(".kobara.app");
    // MonCash must be the official live gateway and the exact payment redirect route.
    // A hostname match by itself would allow unrelated paths on the gateway domain.
    const tokens=u.searchParams.getAll("token");
    const isOfficialMonCash=host==="moncashbutton.digicelgroup.com"
      &&u.pathname.replace(/\/+$/,"")==="/Moncash-middleware/Payment/Redirect"
      &&tokens.length===1&&Boolean(tokens[0].trim());
    return isKobara||isOfficialMonCash;
  } catch { return false; }
}
function moncashSessionExpired(checkoutUrl:unknown, nowMs=Date.now()): boolean {
  if(typeof checkoutUrl!=="string")return false;
  try {
    const url=new URL(checkoutUrl);
    if(url.hostname.toLowerCase()!=="moncashbutton.digicelgroup.com")return false;
    const token=url.searchParams.get("token");
    if(!token)return true;
    const payload=token.split(".")[1];
    if(!payload)return true;
    const normalized=payload.replace(/-/g,"+").replace(/_/g,"/");
    const decoded=atob(normalized+"=".repeat((4-normalized.length%4)%4));
    const claims=JSON.parse(decoded);
    const expiry=Number(claims.ext??claims.exp??0);
    if(!Number.isFinite(expiry)||expiry<=0)return false;
    const expiryMs=expiry>1000000000000?expiry:expiry*1000;
    return nowMs>=expiryMs;
  } catch { return true; }
}
function paymentRedirectUrl(payment:any): string {
  // Kobara can return payment_url (NatCash) or checkout_url (MonCash). Use the exact hosted URL returned.
  const candidates=[payment?.payment_url,payment?.checkout_url,payment?.url,payment?.paymentUrl];
  for(const candidate of candidates)
    if(typeof candidate==="string"&&validKobaraCheckoutUrl(candidate))return candidate;
  return "";
}
function validNatcashPaymentUrl(v:unknown):boolean {
  if(typeof v!=="string"||v.length>2048)return false;
  try {
    const u=new URL(v);
    if(u.protocol!=="https:"||u.username||u.password||u.port)return false;
    const host=u.hostname.toLowerCase();
    // NatCash redirect URLs come from Kobara's authenticated API and may use
    // NatCash's hosted gateway rather than a Kobara hostname.
    if(!host||host==="localhost"||host.endsWith(".localhost")||host.endsWith(".local")||host.endsWith(".internal"))return false;
    if(host.includes(":")||host.startsWith("[")||/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host))return false;
    if(!host.includes(".")||host.endsWith("."))return false;
    return true;
  } catch { return false; }
}
function paymentResponseDetails(raw:any,provider?:string) {
  // Kobara responses may wrap the payment object in data, payment, result or payload.
  // Extract only identifiers and the exact hosted URL; never manufacture a checkout URL.
  const containers:any[]=[];
  const queue:any[]=[raw];
  const seen=new Set<object>();
  while(queue.length&&containers.length<32){
    const value=queue.shift();
    if(!value||typeof value!=="object"||Array.isArray(value)||seen.has(value))continue;
    seen.add(value);containers.push(value);
    for(const key of ["data","payment","result","payload","checkout","session","links"]){
      const nested=value[key];
      if(nested&&typeof nested==="object"&&!Array.isArray(nested))queue.push(nested);
    }
  }
  const pick=(keys:string[])=>{
    for(const item of containers)for(const key of keys){
      const value=item[key];
      if(typeof value==="string"&&value.trim())return value.trim();
    }
    return "";
  };
  let checkoutUrl="";
  for(const item of containers){
    for(const key of ["payment_url","checkout_url","paymentUrl","checkoutUrl","url"]){
      const value=item[key];
      const valid=typeof value==="string"&&(
        (provider==="natcash"&&key==="payment_url"&&validNatcashPaymentUrl(value))
        ||validKobaraCheckoutUrl(value)
      );
      if(valid){checkoutUrl=value;break;}
    }
    if(checkoutUrl)break;
  }
  return {
    id:pick(["payment_id","paymentId","id"]),
    reference:pick(["reference","provider_reference","providerReference","reference_id"]),
    checkoutUrl
  };
}
function equal(a:string,b:string) {
  if(a.length!==b.length)return false;
  let d=0; for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);
  return d===0;
}
function toHex(b:Uint8Array) { return [...b].map(x=>x.toString(16).padStart(2,"0")).join(""); }
async function hmacCandidates(secret:string,message:string) {
  // Kobara documents HMAC-SHA256 over timestamp + raw body, but its public
  // integration guide does not specify whether a whsec_ value is used literally
  // or decoded first. Check both interpretations without exposing the secret.
  const keys:Uint8Array[]=[new TextEncoder().encode(secret)];
  if(secret.startsWith("whsec_")) {
    try {
      const binary=atob(secret.slice(6));
      const decoded=Uint8Array.from(binary,c=>c.charCodeAt(0));
      if(decoded.length)keys.push(decoded);
    } catch { /* malformed Base64: retain the literal-key candidate */ }
  }
  const messageBytes=new TextEncoder().encode(message);
  return await Promise.all(keys.map(async keyBytes=>{
    const k=await crypto.subtle.importKey("raw",keyBytes,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    return toHex(new Uint8Array(await crypto.subtle.sign("HMAC",k,messageBytes)));
  }));
}
async function vault(names:string[]) {
  const {data,error}=await db.rpc("vault_get",{p_names:names});
  if(error)throw new Error("Les secrets de paiement ne sont pas accessibles côté serveur.");
  return (data??{}) as Record<string,string>;
}
function names(env:Env) {
  return env==="live"
    ? {api:"kobara_sk_live",webhook:"kobara_webhook_secret"}
    : {api:"kobara_sk_test",webhook:"kobara_webhook_secret_test"};
}
async function config(env:Env) {
  // VAlex est configuré pour les paiements réels uniquement.
  // Le double verrou de production est porté par app_settings.online_pay
  // et payment_providers (active=true, mode=live), vérifiés avant création.
  if(env!=="live")throw new Error("Le paiement central VAlex n'accepte que les sessions de production sécurisées.");
  const n=names(env), s=await vault([n.api,n.webhook]);
  const api=s[n.api]??"", webhook=s[n.webhook]??"";
  if(!api.startsWith(env==="live"?"kbr_sk_live_":"kbr_sk_test_")||!webhook)
    throw new Error("La configuration du service de paiement n'est pas complète pour cet environnement.");
  let base="";
  if(env==="live")base="https://api.kobara.app/v1";
  else {
    const raw=Deno.env.get("KOBARA_TEST_API_URL")??"";
    if(!raw)throw new Error("L'URL de l'environnement de test n'a pas été fournie.");
    const u=new URL(raw);
    if(u.protocol!=="https:"||u.hostname==="api.kobara.app")throw new Error("Configuration de l'environnement de test invalide.");
    base=u.toString().replace(/\/$/,"");
  }
  return {api,webhook,base};
}
async function userFrom(req:Request) {
  const token=(req.headers.get("authorization")??"").replace(/^Bearer\s+/i,"").trim();
  if(!token)return null;
  const {data,error}=await db.auth.getUser(token);
  return !error&&data.user?data.user:null;
}
async function groupForBuyer(id:string,buyer:string) {
  const {data,error}=await db.from("checkout_groups")
    .select("id,buyer_id,provider,method,currency,amount_cents,status,environment,idempotency_key,provider_payment_id,provider_reference,checkout_url,expires_at,metadata,receipt_id")
    .eq("id",id).eq("buyer_id",buyer).maybeSingle();
  if(error)throw new Error("Impossible de lire le paiement demandé.");
  return data;
}
async function create(req:Request,b:Record<string,unknown>,userId:string) {
  const id=String(b.checkout_group_id??"");
  const method=String(b.method??"") as Method;
  if(!/^[0-9a-f-]{36}$/i.test(id)||!["moncash","natcash"].includes(method))
    return out({error:"Choisissez un moyen de paiement valide dans VAlex."},400,req.headers.get("origin"));
  const g=await groupForBuyer(id,userId);
  if(!g)return out({error:"Paiement introuvable."},404,req.headers.get("origin"));
  if(g.provider!=="kobara"||g.method!==method||g.currency!=="HTG")
    return out({error:"Les informations du paiement ne correspondent pas au panier."},409,req.headers.get("origin"));
  if(["paid","failed","expired","refunded","review"].includes(g.status))
    return out({error:"Ce paiement n’est plus ouvert.",status:g.status},409,req.headers.get("origin"));
  if(new Date(g.expires_at).getTime()<=Date.now()) {
    await db.from("checkout_groups").update({status:"expired",updated_at:new Date().toISOString()}).eq("id",g.id).in("status",["created","pending"]);
    return out({error:"La session de paiement a expiré."},410,req.headers.get("origin"));
  }
  if(g.status==="pending"&&g.checkout_url&&g.provider_payment_id)
    return out({checkout_url:g.checkout_url,payment_id:g.provider_payment_id,reference:g.provider_reference,reused:true},200,req.headers.get("origin"));

  const {data:provider,error:pe}=await db.from("payment_providers").select("mode,active").eq("code","kobara").maybeSingle();
  if(pe||!provider?.active||provider.mode!==g.environment)
    return out({error:"Le paiement central VAlex n’est pas activé pour cet environnement."},503,req.headers.get("origin"));
  const {data:flag}=await db.from("app_settings").select("value").eq("key","online_pay").maybeSingle();
  if(flag?.value!=="on")return out({error:"Les paiements VAlex sont temporairement désactivés."},503,req.headers.get("origin"));

  const success=returnUrl(b.success_url), cancel=returnUrl(b.cancel_url);
  if(!success||!cancel)return out({error:"Adresse de retour non autorisée."},400,req.headers.get("origin"));
  const [{data:profile},{data:authUser}]=await Promise.all([
    db.from("profiles").select("first_name,last_name,phone").eq("id",userId).maybeSingle(),
    db.auth.admin.getUserById(userId),
  ]);
  const phone=String(profile?.phone??"").replace(/\D/g,"");
  if(phone.length!==8)return out({error:"Ajoutez un numéro haïtien valide à votre profil avant de payer."},422,req.headers.get("origin"));
  const email=authUser?.user?.email;
  if(!email)return out({error:"Votre compte doit posséder une adresse email valide."},422,req.headers.get("origin"));
  // Snapshot the buyer's HTG wallet used for the original payment.
  // Profile edits after payment must not redirect a refund to another wallet.
  const existingMeta=(g.metadata && typeof g.metadata==="object" && !Array.isArray(g.metadata))
    ? g.metadata as Record<string,unknown> : {};
  const storedPhone=String(existingMeta.refund_destination_phone??"");
  const storedMethod=String(existingMeta.refund_destination_method??"");
  let refundPhone=storedPhone;
  if(!refundPhone) {
    refundPhone="509"+phone;
    const metadata={
      ...existingMeta,
      refund_destination_phone:refundPhone,
      refund_destination_method:method,
      refund_destination_snapshot_at:new Date().toISOString()
    };
    const {error:snapshotError}=await db.from("checkout_groups")
      .update({metadata,updated_at:new Date().toISOString()})
      .eq("id",g.id).eq("buyer_id",userId).eq("status","created");
    if(snapshotError)
      return out({error:"Impossible d’enregistrer le portefeuille de remboursement avant le paiement. Aucun paiement n’a été lancé."},503,req.headers.get("origin"));
  } else if(storedMethod!==method || !/^509[0-9]{8}$/.test(refundPhone)) {
    return out({error:"Le portefeuille enregistré pour un remboursement ne correspond pas à ce paiement. Contactez l’assistance avant de payer."},409,req.headers.get("origin"));
  }
  const c=await config(g.environment as Env);
  const amount=Number((Number(g.amount_cents)/100).toFixed(2));
  if(!Number.isFinite(amount)||amount<=0)return out({error:"Montant total invalide."},422,req.headers.get("origin"));
  const name=[profile?.first_name,profile?.last_name].filter(Boolean).join(" ").trim()||"Client VAlex";
  const result=await fetch(c.base+"/payments",{
    method:"POST",
    headers:{Authorization:"Bearer "+c.api,"Content-Type":"application/json","Idempotency-Key":"valex-checkout-"+g.id},
    body:JSON.stringify({
      amount,currency:"HTG",provider:method,description:"VAlex · paiement groupé "+g.id,
      customer:{name,email,phone:"509"+phone},
      metadata:{valex_checkout_group_id:g.id,valex_buyer_id:userId},
      success_url:success,cancel_url:cancel,
    }),
  });
  const raw=await result.json().catch(()=>({}));
  const payment=(raw as any)?.data??{};
  // NatCash renvoie payment_url ; les autres alias sont acceptés uniquement
  // s'ils passent la même liste blanche HTTPS stricte.
  const checkout=paymentRedirectUrl(payment);
  if(!result.ok||!payment.id||!checkout)
    return out({error:"Le service de paiement n’a pas pu créer la session. Réessayez ou contactez l’assistance.",provider_status:result.status},502,req.headers.get("origin"));
  const {error:saveError}=await db.from("checkout_groups").update({
    provider_payment_id:String(payment.id),provider_reference:payment.reference?String(payment.reference):null,
    checkout_url:checkout,status:"pending",updated_at:new Date().toISOString(),
  }).eq("id",g.id).eq("status","created");
  if(saveError)return out({error:"La session a été créée, mais son suivi n’a pas pu être enregistré. Contactez le support avant toute nouvelle tentative."},503,req.headers.get("origin"));
  return out({checkout_url:checkout,payment_id:String(payment.id),reference:payment.reference??null},200,req.headers.get("origin"));
}
async function status(req:Request,b:Record<string,unknown>,userId:string) {
  const id=String(b.checkout_group_id??"");
  if(!/^[0-9a-f-]{36}$/i.test(id))return out({error:"Référence de paiement invalide."},400,req.headers.get("origin"));
  const g=await groupForBuyer(id,userId);
  if(!g)return out({error:"Paiement introuvable."},404,req.headers.get("origin"));
  return out({status:g.status,paid:g.status==="paid",expires_at:g.expires_at,receipt_id:g.receipt_id??null},200,req.headers.get("origin"));
}

async function walletTopupCreate(req:Request,b:Record<string,unknown>,userId:string) {
  const amountCents=moneyCents(b.amount_gds);
  // MonCash et NatCash utilisent le checkout Kobara hébergé.
  // La carte reste séparément protégée par son autorisation marchand.
  const method=String(b.method??"") as TopupMethod;
  // Compatibilité temporaire : l’ancienne interface ne transmettait pas encore de clé.
  // Une même recharge utilisateur/montant/moyen réutilise la même clé pendant 30 minutes.
  const requestedKey=String(b.idempotency_key??"").trim();
  let idempotencyKey=requestedKey||("legacy-"+userId+"-"+String(amountCents??0)+"-"+method+"-"+String(Math.floor(Date.now()/1800000)));
  if(amountCents===null||amountCents<10000||amountCents>7500000)
    return out({error:"Recharge invalide. Montant autorisé : 100 à 75 000 GDS par opération."},422,req.headers.get("origin"));
  if(!["moncash","natcash","card"].includes(method))
    return out({error:"Choisissez MonCash ou NatCash pour recharger votre portefeuille. Les autres moyens seront disponibles prochainement."},400,req.headers.get("origin"));
  if(method==="card"){
    const {data:cardFlag,error:cardFlagError}=await db.from("app_settings").select("value").eq("key","kobara_card_enabled").maybeSingle();
    if(cardFlagError||cardFlag?.value!=="on")
      return out({error:"Les paiements par carte ne sont pas encore activés pour ce compte marchand. Aucune tentative de débit n’a été créée."},409,req.headers.get("origin"));
  }
  {
    const recoveryTopupId=String(b.topup_id??"").trim();
    if(recoveryTopupId&&!/^[0-9a-f-]{36}$/i.test(recoveryTopupId))
      return out({error:"Référence de recharge invalide."},400,req.headers.get("origin"));
    const activeColumns="id,user_id,provider,idempotency_key,status,checkout_url,expires_at,provider_payment_id,provider_reference,provider_session_id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,method";
    const activeLookup=recoveryTopupId
      ? await db.from("buyer_wallet_topups").select(activeColumns).eq("id",recoveryTopupId).eq("user_id",userId).maybeSingle()
      : await db.from("buyer_wallet_topups").select(activeColumns).eq("user_id",userId)
          .in("status",["created","pending","review"]).order("created_at",{ascending:false}).limit(1).maybeSingle();
    const active=activeLookup.data;
    const activeError=activeLookup.error;
    if(activeError)return out({error:"Impossible de vérifier une recharge déjà en cours."},503,req.headers.get("origin"));
    if(recoveryTopupId&&!active)return out({error:"Cette recharge n’existe pas ou ne vous appartient pas."},404,req.headers.get("origin"));
    if(recoveryTopupId&&active?.status==="paid")
      return out({topup_id:active.id,status:"paid",reused:true},200,req.headers.get("origin"));
    if(recoveryTopupId&&active&&!["created","pending","review"].includes(String(active.status)))
      return out({topup_id:active.id,status:active.status,error:"Cette tentative est déjà clôturée. Consultez son statut dans l’historique avant d’en créer une autre."},409,req.headers.get("origin"));
    if(active&&(Number(active.amount_cents)!==amountCents||active.method!==method||active.provider!=="kobara"))
      return out({topup_id:active.id,status:active.status,error:"Une autre recharge est encore en cours. Terminez ou vérifiez cette tentative avant d’en lancer une nouvelle."},409,req.headers.get("origin"));
    if(active){
      if(method==="card"&&active.status==="review"){
        return out({topup_id:active.id,status:"review",
          error:"Cette recharge carte est encore en vérification. VAlex empêche toute nouvelle tentative pour éviter un double débit."},409,req.headers.get("origin"));
      }
      if(method==="card"&&active.status==="pending"&&!active.provider_payment_id){
        return out({topup_id:active.id,status:"pending",
          error:"La tentative carte existe mais sa référence serveur n’est pas encore confirmée. Aucun nouveau paiement ne sera créé."},409,req.headers.get("origin"));
      }
      if(active.status==="pending"&&active.checkout_url&&method!=="card"){
        if(method==="moncash"&&moncashSessionExpired(active.checkout_url)){
          // A local URL expiry is not proof that the provider has closed the payment.
          // Keep the attempt protected until Kobara returns a signed terminal event.
          console.warn("KOBARA_WALLET_TOPUP_EXPIRED_CHECKOUT_REQUIRES_PROVIDER_STATUS",JSON.stringify({topup_id:active.id,payment_id:active.provider_payment_id}));
          return out({topup_id:active.id,status:"review",reused:true,
            error:"Le lien de paiement a expiré. Le statut doit être confirmé par le prestataire avant toute nouvelle recharge."},409,req.headers.get("origin"));
        }else{
          return out({topup_id:active.id,checkout_url:active.checkout_url,payment_id:active.provider_payment_id,
            amount_cents:active.amount_cents,fee_cents:active.fee_cents,charge_amount_cents:active.charge_amount_cents,
            net_amount_cents:active.net_amount_cents,status:"pending",reused:true},200,req.headers.get("origin"));
        }
      }
      if(active.status==="review"||(active.status==="pending"&&!active.checkout_url&&method!=="card")){
        // Safe recovery: replay the exact first request with the SAME Kobara idempotency key.
        // The original request sends the local eight-digit phone from the profile.
        // Replays must preserve the exact same phone format and body for this idempotency key.
        const replaySuccess=returnUrl(b.success_url),replayCancel=returnUrl(b.cancel_url);
        if(!replaySuccess||!replayCancel)return out({error:"Adresse de retour non autorisée."},400,req.headers.get("origin"));
        const [{data:replayProfile},{data:replayAuth}]=await Promise.all([
          db.from("profiles").select("first_name,last_name,phone").eq("id",userId).maybeSingle(),
          db.auth.admin.getUserById(userId)
        ]);
        const replayPhone=String(replayProfile?.phone??"").replace(/\D/g,"");
        if(replayPhone.length!==8||!replayAuth?.user?.email)
          return out({topup_id:active.id,status:"review",error:"La tentative précédente reste protégée. Le profil doit être vérifié avant sa réconciliation."},409,req.headers.get("origin"));
        const replayConfig=await config("live");
        const replayName=[replayProfile?.first_name,replayProfile?.last_name].filter(Boolean).join(" ").trim()||"Client VAlex";
        let replayResponse:Response;
        let replayRaw:any={};
        try{
          replayResponse=await fetch(replayConfig.base+"/payments",{method:"POST",headers:{
            Authorization:"Bearer "+replayConfig.api,"Content-Type":"application/json",
            "Idempotency-Key":"valex-buyer-wallet-"+active.id
          },body:JSON.stringify({
            amount:Number((Number(active.charge_amount_cents)/100).toFixed(2)),currency:"HTG",provider:method,
            description:"VAlex · recharge portefeuille acheteur",
            customer:{name:replayName,email:replayAuth.user.email,phone:replayPhone},
            metadata:{valex_buyer_wallet_topup_id:active.id,valex_buyer_id:userId,purpose:"buyer_wallet_funding",preferred_method:method},
            success_url:replaySuccess,cancel_url:replayCancel
          })});
          replayRaw=await replayResponse.json().catch(()=>({}));
        }catch(error){
          console.error("KOBARA_WALLET_TOPUP_REPLAY_NETWORK_UNKNOWN",JSON.stringify({topup_id:active.id,message:error instanceof Error?error.message:"network_error"}));
          return out({topup_id:active.id,status:"review",error:"La vérification sécurisée de la recharge est temporairement indisponible. Aucun nouveau paiement n’a été créé."},503,req.headers.get("origin"));
        }
        const replayDetails=paymentResponseDetails(replayRaw,method);
        const replayPaymentId=replayDetails.id;
        const replayCheckout=replayDetails.checkoutUrl;
        const replayValid=Boolean(replayCheckout);
        if(replayResponse.ok&&replayPaymentId&&replayValid&&method==="moncash"&&moncashSessionExpired(replayCheckout)){
          console.warn("KOBARA_WALLET_TOPUP_REPLAY_EXPIRED_CHECKOUT_BLOCKED",JSON.stringify({topup_id:active.id,payment_id:String(replayPaymentId)}));
          return out({topup_id:active.id,status:"review",reused:true,
            error:"Le prestataire a renvoyé une ancienne session MonCash expirée. Le statut du paiement doit être vérifié avant toute nouvelle tentative."},409,req.headers.get("origin"));
        }
        if(replayResponse.ok&&replayPaymentId&&replayValid){
          const {data:reconciled,error:reconcileSave}=await db.from("buyer_wallet_topups").update({
            provider_payment_id:String(replayPaymentId),provider_reference:replayDetails.reference||null,
            checkout_url:replayCheckout,status:"pending"
          }).eq("id",active.id).eq("status",active.status)
            .select("id,status,provider_payment_id,checkout_url").maybeSingle();
          if(reconcileSave){
            console.error("KOBARA_WALLET_TOPUP_REPLAY_RECONCILE_FAILED",JSON.stringify({
              topup_id:active.id,code:reconcileSave.code??null,
              message:String(reconcileSave.message??"").slice(0,180),
              details:String(reconcileSave.details??"").slice(0,180),
              hint:String(reconcileSave.hint??"").slice(0,120)
            }));
            return out({topup_id:active.id,status:"review",error:"La session MonCash a été retrouvée. Son enregistrement sécurisé doit être réessayé ; aucun deuxième paiement n’a été créé."},503,req.headers.get("origin"));
          }
          if(!reconciled){
            // A concurrent retry may have saved the exact same payment first.
            const {data:current,error:currentError}=await db.from("buyer_wallet_topups")
              .select("id,status,provider_payment_id,checkout_url").eq("id",active.id).maybeSingle();
            if(currentError||current?.status!=="pending"||current.provider_payment_id!==String(replayPaymentId)||current.checkout_url!==replayCheckout){
              console.error("KOBARA_WALLET_TOPUP_REPLAY_RECONCILE_NOT_APPLIED",JSON.stringify({
                topup_id:active.id,current_status:current?.status??null,read_error:Boolean(currentError)
              }));
              return out({topup_id:active.id,status:"review",error:"La session MonCash a été retrouvée. Son suivi sécurisé n’est pas encore synchronisé ; aucun deuxième paiement n’a été créé."},503,req.headers.get("origin"));
            }
          }
          console.info("KOBARA_WALLET_TOPUP_REPLAY_RECOVERED",JSON.stringify({topup_id:active.id,http_status:replayResponse.status}));
          return out({topup_id:active.id,checkout_url:replayCheckout,payment_id:String(replayPaymentId),
            amount_cents:active.amount_cents,fee_cents:active.fee_cents,charge_amount_cents:active.charge_amount_cents,
            net_amount_cents:active.net_amount_cents,status:"pending",reused:true},200,req.headers.get("origin"));
        }
        if(replayResponse.ok&&replayPaymentId&&!replayValid){
          const {error:saveReplayIdError}=await db.from("buyer_wallet_topups").update({
            provider_payment_id:String(replayPaymentId),
            provider_reference:replayDetails.reference||null,
            status:"review"
          }).eq("id",active.id).eq("status",active.status);
          if(saveReplayIdError){
            console.error("KOBARA_WALLET_TOPUP_REPLAY_ID_SAVE_FAILED",JSON.stringify({topup_id:active.id,code:saveReplayIdError.code??null}));
            return out({topup_id:active.id,status:"review",error:"Le prestataire a retrouvé le paiement, mais VAlex n’a pas pu enregistrer sa référence. Ne relancez pas cette recharge."},503,req.headers.get("origin"));
          }
          return out({topup_id:active.id,status:"review",reused:true,
            error:"La référence du paiement a été retrouvée, mais aucun lien valide n’a été renvoyé. Le statut reste protégé et doit être confirmé par le prestataire."},502,req.headers.get("origin"));
        }
        const replayError=(replayRaw as any)?.error;
        const replayErrorCode=String(replayError?.code??(replayRaw as any)?.code??"");
        const replayErrorMessage=String(replayError?.message??(replayRaw as any)?.message??"").slice(0,180);
        console.error("KOBARA_WALLET_TOPUP_REPLAY_RESULT",JSON.stringify({
          topup_id:active.id,http_status:replayResponse.status,error_code:replayErrorCode,
          error_message:replayErrorMessage,has_payment_id:Boolean(replayPaymentId),has_checkout_url:Boolean(replayCheckout)
        }));
        // Never rotate the idempotency key while a provider response is uncertain.
        // Only Kobara's signed failed/expired event may close this attempt.
        if(!replayResponse.ok&&(replayResponse.status===400||replayResponse.status===422)){
          return out({topup_id:active.id,status:"review",
            error:"Le prestataire a refusé la récupération de la tentative précédente. VAlex la conserve en vérification ; aucune nouvelle recharge n’a été créée."},502,req.headers.get("origin"));
        }else{
          return out({topup_id:active.id,status:"review",error:"La recharge précédente reste en vérification. Le système a empêché toute création de paiement en double."},
            replayResponse.status===409?409:503,req.headers.get("origin"));
        }
      }else if(active.status==="pending"&&method==="card"&&active.provider_payment_id){
        idempotencyKey=active.idempotency_key||idempotencyKey;
      }else if(active.status==="created"&&active.idempotency_key)idempotencyKey=active.idempotency_key;
       else if(active.status==="created")await db.from("buyer_wallet_topups").update({idempotency_key:idempotencyKey}).eq("id",active.id).is("idempotency_key",null);
    }
  }
  if(!/^[A-Za-z0-9_-]{12,120}$/.test(idempotencyKey))
    return out({error:"Clé d’idempotence de recharge invalide."},422,req.headers.get("origin"));
  const success=returnUrl(b.success_url),cancel=returnUrl(b.cancel_url);
  if(!success||!cancel)return out({error:"Adresse de retour non autorisée."},400,req.headers.get("origin"));
  const {data:provider,error:pe}=await db.from("payment_providers").select("mode,active").eq("code","kobara").maybeSingle();
  if(pe||!provider?.active||provider.mode!=="live")return out({error:"Le paiement en ligne n’est pas activé."},503,req.headers.get("origin"));
  const {data:flag}=await db.from("app_settings").select("value").eq("key","online_pay").maybeSingle();
  if(flag?.value!=="on")return out({error:"Les paiements VAlex sont temporairement désactivés."},503,req.headers.get("origin"));
  const [{data:profile},{data:authUser}]=await Promise.all([
    db.from("profiles").select("first_name,last_name,phone").eq("id",userId).maybeSingle(),
    db.auth.admin.getUserById(userId)
  ]);
  const phone=String(profile?.phone??"").replace(/\D/g,"");
  if(phone.length!==8||!authUser?.user?.email)return out({error:"Un email et un numéro haïtien valide doivent être renseignés dans votre profil."},422,req.headers.get("origin"));

  let topup:any=null;
  const {data:existing,error:lookupError}=await db.from("buyer_wallet_topups")
    .select("id,user_id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,environment,method,status,provider_payment_id,provider_reference,provider_session_id,checkout_url,expires_at,idempotency_key")
    .eq("user_id",userId).eq("idempotency_key",idempotencyKey).maybeSingle();
  if(lookupError)return out({error:"Impossible de vérifier la tentative de recharge existante."},503,req.headers.get("origin"));
  if(existing){
    if(Number(existing.amount_cents)!==amountCents||existing.method!==method||existing.environment!=="live")
      return out({error:"Cette clé de recharge a déjà été utilisée avec des paramètres différents."},409,req.headers.get("origin"));
    topup=existing;
    if(existing.status==="pending"&&existing.checkout_url&&method!=="card"){
      return out({topup_id:existing.id,checkout_url:existing.checkout_url,payment_id:existing.provider_payment_id,
        amount_cents:existing.amount_cents,fee_cents:existing.fee_cents,charge_amount_cents:existing.charge_amount_cents,
        net_amount_cents:existing.net_amount_cents,status:"pending",reused:true},200,req.headers.get("origin"));
    }
    if(existing.status==="expired"&&(moncashSessionExpired(existing.checkout_url)||(existing.expires_at&&Date.parse(existing.expires_at)<=Date.now()))){
      console.info("KOBARA_WALLET_TOPUP_EXPIRED_IDEMPOTENCY_ROTATED",JSON.stringify({topup_id:existing.id}));
      idempotencyKey=crypto.randomUUID();
      topup=null;
    }else if(existing.status==="paid"||existing.status==="review"||existing.status==="failed"||existing.status==="expired"){
      return out({topup_id:existing.id,status:existing.status,amount_cents:existing.amount_cents,
        fee_cents:existing.fee_cents,charge_amount_cents:existing.charge_amount_cents,
        net_amount_cents:existing.net_amount_cents,reused:true},200,req.headers.get("origin"));
    }
    if(existing.status!=="created"&&!(method==="card"&&existing.status==="pending"&&existing.provider_payment_id))
      return out({error:"Cette recharge est déjà dans un état qui nécessite une vérification."},409,req.headers.get("origin"));
  }else{
    const feeCents=Math.round(amountCents*300/10000);
    const {data:created,error:insertError}=await db.from("buyer_wallet_topups").insert({
      user_id:userId,amount_cents:amountCents,fee_cents:feeCents,charge_amount_cents:amountCents,
      net_amount_cents:amountCents-feeCents,environment:"live",provider:"kobara",method,status:"created",
      idempotency_key:idempotencyKey,
      expires_at:new Date(Date.now()+WALLET_TOPUP_TIMEOUT_MS).toISOString()
    }).select("id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,environment,provider,method,status,provider_payment_id,provider_reference,provider_session_id,checkout_url,idempotency_key,expires_at").single();
    if(insertError||!created){
      const dailyLimitMessage=String(insertError?.message??"");
      if(insertError&&/^Limite atteinte\\s*:/i.test(dailyLimitMessage))
        return out({error:dailyLimitMessage},429,req.headers.get("origin"));
      if(insertError?.code==="23505"){
        const {data:race}=await db.from("buyer_wallet_topups")
          .select("id,amount_cents,fee_cents,charge_amount_cents,net_amount_cents,environment,provider,method,status,provider_payment_id,provider_reference,provider_session_id,checkout_url,idempotency_key")
          .eq("user_id",userId).eq("idempotency_key",idempotencyKey).maybeSingle();
        if(race&&Number(race.amount_cents)===amountCents&&race.method===method&&race.environment==="live"){
          if(race.status==="pending"&&method!=="card"&&race.checkout_url&&moncashSessionExpired(race.checkout_url))
            return out({topup_id:race.id,status:"review",reused:true,error:"Le lien MonCash de cette recharge a expiré. Le paiement doit être vérifié avant une nouvelle tentative."},409,req.headers.get("origin"));
          if(race.status==="pending"&&method!=="card"&&race.checkout_url)return out({topup_id:race.id,checkout_url:race.checkout_url,payment_id:race.provider_payment_id,
            amount_cents:race.amount_cents,fee_cents:race.fee_cents,charge_amount_cents:race.charge_amount_cents,
            net_amount_cents:race.net_amount_cents,status:"pending",reused:true},200,req.headers.get("origin"));
          if(["paid","review","failed","expired"].includes(race.status))return out({topup_id:race.id,status:race.status,
            amount_cents:race.amount_cents,fee_cents:race.fee_cents,charge_amount_cents:race.charge_amount_cents,
            net_amount_cents:race.net_amount_cents,reused:true},200,req.headers.get("origin"));
          if(race.status==="created"||(method==="card"&&race.status==="pending"&&race.provider_payment_id))topup=race;
        }
      }
      if(!topup)return out({error:"Impossible d’ouvrir la recharge du portefeuille."},503,req.headers.get("origin"));
    }else topup=created;
  }

  const feeCents=Number(topup.fee_cents),chargeCents=Number(topup.charge_amount_cents),netCents=Number(topup.net_amount_cents);
  const c=await config("live"),amount=Number((chargeCents/100).toFixed(2));
  const name=[profile?.first_name,profile?.last_name].filter(Boolean).join(" ").trim()||"Client VAlex";
  let paymentId=method==="card"&&topup.status==="pending"&&topup.provider_payment_id
    ?String(topup.provider_payment_id):"";
  let paymentReference=String(topup.provider_reference??"");
  let checkout=String(topup.checkout_url??"");

  if(!paymentId){
    let response:Response;
    let raw:any={};
    try{
      response=await fetch(c.base+"/payments",{method:"POST",headers:{
        Authorization:"Bearer "+c.api,"Content-Type":"application/json",
        "Idempotency-Key":"valex-buyer-wallet-"+topup.id
      },body:JSON.stringify({
        amount,currency:"HTG",provider:method,description:"VAlex · recharge portefeuille acheteur",
        customer:{name,email:authUser.user.email,phone},
        metadata:{valex_buyer_wallet_topup_id:topup.id,valex_buyer_id:userId,purpose:"buyer_wallet_funding",preferred_method:method},
        success_url:success,cancel_url:cancel
      })});
      raw=await response.json().catch(()=>({}));
    }catch(error){
      console.error("KOBARA_WALLET_TOPUP_NETWORK_UNKNOWN",JSON.stringify({topup_id:topup.id,method,message:error instanceof Error?error.message:"network_error"}));
      await db.from("buyer_wallet_topups").update({status:"review"}).eq("id",topup.id).eq("status","created");
      return out({topup_id:topup.id,status:"review",error:"Le résultat de la demande de paiement n’a pas pu être confirmé. Ne relancez pas la recharge avant vérification."},503,req.headers.get("origin"));
    }

    const paymentDetails=paymentResponseDetails(raw,method);
    paymentId=paymentDetails.id;
    paymentReference=paymentDetails.reference;
    checkout=paymentDetails.checkoutUrl;
    if(!response.ok){
      const providerError=(raw as any)?.error;
      const errorCode=String(providerError?.code??(raw as any)?.code??"");
      const errorMessage=String(providerError?.message??(raw as any)?.message??"La passerelle a refusé la création du paiement.").slice(0,220);
      console.error("KOBARA_WALLET_TOPUP_REJECTED",JSON.stringify({topup_id:topup.id,method,http_status:response.status,error_code:errorCode,error_message:errorMessage}));
      if(response.status>=400&&response.status<500&&response.status!==409){
        await db.from("buyer_wallet_topups").update({status:"failed"}).eq("id",topup.id).eq("status","created");
        const unavailable=errorCode==="PAYMENT_METHOD_NOT_ENABLED";
        const message=unavailable
          ? "Le moyen "+(method==="moncash"?"MonCash":"NatCash")+" n’est pas encore activé sur le compte marchand Kobara. Aucune recharge n’a été créditée."
          : "La passerelle de paiement a refusé la création de la session. Vérifiez votre numéro et réessayez.";
        return out({topup_id:topup.id,status:"failed",error:message},502,req.headers.get("origin"));
      }
      await db.from("buyer_wallet_topups").update({status:"review"}).eq("id",topup.id).eq("status","created");
      return out({topup_id:topup.id,status:"review",error:"La passerelle de paiement n’a pas confirmé la création de la session. La tentative est protégée contre un doublon et doit être vérifiée."},502,req.headers.get("origin"));
    }
    if(!paymentId||(method!=="card"&&!checkout)){
      console.error("KOBARA_WALLET_TOPUP_INVALID_RESPONSE",JSON.stringify({topup_id:topup.id,method,has_payment_id:Boolean(paymentId),has_checkout_url:Boolean(checkout)}));
      const incompleteSave:Record<string,unknown>={status:"review"};
      if(paymentId)incompleteSave.provider_payment_id=paymentId;
      if(paymentReference)incompleteSave.provider_reference=paymentReference;
      const {error:incompleteSaveError}=await db.from("buyer_wallet_topups").update(incompleteSave)
        .eq("id",topup.id).eq("status","created");
      if(incompleteSaveError){
        console.error("KOBARA_WALLET_TOPUP_INCOMPLETE_RESPONSE_SAVE_FAILED",JSON.stringify({topup_id:topup.id,code:incompleteSaveError.code??null}));
      }
      return out({topup_id:topup.id,status:"review",error:"La passerelle n’a pas fourni un lien de paiement valide. La référence reçue est conservée lorsqu’elle existe ; la tentative reste protégée contre un doublon."},502,req.headers.get("origin"));
    }
    const {data:saved,error:save}=await db.from("buyer_wallet_topups").update({
      provider_payment_id:paymentId,provider_reference:paymentReference||null,
      checkout_url:checkout||null,status:"pending"
    }).eq("id",topup.id).eq("status","created")
      .select("id,status,provider_payment_id").maybeSingle();
    if(save||!saved){
      const {data:current}=await db.from("buyer_wallet_topups")
        .select("status,provider_payment_id").eq("id",topup.id).maybeSingle();
      if(current?.status!=="pending"||current.provider_payment_id!==paymentId)
        return out({error:"La session a été créée, mais son suivi n’est pas enregistré. Ne créez pas une nouvelle recharge avant vérification."},503,req.headers.get("origin"));
    }
  }

  if(method==="card"){
    const origin=req.headers.get("origin")??"";
    if(!origin||!ORIGINS.has(origin))
      return out({topup_id:topup.id,status:"pending",error:"L’origine HTTPS de la boutique n’est pas autorisée pour le paiement carte."},403,req.headers.get("origin"));
    let sessionResponse:Response;
    let sessionRaw:any={};
    try{
      sessionResponse=await fetch(c.base+"/checkout/sessions",{
        method:"POST",
        headers:{Authorization:"Bearer "+c.api,"Content-Type":"application/json",
          "Idempotency-Key":"valex-card-session-"+topup.id},
        body:JSON.stringify({
          payment_id:paymentId,origin,
          order_reference:"VALEX-TOPUP-"+topup.id,
          payment_methods:["card"]
        })
      });
      sessionRaw=await sessionResponse.json().catch(()=>({}));
    }catch(error){
      console.error("KOBARA_CARD_SESSION_NETWORK_UNKNOWN",JSON.stringify({topup_id:topup.id,message:error instanceof Error?error.message:"network_error"}));
      return out({topup_id:topup.id,status:"pending",error:"La session carte n’a pas pu être confirmée. Réessayez d’ouvrir cette même recharge, sans en créer une autre."},503,req.headers.get("origin"));
    }
    const session=(sessionRaw as any)?.data??sessionRaw??{};
    const sessionId=String(session.id??"");
    const clientToken=String(session.client_token??"");
    if(!sessionResponse.ok||!sessionId||!clientToken||String(session.payment_id??paymentId)!==paymentId){
      console.error("KOBARA_CARD_SESSION_INVALID",JSON.stringify({topup_id:topup.id,http_status:sessionResponse.status,has_session_id:Boolean(sessionId),has_client_token:Boolean(clientToken)}));
      return out({topup_id:topup.id,status:"pending",error:"Le service de paiement n’a pas retourné une session carte complète. La recharge reste protégée contre un double paiement."},502,req.headers.get("origin"));
    }
    const {error:sessionSave}=await db.from("buyer_wallet_topups")
      .update({provider_session_id:sessionId})
      .eq("id",topup.id).eq("status","pending").eq("provider_payment_id",paymentId);
    if(sessionSave){
      console.error("KOBARA_CARD_SESSION_SAVE_FAILED",JSON.stringify({topup_id:topup.id}));
      return out({topup_id:topup.id,status:"pending",error:"La session carte est ouverte mais son suivi doit être resynchronisé. Ne créez pas une autre recharge."},503,req.headers.get("origin"));
    }
    return out({
      topup_id:topup.id,method:"card",session_id:sessionId,client_token:clientToken,
      payment_id:paymentId,amount_cents:amountCents,fee_cents:feeCents,
      charge_amount_cents:chargeCents,net_amount_cents:netCents,
      status:"pending",reused:topup.status==="pending"
    },200,req.headers.get("origin"));
  }

  return out({
    topup_id:topup.id,checkout_url:checkout,payment_id:paymentId,
    amount_cents:amountCents,fee_cents:feeCents,charge_amount_cents:chargeCents,
    net_amount_cents:netCents,status:"pending",reused:topup.status==="pending"
  },200,req.headers.get("origin"));
}

async function settleBuyerWalletWithdrawal(
  requestId:string,
  status:"processing"|"paid"|"rejected",
  details:Record<string,unknown>={}
) {
  const {data,error}=await db.rpc("buyer_wallet_withdraw_settle",{
    p_id:requestId,
    p_status:status,
    p_provider_withdrawal_id:String(details.providerId??""),
    p_provider_reference:String(details.reference??""),
    p_provider_status:String(details.providerStatus??""),
    p_note:String(details.note??"")
  });
  if(error){
    console.error("VALEX_BUYER_WITHDRAWAL_SETTLEMENT_FAILED",JSON.stringify({
      request_id:requestId,status,code:error.code??null
    }));
    return null;
  }
  return data;
}

async function walletWithdrawCreate(req:Request,b:Record<string,unknown>,userId:string) {
  const amountCents=moneyCents(b.amount_gds),key=String(b.idempotency_key??"");
  const origin=req.headers.get("origin");
  if(amountCents===null||amountCents<7500||amountCents>7500000||key.length<12||key.length>120)
    return out({error:"Retrait invalide. Montant autorisé : 75 à 75 000 HTG."},422,origin);

  const {data:p,error:pe}=await db.from("buyer_wallet_payout_methods")
    .select("method,phone").eq("user_id",userId).maybeSingle();
  if(pe)return out({error:"Impossible de vérifier votre destination de retrait."},503,origin);
  if(!p)return out({error:"Enregistrez d’abord votre numéro de retrait permanent dans votre portefeuille."},409,origin);
  const method=String(p.method??"");
  const phone=String(p.phone??"");
  if(!["moncash","natcash"].includes(method)||! /^[+]509[0-9]{8}$/.test(phone))
    return out({error:"Le moyen ou le numéro de retrait enregistré est invalide."},409,origin);

  // A single open withdrawal per buyer prevents duplicate payouts and duplicate wallet debits.
  const {data:pendingRows,error:pendingError}=await db.from("buyer_wallet_withdrawals")
    .select("id,idempotency_key,amount_cents,fee_cents,method,phone,status,provider_reference,provider_withdrawal_id,provider_status")
    .eq("user_id",userId).in("status",["requested","processing"])
    .order("created_at",{ascending:false}).limit(1);
  if(pendingError)return out({error:"Impossible de vérifier les retraits déjà en cours."},503,origin);

  let record:any=(pendingRows??[])[0]??null;
  if(record){
    if(Number(record.amount_cents)!==amountCents||record.method!==method||record.phone!==phone){
      return out({
        error:"Une demande de retrait précédente est encore en cours. Attendez sa confirmation avant d’en créer une autre.",
        status:record.status,reference:record.id
      },409,origin);
    }
    if(String(record.provider_status??"").toLowerCase()==="verification_pending"){
      return out({
        ok:true,duplicate:true,status:"processing",request_id:record.id,reference:record.id,
        provider_reference:record.provider_reference,
        message:"Le retrait est en cours de vérification. Ne soumettez pas une deuxième demande."
      },202,origin);
    }
  } else {
    const {data:created,error}=await db.rpc("buyer_wallet_withdraw_create",{
      p_user:userId,p_key:key,p_amount_cents:amountCents,
      p_method:method,p_phone:phone,p_fee_cents:0
    });
    if(error)return out({error:error.message||"Demande de retrait impossible."},422,origin);
    if(!created?.ok||!created?.request_id)
      return out({error:"VAlex n’a pas pu enregistrer la demande de retrait."},503,origin);

    const {data:loaded,error:loadError}=await db.from("buyer_wallet_withdrawals")
      .select("id,idempotency_key,amount_cents,fee_cents,method,phone,status,provider_reference,provider_withdrawal_id,provider_status")
      .eq("id",created.request_id).eq("user_id",userId).maybeSingle();
    if(loadError||!loaded)
      return out({
        ok:true,status:"processing",request_id:created.request_id,reference:created.request_id,
        message:"La demande est enregistrée. Son état doit être vérifié avant toute nouvelle tentative."
      },202,origin);
    record=loaded;
  }

  if(record.status==="paid"){
    return out({
      ok:true,duplicate:true,status:"paid",request_id:record.id,reference:record.id,
      provider_reference:record.provider_reference,payout_amount_gds:null,
      message:"Ce retrait a déjà été confirmé."
    },200,origin);
  }
  if(record.status==="rejected"||record.status==="cancelled"){
    return out({
      error:"Cette demande de retrait est déjà clôturée. Consultez son statut et votre solde avant de recommencer.",
      status:record.status,reference:record.id
    },409,origin);
  }

  let cfg:{api:string,webhook:string,base:string};
  try{
    cfg=await config("live");
  }catch(_){
    const settled=await settleBuyerWalletWithdrawal(String(record.id),"rejected",{
      providerStatus:"configuration_error",
      note:"Configuration Live Kobara indisponible avant l’envoi du retrait."
    });
    if(settled?.ok)
      return out({error:"Le service de retrait n’est pas correctement configuré. Le montant a été restitué à votre portefeuille."},503,origin);
    await db.from("buyer_wallet_withdrawals").update({
      status:"processing",provider_status:"configuration_error",
      admin_note:"Configuration Kobara indisponible; remboursement automatique à vérifier par le QG."
    }).eq("id",record.id).in("status",["requested","processing"]);
    return out({
      ok:true,status:"processing",request_id:record.id,reference:record.id,
      message:"Le retrait est conservé en vérification VAlex. Ne soumettez pas une deuxième demande."
    },202,origin);
  }

  const apiIdempotencyKey="va-wallet-withdrawal-"+String(record.id);
  // Kobara retient 5 % du montant envoyé. VAlex grossit le transfert
  // pour que le net après cette retenue corresponde au montant demandé.
  const requestedAmountCents=Number(record.amount_cents);
  const providerAmountCents=Math.ceil(requestedAmountCents/0.95);
  if(!Number.isSafeInteger(providerAmountCents)||providerAmountCents<requestedAmountCents)
    return out({error:"Impossible de calculer le montant du retrait. Aucun nouvel envoi n’a été effectué."},503,origin);
  const requestBody={
    amount:Number((providerAmountCents/100).toFixed(2)),
    method:record.method,
    account_currency:"HTG",
    wallet:String(record.phone).replace(/[^0-9]/g,""),
    description:"VAlex wallet withdrawal "+String(record.id)
  };

  let response:Response;
  let raw:any=null;
  try{
    response=await fetch(cfg.base+"/withdrawals",{
      method:"POST",
      headers:{
        "Authorization":"Bearer "+cfg.api,
        "Content-Type":"application/json",
        "Idempotency-Key":apiIdempotencyKey
      },
      body:JSON.stringify(requestBody),
      signal:AbortSignal.timeout(15000)
    });
    const rawText=await response.text();
    try{raw=rawText?JSON.parse(rawText):{};}catch{raw={};}
  }catch(_){
    await settleBuyerWalletWithdrawal(String(record.id),"processing",{
      providerStatus:"network_unknown",
      note:"Réponse réseau Kobara incertaine. Vérification manuelle requise; ne pas recréer le retrait."
    });
    return out({
      ok:true,status:"processing",request_id:record.id,reference:record.id,
      message:"Le résultat du retrait n’est pas encore confirmé. Le dossier reste en cours de vérification. Ne recommencez pas."
    },202,origin);
  }

  const providerData=raw?.data&&typeof raw.data==="object"?raw.data:{};
  const providerId=String(providerData.id??"");
  const providerReference=String(providerData.reference??"");
  const providerStatus=String(providerData.status??"").toLowerCase();
  const verificationPending=raw?.verification_pending===true||providerData?.verification_pending===true;
  const providerNet=Number(providerData.payout_amount??providerData.net_amount??0);
  const providerFees=Number(providerData.fees??0);

  if(response.ok){
    const storedStatus=verificationPending?"verification_pending":(providerStatus||"accepted");
    if(providerStatus==="completed"&&(providerId||providerReference)){
      const settled=await settleBuyerWalletWithdrawal(String(record.id),"paid",{
        providerId,reference:providerReference,providerStatus:"completed",
        note:"Retrait confirmé par Kobara."
      });
      if(settled?.ok){
        return out({
          ok:true,status:"paid",request_id:record.id,reference:record.id,
          provider_reference:providerReference,payout_amount_gds:providerNet,
          provider_fees_gds:providerFees,message:"Le retrait a été confirmé."
        },200,origin);
      }
      await db.from("buyer_wallet_withdrawals").update({
        status:"processing",provider_withdrawal_id:providerId||null,
        provider_reference:providerReference||null,provider_status:"completed",
        admin_note:"Kobara a confirmé le retrait, mais VAlex doit rapprocher son statut."
      }).eq("id",record.id).in("status",["requested","processing"]);
      return out({
        ok:true,status:"processing",request_id:record.id,reference:record.id,
        provider_reference:providerReference,payout_amount_gds:providerNet,
        message:"Le transfert est confirmé. VAlex termine le rapprochement du portefeuille; ne recommencez pas."
      },202,origin);
    }

    const note=verificationPending
      ?"Kobara signale verification_pending. Une vérification auprès de l’opérateur est nécessaire; aucune relance automatique."
      :"Retrait accepté par Kobara et en attente de confirmation finale.";
    const settled=await settleBuyerWalletWithdrawal(String(record.id),"processing",{
      providerId,reference:providerReference,providerStatus:storedStatus,note
    });
    if(!settled?.ok){
      await db.from("buyer_wallet_withdrawals").update({
        status:"processing",provider_withdrawal_id:providerId||null,
        provider_reference:providerReference||null,provider_status:storedStatus,
        admin_note:note
      }).eq("id",record.id).in("status",["requested","processing"]);
    }
    return out({
      ok:true,status:"processing",request_id:record.id,reference:record.id,
      provider_reference:providerReference,payout_amount_gds:providerNet||null,
      provider_fees_gds:providerFees||null,
      message:verificationPending
        ?"Le retrait est en cours de vérification. Ne soumettez pas une deuxième demande."
        :"La demande a été acceptée et attend sa confirmation finale. Ne recommencez pas."
    },202,origin);
  }

  const errorObject=raw?.error&&typeof raw.error==="object"?raw.error:raw;
  const errorCode=String(errorObject?.code??raw?.code??raw?.error_code??"").toUpperCase();
  const providerMessage=String(errorObject?.message??raw?.message??"").slice(0,240);
  const definiteFailure=
    (response.status>=400&&response.status<500&&response.status!==409)||
    ["FUNDS_PENDING_RELEASE","KYC_REQUIRED","PROVIDER_TRANSFER_FAILED","SECRET_API_KEY_REQUIRED","VALIDATION_ERROR"].includes(errorCode);

  if(definiteFailure){
    const message=errorCode==="KYC_REQUIRED"
      ?"Ce compte n’est pas encore autorisé à effectuer des retraits. Contactez le support VAlex."
      :errorCode==="FUNDS_PENDING_RELEASE"
      ?"Les fonds ne sont pas encore disponibles pour ce retrait. Réessayez lorsque le solde de retrait sera disponible."
      :errorCode==="PROVIDER_TRANSFER_FAILED"
      ?"Le transfert n’a pas abouti. Votre portefeuille VAlex a été recrédité."
      :errorCode==="SECRET_API_KEY_REQUIRED"
      ?"Une erreur de configuration empêche ce retrait. Contactez le support VAlex."
      :"Le retrait n’a pas abouti. Les fonds ont été restitués à votre portefeuille VAlex.";
    const settled=await settleBuyerWalletWithdrawal(String(record.id),"rejected",{
      providerStatus:errorCode||("http_"+response.status),
      note:message+(providerMessage?" "+providerMessage:"")
    });
    if(settled?.ok){
      return out({
        ok:false,status:"rejected",refunded:true,reference:record.id,
        error:message+" Les fonds débités par VAlex ont été restitués à votre portefeuille."
      },422,origin);
    }
    await db.from("buyer_wallet_withdrawals").update({
      status:"processing",provider_status:errorCode||("http_"+response.status),
      admin_note:"Kobara a refusé la demande, mais la restitution VAlex doit être vérifiée par le QG."
    }).eq("id",record.id).in("status",["requested","processing"]);
    return out({
      ok:true,status:"processing",request_id:record.id,reference:record.id,
      message:"Le retrait a été refusé, mais VAlex doit vérifier la restitution du solde. Ne recommencez pas."
    },202,origin);
  }

  const ambiguousNote="Réponse Kobara non définitive ("+(errorCode||("HTTP "+response.status))+"). Vérification manuelle requise; aucun nouveau retrait ne doit être créé.";
  const pendingSettle=await settleBuyerWalletWithdrawal(String(record.id),"processing",{
    providerId,reference:providerReference,
    providerStatus:errorCode||("http_"+response.status),note:ambiguousNote
  });
  if(!pendingSettle?.ok){
    await db.from("buyer_wallet_withdrawals").update({
      status:"processing",provider_withdrawal_id:providerId||null,
      provider_reference:providerReference||null,
      provider_status:errorCode||("http_"+response.status),
      admin_note:ambiguousNote
    }).eq("id",record.id).in("status",["requested","processing"]);
  }
  return out({
    ok:true,status:"processing",request_id:record.id,reference:record.id,
    provider_reference:providerReference,
    message:"Le résultat du retrait n’est pas encore confirmé. Le dossier est conservé pour vérification; ne recommencez pas."
  },202,origin);
}
async function readKobaraWalletPayment(c:{api:string,webhook:string,base:string},paymentId:string) {
  const headers={Authorization:"Bearer "+c.api,Accept:"application/json"};
  const direct=await fetch(c.base+"/payments/"+encodeURIComponent(paymentId),{
    method:"GET",headers,signal:AbortSignal.timeout(10000)
  });
  if(direct.ok){
    const raw=await direct.json().catch(()=>null);
    const payment=raw?.data&&typeof raw.data==="object"?raw.data:raw;
    return payment&&String(payment.id??"")===paymentId
      ?{state:"found" as const,http:direct.status,payment}
      :{state:"error" as const,http:direct.status,payment:null};
  }
  if(direct.status!==404)return {state:"error" as const,http:direct.status,payment:null};

  // Kobara's individual payment endpoint can return 404 for a payment that
  // still exists. Check the merchant payment list before treating it as absent.
  const list=await fetch(c.base+"/payments?limit=100",{
    method:"GET",headers,signal:AbortSignal.timeout(10000)
  });
  if(!list.ok)return {state:"error" as const,http:list.status,payment:null};
  const raw=await list.json().catch(()=>null);
  if(!Array.isArray(raw?.data))return {state:"error" as const,http:list.status,payment:null};
  const payment=raw.data.find((item:any)=>String(item?.id??"")===paymentId)??null;
  return payment
    ?{state:"found" as const,http:direct.status,payment}
    :{state:"not_found" as const,http:direct.status,payment:null};
}

async function walletTopupStatus(req:Request,b:Record<string,unknown>,userId:string) {
  const id=String(b.topup_id??"");
  if(!/^[0-9a-f-]{36}$/i.test(id))return out({error:"Référence de recharge invalide."},400,req.headers.get("origin"));
  const {data:initial,error}=await db.from("buyer_wallet_topups")
    .select("id,user_id,environment,provider,amount_cents,charge_amount_cents,status,expires_at,created_at,paid_at,provider_event_id,receipt_id,method,provider_payment_id,provider_reference,checkout_url")
    .eq("id",id).eq("user_id",userId).eq("provider","kobara").maybeSingle();
  if(error||!initial)return out({error:"Recharge introuvable."},404,req.headers.get("origin"));

  const createdAt=Date.parse(String(initial.created_at??""));
  const timedOut=Number.isFinite(createdAt)&&Date.now()-createdAt>=WALLET_TOPUP_TIMEOUT_MS;
  // Pending/review attempts stay internally protected until a verified provider webhook
  // or an authenticated Kobara payment read records a terminal result.
  if(timedOut&&["created","pending","review"].includes(String(initial.status))&&initial.provider_payment_id&&!initial.paid_at&&!initial.provider_event_id){
    try{
      const c=await config("live");
      const providerRead=await readKobaraWalletPayment(c,String(initial.provider_payment_id));
      if(providerRead.state==="found"){
        const payment=providerRead.payment;
        const amountCents=moneyCents(payment?.amount);
        const metadata=payment?.metadata??{};
        const paymentMethod=String(payment?.payment_method??payment?.provider??"").toLowerCase();
        const matches=String(payment?.id??"")===String(initial.provider_payment_id)
          &&String(payment?.currency??"").toUpperCase()==="HTG"
          &&String(payment?.environment??"").toLowerCase()==="live"
          &&amountCents===Number(initial.charge_amount_cents)
          &&String(metadata?.valex_buyer_wallet_topup_id??"")===String(initial.id)
          &&(!paymentMethod||paymentMethod.startsWith(String(initial.method)));
        if(matches){
          const paymentStatus=String(payment?.status??"").toLowerCase();
          const eventType=paymentStatus==="succeeded"?"payment.succeeded":
            paymentStatus==="failed"?"payment.failed":
            paymentStatus==="expired"?"payment.expired":"";
          if(eventType){
            const providerFee=moneyCents(payment?.fee_amount);
            const providerNet=moneyCents(payment?.net_amount);
            const {error:settleError}=await db.rpc("buyer_wallet_topup_settle_with_receipt",{
              p_topup_id:initial.id,
              p_environment:"live",
              p_event_id:"kobara-status-read:"+String(initial.provider_payment_id)+":"+paymentStatus,
              p_event_type:eventType,
              p_payment_id:String(initial.provider_payment_id),
              p_reference:String(payment?.reference??payment?.kobara_reference??initial.provider_reference??""),
              p_method:String(initial.method),
              p_amount_cents:amountCents,
              p_provider:"kobara",
              p_provider_currency:"HTG",
              p_provider_amount_minor:amountCents,
              p_provider_fee_minor:providerFee,
              p_provider_net_minor:providerNet
            });
            if(settleError){
              console.error("KOBARA_WALLET_TOPUP_STATUS_SETTLEMENT_FAILED",JSON.stringify({topup_id:initial.id,status:paymentStatus}));
            }
          }else if(paymentStatus==="pending"||paymentStatus==="refunded"){
            console.info("KOBARA_WALLET_TOPUP_TIMEOUT_PROVIDER_UNRESOLVED",JSON.stringify({topup_id:initial.id,provider_status:paymentStatus}));
          }else{
            console.warn("KOBARA_WALLET_TOPUP_STATUS_UNKNOWN",JSON.stringify({topup_id:initial.id,provider_status:paymentStatus||null}));
          }
        }else{
          console.warn("KOBARA_WALLET_TOPUP_STATUS_MISMATCH",JSON.stringify({
            topup_id:initial.id,
            has_id:Boolean(payment?.id),
            amount_match:amountCents===Number(initial.charge_amount_cents),
            currency:payment?.currency??null,
            environment:payment?.environment??null,
            metadata_match:String(metadata?.valex_buyer_wallet_topup_id??"")===String(initial.id)
          }));
        }
      }else if(providerRead.state==="not_found"){
        // Direct read returned 404 and the merchant payment list also confirmed
        // that this payment ID is absent. Only then release the duplicate lock.
        // Keep the local reference fields unchanged so a genuinely late signed
        // success webhook can still settle this exact attempt exactly once.
        const {data:closed,error:closeError}=await db.from("buyer_wallet_topups")
          .update({status:"failed"})
          .eq("id",initial.id)
          .eq("user_id",userId)
          .eq("provider","kobara")
          .eq("provider_payment_id",String(initial.provider_payment_id))
          .in("status",["created","pending","review"])
          .is("paid_at",null)
          .is("provider_event_id",null)
          .select("id")
          .maybeSingle();
        if(closeError){
          console.error("KOBARA_WALLET_TOPUP_PROVIDER_404_CLOSE_FAILED",JSON.stringify({topup_id:initial.id}));
        }else if(closed){
          console.warn("KOBARA_WALLET_TOPUP_PROVIDER_PAYMENT_NOT_FOUND_CLOSED",JSON.stringify({topup_id:initial.id}));
        }else{
          console.info("KOBARA_WALLET_TOPUP_PROVIDER_404_CONCURRENT_STATE",JSON.stringify({topup_id:initial.id}));
        }
      }else{
        console.warn("KOBARA_WALLET_TOPUP_STATUS_READ_REJECTED",JSON.stringify({
          topup_id:initial.id,http_status:providerRead.http
        }));
      }
    }catch(error){
      console.warn("KOBARA_WALLET_TOPUP_STATUS_READ_UNAVAILABLE",JSON.stringify({topup_id:initial.id,message:error instanceof Error?error.message:"provider_status_unavailable"}));
    }
  }

  const {data:latest,error:latestError}=await db.from("buyer_wallet_topups")
    .select("id,amount_cents,status,expires_at,created_at,paid_at,provider_event_id,receipt_id,method,provider_payment_id,provider_reference,checkout_url")
    .eq("id",id).eq("user_id",userId).maybeSingle();
  if(latestError||!latest)return out({error:"Impossible de relire le statut de la recharge."},503,req.headers.get("origin"));
  const {data:wallet}=await db.rpc("my_buyer_wallet");
  const stillActive=["created","pending","review"].includes(String(latest.status));
  const timedOutForDisplay=stillActive&&Number.isFinite(createdAt)&&Date.now()-createdAt>=WALLET_TOPUP_TIMEOUT_MS;
  return out({...latest,paid:latest.status==="paid",display_status:timedOutForDisplay?"failed":latest.status,timeout_seconds:180,wallet},200,req.headers.get("origin"));
}

async function adPaymentCreate(req:Request,b:Record<string,unknown>,userId:string) {
  const shopId=String(b.shop_id??"");
  const tier=String(b.tier??"");
  const duration=Number(b.duration_hours);
  const method=String(b.method??"moncash") as Method;
  const title=String(b.title??"").trim();
  const imagePath=String(b.image_path??"").trim();
  const targetUrl=String(b.target_url??"").trim();
  const key=String(b.idempotency_key??"").trim();
  const origin=req.headers.get("origin");
  if(!/^[0-9a-f-]{36}$/i.test(shopId)||!["premium","standard"].includes(tier)||
     ![1,24,168,720,2160].includes(duration)||method!=="moncash"||
     title.length<3||imagePath.length<3||!/^[A-Za-z0-9_-]{12,120}$/.test(key)) {
    return out({error:"Paramètres de publicité ou de paiement invalides."},422,origin);
  }
  const [{data:provider,error:providerError},{data:flag,error:flagError}]=await Promise.all([
    db.from("payment_providers").select("mode,active").eq("code","kobara").maybeSingle(),
    db.from("app_settings").select("value").eq("key","online_pay").maybeSingle()
  ]);
  if(providerError||flagError||provider?.active!==true||provider.mode!=="live"||flag?.value!=="on")
    return out({error:"Le paiement publicitaire VALEX est momentanément indisponible. Aucune opération n'a été lancée."},503,origin);

  const c=await config("live");
  const prepared=await db.rpc("ad_payment_prepare",{
    p_user:userId,p_shop:shopId,p_tier:tier,p_duration_hours:duration,
    p_title:title,p_image_path:imagePath,p_target_url:targetUrl||null,
    p_method:method,p_environment:"live",p_idempotency_key:key
  });
  if(prepared.error||!prepared.data?.attempt_id)
    return out({error:prepared.error?.message||"Impossible de préparer le paiement publicitaire."},422,origin);

  const attemptId=String(prepared.data.attempt_id);
  const {data:attempt,error:attemptError}=await db.from("ad_payment_attempts")
    .select("id,campaign_id,user_id,provider,checkout_method,payment_method,environment,amount_cents,status,idempotency_key,provider_payment_id,provider_reference,checkout_url,expires_at")
    .eq("id",attemptId).eq("user_id",userId).eq("provider","kobara").maybeSingle();
  if(attemptError||!attempt)
    return out({error:"Tentative publicitaire VALEX introuvable."},503,origin);
  if(attempt.checkout_method!=="kobara"||attempt.payment_method!=="moncash"||attempt.environment!=="live")
    return out({error:"Cette tentative ne correspond pas au parcours de paiement VALEX."},409,origin);
  if(attempt.status==="paid")
    return out({status:"paid",campaign_id:attempt.campaign_id,paid:true,reused:true},200,origin);
  if(attempt.status==="pending"&&attempt.provider_payment_id&&attempt.checkout_url)
    return out({status:"pending",campaign_id:attempt.campaign_id,checkout_url:attempt.checkout_url,payment_id:attempt.provider_payment_id,amount_cents:attempt.amount_cents,reused:true},200,origin);
  if(["failed","expired","refunded_to_wallet"].includes(String(attempt.status)))
    return out({status:attempt.status,campaign_id:attempt.campaign_id,error:"Cette tentative publicitaire est terminée. Créez une nouvelle demande si nécessaire."},409,origin);
  if(attempt.status==="review")
    return out({status:"review",campaign_id:attempt.campaign_id,error:"Cette tentative doit être rapprochée avant toute nouvelle création."},409,origin);
  if(Date.parse(String(attempt.expires_at))<=Date.now())
    return out({status:"expired",campaign_id:attempt.campaign_id,error:"La tentative publicitaire a expiré. Créez une nouvelle demande."},410,origin);

  // Kobara génère sa référence de paiement. Ne pas inventer une référence marchande
  // et l'exiger en retour : l'identifiant de tentative VALEX reste la clé d'idempotence.
  const savedReference=String(attempt.provider_reference??"").trim()||null;
  const [{data:profile},{data:authUser}]=await Promise.all([
    db.from("profiles").select("first_name,last_name,phone").eq("id",userId).maybeSingle(),
    db.auth.admin.getUserById(userId)
  ]);
  const phone=String(profile?.phone??"").replace(/[^0-9]/g,"");
  const email=authUser?.user?.email;
  if(phone.length!==8||!email)
    return out({error:"Un email et un numéro haïtien valide doivent être renseignés dans votre profil avant le paiement publicitaire."},422,origin);
  const amount=Number((Number(attempt.amount_cents)/100).toFixed(2));
  if(!Number.isFinite(amount)||amount<=0)
    return out({error:"Montant publicitaire invalide."},422,origin);
  const name=[profile?.first_name,profile?.last_name].filter(Boolean).join(" ").trim()||"Client VALEX";
  let response:Response;
  let raw:any={};
  try{
    response=await fetch(c.base+"/payments",{
      method:"POST",
      headers:{
        Authorization:"Bearer "+c.api,
        "Content-Type":"application/json",
        "Idempotency-Key":"valex-ad-"+attempt.id
      },
      body:JSON.stringify({
        amount,currency:"HTG",provider:"moncash",
        description:"VALEX · publicité boutique",
        customer:{name,email,phone:"509"+phone},
        metadata:{
          valex_ad_payment_attempt_id:attempt.id,
          valex_ad_campaign_id:attempt.campaign_id,
          valex_buyer_id:userId,
          purpose:"advertising"
        },
        success_url:"https://valexboutique.store/",
        cancel_url:"https://valexboutique.store/"
      })
    });
    raw=await response.json().catch(()=>({}));
  }catch(error){
    console.error("KOBARA_AD_CREATE_NETWORK_UNKNOWN",JSON.stringify({attempt_id:attempt.id,message:error instanceof Error?error.message:"network_error"}));
    await db.from("ad_payment_attempts").update({status:"review",updated_at:new Date().toISOString()})
      .eq("id",attempt.id).eq("provider","kobara").eq("status","created");
    return out({status:"review",campaign_id:attempt.campaign_id,error:"La réponse du prestataire de paiement n'a pas pu être confirmée. La tentative est conservée pour rapprochement; ne relancez pas un autre paiement."},503,origin);
  }
  const payment=(raw as any)?.data??(raw as any)?.payment??raw??{};
  const paymentId=String(payment.id??payment.payment_id??"");
  const checkout=paymentRedirectUrl(payment);
  const responseAmount=payment.amount==null?Number(attempt.amount_cents):moneyCents(payment.amount);
  const responseCurrency=String(payment.currency??"HTG").toUpperCase();
  const responseMethod=String(payment.provider??"moncash").toLowerCase();
  const responseReference=String(payment.reference??payment.reference_id??"").trim()||savedReference;
  const invalidResponse=!response.ok||!paymentId||!checkout||
    responseAmount!==Number(attempt.amount_cents)||responseCurrency!=="HTG"||
    !responseMethod.startsWith("moncash")||
    Boolean(savedReference&&responseReference&&savedReference!==responseReference);
  if(invalidResponse){
    console.error("KOBARA_AD_CREATE_INVALID_RESPONSE",JSON.stringify({attempt_id:attempt.id,http_status:response.status,has_payment_id:Boolean(paymentId),has_checkout:Boolean(checkout),amount_match:responseAmount===Number(attempt.amount_cents),currency:responseCurrency,method:responseMethod,reference_present:Boolean(responseReference)}));
    // A provider response may represent a created session even when fields are incomplete.
    // Keep the attempt locked for manual reconciliation; never trigger another create.
    await db.from("ad_payment_attempts").update({
      provider_payment_id:paymentId||null,
      provider_reference:responseReference,
      checkout_url:checkout||null,
      status:"review",
      updated_at:new Date().toISOString()
    }).eq("id",attempt.id).eq("provider","kobara").eq("status","created");
    return out({status:"review",campaign_id:attempt.campaign_id,error:"Le prestataire n'a pas confirmé une session publicitaire conforme. La tentative reste en vérification."},502,origin);
  }
  const {data:saved,error:saveError}=await db.from("ad_payment_attempts").update({
    provider_payment_id:paymentId,
    provider_reference:responseReference,
    checkout_url:checkout,
    status:"pending",
    updated_at:new Date().toISOString()
  }).eq("id",attempt.id).eq("provider","kobara").eq("status","created")
    .select("id,status,provider_payment_id,checkout_url").maybeSingle();
  if(saveError||!saved){
    const {data:current,error:readError}=await db.from("ad_payment_attempts")
      .select("status,provider_payment_id,checkout_url,paid_at").eq("id",attempt.id).maybeSingle();
    if(readError||current?.provider_payment_id!==paymentId||
       !["pending","paid","failed","expired"].includes(String(current?.status)))
      return out({status:"review",campaign_id:attempt.campaign_id,error:"La session de paiement existe mais son suivi n'est pas encore synchronisé. Ne créez pas une nouvelle tentative."},503,origin);
    return out({
      status:current.status,campaign_id:attempt.campaign_id,paid:current.status==="paid",
      checkout_url:current.checkout_url||checkout,payment_id:paymentId,
      amount_cents:attempt.amount_cents,reference:responseReference,
      paid_at:current.paid_at,reused:true
    },200,origin);
  }
  return out({status:"pending",campaign_id:attempt.campaign_id,checkout_url:checkout,payment_id:paymentId,amount_cents:attempt.amount_cents,reference:responseReference,reused:false},200,origin);
}

async function adPaymentStatus(req:Request,b:Record<string,unknown>,userId:string) {
  const key=String(b.idempotency_key??"").trim();
  if(!/^[A-Za-z0-9_-]{12,120}$/.test(key))
    return out({error:"Référence publicitaire invalide."},400,req.headers.get("origin"));
  const {data:attempt,error}=await db.from("ad_payment_attempts")
    .select("id,campaign_id,status,amount_cents,provider_payment_id,provider_reference,checkout_url,paid_at")
    .eq("user_id",userId).eq("provider","kobara").eq("idempotency_key",key).maybeSingle();
  if(error||!attempt)return out({error:"Paiement publicitaire VALEX introuvable."},404,req.headers.get("origin"));
  return out({
    status:attempt.status,
    campaign_id:attempt.campaign_id,
    paid:attempt.status==="paid",
    amount_cents:attempt.amount_cents,
    payment_id:attempt.provider_payment_id,
    reference:attempt.provider_reference,
    checkout_url:attempt.checkout_url,
    paid_at:attempt.paid_at
  },200,req.headers.get("origin"));
}

async function webhook(req:Request) {
  if(req.method!=="POST")return out({error:"Méthode invalide."},405);
  const sig=req.headers.get("Kobara-Signature")??"";
  const envHeader=(req.headers.get("Kobara-Environment")??"").toLowerCase();
  const evHeader=req.headers.get("Kobara-Event")??"";
  const tsHeader=req.headers.get("Kobara-Timestamp")??"";
  const m=sig.match(/^t=(\d+),v1=([a-f0-9]{64})$/i);
  if(!m){console.warn("KOBARA_WEBHOOK_REJECT",JSON.stringify({reason:"signature_header_missing_or_bad_format",has_signature:Boolean(sig),header_length:sig.length,header_prefix:sig.slice(0,2)}));return out({error:"Signature de paiement invalide."},400);}
  const [,ts,signature]=m, seconds=Number(ts);
  if(!Number.isSafeInteger(seconds)||Math.abs(Math.floor(Date.now()/1000)-seconds)>300){console.warn("KOBARA_WEBHOOK_REJECT",JSON.stringify({reason:"timestamp_invalid_or_stale",timestamp_valid:Number.isSafeInteger(seconds),age_seconds:Number.isSafeInteger(seconds)?Math.floor(Date.now()/1000)-seconds:null}));return out({error:"Webhook expiré ou timestamp invalide."},401);}
  const raw=await req.text();
  if(raw.length>262144)return out({error:"Webhook trop volumineux."},413);

  // Verify against both isolated signing secrets. The test secret can authenticate
  // delivery tests, but a test-signed event is NEVER allowed to settle production data.
  const secrets=await vault(["kobara_webhook_secret","kobara_webhook_secret_test"]);
  const liveSecret=String(secrets.kobara_webhook_secret??"");
  const testSecret=String(secrets.kobara_webhook_secret_test??"");
  if(!liveSecret&&!testSecret)return out({error:"Vérification du paiement temporairement indisponible."},503);
  const message=ts+"."+raw;
  const [liveExpected,testExpected]=await Promise.all([
    liveSecret?hmacCandidates(liveSecret,message):Promise.resolve([] as string[]),
    testSecret?hmacCandidates(testSecret,message):Promise.resolve([] as string[])
  ]);
  const liveMatch=Boolean(liveSecret)&&liveExpected.some(expected=>equal(signature.toLowerCase(),expected));
  const testMatch=Boolean(testSecret)&&testExpected.some(expected=>equal(signature.toLowerCase(),expected));
  if(!liveMatch&&!testMatch){console.warn("KOBARA_WEBHOOK_REJECT",JSON.stringify({reason:"hmac_mismatch",live_secret_configured:Boolean(liveSecret),test_secret_configured:Boolean(testSecret),signature_length:signature.length,body_length:raw.length,environment_header:envHeader||null}));return out({error:"Signature de paiement invalide."},401);}

  let event:any;try{event=JSON.parse(raw);}catch{return out({error:"JSON invalide."},400);}
  const eventType=String(event?.event_type??"");
  const data=event?.data??{};
  if(!eventType)return out({error:"Type d'événement absent."},400);
  if(tsHeader&&tsHeader!==ts)return out({error:"Timestamp incohérent."},401);
  if(evHeader&&evHeader!==eventType)return out({error:"Type d'événement incohérent."},401);

  if(testMatch) {
    if(envHeader&&envHeader!=="test"){console.warn("KOBARA_WEBHOOK_REJECT",JSON.stringify({reason:"test_signature_environment_mismatch",environment_header:envHeader}));return out({error:"Environnement incohérent avec la signature Test."},401);}
    if((event.environment&&String(event.environment).toLowerCase()!=="test")||
       (data.environment&&String(data.environment).toLowerCase()!=="test")){console.warn("KOBARA_WEBHOOK_REJECT",JSON.stringify({reason:"test_payload_environment_mismatch",event_environment:event.environment??null,data_environment:data.environment??null}));return out({error:"Environnement incohérent avec la signature Test."},401);}
    console.info("KOBARA_TEST_WEBHOOK_VERIFIED_IGNORED",JSON.stringify({event_type:eventType}));
    return out({received:true,ignored:true,environment:"test"},200);
  }

  // Live signature only from here onward. Test signatures can never reach settlement.
  const env:Env="live";
  if((envHeader&&envHeader!=="live")||
     (event.environment&&String(event.environment).toLowerCase()!=="live")||
     (data.environment&&String(data.environment).toLowerCase()!=="live")){console.warn("KOBARA_WEBHOOK_REJECT",JSON.stringify({reason:"live_payload_environment_mismatch",environment_header:envHeader||null,event_environment:event.environment??null,data_environment:data.environment??null}));return out({error:"Environnement incohérent avec la signature Live."},401);}
  if(!["payment.succeeded","payment.failed","payment.expired"].includes(eventType))
    return out({received:true,ignored:true},200);
  const paymentId=String(data.id??data.payment_id??"");
  if(!paymentId)return out({error:"Identifiant de paiement absent."},400);
  const walletTopupId=String(data?.metadata?.valex_buyer_wallet_topup_id??"");
  if(/^[0-9a-f-]{36}$/i.test(walletTopupId)) {
    const {data:t,error:te}=await db.from("buyer_wallet_topups")
      .select("id,user_id,environment,method,amount_cents,charge_amount_cents,status,provider_payment_id,provider_reference")
      .eq("id",walletTopupId).maybeSingle();
    if(te||!t)return out({error:"Recharge acheteur correspondante introuvable."},404);
    if(t.environment!==env||(t.provider_payment_id&&t.provider_payment_id!==paymentId))
      return out({error:"Le paiement ne correspond pas à la recharge."},409);

    const rawProvider=String(data.provider??t.method).toLowerCase();
    if(t.method==="card"){
      if(rawProvider!=="card")
        return out({error:"Le moyen de paiement carte ne correspond pas à la recharge."},409);
      const quote=data?.metadata?.original_quote;
      const quoteCurrency=String(quote?.currency??"").toUpperCase();
      const originalQuoteCents=quoteCurrency==="HTG"?moneyCents(quote?.amount):null;
      const currency=String(data.currency??"").toUpperCase();
      const amountMinor=eventType==="payment.succeeded"?moneyCents(data.amount):Number(t.charge_amount_cents);
      const feeMinor=eventType==="payment.succeeded"?moneyCents(data.fee_amount):0;
      const netMinor=eventType==="payment.succeeded"?moneyCents(data.net_amount):amountMinor;
      const rateObject=data.exchange_rate??data?.metadata?.exchange_rate??null;
      const rateCurrency=String(rateObject?.processing_currency??currency).toUpperCase();
      const rateOriginalCurrency=String(rateObject?.original_currency??quoteCurrency).toUpperCase();
      const rate=rateObject&&Number.isFinite(Number(rateObject.htg_per_usd))
        ?Number(rateObject.htg_per_usd):null;
      if(eventType==="payment.succeeded"&&(
        quoteCurrency!=="HTG"||originalQuoteCents!==Number(t.charge_amount_cents)||
        !["HTG","USD"].includes(currency)||rateCurrency!==currency||
        rateOriginalCurrency!=="HTG"
      ))return out({error:"Le devis HTG initial ou la devise du règlement carte ne correspond pas à la recharge."},409);
      const {data:settlement,error:se}=await db.rpc("buyer_wallet_topup_settle_card",{
        p_topup_id:t.id,p_environment:env,p_event_id:paymentId,p_event_type:eventType,
        p_payment_id:paymentId,p_reference:data.reference?String(data.reference):null,
        p_currency:currency||"HTG",p_amount_minor:amountMinor,
        p_fee_minor:feeMinor,p_net_minor:netMinor,
        p_original_quote_cents:originalQuoteCents,
        p_exchange_rate_htg_per_usd:rate
      });
      if(se)return out({error:"Webhook carte vérifié, mais la recharge reste en attente de réconciliation."},500);
      return out({received:true,settlement},200);
    }

    const method:Method|null=rawProvider.startsWith("moncash")?"moncash":
      rawProvider.startsWith("natcash")?"natcash":null;
    if(!method||method!==t.method)
      return out({error:"Moyen de paiement non concordant."},409);
    if(String(data.currency??"HTG").toUpperCase()!=="HTG")
      return out({error:"Un paiement local MonCash/NatCash doit être réglé en HTG."},409);
    const amount=eventType==="payment.succeeded"?moneyCents(data.amount):Number(t.charge_amount_cents);
    if(amount===null||amount!==Number(t.charge_amount_cents))
      return out({error:"Le montant confirmé ne correspond pas au total de la recharge."},409);
    const fee=eventType==="payment.succeeded"?moneyCents(data.fee_amount):0;
    const net=eventType==="payment.succeeded"?moneyCents(data.net_amount):amount;
    const feeValue=fee??(net!==null?amount-net:0);
    const netValue=net??(feeValue!==null?amount-feeValue:null);
    if(feeValue<0||feeValue>amount||netValue===null||feeValue+netValue!==amount)
      return out({error:"Les frais et le montant net de la recharge sont incohérents."},409);
    const {data:settlement,error:se}=await db.rpc("buyer_wallet_topup_settle_with_receipt",{
      p_topup_id:t.id,p_environment:env,p_event_id:paymentId,p_event_type:eventType,
      p_payment_id:paymentId,p_reference:data.reference?String(data.reference):null,
      p_method:method,p_amount_cents:amount,p_provider:"kobara",
      p_provider_currency:"HTG",p_provider_amount_minor:amount,
      p_provider_fee_minor:feeValue,p_provider_net_minor:netValue,
      p_exchange_rate_htg_per_usd:null
    });
    if(se)return out({error:"Webhook vérifié, mais recharge en attente de réconciliation."},500);
    return out({received:true,settlement},200);
  }
  const adAttemptId=String(data?.metadata?.valex_ad_payment_attempt_id??"");
  if(/^[0-9a-f-]{36}$/i.test(adAttemptId)){
    const {data:attempt,error:attemptError}=await db.from("ad_payment_attempts")
      .select("id,campaign_id,environment,payment_method,amount_cents,status,provider_payment_id,provider_reference")
      .eq("id",adAttemptId).eq("provider","kobara").maybeSingle();
    if(attemptError||!attempt)return out({error:"Tentative publicitaire VALEX introuvable."},404);
    if(attempt.environment!==env||(attempt.provider_payment_id&&attempt.provider_payment_id!==paymentId))
      return out({error:"Le paiement ne correspond pas à la campagne VALEX."},409);
    const rawMethod=String(data.provider??attempt.payment_method??"moncash").toLowerCase();
    if(attempt.payment_method!=="moncash"||!rawMethod.startsWith("moncash"))
      return out({error:"Le moyen de paiement publicitaire ne correspond pas à MonCash."},409);
    const eventReference=String(data.reference??data.reference_id??"").trim();
    const savedReference=String(attempt.provider_reference??"").trim();
    if(savedReference&&eventReference&&eventReference!==savedReference)
      return out({error:"La référence de paiement ne correspond pas à la campagne."},409);
    const reference=eventReference||savedReference||paymentId;
    if(String(data.currency??"HTG").toUpperCase()!=="HTG")
      return out({error:"La devise du paiement publicitaire ne correspond pas à HTG."},409);
    const amount=eventType==="payment.succeeded"?moneyCents(data.amount):Number(attempt.amount_cents);
    if(amount===null||amount!==Number(attempt.amount_cents))
      return out({error:"Le montant confirmé ne correspond pas au prix de la campagne."},409);
    const fee=eventType==="payment.succeeded"?moneyCents(data.fee_amount):0;
    const net=eventType==="payment.succeeded"?moneyCents(data.net_amount):Number(attempt.amount_cents);
    const feeValue=fee??(net!==null?amount-net:0);
    if(feeValue<0||feeValue>amount||(net!==null&&feeValue+net!==amount))
      return out({error:"Les frais et le montant net du paiement publicitaire sont incohérents."},409);
    const eventId=String(event.event_id??event.id??paymentId);
    const {data:settlement,error:settlementError}=await db.rpc("ad_payment_settle",{
      p_attempt_id:attempt.id,
      p_environment:env,
      p_event_id:eventId,
      p_event_type:eventType,
      p_payment_id:paymentId,
      p_reference:reference,
      p_method:"moncash",
      p_amount_cents:amount,
      p_fee_cents:feeValue
    });
    if(settlementError)return out({error:"Le paiement publicitaire signé est en attente de réconciliation."},500);
    return out({received:true,settlement},200);
  }

  const metadataId=String(data?.metadata?.valex_checkout_group_id??"");
  let q=db.from("checkout_groups").select("id,environment,method,currency,amount_cents,provider_payment_id");
  q=/^[0-9a-f-]{36}$/i.test(metadataId)?q.eq("id",metadataId):q.eq("provider_payment_id",paymentId);
  const {data:g,error:ge}=await q.maybeSingle();
  if(ge||!g)return out({error:"Groupe VAlex correspondant introuvable."},404);
  if(g.environment!==env||(g.provider_payment_id&&g.provider_payment_id!==paymentId))
    return out({error:"Le paiement ne correspond pas au groupe VAlex."},409);
  const rawProvider=String(data.provider??g.method);
  const method:Method|null=rawProvider.startsWith("moncash")?"moncash":rawProvider.startsWith("natcash")?"natcash":null;
  if(!method||method!==g.method)return out({error:"Le moyen de paiement confirmé diffère du moyen choisi."},409);
  const amount=eventType==="payment.succeeded"?moneyCents(data.amount):Number(g.amount_cents);
  const fee=eventType==="payment.succeeded"?moneyCents(data.fee_amount):0;
  const net=eventType==="payment.succeeded"?moneyCents(data.net_amount):Number(g.amount_cents);
  if(amount===null||amount!==Number(g.amount_cents))return out({error:"Le montant confirmé ne correspond pas au total VAlex."},409);
  const feeValue=fee??(net!==null?amount-net:null);
  const netValue=net??(feeValue!==null?amount-feeValue:null);
  if(feeValue===null||netValue===null||feeValue<0||netValue<0||feeValue+netValue!==amount)
    return out({error:"Les frais et le montant net du webhook sont incohérents."},409);
  const {data:settlement,error:se}=await db.rpc("checkout_group_settle_with_receipt",{
    p_checkout_group_id:g.id,p_environment:env,p_event_id:paymentId,p_event_type:eventType,
    p_payment_id:paymentId,p_provider_reference:data.reference?String(data.reference):null,
    p_method:method,p_currency:String(data.currency??"HTG"),
    p_amount_cents:amount,p_fee_cents:feeValue,p_net_cents:netValue,
  });
  if(se)return out({error:"Le règlement signé est en attente de réconciliation côté VAlex."},500);
  return out({received:true,settlement},200);
}



Deno.serve(async(req:Request)=>{
  const origin=req.headers.get("origin");
  if(req.method==="OPTIONS")return origin&&ORIGINS.has(origin)?out({},204,origin):new Response(null,{status:403});
  try{
    const url=new URL(req.url);
    if(url.searchParams.get("hook")==="1")return await webhook(req);
    if(req.method!=="POST")return out({error:"Méthode invalide."},405,origin);
    if(origin&&!ORIGINS.has(origin))return out({error:"Origine non autorisée."},403);
    const u=await userFrom(req);
    if(!u)return out({error:"Connectez-vous pour continuer."},401,origin);
    let b:Record<string,unknown>;try{b=await req.json();}catch{return out({error:"Requête JSON invalide."},400,origin);}
    if(b.action==="create")return await create(req,b,u.id);
    if(b.action==="status")return await status(req,b,u.id);
    if(b.action==="ad_payment_create")return await adPaymentCreate(req,b,u.id);
    if(b.action==="ad_payment_status")return await adPaymentStatus(req,b,u.id);
    if(b.action==="buyer_wallet_topup_create"||b.action==="buyer_wallet_withdraw_create"){
      const {data:legacyProvider,error:legacyProviderError}=await db.from("payment_providers")
        .select("active").eq("code","kobara").maybeSingle();
      if(legacyProviderError||legacyProvider?.active!==true){
        return out({error:"Ce moyen de paiement est momentanément indisponible pour les nouvelles opérations. Utilisez le moyen proposé dans VALEX."},410,origin);
      }
    }
    if(b.action==="buyer_wallet_topup_create")return await walletTopupCreate(req,b,u.id);
    if(b.action==="buyer_wallet_topup_status")return await walletTopupStatus(req,b,u.id);
    if(b.action==="buyer_wallet_withdraw_create")return await walletWithdrawCreate(req,b,u.id);
    return out({error:"Action inconnue."},400,origin);
  }catch(e){
    const message=e instanceof Error?e.message:"Erreur serveur.";
    return out({error:message},503,origin);
  }
});