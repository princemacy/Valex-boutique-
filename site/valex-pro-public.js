/* Point d'entrée public VAlex Pro : les plans et le paiement sont gérés par les parcours serveur. */
(function(){
"use strict";
function render(root){
  if(!root || root.dataset.ready==="1") return;
  root.dataset.ready="1";
  root.innerHTML =
    '<section class="vpp" aria-labelledby="vpp-title">' +
      '<h1 id="vpp-title">VAlex Pro</h1>' +
      '<p class="vpp-lead">Choisissez l’espace correspondant à votre utilisation. Les offres et les conditions sont chargées depuis le serveur, pas depuis une liste de prix figée dans le navigateur.</p>' +
      '<div class="vpp-grid">' +
        '<article class="vpp-card"><span class="vpp-tag">VAlex Pro · Boutique</span><h2>Pro vendeur</h2>' +
          '<p class="vpp-desc">Outils et quotas destinés à la gestion de votre boutique et de vos ventes.</p>' +
          '<a class="vpp-select" href="#/va-pro-vendeur">Voir les offres vendeur</a></article>' +
        '<article class="vpp-card"><span class="vpp-tag">VAlex Pro · Achats</span><h2>Pro acheteur</h2>' +
          '<p class="vpp-desc">Outils et quotas destinés à vos achats et à votre espace acheteur.</p>' +
          '<a class="vpp-select" href="#/va-pro-acheteur">Voir les offres acheteur</a></article>' +
      '</div>' +
      '<p class="vpp-warning" role="status">Aucun paiement n’est déclenché depuis cette page. Le parcours sécurisé affiche les tarifs et le moyen de paiement réellement configurés. N’effectuez aucun transfert si les instructions officielles ne sont pas affichées.</p>' +
    '</section>';
}
function apply(){
  if(location.hash.split("?")[0] !== "#/abonnement") return;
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
function observe(){
  var view=document.getElementById("view");
  if(view && !view.dataset.vppObserver){
    view.dataset.vppObserver="1";
    new MutationObserver(function(){apply();}).observe(view,{childList:true,subtree:true});
  }
  apply();
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",observe,{once:true});
else observe();
})();
