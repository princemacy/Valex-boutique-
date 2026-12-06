/* VAlex AI Hub. Supabase owns persistence and billing; this client only presents controls. */
(() => {
  "use strict";
  const $ = (s,r=document)=>r.querySelector(s);
  const uid=()=>crypto.randomUUID();
  const S={mode:localStorage.getItem("va-ai-mode")||"auto",user:null,cid:null,items:[],busy:false,abort:null,photo:null,pro:{buyer:false,seller:false},cf:"unknown"};
  const sb=()=>window.sb;
  const role=(q)=>/boutique|vendeur|vendre|vente|stock|inventaire|mes commandes vendeur|chiffre d'affaires|mes clients|fiche produit|photo|retouche|décor|fond|variante|filigrane|vidéo|video/i.test(q)?"seller":"buyer";
  const err=e=>String(e&&e.message||e||"Erreur").slice(0,300);
  function init(){
    const btn=$("#agentBtn"),shell=$("#agentShell"),panel=shell&&$(".agent__panel",shell);
    if(!btn||!shell||!panel||panel.dataset.hubReady)return;
    panel.dataset.hubReady="1";panel.classList.add("agent-hub-panel");
    panel.innerHTML=[
      '<header class="agent-hub-head"><div class="agent-hub-top">',
      '<div class="agent-hub-brand"><span class="agent-hub-brandmark">V</span><span><strong>VAlex Intelligence</strong><small>Votre espace d’assistance</small></span></div>',
      '<div class="agent-hub-actions"><button class="agent-hub-icon" id="hubHistory" aria-label="Historique">☷</button><button class="agent-hub-icon" id="hubNew" aria-label="Nouvelle conversation">＋</button><button class="agent-hub-icon" id="hubSettings" aria-label="Paramètres">⚙</button><button class="agent-hub-icon" id="hubClose" aria-label="Fermer">×</button></div></div>',
      '<div class="agent-hub-roles" role="tablist"><button class="agent-hub-role" data-hub-mode="buyer">🛍 IA Acheteur</button><button class="agent-hub-role" data-hub-mode="seller">▣ IA Boutique</button><button class="agent-hub-role" data-hub-mode="auto">✦ Auto</button></div>',
      '<div class="agent-hub-dash"><div class="agent-hub-credit"><span>Crédits Acheteur</span><strong id="hubBuyer">—</strong></div><div class="agent-hub-credit"><span>Crédits Boutique</span><strong id="hubSeller">—</strong></div><div class="agent-hub-status" id="hubCloud"><i></i><span>Cloudflare AI : état non vérifié</span></div></div></header>',
      '<div class="agent-hub-history" id="hubHistoryPanel" hidden><div class="agent-hub-history-head"><b style="flex:1">Conversations</b><button class="agent-hub-icon" id="hubHistoryClose">×</button></div><input class="agent-hub-history-search" id="hubSearch" placeholder="Rechercher…" aria-label="Rechercher"><div class="agent-hub-history-list" id="hubList"></div></div>',
      '<div class="agent-hub-settings" id="hubSettingsPanel" hidden><h3>Paramètres</h3><p>Les assistants sont limités à VAlex. Les crédits, rôles et opérations sont contrôlés par le serveur.</p><button id="hubAuto">Activer le mode automatique</button><button id="hubHuman" style="margin-left:6px">Assistance humaine</button></div>',
      '<div class="agent__log" id="agentLog" role="log" aria-live="polite"></div><div class="agent__typing" id="agentTyping" hidden>VAlex prépare sa réponse…</div>',
      '<div class="agent-hub-tools" id="hubPhotoTools" hidden><button data-photo="analyze">Analyser</button><button data-photo="remove_background">Retirer le fond</button><button data-photo="light_enhance">Améliorer</button><button data-photo="pro_background">Fond premium</button><button data-photo="new_scene">Nouveau décor</button><button data-photo="protected_retouch">Retouche protégée</button><button data-photo="three_variants">3 variantes</button><button data-photo="watermark">Filigrane</button><button data-photo="video">Studio vidéo</button></div><div class="agent-hub-photo-note" id="hubPhotoNote" hidden></div>',
      '<div class="agent__quick"><button type="button" data-q="Comment suivre ma commande ?">Suivre ma commande</button><button type="button" data-q="Comment fonctionne la livraison sur VAlex ?">Livraison</button><button type="button" id="hubHuman">Parler à un humain</button></div>',
      '<form class="agent__form" id="agentForm"><button type="button" class="agent__clip" id="hubPick" aria-label="Ajouter une photo">▧</button><input type="file" id="hubFile" accept="image/jpeg,image/png,image/webp" hidden><textarea id="agentInput" rows="1" maxlength="2000" placeholder="Écrivez à votre assistant…" aria-label="Message"></textarea><button type="button" class="agent-hub-stop" id="hubStop" hidden>■</button><button type="submit" class="agent__send" id="agentSend" aria-label="Envoyer">➤</button></form>',
      '<p class="agent__note">VAlex AI répond uniquement sur les achats et les boutiques VAlex. Vérifiez les données avant d’agir.</p><div class="agent__login" id="agentLogin" hidden><a href="#/compte">Connectez-vous pour continuer</a></div>'
    ].join("");
    btn.addEventListener("click",e=>{e.preventDefault();e.stopImmediatePropagation();open();},true);
    panel.addEventListener("click",handleClick,true);
    $("#agentForm",panel).addEventListener("submit",e=>{e.preventDefault();e.stopImmediatePropagation();send($("#agentInput",panel).value);},true);
    $("#hubStop",panel).addEventListener("click",stop);
    $("#hubPick",panel).addEventListener("click",()=>$("#hubFile",panel).click());
    $("#hubFile",panel).addEventListener("change",async e=>{const f=e.target.files&&e.target.files[0];if(!f)return;try{S.photo=await photoBase64(f);$("#hubPhotoTools",panel).hidden=false;$("#hubPhotoNote",panel).hidden=false;$("#hubPhotoNote",panel).textContent="Photo prête. Choisissez l’opération à lancer."; }catch(x){notice(err(x));}e.target.value="";});
    $("#hubSearch",panel).addEventListener("input",renderHistory);
    $("#hubHistoryClose",panel).onclick=()=>$("#hubHistoryPanel",panel).hidden=true;
    $("#hubClose",panel).onclick=close;
    $("#hubNew",panel).onclick=()=>{S.cid=null;S.items=[];render();$("#hubHistoryPanel",panel).hidden=true;};
    $("#hubHistory",panel).onclick=()=>{loadHistory();$("#hubHistoryPanel",panel).hidden=false;};
    $("#hubSettings",panel).onclick=()=>$("#hubSettingsPanel",panel).hidden=!$("#hubSettingsPanel",panel).hidden;
    $("#hubAuto",panel).onclick=()=>setMode("auto");
    $("#hubHuman",panel).onclick=()=>{location.hash="#/assistance";close();};
    panel.querySelectorAll("[data-hub-mode]").forEach(b=>b.onclick=()=>setMode(b.dataset.hubMode));
    updateMode();loadCredits();
  }
  function open(){const sh=$("#agentShell");sh.hidden=false;$("#agentBtn").hidden=true;document.body.classList.add("agentopen","agent-hub-open");loadHistory();loadCredits();}
  function close(){if(S.busy)stop();$("#agentShell").hidden=true;$("#agentBtn").hidden=false;document.body.classList.remove("agentopen","agent-hub-open");}
  function setMode(m){if(!["buyer","seller","auto"].includes(m))return;S.mode=m;localStorage.setItem("va-ai-mode",m);updateMode();if(S.cid&&S.user)sb().from("ai_conversations").update({assistant_mode:m,updated_at:new Date().toISOString()}).eq("id",S.cid).eq("user_id",S.user.id);}
  function updateMode(){document.querySelectorAll("[data-hub-mode]").forEach(b=>b.setAttribute("aria-selected",String(b.dataset.hubMode===S.mode)));$("#hubPhotoTools").hidden=S.mode==="buyer";$("#agentInput").placeholder=S.mode==="seller"?"Écrivez à l’IA Boutique…":"Écrivez à votre assistant…";}
  async function auth(){if(!sb())return null;const r=await sb().auth.getUser();S.user=r.data&&r.data.user;return S.user;}
  async function loadCredits(){if(!await auth())return;const r=await sb().rpc("my_credits");const a=r.data&&r.data.balances||[];const sum=(side,kind)=>a.filter(x=>x.side===side&&x.kind===kind).reduce((n,x)=>n+Number(x.remaining||0),0);$("#hubBuyer").textContent=sum("buyer","chat")+" chat";$("#hubSeller").textContent=sum("seller","chat")+" chat · "+sum("seller","photo")+" photo";}
  async function loadHistory(){if(!await auth())return;const r=await sb().from("ai_conversations").select("id,title,assistant_mode,updated_at").eq("user_id",S.user.id).is("archived_at",null).order("updated_at",{ascending:false}).limit(50);if(!r.error){S.conversations=r.data||[];renderHistory();}}
  function renderHistory(){const l=$("#hubList");if(!l)return;l.textContent="";const q=($("#hubSearch").value||"").toLowerCase();(S.conversations||[]).filter(x=>(x.title||"").toLowerCase().includes(q)).forEach(c=>{const b=el("button","agent-hub-history-item");b.append(el("strong",null,c.title||"Conversation"),el("small",null,(c.assistant_mode==="seller"?"IA Boutique":c.assistant_mode==="buyer"?"IA Acheteur":"Auto")+" · "+new Date(c.updated_at).toLocaleDateString()));b.onclick=()=>loadConversation(c.id);l.appendChild(b);});}
  async function loadConversation(id){if(!await auth())return;const r=await sb().from("ai_conversation_messages").select("id,role,content,metadata,created_at").eq("conversation_id",id).eq("user_id",S.user.id).order("created_at").limit(100);if(r.error){notice("Impossible de charger l’historique.");return;}S.cid=id;S.items=(r.data||[]).map(m=>({id:m.id,role:m.role,content:m.content,created_at:m.created_at,meta:m.metadata||{}}));const c=S.conversations.find(x=>x.id===id);if(c)setMode(c.assistant_mode||"auto");render();$("#hubHistoryPanel").hidden=true;}
  async function ensureConversation(title){if(S.cid)return S.cid;if(!await auth())throw new Error("Connectez-vous pour utiliser et conserver vos conversations.");const r=await sb().from("ai_conversations").insert({user_id:S.user.id,title:String(title||"Nouvelle conversation").slice(0,70),assistant_mode:S.mode}).select("id").single();if(r.error)throw r.error;S.cid=r.data.id;return S.cid;}
  function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
  function add(role,text,meta={}){const m={id:uid(),role,content:String(text||"").slice(0,6000),meta,created_at:new Date().toISOString()};S.items.push(m);render();m.persistPromise=persist(m);return m;}
  async function persist(m){if(!S.cid||!S.user||m.system)return;const r=await sb().from("ai_conversation_messages").insert({conversation_id:S.cid,user_id:S.user.id,role:m.role,content:m.content,metadata:{assistant_mode:S.mode,provider:m.meta.provider||null}}).select("id,created_at").single();if(!r.error){m.id=r.data.id;m.created_at=r.data.created_at;}sb().from("ai_conversations").update({updated_at:new Date().toISOString()}).eq("id",S.cid).eq("user_id",S.user.id);}
  function render(){const log=$("#agentLog");if(!log)return;log.textContent="";S.items.forEach(m=>{const row=el("div","agentmsg"+(m.role==="user"?" me":""));row.dataset.mid=m.id;const wrap=el("div","agent-hub-message-wrap");wrap.style.position="relative";const bubble=el("div","agentmsg__b");bubble.appendChild(el("span","agentmsg__t",m.content));if(m.meta.image){const img=el("img");img.src=m.meta.image;img.alt="Aperçu photo";img.style.cssText="max-width:100%;max-height:260px;border-radius:10px;margin-top:8px";bubble.appendChild(img);}if(Array.isArray(m.meta.images))m.meta.images.forEach(x=>{if(!x.url)return;const a=el("a","agentmsg__a","Ouvrir la variante photo");a.href=x.url;a.target="_blank";a.rel="noopener";bubble.appendChild(a);});wrap.appendChild(bubble);if(m.role==="user"){let t;bubble.addEventListener("contextmenu",e=>{e.preventDefault();menu(wrap,m);});bubble.addEventListener("pointerdown",()=>t=setTimeout(()=>menu(wrap,m),500));["pointerup","pointercancel","pointermove"].forEach(x=>bubble.addEventListener(x,()=>clearTimeout(t)));}row.appendChild(wrap);if(m.role==="assistant"){row.appendChild(el("span","agent__tag","VAlex IA · "+(m.meta.provider||"réponse")));const actions=el("div","agent-hub-msg-actions");[["Copier",()=>copy(m)],["Partager",()=>share(m)],["Écouter",()=>speak(m)]].forEach(([label,fn])=>{const b=el("button",null,label);b.onclick=fn;actions.appendChild(b);});row.appendChild(actions);}log.appendChild(row);});log.scrollTop=log.scrollHeight;}
  function menu(w,m){wrapMenu(w);const box=el("div","agent-hub-msg-menu");const addBtn=(t,f)=>{const b=el("button",null,t);b.onclick=()=>{box.remove();f();};box.appendChild(b);};addBtn("Copier",()=>copy(m));if(m.role==="user")addBtn("Modifier et renvoyer",()=>{S.edit=m;$("#agentInput").value=m.content;$("#agentInput").focus();});else addBtn("Régénérer",()=>{const last=[...S.items].reverse().find(x=>x.role==="user");if(last)send(last.content,true);});addBtn("Supprimer",()=>deleteMsg(m));w.appendChild(box);}
  function wrapMenu(w){w.querySelector(".agent-hub-msg-menu")?.remove();}
  async function copy(m){try{await navigator.clipboard.writeText(m.content);notice("Message copié.");}catch(_){notice("Copie indisponible.");}}
  async function share(m){if(navigator.share){try{await navigator.share({title:"VAlex Intelligence",text:m.content});return;}catch(e){if(e.name==="AbortError")return;}}copy(m);}
  function speak(m){const mode=m.meta.mode||"buyer";if(!m.meta.pro&&!S.pro[mode]){notice("La lecture vocale est réservée à VAlex Pro.");return;}if(!window.speechSynthesis){notice("Lecture vocale non prise en charge.");return;}speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(m.content);u.lang="fr-FR";speechSynthesis.speak(u);}
  async function deleteMsg(m){S.items=S.items.filter(x=>x.id!==m.id);if(S.user&&S.cid)await sb().from("ai_conversation_messages").delete().eq("id",m.id).eq("user_id",S.user.id);render();}
  async function photoBase64(file){if(!/^image\\/(jpeg|png|webp)$/.test(file.type)||file.size>7*1024*1024)throw new Error("JPG, PNG ou WebP, maximum 7 Mo.");const u=URL.createObjectURL(file);try{const im=new Image();im.src=u;await im.decode();const sc=Math.min(1,1300/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.round(im.width*sc);c.height=Math.round(im.height*sc);c.getContext("2d").drawImage(im,0,0,c.width,c.height);const d=c.toDataURL("image/jpeg",.78).split(",")[1];if(d.length>1450000)throw new Error("Photo trop volumineuse après compression.");return d;}finally{URL.revokeObjectURL(u);}}
  async function handleClick(e){const b=e.target.closest("[data-photo]");if(!b)return;e.preventDefault();e.stopImmediatePropagation();const a=b.dataset.photo;if(a==="video"){notice("Le traitement vidéo est bloqué jusqu’à la configuration du tarif et du quota dans le QG. Aucun crédit n’est débité.");return;}if(a==="watermark"){watermark();return;}if(!S.photo){notice("Ajoutez une photo avant de choisir cet outil.");return;}if(S.mode==="buyer")setMode("seller");const task=a==="analyze"||a==="remove_background"?"clean_photo":"seller_photo";const label=b.textContent;try{await ensureConversation(label);add("user","Photo : "+label,{mode:"seller"});await runAI(label,task,{image:S.photo,photo_action:a});}catch(x){add("assistant",err(x),{mode:"seller",error:true});}}
  function watermark(){if(!S.photo){notice("Ajoutez une photo.");return;}const im=new Image();im.src="data:image/jpeg;base64,"+S.photo;im.onload=()=>{const c=document.createElement("canvas");c.width=im.width;c.height=im.height;const x=c.getContext("2d");x.drawImage(im,0,0);x.font="bold "+Math.max(18,c.width*.035)+"px sans-serif";x.textAlign="right";x.fillStyle="rgba(255,255,255,.85)";x.shadowColor="#222";x.shadowBlur=4;x.fillText("VAlex Boutique",c.width-18,c.height-18);add("assistant","Filigrane ajouté localement. Le résultat est un aperçu à enregistrer.",{mode:"seller",image:c.toDataURL("image/png"),provider:"outil local"});notice("Aucun crédit IA débité.");};}
  async function send(text,retry=false){
    const q=String(text||"").trim();if(!q||S.busy)return;
    if(!await auth()){$("#agentLogin").hidden=false;notice("Connectez-vous pour continuer.");return;}
    const mode=S.mode==="auto"?role(q):S.mode;
    try{
      await ensureConversation(q);
      if(S.edit&&!retry){
        const target=S.edit,idx=S.items.findIndex(x=>x.id===target.id);
        if(idx>=0){
          S.items=S.items.slice(0,idx+1);target.content=q;
          if(target.created_at&&target.id)await sb().from("ai_conversation_messages").update({content:q}).eq("id",target.id).eq("user_id",S.user.id);
          if(target.created_at)await sb().from("ai_conversation_messages").delete().eq("conversation_id",S.cid).eq("user_id",S.user.id).gt("created_at",target.created_at);
        }
        S.edit=null;render();
      }else if(retry){
        const last=[...S.items].reverse().find(x=>x.role==="user");
        if(last&&last.created_at){const ix=S.items.findIndex(x=>x.id===last.id);S.items=S.items.slice(0,ix+1);await sb().from("ai_conversation_messages").delete().eq("conversation_id",S.cid).eq("user_id",S.user.id).gt("created_at",last.created_at);render();}
      }else{
        const um=add("user",q,{mode});if(um.persistPromise)await um.persistPromise;
      }
      await runAI(q,S.mode==="auto"?"auto":mode==="seller"?"seller":"assistant",{assistant_mode:S.mode});
    }catch(e){add("assistant",err(e),{mode,error:true});}
  }
  async function runAI(q,task,extra={}){S.abort=new AbortController();setBusy(true);try{const history=S.items.slice(-11,-1).map(m=>({role:m.role,content:m.content}));const r=await sb().functions.invoke("valex-ai",{body:{task,question:q,history,language:"fr",conversation_id:S.cid,assistant_mode:S.mode,...extra},signal:S.abort.signal});if(r.error){let t="IA momentanément indisponible";try{const j=await r.error.context.json();if(j.error)t=j.error;}catch(_){}throw new Error(t);}const d=r.data||{};if(d.error)throw new Error(d.error);const mode=data.assistant_mode||(data.billing&&data.billing.side==="seller")||task==="seller"||task==="seller_photo"||task==="clean_photo"?"seller":"buyer";S.pro[mode]=Boolean(d.pro);if(d.provider&&String(d.provider).includes("cloudflare"))S.cf="ready";const cloud=$("#hubCloud");cloud.dataset.ready=String(S.cf==="ready");cloud.querySelector("span").textContent="Cloudflare AI : "+(S.cf==="ready"?"fournisseur confirmé":"configuration à vérifier");const ans=task==="clean_photo"&&d.advice?typeof d.advice==="string"?d.advice:JSON.stringify(d.advice,null,2):String(d.answer||d.note||"Traitement terminé.");const extraText=d.actions&&d.actions.length?"\\n\\nÀ faire :\\n• "+d.actions.join("\\n• "):"";add("assistant",ans+extraText,{mode,provider:d.provider,pro:!!d.pro,credits:d.credits_left,image:d.cutout||d.image||null,images:d.images||null});await loadCredits();await loadHistory();}catch(e){if(S.abort&&S.abort.signal.aborted)add("assistant","Génération interrompue. La réservation est gérée par le serveur.",{stopped:true});else{const t=err(e);if(/cloudflare/i.test(t))S.cf="missing";add("assistant",t,{error:true,mode:task==="seller"?"seller":"buyer"});}}finally{S.abort=null;setBusy(false);}}
  function setBusy(v){S.busy=!!v;$("#agentTyping").hidden=!v;$("#agentSend").hidden=v;$("#hubStop").hidden=!v;$("#agentInput").disabled=v;$("#hubPick").disabled=v;}
  function stop(){if(S.abort)S.abort.abort();setBusy(false);}
  function notice(t){const n=$("#hubPhotoNote");if(n){n.hidden=false;n.textContent=t;}else alert(t);}
  document.addEventListener("DOMContentLoaded",init);if(document.readyState!=="loading")init();
})();