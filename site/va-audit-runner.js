(() => {
  "use strict";
  const current = document.currentScript;
  if (!current || !new URL(current.src).searchParams.has("run")) return;
  const ROUTES = ["","explorer","categories","historique","suivis","panier-partage","rayon","recherche","produit","boutique","panier","compte","securite-compte","portefeuille","profil","devenir-vendeur","parrainage","favoris","adresses","livreurs","reglages","occasion","enfants","tableau-de-bord","ma-boutique","produits","commandes","livraison","paiement","publicite","abonnement","parametres","videos","boutiques","commander","merci","paiement-retour","paiement-annule","mes-commandes","commande","conditions","confidentialite","aide","legal","assistance","qg","finances","remboursements","mes-remboursements","moderation","assistance-equipe","publicites-equipe","litiges","notifications","preferences-notifications","messages","statistiques","pro","assistant","verification","payer","relais"];
  const params = new URL(current.src).searchParams;
  const routeStart = Math.max(0, Number(params.get('start') || 0));
  const routeEnd = Math.min(ROUTES.length, Number(params.get('end') || ROUTES.length));
  const selectedRoutes = ROUTES.slice(routeStart, routeEnd);
  let activeRoute = "/";
  let sampleProductHref="",sampleShopHref="",sampleRayonHref="";
  const report = {viewport:{width:innerWidth,height:innerHeight},started:new Date().toISOString(),routes:[],errors:[],blockedMutations:[],anchors:[],totalControls:0,clicked:0,skippedRisk:0,noVisibleEffect:[]};
  const safeMethod = m => /^(GET|HEAD|OPTIONS)$/i.test(m || "GET");
  const formState=()=>[...document.querySelectorAll('input:not([type="file"]),textarea,select')].map(e=>(e.id||e.name||e.tagName)+":"+String(e.value||"").slice(0,120)+":"+("checked" in e?e.checked:"")).join("|");
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
  const label = el => (el.innerText || el.getAttribute("aria-label") || el.title || el.value || el.getAttribute("data-testid") || el.id || el.tagName || "").replace(/\\s+/g," ").trim().slice(0,140);
  const visible = el => {const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility!=="hidden"&&Number(s.opacity||1)>0;};
  const risky = /payer|paiement|payment|checkout|retir|withdraw|supprim|delete|annul|cancel|refund|rembours|commander|commande|envoyer|send|publier|publish|valider|confirm|confirmer|s'inscrire|créer compte|se connecter|connexion|login|logout|déconnexion|soumettre|submit|upload|enregistrer|save|modifier|update|activer|activate|fermer compte|retrait|vérifier identité|verification/i;
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init={}) => {
    const method = (init.method || (input && input.method) || "GET").toUpperCase();
    const url = typeof input==="string" ? input : input && input.url || "";
    if (!safeMethod(method)) {
      report.blockedMutations.push({method,route:activeRoute,host:(()=>{try{return new URL(url,location.href).host}catch(_){return "unknown"}})(),path:(()=>{try{return new URL(url,location.href).pathname}catch(_){return String(url).slice(0,100)}})()});
      return new Response(JSON.stringify({error:"VALEX_AUDIT_MUTATION_BLOCKED"}),{status:403,headers:{"content-type":"application/json"}});
    }
    try { const response=await originalFetch(input,init); if(response.status>=400)report.errors.push({type:"http",method,url:String(url).slice(0,180),status:response.status}); return response; }
    catch(error){report.errors.push({type:"fetch",method,url:String(url).slice(0,180),message:String(error).slice(0,180)});throw error;}
  };
  const xhrOpen=XMLHttpRequest.prototype.open,xhrSend=XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open=function(method,url,...rest){this.__vaAuditMethod=String(method||"GET").toUpperCase();this.__vaAuditUrl=String(url||"");return xhrOpen.call(this,method,url,...rest);};
  XMLHttpRequest.prototype.send=function(body){if(!safeMethod(this.__vaAuditMethod)){report.blockedMutations.push({method:this.__vaAuditMethod,route:activeRoute,host:(()=>{try{return new URL(this.__vaAuditUrl,location.href).host}catch(_){return "unknown"}})(),path:(()=>{try{return new URL(this.__vaAuditUrl,location.href).pathname}catch(_){return this.__vaAuditUrl.slice(0,100)}})(),transport:"xhr"});return;}return xhrSend.call(this,body);};
  if(navigator.sendBeacon)try{Object.defineProperty(navigator,"sendBeacon",{value:(url)=>{report.blockedMutations.push({method:"POST",route:activeRoute,host:(()=>{try{return new URL(url,location.href).host}catch(_){return "unknown"}})(),path:(()=>{try{return new URL(url,location.href).pathname}catch(_){return String(url).slice(0,100)}})(),transport:"beacon"});return false;}});}catch(_){}
  window.confirm=()=>false;window.prompt=()=>null;window.open=()=>null;
  document.addEventListener("submit",e=>{if(e.target&&e.target.id==="agentForm"){report.blockedMutations.push({method:"FORM_MOCKED",route:activeRoute});return;}e.preventDefault();e.stopImmediatePropagation();report.blockedMutations.push({method:"FORM",route:activeRoute,action:e.target.action||location.href});},true);
  document.addEventListener("click",e=>{const a=e.target.closest&&e.target.closest("a[href]");if(!a)return;const href=a.getAttribute("href")||"";report.anchors.push({route:location.hash||"#/",label:label(a),href:href.slice(0,240)});if(!href.startsWith("#")){e.preventDefault();e.stopImmediatePropagation();}},true);
  window.addEventListener("error",e=>report.errors.push({type:"js",route:activeRoute,message:String(e.message||"error").slice(0,200),stack:String(e.error&&e.error.stack||"").slice(0,500),file:String(e.filename||"").slice(-120),line:e.lineno||0}));
  window.addEventListener("unhandledrejection",e=>report.errors.push({type:"promise",route:activeRoute,message:String(e.reason||"rejection").slice(0,200),stack:String(e.reason&&e.reason.stack||"").slice(0,500)}));
  const root=()=>document.querySelector("#view")||document.querySelector("main")||document.body;
  async function waitAppReady(){const end=Date.now()+7000;while(Date.now()<end){const shell=document.querySelector("#shell");if(shell&&!shell.classList.contains("hidden")&&!document.querySelector("#boot:not(.hidden)"))return true;await wait(150);}return false;}
  async function waitForReady(){await wait(350);const end=Date.now()+2500;while(Date.now()<end){const h=root();if(!h.querySelector(".sk,.spin"))break;await wait(120);}}
  const hashFor=k=>"#/"+k;
  async function visit(key){
    activeRoute=key||"/";
    let wanted=hashFor(key);
    if(key==="produit"){if(sampleProductHref)wanted=sampleProductHref;else{report.routes.push({requested:key,status:"requires-public-product-id",actual:location.hash,controls:[],links:[]});return;}}
    if(key==="boutique"){if(sampleShopHref)wanted=sampleShopHref;else{report.routes.push({requested:key,status:"requires-public-shop-slug",actual:location.hash,controls:[],links:[]});return;}}
    if(key==="rayon"){if(sampleRayonHref)wanted=sampleRayonHref;else{report.routes.push({requested:key,status:"requires-public-category-slug",actual:location.hash,controls:[],links:[]});return;}}
    if(location.hash!==wanted)location.hash=wanted;
    else window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitForReady();
    const actual=location.hash||"#/";
    const host=root();
    const textBefore=(host.innerText||"").slice(0,1200);
    const routeRec={requested:key||"/",actual,title:document.title,heading:(host.querySelector("h1,h2")?.innerText||"").trim().slice(0,120),status:"rendered",controls:[],links:0};
    if(actual!==wanted && /#\/(compte|devenir-vendeur)/.test(actual)){routeRec.status="auth-or-guard-redirect";}
    const links=[...host.querySelectorAll("a[href]")].filter(visible);
    for(const a of links){const href=a.getAttribute("href")||"";if(!sampleProductHref&&/^#\/produit\//.test(href))sampleProductHref=href;if(!sampleShopHref&&/^#\/boutique\//.test(href))sampleShopHref=href;if(!sampleRayonHref&&/^#\/rayon\//.test(href))sampleRayonHref=href;}
    routeRec.links=links.length;
    routeRec.linkList=links.map(a=>({label:label(a),href:(a.getAttribute("href")||"").slice(0,160)}));
    const controls=[...host.querySelectorAll('button,[role="button"],[role="tab"],summary,input[type="checkbox"],input[type="radio"],select')].filter(visible);
    report.totalControls+=controls.length;
    for(let index=0;index<controls.length;index++){
      const el=controls[index];if(!el.isConnected)continue;
      const name=label(el)||"(sans libellé)",tag=el.tagName.toLowerCase();
      if(el.disabled||el.getAttribute("aria-disabled")==="true"){routeRec.controls.push({tag,label:name,id:el.id||"",type:el.getAttribute("type")||"",role:el.getAttribute("role")||"",result:"DISABLED"});continue;}
      const item={tag,label:name,id:el.id||"",type:el.getAttribute("type")||"",role:el.getAttribute("role")||""};
      const mockableAction=el.id==="aiGo"||el.id==="agentSend";
      if(risky.test(name)&&!mockableAction){item.result="SKIPPED_RISK_OR_REAL_ACTION";routeRec.controls.push(item);report.skippedRisk++;continue;}
      if(el.id==="aiCam"){item.result="NON_TESTABLE_FILE_PICKER";routeRec.controls.push(item);continue;}
      if(tag==="select"){item.result="CONTROL_ENUMERATED_NOT_CHANGED";routeRec.controls.push(item);continue;}
      if(name==="Dicter"){item.result="NON_TESTABLE_MICROPHONE_PERMISSION";routeRec.controls.push(item);continue;}
      const wasActive=el.classList.contains("on")||el.getAttribute("aria-selected")==="true";
      if(el.id==="aiGo"){const input=document.querySelector("#aiIn");if(input&&!input.value.trim()){input.value="Audit VAlex : bouton testé avec réponse simulée";input.dispatchEvent(new Event("input",{bubbles:true}));}}
      if(el.id==="agentSend"){const input=document.querySelector("#agentInput");if(input&&!input.value.trim()){input.value="Test d’audit VAlex (message simulé)";input.dispatchEvent(new Event("input",{bubbles:true}));}}
      const blockedBefore=report.blockedMutations.length,oldForms=formState(),oldAgentLog=(document.querySelector("#agentLog")?.innerText||""),oldHash=location.hash,oldText=(root().innerText||"").slice(0,1000),oldDialogs=document.querySelectorAll('[role="dialog"],dialog[open],.modal:not([hidden])').length,oldModal=!!(document.querySelector("#modal")&&document.querySelector("#modal").classList.contains("on")),oldWizard=!!(document.querySelector("#wiz")&&document.querySelector("#wiz").classList.contains("on")),oldToast=(document.querySelector("#toast")?.textContent||"").trim(),oldToastOn=!!(document.querySelector("#toast")&&document.querySelector("#toast").classList.contains("on")),oldPressed=el.getAttribute("aria-pressed"),oldChecked=("checked" in el)?el.checked:null;
      try{el.click();report.clicked++;await wait(650);
        const newHash=location.hash,newText=(root().innerText||"").slice(0,1000),newDialogs=document.querySelectorAll('[role="dialog"],dialog[open],.modal:not([hidden])').length;
        const newForms=formState(),newAgentLog=(document.querySelector("#agentLog")?.innerText||"");
        const newModal=!!(document.querySelector("#modal")&&document.querySelector("#modal").classList.contains("on"));
        const newWizard=!!(document.querySelector("#wiz")&&document.querySelector("#wiz").classList.contains("on"));
        const newToast=(document.querySelector("#toast")?.textContent||"").trim(),newToastOn=!!(document.querySelector("#toast")&&document.querySelector("#toast").classList.contains("on"));
        const visibleEffect=newHash!==oldHash||newDialogs!==oldDialogs||newModal!==oldModal||newWizard!==oldWizard||newToast!==oldToast||newToastOn!==oldToastOn||newForms!==oldForms||newAgentLog!==oldAgentLog||newText!==oldText||el.getAttribute("aria-pressed")!==oldPressed||(("checked" in el)&&el.checked!==oldChecked);
        if(visibleEffect)item.result=report.blockedMutations.length>blockedBefore?"VISIBLE_EFFECT_WITH_MOCK":"VISIBLE_EFFECT";
        else if(report.blockedMutations.length>blockedBefore)item.result="CLICKED_MOCKED_BACKEND";
        else if(wasActive)item.result="ALREADY_ACTIVE";
        else {item.result="NO_VISIBLE_EFFECT";report.noVisibleEffect.push({route:key||"/",label:name,id:el.id||"",tag});}
      }catch(error){item.result="CLICK_EXCEPTION";item.error=String(error).slice(0,160);report.errors.push({type:"click",route:key,label:name,error:item.error});}
      routeRec.controls.push(item);
      if(location.hash!==wanted){location.hash=wanted;await wait(180);}
    }
    report.routes.push(routeRec);
  }
  (async()=>{
    try{report.appReady=await waitAppReady();for(const key of selectedRoutes)await visit(key);}
    catch(error){report.errors.push({type:"audit-runner",message:String(error).slice(0,300)});}
    report.finished=new Date().toISOString();
    const compact={
      viewport:report.viewport,appReady:report.appReady,started:report.started,finished:report.finished,
      routeRange:[routeStart,routeEnd],counts:{routes:report.routes.length,controls:report.totalControls,clicked:report.clicked,skippedRisk:report.skippedRisk,noVisibleEffect:report.noVisibleEffect.length,blockedMutations:report.blockedMutations.length,errors:report.errors.length},
      routes:report.routes.map(x=>({route:x.requested,status:x.status,actual:x.actual,title:x.title,controls:x.controls.map(c=>({tag:c.tag,label:c.label,id:c.id,result:c.result})),links:x.linkList})),
      noVisibleEffect:report.noVisibleEffect.slice(0,80),errors:report.errors.slice(0,30),blockedMutations:report.blockedMutations.slice(0,30),
    };
    document.title="VALEX_AUDIT_"+report.routes.length+"_"+report.clicked+"_"+report.errors.length;
    document.head.innerHTML="<title>"+document.title+"</title>";
    document.body.replaceChildren();
    const out=document.createElement("pre");out.id="va-audit-report";out.style.cssText="white-space:pre-wrap;word-break:break-word;background:#fff;color:#111;padding:12px;font:12px monospace";
    out.textContent=JSON.stringify(compact);document.body.appendChild(out);
    document.documentElement.setAttribute("data-va-audit-done","1");
  })();
})();