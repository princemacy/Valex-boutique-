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
    card.innerHTML='<div class="card__b"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div style="flex:1"><h2 class="t-h2">Supervision VAlex Intelligence</h2><p class="t-small">Journal de sécurité, routage, fournisseurs et erreurs. Aucun prompt ni contenu privé affiché.</p></div><button class="btn btn--ghost btn--sm" id="va-ai-refresh">Actualiser</button></div><div id="va-ai-metrics" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:14px 0"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><select id="va-ai-severity" class="field"><option value="">Toutes gravités</option><option value="critical">Critique</option><option value="high">Élevée</option><option value="medium">Moyenne</option><option value="low">Faible</option><option value="info">Info</option></select><select id="va-ai-role" class="field"><option value="">Tous assistants</option><option value="buyer">Acheteur</option><option value="seller">Boutique</option><option value="support">Support</option></select></div><div id="va-ai-events" style="margin-top:12px"></div><p class="t-small" id="va-ai-foot" style="margin-top:10px"></p></div>';
    view.appendChild(card);
    $("#va-ai-refresh").onclick=load;
    $("#va-ai-severity").onchange=load;
    $("#va-ai-role").onchange=load;
    await load();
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