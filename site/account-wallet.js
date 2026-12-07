/* VAlex — portefeuille acheteur en lecture seule.
 * Les soldes et mouvements proviennent exclusivement des RPC Supabase.
 * Aucun dépôt, paiement ou retrait n'est déclenché depuis cette page.
 */
import wallet from "./wallet.js";

const root=()=>document.getElementById("view");
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n;};
const add=(p,n)=>{p.appendChild(n);return n;};
const money=c=>wallet.formatCents(c);
function route(){return String(location.hash||"").replace(/^#\/?/,"").split(/[/?]/)[0].toLowerCase();}
async function render(){
 const host=root();if(!host)return;
 host.replaceChildren();
 const page=add(host,el("section",null,"valex-buyer-wallet page"));
 add(page,el("h1","Mon portefeuille","t-h1"));
 add(page,el("p","Consultation des soldes et de l’historique. Cette page ne permet aucun mouvement d’argent.","t-sub"));
 const panel=add(page,el("div",null,"card enter"));
 const body=add(panel,el("div",null,"card__b"));
 const status=add(body,el("p","Chargement du portefeuille…","t-small"));
 const refresh=add(body,el("button","Actualiser","btn btn--pri btn--sm"));
 refresh.type="button";
 const summary=add(body,el("div",null,"wgrid"));
 const history=add(page,el("section",null,"card enter"));
 add(history,el("div","Historique récent","card__h"));
 const list=add(history,el("div",null,"card__b"));
 const load=async()=>{
   refresh.disabled=true;status.className="t-small";status.textContent="Chargement des données sécurisées…";
   summary.replaceChildren();list.replaceChildren();
   try{
     const [balance,ledger]=await Promise.all([wallet.load(),wallet.loadLedger(30)]);
     const rows=[
       ["Disponible",balance.availableCents],
       ["Bloqué",balance.blockedCents],
       ["Retirable",balance.withdrawableCents],
       ["En attente",balance.holdsCents]
     ];
     rows.forEach(([label,value])=>{const c=add(summary,el("div",null,"wcard"));add(c,el("span",label,"wcard__l"));add(c,el("strong",money(value),"wcard__v"));});
     if(!ledger.length){add(list,el("p","Aucun mouvement enregistré pour le moment.","t-small"));}
     else ledger.forEach(row=>{
       const line=add(list,el("div",null,"lrow"));
       const copy=add(line,el("span",null));
       add(copy,el("strong",row.label||"Mouvement du portefeuille"));
       add(copy,el("em",row.createdAt?new Date(row.createdAt).toLocaleString("fr-HT"):"Date indisponible"));
       add(line,el("strong",wallet.signedCents(row.amountCents),"wallet-ledger-amount"));
     });
     status.textContent="Données chargées depuis VAlex. Lecture seule.";
   }catch(error){
     status.className="valex-status error";
     status.textContent="Le portefeuille n’a pas pu être chargé. Vérifiez votre connexion et réessayez. ("+String(error?.message||"erreur").slice(0,120)+")";
     add(list,el("p","Aucun solde n’est affiché lorsque le serveur ne répond pas.","t-small"));
   }finally{refresh.disabled=false;}
 };
 refresh.addEventListener("click",load);
 await load();
}
window.VAlexBuyerWallet={render};
function dispatch(){if(route()==="portefeuille")render();}
window.addEventListener("hashchange",dispatch);
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",dispatch,{once:true});else dispatch();
