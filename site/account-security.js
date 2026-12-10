/* VAlex — sécurité du compte et récupération Supabase Auth. */
(() => {
 "use strict";
 const DB=()=>window.sb||null,ROOT=()=>document.getElementById("view");
 const route=()=>String(location.hash||"").replace(/^#\/?/,"").split(/[/?]/)[0].toLowerCase();
 const e=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const add=(p,n)=>{p.appendChild(n);return n;};
 const style=".vsec{max-width:650px;margin:18px auto;padding:16px;color:#202938}.vsec-card{border:1px solid #e3e8ef;background:#fff;border-radius:15px;padding:20px}.vsec label{display:block;font-weight:700;font-size:13px;margin:14px 0 6px}.vsec input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #ccd5e1;border-radius:9px;font:inherit}.vsec button{border:0;border-radius:9px;background:#ff6a00;color:white;padding:12px 16px;font-weight:700;margin-top:14px}.vsec button:disabled{opacity:.5}.vsec-msg{padding:12px;background:#f2f5f8;border-radius:9px;margin:12px 0;font-size:14px}.vsec-error{background:#fff0ef;color:#922b25}.vsec-help{font-size:13px;line-height:1.6;color:#667181}.vsec .vsec-secondary{background:#eef1f5;color:#202938}";
 let recoveryEvent=false,countdownTimer=null;
 const isRecovery=()=>{let stored=false;try{stored=sessionStorage.getItem("valex-password-recovery")==="1";}catch(_){}return recoveryEvent||new URLSearchParams(location.search).get("auth")==="recovery"||/type=recovery/i.test(location.hash)||stored;};
 function showMessage(node,text,error=false){node.hidden=false;node.className="vsec-msg"+(error?" vsec-error":"");node.textContent=text;}
 function startCooldown(button,note,seconds=60){
  clearInterval(countdownTimer);let left=seconds;button.disabled=true;
  const paint=()=>{button.textContent="Renvoyer un email ("+left+" s)";note.textContent="Vous pourrez demander un nouvel email dans "+left+" secondes.";};
  paint();countdownTimer=setInterval(()=>{left--;if(left<=0){clearInterval(countdownTimer);countdownTimer=null;button.disabled=false;button.textContent="Renvoyer le lien";note.textContent="Vous pouvez demander un nouvel email si nécessaire.";return;}paint();},1000);
 }
 async function render(){
  clearInterval(countdownTimer);countdownTimer=null;
  const host=ROOT();if(!host)return;host.replaceChildren();const page=add(host,e("div",null,"vsec"));
  const card=add(page,e("section",null,"vsec-card"));
  const db=DB();if(!db){add(card,e("h1","Sécurité du compte"));add(card,e("p","Service de connexion indisponible. Rechargez la page.","vsec-msg vsec-error"));return;}
  const recovery=isRecovery();
  if(recovery){
   add(card,e("h1","Créer un nouveau mot de passe"));
   add(card,e("p","Vous êtes dans le parcours de récupération. Aucun ancien mot de passe ne sera demandé."));
   const msg=add(card,e("p","","vsec-msg"));msg.hidden=true;
   const form=add(card,e("form"));
   const field=(label,id)=>{add(form,e("label",label));const x=add(form,e("input"));x.id=id;x.type="password";x.autocomplete="new-password";x.required=true;x.minLength=12;return x;};
   const next=field("Nouveau mot de passe (12 caractères minimum)","vsec-new");
   const confirm=field("Confirmer le nouveau mot de passe","vsec-confirm");
   const button=add(form,e("button","Enregistrer le nouveau mot de passe"));button.type="submit";
   form.onsubmit=async ev=>{ev.preventDefault();button.disabled=true;msg.hidden=true;
    try{
     if(next.value.length<12)throw new Error("Le nouveau mot de passe doit contenir au moins 12 caractères.");
     if(next.value!==confirm.value)throw new Error("Les deux mots de passe ne correspondent pas.");
     const {data:sessionData,error:sessionError}=await db.auth.getSession();
     if(sessionError)throw sessionError;
     if(!sessionData?.session)throw new Error("Le lien de récupération est invalide ou expiré. Demandez un nouveau lien depuis Mon compte.");
     const {error}=await db.auth.updateUser({password:next.value});if(error)throw error;
     next.value="";confirm.value="";sessionStorage.removeItem("valex-password-recovery");
     history.replaceState(null,"",location.pathname+"#/compte");
     showMessage(msg,"Votre mot de passe a été modifié avec succès. Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.");
     button.textContent="Mot de passe enregistré";
    }catch(err){showMessage(msg,String(err.message||err).slice(0,240),true);button.disabled=false;}
   };
   const back=add(card,e("a","Retour à Mon compte"));back.href="#/compte";back.style.display="inline-block";back.style.marginTop="14px";
   return;
  }
  add(card,e("h1","Sécurité du compte"));
  add(card,e("p","Modifiez votre mot de passe. Si vous l'avez oublié, utilisez la récupération par email : elle ne demande jamais l'ancien mot de passe."));
  const {data,error}=await db.auth.getUser(),user=data&&data.user;
  if(error||!user){add(card,e("p","Connectez-vous pour gérer votre mot de passe.","vsec-msg"));const a=add(card,e("a","Connexion VAlex"));a.href="#/compte";return;}
  add(card,e("p","Compte : "+(user.email||"adresse non disponible"),"vsec-help"));
  const msg=add(card,e("p","","vsec-msg"));msg.hidden=true;
  const form=add(card,e("form"));
  const field=(label,id,type,autocomplete)=>{add(form,e("label",label));const x=add(form,e("input"));x.id=id;x.type=type;x.autocomplete=autocomplete;x.required=true;return x;};
  const current=field("Mot de passe actuel","vsec-current","password","current-password");
  const next=field("Nouveau mot de passe (12 caractères minimum)","vsec-new","password","new-password");next.minLength=12;
  const confirm=field("Confirmer le nouveau mot de passe","vsec-confirm","password","new-password");confirm.minLength=12;
  const button=add(form,e("button","Modifier le mot de passe"));button.type="submit";
  const reset=add(card,e("button","Mot de passe oublié ? Recevoir un lien par email"));reset.type="button";reset.className="vsec-secondary";
  const cooldownNote=add(card,e("p","","vsec-help"));
  reset.onclick=async()=>{
   reset.disabled=true;reset.textContent="Envoi en cours…";
   try{
    const {error}=await db.auth.resetPasswordForEmail(user.email,{redirectTo:location.origin+location.pathname+"?auth=recovery"});
    if(error)throw error;
    showMessage(msg,"Demande acceptée. Un email de récupération a été demandé pour "+user.email+". Consultez votre boîte de réception et vos courriers indésirables. Ouvrez le lien sur cet appareil pour choisir un nouveau mot de passe.");
    startCooldown(reset,cooldownNote,60);
   }catch(err){showMessage(msg,"Impossible de demander la réinitialisation : "+String(err.message||err).slice(0,180),true);reset.disabled=false;reset.textContent="Mot de passe oublié ? Recevoir un lien par email";}
  };
  form.onsubmit=async ev=>{ev.preventDefault();msg.hidden=true;button.disabled=true;
   try{
    if(next.value.length<12)throw new Error("Le nouveau mot de passe doit contenir au moins 12 caractères.");
    if(next.value!==confirm.value)throw new Error("Les deux nouveaux mots de passe ne correspondent pas.");
    if(next.value===current.value)throw new Error("Choisissez un mot de passe différent de l’actuel.");
    const {error:loginError}=await db.auth.signInWithPassword({email:user.email,password:current.value});
    if(loginError)throw new Error("Le mot de passe actuel est incorrect. Si vous l’avez oublié, utilisez « Mot de passe oublié ? ».");
    const {data:aal,error:aalError}=await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if(!aalError&&aal&&aal.nextLevel==="aal2"&&aal.currentLevel!=="aal2")throw new Error("Votre compte exige une vérification MFA supplémentaire avant de changer le mot de passe.");
    const {error}=await db.auth.updateUser({password:next.value});if(error)throw error;
    current.value="";next.value="";confirm.value="";
    showMessage(msg,"Mot de passe modifié avec succès.");
   }catch(err){showMessage(msg,String(err.message||err).slice(0,240),true);}
   finally{button.disabled=false;}
  };
  add(card,e("p","Conseil : utilisez un mot de passe unique et ne le transmettez jamais au support VAlex.","vsec-help"));
 }
 window.VAlexAccountSecurity={render};
 if(window.sb?.auth?.onAuthStateChange){window.sb.auth.onAuthStateChange((event)=>{if(event==="PASSWORD_RECOVERY"){recoveryEvent=true;try{sessionStorage.setItem("valex-password-recovery","1");}catch(_){}setTimeout(()=>{history.replaceState(null,"",location.pathname+"#/securite-compte");render();},0);}});}
 function dispatch(){if(route()==="securite-compte")render();}
 if(!document.getElementById("vsec-style")){const s=document.createElement("style");s.id="vsec-style";s.textContent=style;document.head.appendChild(s);}
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",dispatch,{once:true});else dispatch();
})();