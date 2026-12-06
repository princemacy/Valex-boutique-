/* QG AI supervision: staff-only readout; no prompt or customer-content exposure. */
(() => {
  "use strict";
  const $=s=>document.querySelector(s);
  const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  let busy=false,observer=null;
  async function paint(){
    if(location.hash.split("?")[0]!=="#/qg")return;
    const view=$("#view");if(!view||view.querySelector("#va-ai-supervision"))return;
    const access=window.VAlexQG&&await window.VAlexQG.loadAccess().catch(()=>null);
    if(!access||!access.isStaff||access.aal!=="aal2")return;
    const card=document.createElement("section");card.className="card enter";card.id="va-ai-supervision";
    card.innerHTML='<div class="card__b"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div style="flex:1"><h2 class="t-h2">Supervision VAlex Intelligence</h2><p class="t-small">Journal de sécurité, routage, fournisseurs et erreurs. Aucun prompt ni contenu privé affiché.</p></div><button class="btn btn--ghost btn--sm" id="va-ai-refresh">Actualiser</button></div><div id="va-ai-metrics" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:14px 0"></div><section style="margin:14px 0;padding:12px;border:1px solid var(--line);border-radius:14px"><h3 style="font-weight:700;font-size:14px">Cloudflare Workers AI</h3><p class="t-small" style="margin:6px 0">Create an API Token in Cloudflare with the account permission <b>Workers AI Write (run inference)</b>. Paste it here once. VAlex verifies it and stores it in the private server vault; it is never saved in this browser or shown in logs.</p><label class="t-small" for="va-cf-account">Cloudflare Account ID</label><input id="va-cf-account" class="field" autocomplete="off" spellcheck="false" placeholder="32-character account ID" style="width:100%;margin:4px 0 8px"><label class="t-small" for="va-cf-token">API Token (secret)</label><input id="va-cf-token" type="password" class="field" autocomplete="new-password" spellcheck="false" placeholder="Paste token; never commit it" style="width:100%;margin:4px 0 8px"><button class="btn btn--pri btn--sm" id="va-cf-save">Verify and save securely</button><span class="t-small" id="va-cf-result" role="status" style="display:block;margin-top:6px"></span><span class="t-small" id="va-cf-status" style="display:block;margin-top:6px">État Cloudflare non vérifié.</span></section><section style="margin:14px 0;padding:12px;border:1px solid var(--line);border-radius:14px"><h3 style="font-weight:700;font-size:14px">OpenCode · modèle Pro avancé</h3><p class="t-small" style="margin:6px 0">Ajoutez la clé API ici une seule fois. Elle est vérifiée côté serveur puis enregistrée dans le coffre chiffré VAlex. Elle ne reste ni dans ce navigateur ni dans les journaux.</p><label class="t-small" for="va-opencode-key">Clé API OpenCode (secret)</label><input id="va-opencode-key" type="password" class="field" autocomplete="new-password" spellcheck="false" placeholder="Coller la clé puis enregistrer" style="width:100%;margin:4px 0 8px"><button class="btn btn--pri btn--sm" id="va-opencode-save">Vérifier et enregistrer</button><span class="t-small" id="va-opencode-result" role="status" style="display:block;margin-top:6px"></span><span class="t-small" id="va-opencode-status" style="display:block;margin-top:6px">État OpenCode non vérifié.</span></section><section style="margin:14px 0;padding:12px;border:1px solid var(--line);border-radius:14px"><h3 style="font-weight:700;font-size:14px">Contrôle des connexions IA</h3><p class="t-small" style="margin:6px 0">Vérifie les clés et l’accès aux catalogues, sans lancer de génération ni consommer de crédits IA.</p><button class="btn btn--ghost btn--sm" id="va-ai-provider-test">Vérifier les 4 connexions</button><div id="va-ai-provider-results" class="t-small" style="margin-top:8px" role="status">Diagnostic non lancé.</div></section><div style="display:flex;gap:8px;flex-wrap:wrap"><select id="va-ai-severity" class="field"><option value="">Toutes gravités</option><option value="critical">Critique</option><option value="high">Élevée</option><option value="medium">Moyenne</option><option value="low">Faible</option><option value="info">Info</option></select><select id="va-ai-role" class="field"><option value="">Tous assistants</option><option value="buyer">Acheteur</option><option value="seller">Boutique</option><option value="support">Support</option></select></div><div id="va-ai-events" style="margin-top:12px"></div><p class="t-small" id="va-ai-foot" style="margin-top:10px"></p></div>';
    view.appendChild(card);
    $("#va-ai-refresh").onclick=load;
    $("#va-cf-save").onclick=saveCloudflare;
    $("#va-opencode-save").onclick=saveOpenCode;
    $("#va-ai-provider-test").onclick=checkAIProviders;
    checkCloudflare();checkOpenCode();
    $("#va-ai-severity").onchange=load;
    $("#va-ai-role").onchange=load;
    await load();
  }
  async function checkCloudflare(){
    const status=$("#va-cf-status");if(!status||!window.sb)return;
    status.textContent="Vérification du fournisseur…";
    try{
      const {data,error}=await window.sb.functions.invoke("valex-ai",{body:{task:"cloudflare_status"}});
      if(error)throw new Error("Accès QG ou fonction de statut indisponible.");
      status.textContent=data&&data.configured?"Cloudflare Workers AI : configuré côté serveur.":"Cloudflare Workers AI : token à configurer dans ce panneau.";
    }catch(e){status.textContent=String(e.message||e).slice(0,180);}
  }
  async function checkAIProviders(){
    const button=$("#va-ai-provider-test"),out=$("#va-ai-provider-results");
    if(!button||!out||!window.sb)return;
    button.disabled=true;button.textContent="Vérification des connexions…";out.textContent="Contrôle des clés et des endpoints, sans génération.";
    const labels={connected:"Connecté",missing:"Clé absente du coffre",invalid_key:"Clé refusée",rate_limited:"Limite temporaire",unavailable:"Endpoint indisponible",timeout_or_unavailable:"Délai dépassé / indisponible"};
    try{
      const {data,error}=await window.sb.functions.invoke("valex-ai",{body:{task:"ai_provider_health"}});
      if(error)throw new Error("Contrôle réservé au QG admin avec MFA.");
      if(!data||!Array.isArray(data.providers))throw new Error("Réponse de diagnostic invalide.");
      out.innerHTML=data.providers.map(p=>'<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid var(--line)"><span>'+esc(p.provider)+'</span><b>'+esc(labels[p.status]||"État inconnu")+'</b></div>').join("");
    }catch(e){out.textContent=String(e.message||e).slice(0,220);}
    finally{button.disabled=false;button.textContent="Vérifier les 4 connexions";}
  }
  async function checkOpenCode(){
    const status=$("#va-opencode-status");if(!status||!window.sb)return;
    status.textContent="Vérification du coffre VAlex…";
    try{
      const {data,error}=await window.sb.functions.invoke("valex-ai",{body:{task:"opencode_status"}});
      if(error)throw new Error("Accès QG ou statut indisponible.");
      status.textContent=data&&data.configured?"OpenCode : clé vérifiée et enregistrée côté serveur.":"OpenCode : clé à configurer dans ce panneau sécurisé.";
    }catch(e){status.textContent=String(e.message||e).slice(0,180);}
  }
  async function saveOpenCode(){
    const button=$("#va-opencode-save"),status=$("#va-opencode-result");
    const key=$("#va-opencode-key").value.trim();
    if(!key){status.textContent="Collez la clé API pour la vérifier.";return;}
    button.disabled=true;button.textContent="Vérification…";status.textContent="La clé est transmise au serveur pour un test non facturable et un stockage chiffré.";
    try{
      const {data,error}=await window.sb.functions.invoke("valex-ai",{body:{task:"opencode_config",api_key:key}});
      if(error){let msg="Validation refusée.";try{const j=await error.context.json();if(j.error)msg=j.error;}catch(_){}throw new Error(msg);}
      if(data&&data.error)throw new Error(data.error);
      $("#va-opencode-key").value="";
      status.textContent="Clé OpenCode vérifiée et enregistrée dans le coffre privé VAlex.";
      await checkOpenCode();
    }catch(e){status.textContent=String(e.message||e).slice(0,240);}
    finally{button.disabled=false;button.textContent="Vérifier et enregistrer";}
  }
  async function saveCloudflare(){
    const button=$("#va-cf-save"),status=$("#va-cf-result");
    const account=$("#va-cf-account").value.trim(),token=$("#va-cf-token").value.trim();
    if(!account||!token){status.textContent="Renseignez l’Account ID et le token.";return;}
    button.disabled=true;button.textContent="Vérification Cloudflare…";status.textContent="Le token est envoyé au serveur VAlex pour vérification; il ne sera pas conservé dans la page.";
    try{
      const {data,error}=await window.sb.functions.invoke("valex-ai",{body:{task:"cloudflare_config",account_id:account,api_token:token}});
      if(error){let msg="Validation refusée.";try{const j=await error.context.json();if(j.error)msg=j.error;}catch(_){}throw new Error(msg);}
      if(data&&data.error)throw new Error(data.error);
      $("#va-cf-token").value="";
      status.textContent="Cloudflare Workers AI vérifié et enregistré dans le coffre privé VAlex.";
      await checkCloudflare();await load();
    }catch(e){status.textContent=String(e.message||e).slice(0,240);}
    finally{button.disabled=false;button.textContent="Verify and save securely";}
  }
  async function load(){
    if(busy)return;busy=true;
    const button=$("#va-ai-refresh");if(button){button.disabled=true;button.textContent="Lecture…";}
    const events=$("#va-ai-events"),metrics=$("#va-ai-metrics"),foot=$("#va-ai-foot");
    try{
      const sb=window.sb;if(!sb)throw new Error("Session Supabase indisponible.");
      const {data,error}=await sb.from("ai_guard_events").select("id,created_at,assistant_mode,task,event_code,severity,provider,detail,metadata").order("created_at",{ascending:false}).limit(150);
      if(error)throw error;
      const all=data||[],critical=all.filter(x=>x.severity==="critical"||x.severity==="high").length,fail=all.filter(x=>/failed|missing|blocked/i.test(x.event_code)).length,cfMissing=all.filter(x=>x.event_code==="cloudflare_configuration_missing").length;
      const cards=[["Événements récents",all.length],["Alertes élevées",critical],["Échecs / blocages",fail],["Cloudflare non configuré",cfMissing]];
      metrics.innerHTML=cards.map(x=>'<div style="border:1px solid var(--line);border-radius:12px;padding:10px"><span class="t-small">'+esc(x[0])+'</span><strong style="display:block;font-size:20px;margin-top:4px">'+esc(x[1])+'</strong></div>').join("");
      const sev=$("#va-ai-severity").value,role=$("#va-ai-role").value;
      const rows=all.filter(x=>(!sev||x.severity===sev)&&(!role||x.assistant_mode===role));
      events.innerHTML=rows.length?rows.slice(0,80).map(x=>'<article style="padding:10px 0;border-bottom:1px solid var(--line)"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><strong>'+esc(x.event_code)+'</strong><span class="qgsev qgsev--'+esc(x.severity)+'">'+esc(x.severity)+'</span><span class="t-small">'+esc(x.assistant_mode)+' · '+esc(x.task)+'</span></div><p class="t-small" style="margin:4px 0">'+esc(x.detail)+'</p><p class="t-small">'+esc(new Date(x.created_at).toLocaleString())+' · '+esc(x.provider||"fournisseur non indiqué")+'</p></article>').join(""):'<p class="t-small">Aucun événement pour ces filtres. Si le journal est vide, vérifiez que la migration de supervision est appliquée.</p>';
      foot.textContent="Lecture limitée par les politiques RLS du QG. "+all.length+" événements chargés; les données sont expurgées côté serveur.";
    }catch(e){events.textContent="Accès refusé ou journal indisponible : "+String(e.message||e).slice(0,180);metrics.textContent="";}
    finally{busy=false;if(button){button.disabled=false;button.textContent="Actualiser";}}
  }
  function watch(){if(location.hash.split("?")[0]==="#/qg")setTimeout(paint,120);else $("#va-ai-supervision")?.remove();}
  window.addEventListener("hashchange",watch);
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",watch);else watch();
  const v=$("#view");if(v&&"MutationObserver"in window){observer=new MutationObserver(()=>{if(location.hash.split("?")[0]==="#/qg")paint();});observer.observe(v,{childList:true,subtree:true});}
})();