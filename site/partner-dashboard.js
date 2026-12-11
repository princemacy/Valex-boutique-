/* VAlex — espace dédié vendeur/partenaire. Toutes les mutations sont protégées par les RPC serveur. */
(() => {
  "use strict";
  const ROOT = () => document.getElementById("view");
  const DB = () => window.sb || null;
  const PARTNER_ROUTE = "#/espace-partenaires";
  const INVITE_ROUTE = "#/invitation-partenaire";
  const PERMISSIONS = [
    ["products.read","Consulter le catalogue"],
    ["products.create","Créer des produits"],
    ["products.update","Modifier les produits"],
    ["products.delete","Supprimer des produits"],
    ["media.manage","Gérer les photos"],
    ["metrics.views","Voir les statistiques de vues"],
    ["orders.read","Voir les commandes sans montants"],
    ["orders.customer_name","Voir le nom du client"],
    ["shop.content.update","Modifier le contenu public de la boutique"]
  ];
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=String(text);if(cls)n.className=cls;return n;};
  const add=(p,c)=>{p.appendChild(c);return c;};
  const money=c=>((Number(c||0)/100).toLocaleString("fr-HT",{maximumFractionDigits:2})+" GDS");
  const date=d=>d?new Date(d).toLocaleDateString("fr-HT",{day:"2-digit",month:"short",year:"numeric"}):"—";
  const statusLabel=s=>({active:"Actif",expired:"Expiré",revoked:"Révoqué",renewed:"Renouvelé",pending:"En attente",accepted:"Acceptée",declined:"Refusée",cancelled:"Annulée",available:"Créditée",reversed:"Remboursée",cancelled:"Annulée"}[s]||s||"—");
  const safeError=e=>String(e&&e.message||"Erreur inattendue").replace(/\s+/g," ").slice(0,260);
  function card(host,title,subtitle){const c=add(host,el("section",null,"card enter"));add(c,el("div",title,"card__h"));const b=add(c,el("div",null,"card__b"));if(subtitle)add(b,el("p",subtitle,"t-small"));return b;}
  function status(host,text,type="info"){add(host,el("div",text,"valex-status "+type));}
  function statGrid(host,items){const grid=add(host,el("div",null,"partner-statgrid"));items.forEach(([label,value,note])=>{const s=add(grid,el("div",null,"partner-stat"));add(s,el("span",label));add(s,el("strong",value));if(note)add(s,el("small",note));});}
  function header(title,desc){const top=document.getElementById("topbar");if(top){top.replaceChildren();const back=el("button","←","iconbtn");back.type="button";back.setAttribute("aria-label","Retour au compte");back.onclick=()=>location.hash="#/compte";add(top,back);add(top,el("strong",title));add(top,el("span",null,"topbar__sp"));}const host=ROOT();host.replaceChildren();const p=add(host,el("div",null,"partner-page"));const h=add(p,el("div",null,"phead enter"));const ht=add(h,el("div",null,"phead__t"));add(ht,el("h1",title));add(ht,el("p",desc,"t-sub"));return p;}
  async function user(client){const r=await client.auth.getUser();if(r.error)throw r.error;return r.data&&r.data.user||null;}
  async function getDashboardData(client,uid){
    const [summary,agreements,invites,shops]=await Promise.all([
      client.rpc("seller_partner_dashboard_summary"),
      client.from("seller_partner_agreements").select("id,shop_id,seller_id,partner_id,commission_rate_bps,status,permissions,starts_at,ends_at,accepted_at,revoked_at,invitation_id").or("seller_id.eq."+uid+",partner_id.eq."+uid).order("created_at",{ascending:false}).limit(100),
      client.from("seller_partner_invitations").select("id,shop_id,seller_id,invited_email,status,expires_at,accepted_by,accepted_at,created_at").eq("seller_id",uid).order("created_at",{ascending:false}).limit(100),
      client.from("shops").select("id,name,owner_id").eq("owner_id",uid).limit(100)
    ]);
    if(summary.error)throw summary.error;
    if(agreements.error)throw agreements.error;
    if(invites.error)throw invites.error;
    if(shops.error)throw shops.error;
    const shopIds=[...new Set((agreements.data||[]).map(x=>x.shop_id).concat((invites.data||[]).map(x=>x.shop_id)))];
    let shopNames={};
    if(shopIds.length){
      const s=await client.from("shops").select("id,name").in("id",shopIds);
      if(!s.error)(s.data||[]).forEach(x=>shopNames[x.id]=x.name);
    }
    return {summary:summary.data||{},agreements:agreements.data||[],invites:invites.data||[],shops:shops.data||[],shopNames};
  }
  function insightBox(host,title,text,kind){const b=add(host,el("div",null,"partner-insight "+(kind||"")));add(b,el("strong",title));add(b,el("p",text));}
  function inviteForm(host,client,shops){
    const b=card(host,"Inviter un partenaire","Choisissez une boutique et l’adresse e-mail du partenaire. Le contrat prévoit 5 % pendant 365 jours. L’accès commence sans permission et vous l’accorderez ensuite.");
    if(!shops.length){add(b,el("p","Aucune boutique dont vous êtes propriétaire n’a été trouvée.","t-small"));return;}
    const wrap=add(b,el("div",null,"partner-form"));
    const label=add(wrap,el("label","Boutique"));const select=add(wrap,el("select"));select.setAttribute("aria-label","Boutique à associer");
    shops.forEach(s=>{const o=el("option",s.name||"Boutique");o.value=s.id;add(select,o);});
    const mailLabel=add(wrap,el("label","E-mail du partenaire"));const mail=add(wrap,el("input"));mail.type="email";mail.required=true;mail.maxLength=254;mail.placeholder="partenaire@exemple.com";mail.autocomplete="email";
    const note=add(b,el("p","","t-small"));const btn=add(b,el("button","Créer et envoyer l’invitation","btn btn--pri"));btn.type="button";
    btn.onclick=async()=>{const email=mail.value.trim().toLowerCase();if(!email||!mail.checkValidity()){mail.reportValidity();return;}btn.disabled=true;note.textContent="Création sécurisée de l’invitation…";
      try{
        const created=await client.rpc("seller_partner_invite_create",{p_shop_id:select.value,p_email:email});
        if(created.error)throw created.error;const inv=created.data;
        const sent=await client.functions.invoke("valex-influencer-mailer",{body:{action:"invite_partner",invitation_id:inv.invitation_id,token:inv.token}});
        if(sent.error||!sent.data||sent.data.ok!==true){const detail=sent.error||sent.data&&sent.data.error||"Le service n’a pas confirmé l’envoi.";note.textContent="L’invitation n’est pas confirmée comme envoyée : "+safeError(detail)+". Vérifiez la configuration e-mail et le statut de l’invitation avant toute nouvelle tentative.";note.className="t-small partner-warning";}
        else {note.textContent="Invitation envoyée à "+email+". Elle expire le "+date(inv.expires_at)+".";note.className="t-small partner-success";mail.value="";await renderDashboard();}
      }catch(e){note.textContent="Impossible de créer l’invitation : "+safeError(e);note.className="t-small partner-warning";}
      finally{btn.disabled=false;}
    };
  }
  function permissionEditor(host,client,a){
    const box=card(host,"Accès boutique · "+(a.shopName||"Boutique"),"Le partenaire ne reçoit jamais l’accès aux paiements, aux soldes du vendeur, aux retraits ni aux données bancaires. Les autorisations sont contrôlées côté serveur.");
    const form=add(box,el("div",null,"partner-permissions"));
    PERMISSIONS.forEach(([key,label])=>{const row=add(form,el("label",null,"partner-permission"));const input=add(row,el("input"));input.type="checkbox";input.value=key;input.checked=(a.permissions||[]).includes(key);add(row,el("span",label));});
    const actions=add(box,el("div",null,"partner-actions"));const save=add(actions,el("button","Enregistrer les autorisations","btn btn--pri"));save.type="button";
    const feedback=add(box,el("p","","t-small"));
    save.onclick=async()=>{save.disabled=true;feedback.textContent="Mise à jour…";try{const selected=[...form.querySelectorAll("input:checked")].map(x=>x.value);const r=await client.rpc("seller_partner_permissions_set",{p_agreement_id:a.id,p_permissions:selected});if(r.error)throw r.error;if(r.data!==true)throw new Error("Le vendeur ne possède plus cette autorisation de gestion.");feedback.textContent="Permissions mises à jour. Elles s’appliquent immédiatement.";await renderDashboard();}catch(e){feedback.textContent="Échec : "+safeError(e);}finally{save.disabled=false;}};
    const revoke=add(actions,el("button","Révoquer le partenariat","btn btn--danger"));revoke.type="button";revoke.onclick=async()=>{if(!window.confirm("Révoquer ce partenariat ? Les accès seront coupés immédiatement. Les commissions déjà acquises restent comptabilisées selon le contrat."))return;revoke.disabled=true;try{const r=await client.rpc("seller_partner_revoke",{p_agreement_id:a.id,p_reason:"Révocation depuis l’espace partenaires"});if(r.error)throw r.error;if(r.data!==true)throw new Error("Le partenariat n’a pas pu être révoqué.");await renderDashboard();}catch(e){feedback.textContent="Révocation impossible : "+safeError(e);revoke.disabled=false;}};
  }
  function commissionsTable(host,rows,side){
    const b=card(host,side==="seller"?"Commissions versées aux partenaires":"Historique de mes commissions","Données issues du registre VAlex. Les montants restent en GDS; aucune donnée client ni référence de commande privée n’est affichée.");
    if(!rows.length){add(b,el("p","Aucune commission partenaire enregistrée pour le moment.","t-small"));return;}
    const list=add(b,el("div",null,"partner-commission-list"));
    rows.forEach(r=>{const item=add(list,el("article",null,"partner-commission"));const main=add(item,el("div",null));add(main,el("strong",r.shop_name||"Boutique"));add(main,el("small",date(r.created_at)+" · "+statusLabel(r.status)));const amount=add(item,el("div",null,"partner-commission-amount"));add(amount,el("b",money(r.net_cents)));add(amount,el("small",r.credited?"Créditée au portefeuille":r.status==="pending"?"En attente de libération":"État comptable"));if(Number(r.reversed_cents||0)>0)add(item,el("small","Correction remboursement : "+money(r.reversed_cents),"partner-warning"));});
  }
  function partnerRulesCard(page){
    const b=card(page,"Règles et accès","Les règles s’appliquent à chaque boutique et à chaque contrat. Le propriétaire conserve le contrôle final.");
    const groups=[
      ["Conditions du contrat",["Commission contractuelle : 5 % sur les ventes attribuées, selon le registre VAlex.","Durée initiale : 365 jours. Tout renouvellement doit être explicite.","L’invitation expire après 72 heures et ne peut être utilisée qu’une seule fois."]],
      ["Autorisations possibles",PERMISSIONS.map(x=>x[1])],
      ["Toujours interdit",["Accéder aux paiements, soldes vendeur, retraits ou coordonnées bancaires.","Modifier le propriétaire de la boutique ou transférer le compte.","Continuer à accéder à la boutique après révocation ou expiration du contrat."]]
    ];
    groups.forEach(([title,items])=>{const section=add(b,el("div",null,"partner-rule-group"));add(section,el("strong",title));const list=add(section,el("ul",null,"partner-rule-list"));items.forEach(item=>add(list,el("li",item)));});
    return b;
  }
  function partnerShopCard(page,client,shops,mode){
    const b=card(page,mode==="seller"?"Mes boutiques":"Boutiques partenaires","Retrouvez les boutiques liées à vos collaborations et ouvrez leur vitrine publique.");
    if(!shops.length){add(b,el("p",mode==="seller"?"Vous n’avez pas encore de boutique publiée.":"Aucune boutique n’est encore associée à vos partenariats actifs.","t-small"));}
    shops.forEach(s=>{
      const row=add(b,el("article",null,"partner-shop-row"));
      if(s.logo_url){const img=add(row,el("img",null,"partner-shop-logo"));img.src=s.logo_url;img.alt="Logo "+(s.name||"boutique");img.loading="lazy";}
      const info=add(row,el("div",null,"partner-shop-info"));add(info,el("strong",s.name||"Boutique VAlex"));
      add(info,el("small",[s.activity,s.city||s.department].filter(Boolean).join(" · ")||"Boutique VAlex"));
      if(s.is_verified)add(info,el("span","Boutique vérifiée","partner-shop-verified"));
      if(s.status!=="approved")add(info,el("span",s.status==="pending"?"Publication en attente":s.status==="rejected"?"Publication refusée":"Boutique inactive","partner-shop-state"));
      if(s.slug&&s.status==="approved"&&s.is_active!==false){const link=add(row,el("a","Voir la boutique","btn btn--sm"));link.href="#/boutique/"+encodeURIComponent(s.slug);}
      else if(mode==="seller"&&s.slug){const link=add(row,el("a","Gérer la boutique","btn btn--sm"));link.href="#/boutique/"+encodeURIComponent(s.slug);}
    });
    if(mode==="seller"){
      const link=add(b,el("a",shops.length?"Gérer ma boutique":"Créer ma boutique","btn btn--pri"));link.href=shops.length&&shops[0].slug?"#/boutique/"+encodeURIComponent(shops[0].slug):"#/devenir-vendeur";
    }else{
      const link=add(b,el("a","Découvrir les boutiques VAlex","btn"));link.href="#/boutiques";
    }
  }
  function partnerTabs(page){
    const tabs=[["overview","Vue d’ensemble"],["collaborations","Collaborations"],["shops","Boutiques"],["invitations","Invitations"],["commissions","Commissions"],["rules","Règles et accès"]];
    const nav=el("nav",null,"partner-tabs");nav.setAttribute("aria-label","Rubriques de l’espace partenaires");
    const cards=[...page.querySelectorAll(":scope > section.card")];
    const category=cardEl=>{
      const h=cardEl.querySelector(".card__h");const t=(h?h.textContent:"").toLowerCase();
      if(t.includes("boutiques partenaires")||t.includes("mes boutiques"))return "shops";
      if(t.includes("invitation"))return "invitations";
      if(t.includes("commission")||t.includes("historique de mes"))return "commissions";
      if(t.includes("collaboration")||t.includes("partenaires et contrats")||t.includes("accès boutique"))return "collaborations";
      if(t.includes("règles et accès"))return "rules";
      return "overview";
    };
    const insights=[...page.querySelectorAll(":scope > .partner-insight")];
    function activate(key){
      cards.forEach(c=>{c.hidden=category(c)!==key;});
      insights.forEach(x=>{x.hidden=key!=="overview";});
      nav.querySelectorAll("button").forEach(btn=>{const active=btn.dataset.tab===key;btn.classList.toggle("is-active",active);btn.setAttribute("aria-current",active?"page":"false");});
    }
    tabs.forEach(([key,label],i)=>{const btn=el("button",label,"partner-tab"+(i===0?" is-active":""));btn.type="button";btn.dataset.tab=key;btn.setAttribute("aria-current",i===0?"page":"false");btn.onclick=()=>activate(key);add(nav,btn);});
    const first=cards[0];if(first)page.insertBefore(nav,first);else page.appendChild(nav);
    activate("overview");
  }
  async function renderDashboard(forcedMode){
    const client=DB(),host=ROOT();if(!host)return;
    const page=header("Espace partenaires","Un centre de pilotage réservé aux vendeurs qui collaborent et aux partenaires qui les accompagnent.");
    if(!client){status(page,"Connexion VAlex indisponible. Rechargez la page.","error");return;}
    try{
      const u=await user(client);if(!u){const b=card(page,"Connexion requise","Connectez-vous à votre compte VAlex pour ouvrir cet espace.");const a=add(b,el("a","Aller à mon compte","btn btn--pri"));a.href="#/compte";return;}
      const d=await getDashboardData(client,u.id),s=d.summary||{},a=s.agreements||{},inv=s.invitations||{},c=s.commissions||{};
      const sellerMode=Number(a.as_seller||0)>0||d.shops.length>0||Number(inv.sent||0)>0;
      const partnerMode=Number(a.as_partner||0)>0;
      let mode=sellerMode&&partnerMode?(window.VAlexPartnerMode||"seller"):sellerMode?"seller":"partner";if(forcedMode&&((forcedMode==="seller"&&sellerMode)||(forcedMode==="partner"&&partnerMode)))mode=forcedMode;
      if(sellerMode&&partnerMode){const roles=card(page,"Choisir votre espace","Vous pouvez piloter vos partenariats en tant que vendeur ou suivre vos commissions en tant que partenaire.");const choices=add(roles,el("div",null,"partner-actions"));[["seller","Espace vendeur"],["partner","Espace partenaire"]].forEach(([key,label])=>{const btn=add(choices,el("button",label+(mode===key?" · actif":""),mode===key?"btn btn--pri":"btn"));btn.type="button";btn.onclick=()=>{window.VAlexPartnerMode=key;renderDashboard(key);};});}
      const intro=card(page,"Vue d’ensemble","Analyse actualisée à l’ouverture de cet espace.");
      statGrid(intro,mode==="seller"?[
        ["Partenariats actifs",Number(a.active_seller||0)],
        ["Invitations en attente",Number(inv.pending||0)],
        ["Commission partenaire à suivre",money(c.seller_partner_pending_cents)],
        ["Collaborations associées",Number(a.as_seller||0)]
      ]:[
        ["Boutiques partenaires",Number(a.active_partner||0)],
        ["Ventes attribuées",Number(c.partner_orders||0)],
        ["Commissions en attente",money(c.partner_pending_cents)],
        ["Commissions créditées",money(c.partner_credited_cents)]
      ]);
      if(Number(a.expiring_30_days||0)>0)insightBox(page,"Échéances à surveiller",Number(a.expiring_30_days)+" partenariat(s) arrivent à échéance dans les 30 jours. Préparez un renouvellement explicite avant l’expiration.","warn");
      if(mode==="partner"&&Number(c.partner_refund_debt_cents||0)>0)insightBox(page,"Remboursement de commission à régulariser","Une dette de remboursement de "+money(c.partner_refund_debt_cents)+" est enregistrée. Elle sera compensée sur les commissions partenaires futures selon le registre VAlex.","warn");
      if(mode==="seller"&&Number(inv.sent||0)>0){const ratio=Math.round(Number(inv.accepted||0)*100/Number(inv.sent||1));insightBox(page,"Lecture des invitations",ratio+" % des invitations émises ont été acceptées ("+Number(inv.accepted||0)+" sur "+Number(inv.sent||0)+"). Le taux est calculé à partir des invitations enregistrées, pas d’une estimation.");}
      if(mode==="seller"&&Number(inv.pending||0)>0)insightBox(page,"Action recommandée",Number(inv.pending)+" invitation(s) n’ont pas encore été acceptées. Vérifiez leur statut et relancez votre partenaire si nécessaire.");
      if(mode==="partner"&&Number(a.active_partner||0)===0)insightBox(page,"Démarrer une collaboration","Vous n’avez pas encore de partenariat actif. Une invitation doit être envoyée par le propriétaire d’une boutique VAlex.");
      if(mode==="seller"&&Number(a.active_seller||0)===0&&d.shops.length)insightBox(page,"Créer votre première collaboration","Sélectionnez une boutique et invitez un partenaire par e-mail. Aucun accès n’est ouvert avant votre attribution de permissions.");
      const shopMap=d.shopNames;
      const ownAgreements=d.agreements.filter(x=>mode==="seller"?x.seller_id===u.id:x.partner_id===u.id);
      if(mode==="seller"){
        inviteForm(page,client,d.shops);
        const b=card(page,"Partenaires et contrats","Contrats séparés par boutique. Commission contractuelle : 5 %; durée initiale : 365 jours.");
        if(!ownAgreements.length)add(b,el("p","Aucun contrat accepté pour vos boutiques.","t-small"));
        ownAgreements.forEach(x=>{x.shopName=shopMap[x.shop_id]||"Boutique";const row=add(b,el("div",null,"partner-roster-row"));const txt=add(row,el("div",null));add(txt,el("strong",x.shopName));add(txt,el("small",(x.invitation_id?"Partenaire invité":"Partenaire")+" · "+statusLabel(x.status)+" · 5 % · fin "+date(x.ends_at)));if(x.status==="active"&&new Date(x.ends_at)>new Date()){const edit=add(row,el("button","Gérer les accès","btn btn--sm"));edit.type="button";edit.onclick=()=>permissionEditor(page,client,x);}});
        const pending=card(page,"Invitations","Statut et expiration des invitations émises par vos boutiques.");
        const invites=d.invites.filter(x=>x.status==="pending"||x.status==="accepted"||x.status==="declined"||x.status==="expired");
        if(!invites.length)add(pending,el("p","Aucune invitation enregistrée.","t-small"));
        invites.slice(0,15).forEach(x=>{const row=add(pending,el("div",null,"partner-roster-row"));const txt=add(row,el("div",null));add(txt,el("strong",x.invited_email));add(txt,el("small",(shopMap[x.shop_id]||"Boutique")+" · "+statusLabel(x.status)+" · expire "+date(x.expires_at)));if(x.status==="pending"){const cancel=add(row,el("button","Annuler","btn btn--sm"));cancel.type="button";cancel.onclick=async()=>{if(!window.confirm("Annuler cette invitation en attente ?"))return;cancel.disabled=true;const result=await client.rpc("seller_partner_invitation_cancel",{p_invitation_id:x.id});if(result.error||result.data!==true){cancel.disabled=false;status(pending,"Annulation impossible : "+safeError(result.error||"invitation déjà traitée"),"error");return;}await renderDashboard();};}});
        const sellerRows=await commissionRows(client,"seller");
        const sellerTotals={};sellerRows.forEach(r=>{const k=r.shop_name||"Boutique";sellerTotals[k]=(sellerTotals[k]||0)+Number(r.net_cents||0);});const sellerTop=Object.entries(sellerTotals).sort((x,y)=>y[1]-x[1])[0];if(sellerTop)insightBox(page,"Boutique générant le plus de commissions partenaires",sellerTop[0]+" · "+money(sellerTop[1])+" dans l’historique visible. Il s’agit des commissions nettes enregistrées, pas du chiffre d’affaires total.");
        commissionsTable(page,sellerRows,"seller");
      }else{
        const b=card(page,"Mes collaborations","Les permissions et dates du contrat sont propres à chaque boutique.");
        if(!ownAgreements.length)add(b,el("p","Aucun contrat partenaire actif ou passé n’est lié à ce compte.","t-small"));
        ownAgreements.forEach(x=>{const row=add(b,el("div",null,"partner-roster-row"));const txt=add(row,el("div",null));add(txt,el("strong",shopMap[x.shop_id]||"Boutique VAlex"));add(txt,el("small",statusLabel(x.status)+" · commission "+(Number(x.commission_rate_bps||500)/100)+" % · fin "+date(x.ends_at)));});
        const b2=card(page,"Mes invitations reçues","Les invitations sont envoyées à l’adresse e-mail confirmée de votre compte.");
        const received=await client.from("seller_partner_invitations").select("id,shop_id,seller_id,status,expires_at,accepted_at").eq("accepted_by",u.id).order("created_at",{ascending:false}).limit(20);
        if(received.error)throw received.error;
        if(!(received.data||[]).length)add(b2,el("p","Aucune invitation partenaire acceptée n’est répertoriée ici.","t-small"));
        (received.data||[]).forEach(x=>{const row=add(b2,el("div",null,"partner-roster-row"));add(row,el("strong",shopMap[x.shop_id]||"Boutique VAlex"));add(row,el("small",statusLabel(x.status)+" · acceptée le "+date(x.accepted_at)));});
        const partnerRows=await commissionRows(client,"partner");
        const partnerTotals={};partnerRows.forEach(r=>{const k=r.shop_name||"Boutique";partnerTotals[k]=(partnerTotals[k]||0)+Number(r.net_cents||0);});const partnerTop=Object.entries(partnerTotals).sort((x,y)=>y[1]-x[1])[0];if(partnerTop)insightBox(page,"Collaboration la plus contributive",partnerTop[0]+" · "+money(partnerTop[1])+" de commissions nettes dans l’historique visible. Ce classement porte sur les commissions, pas sur les ventes brutes.");
        commissionsTable(page,partnerRows,"partner");
        const wallet=add(page,el("a","Ouvrir mon portefeuille VAlex →","btn btn--pri"));wallet.href="#/portefeuille";
      }
      const foot=card(page,"Comment lire les chiffres","Les commissions « en attente » n’ont pas encore été libérées dans le portefeuille. « Créditées » signifie qu’une écriture VAlex existe; ce n’est pas une promesse de retrait externe. Les données affichées sont limitées au compte connecté.");
      add(foot,el("p","Commission partenaire contractuelle : 5 %. Commission plateforme VAlex : 0,50 % séparément, sans double comptage dans ce tableau.","t-small"));
      const shopIds=[...new Set((mode==="seller"?d.shops.map(x=>x.id):ownAgreements.map(x=>x.shop_id)).filter(Boolean))];
      let directory=[];
      if(shopIds.length){
        const listed=await client.from("shops").select("id,name,slug,activity,city,department,logo_url,is_verified,status,is_active").in("id",shopIds);
        if(listed.error)throw listed.error;
        directory=(listed.data||[]).filter(x=>mode==="seller"?x.is_active!==false:(x.status==="approved"&&x.is_active!==false));
      }
      partnerShopCard(page,client,directory,mode);
      partnerRulesCard(page);
      partnerTabs(page);
    }catch(e){status(page,"Le tableau de bord n’a pas pu charger les données : "+safeError(e),"error");}
    if(window.VAlexLocale)window.VAlexLocale.refresh();
  }
  async function commissionRows(client,side){const r=await client.rpc("seller_partner_commission_history",{p_side:side,p_limit:40});if(r.error)throw r.error;return r.data||[];}
  async function invitationPage(){
    const page=header("Invitation partenaire","Examinez le contrat avant de confirmer votre collaboration.");
    const token=new URLSearchParams(String(location.hash).split("?")[1]||"").get("token")||"";
    const client=DB();if(!token||!/^[0-9a-f]{64}$/i.test(token)){status(page,"Ce lien d’invitation est invalide ou incomplet.","error");return;}
    const b=card(page,"Conditions du partenariat","L’invitation est personnelle, à usage unique et expire après 72 heures.");
    statGrid(b,[["Commission", "5 %"],["Durée initiale","365 jours"],["Permissions au départ","Aucune"],["Paiement","Portefeuille VAlex"]]);
    add(b,el("p","Le vendeur pourra ensuite attribuer des permissions limitées à sa boutique ou les révoquer. Les paiements, retraits, soldes vendeur et données bancaires restent exclus.","t-small"));
    const clientReady=client;let u=null;try{if(clientReady)u=await user(clientReady);}catch(_){}
    if(!u){const n=add(b,el("p","Connectez-vous avec l’adresse e-mail confirmée qui a reçu cette invitation. Après connexion, rouvrez le lien depuis votre e-mail.","partner-warning"));const a=add(b,el("a","Se connecter à VAlex","btn btn--pri"));a.href="#/compte";return;}
    const feedback=add(b,el("p","","t-small"));const actions=add(b,el("div",null,"partner-actions"));
    const accept=add(actions,el("button","Accepter le contrat","btn btn--pri"));const decline=add(actions,el("button","Refuser","btn"));accept.type=decline.type="button";
    async function decide(ok,button){accept.disabled=decline.disabled=true;feedback.textContent="Enregistrement du consentement…";try{const r=await client.rpc("seller_partner_invitation_decide",{p_token:token,p_accept:ok,p_permissions:[]});if(r.error)throw r.error;feedback.textContent=ok?"Partenariat accepté. Les accès restent désactivés jusqu’à autorisation du vendeur.":"Invitation refusée.";if(ok)location.hash=PARTNER_ROUTE;}catch(e){feedback.textContent="Impossible de traiter cette invitation : "+safeError(e);accept.disabled=decline.disabled=false;}}
    accept.onclick=()=>decide(true,accept);decline.onclick=()=>decide(false,decline);
  }
  function route(){const h=String(location.hash||"");if(h.startsWith(PARTNER_ROUTE))renderDashboard();else if(h.startsWith(INVITE_ROUTE))invitationPage();}
  window.VAlexPartnerDashboard={render:renderDashboard};
  window.addEventListener("hashchange",route);
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",route,{once:true});else route();
})();
