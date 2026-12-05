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
/* Catalogue VAlex Pro : affichage public, sans table détaillée des coûts et sans transaction simulée. */
(function(){
"use strict";
var offers={
 seller_personal:{name:"VAlex Pro individuel — Vendeur",category:"boutique",price:"2 500",duration:30,access:"1",assistant:"300",photo:"150",visual:"0",voice:"60 min"},
 seller_shared:{name:"VAlex Pro partagé — Vendeur",category:"boutique",price:"10 000",duration:30,access:"5 membres inclus",max:"50",assistant:"750",photo:"150",visual:"0",voice:"0 min"},
 buyer_personal:{name:"VAlex Pro individuel — Acheteur",category:"achats",price:"1 500",duration:30,access:"1",assistant:"500",photo:"0",visual:"60",voice:"30 min"},
 buyer_shared:{name:"VAlex Pro partagé — Acheteur",category:"achats",price:"3 000",duration:30,access:"3 membres inclus",max:"50",assistant:"900",photo:"0",visual:"60",voice:"0 min"}
};
function esc(s){return String(s).replace(/[&<>"']/g,function(c){return({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]})}
function card(id,o){var shared=id.indexOf("shared")>-1;return '<article class="vpp-card"><span class="vpp-tag">VAlex Pro · '+(o.category==="boutique"?"Vendeur":"Acheteur")+'</span><h2>'+esc(o.name)+'</h2><p class="vpp-desc">'+(shared?"Offre partagée pour travailler ou acheter à plusieurs.":"Offre personnelle pour un usage individuel.")+'</p><div class="vpp-price">'+o.price+' <small>GDS</small></div><p class="vpp-period">Abonnement de '+o.duration+' jours</p><ul class="vpp-spec"><li>Accès / membres inclus <b>'+o.access+'</b></li>'+(shared?'<li>Capacité maximale <b>'+o.max+'</b></li>':'')+'<li>Crédits assistant <b>'+o.assistant+'</b></li><li>Crédits photo <b>'+o.photo+'</b></li><li>Quota visuel <b>'+o.visual+'</b></li><li>Quota vocal <b>'+o.voice+'</b></li></ul><button class="vpp-select" type="button" data-vpp-offer="'+id+'" aria-pressed="false">Sélectionner cette offre</button></article>'}
function render(root){
if(!root||root.dataset.ready==="1")return;root.dataset.ready="1";
root.innerHTML='<section class="vpp" aria-labelledby="vpp-title"><h1 id="vpp-title">VAlex Pro</h1><p class="vpp-lead">Choisissez l’offre qui correspond à votre usage.</p><div class="vpp-tabs" role="tablist" aria-label="Catégorie d’offre"><button type="button" role="tab" aria-selected="true" aria-controls="vpp-shop" data-vpp-tab="shop">Pour ma boutique</button><button type="button" role="tab" aria-selected="false" aria-controls="vpp-buy" data-vpp-tab="buy">Pour mes achats</button></div><section id="vpp-shop" class="vpp-panel" role="tabpanel"><div class="vpp-grid">'+card("seller_personal",offers.seller_personal)+card("seller_shared",offers.seller_shared)+'</div></section><section id="vpp-buy" class="vpp-panel" role="tabpanel" hidden><div class="vpp-grid">'+card("buyer_personal",offers.buyer_personal)+card("buyer_shared",offers.buyer_shared)+'</div></section><div class="vpp-selected" id="vpp-selected" hidden role="status"></div><div class="vpp-warning">Sélectionner une offre ne déclenche aucun paiement. Le parcours de paiement VAlex Pro n’est pas encore raccordé à cette page ; aucun débit ne sera lancé ici.</div></section>';
root.querySelectorAll("[data-vpp-tab]").forEach(function(b){b.addEventListener("click",function(){root.querySelectorAll("[data-vpp-tab]").forEach(function(t){var active=t===b;t.setAttribute("aria-selected",String(active));root.querySelector("#"+t.getAttribute("aria-controls")).hidden=!active})})});
root.querySelectorAll("[data-vpp-offer]").forEach(function(b){b.addEventListener("click",function(){var o=offers[b.dataset.vppOffer];root.querySelectorAll("[data-vpp-offer]").forEach(function(x){x.setAttribute("aria-pressed",String(x===b));x.textContent=x===b?"Offre sélectionnée":"Sélectionner cette offre"});var box=root.querySelector("#vpp-selected");box.hidden=false;box.innerHTML="<strong>Offre sélectionnée :</strong> "+esc(o.name)+" — "+o.price+" GDS pour "+o.duration+" jours. Cette action ne crée ni commande ni transaction."})});
}
function apply(){
if(location.hash.split("?")[0]!=="#/abonnement")return;
var view=document.getElementById("view");if(!view)return;
var mount=view.querySelector("#vpp-live-mount");
if(!mount){view.innerHTML='<div id="vpp-live-mount"></div>';mount=view.querySelector("#vpp-live-mount");}
render(mount);
}
window.addEventListener("hashchange",apply);
var view=document.getElementById("view");if(view)new MutationObserver(function(){if(location.hash.split("?")[0]==="#/abonnement")apply()}).observe(view,{childList:true,subtree:true});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",apply);else apply();
})();
