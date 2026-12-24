/* Diagnostic temporaire de démarrage : affiche l'erreur sur l'écran du logo. À retirer une fois le blocage résolu. */
(function(){
"use strict";
function show(m){var b=document.getElementById("boot");if(!b||b.classList.contains("hidden"))return;var p=document.getElementById("va-diag");if(!p){p=document.createElement("pre");p.id="va-diag";p.style.cssText="position:fixed;left:8px;right:8px;bottom:8px;max-height:45vh;overflow:auto;background:#111;color:#fff;font:12px monospace;padding:8px;white-space:pre-wrap;z-index:99999";document.body.appendChild(p)}p.textContent+=m+"\n"}
window.addEventListener("error",function(e){show("ERREUR: "+e.message+" @ "+(e.filename||"")+":"+e.lineno)});
window.addEventListener("unhandledrejection",function(e){show("PROMESSE: "+(e.reason&&e.reason.message||e.reason))});
setTimeout(function(){
var t0=Date.now();
show("Toujours sur le logo après 8 s. supabase="+(!!window.supabase)+" sb="+(!!window.sb)+" protocole="+location.protocol);
try{fetch("https://amigpgmtbyfobbcjlave.supabase.co/auth/v1/health",{cache:"no-store"}).then(function(r){show("Supabase joignable : HTTP "+r.status+" en "+(Date.now()-t0)+" ms")}).catch(function(e){show("Supabase injoignable : "+e.message)})}catch(e){show("fetch : "+e.message)}
if(navigator.serviceWorker&&navigator.serviceWorker.getRegistrations){navigator.serviceWorker.getRegistrations().then(function(r){show("service workers : "+r.length)})}
},8000);
})();
/* VAlex Pro : catalogue public alimenté par la base et paiement explicite par portefeuille. */
(function(){
"use strict";
var PLAN_FIELDS = "code,side,shared,price_gds,base_capacity,max_capacity,days,inc_chat,inc_photo,quota_visual,quota_voice_min";

function esc(value){
  return String(value == null ? "" : value).replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });
}
function money(value){
  var amount=Number(value);
  if(!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("fr-HT",{maximumFractionDigits:2}).format(amount)+" GDS";
}
function sideLabel(plan){return plan.side==="seller"?"Vendeur":"Acheteur";}
function title(plan){return "VAlex Pro "+(plan.shared?"partagé":"individuel")+" — "+sideLabel(plan);}
function capacityLabel(plan){
  var count=Number(plan.base_capacity)||1;
  return plan.shared?count+" membres inclus":"1 compte";
}
function card(plan){
  var rows=[
    '<li>Accès / membres inclus <b>'+esc(capacityLabel(plan))+'</b></li>',
    '<li>Crédits assistant <b>'+esc(plan.inc_chat)+'</b></li>',
    '<li>Crédits photo <b>'+esc(plan.inc_photo)+'</b></li>',
    '<li>Quota visuel <b>'+esc(plan.quota_visual)+'</b></li>',
    '<li>Quota vocal <b>'+esc(plan.quota_voice_min)+' min</b></li>'
  ];
  if(plan.shared) rows.splice(1,0,'<li>Capacité maximale <b>'+esc(plan.max_capacity)+'</b></li>');
  return '<article class="vpp-card" data-vpp-side="'+esc(plan.side)+'">'+
    '<span class="vpp-tag">VAlex Pro · '+esc(sideLabel(plan))+'</span>'+
    '<h2>'+esc(title(plan))+'</h2>'+
    '<p class="vpp-desc">'+(plan.shared?"Offre partagée pour travailler ou acheter à plusieurs.":"Offre personnelle pour un usage individuel.")+'</p>'+
    '<div class="vpp-price">'+esc(money(plan.price_gds))+'</div>'+
    '<p class="vpp-period">Abonnement de '+esc(plan.days)+' jours</p>'+
    '<ul class="vpp-spec">'+rows.join("")+'</ul>'+
    '<button class="vpp-select" type="button" data-vpp-offer="'+esc(plan.code)+'" aria-pressed="false">Sélectionner cette offre</button>'+
  '</article>';
}
function supabaseClient(){
  var app=window.VAlexVideoApp;
  if(app&&typeof app.getSupabase==="function") return app.getSupabase();
  return window.sb||null;
}
function openWallet(){
  var wallet=window.VAlexBuyerWallet;
  if(wallet&&typeof wallet.render==="function"){
    wallet.render();
    return;
  }
  location.hash="#/portefeuille";
}
function friendlyError(error){
  var raw=String(error&&error.message||error||"");
  var lower=raw.toLowerCase();
  if(lower.includes("solde insuffisant")||lower.includes("rechargez votre portefeuille")){
    return {message:"Solde insuffisant. Rechargez votre portefeuille, puis revenez ici pour réessayer.",wallet:true};
  }
  if(lower.includes("no_shop")||lower.includes("créez d’abord votre boutique")){
    return {message:"Créez d’abord votre boutique pour souscrire à un plan VAlex Pro vendeur.",wallet:false};
  }
  if(lower.includes("already_subscribed")||lower.includes("déjà ce plan pro")){
    return {message:"Vous avez déjà un abonnement actif pour cette offre. Ouvrez votre espace pour le consulter.",wallet:false,already:true};
  }
  if(lower.includes("connectez-vous")){
    return {message:"Connectez-vous à votre compte VAlex avant de souscrire.",login:true};
  }
  return {message:"Le paiement n’a pas pu être confirmé. Vérifiez votre espace avant de réessayer.",wallet:false};
}
function render(root){
  if(!root||root.dataset.ready==="1") return;
  root.dataset.ready="1";
  root.innerHTML=
    '<section class="vpp" aria-labelledby="vpp-title">'+
      '<h1 id="vpp-title">VAlex Pro</h1>'+
      '<p class="vpp-lead">Choisissez l’offre qui correspond à votre usage.</p>'+
      '<div class="vpp-tabs" role="tablist" aria-label="Catégorie d’offre">'+
        '<button type="button" role="tab" aria-selected="true" aria-controls="vpp-shop" data-vpp-tab="shop">Pour ma boutique</button>'+
        '<button type="button" role="tab" aria-selected="false" aria-controls="vpp-buy" data-vpp-tab="buy">Pour mes achats</button>'+
      '</div>'+
      '<section id="vpp-shop" class="vpp-panel" role="tabpanel"><div class="vpp-grid" id="vpp-shop-grid"></div></section>'+
      '<section id="vpp-buy" class="vpp-panel" role="tabpanel" hidden><div class="vpp-grid" id="vpp-buy-grid"></div></section>'+
      '<div class="vpp-load-status" id="vpp-load-status" role="status" aria-live="polite">Chargement des offres…</div>'+
      '<div class="vpp-selected" id="vpp-selected" hidden role="region" aria-label="Offre sélectionnée"></div>'+
      '<div class="vpp-warning">Sélectionner une offre ne déclenche aucun paiement. Le débit commence uniquement après votre clic sur « Payer depuis mon portefeuille ».</div>'+
    '</section>';

  var loadStatus=root.querySelector("#vpp-load-status");
  var retry=function(){
    root.dataset.ready="0";
    render(root);
  };
  loadPlans(root,loadStatus,retry);
}
async function loadPlans(root,loadStatus,retry){
  try{
    var client=supabaseClient();
    if(!client||typeof client.from!=="function") throw new Error("catalogue_indisponible");
    var result=await client.from("pro_plans").select(PLAN_FIELDS).eq("active",true);
    if(result&&result.error) throw result.error;
    var plans=Array.isArray(result&&result.data)?result.data.filter(function(p){
      return p&&typeof p.code==="string"&&(p.side==="seller"||p.side==="buyer")&&Number.isFinite(Number(p.price_gds));
    }):[];
    plans.sort(function(a,b){
      if(a.side!==b.side) return a.side==="seller"?-1:1;
      if(!!a.shared!==!!b.shared) return a.shared?1:-1;
      return Number(a.price_gds)-Number(b.price_gds);
    });
    if(!plans.length) throw new Error("offres_indisponibles");

    root.querySelector("#vpp-shop-grid").innerHTML=plans.filter(function(p){return p.side==="seller";}).map(card).join("")||
      '<p class="vpp-empty">Aucune offre vendeur disponible pour le moment.</p>';
    root.querySelector("#vpp-buy-grid").innerHTML=plans.filter(function(p){return p.side==="buyer";}).map(card).join("")||
      '<p class="vpp-empty">Aucune offre acheteur disponible pour le moment.</p>';
    loadStatus.hidden=true;

    root.querySelectorAll("[data-vpp-tab]").forEach(function(button){
      button.addEventListener("click",function(){
        root.querySelectorAll("[data-vpp-tab]").forEach(function(tab){
          var active=tab===button;
          tab.setAttribute("aria-selected",String(active));
          root.querySelector("#"+tab.getAttribute("aria-controls")).hidden=!active;
        });
      });
    });

    var selected=null;
    function showSelection(plan){
      selected=plan;
      root.querySelectorAll("[data-vpp-offer]").forEach(function(button){
        var active=button.dataset.vppOffer===plan.code;
        button.setAttribute("aria-pressed",String(active));
        button.textContent=active?"Offre sélectionnée":"Sélectionner cette offre";
      });
      var box=root.querySelector("#vpp-selected");
      box.hidden=false;
      box.innerHTML=
        '<div class="vpp-selected-summary"><strong>Offre sélectionnée :</strong> '+esc(title(plan))+
        ' — '+esc(money(plan.price_gds))+' pour '+esc(plan.days)+' jours.</div>'+
        '<div class="vpp-selected-actions">'+
          '<button type="button" class="vpp-pay" id="vpp-pay">Payer depuis mon portefeuille</button>'+
          '<button type="button" class="vpp-wallet" id="vpp-wallet" hidden>Ouvrir mon portefeuille</button>'+
          '<button type="button" class="vpp-login" id="vpp-login" hidden>Se connecter</button>'+
        '</div>'+
        '<p class="vpp-feedback" id="vpp-feedback" role="status" aria-live="polite"></p>';
      root.querySelector("#vpp-pay").addEventListener("click",function(){paySelected(plan);});
      root.querySelector("#vpp-wallet").addEventListener("click",openWallet);
      root.querySelector("#vpp-login").addEventListener("click",function(){location.hash="#/compte";});
    }
    root.querySelectorAll("[data-vpp-offer]").forEach(function(button){
      button.addEventListener("click",function(){
        var plan=plans.find(function(item){return item.code===button.dataset.vppOffer;});
        if(plan) showSelection(plan);
      });
    });

    var paying=false;
    async function paySelected(plan){
      if(paying||!selected||selected.code!==plan.code) return;
      var button=root.querySelector("#vpp-pay");
      var feedback=root.querySelector("#vpp-feedback");
      var walletButton=root.querySelector("#vpp-wallet");
      var loginButton=root.querySelector("#vpp-login");
      if(!button||!feedback) return;
      paying=true;
      button.disabled=true;
      button.textContent="Paiement en cours…";
      feedback.textContent="";
      walletButton.hidden=true;
      loginButton.hidden=true;
      try{
        var client=supabaseClient();
        if(!client||typeof client.rpc!=="function") throw new Error("paiement_indisponible");
        var response=await client.rpc("pro_subscribe_wallet",{p_plan:plan.code});
        if(response&&response.error) throw response.error;
        if(!response||!response.data||response.data.ok!==true) {
          throw new Error(response&&response.data&&response.data.error||"paiement_non_confirme");
        }
        var dashboard=plan.side==="seller"?"#/tableau-de-bord":"#/compte";
        var returnLabel=plan.side==="seller"?"Ouvrir mon espace vendeur":"Ouvrir mon compte acheteur";
        var box=root.querySelector("#vpp-selected");
        box.innerHTML=
          '<div class="vpp-success" role="status" aria-live="polite">'+
            '<strong>Abonnement VAlex Pro activé.</strong>'+
            '<p>'+esc(title(plan))+' est actif pour '+esc(plan.days)+' jours.</p>'+
            '<button type="button" id="vpp-return">'+returnLabel+'</button>'+
          '</div>';
        root.querySelector("#vpp-return").addEventListener("click",function(){location.hash=dashboard;});
      }catch(error){
        var friendly=friendlyError(error);
        feedback.textContent=friendly.message;
        if(friendly.wallet) walletButton.hidden=false;
        if(friendly.login) loginButton.hidden=false;
        if(friendly.already){
          var returnButton=document.createElement("button");
          returnButton.type="button";
          returnButton.textContent=plan.side==="seller"?"Ouvrir mon espace vendeur":"Ouvrir mon compte acheteur";
          returnButton.addEventListener("click",function(){location.hash=plan.side==="seller"?"#/tableau-de-bord":"#/compte";});
          root.querySelector("#vpp-selected").appendChild(returnButton);
        }
      }finally{
        paying=false;
        if(root.querySelector("#vpp-pay")){
          root.querySelector("#vpp-pay").disabled=false;
          root.querySelector("#vpp-pay").textContent="Payer depuis mon portefeuille";
        }
      }
    }
  }catch(error){
    loadStatus.textContent="Impossible de charger les offres VAlex Pro. Vérifiez votre connexion puis réessayez.";
    loadStatus.hidden=false;
    var retryButton=document.createElement("button");
    retryButton.type="button";
    retryButton.textContent="Réessayer";
    retryButton.addEventListener("click",retry);
    loadStatus.appendChild(retryButton);
  }
}
function apply(){
  if(location.hash.split("?")[0]!=="#/abonnement") return;
  var view=document.getElementById("view");
  if(!view) return;
  var mount=view.querySelector("#vpp-live-mount");
  if(!mount){
    view.innerHTML='<div id="vpp-live-mount"></div>';
    mount=view.querySelector("#vpp-live-mount");
  }
  render(mount);
}
window.addEventListener("hashchange",apply);
var view=document.getElementById("view");
if(view)new MutationObserver(function(){if(location.hash.split("?")[0]==="#/abonnement")apply();}).observe(view,{childList:true,subtree:true});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",apply);else apply();
})();