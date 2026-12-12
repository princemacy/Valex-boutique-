// VAlex — espace partenaire raccordé au contrat vendeur/partenaire réellement déployé.
import * as API from "./influencer-api.js";
const PARTNER_ROUTE = "#/espace-partenaire";
const INVITE_ROUTE = "#/invitation-partenaire";
const TOKEN_KEY = "valex_seller_partner_invitation";
const PERMISSION_LABELS = Object.freeze({
  "products.read":"Consulter le catalogue",
  "products.create":"Créer des produits",
  "products.update":"Modifier les produits",
  "products.delete":"Supprimer les produits",
  "media.manage":"Gérer les photos des produits",
  "metrics.views":"Voir les statistiques de vues",
  "orders.read":"Voir les commandes sans montants",
  "orders.customer_name":"Voir le nom du client",
  "shop.content.update":"Modifier le contenu public de la boutique"
});
function readToken(){try{return sessionStorage.getItem(TOKEN_KEY)||"";}catch{return "";}}
function storeToken(value){try{if(value)sessionStorage.setItem(TOKEN_KEY,value);else sessionStorage.removeItem(TOKEN_KEY);}catch{}}
const state={user:null,dashboard:null,invitations:[],shops:[],ownedShops:[],renewals:[],partnerCommissions:[],sellerCommissions:[],loading:false,error:"",notice:"",token:readToken()};
function el(tag,text="",cls=""){const n=document.createElement(tag);if(text!=="")n.textContent=text;if(cls)n.className=cls;return n;}
function btn(text,cls,action){const n=el("button",text,cls);n.type="button";n.addEventListener("click",action);return n;}
function msg(text,kind="info"){const n=el("p",text,`influencer-message influencer-message--${kind}`);n.setAttribute("role",kind==="error"?"alert":"status");return n;}
function card(title,description=""){const section=el("section","","card influencer-card"),head=el("div","","card__h"),body=el("div","","card__b");head.appendChild(el("h2",title,"t-h3"));section.append(head,body);if(description)body.appendChild(el("p",description,"t-sub"));return{section,body};}
function head(title,subtitle){const h=el("header","","phead influencer-head"),t=el("div","","phead__t");t.append(el("h1",title),el("p",subtitle));h.appendChild(t);return h;}
function dateLabel(value){if(!value)return"—";const d=new Date(value);return Number.isNaN(d.getTime())?"—":d.toLocaleString("fr-FR");}
function statusLabel(value){return({pending:"En attente",accepted:"Acceptée",declined:"Refusée",cancelled:"Annulée",expired:"Expirée",active:"Actif",suspended:"Suspendu",revoked:"Révoqué",renewed:"Renouvelé"})[value]||"Statut inconnu";}
function money(cents){return cents!==null&&cents!==undefined&&cents!==""&&Number.isSafeInteger(Number(cents))&&Number(cents)>=0?(Number(cents)/100).toLocaleString("fr-HT",{minimumFractionDigits:2,maximumFractionDigits:2})+" GDS":"—";}
function setError(error){state.error=error?.message||"Le service partenaire n’a pas confirmé l’opération.";state.notice="";}
function partnerPage(title,subtitle){const page=el("div","","page influencer-page");page.appendChild(head(title,subtitle));if(state.error)page.appendChild(msg(state.error,"error"));if(state.notice)page.appendChild(msg(state.notice,"success"));if(state.loading)page.appendChild(msg("Chargement des données VAlex…"));page.appendChild(btn("← Tableau de bord partenaire","btn btn--sm",()=>{location.hash=PARTNER_ROUTE;}));return page;}
function navCard(host,title,description,path){const c=card(title,description);c.body.appendChild(btn("Ouvrir la page →","btn btn--pri",()=>{location.hash=path;}));host.appendChild(c.section);}
function route(){
  let hash=String(location.hash||"");
  if(hash.startsWith("#/espace-partenaires"))hash=hash.replace("#/espace-partenaires",PARTNER_ROUTE);
  if(hash==="#/acces-delegues")hash=PARTNER_ROUTE+"/boutiques";
  if(hash.startsWith("#/invitation-partenaire?")){
    try{state.token=new URLSearchParams(hash.slice(hash.indexOf("?")+1)).get("token")||readToken();}catch{state.token=readToken();}
    if(state.token)storeToken(state.token);
    history.replaceState(null,"",location.pathname+location.search+INVITE_ROUTE);
    return INVITE_ROUTE;
  }
  if(hash===INVITE_ROUTE&&!state.token)state.token=readToken();
  return hash===PARTNER_ROUTE||hash.startsWith(PARTNER_ROUTE+"/")||hash===INVITE_ROUTE?hash:"";
}
async function refreshPartner(){
  state.loading=true;state.error="";renderPartner();
  try{
    const [user,dashboard,invitations,shops,ownedShops,renewals,partnerCommissions,sellerCommissions]=await Promise.all([
      API.currentUser(),API.loadDashboard(),API.loadInvitations(),API.loadAccompaniedShops(),API.loadOwnedShops(),API.loadRenewalRequests(),API.loadCommissionHistory("partner"),API.loadCommissionHistory("seller")
    ]);
    state.user=user;state.dashboard=dashboard;state.invitations=invitations;state.shops=shops;state.ownedShops=ownedShops;state.renewals=renewals;state.partnerCommissions=partnerCommissions;state.sellerCommissions=sellerCommissions;
  }catch(error){setError(error);}
  finally{state.loading=false;renderPartner();}
}
function renderDashboard(page){
  page.appendChild(head("ESPACE PARTENAIRE","Vue d’ensemble de vos invitations, contrats, commissions et renouvellements."));
  if(state.error)page.appendChild(msg(state.error,"error"));if(state.notice)page.appendChild(msg(state.notice,"success"));if(state.loading)page.appendChild(msg("Chargement des données VAlex…"));
  const d=state.dashboard||{},inv=d.invitations||{},agreements=d.agreements||{};
  const stats=el("div","","stats influencer-stats");
  [["Invitations envoyées",inv.sent],["Invitations en attente",inv.pending],["Invitations acceptées",inv.accepted],["Contrats actifs comme partenaire",agreements.active_partner],["Contrats actifs comme vendeur",agreements.active_seller],["Contrats expirant sous 30 jours",agreements.expiring_30_days]].forEach(([label,value])=>{const m=el("div","","influencer-metric");m.append(el("strong",value==null?"—":String(value)),el("span",label));stats.appendChild(m);});
  page.appendChild(stats);
  const nav=card("Navigation","Chaque rubrique s’ouvre dans une page distincte.");
  navCard(nav.body,"Envoyer une invitation","Choisir une boutique et inviter un partenaire par email.",PARTNER_ROUTE+"/inviter");
  navCard(nav.body,"Mes invitations","Voir les statuts email, renvoyer ou annuler une invitation.",PARTNER_ROUTE+"/invitations");
  navCard(nav.body,"Mes contrats et boutiques","Consulter les accords, permissions, suspensions et révocations.",PARTNER_ROUTE+"/boutiques");
  navCard(nav.body,"Mes commissions","Consulter les commissions et les frais partenaires issus du serveur.",PARTNER_ROUTE+"/commissions");
  navCard(nav.body,"Renouvellements","Répondre aux demandes ou suivre les renouvellements.",PARTNER_ROUTE+"/renouvellements");
  page.appendChild(nav.section);
}
function renderInviteForm(page){
  const c=card("Nouvelle invitation","Le propriétaire choisit la boutique. Le backend crée un lien unique valable 72 heures puis déclenche l’email.");
  const form=el("form","","influencer-form"),shopLabel=el("label","Boutique concernée"),shop=el("select"),emailLabel=el("label","Adresse email du partenaire"),email=el("input");
  shopLabel.htmlFor="partnerShop";shop.id="partnerShop";shop.required=true;
  shop.appendChild(new Option("Choisir une boutique",""));
  for(const item of state.ownedShops){const option=new Option(item.name||"Boutique",item.id);shop.appendChild(option);}
  emailLabel.htmlFor="partnerEmail";email.id="partnerEmail";Object.assign(email,{type:"email",required:true,maxLength:254,autocomplete:"email",placeholder:"partenaire@exemple.ht"});
  const submit=el("button","Envoyer l’invitation","btn btn--pri");submit.type="submit";submit.disabled=!state.ownedShops.length;
  form.append(shopLabel,shop,emailLabel,email,submit);
  form.addEventListener("submit",async e=>{e.preventDefault();if(!form.reportValidity())return;submit.disabled=true;submit.textContent="Création et envoi…";try{await API.sendInvitation(email.value,shop.value);state.notice="Invitation créée. Le fournisseur email a accepté la demande d’envoi; la livraison doit être vérifiée séparément.";state.error="";await refreshPartner();location.hash=PARTNER_ROUTE+"/invitations";}catch(error){setError(error);submit.disabled=false;submit.textContent="Réessayer";page.prepend(msg(state.error,"error"));}});
  c.body.appendChild(form);
  if(!state.ownedShops.length)c.body.appendChild(msg("Aucune boutique appartenant à votre compte n’a été renvoyée par Supabase. L’envoi reste désactivé.","info"));
  page.appendChild(c.section);
}
function renderInvitations(page){
  page.appendChild(btn("＋ Nouvelle invitation","btn btn--pri",()=>{location.hash=PARTNER_ROUTE+"/inviter";}));
  const c=card("Historique des invitations");
  if(!state.invitations.length)c.body.appendChild(msg("Aucune invitation renvoyée par le serveur.","empty"));
  const list=el("ul","","influencer-list");
  for(const invite of state.invitations){
    const row=el("li","","influencer-row"),main=el("div","","influencer-row__main");
    const shop=invite.shops?.name||state.ownedShops.find(x=>x.id===invite.shop_id)?.name||"Boutique";
    main.append(el("strong",invite.invited_email),el("span",shop),el("span",statusLabel(invite.status)+" · Email : "+(invite.email_status||"inconnu")),el("span",`Créée le ${dateLabel(invite.created_at)} · expire le ${dateLabel(invite.expires_at)}`,"t-small"));
    if(invite.email_error)main.appendChild(msg(invite.email_error,"error"));
    row.appendChild(main);
    if(invite.status==="pending"){
      row.appendChild(btn("Renvoyer","btn btn--sm",async()=>{try{await API.resendInvitation(invite);state.notice="Nouvelle invitation envoyée; l’ancienne invitation en attente est invalidée par le backend.";state.error="";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
      row.appendChild(btn("Annuler","btn btn--sm btn--danger",async()=>{if(!confirm("Annuler cette invitation ?"))return;try{await API.cancelInvitation(invite.id);state.notice="Invitation annulée par le serveur.";state.error="";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
    }
    if(invite.email_message_id||["accepted_by_provider","sent","delivered","opened","clicked","deferred","soft_bounce","hard_bounce","blocked","spam","invalid","error"].includes(invite.email_status)){
      row.appendChild(btn("Vérifier la livraison","btn btn--sm",async()=>{try{const result=await API.checkInvitationEmailStatus(invite.id);state.notice="Statut email vérifié : "+(result.email_status||"inconnu")+(result.delivery_confirmed?" (livraison confirmée).":" (livraison non confirmée).");state.error="";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
    }
    list.appendChild(row);
  }
  c.body.appendChild(list);page.appendChild(c.section);
}
function renderShops(page){
  const c=card("Contrats et boutiques","Les droits sont lus depuis les accords VAlex. Les modifications passent exclusivement par les RPC serveur.");
  if(!state.shops.length)c.body.appendChild(msg("Aucun contrat renvoyé par le serveur.","empty"));
  const list=el("ul","","influencer-list");
  for(const agreement of state.shops){
    const row=el("li","","influencer-row"),main=el("div","","influencer-row__main");
    main.append(el("strong",agreement.shop_name||"Boutique"),statusLabel(agreement.status),el("span",`Commission contractuelle : ${agreement.commission_rate_bps==null?"—":(Number(agreement.commission_rate_bps)/100).toFixed(2)+" %"} · Durée : ${agreement.term_days??"—"} jours`),el("span",`Fin : ${dateLabel(agreement.ends_at)}`,"t-small"));
    row.append(main,btn("Ouvrir le contrat →","btn btn--sm",()=>{location.hash=PARTNER_ROUTE+"/accord/"+agreement.id;}));list.appendChild(row);
  }
  c.body.appendChild(list);page.appendChild(c.section);
}
function renderAgreement(page,id){
  const agreement=state.shops.find(x=>x.id===id);
  if(!agreement){page.appendChild(msg("Contrat introuvable dans les données renvoyées par le serveur.","error"));return;}
  const isSeller=state.user?.id===agreement.seller_id,active=agreement.status==="active";
  const c=card(agreement.shop_name||"Boutique","Détails du contrat de partenariat.");
  c.body.append(statusLabel(agreement.status));
  c.body.append(el("p",`Commission : ${agreement.commission_rate_bps==null?"—":(Number(agreement.commission_rate_bps)/100).toFixed(2)+" %"} · Durée : ${agreement.term_days??"—"} jours · Version : ${agreement.contract_version||"—"}`));
  c.body.append(el("p",`Début : ${dateLabel(agreement.starts_at)} · Fin : ${dateLabel(agreement.ends_at)}`));
  c.body.append(el("p",isSeller?"Vous êtes le propriétaire de cette boutique.":"Vous êtes le partenaire de cette boutique."));
  const permissions=Array.isArray(agreement.permissions)?agreement.permissions:[];
  const panel=card("Permissions actuellement accordées","Les changements sont enregistrés par VAlex et validés côté serveur.");
  const checks=[];
  for(const [key,label] of Object.entries(PERMISSION_LABELS)){const wrap=el("label","","check influencer-permission"),input=el("input");input.type="checkbox";input.checked=permissions.includes(key);input.disabled=!isSeller||!active;wrap.append(input,el("span",label));checks.push([key,input]);panel.body.appendChild(wrap);}
  if(isSeller&&active)panel.body.appendChild(btn("Enregistrer les permissions","btn btn--pri",async()=>{const next=checks.filter(([,input])=>input.checked).map(([key])=>key);try{await API.updateShopPermissions(agreement.id,next);state.notice="Permissions enregistrées par le serveur.";state.error="";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
  if(!isSeller)panel.body.appendChild(msg("Seul le propriétaire peut modifier les permissions. Les droits restent limités par le contrat et le backend.","info"));
  c.body.appendChild(panel.section);
  if(isSeller){
    if(active)c.body.appendChild(btn("Suspendre le contrat","btn btn--sm btn--danger",async()=>{const reason=prompt("Raison de suspension (5 à 500 caractères) :");if(!reason)return;try{await API.suspendAgreement(agreement.id,reason);state.notice="Contrat suspendu par le serveur.";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
    if(agreement.status==="suspended")c.body.appendChild(btn("Reprendre le contrat","btn btn--sm btn--pri",async()=>{try{await API.resumeAgreement(agreement.id);state.notice="Contrat repris par le serveur.";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
    if(active||agreement.status==="suspended")c.body.appendChild(btn("Révoquer le contrat","btn btn--sm btn--danger",async()=>{if(!confirm("Révoquer définitivement les permissions de ce partenaire ?"))return;const reason=prompt("Motif de révocation (facultatif) :")||"Révocation demandée par le propriétaire";try{await API.revokeShopDelegation(agreement.id,true,reason);state.notice="Révocation confirmée par le serveur.";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
    const nearEnd=agreement.status==="expired"||(agreement.status==="active"&&new Date(agreement.ends_at).getTime()<=Date.now()+30*86400000);
    if(nearEnd)c.body.appendChild(btn("Demander un renouvellement","btn btn--sm btn--pri",async()=>{try{await API.requestRenewal(agreement.id);state.notice="Demande de renouvellement créée.";await refreshPartner();location.hash=PARTNER_ROUTE+"/renouvellements";}catch(error){setError(error);renderPartner();}}));
  }
  page.appendChild(c.section);
}
function renderCommissions(page){
  const d=state.dashboard?.commissions||{};
  const totals=card("Synthèse des commissions","Montants issus du résumé Supabase, sans calcul de commission côté navigateur.");
  const grid=el("div","","stats influencer-stats");
  for(const [label,value] of [["Commissions partenaires en attente",d.partner_pending_cents],["Commissions partenaires nettes",d.partner_net_cents],["Commissions créditées",d.partner_credited_cents],["Coût partenaire côté vendeur",d.seller_partner_cost_cents],["Coût vendeur en attente",d.seller_partner_pending_cents],["Dette de remboursement partenaire",d.partner_refund_debt_cents]]){const m=el("div","","influencer-metric");m.append(el("strong",money(value)),el("span",label));grid.appendChild(m);}
  totals.body.appendChild(grid);page.appendChild(totals.section);
  const history=card("Historique des commissions partenaire");
  if(!state.partnerCommissions.length)history.body.appendChild(msg("Aucune commission renvoyée par le serveur.","empty"));
  const list=el("ul","","influencer-list");
  for(const row of state.partnerCommissions){const item=el("li","","influencer-row");item.append(el("div",`${row.shop_name||"Boutique"} · ${statusLabel(row.status)} · ${money(row.net_cents)}`,"influencer-row__main"),el("span",dateLabel(row.created_at),"t-small"));list.appendChild(item);}
  history.body.appendChild(list);page.appendChild(history.section);
}
function renderRenewals(page){
  const c=card("Demandes de renouvellement","Les demandes sont initiées par le propriétaire et décidées par le partenaire.");
  if(!state.renewals.length)c.body.appendChild(msg("Aucune demande de renouvellement.","empty"));
  const list=el("ul","","influencer-list");
  for(const request of state.renewals){const row=el("li","","influencer-row"),main=el("div","","influencer-row__main");main.append(el("strong",request.shop_name||"Boutique"),statusLabel(request.status),el("span",`Expire le ${dateLabel(request.expires_at)}`,"t-small"));row.appendChild(main);
    if(request.seller_id===state.user?.id&&request.status==="pending"){
      row.appendChild(btn("Annuler la demande","btn btn--sm btn--danger",async()=>{if(!confirm("Annuler cette demande de renouvellement ?"))return;try{await API.cancelRenewal(request.id);state.notice="Demande de renouvellement annulée.";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
    }
    if(request.partner_id===state.user?.id&&request.status==="pending"){
      row.appendChild(btn("Accepter","btn btn--sm btn--pri",async()=>{try{await API.decideRenewal(request.id,true);state.notice="Renouvellement accepté.";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
      row.appendChild(btn("Refuser","btn btn--sm btn--danger",async()=>{if(!confirm("Refuser ce renouvellement ?"))return;try{await API.decideRenewal(request.id,false);state.notice="Renouvellement refusé.";await refreshPartner();}catch(error){setError(error);renderPartner();}}));
    }
    list.appendChild(row);
  }
  c.body.appendChild(list);page.appendChild(c.section);
}
function renderPartner(){
  const host=document.getElementById("view");if(!host)return;
  const hash=String(location.hash||PARTNER_ROUTE).startsWith("#/espace-partenaires")?String(location.hash).replace("#/espace-partenaires",PARTNER_ROUTE):String(location.hash||PARTNER_ROUTE);
  const detail=hash.match(/^#\/espace-partenaire\/accord\/([0-9a-f-]{36})$/i);
  let page;
  if(hash===PARTNER_ROUTE){page=el("div","","page influencer-page");renderDashboard(page);}
  else if(hash===PARTNER_ROUTE+"/inviter"){page=partnerPage("ENVOYER UNE INVITATION","Inviter un partenaire pour l’une de vos boutiques.");renderInviteForm(page);}
  else if(hash===PARTNER_ROUTE+"/invitations"){page=partnerPage("MES INVITATIONS","Suivre l’envoi, la livraison, le renvoi et l’annulation.");renderInvitations(page);}
  else if(hash===PARTNER_ROUTE+"/boutiques"){page=partnerPage("MES CONTRATS ET BOUTIQUES","Consulter les contrats et leurs permissions.");renderShops(page);}
  else if(hash===PARTNER_ROUTE+"/commissions"){page=partnerPage("MES COMMISSIONS","Consulter les montants et l’historique confirmés par Supabase.");renderCommissions(page);}
  else if(hash===PARTNER_ROUTE+"/renouvellements"){page=partnerPage("RENOUVELLEMENTS","Suivre les demandes de prolongation du contrat.");renderRenewals(page);}
  else if(detail){page=partnerPage("DÉTAIL DU CONTRAT","Permissions, état, suspension, révocation et renouvellement.");renderAgreement(page,detail[1]);}
  else{page=partnerPage("PAGE INTROUVABLE","Cette rubrique partenaire n’existe pas.");}
  host.replaceChildren(page);
}
function renderInvitation(){
  const host=document.getElementById("view");if(!host)return;
  const page=el("div","","page influencer-page");page.appendChild(head("INVITATION PARTENAIRE","Répondez à une invitation de partenariat VAlex."));
  if(state.error)page.appendChild(msg(state.error,"error"));if(state.notice)page.appendChild(msg(state.notice,"success"));
  const c=card("Contrat de partenariat","Le lien sera vérifié par Supabase au moment de votre décision. Votre compte doit être connecté et son adresse email confirmée.");
  c.body.appendChild(msg("Conditions contractuelles : commission de 5 %, durée initiale de 365 jours. Le propriétaire attribuera ensuite les permissions nécessaires. L’accès aux paiements et aux portefeuilles n’est pas délégué.","info"));
  if(!state.token)c.body.appendChild(msg("Jeton d’invitation absent ou expiré. Ouvrez le lien complet reçu par email.","error"));
  else if(!state.user)c.body.appendChild(btn("Se connecter à VAlex","btn btn--pri",()=>{location.hash="#/compte";}));
  else if(!state.user.confirmed)c.body.appendChild(msg("Confirmez d’abord l’adresse email de votre compte VAlex correspondant à l’invitation.","error"));
  else{
    const accept=btn("Accepter le partenariat","btn btn--pri",async()=>{accept.disabled=true;try{const id=await API.acceptInvitation(state.token);storeToken("");state.token="";state.notice="Partenariat accepté et contrat créé par Supabase.";state.error="";c.body.appendChild(msg("Contrat créé : "+String(id),"success"));accept.remove();decline.remove();}catch(error){setError(error);accept.disabled=false;page.prepend(msg(state.error,"error"));}});
    const decline=btn("Refuser l’invitation","btn btn--sm btn--danger",async()=>{if(!confirm("Refuser cette invitation ?"))return;decline.disabled=true;try{await API.declineInvitation(state.token);storeToken("");state.token="";state.notice="Invitation refusée par le serveur.";state.error="";c.body.appendChild(msg(state.notice,"success"));accept.remove();decline.remove();}catch(error){setError(error);decline.disabled=false;page.prepend(msg(state.error,"error"));}});
    c.body.append(accept,decline);
  }
  page.appendChild(c.section);host.replaceChildren(page);
}
function render(){const r=route();if(r===INVITE_ROUTE)renderInvitation();else if(r===PARTNER_ROUTE||r.startsWith(PARTNER_ROUTE+"/"))renderPartner();}
function addNav(){
  const nav=document.querySelector(".nav");if(!nav)return;
  let a=document.getElementById("valexInfluencerNav");
  if(!a){a=el("a","ESPACE PARTENAIRE","item");a.id="valexInfluencerNav";a.href=PARTNER_ROUTE;(nav.querySelector(".nav__foot")||nav).appendChild(a);}
}
async function mount(){addNav();const r=route();if(r===INVITE_ROUTE){state.user=await API.currentUser();renderInvitation();}else if(r===PARTNER_ROUTE||r.startsWith(PARTNER_ROUTE+"/"))await refreshPartner();}
window.addEventListener("hashchange",async()=>{addNav();const r=route();if(r===INVITE_ROUTE){state.user=await API.currentUser();renderInvitation();}else if(r===PARTNER_ROUTE||r.startsWith(PARTNER_ROUTE+"/"))await refreshPartner();});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
