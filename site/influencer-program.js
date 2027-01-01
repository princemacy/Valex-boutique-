const SB="https://amigpgmtbyfobbcjlave.supabase.co",KEY="sb_publishable_OVLKYU3-9c-t_3UwY92UzQ_kxd1Z63Q",MAIL=SB+"/functions/v1/valex-influencer-mailer";
const P={"products.read":"Voir les produits","products.create":"Créer des produits","products.update":"Modifier les produits","products.delete":"Supprimer des produits","media.manage":"Gérer les photos produits","metrics.views":"Voir les statistiques","orders.read":"Voir les commandes sans montants","orders.customer_name":"Voir le nom du client","shop.content.update":"Modifier le contenu public"};
const CSS=".iv{max-width:920px;margin:auto;padding:14px 0 35px;color:#17263b}.iv-hero{padding:20px;border-radius:18px;background:#132a4a;color:#fff;margin-bottom:14px}.iv-hero h1{margin:0 0 8px;font-size:24px}.iv-hero p{margin:0;color:#e4eaf2;line-height:1.5}.iv-card{background:#fff;border:1px solid #e2e7ed;border-radius:16px;padding:16px;margin:12px 0}.iv-card h2{margin:0 0 12px}.iv-muted{color:#687385;font-size:13px;line-height:1.5}.iv-field{display:grid;gap:6px;margin:10px 0}.iv-field label{font-size:13px;font-weight:700}.iv-field input,.iv-field textarea,.iv-field select{box-sizing:border-box;width:100%;border:1px solid #cfd6df;border-radius:10px;padding:12px;font:inherit}.iv-field textarea{min-height:90px}.iv-btn{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:10px;background:#132a4a;color:#fff;padding:11px 15px;font-weight:700;text-decoration:none;cursor:pointer}.iv-btn.gold{background:#c9a227;color:#132a4a}.iv-btn.light{background:#edf1f6;color:#132a4a}.iv-btn.red{background:#8b2530;color:#fff}.iv-btn[disabled]{opacity:.5}.iv-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.iv-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:9px}.iv-stat,.iv-item{border:1px solid #e2e7ed;border-radius:12px;padding:12px;margin:8px 0}.iv-stat strong{display:block;font-size:22px;color:#132a4a}.iv-tag{display:inline-block;padding:4px 9px;border-radius:99px;background:#edf1f6;font-size:12px;margin:2px}.iv-notice{padding:12px;border-radius:10px;background:#f4f6f9;border:1px solid #e1e5eb;margin:10px 0}.iv-error{background:#fff2f1;border-color:#f1c7c3;color:#8b2530}.iv-success{background:#eef8f1;border-color:#c8e8d1;color:#205f36}.iv-checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px}.iv-check{display:flex;gap:8px;padding:9px;border:1px solid #e1e5eb;border-radius:10px;font-size:13px}.iv-copy{overflow-wrap:anywhere;background:#f4f6f8;padding:9px;border-radius:9px;font-size:13px}.iv-shortcut{display:flex;justify-content:space-between;gap:10px;padding:12px;margin:10px 0;border-radius:12px;background:#f1f4f8;border:1px solid #dce3ec}.iv-shortcut a{font-weight:700;color:#132a4a}@media(max-width:520px){.iv{padding:10px}.iv-card{padding:13px}.iv-hero{padding:16px}}";
const E=x=>String(x==null?"":x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const M=x=>(Number(x||0)/100).toLocaleString("fr-FR",{maximumFractionDigits:2})+" GDS";
function sess(){try{let x=JSON.parse(localStorage.getItem("sb-amigpgmtbyfobbcjlave-auth-token")||"null");if(x&&x.access_token&&x.user)return x;}catch(_){}return null;}
const me=()=>{let s=sess();return s&&s.user?s.user:null;};
function route(){let h=(location.hash||"#/").replace(/^#\/?/,""),i=h.indexOf("?");return {p:(i<0?h:h.slice(0,i)).split("/")[0].toLowerCase(),q:new URLSearchParams(i<0?"":h.slice(i+1))};}
async function api(path,method,body){let s=sess(),h={apikey:KEY,"content-type":"application/json"};if(s)h.authorization="Bearer "+s.access_token;let r=await fetch(SB+path,{method:method||"GET",headers:h,body:body===undefined?undefined:JSON.stringify(body)}),d=await r.json().catch(()=>null);if(!r.ok)throw new Error(d&&(d.message||d.error||d.hint)||("Erreur "+r.status));return d;}
const rpc=(n,b)=>api("/rest/v1/rpc/"+n,"POST",b||{}),get=(t,q)=>api("/rest/v1/"+t+"?"+q);
async function mail(action,data){let s=sess(),r=await fetch(MAIL,{method:"POST",headers:{apikey:KEY,authorization:"Bearer "+(s?s.access_token:""),"content-type":"application/json"},body:JSON.stringify({action,...data})}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"E-mail indisponible");return d;}
const root=()=>document.getElementById("view")||document.querySelector("main")||document.body;
function out(s){root().innerHTML='<div class="iv">'+s+"</div>";}
function head(t,s){return '<div class="iv-hero"><h1>'+E(t)+'</h1><p>'+E(s)+'</p></div><div class="iv-notice" data-msg hidden></div>';}
function msg(s,bad){let e=root().querySelector("[data-msg]");if(e){e.hidden=false;e.className="iv-notice "+(bad?"iv-error":"iv-success");e.textContent=s;}}
function login(t){out(head(t,"Connectez-vous pour poursuivre. Après la connexion, rouvrez le lien d’invitation si nécessaire.")+'<div class="iv-card"><a class="iv-btn gold" href="#/compte">Ouvrir mon compte VAlex</a></div>');}
function f(id,label,placeholder,type,value){return '<div class="iv-field"><label for="'+id+'">'+E(label)+'</label><input id="'+id+'" type="'+(type||"text")+'" placeholder="'+E(placeholder||"")+'" value="'+E(value||"")+'"></div>';}
function ta(id,label,value){return '<div class="iv-field"><label for="'+id+'">'+E(label)+'</label><textarea id="'+id+'">'+E(value||"")+'</textarea></div>';}
async function appFor(id){let a=await get("influencer_applications","select=status,full_name,public_name,bio,review_note,content_categories,audience_country,audience_languages,audience_size_estimate&user_id=eq."+encodeURIComponent(id)+"&limit=1");return a&&a[0]||null;}
async function applyPage(){
 let u=me();if(!u)return login("Programme influenceur");
 let a;try{a=await appFor(u.id);}catch(e){out(head("Programme influenceur","Lecture impossible.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');return;}
 if(a&&["submitted","under_review","verified","suspended"].includes(a.status)){out(head("Programme influenceur",a.status==="verified"?"Votre candidature est approuvée.":"Votre candidature est en cours de vérification.")+'<div class="iv-card"><span class="iv-tag">'+E(a.status)+'</span><h2>'+E(a.public_name)+'</h2><p>'+E(a.bio||"")+'</p>'+(a.review_note?'<p>'+E(a.review_note)+'</p>':"")+(a.status==="verified"?'<a class="iv-btn gold" href="#/espace-influenceur">Ouvrir mon espace</a>':"")+'</div>');return;}
 let m=u.user_metadata||{},name=[m.first_name,m.last_name].filter(Boolean).join(" ")||m.full_name||"",ss=await get("influencer_social_accounts","select=platform,handle,profile_url,follower_count&user_id=eq."+encodeURIComponent(u.id)).catch(()=>[]),s=ss&&ss[0]||{};
 out(head("Candidature influenceur","Présentez vos réseaux et votre audience. La validation est faite par VAlex.")+
 '<div class="iv-card"><form id="iv-app"><h2>Profil public</h2>'+f("iv-full","Nom complet","Votre nom","text",a&&a.full_name||name)+f("iv-public","Nom public","Nom affiché aux vendeurs","text",a&&a.public_name||"")+ta("iv-bio","Présentation",a&&a.bio||"")+
 f("iv-cats","Catégories de contenu","Mode, technologie…","text",a&&a.content_categories?a.content_categories.join(", "):"")+
 '<div class="iv-grid">'+f("iv-country","Pays de votre audience","Haïti","text",a&&a.audience_country||"Haïti")+f("iv-langs","Langues","Créole, français…","text",a&&a.audience_languages?a.audience_languages.join(", "):"")+'</div>'+f("iv-size","Taille approximative","Nombre d’abonnés","number",a&&a.audience_size_estimate||"")+
 '<h2>Un profil TikTok ou YouTube obligatoire</h2><p class="iv-muted">Pour soumettre votre candidature, ajoutez au moins un compte TikTok ou YouTube. Les abonnés déclarés ne sont pas vérifiés automatiquement.</p><div class="iv-field"><label for="iv-platform">Plateforme</label><select id="iv-platform"><option value="tiktok">TikTok</option><option value="youtube">YouTube</option></select></div>'+
 f("iv-handle","Nom du compte","@compte","text",s.handle||"")+f("iv-url","URL du profil","https://…","url",s.profile_url||"")+f("iv-followers","Abonnés déclarés","0","number",s.follower_count||"")+
 '<button class="iv-btn gold">Enregistrer et soumettre</button></form></div>');
 root().querySelector("#iv-app").onsubmit=async e=>{e.preventDefault();let b=e.currentTarget.querySelector("button");b.disabled=true;try{
  await rpc("influencer_application_save",{p_full_name:document.getElementById("iv-full").value.trim(),p_public_name:document.getElementById("iv-public").value.trim(),p_bio:document.getElementById("iv-bio").value,p_content_categories:document.getElementById("iv-cats").value.split(",").map(x=>x.trim()).filter(Boolean),p_audience_country:document.getElementById("iv-country").value,p_audience_languages:document.getElementById("iv-langs").value.split(",").map(x=>x.trim()).filter(Boolean),p_audience_size_estimate:document.getElementById("iv-size").value?Number(document.getElementById("iv-size").value):null});
  await rpc("influencer_social_account_save",{p_platform:document.getElementById("iv-platform").value,p_handle:document.getElementById("iv-handle").value.trim(),p_profile_url:document.getElementById("iv-url").value.trim(),p_follower_count:document.getElementById("iv-followers").value?Number(document.getElementById("iv-followers").value):null});
  await rpc("influencer_application_submit",{});location.hash="#/programme-influenceur";
 }catch(x){msg(x.message,true);b.disabled=false;}};
}
async function invite(action,id,form){let b=form.querySelector("button");b.disabled=true;try{await mail(action,{email:document.getElementById(id).value.trim()});msg("Invitation envoyée.");form.reset();}catch(e){msg(e.message,true);}finally{b.disabled=false;}}
async function dashboard(){
 let u=me();if(!u)return login("Espace influenceur");let a=await appFor(u.id).catch(()=>null);if(!a||a.status!=="verified"){out(head("Espace influenceur","Votre candidature doit être vérifiée.")+'<div class="iv-card"><a class="iv-btn gold" href="#/programme-influenceur">Voir ma candidature</a></div>');return;}
 try{
  let z=await Promise.all([rpc("influencer_dashboard_summary",{}),rpc("influencer_my_referral_code",{}),get("influencer_client_invitations","select=id,email_normalized,status,expires_at&influencer_id=eq."+u.id+"&order=created_at.desc&limit=15"),get("influencer_shop_invitations","select=id,email_normalized,status,shop_id,expires_at&influencer_id=eq."+u.id+"&order=created_at.desc&limit=15"),get("influencer_commissions","select=order_id,base_cents,amount_cents,reversed_cents,offset_cents,status&influencer_id=eq."+u.id+"&order=created_at.desc&limit=20")]);
  let d=z[0],code=z[1],ci=z[2]||[],si=z[3]||[],co=z[4]||[],link=location.origin+"/#/compte?ref="+encodeURIComponent(code||""),available=Math.max(0,Number(d.commission_available_cents||0));
  out(head("Espace influenceur","Bienvenue "+(a.public_name||"partenaire")+". Gérez vos parrainages et vos boutiques.")+
   '<div class="iv-grid"><div class="iv-stat"><strong>'+E(d.client_referrals||0)+'</strong><span class="iv-muted">Clients parrainés</span></div><div class="iv-stat"><strong>'+E(d.seller_shops_authorized||0)+'</strong><span class="iv-muted">Boutiques autorisées</span></div><div class="iv-stat"><strong>'+E(d.attributed_orders||0)+'</strong><span class="iv-muted">Ventes attribuées</span></div><div class="iv-stat"><strong>'+M(d.commission_available_cents)+'</strong><span class="iv-muted">Commissions disponibles</span></div></div>'+
   '<div class="iv-card"><h2>Votre code</h2><div class="iv-copy">'+E(code||"Indisponible")+'</div><p class="iv-muted">Lien de parrainage client :</p><div class="iv-copy">'+E(link)+'</div><button class="iv-btn light" id="iv-copy">Copier le lien</button></div>'+
   '<div class="iv-card"><h2>Inviter un client</h2><p class="iv-muted">Le client reçoit un e-mail avec un lien personnel valable 7 jours. Il accepte après connexion et confirmation de son adresse.</p><form id="iv-ci">'+f("iv-ce","Adresse e-mail","client@exemple.com","email")+'<button class="iv-btn gold">Envoyer l’invitation</button></form></div>'+
   '<div class="iv-card"><h2>Inviter un vendeur</h2><p class="iv-muted">Le vendeur accepte l’invitation puis donne séparément son accord sur les autorisations demandées.</p><form id="iv-si">'+f("iv-se","Adresse e-mail","vendeur@exemple.com","email")+'<button class="iv-btn gold">Envoyer l’invitation</button></form></div>'+
   '<div class="iv-card"><h2>Invitations clients</h2>'+ci.map(x=>'<div class="iv-item"><strong>'+E(x.email_normalized)+'</strong> <span class="iv-tag">'+E(x.status)+'</span></div>').join("")+'</div>'+
   '<div class="iv-card"><h2>Invitations vendeurs</h2>'+si.map(x=>'<div class="iv-item"><strong>'+E(x.email_normalized)+'</strong> <span class="iv-tag">'+E(x.status)+'</span>'+(x.status==="shop_created"&&x.shop_id?'<button class="iv-btn gold" data-req="'+E(x.id)+'" data-shop="'+E(x.shop_id)+'">Demander l’accès</button>':"")+'</div>').join("")+'</div>'+
   '<div class="iv-card"><h2>Commissions</h2><p class="iv-muted">2 % pour les ventes éligibles pendant 12 mois.</p>'+co.map(x=>'<div class="iv-item"><strong>'+M(Number(x.amount_cents)-Number(x.reversed_cents||0)-Number(x.offset_cents||0))+'</strong><span class="iv-tag">'+E(x.status)+'</span><p class="iv-muted">Commande '+E(String(x.order_id).slice(0,8))+'</p></div>').join("")+'</div><div class="iv-card"><h2>Demander un retrait</h2><p class="iv-muted">Commissions disponibles : '+M(available)+'. Les frais éventuels sont calculés avant l’envoi. Minimum : 75 GDS. La demande reste soumise à validation.</p><form id="iv-withdraw">'+f("iv-withdraw-amount","Montant en GDS","75","number","")+'<div class="iv-field"><label for="iv-withdraw-provider">Recevoir sur</label><select id="iv-withdraw-provider"><option value="moncash">MonCash</option><option value="natcash">NatCash</option></select></div>'+f("iv-withdraw-phone","Numéro MonCash / NatCash","8 chiffres","tel","")+f("iv-withdraw-proof","Mot de passe VAlex ou code de retrait","","password","")+'<button class="iv-btn gold" '+(available<7500?'disabled':'')+'>Envoyer la demande de retrait</button></form></div><a class="iv-btn light" href="#/groupes-influenceurs">Mes groupes d’influenceurs</a>');
  root().querySelector("#iv-copy").onclick=async()=>{try{await navigator.clipboard.writeText(link);msg("Lien copié.");}catch(_){msg("Copiez le lien affiché.");}};
  root().querySelector("#iv-ci").onsubmit=e=>{e.preventDefault();invite("invite_client","iv-ce",e.currentTarget);};
  root().querySelector("#iv-si").onsubmit=e=>{e.preventDefault();invite("invite_seller","iv-se",e.currentTarget);};
  root().querySelectorAll("[data-req]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await mail("request_access",{invitation_id:b.dataset.req,shop_id:b.dataset.shop});msg("Demande transmise au vendeur. Elle attend son accord.");dashboard();}catch(e){msg(e.message,true);b.disabled=false;}});
 root().querySelector("#iv-withdraw").onsubmit=async e=>{
   e.preventDefault();const b=e.currentTarget.querySelector("button");b.disabled=true;
   try{
    const amount=Number(document.getElementById("iv-withdraw-amount").value);
    const phone=document.getElementById("iv-withdraw-phone").value.trim();
    const provider=document.getElementById("iv-withdraw-provider").value;
    if(!['moncash','natcash'].includes(provider))throw new Error('Choisissez MonCash ou NatCash.');
    if(!Number.isFinite(amount)||amount<75)throw new Error("Le retrait minimum est de 75 GDS.");
    const cents=Math.round(amount*100);
    if(cents>available)throw new Error("Le montant dépasse les commissions disponibles affichées.");
    if(!/^[0-9]{8}$/.test(phone))throw new Error("Entrez un numéro composé d’au moins 8 chiffres.");
    const proofInput=document.getElementById("iv-withdraw-proof"),security=await rpc("wallet_security_status");
    if(!security?.has_password&&!security?.has_pin)throw new Error("Créez d’abord votre code de retrait : ouvrez votre portefeuille et touchez Retirer.");
    if(!proofInput.value)throw new Error("Entrez votre mot de passe ou votre code de retrait.");
    const proof=await rpc("wallet_proof_create",{p_secret:proofInput.value,p_action:"withdrawal",p_amount_cents:cents,p_target:null});proofInput.value="";
    if(!proof?.ok)throw new Error(proof?.error==="locked"?"Trop d’essais. Attendez 15 minutes.":"Mot de passe ou code incorrect.");
    const id=await rpc("withdrawal_request",{p_amount_cents:cents,p_provider:provider,p_destination:phone,p_idempotency_key:crypto.randomUUID()});
    out(head("Demande de retrait enregistrée","Votre demande a été envoyée à VAlex pour traitement.")+'<div class="iv-card iv-success"><p>Référence : '+E(id)+'</p><p>Montant demandé : '+M(cents)+'</p><p>Le net versé et le statut seront visibles dans vos demandes.</p><a class="iv-btn gold" href="#/espace-influenceur">Retour à mon espace</a></div>');
   }catch(err){msg(err.message,true);b.disabled=false;}
  };
 }catch(e){out(head("Espace influenceur","Chargement impossible.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');}
}
async function acceptClient(){let token=route().q.get("token")||sessionStorage.getItem("iv-client-token")||"";if(token)sessionStorage.setItem("iv-client-token",token);if(!me())return login("Invitation client");if(!token){out(head("Invitation client","Lien manquant."));return;}out(head("Invitation client","Vérification en cours…"));try{await rpc("influencer_client_invitation_accept",{p_token:token});sessionStorage.removeItem("iv-client-token");out(head("Parrainage accepté","Votre compte est maintenant rattaché à votre parrain.")+'<div class="iv-card iv-success">Invitation acceptée.</div><a class="iv-btn gold" href="#/explorer">Découvrir VAlex</a>');}catch(e){out(head("Invitation non acceptée","Connectez-vous avec l’adresse e-mail qui a reçu le lien.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');}}
function sellerAccessActions(){
 return '<div class="iv-actions"><a class="iv-btn gold" href="#/programme-ambassadeur?access=manage">Gérer les autorisations</a><a class="iv-btn light" href="/gestion-acces-install.html">Installer l’application</a></div><p class="iv-muted">Examinez chaque demande et choisissez les droits avant toute activation. Vous pourrez ensuite les modifier ou les révoquer.</p>';
}
async function acceptSeller(){
 let token=route().q.get("token")||sessionStorage.getItem("iv-seller-token")||"";
 if(token)sessionStorage.setItem("iv-seller-token",token);
 if(!me())return login("Invitation vendeur");
 let id=sessionStorage.getItem("iv-seller-invite")||"";
 try{
  if(token){
   id=await rpc("influencer_shop_invitation_accept",{p_token:token});
   sessionStorage.setItem("iv-seller-invite",id);
   sessionStorage.removeItem("iv-seller-token");
  }
  if(!id)throw new Error("Lien ou identifiant d’invitation manquant. Rouvrez le message reçu.");
  const invRows=await get("influencer_shop_invitations","select=id,status,shop_id&id=eq."+encodeURIComponent(id)+"&limit=1");
  const inv=invRows&&invRows[0];
  if(!inv)throw new Error("Invitation introuvable pour ce compte.");
  if(inv.status==="authorized"){
   out(head("Collaboration autorisée","Le vendeur a accepté les autorisations de gestion.")+
    '<div class="iv-card iv-success"><p>Les droits de collaboration sont actifs.</p><a class="iv-btn gold" href="#/espace-influenceur">Mon espace influenceur</a></div>');
   return;
  }
  if(inv.status==="shop_created"&&inv.shop_id){
   const linked=await get("shops","select=id,name,slug&id=eq."+encodeURIComponent(inv.shop_id)+"&limit=1");
   out(head("Boutique associée","Votre boutique est liée à cette invitation. Aucun droit n’est accordé sans une demande distincte et votre accord.")+
    '<div class="iv-card iv-success"><h2>'+E(linked&&linked[0]&&linked[0].name||"Votre boutique")+'</h2><p>Le vendeur garde le contrôle de son compte et de sa boutique.</p></div>'+sellerAccessActions());
   return;
  }
  const shops=await get("shops","select=id,name,slug&owner_id=eq."+encodeURIComponent(me().id)+"&limit=30");
  if(!shops||!shops.length){
   out(head("Invitation acceptée","Vous pouvez maintenant créer votre boutique. Elle sera associée automatiquement si cette invitation est la seule en attente de rattachement.")+
    '<div class="iv-card iv-success"><p>Aucun accès n’a encore été accordé à l’influenceur.</p><div class="iv-actions"><a class="iv-btn gold" href="#/devenir-vendeur">Ouvrir ma boutique</a><button class="iv-btn light" id="iv-refresh-shops">J’ai créé ma boutique</button></div></div>');
   root().querySelector("#iv-refresh-shops").onclick=()=>acceptSeller();
   return;
  }
  if(shops.length===1){
   await rpc("influencer_shop_invitation_link_existing",{p_invitation_id:id,p_shop_id:shops[0].id});
   out(head("Boutique associée","Votre boutique est liée à l’invitation. Aucun droit n’est actif avant votre consentement.")+
    '<div class="iv-card iv-success"><h2>'+E(shops[0].name)+'</h2><p>Une demande d’autorisation distincte devra être examinée par vous.</p></div>'+sellerAccessActions());
   return;
  }
  out(head("Choisir la boutique","Vous possédez plusieurs boutiques. Choisissez celle concernée par cette invitation.")+
   '<div class="iv-card iv-success"><p>Associer une boutique ne donne aucun droit d’accès. Vous déciderez séparément des autorisations.</p><form id="iv-link-shop"><div class="iv-field"><label for="iv-shop-choice">Votre boutique</label><select id="iv-shop-choice">'+shops.map(s=>'<option value="'+E(s.id)+'">'+E(s.name)+'</option>').join("")+'</select></div><div class="iv-actions"><button class="iv-btn gold">Associer cette boutique</button><a class="iv-btn light" href="#/devenir-vendeur">Créer une nouvelle boutique</a></div></form></div>');
  root().querySelector("#iv-link-shop").onsubmit=async e=>{
   e.preventDefault();const b=e.currentTarget.querySelector("button");b.disabled=true;
   try{await rpc("influencer_shop_invitation_link_existing",{p_invitation_id:id,p_shop_id:document.getElementById("iv-shop-choice").value});acceptSeller();}
   catch(err){msg(err.message,true);b.disabled=false;}
  };
 }catch(e){
  out(head("Invitation non finalisée","Le lien ne peut pas être associé à une boutique.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');
 }
}
async function consent(){let id=route().q.get("request")||sessionStorage.getItem("iv-consent-request");if(id)sessionStorage.setItem("iv-consent-request",id);if(!me())return login("Autorisation de boutique");if(!id){out(head("Autorisation","Référence manquante."));return;}try{let a=await rpc("influencer_seller_pending_requests",{}),r=(a||[]).find(x=>x.request_id===id);if(!r)throw new Error("Demande absente ou déjà traitée.");let social=(r.social_accounts||[]).map(s=>'<div class="iv-item"><strong>'+E(s.platform)+' · '+E(s.handle)+'</strong><p>'+E(s.profile_url)+'</p><span class="iv-tag">'+E(s.verification_status)+'</span><span class="iv-tag">'+E(s.follower_count||0)+' abonnés déclarés</span></div>').join("");let ps=(r.requested_permissions||[]).map(p=>'<label class="iv-check"><input type="checkbox" value="'+E(p)+'" checked> '+E(P[p]||p)+'</label>').join("");out(head("Examiner une demande","Boutique : "+r.shop_name+". Aucun accès n’est actif avant votre décision.")+'<div class="iv-card"><h2>'+E(r.influencer_public_name)+'</h2><p>'+E(r.influencer_bio||"")+'</p>'+social+'</div><div class="iv-card"><h2>Autorisations demandées</h2><div class="iv-checks" id="iv-ps">'+ps+'</div><div class="iv-field"><label for="iv-level">Niveau</label><select id="iv-level"><option value="publisher">Publication de produits</option><option value="manager">Gestion</option><option value="extended">Gestion étendue</option></select></div><div class="iv-field"><label for="iv-note">Note facultative</label><textarea id="iv-note"></textarea></div><button class="iv-btn gold" id="iv-yes">Accorder les droits cochés</button> <button class="iv-btn red" id="iv-no">Refuser</button></div>');root().querySelector("#iv-level").value=r.requested_access_level||"publisher";async function decide(ok){let b=root().querySelector(ok?"#iv-yes":"#iv-no");b.disabled=true;try{let perms=ok?Array.from(root().querySelectorAll("#iv-ps input:checked")).map(x=>x.value):[];if(ok&&!perms.includes("products.read"))throw new Error("La lecture des produits est nécessaire.");await rpc("influencer_shop_access_decide",{p_request_id:id,p_approve:ok,p_access_level:root().querySelector("#iv-level").value,p_permissions:perms,p_note:root().querySelector("#iv-note").value});sessionStorage.removeItem("iv-consent-request");let text=ok?"Accès accordé. Vous pouvez le révoquer.":"Demande refusée.";try{await mail("access_decision_notice",{request_id:id});}catch(e){text+=" E-mail non envoyé : "+e.message;}out(head("Décision enregistrée",text)+'<div class="iv-card iv-success">'+E(text)+'</div><a class="iv-btn gold" href="#/autorisations-influenceur">Mes autorisations</a>');}catch(e){msg(e.message,true);b.disabled=false;}}root().querySelector("#iv-yes").onclick=()=>decide(true);root().querySelector("#iv-no").onclick=()=>decide(false);}catch(e){out(head("Demande indisponible","Cette demande n’est plus accessible.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');}}
async function accessPage(){if(!me())return login("Autorisations boutique");try{let shops=await get("shops","select=id,name&owner_id=eq."+me().id+"&limit=30"),pending=await rpc("influencer_seller_pending_requests",{});let h='<div class="iv-card"><h2>Demandes en attente</h2>'+((pending||[]).map(r=>'<div class="iv-item"><strong>'+E(r.influencer_public_name)+' · '+E(r.shop_name)+'</strong><p>'+E((r.requested_permissions||[]).map(p=>P[p]||p).join(", "))+'</p><a class="iv-btn gold" href="#/consentement-influenceur?request='+E(r.request_id)+'">Examiner</a></div>').join("")||'<p class="iv-muted">Aucune demande.</p>')+'</div>';for(let s of shops||[]){let rows=await rpc("influencer_seller_access_list",{p_shop_id:s.id}).catch(()=>[]);h+='<div class="iv-card"><h2>'+E(s.name)+'</h2>'+((rows||[]).map(a=>'<div class="iv-item"><strong>'+E(a.influencer_public_name)+'</strong><span class="iv-tag">'+E(a.access_status)+'</span><p>'+E((a.permissions||[]).map(p=>P[p]||p).join(", "))+'</p><p class="iv-muted">Attribution 2 % jusqu’au '+E(a.commission_ends_at?new Date(a.commission_ends_at).toLocaleDateString("fr-FR"):"—")+'. La révocation ne la supprime pas.</p>'+(a.access_status==="active"?'<button class="iv-btn red" data-revoke="'+E(a.access_id)+'">Révoquer</button>':"")+'</div>').join("")||'<p class="iv-muted">Aucun accès actif.</p>')+'</div>';}out(head("Autorisations de boutique","Vous contrôlez les accès. Les paiements, soldes et retraits restent privés.")+h);root().querySelectorAll("[data-revoke]").forEach(b=>b.onclick=async()=>{if(!confirm("Révoquer cet accès ?"))return;try{await rpc("influencer_shop_access_revoke",{p_access_id:b.dataset.revoke,p_note:"Révoqué par le vendeur"});accessPage();}catch(e){msg(e.message,true);}});}catch(e){out(head("Autorisations","Chargement impossible.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');}}
async function groupPage(){if(!me())return login("Groupes influenceurs");try{let g=await rpc("influencer_my_groups",{});out(head("Groupes d’influenceurs","Créez un groupe privé et invitez des influenceurs vérifiés.")+'<div class="iv-card"><h2>Créer un groupe</h2><form id="iv-new">'+f("iv-name","Nom du groupe","Créateurs du Nord")+ta("iv-desc","Description","")+'<button class="iv-btn gold">Créer</button></form></div><div class="iv-card"><h2>Inviter par nom d’utilisateur</h2><form id="iv-add">'+f("iv-gid","ID du groupe","UUID")+f("iv-user","Nom d’utilisateur VAlex","utilisateur")+'<button class="iv-btn gold">Inviter</button></form></div><div class="iv-card"><h2>Mes groupes</h2>'+((g||[]).map(x=>'<div class="iv-item"><strong>'+E(x.group_name)+'</strong><p class="iv-muted">'+E(x.membership_status)+' · '+E(x.member_count)+' membres</p>'+(x.membership_status==="invited"?'<button class="iv-btn gold" data-g="'+E(x.group_id)+'" data-a="true">Accepter</button> <button class="iv-btn light" data-g="'+E(x.group_id)+'" data-a="false">Refuser</button>':"")+'</div>').join("")||'<p>Aucun groupe.</p>')+'</div>');root().querySelector("#iv-new").onsubmit=async e=>{e.preventDefault();try{await rpc("influencer_group_create",{p_name:document.getElementById("iv-name").value,p_description:document.getElementById("iv-desc").value});groupPage();}catch(x){msg(x.message,true);}};root().querySelector("#iv-add").onsubmit=async e=>{e.preventDefault();try{await rpc("influencer_group_invite_by_username",{p_group_id:document.getElementById("iv-gid").value,p_username:document.getElementById("iv-user").value});msg("Invitation créée.");}catch(x){msg(x.message,true);}};root().querySelectorAll("[data-g]").forEach(b=>b.onclick=async()=>{try{await rpc("influencer_group_respond",{p_group_id:b.dataset.g,p_accept:b.dataset.a==="true"});groupPage();}catch(x){msg(x.message,true);}});}catch(e){out(head("Groupes","Chargement impossible.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');}}
async function autoReferral(){let r=route(),code=r.q.get("ref"),u=me();if(!code||!u)return;let k="iv-ref-"+u.id+"-"+code;if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,"1");try{await rpc("influencer_client_referral_attach",{p_code:code,p_source:"share_link"});}catch(_){}}
function shortcut(){
 let r=route();
 if(!me()||!['compte','devenir-vendeur','espace-partenaire','acces-delegues','vendeur'].includes(r.p))return;
 if(sessionStorage.getItem('iv-seller-invite')&&!root().querySelector('.iv-seller-return')){
  let y=document.createElement('div');y.className='iv-shortcut iv-seller-return';
  y.innerHTML='<strong>Finaliser une invitation vendeur</strong><a href=#/invitation-vendeur>Choisir ma boutique</a>';root().prepend(y);
 }
}
async function googleOnboarding(){
 const u=me();if(!u)return;
 if(window.__vaGoogleCheckUser===u.id)return;window.__vaGoogleCheckUser=u.id;
 if(sessionStorage.getItem("iv-client-token")){location.hash="#/invitation-client";return;}
 if(sessionStorage.getItem("iv-seller-token")){location.hash="#/invitation-vendeur";return;}
 const consentId=sessionStorage.getItem("iv-consent-request");
 if(consentId){location.hash="#/consentement-influenceur?request="+encodeURIComponent(consentId);return;}
 const am=u.app_metadata||{};
 const isGoogle=(Array.isArray(am.providers)&&am.providers.includes("google"))||am.provider==="google"||(u.identities||[]).some(x=>x.provider==="google");
 if(!isGoogle){await autoReferral();return;}
 let rows=[];
 try{rows=await get("profiles","select=id,first_name,last_name,age,phone,department,city,username,role&id=eq."+encodeURIComponent(u.id)+"&limit=1");}
 catch(_){return;}
 const p=rows&&rows[0];if(!p)return;
 // The native account page owns the single Google completion form.
 // Keep referral handling for profiles that are already complete.
 if(p.first_name&&p.last_name&&p.age&&p.phone&&p.department&&p.city&&p.username)await autoReferral();
}
const PAGES={"programme-influenceur":applyPage,"espace-influenceur":dashboard,"invitation-client":acceptClient,"invitation-vendeur":acceptSeller,"consentement-influenceur":consent,"autorisations-influenceur":accessPage,"groupes-influenceurs":groupPage};
let busy=false;
async function boot(){if(!document.getElementById("iv-css")){let s=document.createElement("style");s.id="iv-css";s.textContent=CSS;document.head.appendChild(s);}async function run(){let r=route(),fn=PAGES[r.p];if(!fn){if(me()&&sessionStorage.getItem("iv-client-token")){location.hash="#/invitation-client";return;}if(me()&&sessionStorage.getItem("iv-seller-token")){location.hash="#/invitation-vendeur";return;}if(r.p==="compte"&&me()){await googleOnboarding();if(route().p==="compte")shortcut();return;}shortcut();autoReferral();return;}if(busy)return;busy=true;try{await fn();}catch(e){out(head("Erreur","Programme indisponible.")+'<div class="iv-card iv-error">'+E(e.message)+'</div>');}finally{busy=false;root().dataset.ivRoute=r.p;}}await run();window.addEventListener("hashchange",()=>setTimeout(run,120));new MutationObserver(()=>{let r=route();if((PAGES[r.p]&&root().dataset.ivRoute!==r.p)||(r.p==="compte"&&me()))setTimeout(run,100);else shortcut();}).observe(root(),{childList:true});}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else boot();