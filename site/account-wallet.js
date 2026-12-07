/* VAlex — portefeuille acheteur séparé du portefeuille vendeur.
 * Le crédit de fonds intervient uniquement après webhook Kobara signé.
 */
import wallet from "./wallet.js";

const root=()=>document.getElementById("view");
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n;};
const add=(p,n)=>{p.appendChild(n);return n;};
const money=c=>wallet.formatCents(c);
function route(){return String(location.hash||"").replace(/^#\/?/,"").split(/[/?]/)[0].toLowerCase();}
async function render(){\n location.assign("/buyer-wallet.html");return;\n /* Legacy wallet UI retained below for rollback reference. */
 const host=root();if(!host)return;
 host.replaceChildren();
 const page=add(host,el("section",null,"valex-buyer-wallet page"));
 add(page,el("h1","Mon portefeuille","t-h1"));
 add(page,el("p","Portefeuille réservé aux achats VAlex. Il est indépendant des revenus et retraits du portefeuille vendeur.","t-sub"));
 const topup=add(page,el("section",null,"card enter"));
 add(topup,el("div","Recharger mon portefeuille acheteur","card__h"));
 const form=add(topup,el("div",null,"card__b stack"));
 const amountLabel=add(form,el("label","Montant à recharger (HTG)"));
 amountLabel.htmlFor="buyerWalletAmount";
 const amount=add(form,el("input",null,"input"));
 amount.id="buyerWalletAmount";amount.type="number";amount.min="500";amount.max="1000000";amount.step="50";amount.inputMode="decimal";amount.placeholder="Ex. 500";
 const methodLabel=add(form,el("label","Paiement"));
 methodLabel.htmlFor="buyerWalletMethod";
 const method=add(form,el("select",null,"input"));method.id="buyerWalletMethod";
 [["moncash","MonCash"],["natcash","NatCash"]].forEach(([v,l])=>{const o=el("option",l);o.value=v;method.appendChild(o);});
 const pay=add(form,el("button","Payer avec Kobara","btn btn--pri"));
 pay.type="button";
 const payNote=add(form,el("p","Le solde sera crédité uniquement après confirmation du paiement par Kobara. Recharge minimale : 500 HTG.","t-small"));
 const purchaseBalance=add(page,el("section",null,"card enter"));
 add(purchaseBalance,el("div","Solde disponible pour les achats","card__h"));
 const purchaseBalanceBody=add(purchaseBalance,el("div",null,"card__b"));
 const purchaseBalanceValue=add(purchaseBalanceBody,el("strong","—","wcard__v"));
 const purchaseBalanceStatus=add(purchaseBalanceBody,el("p","Chargement…","t-small"));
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
   summary.replaceChildren();list.replaceChildren();purchaseBalanceValue.textContent="—";
   try{
     // Le portefeuille acheteur est indépendant : une panne du portefeuille vendeur
     // ne doit jamais bloquer le solde, le ledger ou la recharge acheteur.
     const [buyerWallet,buyerLedger]=await Promise.all([
       window.sb.rpc("my_buyer_wallet"),
       window.sb.from("buyer_wallet_transactions").select("id,transaction_type,amount_cents,status,purpose,memo,created_at").order("created_at",{ascending:false}).limit(20)
     ]);
     if(buyerWallet.error)throw buyerWallet.error;
     if(buyerLedger.error)throw buyerLedger.error;
     purchaseBalanceValue.textContent=money(Number(buyerWallet.data?.balance_cents||0));
     purchaseBalanceStatus.textContent="Solde acheteur indépendant · HTG";
     if(buyerLedger.data?.length){
       const bh=add(page,el("section",null,"card enter"));
       add(bh,el("div","Historique du portefeuille acheteur","card__h"));
       const bl=add(bh,el("div",null,"card__b"));
       buyerLedger.data.forEach(row=>{
         const line=add(bl,el("div",null,"lrow"));
         const copy=add(line,el("span",null));
         add(copy,el("strong",row.memo||({topup:"Recharge Kobara",purchase:"Achat VAlex",refund:"Remboursement",adjustment:"Ajustement"}[row.transaction_type]||"Mouvement")));
         add(copy,el("em",new Date(row.created_at).toLocaleString("fr-HT")+" · "+row.status));
         add(line,el("strong",(row.transaction_type==="purchase"?"−":"+")+money(row.amount_cents),"wallet-ledger-amount"));
       });
     } else add(list,el("p","Aucun mouvement du portefeuille acheteur pour le moment.","t-small"));
     // Données vendeur affichées dans leur zone, avec une erreur isolée.
     try{
       const [balance,ledger]=await Promise.all([wallet.load(),wallet.loadLedger(30)]);
       const rows=[["Disponible",balance.availableCents],["Bloqué",balance.blockedCents],["Retirable",balance.withdrawableCents],["En attente",balance.holdsCents]];
       rows.forEach(([label,value])=>{const c=add(summary,el("div",null,"wcard"));add(c,el("span",label,"wcard__l"));add(c,el("strong",money(value),"wcard__v"));});
       if(!ledger.length)add(list,el("p","Aucun mouvement vendeur enregistré.","t-small"));
       else ledger.forEach(row=>{const line=add(list,el("div",null,"lrow"));const copy=add(line,el("span",null));add(copy,el("strong",row.label||"Mouvement du portefeuille vendeur"));add(copy,el("em",row.createdAt?new Date(row.createdAt).toLocaleString("fr-HT"):"Date indisponible"));add(line,el("strong",wallet.signedCents(row.amountCents),"wallet-ledger-amount"));});
     }catch(sellerError){
       add(summary,el("p","Le solde vendeur est temporairement indisponible. Le portefeuille acheteur reste actif.","t-small"));
     }
     status.textContent="Portefeuille acheteur chargé depuis les données sécurisées VAlex.";
   }catch(error){
     status.className="valex-status error";
     status.textContent="Le portefeuille n’a pas pu être chargé. Vérifiez votre connexion et réessayez. ("+String(error?.message||"erreur").slice(0,120)+")";
     add(list,el("p","Aucun solde n’est affiché lorsque le serveur ne répond pas.","t-small"));
   }finally{refresh.disabled=false;}
 };
 pay.addEventListener("click",async()=>{
   const gds=Number(amount.value);
   if(!Number.isFinite(gds)||gds<500||gds>1000000){payNote.textContent="Saisissez un montant entre 500 et 1 000 000 HTG.";return;}
   pay.disabled=true;payNote.textContent="Création sécurisée de la session Kobara…";
   try{
     const {data,error}=await window.sb.functions.invoke("valex-kobara",{body:{
       action:"buyer_wallet_topup_create",amount_gds:gds,method:method.value,
       success_url:location.origin+location.pathname+"#/portefeuille",
       cancel_url:location.origin+location.pathname+"#/portefeuille"
     }});
     if(error||!data?.checkout_url)throw new Error(data?.error||error?.message||"session_indisponible");
     payNote.textContent="Session créée. Vous allez être redirigé vers Kobara.";
     location.assign(data.checkout_url);
   }catch(error){
     payNote.textContent="Paiement non lancé : "+String(error?.message||"erreur").slice(0,180);
     pay.disabled=false;
   }
 });
 refresh.addEventListener("click",load);
 await load();
}
window.VAlexBuyerWallet={render};
function dispatch(){if(route()==="portefeuille")render();}

if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",dispatch,{once:true});else dispatch();
