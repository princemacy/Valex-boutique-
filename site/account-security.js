/* VAlex — changement de mot de passe via Supabase Auth, jamais dans profiles. */
(() => {
 "use strict";
 const DB=()=>window.sb||null,ROOT=()=>document.getElementById("view");
 const route=()=>String(location.hash||"").replace(/^#\/?/,"").split(/[/?]/)[0].toLowerCase();
 const e=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const add=(p,n)=>{p.appendChild(n);return n;};
 const style=".vsec{max-width:650px;margin:18px auto;padding:16px;color:#202938}.vsec-card{border:1px solid #e3e8ef;background:#fff;border-radius:15px;padding:20px}.vsec label{display:block;font-weight:700;font-size:13px;margin:14px 0 6px}.vsec input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #ccd5e1;border-radius:9px;font:inherit}.vsec button{border:0;border-radius:9px;background:#ff6a00;color:white;padding:12px 16px;font-weight:700;margin-top:14px}.vsec button:disabled{opacity:.5}.vsec-msg{padding:12px;background:#f2f5f8;border-radius:9px;margin:12px 0;font-size:14px}.vsec-error{background:#fff0ef;color:#922b25}.vsec-help{font-size:13px;line-height:1.6;color:#667181}";
 async function render(){
  const host=ROOT();if(!host)return;host.replaceChildren();const page=add(host,e("div",null,"vsec"));
  const card=add(page,e("section",null,"vsec-card"));add(card,e("h1","Sécurité du compte"));add(card,e("p","Changez votre mot de passe directement dans Supabase Auth. VAlex ne stocke ni ne lit votre mot de passe."));
  const db=DB();if(!db){add(card,e("p","Service de connexion indisponible. Rechargez la page.","vsec-msg vsec-error"));return;}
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
  const reset=add(card,e("button","Je ne connais pas mon mot de passe actuel"));reset.type="button";reset.style.background="#eef1f5";reset.style.color="#202938";
  reset.onclick=async()=>{reset.disabled=true;try{const {error}=await db.auth.resetPasswordForEmail(user.email,{redirectTo:location.origin+location.pathname});if(error)throw error;msg.hidden=false;msg.textContent="Supabase a accepté la demande de réinitialisation. Consultez votre boîte de réception et vos spams.";current.value="";next.value="";confirm.value="";}catch(err){msg.hidden=false;msg.className="vsec-msg vsec-error";msg.textContent="Impossible de demander la réinitialisation : "+String(err.message||err).slice(0,180);}finally{reset.disabled=false;}};
  form.onsubmit=async ev=>{ev.preventDefault();msg.hidden=false;msg.className="vsec-msg";button.disabled=true;
   try{
    if(next.value.length<12)throw new Error("Le nouveau mot de passe doit contenir au moins 12 caractères.");
    if(next.value!==confirm.value)throw new Error("Les deux nouveaux mots de passe ne correspondent pas.");
    if(next.value===current.value)throw new Error("Choisissez un mot de passe différent de l’actuel.");
    const {data:login,error:loginError}=await db.auth.signInWithPassword({email:user.email,password:current.value});
    if(loginError||!login||!login.session)throw new Error("Le mot de passe actuel n’a pas été confirmé. Si vous l’avez oublié, utilisez la réinitialisation par e-mail.");
    const {data:aal,error:aalError}=await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if(!aalError&&aal&&aal.nextLevel==="aal2"&&aal.currentLevel!=="aal2")throw new Error("Votre compte exige une vérification MFA supplémentaire. Terminez cette vérification avant de changer le mot de passe.");
    const {error}=await db.auth.updateUser({password:next.value});if(error)throw error;
    current.value="";next.value="";confirm.value="";
    msg.textContent="Mot de passe modifié avec succès. Supabase Auth gère la mise à jour et la notification de sécurité.";
   }catch(err){msg.className="vsec-msg vsec-error";msg.textContent=String(err.message||err).slice(0,240);}
   finally{button.disabled=false;}
  };
  add(card,e("p","Conseil : utilisez un mot de passe unique, long et non réutilisé sur un autre site. Ne le transmettez jamais au support VAlex.","vsec-help"));
 }
 window.VAlexAccountSecurity={render};
 function dispatch(){if(route()==="securite-compte")render();}
 if(!document.getElementById("vsec-style")){const s=document.createElement("style");s.id="vsec-style";s.textContent=style;document.head.appendChild(s);}
 window.addEventListener("hashchange",dispatch);if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",dispatch,{once:true});else dispatch();
})();