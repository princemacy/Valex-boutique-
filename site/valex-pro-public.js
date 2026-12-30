/* VAlex Pro : catalogue réel et souscription payée depuis le portefeuille VAlex. */
(function(){
"use strict";
var PLAN_CODES=["seller_personal","seller_shared","buyer_personal","buyer_shared"];
var purchaseInFlight=false;
function esc(value){
  return String(value==null?"":value).replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });
}
function appApi(){return window.VAlexVideoApp||null;}
function client(){
  var app=appApi();
  var sb=window.sb||(app&&typeof app.getSupabase==="function"?app.getSupabase():null);
  if(!sb||typeof sb.rpc!=="function"||!sb.auth)throw new Error("Le service VAlex est indisponible. Réessayez.");
  return sb;
}
function navigate(hash){
  var app=appApi();
  if(app&&typeof app.go==="function")app.go(hash);
  else location.hash=hash;
}
function notify(message,kind){
  var app=appApi();
  if(app&&typeof app.toast==="function")app.toast(message,kind||"info");
}
function ask(options){
  var app=appApi();
  if(app&&typeof app.ask==="function")return app.ask(options);
  return Promise.resolve(window.confirm(String(options.title||"VAlex")+"\n\n"+String(options.body||"").replace(/<[^>]*>/g," ")));
}
function number(value){
  var n=Number(value);
  return Number.isFinite(n)?new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n):"—";
}
function moneyFromCents(value){return number((Number(value)||0)/100)+" GDS";}
function errorMessage(error){return String(error&&(error.message||error.error_description)||"");}
function dateLabel(value){
  var date=new Date(value);
  return Number.isNaN(date.getTime())?"":new Intl.DateTimeFormat("fr-FR",{dateStyle:"long"}).format(date);
}
async function fetchOffers(){
  var result=await client().from("pro_plans")
    .select("code,side,shared,price_gds,base_capacity,max_capacity,days,inc_chat,inc_photo,quota_visual,quota_voice_min,active")
    .eq("active",true)
    .in("code",PLAN_CODES)
    .order("side",{ascending:true})
    .order("shared",{ascending:true});
  if(result.error)throw result.error;
  return Array.isArray(result.data)?result.data.filter(function(row){
    return PLAN_CODES.indexOf(row.code)!==-1&&(row.side==="seller"||row.side==="buyer");
  }):[];
}
function buildPlan(row){
  var seller=row.side==="seller";
  var shared=row.shared===true;
  var priceGds=Number(row.price_gds);
  var credits=Number(row.inc_chat||0)+(seller?Number(row.inc_photo||0):0);
  var capacity=Math.max(1,Number(row.base_capacity)||1);
  var maxCapacity=Math.max(capacity,Number(row.max_capacity)||capacity);
  return {
    code:row.code,side:row.side,shared:shared,
    name:"VAlex Pro "+(shared?"partagé":"individuel")+" — "+(seller?"Vendeur":"Acheteur"),
    category:seller?"Vendeur":"Acheteur",
    priceGds:priceGds,priceCents:Math.round(priceGds*100),
    duration:Math.max(1,Number(row.days)||30),
    capacity:capacity,maxCapacity:maxCapacity,credits:credits,
    visual:Math.max(0,Number(row.quota_visual)||0),
    voice:Math.max(0,Number(row.quota_voice_min)||0)
  };
}
function spec(label,value){return "<li><span>"+esc(label)+"</span><b>"+value+"</b></li>";}
function card(plan){
  var access=plan.shared?esc(plan.capacity)+" <span>membres inclus</span>":esc(plan.capacity);
  var rows=spec("Accès / membres inclus",access);
  if(plan.shared&&plan.maxCapacity>plan.capacity)rows+=spec("Capacité maximale avec extensions",esc(plan.maxCapacity));
  rows+=spec("Crédits IA inclus",esc(plan.credits));
  if(plan.visual>0)rows+=spec("Quota visuel",esc(plan.visual));
  if(plan.voice>0)rows+=spec("Quota vocal",esc(plan.voice)+" min");
  return '<article class="vpp-card" data-vpp-card="'+esc(plan.code)+'">'+
    '<span class="vpp-tag">VAlex Pro · '+esc(plan.category)+'</span>'+
    '<h2>'+esc(plan.name)+'</h2>'+
    '<p class="vpp-desc">'+(plan.shared?"Offre partagée pour travailler ou acheter à plusieurs.":"Offre personnelle pour un usage individuel.")+'</p>'+
    '<div class="vpp-price">'+esc(number(plan.priceGds))+' <small>GDS</small></div>'+
    '<p class="vpp-period"><span>Abonnement de</span> '+esc(plan.duration)+' <span>jours</span></p>'+
    '<ul class="vpp-spec">'+rows+'</ul>'+
    '<button class="vpp-buy" type="button" data-vpp-purchase="'+esc(plan.code)+'">Payer et activer</button>'+
    '</article>';
}
function setStatus(root,message,kind,retry){
  var status=root.querySelector("#vpp-status");
  if(!status)return;
  status.hidden=!message;
  status.dataset.kind=kind||"info";
  status.textContent=message||"";
  if(retry){
    var button=document.createElement("button");
    button.type="button";
    button.className="vpp-status-retry";
    button.textContent="Réessayer";
    button.addEventListener("click",function(){loadOffers(root);});
    status.appendChild(button);
  }
}
function setBusy(button,on,label){
  if(!button)return;
  if(on){
    if(!button.dataset.originalLabel)button.dataset.originalLabel=button.textContent;
    button.disabled=true;
    button.textContent=label||"Vérification...";
    button.setAttribute("aria-busy","true");
  }else{
    button.disabled=false;
    button.textContent=button.dataset.originalLabel||"Payer et activer";
    button.removeAttribute("aria-busy");
  }
}
async function openWalletForRecharge(missingCents){
  var accepted=await ask({
    title:"Solde insuffisant",
    body:"<p>Le solde disponible est inférieur au prix de cette offre.</p>"+(Number(missingCents)>0?"<p>Montant manquant : <strong>"+esc(moneyFromCents(missingCents))+"</strong>.</p>":"")+"<p>Vous pouvez recharger votre portefeuille VAlex avec les moyens proposés dans votre espace portefeuille.</p>",
    ok:"Recharger mon portefeuille",cancel:"Plus tard"
  });
  if(accepted)navigate("#/portefeuille");
}
async function loginPrompt(){
  var accepted=await ask({
    title:"Connexion requise",
    body:"Connectez-vous à votre compte VAlex pour souscrire à cette offre.",
    ok:"Se connecter",cancel:"Annuler"
  });
  if(accepted)navigate("#/compte");
}
async function shopPrompt(){
  var accepted=await ask({
    title:"Boutique requise",
    body:"Un abonnement VAlex Pro vendeur nécessite une boutique associée à votre compte. Créez d’abord votre boutique.",
    ok:"Créer ma boutique",cancel:"Plus tard"
  });
  if(accepted)navigate("#/ma-boutique");
}
async function subscribe(root,plan,button){
  if(purchaseInFlight||!plan||!button)return;
  purchaseInFlight=true;
  root.querySelectorAll("[data-vpp-purchase]").forEach(function(item){item.disabled=true;});
  setBusy(button,true,"Vérification du compte...");
  var completed=false;
  try{
    var sb=client();
    var authResult=await sb.auth.getUser();
    if(authResult.error)throw authResult.error;
    var user=authResult.data&&authResult.data.user;
    if(!user){await loginPrompt();return;}

    setBusy(button,true,"Vérification du portefeuille...");
    var walletResult=await sb.rpc("my_wallet");
    if(walletResult.error)throw new Error("Le portefeuille n’a pas pu être vérifié. Aucun débit n’a été lancé.");
    var available=Number(walletResult.data&&walletResult.data.available_cents);
    if(!Number.isSafeInteger(available)||available<0){
      throw new Error("Le solde disponible retourné par VAlex est invalide. Aucun débit n’a été lancé.");
    }
    var missing=plan.priceCents-available;
    if(missing>0){await openWalletForRecharge(missing);return;}

    var confirmed=await ask({
      title:"Confirmer votre abonnement VAlex Pro",
      body:"<div class=\"vpp-confirm\"><p><strong>Offre :</strong> "+esc(plan.name)+"</p>"+
        "<p><strong>Durée :</strong> "+esc(plan.duration)+" jours</p>"+
        "<p><strong>Prix :</strong> "+esc(moneyFromCents(plan.priceCents))+"</p>"+
        "<p><strong>Solde disponible :</strong> "+esc(moneyFromCents(available))+"</p>"+
        "<p>Après confirmation, le serveur VAlex débitera le prix de votre solde disponible et activera l’abonnement. Le paiement et l’activation sont exécutés ensemble.</p></div>",
      ok:"Payer et activer",cancel:"Annuler"
    });
    if(!confirmed)return;

    setBusy(button,true,"Paiement et activation...");
    var result=await sb.rpc("pro_subscribe_wallet",{p_plan:plan.code});
    if(result.error)throw result.error;
    var data=result.data;
    if(!data||data.ok!==true||!data.subscription_id){
      throw new Error("VAlex n’a pas confirmé l’activation de votre abonnement.");
    }

    var paid=Number(data.paid_cents);
    if(!Number.isSafeInteger(paid)||paid<0)paid=plan.priceCents;
    var expires=dateLabel(data.expires_at);
    var success="Abonnement activé : "+plan.name+". "+moneyFromCents(paid)+" ont été débités de votre portefeuille.";
    if(expires)success+=" Accès valable jusqu’au "+expires+".";
    setStatus(root,success,"success");
    button.textContent="Abonnement activé";
    button.disabled=true;
    button.dataset.completed="1";
    completed=true;
    notify(success,"success");

    var refreshed=await sb.rpc("my_wallet");
    if(!refreshed.error&&refreshed.data){
      var balanceNode=root.querySelector("#vpp-wallet-balance");
      if(balanceNode)balanceNode.textContent="Solde disponible après paiement : "+moneyFromCents(refreshed.data.available_cents);
    }
  }catch(error){
    var message=errorMessage(error);
    if(/no_shop|Créez d’abord votre boutique|créer d’abord votre boutique/i.test(message)){
      setStatus(root,"Créez votre boutique avant de souscrire à un forfait vendeur.","error");
      await shopPrompt();
    }else if(/already_subscribed|déjà ce plan Pro|deja ce plan Pro/i.test(message)){
      setStatus(root,"Cette offre est déjà active sur votre compte. Consultez votre espace VAlex Pro.","info");
      notify("Cette offre VAlex Pro est déjà active sur votre compte.","info");
    }else if(/solde insuffisant/i.test(message)){
      setStatus(root,"Votre solde a changé depuis sa vérification. Rechargez votre portefeuille avant de réessayer.","error");
      var currentMissing=0;
      try{
        var latestWallet=await client().rpc("my_wallet");
        var latestAvailable=Number(latestWallet.data&&latestWallet.data.available_cents);
        if(!latestWallet.error&&Number.isSafeInteger(latestAvailable)&&latestAvailable>=0){
          currentMissing=Math.max(0,plan.priceCents-latestAvailable);
        }
      }catch(_){}
      await openWalletForRecharge(currentMissing);
    }else if(/Connectez-vous|Accès refusé|auth/i.test(message)){
      setStatus(root,"Votre session doit être rétablie avant le paiement.","error");
      await loginPrompt();
    }else{
      setStatus(root,"Le paiement n’a pas abouti. Aucun abonnement ne doit être considéré comme actif. "+(message?message:"Réessayez."),"error");
      notify("Le paiement VAlex Pro n’a pas abouti. Vérifiez votre portefeuille avant de réessayer.","error");
    }
  }finally{
    purchaseInFlight=false;
    root.querySelectorAll("[data-vpp-purchase]").forEach(function(item){
      if(item.dataset.completed==="1")return;
      setBusy(item,false);
    });
    if(completed&&button)button.disabled=true;
  }
}
function renderGrid(root,selector,plans){
  var grid=root.querySelector(selector);
  var ordered=plans.slice().sort(function(a,b){return Number(a.shared)-Number(b.shared)});
  grid.innerHTML=ordered.length?ordered.map(card).join(""):'<p class="vpp-empty">Aucune offre disponible dans cette catégorie.</p>';
}
async function loadWalletPreview(root){
  try{
    var sb=client();
    var authResult=await sb.auth.getUser();
    if(authResult.error||!authResult.data||!authResult.data.user)return;
    var result=await sb.rpc("my_wallet");
    if(result.error||!result.data||!root.isConnected)return;
    var node=root.querySelector("#vpp-wallet-balance");
    if(node)node.textContent="Solde disponible : "+moneyFromCents(result.data.available_cents);
  }catch(_){}
}
async function loadOffers(root){
  var shopGrid=root.querySelector("#vpp-shop-grid");
  var buyerGrid=root.querySelector("#vpp-buy-grid");
  if(!shopGrid||!buyerGrid)return;
  shopGrid.innerHTML="";buyerGrid.innerHTML="";
  setStatus(root,"Chargement des offres VAlex Pro...","info");
  try{
    var rows=await fetchOffers();
    if(!rows.length){setStatus(root,"Aucune offre VAlex Pro n’est disponible actuellement.","info");return;}
    var plans=rows.map(buildPlan);
    renderGrid(root,"#vpp-shop-grid",plans.filter(function(plan){return plan.side==="seller"}));
    renderGrid(root,"#vpp-buy-grid",plans.filter(function(plan){return plan.side==="buyer"}));
    setStatus(root,"","info");
    root.querySelectorAll("[data-vpp-purchase]").forEach(function(button){
      button.addEventListener("click",function(){
        var plan=plans.find(function(item){return item.code===button.dataset.vppPurchase});
        subscribe(root,plan,button);
      });
    });
    loadWalletPreview(root);
  }catch(error){
    setStatus(root,"Impossible de charger les offres VAlex Pro. Vérifiez votre connexion puis réessayez.","error",true);
  }
}
function render(root){
  if(!root||root.dataset.ready==="1")return;
  root.dataset.ready="1";
  root.innerHTML='<section class="vpp" aria-labelledby="vpp-title">'+
    '<h1 id="vpp-title">VAlex Pro</h1>'+
    '<p class="vpp-lead">Choisissez l’offre qui correspond à votre usage.</p>'+
    '<div class="vpp-tabs" role="tablist" aria-label="Catégorie d’offre">'+
      '<button type="button" role="tab" aria-selected="true" aria-controls="vpp-shop" data-vpp-tab="shop">Pour ma boutique</button>'+
      '<button type="button" role="tab" aria-selected="false" aria-controls="vpp-buy" data-vpp-tab="buy">Pour mes achats</button>'+
    '</div>'+
    '<div class="vpp-wallet-panel">'+
      '<strong>Paiement par portefeuille VAlex</strong>'+
      '<p>Le prix est débité de votre solde disponible après votre confirmation.</p>'+
      '<p id="vpp-wallet-balance" aria-live="polite">Le solde sera vérifié avant chaque achat.</p>'+
      '<a href="#/portefeuille">Recharger mon portefeuille</a>'+
    '</div>'+
    '<div class="vpp-status" id="vpp-status" role="status" hidden></div>'+
    '<section id="vpp-shop" class="vpp-panel" role="tabpanel"><div class="vpp-grid" id="vpp-shop-grid"></div></section>'+
    '<section id="vpp-buy" class="vpp-panel" role="tabpanel" hidden><div class="vpp-grid" id="vpp-buy-grid"></div></section>'+
    '</section>';
  root.querySelectorAll("[data-vpp-tab]").forEach(function(button){
    button.addEventListener("click",function(){
      root.querySelectorAll("[data-vpp-tab]").forEach(function(tab){
        var active=tab===button;
        tab.setAttribute("aria-selected",String(active));
        root.querySelector("#"+tab.getAttribute("aria-controls")).hidden=!active;
      });
    });
  });
  loadOffers(root);
}
function apply(){
  if(location.hash.split("?")[0]!=="#/abonnement")return;
  var view=document.getElementById("view");
  if(!view)return;
  var mount=view.querySelector("#vpp-live-mount");
  if(!mount){
    view.innerHTML='<div id="vpp-live-mount"></div>';
    mount=view.querySelector("#vpp-live-mount");
  }
  render(mount);
}
window.addEventListener("hashchange",apply);
var view=document.getElementById("view");
if(view)new MutationObserver(function(){
  if(location.hash.split("?")[0]==="#/abonnement")apply();
}).observe(view,{childList:true,subtree:true});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",apply);
else apply();
})();
