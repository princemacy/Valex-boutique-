/* Catalogue VAlex Pro : lecture des forfaits actifs, sans transaction depuis cette page. */
(function(){
"use strict";
var PLAN_CODES=["seller_personal","seller_shared","buyer_personal","buyer_shared"];
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]})}
function formatNumber(value){var n=Number(value);return Number.isFinite(n)?new Intl.NumberFormat("fr-FR",{maximumFractionDigits:2}).format(n):"—"}
function getClient(){
  var client=window.sb;
  if(!client&&window.VAlexVideoApp&&typeof window.VAlexVideoApp.getSupabase==="function")client=window.VAlexVideoApp.getSupabase();
  if(!client||typeof client.from!=="function")throw new Error("Service de données indisponible.");
  return client;
}
async function fetchOffers(){
  var result=await getClient().from("pro_plans")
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
  var credits=Number(row.inc_chat||0)+(seller?Number(row.inc_photo||0):0);
  var baseCapacity=Math.max(1,Number(row.base_capacity)||1);
  var maxCapacity=Math.max(baseCapacity,Number(row.max_capacity)||baseCapacity);
  return {
    code:row.code,side:row.side,shared:shared,
    name:"VAlex Pro "+(shared?"partagé":"individuel")+" — "+(seller?"Vendeur":"Acheteur"),
    category:seller?"Vendeur":"Acheteur",
    price:formatNumber(row.price_gds),
    duration:Math.max(1,Number(row.days)||30),
    baseCapacity:baseCapacity,maxCapacity:maxCapacity,credits:credits,
    visual:Math.max(0,Number(row.quota_visual)||0),
    voice:Math.max(0,Number(row.quota_voice_min)||0)
  };
}
function spec(label,value){return "<li><span>"+esc(label)+"</span><b>"+value+"</b></li>"}
function card(plan){
  var access=plan.shared
    ?"<span>"+esc(plan.baseCapacity)+"</span> <span>membres inclus</span>"
    :esc(plan.baseCapacity);
  var rows=spec("Accès / membres inclus",access);
  if(plan.shared&&plan.maxCapacity>plan.baseCapacity){
    rows+=spec("Capacité maximale avec extensions",esc(plan.maxCapacity));
  }
  rows+=spec("Crédits IA inclus",esc(plan.credits));
  if(plan.visual>0)rows+=spec("Quota visuel",esc(plan.visual));
  if(plan.voice>0)rows+=spec("Quota vocal",esc(plan.voice)+" min");
  return '<article class="vpp-card"><span class="vpp-tag">VAlex Pro · '+esc(plan.category)+'</span>'+
    '<h2>'+esc(plan.name)+'</h2>'+
    '<p class="vpp-desc">'+(plan.shared?"Offre partagée pour travailler ou acheter à plusieurs.":"Offre personnelle pour un usage individuel.")+'</p>'+
    '<div class="vpp-price">'+esc(plan.price)+' <small>GDS</small></div>'+
    '<p class="vpp-period"><span>Abonnement de</span> '+esc(plan.duration)+' <span>jours</span></p>'+
    '<ul class="vpp-spec">'+rows+'</ul>'+
    '<button class="vpp-select" type="button" data-vpp-offer="'+esc(plan.code)+'" aria-pressed="false">Sélectionner cette offre</button></article>';
}
function renderGrid(root,selector,plans){
  var grid=root.querySelector(selector);
  var ordered=plans.slice().sort(function(a,b){return Number(a.shared)-Number(b.shared)});
  grid.innerHTML=ordered.map(card).join("");
}
function setStatus(root,message,retry){
  var status=root.querySelector("#vpp-status");
  status.hidden=false;
  status.innerHTML=esc(message)+(retry?'<button class="vpp-select vpp-retry" type="button">Réessayer</button>':"");
  var button=status.querySelector(".vpp-retry");
  if(button)button.addEventListener("click",function(){loadOffers(root)});
}
function bindSelection(root,plans){
  var byCode=Object.create(null);
  plans.forEach(function(plan){byCode[plan.code]=plan});
  root.querySelectorAll("[data-vpp-offer]").forEach(function(button){
    button.addEventListener("click",function(){
      var plan=byCode[button.dataset.vppOffer];
      if(!plan)return;
      root.querySelectorAll("[data-vpp-offer]").forEach(function(other){
        var selected=other===button;
        other.setAttribute("aria-pressed",String(selected));
        other.textContent=selected?"Offre sélectionnée":"Sélectionner cette offre";
      });
      var box=root.querySelector("#vpp-selected");
      box.hidden=false;
      box.innerHTML="<strong>Offre sélectionnée :</strong> "+esc(plan.name)+
        "<div>"+esc(plan.price)+" GDS · <span>Abonnement de</span> "+esc(plan.duration)+" <span>jours</span></div>"+
        "<p>Cette action ne crée ni commande ni transaction.</p>";
    });
  });
}
async function loadOffers(root){
  var shopGrid=root.querySelector("#vpp-shop-grid");
  var buyerGrid=root.querySelector("#vpp-buy-grid");
  shopGrid.innerHTML="";buyerGrid.innerHTML="";
  root.querySelector("#vpp-selected").hidden=true;
  setStatus(root,"Chargement des offres...",false);
  try{
    var rows=await fetchOffers();
    if(!rows.length){setStatus(root,"Aucune offre disponible actuellement.",false);return;}
    var plans=rows.map(buildPlan);
    renderGrid(root,"#vpp-shop-grid",plans.filter(function(plan){return plan.side==="seller"}));
    renderGrid(root,"#vpp-buy-grid",plans.filter(function(plan){return plan.side==="buyer"}));
    root.querySelector("#vpp-status").hidden=true;
    bindSelection(root,plans);
  }catch(error){
    setStatus(root,"Impossible de charger les offres Pro. Réessayez.",true);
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
    '<div class="vpp-selected vpp-status" id="vpp-status" role="status">Chargement des offres...</div>'+
    '<section id="vpp-shop" class="vpp-panel" role="tabpanel"><div class="vpp-grid" id="vpp-shop-grid"></div></section>'+
    '<section id="vpp-buy" class="vpp-panel" role="tabpanel" hidden><div class="vpp-grid" id="vpp-buy-grid"></div></section>'+
    '<div class="vpp-selected" id="vpp-selected" hidden role="status"></div>'+
    '<div class="vpp-warning">Sélectionner une offre ne déclenche aucun paiement. Le parcours de paiement VAlex Pro n’est pas encore raccordé à cette page ; aucun débit ne sera lancé ici.</div>'+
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
  var view=document.getElementById("view");if(!view)return;
  var mount=view.querySelector("#vpp-live-mount");
  if(!mount){view.innerHTML='<div id="vpp-live-mount"></div>';mount=view.querySelector("#vpp-live-mount")}
  render(mount);
}
window.addEventListener("hashchange",apply);
var view=document.getElementById("view");
if(view)new MutationObserver(function(){if(location.hash.split("?")[0]==="#/abonnement")apply()}).observe(view,{childList:true,subtree:true});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",apply);else apply();
})();
