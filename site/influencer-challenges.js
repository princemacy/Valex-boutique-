/* VAlex — Défis influenceurs : UI branchée aux RPC et tables existants.
 * Le paiement, les réservations et la vérification de vues restent côté serveur.
 */
(() => {
  "use strict";
  const DB=()=>window.sb||null, ROOT=()=>document.getElementById("view");
  const ROUTES=new Set(["defis-influenceur","defis-influenceurs"]);
  const css=`.vxch{max-width:980px;margin:16px auto 40px;color:#202938}.vxch-head{padding:22px;border-radius:16px;background:#17263e;color:white}.vxch-head h1{margin:0 0 8px}.vxch-card{background:#fff;border:1px solid #e3e8ef;border-radius:14px;padding:16px;margin:14px 0}.vxch-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}.vxch label{display:block;font-weight:700;font-size:13px;margin:9px 0 5px}.vxch input,.vxch textarea,.vxch select{box-sizing:border-box;width:100%;padding:11px;border:1px solid #d2d9e3;border-radius:9px;font:inherit}.vxch textarea{min-height:90px}.vxch-btn{border:0;border-radius:9px;background:#ff6a00;color:#fff;font-weight:700;padding:11px 15px;cursor:pointer;margin:6px 5px 0 0}.vxch-btn.secondary{background:#eef1f5;color:#202938}.vxch-btn:disabled{opacity:.45;cursor:not-allowed}.vxch-note{padding:11px;border-radius:9px;background:#f4f6f8;margin:10px 0;font-size:13px}.vxch-error{background:#fff0ef;color:#9b2525}.vxch-item{border:1px solid #e5e9ef;border-radius:12px;padding:13px;margin:9px 0}.vxch-item h3{margin:0 0 7px}.vxch-muted{color:#667181;font-size:13px;line-height:1.5}.vxch-tag{display:inline-block;background:#f0f2f5;border-radius:99px;padding:4px 8px;font-size:12px;margin:2px}`;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n;};
  const add=(p,n)=>{p.appendChild(n);return n;};
  const money=c=>((Number(c||0)/100).toLocaleString("fr-HT",{maximumFractionDigits:2})+" GDS");
  const date=d=>d?new Date(d).toLocaleDateString("fr-HT",{day:"2-digit",month:"short",year:"numeric"}):"—";
  function note(host,text,error=false){add(host,el("div",text,"vxch-note"+(error?" vxch-error":"")));}
  function card(host,title,subtitle){const c=add(host,el("section",null,"vxch-card"));add(c,el("h2",title));if(subtitle)add(c,el("p",subtitle,"vxch-muted"));return c;}
  function route(){return (location.hash||"").replace(/^#\/?/,"").split(/[/?]/)[0].toLowerCase();}
  function accountLink(){const root=ROOT(),menu=root&&root.querySelector(".lcard");if(!menu||menu.querySelector('a[href="#/defis-influenceur"]'))return;const a=el("a",null,"lrow");a.href="#/defis-influenceur";add(a,el("span","◆","valex-program-icon"));const t=add(a,el("span",null));add(t,el("strong","Défis influenceurs"));add(t,el("em","Campagnes, participation et récompenses"));add(a,el("span","›"));menu.appendChild(a);}
  async function render(){
    const host=ROOT();if(!host)return;host.replaceChildren();const page=add(host,el("div",null,"vxch"));
    const head=add(page,el("header",null,"vxch-head"));add(head,el("h1","Défis influenceurs"));add(head,el("p","Campagnes de création, récompenses et suivi des participations. Les montants et validations sont calculés par VAlex."));
    const client=DB();if(!client){note(page,"Connexion Supabase indisponible. Réessayez.",true);return;}
    const {data:userData,error:userError}=await client.auth.getUser();const user=userData&&userData.user;
    if(userError||!user){note(page,"Connectez-vous à VAlex pour accéder aux défis.");const a=add(page,el("a","Se connecter","vxch-btn"));a.href="#/compte";return;}
    let shops=[],products=[],tiktok=null,participations=[],challenges=[];
    try{
      const [sh,tt,pp,cc]=await Promise.all([
        client.from("shops").select("id,name,status,is_active,is_demo").eq("owner_id",user.id).limit(30),
        client.from("tiktok_accounts").select("user_id,display_name,connected_at").eq("user_id",user.id).maybeSingle(),
        client.from("challenge_participations").select("id,challenge_id,status,video_url,views_latest,views_checked_at,review_note,created_at").eq("creator_id",user.id).order("created_at",{ascending:false}).limit(50),
        client.from("influencer_challenges").select("id,shop_id,seller_id,title,brief,product_id,reward_cents,max_creators,min_views,target_views,min_days_public,deadline_at,fee_bps,reserved_cents,paid_cents,status,published_at,created_at").or("status.eq.open,seller_id.eq."+user.id).order("created_at",{ascending:false}).limit(80)
      ]);
      if(sh.error)throw sh.error;if(tt.error)throw tt.error;if(pp.error)throw pp.error;if(cc.error)throw cc.error;
      shops=(sh.data||[]).filter(x=>x.status==="approved"&&x.is_active&&!x.is_demo);tiktok=tt.data;participations=pp.data||[];challenges=cc.data||[];
      if(shops.length){
        const pr=await client.from("products").select("id,title,shop_id").in("shop_id",shops.map(x=>x.id)).eq("is_demo",false).eq("status","published").order("created_at",{ascending:false}).limit(100);
        if(pr.error)throw pr.error;products=pr.data||[];
      }
    }catch(e){note(page,"Chargement des données du défi impossible : "+String(e.message||e).slice(0,220),true);return;}
    const creator=card(page,"Compte créateur","Les défis rémunérés exigent un compte TikTok associé et une vidéo publique. La liaison OAuth TikTok n’est pas encore livrée dans la version actuelle du dépôt.");
    note(creator,tiktok?"TikTok associé : "+(tiktok.display_name||"compte connecté")+".":"Aucun compte TikTok n’est lié. Les candidatures sont bloquées tant que la connexion sécurisée n’est pas activée.");
    const seller=card(page,"Créer un défi pour ma boutique","La récompense est par créateur. VAlex réserve le budget et calcule la commission de défi de 10 % côté serveur; le vendeur doit publier le brouillon pour bloquer les fonds.");
    if(!shops.length){add(seller,el("p","Aucune boutique propriétaire active, approuvée et non démo n’est disponible pour publier un défi.","vxch-muted"));}
    else{
      const form=add(seller,el("form"));const grid=add(form,el("div",null,"vxch-grid"));
      const field=(parent,label,id,type,val,required=true)=>{const wrap=add(parent,el("div"));add(wrap,el("label",label));const x=add(wrap,el("input"));x.id=id;x.type=type;x.value=val||"";if(required)x.required=true;return x;};
      const selectWrap=add(grid,el("div"));add(selectWrap,el("label","Boutique"));const shop=add(selectWrap,el("select"));shops.forEach(s=>{const o=el("option",s.name+" ("+s.status+")");o.value=s.id;add(shop,o);});
      const title=field(grid,"Titre du défi","vxctitle","text","",true);title.maxLength=120;
      const reward=field(grid,"Récompense par créateur (GDS)","vxcreward","number","",true);reward.min="1";reward.step="0.01";
      const count=field(grid,"Nombre maximal de créateurs","vxccount","number","1",true);count.min="1";count.max="100";
      const min=field(grid,"Vues minimales","vxcmin","number","1000",true);min.min="1";
      const target=field(grid,"Objectif de vues","vxctarget","number","5000",true);target.min="1";
      const deadline=field(grid,"Date limite","vxcdeadline","datetime-local","",true);
      const briefWrap=add(form,el("div"));add(briefWrap,el("label","Consignes"));const brief=add(briefWrap,el("textarea"));brief.required=true;brief.maxLength=4000;brief.placeholder="Décrivez le contenu attendu, les règles et le produit à présenter.";
      const productWrap=add(grid,el("div"));add(productWrap,el("label","Produit de ma boutique (facultatif)"));const product=add(productWrap,el("select"));
      const loadShopProducts=()=>{product.replaceChildren();const none=el("option","Défi sans produit lié");none.value="";add(product,none);products.filter(x=>x.shop_id===shop.value).forEach(x=>{const o=el("option",x.title);o.value=x.id;add(product,o);});};shop.onchange=loadShopProducts;loadShopProducts();
      const button=add(form,el("button","Créer le brouillon","vxch-btn"));button.type="submit";
      const result=add(form,el("p","","vxch-muted"));
      deadline.min=new Date(Date.now()+3*86400000-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
      deadline.value=new Date(Date.now()+7*86400000-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
      form.onsubmit=async e=>{e.preventDefault();button.disabled=true;result.textContent="Création du défi…";try{
        const rewardCents=Math.round(Number(reward.value)*100),max=Number(count.value),minV=Number(min.value),targetV=Number(target.value),dt=new Date(deadline.value);
        if(!Number.isFinite(rewardCents)||rewardCents<=0||!Number.isInteger(max)||max<1||!Number.isInteger(minV)||minV<1||!Number.isInteger(targetV)||targetV<minV||!Number.isFinite(dt.getTime()))throw new Error("Vérifiez le montant, les limites et la date.");
        const {data:id,error}=await client.rpc("challenge_create",{p_shop:shop.value,p_title:title.value.trim(),p_brief:brief.value.trim(),p_reward_cents:rewardCents,p_max_creators:max,p_min_views:minV,p_target_views:targetV,p_deadline:dt.toISOString(),p_product:product.value||null});
        if(error)throw error;
        result.textContent="Brouillon créé. Vérifiez les conditions et publiez-le depuis la liste; le budget sera réservé uniquement à la publication.";
        await render();
      }catch(err){result.textContent="Impossible de créer le brouillon : "+String(err.message||err).slice(0,240);button.disabled=false;}};
    }
    const list=card(page,"Défis ouverts","Les offres visibles sont lues depuis influencer_challenges. Les places et la réservation sont contrôlées par la base.");
    if(!challenges.length)add(list,el("p","Aucun défi ouvert ou brouillon de vos boutiques pour le moment.","vxch-muted"));
    challenges.forEach(c=>{
      const item=add(list,el("article",null,"vxch-item"));add(item,el("h3",c.title));add(item,el("p",c.brief,"vxch-muted"));
      add(item,el("span","Récompense : "+money(c.reward_cents)+" · "+c.max_creators+" place(s) · "+Number(c.fee_bps)/100+" % de frais · limite "+date(c.deadline_at),"vxch-tag"));
      const own=c.seller_id===user.id,joined=participations.find(x=>x.challenge_id===c.id);
      if(own&&c.status==="draft"){const b=add(item,el("button","Publier et réserver le budget","vxch-btn"));b.type="button";b.onclick=async()=>{b.disabled=true;try{const {error}=await client.rpc("challenge_publish",{p_challenge:c.id});if(error)throw error;await render();}catch(e){note(item,"Publication refusée : "+String(e.message||e),true);b.disabled=false;}};}
      else if(own&&c.status==="open"){const b=add(item,el("button","Clôturer le défi","vxch-btn secondary"));b.type="button";b.onclick=async()=>{if(!confirm("Clôturer ce défi ? Les participations en vérification empêchent la clôture."))return;b.disabled=true;try{const {error}=await client.rpc("challenge_close",{p_challenge:c.id});if(error)throw error;await render();}catch(e){note(item,"Clôture impossible : "+String(e.message||e),true);b.disabled=false;}};}
      else if(joined){add(item,el("span","Votre participation : "+joined.status+" · vues enregistrées "+Number(joined.views_latest||0),"vxch-tag"));if(["accepted","submitted"].includes(joined.status)){const f=add(item,el("form"));const url=add(f,el("input"));url.type="url";url.required=true;url.placeholder="Lien de votre vidéo TikTok";url.value=joined.video_url||"";const chk=add(f,el("label"));const box=add(chk,el("input"));box.type="checkbox";box.required=true;add(chk,document.createTextNode("J’ai activé la déclaration de partenariat rémunéré sur TikTok."));const b=add(f,el("button","Envoyer / mettre à jour la vidéo","vxch-btn"));b.type="submit";f.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{const {error}=await client.rpc("challenge_submit",{p_participation:joined.id,p_video_url:url.value.trim(),p_paid_partnership:box.checked});if(error)throw error;await render();}catch(err){note(item,"Soumission impossible : "+String(err.message||err),true);b.disabled=false;}};}}
      else if(c.status==="open"){const b=add(item,el(tiktok?"Postuler au défi":"TikTok requis","vxch-btn"));b.type="button";b.disabled=!tiktok;b.onclick=async()=>{b.disabled=true;try{const {error}=await client.rpc("challenge_apply",{p_challenge:c.id});if(error)throw error;await render();}catch(e){note(item,"Candidature refusée : "+String(e.message||e),true);b.disabled=!tiktok;}};}
    });
    const ownRows=challenges.filter(c=>c.seller_id===user.id);if(ownRows.length){const info=card(page,"Budget des défis","Les fonds sont bloqués dans le portefeuille VAlex. Les paiements sont effectués par le registre comptable uniquement après validation serveur.");ownRows.forEach(c=>add(info,el("p",c.title+" — réservé "+money(c.reserved_cents)+", payé "+money(c.paid_cents),"vxch-muted")));}
  }
  function dispatch(){const r=route();if(ROUTES.has(r)){render();return;}if(r==="compte"){setTimeout(accountLink,200);setTimeout(accountLink,900);}}
  if(!document.getElementById("vxch-style")){const s=document.createElement("style");s.id="vxch-style";s.textContent=css;document.head.appendChild(s);}
  window.addEventListener("hashchange",dispatch);if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",dispatch,{once:true});else dispatch();
  const root=ROOT();if(root)new MutationObserver(()=>{if(route()==="compte")accountLink();}).observe(root,{childList:true,subtree:true});
})();