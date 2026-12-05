(()=>{
if(window.__VALEX_ENHANCEMENTS_INITIALIZED__)return;
window.__VALEX_ENHANCEMENTS_INITIALIZED__=true;
const SB="https://amigpgmtbyfobbcjlave.supabase.co";
const KEY="sb_publishable_OVLKYU3-9c-t_3UwY92UzQ_kxd1Z63Q";
const STORE_KEY="sb-amigpgmtbyfobbcjlave-auth-token";
const root=()=>document.getElementById("view")||document.querySelector("main");
const esc=x=>String(x==null?"":x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const session=()=>{try{const s=JSON.parse(localStorage.getItem(STORE_KEY)||"null");return s&&s.access_token&&s.user?s:null;}catch(_){return null;}};
const user=()=>{const s=session();return s?s.user:null;};
const hashPath=()=>((location.hash||"#/").replace(/^#\/?/,"").split("?")[0]).toLowerCase();
const authHeaders=()=>{const s=session();if(!s)throw new Error("Connectez-vous pour continuer.");return {apikey:KEY,authorization:"Bearer "+s.access_token};};
async function api(path,method,body,prefer){
 const headers=authHeaders();headers.accept="application/json";
 if(body!==undefined)headers["content-type"]="application/json";
 if(prefer)headers.prefer=prefer;
 const res=await fetch(SB+path,{method:method||"GET",headers,body:body===undefined?undefined:JSON.stringify(body)});
 const txt=await res.text();let data=null;try{data=txt?JSON.parse(txt):null;}catch(_){data=txt;}
 if(!res.ok){const msg=data&&(data.message||data.error||data.details||data.hint);throw new Error(msg||("Erreur serveur "+res.status));}
 return data;
}
const rest=(table,query)=>api("/rest/v1/"+table+"?"+query);
const rpc=(name,params)=>api("/rest/v1/rpc/"+name,"POST",params||{});
const money=n=>Math.round(Number(n||0)).toLocaleString("fr-FR")+" GDS";
function addStyles(){
 if(document.getElementById("va-enhancement-css"))return;
 const css=[
 ".va-page{max-width:1000px;margin:0 auto;padding:16px 14px calc(110px + env(safe-area-inset-bottom,0px));color:var(--ink,#171717);font-family:inherit}",
 ".va-head{display:flex;align-items:center;gap:12px;margin:4px 0 18px}.va-head a{color:inherit;text-decoration:none;font-weight:700}.va-head h1{font-family:var(--ff-d,inherit);font-size:24px;font-weight:800;letter-spacing:-.03em;line-height:1.2;margin:0}.va-sub{color:#687385;font-size:14px;line-height:1.55;margin:6px 0 0}",
 ".va-card{background:var(--card,#fff);border:1px solid var(--line,#E8E8E8);border-radius:var(--r-m,12px);padding:16px;margin:12px 0;box-shadow:none}",
 ".va-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.va-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.va-muted{color:#687385;font-size:13px;line-height:1.5}.va-label{display:block;font-weight:700;font-size:13px;margin:12px 0 6px}",
 ".va-input,.va-page select,.va-page textarea{box-sizing:border-box;width:100%;padding:10px 12px;border:1px solid var(--line,#E8E8E8);border-radius:var(--r-s,8px);background:var(--sunk,#F6F6F6);color:var(--ink,#111);font:inherit;font-size:15px;min-height:44px}.va-page textarea{min-height:90px;resize:vertical}",
 ".va-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid #111111;border-radius:var(--r-s,8px);padding:10px 17px;background:#111111;color:#fff!important;font-size:14.5px;font-weight:600;text-decoration:none;cursor:pointer;min-height:44px}.va-btn.secondary{background:var(--card,#fff);border-color:var(--line,#E8E8E8);color:#111111!important}.va-btn.orange{background:#FF6A00;border-color:#FF6A00;color:#fff!important}.va-btn:disabled{opacity:.45;cursor:not-allowed}",
 ".va-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.va-tab{display:inline-flex;align-items:center;border:1px solid #d9dee5;border-radius:999px;padding:8px 14px;background:#fff;color:#111111;text-decoration:none;font-weight:700}.va-tab[aria-pressed=true]{background:#111111;color:#fff;border-color:#111111}",
 ".va-notice{border:1px solid #f0d39a;background:#fff8e9;color:#715019;padding:12px;border-radius:12px;font-size:14px;line-height:1.5;margin:12px 0}.va-error{border-color:#f0bdbd;background:#fff1f1;color:#992626}.va-ok{border-color:#bcdcc5;background:#f0faf3;color:#215f36}",
 ".va-plan-price{font-size:24px;font-weight:800;color:#111111;margin:8px 0}.va-plan h2{font-size:18px;margin:0 0 6px}.va-plan ul{margin:10px 0;padding-left:19px;line-height:1.7;font-size:14px}.va-badge{display:inline-block;border-radius:999px;background:#edf1f6;color:#2e3e51;padding:4px 9px;font-size:12px;font-weight:700}",
 ".va-paylogo{width:56px;height:56px;object-fit:contain;border-radius:12px;background:#fff;border:1px solid #eee;padding:3px}.va-paychoice{display:flex;align-items:center;gap:10px;border:1px solid #e1e5eb;border-radius:12px;padding:10px;cursor:pointer}.va-paychoice:has(input:checked){border-color:#111111;box-shadow:0 0 0 1px #111111}.va-paychoice input{accent-color:#111111}",
 ".va-order{border:1px solid #e1e5eb;border-radius:14px;padding:14px;margin:10px 0}.va-order h3{margin:0 0 6px;font-size:16px}.va-order-line{display:flex;justify-content:space-between;gap:12px;font-size:14px;padding:5px 0}",
 ".va-chat-layout{display:grid;grid-template-columns:minmax(0,245px) minmax(0,1fr);gap:12px;min-height:65vh}.va-chat-side{background:#f5f6f8;border-radius:14px;padding:10px;overflow:auto;max-height:72vh}.va-chat-list button{display:block;width:100%;text-align:left;border:0;background:transparent;border-radius:9px;padding:10px;margin:2px 0;color:#182538}.va-chat-list button[aria-current=true]{background:#dfe7f2}.va-chat-main{display:flex;flex-direction:column;min-width:0}.va-chat-messages{flex:1;min-height:320px;max-height:60vh;overflow:auto;padding:8px}.va-message{max-width:90%;padding:11px 13px;border-radius:14px;margin:8px 0;white-space:pre-wrap;line-height:1.5;font-size:14px}.va-message.user{margin-left:auto;background:#111111;color:#fff}.va-message.assistant{background:#f0f2f5;color:#18212f}.va-chat-compose{display:flex;gap:8px;padding-top:10px}.va-chat-compose textarea{flex:1;min-height:54px;max-height:120px}.va-photo-preview{display:block;max-width:100%;max-height:430px;object-fit:contain;margin:12px auto;border-radius:12px;background:#f2f2f2}.va-photo-tools{display:flex;gap:8px;flex-wrap:wrap}.va-photo-tools button[aria-pressed=true]{background:#111111;color:#fff}.va-pill{font-size:12px;border:1px solid #dfe3e8;padding:6px 9px;border-radius:999px;background:#f7f8fa;color:#364353}",
 ".va-install-top{position:fixed;top:calc(env(safe-area-inset-top) + 60px);left:12px;right:12px;z-index:9000;display:flex;align-items:center;gap:10px;background:#fff;color:#142a49;border:1px solid #dfe4eb;border-radius:14px;padding:10px 12px;box-shadow:0 8px 24px rgba(0,0,0,.16)}.va-install-top strong{font-size:14px}.va-install-top small{display:block;color:#617084;font-size:12px}.va-install-top .va-btn{margin-left:auto;white-space:nowrap}.va-install-close{border:0;background:transparent;font-size:20px;color:#5b6572}",
 ".toast,.toast-wrap,.toastify,.snackbar,.snack-bar,.toast-notification{top:calc(env(safe-area-inset-top) + 12px)!important;bottom:auto!important;position:fixed!important;left:50%!important;right:auto!important;transform:translateX(-50%)!important;z-index:10000!important;max-width:min(92vw,460px)!important;border-radius:13px!important;box-shadow:0 8px 25px rgba(0,0,0,.17)!important}",
 "html[data-va-theme=dark] .va-card{background:#1d1d1d;color:#f6f6f6;border-color:#393939}html[data-va-theme=dark] .va-page{color:#f6f6f6}html[data-va-theme=dark] .va-input,html[data-va-theme=dark] .va-page select,html[data-va-theme=dark] .va-page textarea{background:#252525;color:#fff;border-color:#494949}html[data-va-theme=dark] .va-chat-side{background:#262626}html[data-va-theme=dark] .va-chat-list button{color:#f0f0f0}html[data-va-theme=dark] .va-chat-list button[aria-current=true]{background:#414d5b}html[data-va-theme=dark] .va-message.assistant{background:#2e2e2e;color:#f5f5f5}html[data-va-theme=dark] .va-tab{background:#252525;color:#fff;border-color:#555}html[data-va-theme=dark] .va-tab[aria-pressed=true]{background:#fff;color:#111}",
 "@media(max-width:680px){.va-chat-layout{grid-template-columns:1fr}.va-chat-side{max-height:190px}.va-chat-messages{max-height:48vh}.va-head h1{font-size:22px}.va-page{padding-left:12px;padding-right:12px}}"
 ].join("\n");
 const st=document.createElement("style");st.id="va-enhancement-css";st.textContent=css;document.head.appendChild(st);
}
function shell(title,sub,content){
 return '<section class="va-page" data-va-page="'+esc(hashPath())+'"><header class="va-head"><a href="#/" aria-label="Retour à l’accueil">←</a><div><h1>'+esc(title)+'</h1><p class="va-sub">'+esc(sub||"")+'</p></div></header>'+content+'</section>';
}
function needLogin(title){return shell(title,"Connectez-vous pour accéder à cet espace.",'<div class="va-card"><a class="va-btn" href="#/compte">Ouvrir mon compte</a></div>');}
function showMessage(id,text,bad){const e=document.getElementById(id);if(!e)return;e.hidden=false;e.className="va-notice "+(bad?"va-error":"va-ok");e.textContent=text;}
async function renderSettings(){
 const pref=localStorage.getItem("va_theme_preference")||"light";
 const html='<div class="va-card"><h2>Apparence</h2><p class="va-muted">Choisissez l’affichage de VAlex. Le mode automatique suit le thème de votre téléphone.</p><div class="va-tabs" role="group" aria-label="Thème">'+
 '<button class="va-tab" data-va-theme="light" aria-pressed="'+(pref==="light")+'">Clair</button>'+
 '<button class="va-tab" data-va-theme="dark" aria-pressed="'+(pref==="dark")+'">Sombre</button>'+
 '<button class="va-tab" data-va-theme="system" aria-pressed="'+(pref==="system")+'">Automatique</button></div><p class="va-muted">Le thème clair est utilisé par défaut.</p></div>'+
 '<div class="va-card"><h2>Installation</h2><p class="va-muted">Ajoutez VAlex à l’écran d’accueil pour y accéder comme à une application.</p><button class="va-btn secondary" data-va-action="install-help">Comment installer VAlex</button><div id="va-install-help" hidden class="va-notice">Sur Android : ouvrez le menu ⋮ du navigateur puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».</div></div>'+
 '';
 root().innerHTML=shell("Paramètres","Personnalisez l’affichage et retrouvez les fonctions principales.",html);
 root().querySelectorAll("[data-va-theme]").forEach(b=>b.addEventListener("click",()=>{if(window.__vaSetTheme)window.__vaSetTheme(b.dataset.vaTheme);else{localStorage.setItem("va_theme_preference",b.dataset.vaTheme);window.dispatchEvent(new Event("va-theme-change"));}root().querySelectorAll("[data-va-theme]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));}));
 root().querySelector('[data-va-action="install-help"]').addEventListener("click",()=>{const e=document.getElementById("va-install-help");e.hidden=!e.hidden;});
}
async function getMyShop(){
 const u=user();if(!u)return null;
 const rows=await rest("shops","select=id,name,slug,status,phone,department,city&owner_id=eq."+encodeURIComponent(u.id)+"&limit=1");
 return rows&&rows[0]||null;
}
const PLAN_FALLBACK=[
 {code:"buyer_personal",side:"buyer",shared:false,price_gds:1500,days:30,base_capacity:1,max_capacity:1,inc_chat:500,inc_photo:0,quota_visual:60,quota_voice_min:30,active:true},
 {code:"buyer_shared",side:"buyer",shared:true,price_gds:2000,days:30,base_capacity:3,max_capacity:50,inc_chat:900,inc_photo:0,quota_visual:60,quota_voice_min:0,active:true},
 {code:"seller_personal",side:"seller",shared:false,price_gds:2500,days:30,base_capacity:1,max_capacity:1,inc_chat:300,inc_photo:150,quota_visual:0,quota_voice_min:60,active:true},
 {code:"seller_shared",side:"seller",shared:true,price_gds:3500,days:30,base_capacity:5,max_capacity:50,inc_chat:750,inc_photo:150,quota_visual:0,quota_voice_min:0,active:true}
];
const PAY_LOGOS={
 moncash:"https://play-lh.googleusercontent.com/gh5vciO93wEDR2OvjkZk62Pdbn9PODYI7QXRSLl6MBIo8qE898cj8hcmmDqgbTOMGMselKMkeF1KZvHoGZ48bQ=s512-rw",
 natcash:"https://play-lh.googleusercontent.com/dDKEO1wpBnkV8LEyy8Btu6n7SKtDE6EeWSfP83ZXJfIkuIcwQfc-o0Wp-JLiHlbwjGfNw5bPjj4j6lorY9t_nQ=s512-rw"
};
async function getProDestinations(){
 try{const rows=await rest("app_settings","select=key,value&key=in.(pro_moncash_number,pro_natcash_number)");const o={};(rows||[]).forEach(x=>o[x.key]=String(x.value||"").trim());return o;}
 catch(_){return {};}
}
function planBenefits(p){
 const items=[];items.push((p.inc_chat||0)+" crédits de conversation IA / 30 jours");
 if(p.inc_photo)items.push(p.inc_photo+" crédits de traitement photo");
 if(p.quota_visual)items.push(p.quota_visual+" recherches visuelles");
 if(p.quota_voice_min)items.push(p.quota_voice_min+" minutes vocales");
 if(p.shared)items.push("Partage possible · "+p.base_capacity+" places incluses");
 else items.push("Abonnement personnel · 1 compte");
 return items;
}
async function renderPro(side){
 const u=user();if(!u){root().innerHTML=needLogin("VAlex Pro");return;}
 let plans=PLAN_FALLBACK;
 try{const p=await rest("pro_plans","select=code,side,shared,price_gds,days,base_capacity,max_capacity,inc_chat,inc_photo,quota_visual,quota_voice_min,active&active=eq.true");if(p&&p.length)plans=p;}catch(_){}
 plans=plans.filter(p=>p.side===side).sort((a,b)=>Number(a.shared)-Number(b.shared));
 const shop=side==="seller"?await getMyShop():null;
 const destinations=await getProDestinations();
 const requests=await rest("pro_plan_requests","select=id,plan_code,amount_cents,pay_method,pay_ref,status,created_at&user_id=eq."+encodeURIComponent(u.id)+"&order=created_at.desc&limit=10").catch(()=>[]);
 const cards=plans.map(p=>{
  const b=planBenefits(p).map(x=>"<li>"+esc(x)+"</li>").join("");
  return '<article class="va-card va-plan"><span class="va-badge">'+(p.shared?"FORMULE PARTAGÉE":"FORMULE PERSONNELLE")+'</span><h2>'+(p.shared?"Pro partagé":"Pro personnel")+'</h2><div class="va-plan-price">'+money(p.price_gds)+'</div><p class="va-muted">'+(p.days||30)+' jours'+(p.shared?" · "+p.base_capacity+" membres de départ":" · 1 compte")+'</p><ul>'+b+'</ul><button class="va-btn" data-va-plan="'+esc(p.code)+'" '+(side==="seller"&&!shop?"disabled":"")+'>'+(p.shared?"Choisir le plan partagé":"Choisir le plan personnel")+'</button></article>';
 }).join("");
 const destinationReady=Boolean(destinations.pro_moncash_number||destinations.pro_natcash_number);
 const paymentOptions=(destinations.pro_moncash_number?'<option value="moncash">MonCash</option>':'')+(destinations.pro_natcash_number?'<option value="natcash">NatCash</option>':'');
 const pending=(requests||[]).map(r=>'<div class="va-order"><strong>'+esc(r.plan_code)+'</strong><div class="va-muted">'+money(Number(r.amount_cents)/100)+' · '+esc(r.pay_method.toUpperCase())+' · '+esc(r.status)+'</div><div class="va-muted">Réf. '+esc(r.pay_ref)+' · '+new Date(r.created_at).toLocaleDateString("fr-HT")+'</div></div>').join("")||'<p class="va-muted">Aucune demande pour le moment.</p>';
 const body=(side==="seller"&&!shop?'<div class="va-notice">Créez d’abord votre boutique pour souscrire à une formule Pro vendeur. <a href="#/devenir-vendeur">Ouvrir ma boutique</a></div>':'')+
 '<div class="va-tabs"><a class="va-tab" href="#/va-pro-acheteur" aria-pressed="'+(side==="buyer")+'">Pro acheteur</a><a class="va-tab" href="#/va-pro-vendeur" aria-pressed="'+(side==="seller")+'">Pro vendeur</a></div>'+
 '<p class="va-muted">Les abonnements Pro sont séparés des commandes de produits et ne sont jamais ajoutés au panier d’articles.</p>'+
 '<div class="va-grid">'+cards+'</div>'+
 '<div class="va-card"><h2>Demande d’abonnement</h2><p class="va-muted">Choisissez le moyen de paiement en vous repérant à son logo. La preuve de transfert est contrôlée par VAlex avant activation.</p>'+
 '<div class="va-row"><div class="va-paychoice"><img class="va-paylogo" src="'+PAY_LOGOS.moncash+'" alt="Logo officiel MonCash" loading="lazy"><strong>MonCash</strong></div><div class="va-paychoice"><img class="va-paylogo" src="'+PAY_LOGOS.natcash+'" alt="Logo officiel NatCash" loading="lazy"><strong>NatCash</strong></div></div>'+
 (destinationReady?'<form id="va-pro-pay-form"><label class="va-label">Formule</label><select class="va-input" id="va-pro-code">'+plans.map(p=>'<option value="'+esc(p.code)+'">'+esc(p.shared?"Partagé":"Personnel")+' · '+money(p.price_gds)+'</option>').join("")+'</select><label class="va-label">Moyen de paiement</label><select class="va-input" id="va-pro-method">'+paymentOptions+'</select><p class="va-muted">Numéro MonCash : '+esc(destinations.pro_moncash_number||"non configuré")+' · NatCash : '+esc(destinations.pro_natcash_number||"non configuré")+'</p><label class="va-label">Référence de transaction</label><input class="va-input" id="va-pro-ref" minlength="4" maxlength="40" required placeholder="Référence de transaction"><button class="va-btn orange" type="submit">Envoyer ma demande Pro</button></form>':'<div class="va-notice va-error">Le numéro officiel de réception VAlex n’est pas encore configuré. N’envoyez aucun argent à un numéro non confirmé. Les formules sont visibles, mais la demande de transfert restera bloquée jusque-là.</div>')+
 '<div id="va-pro-msg" class="va-notice" hidden></div></div><div class="va-card"><h2>Mes demandes Pro</h2>'+pending+'</div>';
 root().innerHTML=shell(side==="buyer"?"VAlex Pro · Acheteur":"VAlex Pro · Vendeur",side==="buyer"?"Avantages IA pour votre compte acheteur.":"Avantages IA et outils photo pour votre boutique.",body);

 const methodSelect=document.getElementById("va-pro-method");
 if(methodSelect){
  const methodLabel=methodSelect.previousElementSibling;
  if(methodLabel&&methodLabel.tagName==="LABEL")methodLabel.style.display="none";
  methodSelect.style.display="none";
  methodSelect.setAttribute("aria-hidden","true");
  const oldNumbers=methodSelect.nextElementSibling;
  if(oldNumbers&&oldNumbers.tagName==="P")oldNumbers.style.display="none";
  const choices=(destinations.pro_moncash_number?'<button type="button" class="va-paymethod-button" data-va-pro-method="moncash" aria-label="Choisir MonCash" aria-pressed="'+(methodSelect.value==="moncash")+'"><img src="'+PAY_LOGOS.moncash+'" alt="" loading="lazy"></button>':'')+(destinations.pro_natcash_number?'<button type="button" class="va-paymethod-button" data-va-pro-method="natcash" aria-label="Choisir NatCash" aria-pressed="'+(methodSelect.value==="natcash")+'"><img src="'+PAY_LOGOS.natcash+'" alt="" loading="lazy"></button>':'');
  const destinationsHtml=(destinations.pro_moncash_number?'<div class="va-paydestination"><img src="'+PAY_LOGOS.moncash+'" alt="" loading="lazy"><span>'+esc(destinations.pro_moncash_number)+'</span></div>':'')+(destinations.pro_natcash_number?'<div class="va-paydestination"><img src="'+PAY_LOGOS.natcash+'" alt="" loading="lazy"><span>'+esc(destinations.pro_natcash_number)+'</span></div>':'');
  const paymentUi='<div class="va-paymethod-buttons" role="group" aria-label="Choisir un moyen de paiement">'+choices+'</div><div class="va-paydestinations" aria-label="Numéros de réception">'+destinationsHtml+'</div>';
  (oldNumbers||methodSelect).insertAdjacentHTML("afterend",paymentUi);
  root().querySelectorAll("[data-va-pro-method]").forEach(b=>b.addEventListener("click",()=>{methodSelect.value=b.dataset.vaProMethod;root().querySelectorAll("[data-va-pro-method]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));}));
 }

 root().querySelectorAll("[data-va-plan]").forEach(b=>b.addEventListener("click",()=>{const sel=document.getElementById("va-pro-code");if(sel)sel.value=b.dataset.vaPlan;const f=document.getElementById("va-pro-pay-form");if(f)f.scrollIntoView({behavior:"smooth",block:"center"});else showMessage("va-pro-msg","Le numéro de réception officiel n’est pas configuré. Aucun transfert ne doit être envoyé.",true);}));
 const form=document.getElementById("va-pro-pay-form");
 if(form)form.addEventListener("submit",async ev=>{ev.preventDefault();const b=form.querySelector("button");b.disabled=true;try{
  const code=document.getElementById("va-pro-code").value;
  await api("/rest/v1/pro_plan_requests","POST",{plan_code:code,shop_id:side==="seller"&&shop?shop.id:null,pay_method:document.getElementById("va-pro-method").value,pay_ref:document.getElementById("va-pro-ref").value.trim()},"return=minimal");
  showMessage("va-pro-msg","Demande envoyée. L’activation intervient après vérification du transfert par VAlex.",false);b.textContent="Demande envoyée";
 }catch(e){showMessage("va-pro-msg",e.message,true);b.disabled=false;}});
}
async function renderOrders(){
 const u=user();if(!u){root().innerHTML=needLogin("Suivre mes commandes");return;}
 const orders=await rest("orders","select=id,number,shop_id,status,payment_method,payment_status,total_cents,created_at,shipped_at,delivered_at&buyer_id=eq."+encodeURIComponent(u.id)+"&order=created_at.desc&limit=40");
 const ids=(orders||[]).map(x=>x.id),shopIds=[...new Set((orders||[]).map(x=>x.shop_id))];
 let items=[],shops=[];
 if(ids.length)items=await rest("order_items","select=order_id,title,variant_label,qty,line_total_cents&order_id=in.("+ids.join(",")+")").catch(()=>[]);
 if(shopIds.length)shops=await rest("shops","select=id,name&id=in.("+shopIds.join(",")+")").catch(()=>[]);
 const sm={};(shops||[]).forEach(s=>sm[s.id]=s.name);const im={};(items||[]).forEach(x=>(im[x.order_id]||(im[x.order_id]=[])).push(x));
 const statuses={pending:"En attente",confirmed:"Confirmée",shipped:"Expédiée",delivered:"Livrée",cancelled:"Annulée"};
 const cards=(orders||[]).map(o=>{
  const product=(im[o.id]||[]).map(x=>'<div class="va-order-line"><span>'+esc(x.title)+(x.variant_label?" · "+esc(x.variant_label):"")+' × '+Number(x.qty||0)+'</span><strong>'+money(Number(x.line_total_cents||0)/100)+'</strong></div>').join("");
  return '<article class="va-order"><div class="va-row" style="justify-content:space-between"><h3>'+esc(o.number)+'</h3><span class="va-badge">'+esc(statuses[o.status]||o.status)+'</span></div><p class="va-muted">'+esc(sm[o.shop_id]||"Boutique")+' · '+new Date(o.created_at).toLocaleString("fr-HT")+'</p>'+product+'<hr><div class="va-order-line"><span>Total</span><strong>'+money(Number(o.total_cents||0)/100)+'</strong></div><p class="va-muted">Paiement : '+esc(o.payment_method)+' · '+esc(o.payment_status)+'</p>'+(o.delivered_at?'<p class="va-muted">Livrée le '+new Date(o.delivered_at).toLocaleDateString("fr-HT")+'</p>':"")+'</article>';
 }).join("");
 root().innerHTML=shell("Suivre mes commandes","Retrouvez uniquement les achats que vous avez passés.",'<div class="va-row"><button class="va-btn secondary" id="va-orders-refresh">Actualiser</button></div>'+(orders&&orders.length?cards:'<div class="va-card"><h2>Aucune commande</h2><p class="va-muted">Vos achats apparaîtront ici après une commande.</p><a class="va-btn" href="#/">Découvrir les produits</a></div>'));
 document.getElementById("va-orders-refresh").addEventListener("click",renderOrders);
}
const aiState={conversationId:null,messages:[],conversations:[],settings:false,busy:false,fresh:false,attachment:null,attachmentPreview:null};
async function loadAiConversations(){
 const u=user();return await rest("ai_conversations","select=id,title,created_at,updated_at,archived_at&user_id=eq."+encodeURIComponent(u.id)+"&archived_at=is.null&order=updated_at.desc&limit=60");
}
function aiMatchesHtml(items){if(!Array.isArray(items)||!items.length)return "";return '<div class="va-ai-matches" style="display:grid;gap:8px;margin-top:10px">'+items.slice(0,4).map(p=>'<a href="/p/'+encodeURIComponent(String(p.id||""))+'" class="va-order" style="display:block;text-decoration:none;color:inherit"><strong>'+esc(p.title||"Article")+'</strong><span class="va-muted" style="display:block">'+esc(p.category||"")+(p.shop_name?" · "+esc(p.shop_name):"")+(p.shop_city?" · "+esc(p.shop_city):"")+'</span><strong>'+Number(p.price_gds||0).toLocaleString("fr-HT")+" GDS"+'</strong></a>').join("")+'</div>';}
async function runSellerAiSummary(){
 if(aiState.busy)return;const u=user();if(!u)return;
 const button=document.querySelector('[data-va-action="ai-seller-summary"]');if(button){button.disabled=true;button.textContent="Analyse en cours…";}
 const question="Fais le point sur ma boutique et donne-moi les priorités concrètes pour cette semaine.";
 aiState.busy=true;
 try{
  const save=localStorage.getItem("va_ai_save_history")==="yes";let convo=aiState.conversationId;
  if(save&&!convo){const rows=await api("/rest/v1/ai_conversations","POST",{user_id:u.id,title:"Analyse de ma boutique"},"return=representation");convo=rows[0]?.id||null;aiState.conversationId=convo;}
  aiState.messages.push({role:"user",content:question});
  if(save&&convo)await api("/rest/v1/ai_conversation_messages","POST",{conversation_id:convo,user_id:u.id,role:"user",content:question},"return=minimal");
  if(!save){const box=document.getElementById("va-ai-messages");if(box){const bubble=document.createElement("div");bubble.className="va-message user";bubble.textContent=question;box.appendChild(bubble);}}
  const s=session(),response=await fetch(SB+"/functions/v1/valex-ai",{method:"POST",headers:{apikey:KEY,authorization:"Bearer "+s.access_token,"content-type":"application/json"},body:JSON.stringify({task:"seller",question,language:localStorage.getItem("va_language")==="ht"?"ht":"fr"})});
  const data=await response.json().catch(()=>({}));if(!response.ok||data.error)throw new Error(data.error||"Le conseiller de boutique est momentanément indisponible.");
  const actions=Array.isArray(data.actions)?data.actions.slice(0,4):[];const content=String(data.answer||"Je n'ai pas reçu de bilan.")+(actions.length?"\n\nPriorités proposées :\n"+actions.map((x,i)=>(i+1)+". "+String(x)).join("\n"):"");
  aiState.messages.push({role:"assistant",content});
  if(save&&convo){await api("/rest/v1/ai_conversation_messages","POST",{conversation_id:convo,user_id:u.id,role:"assistant",content,metadata:{kind:"seller-summary"}},"return=minimal");await renderAi();}
  else{const box=document.getElementById("va-ai-messages");if(box){const bubble=document.createElement("div");bubble.className="va-message assistant";bubble.textContent=content;box.appendChild(bubble);box.scrollTop=box.scrollHeight;}}
 }catch(error){showMessage("va-ai-msg",error.message||"Le conseiller de boutique est momentanément indisponible.",true);}
 finally{aiState.busy=false;if(button){button.disabled=false;button.textContent="Analyser ma boutique";}}
}
function auditReportHtml(data){
 const a=data.audit||{},issues=Array.isArray(a.issues)?a.issues:[];
 const severityLabel={critical:"Critique",high:"Élevée",medium:"Moyenne",low:"Faible"};
 const rows=issues.map(item=>{
  const url=String(item.url||"");
  const safeUrl=url.startsWith("https://valexboutique.store/")?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Ouvrir la page</a>':"";
  return '<article class="va-order"><div class="va-row" style="justify-content:space-between"><strong>'+esc(item.title)+'</strong><span class="va-badge">'+esc(severityLabel[item.severity]||"À vérifier")+'</span></div><p class="va-muted">Confiance : '+esc(item.confidence||"faible")+'</p><p><strong>Preuve :</strong> '+esc(item.evidence)+'</p><p><strong>Impact :</strong> '+esc(item.impact)+'</p><p><strong>Correction :</strong> '+esc(item.recommendation)+'</p>'+safeUrl+'</article>';
 }).join("");
 const pages=Array.isArray(data.pages)?data.pages:[];
 const notTested=Array.isArray(a.not_tested)?a.not_tested:[];
 return '<div class="va-card"><h3>Rapport d’audit</h3><p>'+esc(a.summary||"Scan terminé.")+'</p><p class="va-muted">'+Number(data.pages_count||0)+' page(s) examinée(s) · '+issues.length+' constat(s)</p>'+(rows||'<p class="va-notice va-ok">Aucun défaut public confirmé par ce scan.</p>')+(notTested.length?'<h4>Non testés par ce scan</h4><ul>'+notTested.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul>':"")+(pages.length?'<details><summary>Pages explorées</summary><ul>'+pages.map(p=>'<li>'+esc(p.title||p.url||"Page")+' — HTTP '+esc(p.status_code||"non indiqué")+'</li>').join("")+'</ul></details>':"")+'</div>';
}
async function siteAuditRequest(task,extra){
 const s=session();if(!s)throw new Error("Connectez-vous pour lancer un audit.");
 const response=await fetch(SB+"/functions/v1/valex-ai",{method:"POST",headers:{apikey:KEY,authorization:"Bearer "+s.access_token,"content-type":"application/json"},body:JSON.stringify(Object.assign({task},extra||{}))});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.error)throw new Error(data.error||"Le service d’audit est momentanément indisponible.");
 return data;
}
async function runSiteAudit(){
 if(window.__vaSiteAuditBusy)return;window.__vaSiteAuditBusy=true;
 const button=document.querySelector('[data-va-action="ai-audit-site"]');
 const status=document.getElementById("va-ai-audit-status");
 const content=document.getElementById("va-ai-audit-content");
 if(button){button.disabled=true;button.textContent="Audit en cours…";}
 const setStatus=t=>{if(status)status.textContent=t;};
 try{
  let job=null;try{job=JSON.parse(localStorage.getItem("va_site_audit_job")||"null");}catch(_){}
  if(!job||!job.id){
   setStatus("Démarrage du scan des pages publiques…");
   const started=await siteAuditRequest("site_audit_start");
   job={id:started.crawl_id,created_at:new Date().toISOString()};
   localStorage.setItem("va_site_audit_job",JSON.stringify(job));
  }
  for(let attempt=0;attempt<30;attempt++){
   const result=await siteAuditRequest("site_audit_status",{crawl_id:job.id});
   if(result.status==="completed"){
    localStorage.setItem("va_site_audit_latest",JSON.stringify(result));
    localStorage.removeItem("va_site_audit_job");
    if(content)content.innerHTML=auditReportHtml(result);
    setStatus("Audit terminé.");
    return;
   }
   if(result.status==="failed"||result.status==="cancelled")throw new Error(result.error||"Le scan a échoué.");
   setStatus("Exploration du site : "+Number(result.completed||0)+"/"+Number(result.total||8)+" page(s)…");
   await new Promise(resolve=>setTimeout(resolve,3000));
  }
  setStatus("Le scan continue chez le fournisseur. Appuyez à nouveau pour vérifier son état.");
 }catch(error){setStatus(error.message||"Erreur pendant le scan.");}
 finally{
  window.__vaSiteAuditBusy=false;
  if(button){button.disabled=false;button.textContent="Lancer / reprendre l’audit";}
 }
}
async function renderAi(){
 const u=user();if(!u){root().innerHTML=needLogin("Assistant IA");return;}
 const profileRows=await rest("profiles","select=role&id=eq."+encodeURIComponent(u.id)+"&limit=1").catch(()=>[]);
 const shopAuditRows=await rest("shops","select=id&owner_id=eq."+encodeURIComponent(u.id)+"&limit=1").catch(()=>[]);
 const canAudit=["admin","owner","developer","seller"].includes(String(profileRows[0]?.role||""))||shopAuditRows.length>0;
 let savedAudit=null;try{savedAudit=JSON.parse(localStorage.getItem("va_site_audit_latest")||"null");}catch(_){}
 let auditTool=canAudit?'<div class="va-card"><h3>Audit technique du site</h3><p class="va-muted">Explore jusqu’à 8 pages publiques de VAlex et recherche les problèmes visibles. Le scan consomme le quota Firecrawl de VAlex. Les pages privées, paiements et connexions sont exclus.</p><button class="va-btn secondary" data-va-action="ai-audit-site">Lancer / reprendre l’audit</button><p class="va-muted" id="va-ai-audit-status"></p><div id="va-ai-audit-content">'+(savedAudit?auditReportHtml(savedAudit):"")+'</div></div>':"";
 aiState.conversations=await loadAiConversations().catch(()=>[]);
 let chosen=aiState.conversations.find(x=>x.id===aiState.conversationId);
 if(!chosen&&aiState.conversations.length&&!aiState.fresh){chosen=aiState.conversations[0];aiState.conversationId=chosen.id;}
 if(chosen)aiState.messages=await rest("ai_conversation_messages","select=id,role,content,metadata,created_at&conversation_id=eq."+encodeURIComponent(chosen.id)+"&order=created_at.asc&limit=100").catch(()=>[]);else aiState.messages=[];
 const list=aiState.conversations.map(c=>'<div class="va-row" style="gap:4px"><button data-va-conversation="'+esc(c.id)+'" aria-current="'+(c.id===aiState.conversationId)+'" style="flex:1">'+esc(c.title||"Conversation")+'<small style="display:block;opacity:.65">'+new Date(c.updated_at).toLocaleDateString("fr-HT")+'</small></button><button class="va-btn secondary" style="padding:5px 8px" data-va-archive="'+esc(c.id)+'" title="Archiver" aria-label="Archiver cette conversation">⤓</button><button class="va-btn secondary" style="padding:5px 8px" data-va-delete-conversation="'+esc(c.id)+'" title="Supprimer définitivement" aria-label="Supprimer définitivement cette conversation">🗑</button></div>').join("");
 const messages=aiState.messages.map(m=>'<div class="va-message '+(m.role==="user"?"user":"assistant")+'">'+esc(m.content)+'</div>'+aiMatchesHtml(m.matches||(m.metadata&&m.metadata.matches))).join("");
 const sellerTool=shopAuditRows.length?'<button class="va-btn secondary" style="width:100%;margin-top:7px" data-va-action="ai-seller-summary">Analyser ma boutique</button>':"";
 const html='<div class="va-chat-layout"><aside class="va-chat-side"><button class="va-btn orange" style="width:100%" data-va-action="ai-new">+ Nouvelle conversation</button><div class="va-chat-list" style="margin-top:10px">'+(list||'<p class="va-muted">Aucune conversation sauvegardée.</p>')+'</div><hr><button class="va-btn secondary" style="width:100%" data-va-action="ai-import">Importer mes anciens échanges de cet appareil</button><button class="va-btn secondary" style="width:100%;margin-top:7px" data-va-action="ai-settings">Paramètres IA</button>'+sellerTool+'</aside><div class="va-card va-chat-main">'+auditTool+'<div class="va-row" style="justify-content:space-between"><strong>'+(chosen?esc(chosen.title):"Nouvelle conversation")+'</strong><span class="va-badge">Assistant IA</span></div><div class="va-chat-messages" id="va-ai-messages">'+(messages||'<p class="va-muted">Commencez une conversation. Par défaut, vos échanges ne sont pas enregistrés. Vous pouvez activer cette option dans les paramètres IA.</p>')+'</div><p class="va-muted">Votre question, la photo que vous joignez et jusqu’à six échanges récents utiles peuvent être transmis à un service IA externe pour produire une réponse. N’envoyez aucun mot de passe, document d’identité ou renseignement bancaire.</p><div class="va-chat-compose"><textarea class="va-input" id="va-ai-input" placeholder="Écrivez votre message ou décrivez ce que vous cherchez…"></textarea><button class="va-btn" data-va-action="ai-send">Envoyer</button></div><div class="va-row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><label class="va-btn secondary" for="va-ai-image-file">Joindre une photo</label><input id="va-ai-image-file" type="file" accept="image/jpeg,image/png,image/webp" hidden><span id="va-ai-image-name" class="va-muted">Photo facultative pour rechercher un article similaire</span><button id="va-ai-remove-image" class="va-btn secondary" type="button" hidden>Retirer la photo</button></div><img id="va-ai-image-preview" alt="Aperçu de la photo jointe" hidden style="max-width:100%;max-height:180px;object-fit:contain;border-radius:12px;margin-top:8px"><div id="va-ai-msg" class="va-notice" hidden></div>'+(aiState.settings?'<div class="va-card"><h3>Paramètres IA</h3><label><input type="checkbox" id="va-ai-save" '+(localStorage.getItem("va_ai_save_history")==="yes"?"checked":"")+'> Sauvegarder automatiquement les conversations</label><br><label><input type="checkbox" id="va-ai-web" '+(localStorage.getItem("va_ai_web")==="yes"?"checked":"")+'> Autoriser la recherche web si votre formule y donne accès</label><p class="va-muted">Les conversations sauvegardées sont associées à votre compte. Archiver masque une conversation sans effacer ses données ; « Supprimer définitivement » efface la conversation et ses messages liés.</p><button class="va-btn secondary" data-va-action="ai-settings-close">Fermer</button></div>':"")+'</div></div>';
 root().innerHTML=shell("Assistant IA","Créez de nouvelles discussions et retrouvez les précédentes.",html);
 const inp=document.getElementById("va-ai-input");if(inp)inp.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendAi();}});
 const sellerButton=document.querySelector('[data-va-action="ai-seller-summary"]');if(sellerButton)sellerButton.addEventListener("click",runSellerAiSummary);
 const imageInput=document.getElementById("va-ai-image-file"),imagePreview=document.getElementById("va-ai-image-preview"),imageName=document.getElementById("va-ai-image-name"),removeImage=document.getElementById("va-ai-remove-image");
 if(imageInput)imageInput.addEventListener("change",async()=>{const file=imageInput.files&&imageInput.files[0];if(!file)return;if(!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size>8*1024*1024){showMessage("va-ai-msg","Choisissez une image JPEG, PNG ou WebP de moins de 8 Mo.",true);imageInput.value="";return;}try{const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error("Lecture de la photo impossible."));reader.onload=()=>resolve(String(reader.result||""));reader.readAsDataURL(file);});const im=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("Cette image ne peut pas être lue."));image.src=dataUrl;});const scale=Math.min(1,512/Math.max(im.naturalWidth,im.naturalHeight));const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(im.naturalWidth*scale));canvas.height=Math.max(1,Math.round(im.naturalHeight*scale));canvas.getContext("2d").drawImage(im,0,0,canvas.width,canvas.height);const compressed=canvas.toDataURL("image/jpeg",0.7);aiState.attachment=compressed.split(",")[1];aiState.attachmentPreview=compressed;if(imagePreview){imagePreview.src=compressed;imagePreview.hidden=false;}if(imageName)imageName.textContent=file.name;if(removeImage)removeImage.hidden=false;}catch(error){showMessage("va-ai-msg",error.message||"Impossible de préparer cette photo.",true);}});
 if(removeImage)removeImage.addEventListener("click",()=>{aiState.attachment=null;aiState.attachmentPreview=null;if(imageInput)imageInput.value="";if(imagePreview){imagePreview.removeAttribute("src");imagePreview.hidden=true;}if(imageName)imageName.textContent="Photo facultative pour rechercher un article similaire";removeImage.hidden=true;});
 const box=document.getElementById("va-ai-messages");if(box)box.scrollTop=box.scrollHeight;
 const save=document.getElementById("va-ai-save");if(save)save.addEventListener("change",()=>localStorage.setItem("va_ai_save_history",save.checked?"yes":"no"));
 const web=document.getElementById("va-ai-web");if(web)web.addEventListener("change",()=>localStorage.setItem("va_ai_web",web.checked?"yes":"no"));
}
async function newAiConversation(){
 const u=user();if(!u)throw new Error("Connectez-vous.");
 const save=localStorage.getItem("va_ai_save_history")==="yes";
 aiState.conversationId=null;aiState.messages=[];aiState.fresh=!save;aiState.settings=false;
 if(save){
  const rows=await api("/rest/v1/ai_conversations","POST",{user_id:u.id,title:"Nouvelle conversation"},"return=representation");
  aiState.conversationId=rows[0]?.id||null;
 }
 await renderAi();
}
async function sendAi(){
 if(aiState.busy)return;const u=user();if(!u)return;
 const inp=document.getElementById("va-ai-input"),question=inp?inp.value.trim():"",attachedImage=aiState.attachment;if(question.length<2&&!attachedImage)return;
 aiState.busy=true;
 try{
  const save=localStorage.getItem("va_ai_save_history")==="yes";
  let convo=aiState.conversationId;
  if(save&&!convo){
   const rows=await api("/rest/v1/ai_conversations","POST",{user_id:u.id,title:(question.slice(0,60)||"Recherche par photo")},"return=representation");
   convo=rows[0]?.id||null;aiState.conversationId=convo;aiState.fresh=false;
  }
  if(!save&&!convo)aiState.fresh=true;
  const userMessage=question?question+(attachedImage?" (photo jointe)":""):"Recherche à partir de la photo";aiState.messages.push({role:"user",content:userMessage});
  if(save&&convo)await api("/rest/v1/ai_conversation_messages","POST",{conversation_id:convo,user_id:u.id,role:"user",content:userMessage},"return=minimal");
  if(save&&convo&&aiState.messages.filter(m=>m.role==="user").length===1)await api("/rest/v1/ai_conversations?id=eq."+encodeURIComponent(convo),"PATCH",{title:userMessage.slice(0,60)},"return=minimal");
  inp.value="";
  if(save)await renderAi();else{const box=document.getElementById("va-ai-messages");if(box){const bubble=document.createElement("div");bubble.className="va-message user";bubble.textContent=userMessage;box.appendChild(bubble);box.scrollTop=box.scrollHeight;}}
  const history=aiState.messages.slice(0,-1).slice(-6).map(m=>({role:m.role,content:m.content}));
  const s=session(),res=await fetch(SB+"/functions/v1/valex-ai",{method:"POST",headers:{apikey:KEY,authorization:"Bearer "+s.access_token,"content-type":"application/json"},body:JSON.stringify({task:"assistant",question,history,web:localStorage.getItem("va_ai_web")==="yes",...(attachedImage?{image:attachedImage}:{})})});
  const data=await res.json().catch(()=>({}));if(!res.ok||data.error)throw new Error(data.error||"L’assistant est momentanément indisponible.");
  const answer=String(data.answer||data.text||"Je n’ai pas reçu de réponse."),matches=Array.isArray(data.matches)?data.matches.slice(0,4):[];aiState.messages.push({role:"assistant",content:answer,matches});
  if(save&&convo)await api("/rest/v1/ai_conversation_messages","POST",{conversation_id:convo,user_id:u.id,role:"assistant",content:answer,metadata:{provider:data.provider||null,matches}},"return=minimal");
  aiState.attachment=null;aiState.attachmentPreview=null;const imageInput=document.getElementById("va-ai-image-file"),imagePreview=document.getElementById("va-ai-image-preview"),imageName=document.getElementById("va-ai-image-name"),removeImage=document.getElementById("va-ai-remove-image");if(imageInput)imageInput.value="";if(imagePreview){imagePreview.removeAttribute("src");imagePreview.hidden=true;}if(imageName)imageName.textContent="Photo facultative pour rechercher un article similaire";if(removeImage)removeImage.hidden=true;if(save)await renderAi();else{const box=document.getElementById("va-ai-messages");if(box){const bubble=document.createElement("div");bubble.className="va-message assistant";bubble.innerHTML=esc(answer)+aiMatchesHtml(matches);box.appendChild(bubble);box.scrollTop=box.scrollHeight;}}
 }catch(e){showMessage("va-ai-msg",e.message,true);}
 finally{aiState.busy=false;}
}
function legacyChats(){
 const found=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||"";if(!/(ai|chat|assistant|conversation|history)/i.test(k)||k===STORE_KEY)continue;try{const v=JSON.parse(localStorage.getItem(k)||"null");const arr=Array.isArray(v)?v:(v&&Array.isArray(v.messages)?v.messages:(v&&Array.isArray(v.history)?v.history:null));if(arr&&arr.length&&arr.some(m=>m&&typeof m==="object"&&typeof(m.content||m.text||m.message)==="string"))found.push({key:k,messages:arr});}catch(_){}}
 return found;
}
async function importLegacy(){
 const u=user(),legacy=legacyChats();if(!legacy.length){showMessage("va-ai-msg","Aucun ancien échange récupérable n’a été trouvé dans ce navigateur. Les journaux IA précédents ne contenaient pas le texte des discussions.",true);return;}
 let imported=0;
 for(const item of legacy){
  const msgs=item.messages.filter(m=>m&&["user","assistant"].includes(String(m.role||m.type||"").toLowerCase())&&String(m.content||m.text||m.message||"").trim()).slice(-100);if(!msgs.length)continue;
  const c=await api("/rest/v1/ai_conversations","POST",{user_id:u.id,title:String(msgs[0].content||msgs[0].text||msgs[0].message).slice(0,60)||"Ancienne conversation"},"return=representation");
  for(const m of msgs)await api("/rest/v1/ai_conversation_messages","POST",{conversation_id:c[0].id,user_id:u.id,role:String(m.role||m.type).toLowerCase(),content:String(m.content||m.text||m.message).slice(0,6000)},"return=minimal");
  imported++;
 }
 if(imported){aiState.conversations=await loadAiConversations();await renderAi();showMessage("va-ai-msg",imported+" conversation(s) importée(s). Les données locales d’origine ont été conservées.",false);}
 else showMessage("va-ai-msg","Des données locales existent, mais leur format ne correspond pas aux messages VAlex.",true);
}
async function archiveAi(id){
 const ok=window.confirm("Archiver cette conversation ? Elle ne sera plus affichée dans la liste. Les messages restent conservés.");
 if(!ok)return;
 await api("/rest/v1/ai_conversations?id=eq."+encodeURIComponent(id),"PATCH",{archived_at:new Date().toISOString()},"return=minimal");
 if(aiState.conversationId===id)aiState.conversationId=null;
 await renderAi();
}
async function deleteAi(id){
 const u=user();if(!u)return;
 const ok=window.confirm("Supprimer définitivement cette conversation et tous ses messages ? Cette action est irréversible.");
 if(!ok)return;
 await api("/rest/v1/ai_conversations?id=eq."+encodeURIComponent(id),"DELETE",undefined,"return=minimal");
 if(aiState.conversationId===id){aiState.conversationId=null;aiState.messages=[];aiState.fresh=true;}
 await renderAi();
}
async function renderProAdmin(){
 const is=await rpc("is_admin",{}).catch(()=>false);if(is!==true&&is!=="true"){root().innerHTML=shell("Demandes Pro","Cet espace est réservé au QG.",'<div class="va-notice va-error">Accès refusé.</div>');return;}
 const reqs=await rest("pro_plan_requests","select=id,user_id,shop_id,plan_code,amount_cents,pay_method,pay_ref,created_at,status&status=eq.pending&order=created_at.asc").catch(()=>[]);
 const html=(reqs||[]).map(r=>'<article class="va-order"><strong>'+esc(r.plan_code)+'</strong><p class="va-muted">'+money(Number(r.amount_cents)/100)+' · '+esc(r.pay_method.toUpperCase())+' · '+esc(r.pay_ref)+'</p><p class="va-muted">Compte '+esc(r.user_id)+' · '+new Date(r.created_at).toLocaleString("fr-HT")+'</p><div class="va-row"><button class="va-btn" data-va-approve="'+esc(r.id)+'">Valider le paiement</button><button class="va-btn secondary" data-va-reject="'+esc(r.id)+'">Refuser</button></div></article>').join("");
 root().innerHTML=shell("Demandes Pro","Vérifiez la transaction auprès du portefeuille avant d’activer l’abonnement.",html||'<div class="va-card">Aucune demande en attente.</div>');
}
async function renderPhotoStudio(){
 const u=user();if(!u){root().innerHTML=needLogin("Studio photo VAlex");return;}
 const shop=await getMyShop();if(!shop){root().innerHTML=shell("Studio photo","Outils de photo produit.",'<div class="va-notice">Créez d’abord votre boutique pour utiliser les crédits photo vendeur.</div><a class="va-btn" href="#/devenir-vendeur">Ouvrir ma boutique</a>');return;}
 const html='<div class="va-card"><h2>Préparer une photo produit</h2><p class="va-muted">Les filtres de base restent sur cet appareil. Lorsque vous lancez l’analyse ou le détourage IA, la photo est transmise à un fournisseur externe : Gemini pour l’analyse et Bria via Cloudflare Workers AI pour le détourage. Le PNG détouré peut ensuite être enregistré dans l’espace photo de votre boutique.</p><input class="va-input" type="file" id="va-photo-file" accept="image/jpeg,image/png,image/webp"><img id="va-photo-preview" class="va-photo-preview" alt="Aperçu de votre photo" hidden><div class="va-photo-tools" id="va-photo-presets"><button class="va-btn secondary" data-photo-preset="catalogue" aria-pressed="true">Photo catalogue</button><button class="va-btn secondary" data-photo-preset="studio">Studio doux</button><button class="va-btn secondary" data-photo-preset="natural">Couleurs naturelles</button><button class="va-btn secondary" data-photo-preset="square">Format carré</button></div><div class="va-row" style="margin-top:12px"><button class="va-btn" id="va-photo-apply" disabled>Appliquer les réglages</button><button class="va-btn orange" id="va-photo-cutout" disabled>Détourer le fond avec l’IA</button><a class="va-btn secondary" id="va-photo-download" hidden download="valex-photo.png">Télécharger</a></div><div id="va-photo-info" class="va-notice" hidden></div></div><div class="va-card"><h2>Détourage IA</h2><p class="va-muted">Le détourage utilise Bria via Cloudflare Workers AI, à 0,018 USD par image. VAlex limite actuellement ce traitement à 25 demandes quotidiennes pour l’ensemble du site. Le PNG est enregistré séparément lorsque possible.</p></div>';
 root().innerHTML=shell("Studio photo IA","Des réglages photo en français et un détourage IA facultatif.",html);
 let file=null,img=null,preset="catalogue";
 const preview=document.getElementById("va-photo-preview"),apply=document.getElementById("va-photo-apply"),cut=document.getElementById("va-photo-cutout"),download=document.getElementById("va-photo-download");
 document.getElementById("va-photo-file").addEventListener("change",e=>{file=e.target.files&&e.target.files[0];if(!file)return;const url=URL.createObjectURL(file);img=new Image();img.onload=()=>{preview.src=url;preview.hidden=false;apply.disabled=false;cut.disabled=false;download.hidden=true;};img.onerror=()=>showMessage("va-photo-info","Impossible de lire cette image.",true);img.src=url;});
 document.getElementById("va-photo-presets").addEventListener("click",e=>{const b=e.target.closest("[data-photo-preset]");if(!b)return;preset=b.dataset.photoPreset;document.querySelectorAll("[data-photo-preset]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));});
 function draw(p){
  if(!img)throw new Error("Choisissez une photo.");
  let w=img.naturalWidth,h=img.naturalHeight;const max=1600,scale=Math.min(1,max/Math.max(w,h));w=Math.max(1,Math.round(w*scale));h=Math.max(1,Math.round(h*scale));if(p==="square"){w=1200;h=1200;}
  const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d");
  if(p==="square"||p==="catalogue"){ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);}
  const filters={catalogue:"brightness(1.06) contrast(1.05) saturate(1.02)",studio:"brightness(1.08) contrast(1.02) saturate(.98)",natural:"brightness(1.02) contrast(1.01) saturate(1.04)",square:"brightness(1.05) contrast(1.04) saturate(1.02)"};
  ctx.filter=filters[p]||"none";
  if(p==="square"){const sc=Math.min(w/img.naturalWidth,h/img.naturalHeight);const dw=img.naturalWidth*sc,dh=img.naturalHeight*sc;ctx.drawImage(img,(w-dw)/2,(h-dh)/2,dw,dh);}else ctx.drawImage(img,0,0,w,h);
  ctx.filter="none";return c;
 }
 apply.addEventListener("click",()=>{try{const c=draw(preset),url=c.toDataURL("image/jpeg",.92);preview.src=url;download.href=url;download.download="valex-"+preset+".jpg";download.hidden=false;showMessage("va-photo-info","Réglages appliqués. Téléchargez la photo préparée pour l’ajouter à votre produit.",false);}catch(e){showMessage("va-photo-info",e.message,true);}});
 cut.addEventListener("click",async()=>{if(!file)return;cut.disabled=true;showMessage("va-photo-info","Détourage IA en cours. La photo originale reste inchangée.",false);try{
  const c=document.createElement("canvas"),scale=Math.min(1,1500/Math.max(img.naturalWidth,img.naturalHeight));c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));c.getContext("2d").drawImage(img,0,0,c.width,c.height);
  const data=c.toDataURL("image/jpeg",.82).split(",")[1],s=session();
  const res=await fetch(SB+"/functions/v1/valex-ai",{method:"POST",headers:{apikey:KEY,authorization:"Bearer "+s.access_token,"content-type":"application/json"},body:JSON.stringify({task:"clean_photo",image:data,photo_action:"remove_background"})});
  const d=await res.json().catch(()=>({}));if(!res.ok)throw new Error(d.error||"Détourage indisponible.");
  if(d.cutout){preview.src=d.cutout;preview.hidden=false;download.href=d.cutout;download.download="valex-detourage.png";download.hidden=false;showMessage("va-photo-info",d.note||"Fond retiré. Le PNG est prêt.",false);}
  else showMessage("va-photo-info",d.cutout_error||"L’analyse est disponible, mais le détourage n’a pas abouti.",true);
 }catch(e){showMessage("va-photo-info",e.message,true);}finally{cut.disabled=false;}});
}
function integrateAccountRows(){
 const p=hashPath();if(!["compte","account","profile"].includes(p))return;
 const r=root();if(!r)return;
 const old=r.querySelector("#va-account-shortcuts");if(old)old.remove();
 if(r.querySelector("[data-va-integrated-account]"))return;
 const norm=s=>String(s||"").toLowerCase().replace(/\s+/g," ").trim();
 const rowFor=label=>{
  const needle=norm(label);
  const controls=[...r.querySelectorAll("a,button,[role=button]")].filter(e=>norm(e.textContent).includes(needle));
  controls.sort((x,y)=>String(x.textContent||"").length-String(y.textContent||"").length);
  if(controls.length)return controls[0];
  const leaves=[...r.querySelectorAll("*")].filter(e=>!e.children.length&&norm(e.textContent).includes(needle));
  return leaves[0]||null;
 };
 const baseRows=["FAQ","Conditions et règles","Confidentialité","Se déconnecter"].map(rowFor);
 if(baseRows.some(x=>!x))return;
 let group=baseRows[0].parentElement;
 while(group&&group!==r&&!baseRows.every(x=>group.contains(x)))group=group.parentElement;
 if(!group||group===r)return;
 let before=baseRows[0];while(before.parentElement&&before.parentElement!==group)before=before.parentElement;
 if(before.parentElement!==group)return;
 const settingsIcon='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-2.6V20a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1A1.7 1.7 0 0 0 8 15a1.7 1.7 0 0 0-1.6-1H6.2v-2.6h.2A1.7 1.7 0 0 0 8 10a1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2H15v.2a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v2.6h-.2a1.7 1.7 0 0 0-1.6 1Z"/></svg>';
 const chevron=before.querySelector(":scope>svg:last-child");
 const aiLink=document.createElement("a");aiLink.href="#/va-ia";aiLink.dataset.vaIntegratedAccount="ai";
 aiLink.setAttribute("aria-label","Assistant IA");aiLink.className=before.className||"";
 aiLink.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z"/></svg><span>Assistant IA</span>'+(chevron?chevron.outerHTML:"");
 const link=document.createElement("a");link.href="#/va-parametres";link.dataset.vaIntegratedAccount="settings";
 link.setAttribute("aria-label","Paramètres");link.className=before.className||"";
 link.innerHTML=settingsIcon+"<span>Paramètres</span>"+(chevron?chevron.outerHTML:"");
 group.insertBefore(aiLink,before);
 group.insertBefore(link,before);
}
async function render(){
 let p=hashPath();
 const aliases={"va-creer-boutique":"devenir-vendeur","suivre-mes-commandes":"va-commandes","suivre-commandes":"va-commandes","mes-commandes":"va-commandes","orders":"va-commandes","tracking":"va-commandes","pro":"va-pro-acheteur","pro-acheteur":"va-pro-acheteur","pro-achats":"va-pro-acheteur","plan-acheteur":"va-pro-acheteur","pro-vendeur":"va-pro-vendeur","pro-boutique":"va-pro-vendeur","plan-vendeur":"va-pro-vendeur"};
 if(aliases[p]){location.replace("#/"+aliases[p]);return;}
 const r=root();if(!r)return;addStyles();
 const custom=["va-parametres","va-pro-acheteur","va-pro-vendeur","va-commandes","va-ia","va-studio-photo","va-pro-admin"];
 if(custom.includes(p)){
  if(r.dataset.vaRoute===p&&r.querySelector("[data-va-page]"))return;
  r.dataset.vaRoute=p;
  try{
   if(p==="va-parametres")await renderSettings();
   else if(p==="va-pro-acheteur")await renderPro("buyer");
   else if(p==="va-pro-vendeur")await renderPro("seller");
   else if(p==="va-commandes")await renderOrders();
   else if(p==="va-ia")await renderAi();
   else if(p==="va-studio-photo")await renderPhotoStudio();
   else if(p==="va-pro-admin")await renderProAdmin();
  }catch(e){r.innerHTML=shell("Une erreur est survenue","",'<div class="va-notice va-error">'+esc(e.message)+'</div>');}
 }else{integrateAccountRows();}
}
let scheduled=false;
function schedule(){if(scheduled)return;scheduled=true;setTimeout(()=>{scheduled=false;render();},260);}
window.addEventListener("hashchange",schedule);
window.addEventListener("load",schedule,{once:true});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",schedule,{once:true});else schedule();
if(window.MutationObserver&&document.body){
 let queued=false;
 new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;const p=hashPath();if(["compte","account","profile"].includes(p))integrateAccountRows();if(p.startsWith("va-")&&(!root()?.querySelector("[data-va-page]")||root()?.dataset.vaRoute!==p))schedule();});}).observe(document.body,{childList:true,subtree:true});
}

document.addEventListener("click",e=>{
 const b=e.target.closest("[data-va-action]");if(b){
  const a=b.dataset.vaAction;
  if(a==="install-help"){const x=document.getElementById("va-install-help");if(x)x.hidden=!x.hidden;}
  if(a==="ai-new"){aiState.conversationId=null;newAiConversation().catch(err=>showMessage("va-ai-msg",err.message,true));}
  if(a==="ai-settings"){aiState.settings=true;renderAi();}
  if(a==="ai-settings-close"){aiState.settings=false;renderAi();}
  if(a==="ai-send")sendAi();
  if(a==="ai-import")importLegacy().catch(err=>showMessage("va-ai-msg",err.message,true));
  if(a==="ai-audit-site")runSiteAudit();
 }
 const c=e.target.closest("[data-va-conversation]");if(c){aiState.conversationId=c.dataset.vaConversation;aiState.fresh=false;aiState.settings=false;renderAi();}
 const a=e.target.closest("[data-va-archive]");if(a)archiveAi(a.dataset.vaArchive).catch(err=>showMessage("va-ai-msg",err.message,true));
 const del=e.target.closest("[data-va-delete-conversation]");if(del)deleteAi(del.dataset.vaDeleteConversation).catch(err=>showMessage("va-ai-msg",err.message,true));
 const yes=e.target.closest("[data-va-approve]"),no=e.target.closest("[data-va-reject]");
 if(yes||no)rpc("admin_decide_pro_plan_request",{p_request:(yes||no).dataset.vaApprove||(yes||no).dataset.vaReject,p_approve:Boolean(yes),p_note:yes?"Paiement vérifié par le QG.":"Paiement non confirmé."}).then(renderProAdmin).catch(err=>alert(err.message));
});
})();