// Publication du shell et du cache PWA v3 : 2026-12-04T12:48Z
// nettoyage-2026-12-03 : doublons, menu compte, squelettes, logo (voir scripts/nettoyage-site.mjs)
// VAlex — Cloudflare Pages (mode avancé). Rend chaque produit et chaque boutique lisible par Google
// et par WhatsApp/Facebook (photo + prix dans l'aperçu), puis ouvre le site normal.
// Aucune clé secrète ici : seulement la clé publique (publishable), déjà présente dans le site.
const SB = "https://amigpgmtbyfobbcjlave.supabase.co";
const FIREBASE_WEB_CONFIG = Object.freeze({
  authDomain: "valex-57ae7.firebaseapp.com",
  projectId: "valex-57ae7",
  storageBucket: "valex-57ae7.firebasestorage.app",
  messagingSenderId: "82471509105",
  appId: "1:82471509105:web:28c8f2ffd5c851e48bcfd0",
  measurementId: "G-E5BSP4FWDZ"
});
const KEY = "sb_publishable_OVLKYU3-9c-t_3UwY92UzQ_kxd1Z63Q";

const CSP = "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' https://js.sentry-cdn.com 'sha256-k4GOLRrmLUZe/3pbfk3gcpsOzuHAcqWRXCjeyEfDxzg=' https://cdn.jsdelivr.net https://accounts.google.com https://static.cloudflareinsights.com https://www.gstatic.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https://amigpgmtbyfobbcjlave.supabase.co https://lh3.googleusercontent.com https://*.aig.cloudflare.com https://*.bria.ai; connect-src 'self' https://o4512573527621632.ingest.us.sentry.io https://*.aig.cloudflare.com https://*.bria.ai https://accounts.google.com https://amigpgmtbyfobbcjlave.supabase.co wss://amigpgmtbyfobbcjlave.supabase.co https://api.upcitemdb.com https://world.openfoodfacts.org https://world.openbeautyfacts.org https://world.openproductsfacts.org https://nominatim.openstreetmap.org https://overpass-api.de https://firebaseinstallations.googleapis.com https://firebaselogging.googleapis.com https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com; media-src 'self' blob: https://amigpgmtbyfobbcjlave.supabase.co; worker-src 'self' blob:; manifest-src 'self'; frame-src 'self' https://accounts.google.com; upgrade-insecure-requests";
const SEC = {
  "content-security-policy": CSP,
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(self), geolocation=(self), payment=(), usb=()",
};
const BRAND_MARK="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 64 64%27%3E%3Cpath d=%27M9 11h12.4L32 42.2 42.6 11H55L37.8 55H26.2z%27 fill=%27%23111%27/%3E%3Crect x=%279%27 y=%2757%27 width=%2746%27 height=%274%27 fill=%27%23FF6A00%27/%3E%3C/svg%3E";
const BRAND_CSS="<style id=\"va-brand-theme\">\n:root{color-scheme:light}\nhtml[data-va-theme=\"dark\"]{color-scheme:dark}\n#topbar,#tabbar{background:#fff!important;color:#111!important;transition:background-color .2s ease,color .2s ease,border-color .2s ease}\n#topbar .tb-logo .brand,#topbar .tb-logo .brand i,#topbar .iconbtn,#tabbar a{color:#111!important}\n#topbar .brand__ic{display:inline-block;width:36px;height:36px;object-fit:contain;vertical-align:middle}\n#topbar .sbar{background:#fff!important;color:#111!important}\n#boot .splash{display:flex;align-items:center;justify-content:center;gap:12px}\n\nhtml[data-va-theme=\"dark\"] body{background:#111!important;color:#f4f4f4!important}\nhtml[data-va-theme=\"dark\"] .main,html[data-va-theme=\"dark\"] .page,html[data-va-theme=\"dark\"] #view{background:#111!important;color:#f4f4f4!important}\nhtml[data-va-theme=\"dark\"] #topbar,html[data-va-theme=\"dark\"] #tabbar{background:#171717!important;color:#fff!important;border-color:#333!important}\nhtml[data-va-theme=\"dark\"] #topbar .tb-logo .brand,html[data-va-theme=\"dark\"] #topbar .tb-logo .brand i,html[data-va-theme=\"dark\"] #topbar .iconbtn,html[data-va-theme=\"dark\"] #tabbar a{color:#fff!important}\nhtml[data-va-theme=\"dark\"] \nhtml[data-va-theme=\"dark\"] #topbar .sbar{background:#fff!important;color:#111!important;border-color:#fff!important}\nhtml[data-va-theme=\"dark\"] #topbar .sbar svg{stroke:#111!important}\nhtml[data-va-theme=\"dark\"] #tabbar{box-shadow:0 -1px 0 #333}\nhtml[data-va-theme=\"dark\"] .card,html[data-va-theme=\"dark\"] .modal,html[data-va-theme=\"dark\"] .sheet{background:#202020;color:#f4f4f4;border-color:#414141}\n\n/* Safe-area et navigation fixe : le contenu reste accessible sous la barre */\nhtml,body{min-height:100%;background:#fff}\nbody{padding-bottom:env(safe-area-inset-bottom,0px)!important}\n#tabbar{position:fixed!important;left:0!important;right:0!important;bottom:0!important;z-index:1300!important;box-sizing:border-box!important;padding-bottom:env(safe-area-inset-bottom,0px)!important;background:#fff!important}\n#nav{z-index:1400!important}#scrim{z-index:1390!important}\n#tabbar::after{content:\"\";position:absolute;left:0;right:0;bottom:0;height:env(safe-area-inset-bottom,0px);background:inherit;pointer-events:none}\n#view{box-sizing:border-box!important;padding-bottom:calc(104px + env(safe-area-inset-bottom,0px))!important;scroll-padding-bottom:calc(104px + env(safe-area-inset-bottom,0px))!important}\n#tabbar a,#tabbar button{touch-action:manipulation}\nbody.hasbeta .betabar{-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 14px,#000 calc(100% - 14px),transparent 100%);mask-image:linear-gradient(90deg,transparent 0,#000 14px,#000 calc(100% - 14px),transparent 100%)}\nbody.hasbeta #betabar{overflow:hidden}\nbody.hasbeta #betabar span{max-width:none}\nhtml[data-va-theme=\"dark\"] body{background:#111!important}\nhtml[data-va-theme=\"dark\"] #tabbar::after{background:#171717!important}\nhtml[data-va-theme=\"dark\"] #tabbar{background:#171717!important}\n\n#topbar .brand__ic{display:inline-block!important;flex:0 0 36px;width:36px!important;height:36px!important;object-fit:contain;opacity:1!important;visibility:visible!important;transition:none!important}\n#topbar .tb-logo .brand{display:inline-flex;align-items:center;gap:7px}\n.va-success-pulse{position:relative;transform-origin:center;animation:va-success-pulse 260ms cubic-bezier(.2,.85,.25,1.25)}\n.va-success-pulse::after{content:'✓';display:inline-block;margin-left:7px;color:#16824a;font-weight:800}\n@keyframes va-success-pulse{0%{transform:scale(1)}42%{transform:scale(1.045)}72%{transform:scale(.995)}100%{transform:scale(1)}}\n.va-mask-enter{animation:va-mask-entry 220ms cubic-bezier(.2,.75,.25,1) both}\n@keyframes va-mask-entry{from{clip-path:inset(0 0 0 12%);opacity:.92;transform:scale(.96)}to{clip-path:inset(0);opacity:1;transform:scale(1)}}\n#topbar .iconbtn,#tabbar a,#tabbar button{min-width:44px;min-height:44px;touch-action:manipulation}\n#topbar .iconbtn svg,#tabbar a svg,#tabbar button svg{transition:color 150ms ease,opacity 150ms ease}\n.va-icon-morph{animation:va-icon-morph 210ms cubic-bezier(.22,1,.36,1) both}\n@keyframes va-icon-morph{0%{filter:blur(1.8px);transform:scale(.92)}55%{filter:blur(.6px);transform:scale(1.06)}100%{filter:blur(0);transform:scale(1)}}\n#view :is(.grid,.products-grid,.product-grid,.shop-grid,.category-grid):focus-within>:not(:focus-within){opacity:.62;transition:opacity 140ms ease}\nhtml,body,#view{overscroll-behavior-y:auto}\n@media(prefers-reduced-motion:reduce){.va-success-pulse,.va-mask-enter,.va-icon-morph{animation:none!important}#topbar .iconbtn svg,#tabbar a svg,#tabbar button svg{transition:none!important;transform:none!important;filter:none!important}}\n\n#topbar .tb-logo .brand{color:#FF6A00!important}\n#topbar .tb-logo .brand i{color:#111111!important}\n#topbar .tb-logo .brand img.brand__ic{display:inline-block!important;flex:0 0 36px;width:36px!important;height:36px!important;object-fit:contain;opacity:1!important;visibility:visible!important;filter:none!important}\nhtml[data-va-theme=\"dark\"] #topbar .tb-logo .brand{color:#FF6A00!important}\nhtml[data-va-theme=\"dark\"] #topbar .tb-logo .brand i{color:#F5F5F5!important}\n#installBar,.installbar{display:none!important;visibility:hidden!important;pointer-events:none!important}\n\n/* VAlex: cohérence visuelle, contraste du logo et moyens de paiement */\n#topbar .tb-logo .brand::first-letter{color:#111!important}\nhtml[data-va-theme=\"dark\"] #topbar .tb-logo .brand::first-letter{color:#F5F5F5!important}\n.va-tabs{align-items:center!important}\n.va-tabs .va-tab{min-height:42px!important;min-width:76px;box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;line-height:1.2!important;padding:10px 14px!important}\n#view .va-paychoice strong{display:none!important}\n#view .va-paychoice{display:flex;align-items:center;justify-content:center;min-width:64px;min-height:64px}\n#view label:has(input[name^=\"pay_\"][value=\"moncash\"]),#view label:has(input[name^=\"pay_\"][value=\"natcash\"]){display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:10px!important;min-height:64px!important;padding:10px 14px!important;font-size:0!important;line-height:0!important}\n#view label:has(input[name^=\"pay_\"][value=\"moncash\"])::after{content:\"\";display:inline-block;flex:0 0 68px;width:68px;height:40px;background-image:url(\"/moncash.svg\");background-repeat:no-repeat;background-position:center;background-size:contain}\n#view label:has(input[name^=\"pay_\"][value=\"natcash\"])::after{content:\"\";display:inline-block;flex:0 0 68px;width:68px;height:40px;background-image:url(\"/natcash.svg\");background-repeat:no-repeat;background-position:center;background-size:contain}\n#view label:has(input[name^=\"pay_\"][value=\"moncash\"]) input,#view label:has(input[name^=\"pay_\"][value=\"natcash\"]) input{font-size:16px!important;flex:none!important;margin:0!important}\n\n#boot .splash svg path{fill:#111111!important}\n#boot .splash svg rect{fill:#FF6A00!important}\nhtml[data-va-theme=\"dark\"] #boot .splash svg path{fill:#F5F5F5!important}\nhtml[data-va-theme=\"dark\"] #topbar .tb-logo .brand img.brand__ic{filter:brightness(0) invert(1)!important}\n</style>";
const BRAND_JS="(function clearLegacySkeletonOverlay() {\n  'use strict';\n  if (typeof document === 'undefined') return;\n  ['va-skeleton-overlay', 'va-exosquelettes-maquette'].forEach(function (id) {\n    var node = document.getElementById(id);\n    if (node) node.remove();\n  });\n  ['va-exosquelettes-v2', 'va-exosquelettes-maquette-style'].forEach(function (id) {\n    var style = document.getElementById(id);\n    if (style) style.remove();\n  });\n  if (document.body) document.body.classList.remove('va-skeleton-active');\n})();";
const ENHANCEMENTS_JS="(()=>{\nconst SB=\"https://amigpgmtbyfobbcjlave.supabase.co\";\nconst KEY=\"sb_publishable_OVLKYU3-9c-t_3UwY92UzQ_kxd1Z63Q\";\nconst STORE_KEY=\"sb-amigpgmtbyfobbcjlave-auth-token\";\nconst root=()=>document.getElementById(\"view\")||document.querySelector(\"main\");\nconst esc=x=>String(x==null?\"\":x).replace(/[&<>\"']/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c]));\nconst session=()=>{try{const s=JSON.parse(localStorage.getItem(STORE_KEY)||\"null\");return s&&s.access_token&&s.user?s:null;}catch(_){return null;}};\nconst user=()=>{const s=session();return s?s.user:null;};\nconst hashPath=()=>((location.hash||\"#/\").replace(/^#\\/?/,\"\").split(\"?\")[0]).toLowerCase();\nconst authHeaders=()=>{const s=session();if(!s)throw new Error(\"Connectez-vous pour continuer.\");return {apikey:KEY,authorization:\"Bearer \"+s.access_token};};\nasync function api(path,method,body,prefer){\n const headers=authHeaders();headers.accept=\"application/json\";\n if(body!==undefined)headers[\"content-type\"]=\"application/json\";\n if(prefer)headers.prefer=prefer;\n const res=await fetch(SB+path,{method:method||\"GET\",headers,body:body===undefined?undefined:JSON.stringify(body)});\n const txt=await res.text();let data=null;try{data=txt?JSON.parse(txt):null;}catch(_){data=txt;}\n if(!res.ok){const msg=data&&(data.message||data.error||data.details||data.hint);throw new Error(msg||(\"Erreur serveur \"+res.status));}\n return data;\n}\nconst rest=(table,query)=>api(\"/rest/v1/\"+table+\"?\"+query);\nconst rpc=(name,params)=>api(\"/rest/v1/rpc/\"+name,\"POST\",params||{});\nconst money=n=>Math.round(Number(n||0)).toLocaleString(\"fr-FR\")+\" GDS\";\nfunction addStyles(){\n if(document.getElementById(\"va-enhancement-css\"))return;\n const css=[\n \".va-page{max-width:1000px;margin:0 auto;padding:16px 14px calc(110px + env(safe-area-inset-bottom,0px));color:var(--ink,#171717);font-family:inherit}\",\n \".va-head{display:flex;align-items:center;gap:12px;margin:4px 0 18px}.va-head a{color:inherit;text-decoration:none;font-weight:700}.va-head h1{font-family:var(--ff-d,inherit);font-size:24px;font-weight:800;letter-spacing:-.03em;line-height:1.2;margin:0}.va-sub{color:#687385;font-size:14px;line-height:1.55;margin:6px 0 0}\",\n \".va-card{background:var(--card,#fff);border:1px solid var(--line,#E8E8E8);border-radius:var(--r-m,12px);padding:16px;margin:12px 0;box-shadow:none}\",\n \".va-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.va-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.va-muted{color:#687385;font-size:13px;line-height:1.5}.va-label{display:block;font-weight:700;font-size:13px;margin:12px 0 6px}\",\n \".va-input,.va-page select,.va-page textarea{box-sizing:border-box;width:100%;padding:10px 12px;border:1px solid var(--line,#E8E8E8);border-radius:var(--r-s,8px);background:var(--sunk,#F6F6F6);color:var(--ink,#111);font:inherit;font-size:15px;min-height:44px}.va-page textarea{min-height:90px;resize:vertical}\",\n \".va-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid #111111;border-radius:var(--r-s,8px);padding:10px 17px;background:#111111;color:#fff!important;font-size:14.5px;font-weight:600;text-decoration:none;cursor:pointer;min-height:44px}.va-btn.secondary{background:var(--card,#fff);border-color:var(--line,#E8E8E8);color:#111111!important}.va-btn.orange{background:#FF6A00;border-color:#FF6A00;color:#fff!important}.va-btn:disabled{opacity:.45;cursor:not-allowed}\",\n \".va-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.va-tab{display:inline-flex;align-items:center;border:1px solid #d9dee5;border-radius:999px;padding:8px 14px;background:#fff;color:#111111;text-decoration:none;font-weight:700}.va-tab[aria-pressed=true]{background:#111111;color:#fff;border-color:#111111}\",\n \".va-notice{border:1px solid #f0d39a;background:#fff8e9;color:#715019;padding:12px;border-radius:12px;font-size:14px;line-height:1.5;margin:12px 0}.va-error{border-color:#f0bdbd;background:#fff1f1;color:#992626}.va-ok{border-color:#bcdcc5;background:#f0faf3;color:#215f36}\",\n \".va-plan-price{font-size:24px;font-weight:800;color:#111111;margin:8px 0}.va-plan h2{font-size:18px;margin:0 0 6px}.va-plan ul{margin:10px 0;padding-left:19px;line-height:1.7;font-size:14px}.va-badge{display:inline-block;border-radius:999px;background:#edf1f6;color:#2e3e51;padding:4px 9px;font-size:12px;font-weight:700}\",\n \".va-paylogo{width:56px;height:56px;object-fit:contain;border-radius:12px;background:#fff;border:1px solid #eee;padding:3px}.va-paychoice{display:flex;align-items:center;gap:10px;border:1px solid #e1e5eb;border-radius:12px;padding:10px;cursor:pointer}.va-paychoice:has(input:checked){border-color:#111111;box-shadow:0 0 0 1px #111111}.va-paychoice input{accent-color:#111111}\",\n \".va-order{border:1px solid #e1e5eb;border-radius:14px;padding:14px;margin:10px 0}.va-order h3{margin:0 0 6px;font-size:16px}.va-order-line{display:flex;justify-content:space-between;gap:12px;font-size:14px;padding:5px 0}\",\n \".va-chat-layout{display:grid;grid-template-columns:minmax(0,245px) minmax(0,1fr);gap:12px;min-height:65vh}.va-chat-side{background:#f5f6f8;border-radius:14px;padding:10px;overflow:auto;max-height:72vh}.va-chat-list button{display:block;width:100%;text-align:left;border:0;background:transparent;border-radius:9px;padding:10px;margin:2px 0;color:#182538}.va-chat-list button[aria-current=true]{background:#dfe7f2}.va-chat-main{display:flex;flex-direction:column;min-width:0}.va-chat-messages{flex:1;min-height:320px;max-height:60vh;overflow:auto;padding:8px}.va-message{max-width:90%;padding:11px 13px;border-radius:14px;margin:8px 0;white-space:pre-wrap;line-height:1.5;font-size:14px}.va-message.user{margin-left:auto;background:#111111;color:#fff}.va-message.assistant{background:#f0f2f5;color:#18212f}.va-chat-compose{display:flex;gap:8px;padding-top:10px}.va-chat-compose textarea{flex:1;min-height:54px;max-height:120px}.va-photo-preview{display:block;max-width:100%;max-height:430px;object-fit:contain;margin:12px auto;border-radius:12px;background:#f2f2f2}.va-photo-tools{display:flex;gap:8px;flex-wrap:wrap}.va-photo-tools button[aria-pressed=true]{background:#111111;color:#fff}.va-pill{font-size:12px;border:1px solid #dfe3e8;padding:6px 9px;border-radius:999px;background:#f7f8fa;color:#364353}\",\n \".va-install-top{position:fixed;top:calc(env(safe-area-inset-top) + 60px);left:12px;right:12px;z-index:9000;display:flex;align-items:center;gap:10px;background:#fff;color:#142a49;border:1px solid #dfe4eb;border-radius:14px;padding:10px 12px;box-shadow:0 8px 24px rgba(0,0,0,.16)}.va-install-top strong{font-size:14px}.va-install-top small{display:block;color:#617084;font-size:12px}.va-install-top .va-btn{margin-left:auto;white-space:nowrap}.va-install-close{border:0;background:transparent;font-size:20px;color:#5b6572}\",\n \".toast,.toast-wrap,.toastify,.snackbar,.snack-bar,.toast-notification{top:calc(env(safe-area-inset-top) + 12px)!important;bottom:auto!important;position:fixed!important;left:50%!important;right:auto!important;transform:translateX(-50%)!important;z-index:10000!important;max-width:min(92vw,460px)!important;border-radius:13px!important;box-shadow:0 8px 25px rgba(0,0,0,.17)!important}\",\n \"html[data-va-theme=dark] .va-card{background:#1d1d1d;color:#f6f6f6;border-color:#393939}html[data-va-theme=dark] .va-page{color:#f6f6f6}html[data-va-theme=dark] .va-input,html[data-va-theme=dark] .va-page select,html[data-va-theme=dark] .va-page textarea{background:#252525;color:#fff;border-color:#494949}html[data-va-theme=dark] .va-chat-side{background:#262626}html[data-va-theme=dark] .va-chat-list button{color:#f0f0f0}html[data-va-theme=dark] .va-chat-list button[aria-current=true]{background:#414d5b}html[data-va-theme=dark] .va-message.assistant{background:#2e2e2e;color:#f5f5f5}html[data-va-theme=dark] .va-tab{background:#252525;color:#fff;border-color:#555}html[data-va-theme=dark] .va-tab[aria-pressed=true]{background:#fff;color:#111}\",\n \"@media(max-width:680px){.va-chat-layout{grid-template-columns:1fr}.va-chat-side{max-height:190px}.va-chat-messages{max-height:48vh}.va-head h1{font-size:22px}.va-page{padding-left:12px;padding-right:12px}}\"\n ].join(\"\\n\");\n const st=document.createElement(\"style\");st.id=\"va-enhancement-css\";st.textContent=css;document.head.appendChild(st);\n}\nfunction shell(title,sub,content){\n return '<section class=\"va-page\" data-va-page=\"'+esc(hashPath())+'\"><header class=\"va-head\"><a href=\"#/\" aria-label=\"Retour à l’accueil\">←</a><div><h1>'+esc(title)+'</h1><p class=\"va-sub\">'+esc(sub||\"\")+'</p></div></header>'+content+'</section>';\n}\nfunction needLogin(title){return shell(title,\"Connectez-vous pour accéder à cet espace.\",'<div class=\"va-card\"><a class=\"va-btn\" href=\"#/compte\">Ouvrir mon compte</a></div>');}\nfunction showMessage(id,text,bad){const e=document.getElementById(id);if(!e)return;e.hidden=false;e.className=\"va-notice \"+(bad?\"va-error\":\"va-ok\");e.textContent=text;}\nasync function renderSettings(){\n const pref=localStorage.getItem(\"va_theme_preference\")||\"light\";\n const html='<div class=\"va-card\"><h2>Apparence</h2><p class=\"va-muted\">Choisissez l’affichage de VAlex. Le mode automatique suit le thème de votre téléphone.</p><div class=\"va-tabs\" role=\"group\" aria-label=\"Thème\">'+\n '<button class=\"va-tab\" data-va-theme=\"light\" aria-pressed=\"'+(pref===\"light\")+'\">Clair</button>'+\n '<button class=\"va-tab\" data-va-theme=\"dark\" aria-pressed=\"'+(pref===\"dark\")+'\">Sombre</button>'+\n '<button class=\"va-tab\" data-va-theme=\"system\" aria-pressed=\"'+(pref===\"system\")+'\">Automatique</button></div><p class=\"va-muted\">Le thème clair est utilisé par défaut.</p></div>'+\n '<div class=\"va-card\"><h2>Installation</h2><p class=\"va-muted\">Ajoutez VAlex à l’écran d’accueil pour y accéder comme à une application.</p><button class=\"va-btn secondary\" data-va-action=\"install-help\">Comment installer VAlex</button><div id=\"va-install-help\" hidden class=\"va-notice\">Sur Android : ouvrez le menu ⋮ du navigateur puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».</div></div>'+\n '';\n root().innerHTML=shell(\"Paramètres\",\"Personnalisez l’affichage et retrouvez les fonctions principales.\",html);\n root().querySelectorAll(\"[data-va-theme]\").forEach(b=>b.addEventListener(\"click\",()=>{if(window.__vaSetTheme)window.__vaSetTheme(b.dataset.vaTheme);else{localStorage.setItem(\"va_theme_preference\",b.dataset.vaTheme);window.dispatchEvent(new Event(\"va-theme-change\"));}root().querySelectorAll(\"[data-va-theme]\").forEach(x=>x.setAttribute(\"aria-pressed\",String(x===b)));}));\n root().querySelector('[data-va-action=\"install-help\"]').addEventListener(\"click\",()=>{const e=document.getElementById(\"va-install-help\");e.hidden=!e.hidden;});\n}\nasync function getMyShop(){\n const u=user();if(!u)return null;\n const rows=await rest(\"shops\",\"select=id,name,slug,status,phone,department,city&owner_id=eq.\"+encodeURIComponent(u.id)+\"&limit=1\");\n return rows&&rows[0]||null;\n}\nconst PAY_LOGOS={\n moncash:\"/moncash.svg\",\n natcash:\"/natcash.svg\"\n};\nasync function getProDestinations(){\n try{const rows=await rest(\"app_settings\",\"select=key,value&key=in.(pro_moncash_number,pro_natcash_number)\");const o={};(rows||[]).forEach(x=>o[x.key]=String(x.value||\"\").trim());return o;}\n catch(_){return {};}\n}\nfunction planBenefits(p){\n const items=[];items.push((p.inc_chat||0)+\" crédits de conversation IA / 30 jours\");\n if(p.inc_photo)items.push(p.inc_photo+\" crédits de traitement photo\");\n if(p.quota_visual)items.push(p.quota_visual+\" recherches visuelles\");\n if(p.quota_voice_min)items.push(p.quota_voice_min+\" minutes vocales\");\n if(p.shared)items.push(\"Partage possible · \"+p.base_capacity+\" places incluses\");\n else items.push(\"Abonnement personnel · 1 compte\");\n return items;\n}\nasync function renderPro(side){\n const u=user();if(!u){root().innerHTML=needLogin(\"VAlex Pro\");return;}\n let plans;\n try{\n  const p=await rest(\"pro_plans\",\"select=code,side,shared,price_gds,days,base_capacity,max_capacity,inc_chat,inc_photo,quota_visual,quota_voice_min,active&active=eq.true\");\n  if(!Array.isArray(p)||!p.length)throw new Error(\"Aucun tarif Pro actif n’est configuré.\");\n  plans=p;\n }catch(_){\n  root().innerHTML=shell(side===\"buyer\"?\"VAlex Pro · Acheteur\":\"VAlex Pro · Vendeur\",\"Les tarifs doivent être lus depuis la base de données.\",'<div class=\"va-card va-notice va-error\">Les tarifs VAlex Pro sont temporairement indisponibles. Aucun ancien prix ne sera affiché et aucune demande de paiement ne peut être créée pour le moment. Réessayez plus tard.</div>');\n  return;\n }\n plans=plans.filter(p=>p.side===side).sort((a,b)=>Number(a.shared)-Number(b.shared));\n if(!plans.length){root().innerHTML=shell(\"VAlex Pro\",\"Aucune formule active.\",'<div class=\"va-card va-notice va-error\">Aucune formule Pro active n’est configurée pour cet espace.</div>');return;}\n const shop=side===\"seller\"?await getMyShop():null;\n const destinations=await getProDestinations();\n const requests=await rest(\"pro_plan_requests\",\"select=id,plan_code,amount_cents,pay_method,pay_ref,status,created_at&user_id=eq.\"+encodeURIComponent(u.id)+\"&order=created_at.desc&limit=10\").catch(()=>[]);\n const cards=plans.map(p=>{\n  const b=planBenefits(p).map(x=>\"<li>\"+esc(x)+\"</li>\").join(\"\");\n  return '<article class=\"va-card va-plan\"><span class=\"va-badge\">'+(p.shared?\"FORMULE PARTAGÉE\":\"FORMULE PERSONNELLE\")+'</span><h2>'+(p.shared?\"Pro partagé\":\"Pro personnel\")+'</h2><div class=\"va-plan-price\">'+money(p.price_gds)+'</div><p class=\"va-muted\">'+(p.days||30)+' jours'+(p.shared?\" · \"+p.base_capacity+\" membres de départ\":\" · 1 compte\")+'</p><ul>'+b+'</ul><button class=\"va-btn\" data-va-plan=\"'+esc(p.code)+'\" '+(side===\"seller\"&&!shop?\"disabled\":\"\")+'>'+(p.shared?\"Choisir le plan partagé\":\"Choisir le plan personnel\")+'</button></article>';\n }).join(\"\");\n const destinationReady=Boolean(destinations.pro_moncash_number);\n const paymentOptions=(destinations.pro_moncash_number?'<option value=\"moncash\">MonCash</option>':'');\n const pending=(requests||[]).map(r=>'<div class=\"va-order\"><strong>'+esc(r.plan_code)+'</strong><div class=\"va-muted\">'+money(Number(r.amount_cents)/100)+' · '+esc(r.pay_method.toUpperCase())+' · '+esc(r.status)+'</div><div class=\"va-muted\">Réf. '+esc(r.pay_ref)+' · '+new Date(r.created_at).toLocaleDateString(\"fr-HT\")+'</div></div>').join(\"\")||'<p class=\"va-muted\">Aucune demande pour le moment.</p>';\n const body=(side===\"seller\"&&!shop?'<div class=\"va-notice\">Créez d’abord votre boutique pour souscrire à une formule Pro vendeur. <a href=\"#/devenir-vendeur\">Ouvrir ma boutique</a></div>':'')+\n '<div class=\"va-tabs\"><a class=\"va-tab\" href=\"#/va-pro-acheteur\" aria-pressed=\"'+(side===\"buyer\")+'\">Pro acheteur</a><a class=\"va-tab\" href=\"#/va-pro-vendeur\" aria-pressed=\"'+(side===\"seller\")+'\">Pro vendeur</a></div>'+\n '<p class=\"va-muted\">Les abonnements Pro sont séparés des commandes de produits et ne sont jamais ajoutés au panier d’articles.</p>'+\n '<div class=\"va-grid\">'+cards+'</div>'+\n '<div class=\"va-card\"><h2>Demande d’abonnement</h2><p class=\"va-muted\">L’abonnement Pro est distinct du checkout des commandes. La demande de transfert est vérifiée manuellement par VAlex avant activation ; elle n’est pas un paiement Kobara automatique.</p>'+\n '<div class=\"va-row\"><div class=\"va-paychoice\"><img class=\"va-paylogo\" src=\"'+PAY_LOGOS.moncash+'\" alt=\"Logo officiel MonCash\" loading=\"lazy\"><strong>MonCash</strong></div><div class=\"va-paychoice\"><img class=\"va-paylogo\" src=\"'+PAY_LOGOS.natcash+'\" alt=\"Logo officiel NatCash\" loading=\"lazy\"><strong>NatCash</strong></div></div>'+\n (destinationReady?'<form id=\"va-pro-pay-form\"><label class=\"va-label\">Formule</label><select class=\"va-input\" id=\"va-pro-code\">'+plans.map(p=>'<option value=\"'+esc(p.code)+'\">'+esc(p.shared?\"Partagé\":\"Personnel\")+' · '+money(p.price_gds)+'</option>').join(\"\")+'</select><label class=\"va-label\">Moyen de paiement</label><select class=\"va-input\" id=\"va-pro-method\">'+paymentOptions+'</select><p class=\"va-muted\">Numéro MonCash : '+esc(destinations.pro_moncash_number||\"non configuré\")+' · NatCash : '+esc(destinations.pro_natcash_number||\"non configuré\")+'</p><label class=\"va-label\">Référence de transaction</label><input class=\"va-input\" id=\"va-pro-ref\" minlength=\"4\" maxlength=\"40\" required placeholder=\"Référence de transaction\"><button class=\"va-btn orange\" type=\"submit\">Envoyer ma demande Pro</button></form>':'<div class=\"va-notice va-error\">Le numéro officiel de réception VAlex n’est pas encore configuré. N’envoyez aucun argent à un numéro non confirmé. Les formules sont visibles, mais la demande de transfert restera bloquée jusque-là.</div>')+\n '<div id=\"va-pro-msg\" class=\"va-notice\" hidden></div></div><div class=\"va-card\"><h2>Mes demandes Pro</h2>'+pending+'</div>';\n root().innerHTML=shell(side===\"buyer\"?\"VAlex Pro · Acheteur\":\"VAlex Pro · Vendeur\",side===\"buyer\"?\"Avantages IA pour votre compte acheteur.\":\"Avantages IA et outils photo pour votre boutique.\",body);\n\n const methodSelect=document.getElementById(\"va-pro-method\");\n if(methodSelect){\n  const methodLabel=methodSelect.previousElementSibling;\n  if(methodLabel&&methodLabel.tagName===\"LABEL\")methodLabel.style.display=\"none\";\n  methodSelect.style.display=\"none\";\n  methodSelect.setAttribute(\"aria-hidden\",\"true\");\n  const oldNumbers=methodSelect.nextElementSibling;\n  if(oldNumbers&&oldNumbers.tagName===\"P\")oldNumbers.style.display=\"none\";\n  const choices=(destinations.pro_moncash_number?'<button type=\"button\" class=\"va-paymethod-button\" data-va-pro-method=\"moncash\" aria-label=\"Choisir MonCash\" aria-pressed=\"'+(methodSelect.value===\"moncash\")+'\"><img src=\"'+PAY_LOGOS.moncash+'\" alt=\"\" loading=\"lazy\"></button>':'')+'<button type=\"button\" class=\"va-paymethod-button\" disabled aria-disabled=\"true\" title=\"Indisponible pour le moment\"><img src=\"'+PAY_LOGOS.natcash+'\" alt=\"\" loading=\"lazy\"><span>NatCash · Indisponible pour le moment</span></button>';\n  const destinationsHtml=(destinations.pro_moncash_number?'<div class=\"va-paydestination\"><img src=\"'+PAY_LOGOS.moncash+'\" alt=\"\" loading=\"lazy\"><span>'+esc(destinations.pro_moncash_number)+'</span></div>':'')+'<div class=\"va-paydestination\" aria-disabled=\"true\"><img src=\"'+PAY_LOGOS.natcash+'\" alt=\"\" loading=\"lazy\"><span>NatCash · Indisponible pour le moment</span></div>';\n  const paymentUi='<div class=\"va-paymethod-buttons\" role=\"group\" aria-label=\"Choisir un moyen de paiement\">'+choices+'</div><div class=\"va-paydestinations\" aria-label=\"Numéros de réception\">'+destinationsHtml+'</div>';\n  (oldNumbers||methodSelect).insertAdjacentHTML(\"afterend\",paymentUi);\n  root().querySelectorAll(\"[data-va-pro-method]\").forEach(b=>b.addEventListener(\"click\",()=>{methodSelect.value=b.dataset.vaProMethod;root().querySelectorAll(\"[data-va-pro-method]\").forEach(x=>x.setAttribute(\"aria-pressed\",String(x===b)));}));\n }\n\n root().querySelectorAll(\"[data-va-plan]\").forEach(b=>b.addEventListener(\"click\",()=>{const sel=document.getElementById(\"va-pro-code\");if(sel)sel.value=b.dataset.vaPlan;const f=document.getElementById(\"va-pro-pay-form\");if(f)f.scrollIntoView({behavior:\"smooth\",block:\"center\"});else showMessage(\"va-pro-msg\",\"Le numéro de réception officiel n’est pas configuré. Aucun transfert ne doit être envoyé.\",true);}));\n const form=document.getElementById(\"va-pro-pay-form\");\n if(form)form.addEventListener(\"submit\",async ev=>{ev.preventDefault();const b=form.querySelector(\"button\");b.disabled=true;try{\n  const code=document.getElementById(\"va-pro-code\").value;\n  await api(\"/rest/v1/pro_plan_requests\",\"POST\",{plan_code:code,shop_id:side===\"seller\"&&shop?shop.id:null,pay_method:document.getElementById(\"va-pro-method\").value,pay_ref:document.getElementById(\"va-pro-ref\").value.trim()},\"return=minimal\");\n  showMessage(\"va-pro-msg\",\"Demande envoyée. L’activation intervient après vérification du transfert par VAlex.\",false);b.textContent=\"Demande envoyée\";\n }catch(e){showMessage(\"va-pro-msg\",e.message,true);b.disabled=false;}});\n}\nasync function renderOrders(){\n const u=user();if(!u){root().innerHTML=needLogin(\"Suivre mes commandes\");return;}\n const orders=await rest(\"orders\",\"select=id,number,shop_id,status,payment_method,payment_status,total_cents,created_at,shipped_at,delivered_at&buyer_id=eq.\"+encodeURIComponent(u.id)+\"&order=created_at.desc&limit=40\");\n const ids=(orders||[]).map(x=>x.id),shopIds=[...new Set((orders||[]).map(x=>x.shop_id))];\n let items=[],shops=[];\n if(ids.length)items=await rest(\"order_items\",\"select=order_id,title,variant_label,qty,line_total_cents&order_id=in.(\"+ids.join(\",\")+\")\").catch(()=>[]);\n if(shopIds.length)shops=await rest(\"shops\",\"select=id,name&id=in.(\"+shopIds.join(\",\")+\")\").catch(()=>[]);\n const sm={};(shops||[]).forEach(s=>sm[s.id]=s.name);const im={};(items||[]).forEach(x=>(im[x.order_id]||(im[x.order_id]=[])).push(x));\n const statuses={pending:\"En attente\",confirmed:\"Confirmée\",shipped:\"Expédiée\",delivered:\"Livrée\",cancelled:\"Annulée\"};\n const cards=(orders||[]).map(o=>{\n  const product=(im[o.id]||[]).map(x=>'<div class=\"va-order-line\"><span>'+esc(x.title)+(x.variant_label?\" · \"+esc(x.variant_label):\"\")+' × '+Number(x.qty||0)+'</span><strong>'+money(Number(x.line_total_cents||0)/100)+'</strong></div>').join(\"\");\n  return '<article class=\"va-order\"><div class=\"va-row\" style=\"justify-content:space-between\"><h3>'+esc(o.number)+'</h3><span class=\"va-badge\">'+esc(statuses[o.status]||o.status)+'</span></div><p class=\"va-muted\">'+esc(sm[o.shop_id]||\"Boutique\")+' · '+new Date(o.created_at).toLocaleString(\"fr-HT\")+'</p>'+product+'<hr><div class=\"va-order-line\"><span>Total</span><strong>'+money(Number(o.total_cents||0)/100)+'</strong></div><p class=\"va-muted\">Paiement : '+esc(o.payment_method)+' · '+esc(o.payment_status)+'</p>'+(o.delivered_at?'<p class=\"va-muted\">Livrée le '+new Date(o.delivered_at).toLocaleDateString(\"fr-HT\")+'</p>':\"\")+'</article>';\n }).join(\"\");\n root().innerHTML=shell(\"Suivre mes commandes\",\"Retrouvez uniquement les achats que vous avez passés.\",'<div class=\"va-row\"><button class=\"va-btn secondary\" id=\"va-orders-refresh\">Actualiser</button></div>'+(orders&&orders.length?cards:'<div class=\"va-card\"><h2>Aucune commande</h2><p class=\"va-muted\">Vos achats apparaîtront ici après une commande.</p><a class=\"va-btn\" href=\"#/\">Découvrir les produits</a></div>'));\n document.getElementById(\"va-orders-refresh\").addEventListener(\"click\",renderOrders);\n}\nconst aiState={conversationId:null,messages:[],conversations:[],settings:false,busy:false,fresh:false,attachment:null,attachmentPreview:null};\nasync function loadAiConversations(){\n const u=user();return await rest(\"ai_conversations\",\"select=id,title,created_at,updated_at,archived_at&user_id=eq.\"+encodeURIComponent(u.id)+\"&archived_at=is.null&order=updated_at.desc&limit=60\");\n}\nfunction aiMatchesHtml(items){if(!Array.isArray(items)||!items.length)return \"\";return '<div class=\"va-ai-matches\" style=\"display:grid;gap:8px;margin-top:10px\">'+items.slice(0,4).map(p=>'<a href=\"/p/'+encodeURIComponent(String(p.id||\"\"))+'\" class=\"va-order\" style=\"display:block;text-decoration:none;color:inherit\"><strong>'+esc(p.title||\"Article\")+'</strong><span class=\"va-muted\" style=\"display:block\">'+esc(p.category||\"\")+(p.shop_name?\" · \"+esc(p.shop_name):\"\")+(p.shop_city?\" · \"+esc(p.shop_city):\"\")+'</span><strong>'+Number(p.price_gds||0).toLocaleString(\"fr-HT\")+\" GDS\"+'</strong></a>').join(\"\")+'</div>';}\nasync function runSellerAiSummary(){\n if(aiState.busy)return;const u=user();if(!u)return;\n const button=document.querySelector('[data-va-action=\"ai-seller-summary\"]');if(button){button.disabled=true;button.textContent=\"Analyse en cours…\";}\n const question=\"Fais le point sur ma boutique et donne-moi les priorités concrètes pour cette semaine.\";\n aiState.busy=true;\n try{\n  const save=localStorage.getItem(\"va_ai_save_history\")===\"yes\";let convo=aiState.conversationId;\n  if(save&&!convo){const rows=await api(\"/rest/v1/ai_conversations\",\"POST\",{user_id:u.id,title:\"Analyse de ma boutique\"},\"return=representation\");convo=rows[0]?.id||null;aiState.conversationId=convo;}\n  aiState.messages.push({role:\"user\",content:question});\n  if(save&&convo)await api(\"/rest/v1/ai_conversation_messages\",\"POST\",{conversation_id:convo,user_id:u.id,role:\"user\",content:question},\"return=minimal\");\n  if(!save){const box=document.getElementById(\"va-ai-messages\");if(box){const bubble=document.createElement(\"div\");bubble.className=\"va-message user\";bubble.textContent=question;box.appendChild(bubble);}}\n  const s=session(),response=await fetch(SB+\"/functions/v1/valex-ai\",{method:\"POST\",headers:{apikey:KEY,authorization:\"Bearer \"+s.access_token,\"content-type\":\"application/json\"},body:JSON.stringify({task:\"seller\",question,language:localStorage.getItem(\"va_language\")===\"ht\"?\"ht\":\"fr\"})});\n  const data=await response.json().catch(()=>({}));if(!response.ok||data.error)throw new Error(data.error||\"Le conseiller de boutique est momentanément indisponible.\");\n  const actions=Array.isArray(data.actions)?data.actions.slice(0,4):[];const content=String(data.answer||\"Je n'ai pas reçu de bilan.\")+(actions.length?\"\\n\\nPriorités proposées :\\n\"+actions.map((x,i)=>(i+1)+\". \"+String(x)).join(\"\\n\"):\"\");\n  aiState.messages.push({role:\"assistant\",content});\n  if(save&&convo){await api(\"/rest/v1/ai_conversation_messages\",\"POST\",{conversation_id:convo,user_id:u.id,role:\"assistant\",content,metadata:{kind:\"seller-summary\"}},\"return=minimal\");await renderAi();}\n  else{const box=document.getElementById(\"va-ai-messages\");if(box){const bubble=document.createElement(\"div\");bubble.className=\"va-message assistant\";bubble.textContent=content;box.appendChild(bubble);box.scrollTop=box.scrollHeight;}}\n }catch(error){showMessage(\"va-ai-msg\",error.message||\"Le conseiller de boutique est momentanément indisponible.\",true);}\n finally{aiState.busy=false;if(button){button.disabled=false;button.textContent=\"Analyser ma boutique\";}}\n}\nfunction auditReportHtml(data){\n const a=data.audit||{},issues=Array.isArray(a.issues)?a.issues:[];\n const severityLabel={critical:\"Critique\",high:\"Élevée\",medium:\"Moyenne\",low:\"Faible\"};\n const rows=issues.map(item=>{\n  const url=String(item.url||\"\");\n  const safeUrl=url.startsWith(\"https://valexboutique.store/\")?'<a href=\"'+esc(url)+'\" target=\"_blank\" rel=\"noopener noreferrer\">Ouvrir la page</a>':\"\";\n  return '<article class=\"va-order\"><div class=\"va-row\" style=\"justify-content:space-between\"><strong>'+esc(item.title)+'</strong><span class=\"va-badge\">'+esc(severityLabel[item.severity]||\"À vérifier\")+'</span></div><p class=\"va-muted\">Confiance : '+esc(item.confidence||\"faible\")+'</p><p><strong>Preuve :</strong> '+esc(item.evidence)+'</p><p><strong>Impact :</strong> '+esc(item.impact)+'</p><p><strong>Correction :</strong> '+esc(item.recommendation)+'</p>'+safeUrl+'</article>';\n }).join(\"\");\n const pages=Array.isArray(data.pages)?data.pages:[];\n const notTested=Array.isArray(a.not_tested)?a.not_tested:[];\n return '<div class=\"va-card\"><h3>Rapport d’audit</h3><p>'+esc(a.summary||\"Scan terminé.\")+'</p><p class=\"va-muted\">'+Number(data.pages_count||0)+' page(s) examinée(s) · '+issues.length+' constat(s)</p>'+(rows||'<p class=\"va-notice va-ok\">Aucun défaut public confirmé par ce scan.</p>')+(notTested.length?'<h4>Non testés par ce scan</h4><ul>'+notTested.map(x=>'<li>'+esc(x)+'</li>').join(\"\")+'</ul>':\"\")+(pages.length?'<details><summary>Pages explorées</summary><ul>'+pages.map(p=>'<li>'+esc(p.title||p.url||\"Page\")+' — HTTP '+esc(p.status_code||\"non indiqué\")+'</li>').join(\"\")+'</ul></details>':\"\")+'</div>';\n}\nasync function siteAuditRequest(task,extra){\n const s=session();if(!s)throw new Error(\"Connectez-vous pour lancer un audit.\");\n const response=await fetch(SB+\"/functions/v1/valex-ai\",{method:\"POST\",headers:{apikey:KEY,authorization:\"Bearer \"+s.access_token,\"content-type\":\"application/json\"},body:JSON.stringify(Object.assign({task},extra||{}))});\n const data=await response.json().catch(()=>({}));\n if(!response.ok||data.error)throw new Error(data.error||\"Le service d’audit est momentanément indisponible.\");\n return data;\n}\nasync function runSiteAudit(){\n if(window.__vaSiteAuditBusy)return;window.__vaSiteAuditBusy=true;\n const button=document.querySelector('[data-va-action=\"ai-audit-site\"]');\n const status=document.getElementById(\"va-ai-audit-status\");\n const content=document.getElementById(\"va-ai-audit-content\");\n if(button){button.disabled=true;button.textContent=\"Audit en cours…\";}\n const setStatus=t=>{if(status)status.textContent=t;};\n try{\n  let job=null;try{job=JSON.parse(localStorage.getItem(\"va_site_audit_job\")||\"null\");}catch(_){}\n  if(!job||!job.id){\n   setStatus(\"Démarrage du scan des pages publiques…\");\n   const started=await siteAuditRequest(\"site_audit_start\");\n   job={id:started.crawl_id,created_at:new Date().toISOString()};\n   localStorage.setItem(\"va_site_audit_job\",JSON.stringify(job));\n  }\n  for(let attempt=0;attempt<30;attempt++){\n   const result=await siteAuditRequest(\"site_audit_status\",{crawl_id:job.id});\n   if(result.status===\"completed\"){\n    localStorage.setItem(\"va_site_audit_latest\",JSON.stringify(result));\n    localStorage.removeItem(\"va_site_audit_job\");\n    if(content)content.innerHTML=auditReportHtml(result);\n    setStatus(\"Audit terminé.\");\n    return;\n   }\n   if(result.status===\"failed\"||result.status===\"cancelled\")throw new Error(result.error||\"Le scan a échoué.\");\n   setStatus(\"Exploration du site : \"+Number(result.completed||0)+\"/\"+Number(result.total||8)+\" page(s)…\");\n   await new Promise(resolve=>setTimeout(resolve,3000));\n  }\n  setStatus(\"Le scan continue chez le fournisseur. Appuyez à nouveau pour vérifier son état.\");\n }catch(error){setStatus(error.message||\"Erreur pendant le scan.\");}\n finally{\n  window.__vaSiteAuditBusy=false;\n  if(button){button.disabled=false;button.textContent=\"Lancer / reprendre l’audit\";}\n }\n}\nasync function renderAi(){\n const u=user();if(!u){root().innerHTML=needLogin(\"Assistant IA\");return;}\n const profileRows=await rest(\"profiles\",\"select=role&id=eq.\"+encodeURIComponent(u.id)+\"&limit=1\").catch(()=>[]);\n const shopAuditRows=await rest(\"shops\",\"select=id&owner_id=eq.\"+encodeURIComponent(u.id)+\"&limit=1\").catch(()=>[]);\n const canAudit=[\"admin\",\"owner\",\"developer\",\"seller\"].includes(String(profileRows[0]?.role||\"\"))||shopAuditRows.length>0;\n let savedAudit=null;try{savedAudit=JSON.parse(localStorage.getItem(\"va_site_audit_latest\")||\"null\");}catch(_){}\n let auditTool=canAudit?'<div class=\"va-card\"><h3>Audit technique du site</h3><p class=\"va-muted\">Explore jusqu’à 8 pages publiques de VAlex et recherche les problèmes visibles. Le scan consomme le quota de recherche externe de VAlex. Les pages privées, paiements et connexions sont exclus.</p><button class=\"va-btn secondary\" data-va-action=\"ai-audit-site\">Lancer / reprendre l’audit</button><p class=\"va-muted\" id=\"va-ai-audit-status\"></p><div id=\"va-ai-audit-content\">'+(savedAudit?auditReportHtml(savedAudit):\"\")+'</div></div>':\"\";\n aiState.conversations=await loadAiConversations().catch(()=>[]);\n let chosen=aiState.conversations.find(x=>x.id===aiState.conversationId);\n if(!chosen&&aiState.conversations.length&&!aiState.fresh){chosen=aiState.conversations[0];aiState.conversationId=chosen.id;}\n if(chosen)aiState.messages=await rest(\"ai_conversation_messages\",\"select=id,role,content,metadata,created_at&conversation_id=eq.\"+encodeURIComponent(chosen.id)+\"&order=created_at.asc&limit=100\").catch(()=>[]);else aiState.messages=[];\n const list=aiState.conversations.map(c=>'<div class=\"va-row\" style=\"gap:4px\"><button data-va-conversation=\"'+esc(c.id)+'\" aria-current=\"'+(c.id===aiState.conversationId)+'\" style=\"flex:1\">'+esc(c.title||\"Conversation\")+'<small style=\"display:block;opacity:.65\">'+new Date(c.updated_at).toLocaleDateString(\"fr-HT\")+'</small></button><button class=\"va-btn secondary\" style=\"padding:5px 8px\" data-va-archive=\"'+esc(c.id)+'\" title=\"Archiver\" aria-label=\"Archiver cette conversation\">⤓</button><button class=\"va-btn secondary\" style=\"padding:5px 8px\" data-va-delete-conversation=\"'+esc(c.id)+'\" title=\"Supprimer définitivement\" aria-label=\"Supprimer définitivement cette conversation\">🗑</button></div>').join(\"\");\n const messages=aiState.messages.map(m=>'<div class=\"va-message '+(m.role===\"user\"?\"user\":\"assistant\")+'\">'+esc(m.content)+'</div>'+aiMatchesHtml(m.matches||(m.metadata&&m.metadata.matches))).join(\"\");\n const sellerTool=shopAuditRows.length?'<button class=\"va-btn secondary\" style=\"width:100%;margin-top:7px\" data-va-action=\"ai-seller-summary\">Analyser ma boutique</button>':\"\";\n const html='<div class=\"va-chat-layout\"><aside class=\"va-chat-side\"><button class=\"va-btn orange\" style=\"width:100%\" data-va-action=\"ai-new\">+ Nouvelle conversation</button><div class=\"va-chat-list\" style=\"margin-top:10px\">'+(list||'<p class=\"va-muted\">Aucune conversation sauvegardée.</p>')+'</div><hr><button class=\"va-btn secondary\" style=\"width:100%\" data-va-action=\"ai-import\">Importer mes anciens échanges de cet appareil</button><button class=\"va-btn secondary\" style=\"width:100%;margin-top:7px\" data-va-action=\"ai-settings\">Paramètres IA</button>'+sellerTool+'</aside><div class=\"va-card va-chat-main\">'+auditTool+'<div class=\"va-row\" style=\"justify-content:space-between\"><strong>'+(chosen?esc(chosen.title):\"Nouvelle conversation\")+'</strong><span class=\"va-badge\">Assistant IA</span></div><div class=\"va-chat-messages\" id=\"va-ai-messages\">'+(messages||'<p class=\"va-muted\">Commencez une conversation. Par défaut, vos échanges ne sont pas enregistrés. Vous pouvez activer cette option dans les paramètres IA.</p>')+'</div><p class=\"va-muted\">Votre question, la photo que vous joignez et jusqu’à six échanges récents utiles peuvent être transmis à un service IA externe pour produire une réponse. N’envoyez aucun mot de passe, document d’identité ou renseignement bancaire.</p><div class=\"va-chat-compose\"><textarea class=\"va-input\" id=\"va-ai-input\" placeholder=\"Écrivez votre message ou décrivez ce que vous cherchez…\"></textarea><button class=\"va-btn\" data-va-action=\"ai-send\">Envoyer</button></div><div class=\"va-row\" style=\"gap:8px;flex-wrap:wrap;margin-top:8px\"><label class=\"va-btn secondary\" for=\"va-ai-image-file\">Joindre une photo</label><input id=\"va-ai-image-file\" type=\"file\" accept=\"image/jpeg,image/png,image/webp\" hidden><span id=\"va-ai-image-name\" class=\"va-muted\">Photo facultative pour rechercher un article similaire</span><button id=\"va-ai-remove-image\" class=\"va-btn secondary\" type=\"button\" hidden>Retirer la photo</button></div><img id=\"va-ai-image-preview\" alt=\"Aperçu de la photo jointe\" hidden style=\"max-width:100%;max-height:180px;object-fit:contain;border-radius:12px;margin-top:8px\"><div id=\"va-ai-msg\" class=\"va-notice\" hidden></div>'+(aiState.settings?'<div class=\"va-card\"><h3>Paramètres IA</h3><label><input type=\"checkbox\" id=\"va-ai-save\" '+(localStorage.getItem(\"va_ai_save_history\")===\"yes\"?\"checked\":\"\")+'> Sauvegarder automatiquement les conversations</label><br><label><input type=\"checkbox\" id=\"va-ai-web\" '+(localStorage.getItem(\"va_ai_web\")===\"yes\"?\"checked\":\"\")+'> Autoriser la recherche web si votre formule y donne accès</label><p class=\"va-muted\">Les conversations sauvegardées sont associées à votre compte. Archiver masque une conversation sans effacer ses données ; « Supprimer définitivement » efface la conversation et ses messages liés.</p><button class=\"va-btn secondary\" data-va-action=\"ai-settings-close\">Fermer</button></div>':\"\")+'</div></div>';\n root().innerHTML=shell(\"Assistant IA\",\"Créez de nouvelles discussions et retrouvez les précédentes.\",html);\n const inp=document.getElementById(\"va-ai-input\");if(inp)inp.addEventListener(\"keydown\",e=>{if(e.key===\"Enter\"&&!e.shiftKey){e.preventDefault();sendAi();}});\n const sellerButton=document.querySelector('[data-va-action=\"ai-seller-summary\"]');if(sellerButton)sellerButton.addEventListener(\"click\",runSellerAiSummary);\n const imageInput=document.getElementById(\"va-ai-image-file\"),imagePreview=document.getElementById(\"va-ai-image-preview\"),imageName=document.getElementById(\"va-ai-image-name\"),removeImage=document.getElementById(\"va-ai-remove-image\");\n if(imageInput)imageInput.addEventListener(\"change\",async()=>{const file=imageInput.files&&imageInput.files[0];if(!file)return;if(!/^image\\/(jpeg|png|webp)$/i.test(file.type)||file.size>8*1024*1024){showMessage(\"va-ai-msg\",\"Choisissez une image JPEG, PNG ou WebP de moins de 8 Mo.\",true);imageInput.value=\"\";return;}try{const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error(\"Lecture de la photo impossible.\"));reader.onload=()=>resolve(String(reader.result||\"\"));reader.readAsDataURL(file);});const im=await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error(\"Cette image ne peut pas être lue.\"));image.src=dataUrl;});const scale=Math.min(1,511/Math.max(im.naturalWidth,im.naturalHeight));const canvas=document.createElement(\"canvas\");canvas.width=Math.max(1,Math.round(im.naturalWidth*scale));canvas.height=Math.max(1,Math.round(im.naturalHeight*scale));canvas.getContext(\"2d\").drawImage(im,0,0,canvas.width,canvas.height);const compressed=canvas.toDataURL(\"image/jpeg\",0.7);aiState.attachment=compressed.split(\",\")[1];aiState.attachmentPreview=compressed;if(imagePreview){imagePreview.src=compressed;imagePreview.hidden=false;}if(imageName)imageName.textContent=file.name;if(removeImage)removeImage.hidden=false;}catch(error){showMessage(\"va-ai-msg\",error.message||\"Impossible de préparer cette photo.\",true);}});\n if(removeImage)removeImage.addEventListener(\"click\",()=>{aiState.attachment=null;aiState.attachmentPreview=null;if(imageInput)imageInput.value=\"\";if(imagePreview){imagePreview.removeAttribute(\"src\");imagePreview.hidden=true;}if(imageName)imageName.textContent=\"Photo facultative pour rechercher un article similaire\";removeImage.hidden=true;});\n const box=document.getElementById(\"va-ai-messages\");if(box)box.scrollTop=box.scrollHeight;\n const save=document.getElementById(\"va-ai-save\");if(save)save.addEventListener(\"change\",()=>localStorage.setItem(\"va_ai_save_history\",save.checked?\"yes\":\"no\"));\n const web=document.getElementById(\"va-ai-web\");if(web)web.addEventListener(\"change\",()=>localStorage.setItem(\"va_ai_web\",web.checked?\"yes\":\"no\"));\n}\nasync function newAiConversation(){\n const u=user();if(!u)throw new Error(\"Connectez-vous.\");\n const save=localStorage.getItem(\"va_ai_save_history\")===\"yes\";\n aiState.conversationId=null;aiState.messages=[];aiState.fresh=!save;aiState.settings=false;\n if(save){\n  const rows=await api(\"/rest/v1/ai_conversations\",\"POST\",{user_id:u.id,title:\"Nouvelle conversation\"},\"return=representation\");\n  aiState.conversationId=rows[0]?.id||null;\n }\n await renderAi();\n}\nasync function sendAi(){\n if(aiState.busy)return;const u=user();if(!u)return;\n const inp=document.getElementById(\"va-ai-input\"),question=inp?inp.value.trim():\"\",attachedImage=aiState.attachment;if(question.length<2&&!attachedImage)return;\n aiState.busy=true;\n try{\n  const save=localStorage.getItem(\"va_ai_save_history\")===\"yes\";\n  let convo=aiState.conversationId;\n  if(save&&!convo){\n   const rows=await api(\"/rest/v1/ai_conversations\",\"POST\",{user_id:u.id,title:(question.slice(0,60)||\"Recherche par photo\")},\"return=representation\");\n   convo=rows[0]?.id||null;aiState.conversationId=convo;aiState.fresh=false;\n  }\n  if(!save&&!convo)aiState.fresh=true;\n  const userMessage=question?question+(attachedImage?\" (photo jointe)\":\"\"):\"Recherche à partir de la photo\";aiState.messages.push({role:\"user\",content:userMessage});\n  if(save&&convo)await api(\"/rest/v1/ai_conversation_messages\",\"POST\",{conversation_id:convo,user_id:u.id,role:\"user\",content:userMessage},\"return=minimal\");\n  if(save&&convo&&aiState.messages.filter(m=>m.role===\"user\").length===1)await api(\"/rest/v1/ai_conversations?id=eq.\"+encodeURIComponent(convo),\"PATCH\",{title:userMessage.slice(0,60)},\"return=minimal\");\n  inp.value=\"\";\n  if(save)await renderAi();else{const box=document.getElementById(\"va-ai-messages\");if(box){const bubble=document.createElement(\"div\");bubble.className=\"va-message user\";bubble.textContent=userMessage;box.appendChild(bubble);box.scrollTop=box.scrollHeight;}}\n  const history=aiState.messages.slice(0,-1).slice(-6).map(m=>({role:m.role,content:m.content}));\n  const s=session(),res=await fetch(SB+\"/functions/v1/valex-ai\",{method:\"POST\",headers:{apikey:KEY,authorization:\"Bearer \"+s.access_token,\"content-type\":\"application/json\"},body:JSON.stringify({task:\"assistant\",question,history,web:localStorage.getItem(\"va_ai_web\")===\"yes\",...(attachedImage?{image:attachedImage}:{})})});\n  const data=await res.json().catch(()=>({}));if(!res.ok||data.error)throw new Error(data.error||\"L’assistant est momentanément indisponible.\");\n  const answer=String(data.answer||data.text||\"Je n’ai pas reçu de réponse.\"),matches=Array.isArray(data.matches)?data.matches.slice(0,4):[];aiState.messages.push({role:\"assistant\",content:answer,matches});\n  if(save&&convo)await api(\"/rest/v1/ai_conversation_messages\",\"POST\",{conversation_id:convo,user_id:u.id,role:\"assistant\",content:answer,metadata:{provider:data.provider||null,matches}},\"return=minimal\");\n  aiState.attachment=null;aiState.attachmentPreview=null;const imageInput=document.getElementById(\"va-ai-image-file\"),imagePreview=document.getElementById(\"va-ai-image-preview\"),imageName=document.getElementById(\"va-ai-image-name\"),removeImage=document.getElementById(\"va-ai-remove-image\");if(imageInput)imageInput.value=\"\";if(imagePreview){imagePreview.removeAttribute(\"src\");imagePreview.hidden=true;}if(imageName)imageName.textContent=\"Photo facultative pour rechercher un article similaire\";if(removeImage)removeImage.hidden=true;if(save)await renderAi();else{const box=document.getElementById(\"va-ai-messages\");if(box){const bubble=document.createElement(\"div\");bubble.className=\"va-message assistant\";bubble.innerHTML=esc(answer)+aiMatchesHtml(matches);box.appendChild(bubble);box.scrollTop=box.scrollHeight;}}\n }catch(e){showMessage(\"va-ai-msg\",e.message,true);}\n finally{aiState.busy=false;}\n}\nfunction legacyChats(ownerId){\n const found=[];if(!ownerId)return found;\n for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||\"\";if(!/(ai|chat|assistant|conversation|history)/i.test(k)||k===STORE_KEY)continue;try{const v=JSON.parse(localStorage.getItem(k)||\"null\");if(!v||v.ownerId!==ownerId)continue;const arr=Array.isArray(v.messages)?v.messages:(Array.isArray(v.history)?v.history:null);if(arr&&arr.length&&arr.some(m=>m&&typeof m===\"object\"&&typeof(m.content||m.text||m.message)===\"string\"))found.push({key:k,messages:arr});}catch(_){}}\n return found;\n}\nasync function importLegacy(){\n const u=user(),legacy=legacyChats(u&&u.id);if(!legacy.length){showMessage(\"va-ai-msg\",\"Aucun ancien échange récupérable n’a été trouvé dans ce navigateur. Les journaux IA précédents ne contenaient pas le texte des discussions.\",true);return;}\n let imported=0;\n for(const item of legacy){\n  const msgs=item.messages.filter(m=>m&&[\"user\",\"assistant\"].includes(String(m.role||m.type||\"\").toLowerCase())&&String(m.content||m.text||m.message||\"\").trim()).slice(-100);if(!msgs.length)continue;\n  const c=await api(\"/rest/v1/ai_conversations\",\"POST\",{user_id:u.id,title:String(msgs[0].content||msgs[0].text||msgs[0].message).slice(0,60)||\"Ancienne conversation\"},\"return=representation\");\n  for(const m of msgs)await api(\"/rest/v1/ai_conversation_messages\",\"POST\",{conversation_id:c[0].id,user_id:u.id,role:String(m.role||m.type).toLowerCase(),content:String(m.content||m.text||m.message).slice(0,6000)},\"return=minimal\");\n  imported++;\n }\n if(imported){aiState.conversations=await loadAiConversations();await renderAi();showMessage(\"va-ai-msg\",imported+\" conversation(s) importée(s). Les données locales d’origine ont été conservées.\",false);}\n else showMessage(\"va-ai-msg\",\"Des données locales existent, mais leur format ne correspond pas aux messages VAlex.\",true);\n}\nasync function archiveAi(id){\n const ok=window.confirm(\"Archiver cette conversation ? Elle ne sera plus affichée dans la liste. Les messages restent conservés.\");\n if(!ok)return;\n await api(\"/rest/v1/ai_conversations?id=eq.\"+encodeURIComponent(id),\"PATCH\",{archived_at:new Date().toISOString()},\"return=minimal\");\n if(aiState.conversationId===id)aiState.conversationId=null;\n await renderAi();\n}\nasync function deleteAi(id){\n const u=user();if(!u)return;\n const ok=window.confirm(\"Supprimer définitivement cette conversation et tous ses messages ? Cette action est irréversible.\");\n if(!ok)return;\n await api(\"/rest/v1/ai_conversations?id=eq.\"+encodeURIComponent(id),\"DELETE\",undefined,\"return=minimal\");\n if(aiState.conversationId===id){aiState.conversationId=null;aiState.messages=[];aiState.fresh=true;}\n await renderAi();\n}\nasync function renderProAdmin(){\n const is=await rpc(\"is_admin\",{}).catch(()=>false);if(is!==true&&is!==\"true\"){root().innerHTML=shell(\"Demandes Pro\",\"Cet espace est réservé au QG.\",'<div class=\"va-notice va-error\">Accès refusé.</div>');return;}\n const reqs=await rest(\"pro_plan_requests\",\"select=id,user_id,shop_id,plan_code,amount_cents,pay_method,pay_ref,created_at,status&status=eq.pending&order=created_at.asc\").catch(()=>[]);\n const html=(reqs||[]).map(r=>'<article class=\"va-order\"><strong>'+esc(r.plan_code)+'</strong><p class=\"va-muted\">'+money(Number(r.amount_cents)/100)+' · '+esc(r.pay_method.toUpperCase())+' · '+esc(r.pay_ref)+'</p><p class=\"va-muted\">Compte '+esc(r.user_id)+' · '+new Date(r.created_at).toLocaleString(\"fr-HT\")+'</p><div class=\"va-row\"><button class=\"va-btn\" data-va-approve=\"'+esc(r.id)+'\">Valider le paiement</button><button class=\"va-btn secondary\" data-va-reject=\"'+esc(r.id)+'\">Refuser</button></div></article>').join(\"\");\n root().innerHTML=shell(\"Demandes Pro\",\"Vérifiez la transaction auprès du portefeuille avant d’activer l’abonnement.\",html||'<div class=\"va-card\">Aucune demande en attente.</div>');\n}\nasync function renderPhotoStudio(){\n const u=user();if(!u){root().innerHTML=needLogin(\"Studio photo VAlex\");return;}\n const shop=await getMyShop();if(!shop){root().innerHTML=shell(\"Studio photo\",\"Outils de photo produit.\",'<div class=\"va-notice\">Créez d’abord votre boutique pour utiliser les crédits photo vendeur.</div><a class=\"va-btn\" href=\"#/devenir-vendeur\">Ouvrir ma boutique</a>');return;}\n const html='<div class=\"va-card\"><h2>Préparer une photo produit</h2><p class=\"va-muted\">Les filtres de base restent sur cet appareil. Lorsque vous lancez l’analyse ou le détourage IA, la photo est transmise aux services spécialisés nécessaires à l’analyse et au traitement de l’image. Le PNG détouré peut ensuite être enregistré dans l’espace photo de votre boutique.</p><input class=\"va-input\" type=\"file\" id=\"va-photo-file\" accept=\"image/jpeg,image/png,image/webp\"><img id=\"va-photo-preview\" class=\"va-photo-preview\" alt=\"Aperçu de votre photo\" hidden><div class=\"va-photo-tools\" id=\"va-photo-presets\"><button class=\"va-btn secondary\" data-photo-preset=\"catalogue\" aria-pressed=\"true\">Photo catalogue</button><button class=\"va-btn secondary\" data-photo-preset=\"studio\">Studio doux</button><button class=\"va-btn secondary\" data-photo-preset=\"natural\">Couleurs naturelles</button><button class=\"va-btn secondary\" data-photo-preset=\"square\">Format carré</button></div><div class=\"va-row\" style=\"margin-top:12px\"><button class=\"va-btn\" id=\"va-photo-apply\" disabled>Appliquer les réglages</button><button class=\"va-btn orange\" id=\"va-photo-cutout\" disabled>Détourer le fond avec l’IA</button><a class=\"va-btn secondary\" id=\"va-photo-download\" hidden download=\"valex-photo.png\">Télécharger</a></div><div id=\"va-photo-info\" class=\"va-notice\" hidden></div></div><div class=\"va-card\"><h2>Détourage IA</h2><p class=\"va-muted\">Le détourage utilise un service spécialisé de traitement d’images, à 0,018 USD par image. VAlex limite actuellement ce traitement à 25 demandes quotidiennes pour l’ensemble du site. Le PNG est enregistré séparément lorsque possible.</p></div>';\n root().innerHTML=shell(\"Studio photo IA\",\"Des réglages photo en français et un détourage IA facultatif.\",html);\n let file=null,img=null,preset=\"catalogue\";\n const preview=document.getElementById(\"va-photo-preview\"),apply=document.getElementById(\"va-photo-apply\"),cut=document.getElementById(\"va-photo-cutout\"),download=document.getElementById(\"va-photo-download\");\n document.getElementById(\"va-photo-file\").addEventListener(\"change\",e=>{file=e.target.files&&e.target.files[0];if(!file)return;const url=URL.createObjectURL(file);img=new Image();img.onload=()=>{preview.src=url;preview.hidden=false;apply.disabled=false;cut.disabled=false;download.hidden=true;};img.onerror=()=>showMessage(\"va-photo-info\",\"Impossible de lire cette image.\",true);img.src=url;});\n document.getElementById(\"va-photo-presets\").addEventListener(\"click\",e=>{const b=e.target.closest(\"[data-photo-preset]\");if(!b)return;preset=b.dataset.photoPreset;document.querySelectorAll(\"[data-photo-preset]\").forEach(x=>x.setAttribute(\"aria-pressed\",String(x===b)));});\n function draw(p){\n  if(!img)throw new Error(\"Choisissez une photo.\");\n  let w=img.naturalWidth,h=img.naturalHeight;const max=1600,scale=Math.min(1,max/Math.max(w,h));w=Math.max(1,Math.round(w*scale));h=Math.max(1,Math.round(h*scale));if(p===\"square\"){w=1200;h=1200;}\n  const c=document.createElement(\"canvas\");c.width=w;c.height=h;const ctx=c.getContext(\"2d\");\n  if(p===\"square\"||p===\"catalogue\"){ctx.fillStyle=\"#fff\";ctx.fillRect(0,0,w,h);}\n  const filters={catalogue:\"brightness(1.06) contrast(1.05) saturate(1.02)\",studio:\"brightness(1.08) contrast(1.02) saturate(.98)\",natural:\"brightness(1.02) contrast(1.01) saturate(1.04)\",square:\"brightness(1.05) contrast(1.04) saturate(1.02)\"};\n  ctx.filter=filters[p]||\"none\";\n  if(p===\"square\"){const sc=Math.min(w/img.naturalWidth,h/img.naturalHeight);const dw=img.naturalWidth*sc,dh=img.naturalHeight*sc;ctx.drawImage(img,(w-dw)/2,(h-dh)/2,dw,dh);}else ctx.drawImage(img,0,0,w,h);\n  ctx.filter=\"none\";return c;\n }\n apply.addEventListener(\"click\",()=>{try{const c=draw(preset),url=c.toDataURL(\"image/jpeg\",.92);preview.src=url;download.href=url;download.download=\"valex-\"+preset+\".jpg\";download.hidden=false;showMessage(\"va-photo-info\",\"Réglages appliqués. Téléchargez la photo préparée pour l’ajouter à votre produit.\",false);}catch(e){showMessage(\"va-photo-info\",e.message,true);}});\n cut.addEventListener(\"click\",async()=>{if(!file)return;cut.disabled=true;showMessage(\"va-photo-info\",\"Détourage IA en cours. La photo originale reste inchangée.\",false);try{\n  const c=document.createElement(\"canvas\"),scale=Math.min(1,1500/Math.max(img.naturalWidth,img.naturalHeight));c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));c.getContext(\"2d\").drawImage(img,0,0,c.width,c.height);\n  const data=c.toDataURL(\"image/jpeg\",.82).split(\",\")[1],s=session();\n  const res=await fetch(SB+\"/functions/v1/valex-ai\",{method:\"POST\",headers:{apikey:KEY,authorization:\"Bearer \"+s.access_token,\"content-type\":\"application/json\"},body:JSON.stringify({task:\"clean_photo\",image:data,photo_action:\"remove_background\"})});\n  const d=await res.json().catch(()=>({}));if(!res.ok)throw new Error(d.error||\"Détourage indisponible.\");\n  if(d.cutout){preview.src=d.cutout;preview.hidden=false;download.href=d.cutout;download.download=\"valex-detourage.png\";download.hidden=false;showMessage(\"va-photo-info\",d.note||\"Fond retiré. Le PNG est prêt.\",false);}\n  else showMessage(\"va-photo-info\",d.cutout_error||\"L’analyse est disponible, mais le détourage n’a pas abouti.\",true);\n }catch(e){showMessage(\"va-photo-info\",e.message,true);}finally{cut.disabled=false;}});\n}\nfunction integrateAccountRows(){\n const p=hashPath();if(![\"compte\",\"account\",\"profile\"].includes(p))return;\n const r=root();if(!r)return;\n const old=r.querySelector(\"#va-account-shortcuts\");if(old)old.remove();\n if(r.querySelector(\"[data-va-integrated-account]\"))return;\n const norm=s=>String(s||\"\").toLowerCase().replace(/\\s+/g,\" \").trim();\n const rowFor=label=>{\n  const needle=norm(label);\n  const controls=[...r.querySelectorAll(\"a,button,[role=button]\")].filter(e=>norm(e.textContent).includes(needle));\n  controls.sort((x,y)=>String(x.textContent||\"\").length-String(y.textContent||\"\").length);\n  if(controls.length)return controls[0];\n  const leaves=[...r.querySelectorAll(\"*\")].filter(e=>!e.children.length&&norm(e.textContent).includes(needle));\n  return leaves[0]||null;\n };\n const baseRows=[\"FAQ\",\"Conditions et règles\",\"Confidentialité\",\"Se déconnecter\"].map(rowFor);\n if(baseRows.some(x=>!x))return;\n let group=baseRows[0].parentElement;\n while(group&&group!==r&&!baseRows.every(x=>group.contains(x)))group=group.parentElement;\n if(!group||group===r)return;\n let before=baseRows[0];while(before.parentElement&&before.parentElement!==group)before=before.parentElement;\n if(before.parentElement!==group)return;\n const settingsIcon='<svg width=\"20\" height=\"20\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-2.6V20a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1A1.7 1.7 0 0 0 8 15a1.7 1.7 0 0 0-1.6-1H6.2v-2.6h.2A1.7 1.7 0 0 0 8 10a1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2H15v.2a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v2.6h-.2a1.7 1.7 0 0 0-1.6 1Z\"/></svg>';\n const chevron=before.querySelector(\":scope>svg:last-child\");\n const link=document.createElement(\"a\");link.href=\"#/va-parametres\";link.dataset.vaIntegratedAccount=\"settings\";\n link.setAttribute(\"aria-label\",\"Paramètres\");link.className=before.className||\"\";\n link.innerHTML=settingsIcon+\"<span>Paramètres</span>\"+(chevron?chevron.outerHTML:\"\");\n group.insertBefore(link,before);\n}\nasync function render(){\n let p=hashPath();\n const aliases={\"va-creer-boutique\":\"devenir-vendeur\",\"suivre-mes-commandes\":\"va-commandes\",\"suivre-commandes\":\"va-commandes\",\"mes-commandes\":\"va-commandes\",\"orders\":\"va-commandes\",\"tracking\":\"va-commandes\",\"pro\":\"va-pro-acheteur\",\"pro-acheteur\":\"va-pro-acheteur\",\"pro-achats\":\"va-pro-acheteur\",\"plan-acheteur\":\"va-pro-acheteur\",\"pro-vendeur\":\"va-pro-vendeur\",\"pro-boutique\":\"va-pro-vendeur\",\"plan-vendeur\":\"va-pro-vendeur\"};\n if(aliases[p]){location.replace(\"#/\"+aliases[p]);return;}\n const r=root();if(!r)return;addStyles();\n const custom=[\"va-parametres\",\"va-pro-acheteur\",\"va-pro-vendeur\",\"va-commandes\",\"va-ia\",\"va-studio-photo\",\"va-pro-admin\"];\n if(custom.includes(p)){\n  if(r.dataset.vaRoute===p&&r.querySelector(\"[data-va-page]\"))return;\n  r.dataset.vaRoute=p;\n  try{\n   if(p===\"va-parametres\")await renderSettings();\n   else if(p===\"va-pro-acheteur\")await renderPro(\"buyer\");\n   else if(p===\"va-pro-vendeur\")await renderPro(\"seller\");\n   else if(p===\"va-commandes\")await renderOrders();\n   else if(p===\"va-ia\")await renderAi();\n   else if(p===\"va-studio-photo\")await renderPhotoStudio();\n   else if(p===\"va-pro-admin\")await renderProAdmin();\n  }catch(e){r.innerHTML=shell(\"Une erreur est survenue\",\"\",'<div class=\"va-notice va-error\">'+esc(e.message)+'</div>');}\n }else{integrateAccountRows();}\n}\nlet scheduled=false;\nfunction schedule(){if(scheduled)return;scheduled=true;setTimeout(()=>{scheduled=false;render();},260);}\nwindow.addEventListener(\"hashchange\",schedule);\nwindow.addEventListener(\"load\",schedule,{once:true});\nif(document.readyState===\"loading\")document.addEventListener(\"DOMContentLoaded\",schedule,{once:true});else schedule();\nif(window.MutationObserver&&document.body){\n let queued=false;\n new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;const p=hashPath();if([\"compte\",\"account\",\"profile\"].includes(p))integrateAccountRows();if(p.startsWith(\"va-\")&&(!root()?.querySelector(\"[data-va-page]\")||root()?.dataset.vaRoute!==p))schedule();});}).observe(document.body,{childList:true,subtree:true});\n}\n\ndocument.addEventListener(\"click\",e=>{\n const b=e.target.closest(\"[data-va-action]\");if(b){\n  const a=b.dataset.vaAction;\n  if(a===\"install-help\"){const x=document.getElementById(\"va-install-help\");if(x)x.hidden=!x.hidden;}\n  if(a===\"ai-new\"){aiState.conversationId=null;newAiConversation().catch(err=>showMessage(\"va-ai-msg\",err.message,true));}\n  if(a===\"ai-settings\"){aiState.settings=true;renderAi();}\n  if(a===\"ai-settings-close\"){aiState.settings=false;renderAi();}\n  if(a===\"ai-send\")sendAi();\n  if(a===\"ai-import\")importLegacy().catch(err=>showMessage(\"va-ai-msg\",err.message,true));\n  if(a===\"ai-audit-site\")runSiteAudit();\n }\n const c=e.target.closest(\"[data-va-conversation]\");if(c){aiState.conversationId=c.dataset.vaConversation;aiState.fresh=false;aiState.settings=false;renderAi();}\n const a=e.target.closest(\"[data-va-archive]\");if(a)archiveAi(a.dataset.vaArchive).catch(err=>showMessage(\"va-ai-msg\",err.message,true));\n const del=e.target.closest(\"[data-va-delete-conversation]\");if(del)deleteAi(del.dataset.vaDeleteConversation).catch(err=>showMessage(\"va-ai-msg\",err.message,true));\n const yes=e.target.closest(\"[data-va-approve]\"),no=e.target.closest(\"[data-va-reject]\");\n if(yes||no)rpc(\"admin_decide_pro_plan_request\",{p_request:(yes||no).dataset.vaApprove||(yes||no).dataset.vaReject,p_approve:Boolean(yes),p_note:yes?\"Paiement vérifié par le QG.\":\"Paiement non confirmé.\"}).then(renderProAdmin).catch(err=>alert(err.message));\n});\n})();";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isR2PublicImagePath = (p) => {
  const parts = String(p || "").split("/");
  return parts.length === 2 && /^[0-9a-f-]{36}$/i.test(parts[0]) &&
    /^r2-[0-9a-f-]{36}\.(?:jpe?g|png|webp|avif)$/i.test(parts[1]);
};
const img = (bucket, p) => !p ? null : /^https?:/.test(p) ? p :
  isR2PublicImagePath(p) ? (bucket === "profile-avatars" ? "/media/avatars/" : "/media/images/") + String(p).split("/").map(encodeURIComponent).join("/") :
  `${SB}/storage/v1/object/public/${bucket}/${p}`;
// Les prix sont stockes en centimes. L'affichage public est en GDS, la monnaie
// decidee par le proprietaire. Les valeurs stockees ne sont jamais converties.
const gds = (c) => Math.round((c || 0) / 100).toLocaleString("fr-FR") + " GDS";
async function rest(path) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: { apikey: KEY }, cf: { cacheTtl: 300, cacheEverything: true } });
  if (!r.ok) throw new Error("supabase_" + r.status);
  return r.json();
}
// Une lecture en erreur ne doit jamais etre confondue avec une absence de
// resultat : la premiere garde la page client, la seconde rend une vraie 404.
async function restOne(path) {
  try {
    const rows = await rest(path);
    return { ok: true, item: Array.isArray(rows) ? rows[0] : null };
  } catch (_) {
    return { ok: false, item: null };
  }
}
function removeLegacySkeletonCss(html) {
  const marker = "/* squelettes de chargement */";
  let legacyStart = html.indexOf(marker), keepStart = -1;
  if (legacyStart >= 0) {
    const next = html.slice(legacyStart).search(/\.loadslow\s*\{/);
    if (next >= 0) keepStart = legacyStart + next;
  } else {
    const match = /(^|[\r\n])[\t ]*\.sk\s*\{/.exec(html);
    if (match) {
      legacyStart = match.index + match[1].length;
      const next = html.slice(legacyStart).search(/\.loadslow\s*\{/);
      if (next >= 0) keepStart = legacyStart + next;
    }
  }
  if (legacyStart >= 0 && keepStart > legacyStart) html = html.slice(0, legacyStart) + html.slice(keepStart);
  let animationAt = html.indexOf("@keyframes shimmer");
  while (animationAt >= 0) {
    const open = html.indexOf("{", animationAt);
    if (open < 0) break;
    let depth = 0, end = -1;
    for (let i = open; i < html.length; i++) {
      if (html[i] === "{") depth++;
      else if (html[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    if (end < 0) break;
    let after = end + 1;
    while (after < html.length) { const c = html.charCodeAt(after); if (c === 32 || c === 9 || c === 10 || c === 13) after++; else break; }
    html = html.slice(0, animationAt) + html.slice(after);
    animationAt = html.indexOf("@keyframes shimmer", animationAt);
  }
  return html;
}
async function stripLegacySkeletonStyles(res) {
  const html = removeLegacySkeletonCss(await res.text());
  const headers = new Headers(res.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  return new Response(html, { status: res.status, statusText: res.statusText, headers });
}

async function secure(res) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(SEC)) h.set(k, v);
  h.delete("content-encoding");
  h.delete("content-length");
  const contentType = h.get("content-type") || "";
  if (/^text\/html\b/i.test(contentType)) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const nonce = btoa(String.fromCharCode(...bytes));
    const csp = h.get("content-security-policy") || "";
    if (!/script-src[^;]*'nonce-/i.test(csp)) {
      h.set("content-security-policy", csp.replace(/script-src([^;]*)/i, (match, rules) => "script-src" + rules + " 'nonce-" + nonce + "'"));
    }
    // A nonce must not be reused from a cached HTML response.
    h.set("cache-control", "no-store");
    let html = await res.text();
    html = removeLegacySkeletonCss(html);
    const response = new Response(html, { status: res.status, statusText: res.statusText, headers: h });
    let rewriter = new HTMLRewriter().on("script", {
      element(e) {
        const type = (e.getAttribute("type") || "").trim().toLowerCase();
        if (e.hasAttribute("src")) return;
        if (type === "application/ld+json" || type === "application/json") return;
        e.setAttribute("nonce", nonce);
      }
    });
    // Injecte Chat v2 uniquement dans le shell SPA, sans modifier les pages publiques.
    if (/\bid\s*=\s*["']view["']/i.test(html)) {
      rewriter = rewriter
        .on("head", {
          element(e) {
            e.append('<link rel="stylesheet" href="/chat-v2.css?v=20261215-1">', { html: true });
          }
        })
        .on("body", {
          element(e) {
            e.append('<script type="module" src="/chat-v2.js?v=20261215-1"></script>', { html: true });
          }
        });
    }
    return rewriter.transform(response);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

const checkoutHandler="      $('#placeIt').onclick=async ()=>{\n        keep();\n        if(!ONLINE_PAY)return toast('Le paiement sécurisé VAlex est temporairement indisponible.');\n        if(ids.some(id=>!st[id].pickup)&&!addr)return toast('Ajoutez une adresse de livraison.');\n        const method=st[ids[0]].pay;\n        if(method!=='moncash')return toast('NatCash est indisponible pour le moment. Choisissez MonCash.');\n        if(ids.some(id=>st[id].pay!==method))return toast('Choisissez le même moyen de paiement pour toutes les boutiques.');\n        for(const id of ids){\n          const state=st[id];\n          if(state.relay&&state.pickup)return toast(groups[id].shop.name+' : choisissez soit le relais, soit le retrait.');\n          if(state.relay&&!relayChoices(groups[id].shop.department,((adds||[]).find(a=>a.id===addr)||{}).department).some(r=>r.id===state.relay))\n            return toast(groups[id].shop.name+' : relais invalide. Actualisez le choix.');\n        }\n        const payload=ids.map(id=>{\n          const state=st[id], group=groups[id];\n          return {shop_id:id,items:group.items.map(v=>({variant_id:v.id,qty:qty(v)})),pickup:Boolean(state.pickup),relay_id:state.relay||null,note:state.note||null};\n        });\n        const signature=JSON.stringify({method:method,address:addr||null,orders:payload});\n        let idempotency=sessionStorage.getItem('valex_checkout_idempotency');\n        if(!idempotency||sessionStorage.getItem('valex_checkout_signature')!==signature){\n          idempotency=window.crypto&&typeof window.crypto.randomUUID==='function'\n            ?window.crypto.randomUUID()\n            :'valex-'+Date.now()+'-'+Math.random().toString(36).slice(2);\n          sessionStorage.setItem('valex_checkout_idempotency',idempotency);\n          sessionStorage.setItem('valex_checkout_signature',signature);\n        }\n        busy('#placeIt',true,'Création sécurisée…');\n        const {data:result,error}=await sb.rpc('checkout_place_order_group',{\n          p_orders:payload,p_address:ids.some(id=>!st[id].pickup)?addr:null,p_method:method,p_idempotency_key:idempotency\n        });\n        if(error||!result||!result.checkout_group_id){\n          busy('#placeIt',false);\n          return fail(error||new Error('Réponse de checkout invalide.'),'Paiement VAlex');\n        }\n        const done=(Array.isArray(result.orders)?result.orders:[]).map(row=>{\n          const id=row.shop_id, group=groups[id], state=st[id];\n          if(!group||!state||!row.order_id)return null;\n          return {id:row.order_id,number:row.order_number,shop:group.shop,\n            items:group.items.map(v=>v.products.title+(v.size?' ('+v.size+')':'')+(v.color?' · '+v.color:'')+' × '+qty(v)),\n            pay:method,pickup:state.pickup,total:Number(row.total_cents)||0};\n        }).filter(Boolean);\n        if(!done.length){busy('#placeIt',false);return fail(new Error('Le checkout n’a retourné aucune commande.'),'Paiement VAlex');}\n        const info={orders:done,addr:(adds||[]).find(x=>x.id===addr)||null,checkoutGroupId:result.checkout_group_id,\n          method:method,amountCents:Number(result.amount_cents)||0,status:result.status,createdAt:new Date().toISOString()};\n        sessionStorage.setItem('valex_done',JSON.stringify(info));\n        S.cart=S.cart.filter(line=>!ids.some(id=>groups[id].items.some(v=>v.id===line.variantId)));\n        saveCart();paintTabbar();\n        const opened=await startKobaraCheckout(info);\n        busy('#placeIt',false);\n        if(!opened){toast('Le groupe de commandes est enregistré, mais le paiement n’a pas démarré. Ne repassez pas la commande.');go('#/merci');}\n      };";
const paymentBlock="/* ---------- 2. Paiement centralisé VAlex / Kobara ---------- */\nasync function refreshOnlinePay(){\n  try{\n    const {data,error}=await sb.from('app_settings').select('value').eq('key','online_pay').maybeSingle();\n    ONLINE_PAY=!error&&data&&data.value==='on';\n  }catch(_){ONLINE_PAY=false;}\n  return ONLINE_PAY;\n}\nfunction checkoutSessionInfo(){try{return JSON.parse(sessionStorage.getItem('valex_done')||'null');}catch(_){return null;}}\nasync function startKobaraCheckout(info){\n  if(!info||!info.checkoutGroupId||!info.method){toast('Référence de paiement introuvable.');return false;}\n  if(info.method!=='moncash'){toast('NatCash est indisponible pour le moment. Choisissez MonCash.');return false;}\n  if(!await refreshOnlinePay()){toast('Le paiement centralisé VAlex est désactivé pour le moment.');return false;}\n  try{\n    const base=location.origin+'/';\n    const returnUrl=base+'#/merci?checkout='+encodeURIComponent(info.checkoutGroupId);\n    const cancelUrl=base+'#/merci?checkout='+encodeURIComponent(info.checkoutGroupId)+'&cancel=1';\n    const {data,error}=await sb.functions.invoke('valex-kobara',{body:{\n      action:'create',checkout_group_id:info.checkoutGroupId,method:info.method,success_url:returnUrl,cancel_url:cancelUrl\n    }});\n    if(error){\n      let message='Le service de paiement ne peut pas ouvrir la session actuellement.';\n      try{const body=await error.context.json();if(body&&body.error)message=body.error;}catch(_){}\n      toast(message);return false;\n    }\n    const url=String(data&&data.checkout_url||'');let parsed;\n    try{parsed=new URL(url);}catch(_){toast('Adresse de paiement VAlex invalide.');return false;}\n    if(parsed.protocol!=='https:'||parsed.hostname!=='pay.kobara.app'){toast('Adresse de paiement VAlex non autorisée.');return false;}\n    location.assign(url);return true;\n  }catch(_){toast('Impossible de contacter le service de paiement. La commande reste enregistrée sans être payée.');return false;}\n}\nasync function fetchKobaraStatus(groupId){\n  const {data,error}=await sb.functions.invoke('valex-kobara',{body:{action:'status',checkout_group_id:groupId}});\n  if(error)throw error;\n  if(!data||typeof data.status!=='string')throw new Error('Statut de paiement invalide.');\n  return data;\n}\nasync function renderKobaraStatus(info){\n  const host=$('#view');if(!host||!info||!info.checkoutGroupId)return;\n  let card=$('#kobaraStatus');if(card)card.remove();\n  card=document.createElement('div');card.id='kobaraStatus';card.className='card enter';card.style.marginTop='14px';\n  card.innerHTML='<div class=\"card__h\"><h3>Paiement sécurisé VAlex</h3><span class=\"badge badge--soon\" style=\"margin-left:auto\">En vérification</span></div>'+\n    '<div class=\"card__b\"><p data-kobara-message class=\"t-small\">Vérification du paiement…</p>'+\n    '<div class=\"btn-row\" style=\"margin-top:12px\"><button class=\"btn btn--sm\" data-kobara-refresh>Actualiser le statut</button><button class=\"btn btn--pri btn--sm\" data-kobara-retry>Reprendre le paiement</button></div></div>';\n  host.prepend(card);\n  const message=card.querySelector('[data-kobara-message]'),refresh=card.querySelector('[data-kobara-refresh]'),retry=card.querySelector('[data-kobara-retry]');\n  const check=async()=>{\n    refresh.disabled=true;message.textContent='Vérification auprès du service de paiement…';\n    try{\n      const state=await fetchKobaraStatus(info.checkoutGroupId);\n      if(state.paid||state.status==='paid'){\n        message.textContent='Paiement confirmé. Le vendeur peut maintenant préparer la commande.';\n        card.querySelector('.badge').textContent='Payé';card.querySelector('.badge').className='badge badge--live';retry.hidden=true;\n        sessionStorage.removeItem('valex_checkout_idempotency');sessionStorage.removeItem('valex_checkout_signature');\n      }else{\n        const terminal=['failed','expired','refunded','review'].includes(state.status);\n        message.textContent=terminal?'Le paiement est '+state.status+'. Ne recréez pas cette commande ; contactez l’assistance si nécessaire.':\n          'Paiement non confirmé pour le moment. Ne repassez pas la commande : utilisez « Reprendre le paiement » si nécessaire.';\n        retry.hidden=terminal;\n      }\n    }catch(_){message.textContent='Le statut ne peut pas être vérifié maintenant. Ne repassez pas la commande.';}\n    finally{refresh.disabled=false;}\n  };\n  refresh.onclick=check;\n  retry.onclick=async()=>{retry.disabled=true;await startKobaraCheckout(info);retry.disabled=false;};\n  await check();\n}\n(function(){\n  const oldOrderDetail=V.orderDetail;\n  V.orderDetail=async function(id){\n    await oldOrderDetail.call(this,id);\n    const orderId=String(id||'').split('?')[0];if(!orderId||!S.user)return;\n    try{\n      const {data:link}=await sb.from('checkout_group_orders').select('checkout_group_id').eq('order_id',orderId).maybeSingle();\n      if(!link||!link.checkout_group_id)return;\n      const info=checkoutSessionInfo()||{};info.checkoutGroupId=link.checkout_group_id;\n      const {data:group}=await sb.from('checkout_groups').select('id,method,amount_cents,status').eq('id',link.checkout_group_id).maybeSingle();\n      if(group){\n        info.method=group.method;info.amountCents=Number(group.amount_cents)||info.amountCents||0;info.status=group.status;\n        sessionStorage.setItem('valex_done',JSON.stringify(info));await renderKobaraStatus(info);\n      }\n    }catch(_){}\n  };\n  const oldThanks=V.thanks;\n  V.thanks=function(){\n    const result=oldThanks.apply(this,arguments),info=checkoutSessionInfo();\n    if(info&&info.checkoutGroupId)setTimeout(()=>renderKobaraStatus(info),0);\n    return result;\n  };\n})();\n";
function cleanLegacySkeletonAppSource(source) {
  const productLoader = "this.set('<div class=\"sk\" style=\"aspect-ratio:1;border-radius:12px\"></div><div class=\"sk sk-line\" style=\"width:70%;margin-top:14px;height:22px\"></div><div class=\"sk sk-line\" style=\"width:40%\"></div>');";
  const productCount = source.split(productLoader).length - 1;
  if (productCount !== 3) throw new Error("legacy-product-loader-count:" + productCount);
  source = source.split(productLoader).join("this.set(vaLoadingMarker());");
  const videoLoader = "'<div class=\"sk\" style=\"height:200px;width:128px;flex:0 0 auto\"></div>'.repeat(3)";
  const videoCount = source.split(videoLoader).length - 1;
  if (videoCount !== 1) throw new Error("legacy-video-loader-count:" + videoCount);
  source = source.split(videoLoader).join("'<div class=\"video-loading\" role=\"status\" aria-label=\"Chargement\"><span class=\"spin\"></span></div>'.repeat(3)");
  const oldSkeletonFunction = [
    "function skeleton(n){",
    "  return '<div class=\"pgrid\">'+Array(n||6).fill(0).map(()=>",
    "    '<div><div class=\"sk sk-card\"></div><div class=\"sk sk-line\" style=\"width:80%\"></div><div class=\"sk sk-line\" style=\"width:45%\"></div></div>').join('')+'</div>';",
    "}"
  ].join("\n");
  const functionCount = source.split(oldSkeletonFunction).length - 1;
  if (functionCount !== 1) throw new Error("legacy-skeleton-function-count:" + functionCount);
  const newSkeletonFunction = [
    "function vaLoadingMarker(){",
    "  if(window.__vaSkeletonKit&&typeof window.__vaSkeletonKit.show==='function')",
    "    window.__vaSkeletonKit.show(location.hash||'#/');",
    "  return '<div data-va-content-loading=\"1\" hidden></div>';",
    "}"
  ].join("\n");
  source = source.replace(oldSkeletonFunction, newSkeletonFunction);
  const skeletonCalls = (source.match(/\bskeleton\(/g) || []).length;
  if (skeletonCalls < 1) throw new Error("legacy-skeleton-calls-not-found");
  source = source.replace(/\bskeleton\(/g, "vaLoadingMarker(");
  let legacyPlaceholderCount = 0;
  source = source.replace(/<div class="sk[^"]*"[^>]*><\/div>/g, function () {
    legacyPlaceholderCount++;
    return '<span class="spin" role="status" aria-label="Chargement" style="display:inline-block"></span>';
  });
  if (legacyPlaceholderCount < 4 || /class="sk(?:\s|")/.test(source)) {
    throw new Error("legacy-inline-skeleton-remains:" + legacyPlaceholderCount);
  }
  return source;
}
function patchMainInlineScript(source){
  if(!source.includes('async checkout()')||!source.includes('let ONLINE_PAY=false'))return source;
  source = cleanLegacySkeletonAppSource(source);
  const iconData='data:image/png;base64,';
  const iconAt=source.indexOf(iconData);
  if(iconAt>=0){const quote=String.fromCharCode(34);const q1=source.lastIndexOf(quote,iconAt);const q2=source.indexOf(quote,iconAt);if(q1>=0&&q2>=0)source=source.slice(0,q1+1)+source.slice(q2);}
  const edits=[];
  const add=(start,end,value,label)=>{if(start<0||end<start)throw new Error('bad-edit:'+label);edits.push({start,end,value,label});};
  const once=(oldValue,newValue,label,from=0,to=source.length)=>{
   const i=source.indexOf(oldValue,from);if(i<0||i+oldValue.length>to)throw new Error('missing:'+label);
   const another=source.indexOf(oldValue,i+oldValue.length);if(another>=0&&another+oldValue.length<=to)throw new Error('ambiguous:'+label);
   add(i,i+oldValue.length,newValue,label);
  };
  const all=(oldValue,newValue,label)=>{
   let count=0,scan=0,i;while((i=source.indexOf(oldValue,scan))>=0){add(i,i+oldValue.length,newValue,label+'-'+(++count));scan=i+oldValue.length;}
   if(!count)throw new Error('missing:'+label);
  };
  const between=(startValue,endValue,newValue,label)=>{
   const i=source.indexOf(startValue);if(i<0)throw new Error('missing-start:'+label);
   const j=source.indexOf(endValue,i+startValue.length);if(j<0)throw new Error('missing-end:'+label);add(i,j,newValue,label);
  };
  if(source.includes("const BETA=true;")) once("const BETA=true;","const BETA=false;","disable-beta-banner");
  else if(!source.includes("const BETA=false;")) throw new Error("missing:disable-beta-banner");
  once("const PAY_LABEL={cash:'Espèces à la livraison',moncash:'MonCash',natcash:'NatCash',online:'Paiement centralisé VAlex'};","const PAY_LABEL={cash:'Espèces à la livraison',moncash:'MonCash',natcash:'NatCash',online:'Paiement centralisé VAlex'};","labels");
  all("async product(id){\n    topbar('back',{title:'Produit'});","async product(id){\n    await refreshOnlinePay();\n    topbar('back',{title:'Produit'});","refresh-product");
  all("const pays=[]; if(pay){ if(pay.cash_on_delivery)pays.push('Espèces à la livraison'); if(pay.moncash)pays.push('MonCash'); if(pay.bank_transfer)pays.push('Virement'); }","const pays=ONLINE_PAY?['MonCash via VAlex']:['Paiement sécurisé VAlex temporairement indisponible'];","product-payment");
  all("const images=(p.product_images||[]).sort((a,b)=>(b.is_primary-a.is_primary)||(a.position-b.position));\n    const prof=profOf(cat);\n    let sel=variants.find(v=>v.stock>0)||variants[0]||null;","const allProductImages=(p.product_images||[]).sort((a,b)=>(b.is_primary-a.is_primary)||(a.position-b.position));\n    let images=allProductImages;\n    const prof=profOf(cat);\n    let sel=variants.find(v=>v.stock>0)||variants[0]||null;\n    const syncVariantImages=()=>{\n      if(!sel){images=allProductImages;return;}\n      const exact=allProductImages.filter(im=>im.variant_id===sel.id);\n      const byColor=allProductImages.filter(im=>!im.variant_id&&sel.color&&im.color===sel.color);\n      const shared=allProductImages.filter(im=>!im.variant_id&&!im.color);\n      const chosen=exact.length?exact.concat(shared):byColor.length?byColor.concat(shared):shared.length?shared:allProductImages;\n      const seen=new Set();\n      images=chosen.filter(im=>{if(seen.has(im.id))return false;seen.add(im.id);return true;});\n    };\n    syncVariantImages();","variant-image-setup");
  all("if(nv){sel=nv;render();}","if(nv){sel=nv;syncVariantImages();render();}","variant-image-events");
  once("async checkout(){\n    topbar('back',{title:'Commander'});","async checkout(){\n    await refreshOnlinePay();\n    topbar('back',{title:'Commander'});","refresh-checkout");
  once("const methods=[]; if(!noCod.length)methods.push('cash'); else { if(p.moncash&&p.moncash_number)methods.push('moncash'); if(p.natcash&&p.natcash_number)methods.push('natcash'); }\n      if(typeof ONLINE_PAY!=='undefined'&&ONLINE_PAY)methods.push('online');","const methods=ONLINE_PAY?['moncash']:[];","central-methods");
  once("const M=s.relay?['moncash','natcash'].filter(m=>s.p[m]&&s.p[m+'_number']).concat(s.methods.includes('online')?['online']:[]):s.methods;","const M=s.methods;","relay-methods");
  const di=source.indexOf("(m==='cash'?"),dj=di<0?-1:source.indexOf(")+'</span></span></label>').join('')+'</div>'",di);
  if(di<0||dj<0)throw new Error('missing:payment-description');add(di,dj+1,"'Paiement sécurisé centralisé par VAlex. Le serveur confirme le paiement avant la préparation.'","central-description");
  const fs=source.indexOf(":'<p class=\"t-small\" style=\"color:var(--red)\">Ce vendeur"),fe=fs<0?-1:source.indexOf("</p>')+",fs);
  if(fs<0||fe<0)throw new Error('missing:no-payment-text');add(fs,fe+7,":'<p class=\"t-small\" style=\"color:var(--red)\">Le paiement centralisé VAlex est temporairement indisponible.</p>')+","offline-copy");
  between("          (s.noCod.length?","          '<div class=\"field\" style=\"margin:12px 0 0\"><label for=\"note_","          (!ONLINE_PAY?'<p class=\"t-small\" style=\"margin-top:8px;color:var(--red)\">Le paiement centralisé VAlex est indisponible. Aucune commande ne sera créée.</p>':'')+\n          ","remove-direct-pay");
  once("'<button class=\"btn btn--mango btn--wide btn--lg\" id=\"placeIt\" style=\"margin-top:14px\">Confirmer '","'<button class=\"btn btn--mango btn--wide btn--lg\" id=\"placeIt\"'+(!ONLINE_PAY?' disabled':'')+' style=\"margin-top:14px\">Confirmer '","disable-button");
  once("ids.forEach(id=>$$('input[name=pay_'+id+']').forEach(r=>r.onchange=()=>{keep();st[id].pay=r.value;paint();}));","ids.forEach(id=>$$('input[name=pay_'+id+']').forEach(r=>r.onchange=()=>{keep();ids.forEach(k=>st[k].pay=r.value);paint();}));","shared-method");
  once("(ids.length>1?ids.length+' commandes séparées : chaque vendeur prépare, livre et encaisse la sienne.':'Vérifiez avant de confirmer.')","(ids.length>1?'Un paiement unique couvrira '+ids.length+' boutiques ; chaque vendeur préparera sa commande après confirmation.':'Paiement sécurisé unique via VAlex.')","header-copy");
  once("'<h2 class=\"t-h1\">Commande envoyée</h2><p class=\"t-sub\" style=\"margin-top:8px\">Prévenez le vendeur sur WhatsApp : il voit aussi votre commande dans son espace.</p></div></div>'+","'<h2 class=\"t-h1\">Commandes créées</h2><p class=\"t-sub\" style=\"margin-top:8px\">Un paiement sécurisé unique via VAlex couvre les boutiques sélectionnées. Les vendeurs recevront leurs commandes après confirmation du paiement.</p></div></div>'+","thanks-copy");
  const oldOrderText="'<p class=\"t-small\">'+PAY_LABEL[o.payment_method]+(o.payment_ref?' · transaction '+esc(o.payment_ref):'')+' · '+({unpaid:'à payer',declared:'paiement déclaré, en vérification',received:'paiement reçu par le vendeur'})[o.payment_status]+'</p></div></div>'+";
  const newOrderText="'<p class=\"t-small\">'+PAY_LABEL[o.payment_method]+(o.payment_method==='online'?' · paiement centralisé VAlex':'')+' · '+({unpaid:'à payer',declared:'paiement déclaré, en vérification',received:'paiement reçu par le vendeur',paid:'payée via VAlex'})[o.payment_status]+'</p></div></div>'+";
  once(oldOrderText,newOrderText,"order-paid-status");
  once("const num=s.pay==='moncash'?s.p.moncash_number:s.pay==='natcash'?s.p.natcash_number:'';","// Les numéros personnels des vendeurs ne sont plus utilisés par le checkout centralisé.","remove-unused-seller-number");
  once("'<h3>Comment payer ?</h3><p>En espèces à la livraison, ou par MonCash ou NatCash directement au vendeur si celui-ci l\\'accepte. Indiquez alors le numéro de transaction.</p>'+",
       "'<h3>Comment payer ?</h3><p>Le checkout centralisé VAlex propose les moyens de paiement disponibles lorsque le service est activé. Le vendeur ne reçoit la commande à préparer qu\\'après confirmation du paiement. Ne faites pas de transfert au numéro personnel d\\'un vendeur.</p>'+","faq-payment-copy");
  once("'<h3>Commandes et paiement</h3><p>Une commande est un engagement envers le vendeur. Le paiement se fait directement au vendeur : en espèces à la livraison, ou par MonCash ou NatCash vers le numéro du vendeur. VAlex ne détient pas l\\'argent. L\\'acheteur peut annuler tant que le vendeur n\\'a pas accepté. La livraison est confirmée par le code de réception que seul l\\'acheteur possède.</p>'+",
       "'<h3>Commandes et paiement</h3><p>Le paiement du panier est centralisé par VAlex lorsque le service est disponible. La confirmation du paiement précède la préparation par les vendeurs. Les transferts directs au numéro personnel d\\'un vendeur et le paiement en espèces à la livraison ne font pas partie du checkout actuel. La livraison est confirmée par le code de réception que seul l\\'acheteur possède.</p>'+","terms-payment-copy");
  once("'<h3>Litiges</h3><p>En cas de problème, utilisez le bouton « Signaler » ou « Problème » sur la commande. VAlex examine les signalements et peut suspendre un vendeur, sans pouvoir garantir un remboursement, puisque l\\'argent est versé directement au vendeur.</p>'],",
       "'<h3>Litiges</h3><p>En cas de problème, utilisez le bouton « Signaler » ou « Problème » sur la commande. VAlex examine les signalements, peut suspendre un vendeur et traite les demandes de remboursement selon le statut du paiement, les preuves et les règles applicables.</p>'],","terms-dispute-copy");
  once("'<h3>5 bis. Mode de paiement de chaque article</h3><p>À la publication, vous choisissez une seule option : à la livraison, ou avant la livraison avec votre numéro MonCash ou NatCash. Si vous choisissez « avant la livraison », vous êtes seul responsable de l\\'argent reçu et de la livraison : en cas d\\'article non livré, VAlex peut sanctionner la boutique jusqu\\'au bannissement.</p>'+",
       "'<h3>5 bis. Mode de paiement</h3><p>Le paiement centralisé VAlex est actuellement indisponible. Aucune commande client ne peut être créée ou payée dans ce parcours tant que le service n’est pas réactivé et confirmé. Aucun transfert direct au numéro personnel du vendeur n’est accepté. Une commande en ligne n\\'est visible et payable à préparer par le vendeur qu\\'après confirmation du paiement centralisé.</p>'+","terms-seller-payment-copy");
  const hs="      $('#placeIt').onclick=async ()=>{",tail="\n      };\n    };\n    paint();\n  },\n\n  thanks(){",hi=source.indexOf(hs),ti=hi<0?-1:source.indexOf(tail,hi);
  if(hi<0||ti<0)throw new Error('missing:checkout-handler');add(hi,ti+"\n      };".length,checkoutHandler,'group-handler');
  const q1=source.indexOf('/* ---------- 2. Paiement en ligne MonCash ---------- */'),q2=q1<0?-1:source.indexOf('/* ---------- 3. Image pour le statut WhatsApp ---------- */',q1);
  if(q1<0||q2<0)throw new Error('missing:legacy-payment-block');add(q1,q2,paymentBlock,'kobara-block');
  once("      '<div class=\"search enter\" style=\"margin-top:14px;animation-delay:.1s\">'+ico('search',2)+\n","      '<a class=\"home-ad\" id=\"homeAd\" href=\"#\" hidden aria-label=\"Découvrir\"><img id=\"homeAdImg\" alt=\"\" decoding=\"async\"></a>'+\n      '<div class=\"search enter\" style=\"margin-top:14px;animation-delay:.1s\">'+ico('search',2)+\n","home-ad-slot");
  once("      '<div class=\"sechead\"><h2>Derniers articles</h2><a class=\"more\" href=\"#/explorer\">Tout voir</a></div>'+\n","      '<a class=\"home-ad-link\" href=\"#/publicite\">Découvrir les options publicitaires</a>'+\n      '<div class=\"sechead\"><h2>Derniers articles</h2><a class=\"more\" href=\"#/explorer\">Tout voir</a></div>'+\n","home-ad-entry");
  once("    const q=$('#q'); q.addEventListener('keydown',e=>{if(e.key==='Enter'&&q.value.trim())go('#/recherche/'+encodeURIComponent(q.value.trim()));});\n    const list=await fetchCatalog({limit:12});","    const q=$('#q'); q.addEventListener('keydown',e=>{if(e.key==='Enter'&&q.value.trim())go('#/recherche/'+encodeURIComponent(q.value.trim()));});\n    const homeAd=$('#homeAd');\n    if(homeAd){\n      sb.rpc('ad_home').then(({data,error})=>{\n        if(error||!Array.isArray(data))return;\n        const ad=data.find(row=>row&&row.kind==='paid'&&Number(row.slot_no)>=3&&Number(row.slot_no)<=10&&row.image_path);if(!ad)return;\n        const src=prodImg(ad.image_path);if(!src)return;\n        const image=document.createElement('img');image.alt='';image.decoding='async';image.fetchPriority='high';\n        image.addEventListener('load',()=>{homeAd.hidden=false;},{once:true});\n        image.addEventListener('error',()=>homeAd.remove(),{once:true});\n        image.src=src;homeAd.replaceChildren(image);\n        const target=String(ad.target_url||'').trim();\n        if(target){try{const u=new URL(target,location.origin);if(u.origin===location.origin)homeAd.href=u.href;else homeAd.removeAttribute('href');}catch(_){homeAd.removeAttribute('href');}}\n        else homeAd.removeAttribute('href');\n      }).catch(()=>{});\n    }\n    const list=await fetchCatalog({limit:12});","home-ad-loader");
  once("const vendor=VENDOR.includes(seg);","const vendor=VENDOR.includes(seg) && (seg!=='publicite'||Boolean(S.user&&S.shop));","public-ad-route");
  once("  $('#boot').style.backgroundImage='none'; $('#boot').innerHTML='<div class=\"splash\"><img src=\"'+IMG.icone+'\" alt=\"\"><span class=\"brand\">VAlex<i>.</i></span></div>';","  $('#boot').style.backgroundImage='none'; $('#boot').innerHTML='<div class=\"splash\" aria-label=\"VAlex\"><svg viewBox=\"0 0 64 64\" role=\"img\" aria-label=\"VAlex\"><path d=\"M9 11h12.4L32 42.2 42.6 11H55L37.8 55H26.2z\" fill=\"#3D3D3D\"/><rect x=\"9\" y=\"57\" width=\"46\" height=\"4\" fill=\"#FF6A00\"/></svg></div>';","new-splash-logo");
  once("  const t0=Date.now();\n","","remove-start-timer");
  once("  await new Promise(r=>setTimeout(r,Math.max(0,1100-(Date.now()-t0))));\n","","remove-artificial-delay");
  once("box.scrollTop=box.scrollHeight; window.scrollTo(0,document.body.scrollHeight);","box.scrollTop=box.scrollHeight;","no-page-scroll-chat");
  once("document.addEventListener('focusin',e=>{ if(e.target.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea'))document.body.classList.add('kb'); });\ndocument.addEventListener('focusout',()=>setTimeout(()=>{ const a=document.activeElement; if(!a||!a.matches('input,textarea'))document.body.classList.remove('kb'); },120));","function __vaSyncViewport(){\n  const v=window.visualViewport;\n  const height=v?Math.round(v.height):window.innerHeight;\n  const offset=v?Math.max(0,window.innerHeight-v.height-v.offsetTop):0;\n  document.documentElement.style.setProperty('--va-viewport-height',height+'px');\n  document.documentElement.style.setProperty('--va-keyboard-offset',Math.round(offset)+'px');\n  const active=document.activeElement;\n  const agentFocus=!!(active&&active.id==='agentInput');\n  document.body.classList.toggle('agent-kb',agentFocus&&(offset>80||height<window.innerHeight-80));\n}\ndocument.addEventListener('focusin',e=>{if(e.target.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea'))document.body.classList.add('kb');__vaSyncViewport();});\ndocument.addEventListener('focusout',()=>setTimeout(()=>{const a=document.activeElement;if(!a||!a.matches('input,textarea'))document.body.classList.remove('kb');__vaSyncViewport();},150));\nif(window.visualViewport){window.visualViewport.addEventListener('resize',__vaSyncViewport);window.visualViewport.addEventListener('scroll',__vaSyncViewport);}","keyboard-viewport-fix");
  once("/* --- journal : une visite par session (le reste est écrit par la base elle-même) --- */\n(function(){ try{ if(sessionStorage.getItem('valex_v'))return; sessionStorage.setItem('valex_v','1');\n  let vid=localStorage.getItem('valex_vid'); if(!vid){vid=Math.random().toString(36).slice(2)+Date.now().toString(36); localStorage.setItem('valex_vid',vid);}\n  setTimeout(()=>{ if(sb)sb.rpc('record_activity',{p_kind:'visit',p_ref:location.hash.slice(0,60),p_visitor:vid}).then(()=>{}); },2500);\n}catch(e){} })();", "try{localStorage.removeItem('valex_vid');sessionStorage.removeItem('valex_v');}catch(e){}", "remove-persistent-visitor-tracker-and-clean-old-id");
  once("const MAJ='31 octobre 2026';", "const MAJ='2 décembre 2026';", "update-legal-revision-date");
  all("Boutiques vérifiées", "Boutiques examinées", "rename-unproven-verification-claims");
  if(source.includes("Paiement à la livraison")) all("Paiement à la livraison", "Paiement centralisé VAlex", "remove-unavailable-cod-claims");
  once("La collecte de notes et d\\'avis est fermée. Aucune nouvelle note ne peut être soumise. Les avis historiques restent conservés sans être affichés, et aucun avis ne peut être acheté, échangé ou rédigé par le vendeur.", "Les avis de boutique sont réservés aux acheteurs connectés ayant une commande livrée pour cette boutique. Les avis de produit exigent un achat livré de l’article concerné. Les faux avis, les avis achetés ou échangés et les avis rédigés par le vendeur sont interdits. Un avis signalé peut être examiné et modéré par VAlex.", "verified-purchase-review-policy");
  once("Activité : pages vues et recherches, de façon anonyme, pour mesurer ce qui marche.", "Activité : VAlex ne crée plus d’identifiant visiteur persistant et ne conserve plus d’historique individuel des pages consultées ou des recherches dans son journal d’activité. Les anciennes visites identifiantes ont été anonymisées. Au contrôle du 2 décembre 2026, aucun pixel publicitaire ni outil tiers de mesure d’audience n’était chargé sur les pages publiques.", "privacy-activity-description-v2");
  once("Mots de passe chiffrés, connexion sécurisée (HTTPS), double authentification obligatoire pour l\\'équipe VAlex, accès aux données limité ligne par ligne. Si une fuite de données vous concernant arrivait, nous vous préviendrions.", "Mots de passe gérés par Supabase Auth et non conservés en clair par VAlex. Les accès aux données sont contrôlés par les rôles et les politiques de sécurité de la base. Certaines fonctions d’administration sensibles exigent une authentification renforcée, mais cette exigence ne s’applique pas à tous les comptes ni à toutes les opérations. La protection contre les mots de passe compromis n’est pas encore activée dans la configuration actuelle.", "privacy-password-description-v2");
  once("Le panier, la connexion et quelques réglages sont gardés dans la mémoire du navigateur. Pas de pisteur publicitaire.", "Le panier, la session d’authentification, le thème et certains réglages sont conservés dans le stockage local ou temporaire du navigateur. VAlex ne crée plus d’identifiant visiteur persistant et ne charge actuellement aucun pixel publicitaire ni outil tiers de mesure d’audience. Lorsque vous utilisez l’Assistant IA, votre question et jusqu’à six échanges récents utiles peuvent être transmis à des prestataires spécialisés en intelligence artificielle, en recherche documentaire et en traitement d’images. Les images choisies pour une tâche photo peuvent également être transmises aux services techniques nécessaires à leur analyse et à leur retouche. Si vous activez la sauvegarde de l’historique IA, les messages et réponses sont enregistrés dans votre compte jusqu’à leur suppression ; cette sauvegarde est désactivée par défaut. Archiver une conversation ne la supprime pas ; « Supprimer définitivement » efface la conversation et ses messages liés. Les journaux techniques IA peuvent contenir l’identifiant du compte, la tâche, le fournisseur, le résultat, la durée et un extrait de message d’erreur ; ils ne contiennent pas le texte complet des conversations. Aucun délai automatique de purge de ces journaux techniques n’est actuellement configuré. Les prestataires externes appliquent leurs propres conditions et politiques de conservation.", "privacy-local-storage-description-v2");
  once("La boutique est vérifiée avant d\\'être visible (en général sous 24 h).", "La boutique est examinée avant d\\'être visible (en général sous 24 h).", "seller-verification-wording");
  once("Quand vous avez payé à la livraison ou directement le vendeur, VAlex peut sanctionner un vendeur fautif mais ne peut pas rembourser lui-même. Quand vous aurez payé via VAlex (bientôt), l\\'argent est gardé jusqu\\'à la livraison : un article jamais remis est remboursé par VAlex.", "Les commandes sont réglées via le paiement centralisé VAlex. Le vendeur ne reçoit la commande à préparer qu’après confirmation du paiement. Les demandes de remboursement sont examinées selon le statut du paiement, les preuves et les règles applicables.", "refund-and-payment-availability");
  between("  '<h3>5. Paiement</h3>", "  '<h3>5 bis. Payer pour quelqu\\'un d\\'autre</h3>", "  '<h3>5. Paiement</h3><p>Les commandes sont réglées via le paiement centralisé VAlex, avec MonCash. La commande n’est transmise au vendeur qu’après confirmation du paiement par le serveur. N’effectuez aucun transfert direct au numéro personnel d’un vendeur pour une commande VAlex.</p>'+", "checkout-payment-availability");
  once("\n};\nV.legal=function(kind){", ",\n cookies:['Cookies et stockage local','lock',\n  '<h3>Cookies et traceurs</h3><p>Au contrôle du 2 décembre 2026, aucun pixel publicitaire ni outil tiers de mesure d’audience n’était chargé sur les pages publiques de VAlex. Aucun cookie publicitaire n’est utilisé actuellement. Si un service non essentiel de mesure ou de publicité est ajouté, VAlex devra réexaminer le consentement requis avant de l’activer.</p>'+\n  '<h3>Stockage nécessaire au fonctionnement</h3><p>Le navigateur conserve le panier, la session d’authentification, le thème et certains réglages. Ces données permettent d’assurer les fonctions demandées, de garder votre panier et de mémoriser vos préférences. Les identifiants de suivi visiteur persistants ont été supprimés et les anciennes lignes de visite ont été anonymisées.</p>'+\n  '<h3>Services externes</h3><p>Le site utilise des services externes pour l’authentification lorsque vous choisissez cette méthode, la typographie, la cartographie, la recherche d’adresse et le chargement de composants techniques. Un lien vers une application de messagerie ne la contacte que lorsque vous choisissez de l’ouvrir. Ces services peuvent recevoir les informations techniques nécessaires à la requête, comme l’adresse IP.</p>'+\n  '<h3>Assistant IA et photos</h3><p>Les demandes adressées à l’Assistant IA, les derniers messages utiles transmis pour le contexte et les images choisies pour une tâche IA peuvent être traités par des prestataires spécialisés en intelligence artificielle et en analyse d’images. Cette transmission est nécessaire pour exécuter la fonction que vous déclenchez ; elle ne constitue pas un outil de mesure de votre navigation.</p>'+\n  '<h3>Gérer le stockage</h3><p>Vous pouvez effacer les données locales du site depuis les réglages de votre navigateur. Cela peut vous déconnecter, vider un panier non commandé et réinitialiser vos préférences. Les commandes et données déjà enregistrées sur le serveur ne sont pas supprimées par cette opération. Les conversations IA enregistrées peuvent être supprimées depuis l’Assistant IA.</p>'],\n mentions:['Mentions légales','info',\n  '<p><strong>Informations à compléter par l’exploitant avant l’ouverture au public.</strong> Cette page n’est pas complète tant que les champs ci-dessous ne sont pas renseignés et vérifiés.</p>'+\n  '<h3>Éditeur du site</h3><p>Nom légal / raison sociale : <strong>À COMPLÉTER</strong>.<br>Forme juridique : <strong>À COMPLÉTER</strong>.<br>Adresse du siège / domicile professionnel : <strong>À COMPLÉTER</strong>.<br>NIF / numéro d’immatriculation / patente, selon le statut : <strong>À COMPLÉTER</strong>.<br>Directeur ou responsable de publication : <strong>À COMPLÉTER</strong>.</p>'+\n  '<h3>Contact</h3><p>Adresse email de contact juridique : <strong>À COMPLÉTER</strong>.<br>Téléphone de contact : <strong>À COMPLÉTER</strong>.</p>'+\n  '<h3>Hébergement et services techniques</h3><p>Le site et ses fonctions reposent sur des prestataires spécialisés dans l’hébergement, l’exécution sécurisée, le stockage, l’authentification et la gestion des données. Les services complémentaires sont décrits par catégorie dans la politique de confidentialité.</p>'+\n  '<h3>Activité de la plateforme</h3><p>VAlex est une place de marché qui met en relation des vendeurs indépendants et des acheteurs. Les vendeurs restent responsables des articles, descriptions, stocks et ventes qu’ils proposent, sous réserve des règles de la plateforme et du droit applicable.</p>'+\n  '<h3>Propriété intellectuelle</h3><p>Les marques, logos, éléments graphiques et contenus propres à VAlex ne peuvent être reproduits sans autorisation. Les vendeurs doivent publier uniquement des photos et contenus qu’ils sont autorisés à utiliser.</p>'+\n  '<h3>Important</h3><p>Les mentions légales doivent être complétées avec l’identité juridique réelle de l’exploitant et relues par un professionnel du droit haïtien avant la mise en service commerciale. Aucune identité, adresse ou immatriculation ne peut être déduite du seul nom de domaine.</p>']\n};\nV.legal=function(kind){", "cookies-and-legal-notices-v3");
  once("  closeNav();\n  const R={","  closeNav();\n  if(['va-parametres','va-pro-acheteur','va-pro-vendeur','va-creer-boutique','va-commandes','va-ia','va-studio-photo','va-pro-admin'].includes(seg)){paintTabbar();return;}\n  const R={","delegate-enhancement-routes");
  once("Le contenu de vos conversations : il est stocké pour vous et votre interlocuteur, mais VAlex ne le lit pas.", "Les messages de la messagerie privée sont accessibles aux participants. VAlex peut examiner les échanges que vous choisissez de partager avec le QG pour traiter un litige ou une demande d’assistance. Les demandes adressées à l’Assistant IA sont un traitement distinct : votre question et jusqu’à six échanges récents utiles peuvent être transmis au fournisseur externe nécessaire à la réponse. L’enregistrement de l’historique IA est désactivé par défaut.", "correct-private-message-privacy");
  all("VAlex ne les lit pas.", "VAlex peut examiner les messages que vous choisissez de partager avec le QG en cas de litige ou de demande d’assistance.", "correct-message-inbox-privacy");
  once("Prestataires spécialisés en intelligence artificielle", "VAlex peut s’appuyer sur des prestataires spécialisés en intelligence artificielle, en recherche documentaire et en traitement d’images. Les demandes et les images nécessaires au traitement peuvent leur être transmises conformément à la politique de confidentialité.", "complete-ai-provider-disclosure");
  once("Paiement en ligne</b> (bientôt) : le montant, la référence de commande et votre email sont transmis au prestataire de paiement.", "Paiement en ligne</b> : le paiement centralisé VAlex est actuellement indisponible. Aucune commande client ne peut être payée dans le checkout VAlex tant que ce service n’est pas réactivé et confirmé.", "correct-disabled-checkout-disclosure");
  once("sans vos mots de passe ni vos messages.", "sans enregistrer le texte complet de vos conversations. Les journaux techniques peuvent toutefois contenir la page, le message d’erreur, la pile technique, l’agent utilisateur et un extrait d’erreur ; aucun délai automatique de purge de ces journaux n’est actuellement configuré.", "correct-error-log-retention");
  once("Votre position exacte reste sur votre téléphone ; votre profil privé garde seulement votre ville, votre département et une position arrondie à environ 100 m.", "Lorsque vous autorisez la localisation pour classer les produits, VAlex enregistre également dans votre profil une latitude et une longitude arrondies au millième de degré (environ 100 à 110 m selon la zone), ainsi que votre ville et votre département. Si vous choisissez « Je suis ici » pour une adresse de livraison, des coordonnées GPS plus précises à cinq décimales sont ajoutées au champ d’adresse et peuvent être transmises aux personnes chargées de préparer ou livrer cette commande. Vous pouvez refuser la géolocalisation et choisir votre ville manuellement.", "correct-location-precision-disclosure");
  once("Chaque commande a un code de paiement à 6 chiffres.", "Le paiement par un proche n’est pas disponible tant que le paiement centralisé VAlex reste désactivé.", "disable-third-party-payment");
  once("Vous pouvez l\\'envoyer à un proche, en Haïti ou à l\\'étranger, pour qu\\'il paie à votre place.", "Aucun paiement par un proche ne peut être initié dans VAlex tant que le checkout centralisé reste désactivé.", "disable-proxy-payment-instructions");
  once("Celui qui paie ne reçoit pas l\\'article : seule la personne qui a passé la commande peut le récupérer, avec son propre code de réception.", "Si une fonction de paiement délégué est réintroduite, les règles de remise et de confidentialité seront décrites avant son activation.", "remove-inactive-third-party-payment-claim");
  once("5 bis. Payer pour quelqu", "5 bis. Paiement par un proche (désactivé)", "rename-disabled-payer-section");
  once("VAlex ne retient aucune commission sur vos ventes (0 %), que le client paie à la livraison ou directement sur votre numéro.", "Le paiement centralisé des ventes est actuellement indisponible : aucune commande client ne peut être payée par ce checkout. Les frais et commissions applicables seront affichés avant toute réactivation et avant validation du paiement ; VAlex ne garantit donc pas une commission de 0 % sur les ventes.", "correct-seller-sales-fee-claim");
  once("2 500 GDS/mois pour une boutique, 1 500 GDS/mois pour un acheteur", "vendeur personnel 2 500 GDS/30 jours, vendeur partagé 10 000 GDS/30 jours, acheteur personnel 1 500 GDS/30 jours, acheteur partagé 3 000 GDS/30 jours", "correct-seller-pro-plan-prices");
  once("Pro boutique : 2 500 GDS par mois. Pro achats : 1 500 GDS par mois.", "Acheteur personnel : 1 500 GDS/30 jours. Acheteur partagé : 3 000 GDS/30 jours. Vendeur personnel : 2 500 GDS/30 jours. Vendeur partagé : 10 000 GDS/30 jours.", "correct-pro-terms-prices");
  once("Paiement par MonCash ou NatCash avec numéro de transaction, vérifié par le QG.", "Les numéros officiels de réception Pro ne sont pas configurés dans les paramètres actuels ; aucune demande de paiement Pro ne doit être considérée comme payable tant qu’un numéro officiel n’est pas affiché dans VAlex.", "correct-pro-payment-destination");
  once("Les messages sont privés entre les deux participants.", "Les messages de la messagerie sont accessibles aux participants. Si un participant choisit de partager la conversation avec le QG pour un litige ou une demande d’assistance, l’équipe peut examiner les messages partagés.", "clarify-messaging-in-terms");
  once("Chaque boutique affiche sa propre politique de retour. Sans indication, VAlex recommande un retour possible sous 3 jours pour un article non conforme à sa description, non porté et dans son emballage.", "Chaque boutique doit afficher sa politique de retour avant la commande. En l’absence d’indication, VAlex recommande de contacter le vendeur dans les trois jours suivant la réception pour un article non conforme à sa description, non porté et dans son emballage. Cette recommandation n’est pas une garantie automatique d’acceptation et ne limite pas les droits impératifs qui pourraient s’appliquer.", "clarify-return-recommendation");
  if(source.includes("'<img src=\"'+attr(cover)+'\" alt=\"\" loading=\"lazy\">'")) all("'<img src=\"'+attr(cover)+'\" alt=\"\" loading=\"lazy\">'", "'<img src=\"'+attr(cover)+'\" alt=\"'+attr(p.title||'Image du produit')+'\" loading=\"lazy\">'", "descriptive-product-card-alt");
  if(source.includes("'<img src=\"'+attr(m.src)+'\" alt=\"\">'")) all("'<img src=\"'+attr(m.src)+'\" alt=\"\">'", "'<img src=\"'+attr(m.src)+'\" alt=\"'+attr(p.title||'Image du produit')+'\">'", "descriptive-product-detail-alt");
  edits.sort((x,y)=>x.start-y.start);for(let i=1;i<edits.length;i++)if(edits[i].start<edits[i-1].end)throw new Error('overlap:'+edits[i-1].label+':'+edits[i].label);
  let output='',cursor=0;for(const e of edits){output+=source.slice(cursor,e.start)+e.value;cursor=e.end;}output+=source.slice(cursor);
  if(output.includes("sb.rpc('place_order'")||output.includes('valex-pay'))throw new Error('legacy-path-remains');
  if(output.includes('transferts directs au vendeur'))throw new Error('old-payment-copy-remains');
  return output;
 }
function homepageFeatureScriptHandler() {
  const managed = new Set([
    "/ads.js", "/qg.js", "/finance.js", "/refunds.js", "/moderation.js",
    "/support-staff.js", "/ad-moderation.js", "/disputes.js", "/notification-prefs.js"
  ]);
  return {
    element(e) {
      const src = e.getAttribute("src");
      if (!src) return;
      const path = String(src).replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/, 1)[0] || "/";
      if (managed.has(path)) e.remove();
    }
  };
}

function checkoutScriptHandler(){
  let state=null;
  return {
   element(e){const src=e.getAttribute('src'),type=(e.getAttribute('type')||'').trim().toLowerCase(),ok=!type||type==='module'||type==='text/javascript'||type==='application/javascript';const assetPath=src?new URL(src,'https://valexboutique.store').pathname:'';if(['/ads.js','/qg.js','/finance.js','/refunds.js','/moderation.js','/support-staff.js','/ad-moderation.js','/disputes.js','/notification-prefs.js'].includes(assetPath)){e.remove();state=null;return;}state=(!src&&ok)?{value:''}:null;},
   text(t){if(!state)return;state.value+=t.text;if(t.lastInTextNode){let value=state.value;try{value=patchMainInlineScript(value);}catch(_){}const routeAnchor="'relais':V.relay()";const routeDelegate="'relais':V.relay(),\n    'securite-compte':()=>{},\n    'defis-influenceur':()=>{},\n    'va-parametres':()=>{},\n    'va-pro-acheteur':()=>{},\n    'va-pro-vendeur':()=>{},\n    'va-creer-boutique':()=>{},\n    'va-commandes':()=>{},\n    'va-ia':()=>{},\n    'va-studio-photo':()=>{},\n    'va-pro-admin':()=>{}";if(value.includes(routeAnchor)&&!value.includes("'va-parametres':()=>{}"))value=value.replace(routeAnchor,routeDelegate);t.replace(value,{html:true});state=null;}else t.remove();}
  };
 }
const INFLUENCER_UI_JS="const SB=\"https://amigpgmtbyfobbcjlave.supabase.co\",KEY=\"sb_publishable_OVLKYU3-9c-t_3UwY92UzQ_kxd1Z63Q\",MAIL=SB+\"/functions/v1/valex-influencer-mailer\";\nconst P={\"products.read\":\"Voir les produits\",\"products.create\":\"Créer des produits\",\"products.update\":\"Modifier les produits\",\"products.delete\":\"Supprimer des produits\",\"media.manage\":\"Gérer les photos produits\",\"metrics.views\":\"Voir les statistiques\",\"orders.read\":\"Voir les commandes sans montants\",\"orders.customer_name\":\"Voir le nom du client\",\"shop.content.update\":\"Modifier le contenu public\"};\nconst CSS=\".iv{max-width:920px;margin:auto;padding:14px 0 35px;color:#17263b}.iv-hero{padding:20px;border-radius:18px;background:#132a4a;color:#fff;margin-bottom:14px}.iv-hero h1{margin:0 0 8px;font-size:24px}.iv-hero p{margin:0;color:#e4eaf2;line-height:1.5}.iv-card{background:#fff;border:1px solid #e2e7ed;border-radius:16px;padding:16px;margin:12px 0}.iv-card h2{margin:0 0 12px}.iv-muted{color:#687385;font-size:13px;line-height:1.5}.iv-field{display:grid;gap:6px;margin:10px 0}.iv-field label{font-size:13px;font-weight:700}.iv-field input,.iv-field textarea,.iv-field select{box-sizing:border-box;width:100%;border:1px solid #cfd6df;border-radius:10px;padding:12px;font:inherit}.iv-field textarea{min-height:90px}.iv-btn{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:10px;background:#132a4a;color:#fff;padding:11px 15px;font-weight:700;text-decoration:none;cursor:pointer}.iv-btn.gold{background:#c9a227;color:#132a4a}.iv-btn.light{background:#edf1f6;color:#132a4a}.iv-btn.red{background:#8b2530;color:#fff}.iv-btn[disabled]{opacity:.5}.iv-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.iv-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:9px}.iv-stat,.iv-item{border:1px solid #e2e7ed;border-radius:12px;padding:12px;margin:8px 0}.iv-stat strong{display:block;font-size:22px;color:#132a4a}.iv-tag{display:inline-block;padding:4px 9px;border-radius:99px;background:#edf1f6;font-size:12px;margin:2px}.iv-notice{padding:12px;border-radius:10px;background:#f4f6f9;border:1px solid #e1e5eb;margin:10px 0}.iv-error{background:#fff2f1;border-color:#f1c7c3;color:#8b2530}.iv-success{background:#eef8f1;border-color:#c8e8d1;color:#205f36}.iv-checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px}.iv-check{display:flex;gap:8px;padding:9px;border:1px solid #e1e5eb;border-radius:10px;font-size:13px}.iv-copy{overflow-wrap:anywhere;background:#f4f6f8;padding:9px;border-radius:9px;font-size:13px}.iv-shortcut{display:flex;justify-content:space-between;gap:10px;padding:12px;margin:10px 0;border-radius:12px;background:#f1f4f8;border:1px solid #dce3ec}.iv-shortcut a{font-weight:700;color:#132a4a}@media(max-width:520px){.iv{padding:10px}.iv-card{padding:13px}.iv-hero{padding:16px}}\";\nconst E=x=>String(x==null?\"\":x).replace(/[&<>\"']/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c]));\nconst M=x=>(Number(x||0)/100).toLocaleString(\"fr-FR\",{maximumFractionDigits:2})+\" GDS\";\nfunction sess(){try{let x=JSON.parse(localStorage.getItem(\"sb-amigpgmtbyfobbcjlave-auth-token\")||\"null\");if(x&&x.access_token&&x.user)return x;}catch(_){}return null;}\nconst me=()=>{let s=sess();return s&&s.user?s.user:null;};\nfunction route(){let h=(location.hash||\"#/\").replace(/^#\\/?/,\"\"),i=h.indexOf(\"?\");return {p:(i<0?h:h.slice(0,i)).split(\"/\")[0].toLowerCase(),q:new URLSearchParams(i<0?\"\":h.slice(i+1))};}\nasync function api(path,method,body){let s=sess(),h={apikey:KEY,\"content-type\":\"application/json\"};if(s)h.authorization=\"Bearer \"+s.access_token;let r=await fetch(SB+path,{method:method||\"GET\",headers:h,body:body===undefined?undefined:JSON.stringify(body)}),d=await r.json().catch(()=>null);if(!r.ok)throw new Error(d&&(d.message||d.error||d.hint)||(\"Erreur \"+r.status));return d;}\nconst rpc=(n,b)=>api(\"/rest/v1/rpc/\"+n,\"POST\",b||{}),get=(t,q)=>api(\"/rest/v1/\"+t+\"?\"+q);\nasync function mail(action,data){let s=sess(),r=await fetch(MAIL,{method:\"POST\",headers:{apikey:KEY,authorization:\"Bearer \"+(s?s.access_token:\"\"),\"content-type\":\"application/json\"},body:JSON.stringify({action,...data})}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||\"E-mail indisponible\");return d;}\nconst root=()=>document.getElementById(\"view\")||document.querySelector(\"main\")||document.body;\nfunction out(s){root().innerHTML='<div class=\"iv\">'+s+\"</div>\";}\nfunction head(t,s){return '<div class=\"iv-hero\"><h1>'+E(t)+'</h1><p>'+E(s)+'</p></div><div class=\"iv-notice\" data-msg hidden></div>';}\nfunction msg(s,bad){let e=root().querySelector(\"[data-msg]\");if(e){e.hidden=false;e.className=\"iv-notice \"+(bad?\"iv-error\":\"iv-success\");e.textContent=s;}}\nfunction login(t){out(head(t,\"Connectez-vous pour poursuivre. Après la connexion, rouvrez le lien d’invitation si nécessaire.\")+'<div class=\"iv-card\"><a class=\"iv-btn gold\" href=\"#/compte\">Ouvrir mon compte VAlex</a></div>');}\nfunction f(id,label,placeholder,type,value){return '<div class=\"iv-field\"><label for=\"'+id+'\">'+E(label)+'</label><input id=\"'+id+'\" type=\"'+(type||\"text\")+'\" placeholder=\"'+E(placeholder||\"\")+'\" value=\"'+E(value||\"\")+'\"></div>';}\nfunction ta(id,label,value){return '<div class=\"iv-field\"><label for=\"'+id+'\">'+E(label)+'</label><textarea id=\"'+id+'\">'+E(value||\"\")+'</textarea></div>';}\nasync function appFor(id){let a=await get(\"influencer_applications\",\"select=status,full_name,public_name,bio,review_note,content_categories,audience_country,audience_languages,audience_size_estimate&user_id=eq.\"+encodeURIComponent(id)+\"&limit=1\");return a&&a[0]||null;}\nasync function applyPage(){\n let u=me();if(!u)return login(\"Programme influenceur\");\n let a;try{a=await appFor(u.id);}catch(e){out(head(\"Programme influenceur\",\"Lecture impossible.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');return;}\n if(a&&[\"submitted\",\"under_review\",\"verified\",\"suspended\"].includes(a.status)){out(head(\"Programme influenceur\",a.status===\"verified\"?\"Votre candidature est approuvée.\":\"Votre candidature est en cours de vérification.\")+'<div class=\"iv-card\"><span class=\"iv-tag\">'+E(a.status)+'</span><h2>'+E(a.public_name)+'</h2><p>'+E(a.bio||\"\")+'</p>'+(a.review_note?'<p>'+E(a.review_note)+'</p>':\"\")+(a.status===\"verified\"?'<a class=\"iv-btn gold\" href=\"#/espace-influenceur\">Ouvrir mon espace</a>':\"\")+'</div>');return;}\n let m=u.user_metadata||{},name=[m.first_name,m.last_name].filter(Boolean).join(\" \")||m.full_name||\"\",ss=await get(\"influencer_social_accounts\",\"select=platform,handle,profile_url,follower_count&user_id=eq.\"+encodeURIComponent(u.id)).catch(()=>[]),s=ss&&ss[0]||{};\n out(head(\"Candidature influenceur\",\"Présentez vos réseaux et votre audience. La validation est faite par VAlex.\")+\n '<div class=\"iv-card\"><form id=\"iv-app\"><h2>Profil public</h2>'+f(\"iv-full\",\"Nom complet\",\"Votre nom\",\"text\",a&&a.full_name||name)+f(\"iv-public\",\"Nom public\",\"Nom affiché aux vendeurs\",\"text\",a&&a.public_name||\"\")+ta(\"iv-bio\",\"Présentation\",a&&a.bio||\"\")+\n f(\"iv-cats\",\"Catégories de contenu\",\"Mode, technologie…\",\"text\",a&&a.content_categories?a.content_categories.join(\", \"):\"\")+\n '<div class=\"iv-grid\">'+f(\"iv-country\",\"Pays de votre audience\",\"Haïti\",\"text\",a&&a.audience_country||\"Haïti\")+f(\"iv-langs\",\"Langues\",\"Créole, français…\",\"text\",a&&a.audience_languages?a.audience_languages.join(\", \"):\"\")+'</div>'+f(\"iv-size\",\"Taille approximative\",\"Nombre d’abonnés\",\"number\",a&&a.audience_size_estimate||\"\")+\n '<h2>Un profil TikTok ou YouTube obligatoire</h2><p class=\"iv-muted\">Pour soumettre votre candidature, ajoutez au moins un compte TikTok ou YouTube. Les abonnés déclarés ne sont pas vérifiés automatiquement.</p><div class=\"iv-field\"><label for=\"iv-platform\">Plateforme</label><select id=\"iv-platform\"><option value=\"tiktok\">TikTok</option><option value=\"youtube\">YouTube</option></select></div>'+\n f(\"iv-handle\",\"Nom du compte\",\"@compte\",\"text\",s.handle||\"\")+f(\"iv-url\",\"URL du profil\",\"https://…\",\"url\",s.profile_url||\"\")+f(\"iv-followers\",\"Abonnés déclarés\",\"0\",\"number\",s.follower_count||\"\")+\n '<button class=\"iv-btn gold\">Enregistrer et soumettre</button></form></div>');\n root().querySelector(\"#iv-app\").onsubmit=async e=>{e.preventDefault();let b=e.currentTarget.querySelector(\"button\");b.disabled=true;try{\n  await rpc(\"influencer_application_save\",{p_full_name:document.getElementById(\"iv-full\").value.trim(),p_public_name:document.getElementById(\"iv-public\").value.trim(),p_bio:document.getElementById(\"iv-bio\").value,p_content_categories:document.getElementById(\"iv-cats\").value.split(\",\").map(x=>x.trim()).filter(Boolean),p_audience_country:document.getElementById(\"iv-country\").value,p_audience_languages:document.getElementById(\"iv-langs\").value.split(\",\").map(x=>x.trim()).filter(Boolean),p_audience_size_estimate:document.getElementById(\"iv-size\").value?Number(document.getElementById(\"iv-size\").value):null});\n  await rpc(\"influencer_social_account_save\",{p_platform:document.getElementById(\"iv-platform\").value,p_handle:document.getElementById(\"iv-handle\").value.trim(),p_profile_url:document.getElementById(\"iv-url\").value.trim(),p_follower_count:document.getElementById(\"iv-followers\").value?Number(document.getElementById(\"iv-followers\").value):null});\n  await rpc(\"influencer_application_submit\",{});location.hash=\"#/programme-influenceur\";\n }catch(x){msg(x.message,true);b.disabled=false;}};\n}\nasync function invite(action,id,form){let b=form.querySelector(\"button\");b.disabled=true;try{await mail(action,{email:document.getElementById(id).value.trim()});msg(\"Invitation envoyée.\");form.reset();}catch(e){msg(e.message,true);}finally{b.disabled=false;}}\nasync function dashboard(){\n let u=me();if(!u)return login(\"Espace influenceur\");let a=await appFor(u.id).catch(()=>null);if(!a||a.status!==\"verified\"){out(head(\"Espace influenceur\",\"Votre candidature doit être vérifiée.\")+'<div class=\"iv-card\"><a class=\"iv-btn gold\" href=\"#/programme-influenceur\">Voir ma candidature</a></div>');return;}\n try{\n  let z=await Promise.all([rpc(\"influencer_dashboard_summary\",{}),rpc(\"influencer_my_referral_code\",{}),get(\"influencer_client_invitations\",\"select=id,email_normalized,status,expires_at&influencer_id=eq.\"+u.id+\"&order=created_at.desc&limit=15\"),get(\"influencer_shop_invitations\",\"select=id,email_normalized,status,shop_id,expires_at&influencer_id=eq.\"+u.id+\"&order=created_at.desc&limit=15\"),get(\"influencer_commissions\",\"select=order_id,base_cents,amount_cents,reversed_cents,offset_cents,status&influencer_id=eq.\"+u.id+\"&order=created_at.desc&limit=20\")]);\n  let d=z[0],code=z[1],ci=z[2]||[],si=z[3]||[],co=z[4]||[],link=location.origin+\"/#/compte?ref=\"+encodeURIComponent(code||\"\"),available=Math.max(0,Number(d.commission_available_cents||0));\n  out(head(\"Espace influenceur\",\"Bienvenue \"+(a.public_name||\"partenaire\")+\". Gérez vos parrainages et vos boutiques.\")+\n   '<div class=\"iv-grid\"><div class=\"iv-stat\"><strong>'+E(d.client_referrals||0)+'</strong><span class=\"iv-muted\">Clients parrainés</span></div><div class=\"iv-stat\"><strong>'+E(d.seller_shops_authorized||0)+'</strong><span class=\"iv-muted\">Boutiques autorisées</span></div><div class=\"iv-stat\"><strong>'+E(d.attributed_orders||0)+'</strong><span class=\"iv-muted\">Ventes attribuées</span></div><div class=\"iv-stat\"><strong>'+M(d.commission_available_cents)+'</strong><span class=\"iv-muted\">Commissions disponibles</span></div></div>'+\n   '<div class=\"iv-card\"><h2>Votre code</h2><div class=\"iv-copy\">'+E(code||\"Indisponible\")+'</div><p class=\"iv-muted\">Lien de parrainage client :</p><div class=\"iv-copy\">'+E(link)+'</div><button class=\"iv-btn light\" id=\"iv-copy\">Copier le lien</button></div>'+\n   '<div class=\"iv-card\"><h2>Inviter un client</h2><p class=\"iv-muted\">Le client reçoit un e-mail avec un lien personnel valable 7 jours. Il accepte après connexion et confirmation de son adresse.</p><form id=\"iv-ci\">'+f(\"iv-ce\",\"Adresse e-mail\",\"client@exemple.com\",\"email\")+'<button class=\"iv-btn gold\">Envoyer l’invitation</button></form></div>'+\n   '<div class=\"iv-card\"><h2>Inviter un vendeur</h2><p class=\"iv-muted\">Le vendeur accepte l’invitation puis donne séparément son accord sur les autorisations demandées.</p><form id=\"iv-si\">'+f(\"iv-se\",\"Adresse e-mail\",\"vendeur@exemple.com\",\"email\")+'<button class=\"iv-btn gold\">Envoyer l’invitation</button></form></div>'+\n   '<div class=\"iv-card\"><h2>Invitations clients</h2>'+ci.map(x=>'<div class=\"iv-item\"><strong>'+E(x.email_normalized)+'</strong> <span class=\"iv-tag\">'+E(x.status)+'</span></div>').join(\"\")+'</div>'+\n   '<div class=\"iv-card\"><h2>Invitations vendeurs</h2>'+si.map(x=>'<div class=\"iv-item\"><strong>'+E(x.email_normalized)+'</strong> <span class=\"iv-tag\">'+E(x.status)+'</span>'+(x.status===\"shop_created\"&&x.shop_id?'<button class=\"iv-btn gold\" data-req=\"'+E(x.id)+'\" data-shop=\"'+E(x.shop_id)+'\">Demander l’accès</button>':\"\")+'</div>').join(\"\")+'</div>'+\n   '<div class=\"iv-card\"><h2>Commissions</h2><p class=\"iv-muted\">2 % pour les ventes éligibles pendant 12 mois. Les frais VAlex de 0,50 % sont distincts.</p>'+co.map(x=>'<div class=\"iv-item\"><strong>'+M(Number(x.amount_cents)-Number(x.reversed_cents||0)-Number(x.offset_cents||0))+'</strong><span class=\"iv-tag\">'+E(x.status)+'</span><p class=\"iv-muted\">Commande '+E(String(x.order_id).slice(0,8))+'</p></div>').join(\"\")+'</div><div class=\"iv-card\"><h2>Demander un retrait</h2><p class=\"iv-muted\">Commissions disponibles : '+M(available)+'. Frais VAlex de retrait : 0,50 %, calculés par le serveur. Minimum : 10 GDS. La demande reste soumise à validation.</p><form id=\"iv-withdraw\">'+f(\"iv-withdraw-amount\",\"Montant en GDS\",\"10\",\"number\",\"\")+'<div class=\"iv-field\"><label for=\"iv-withdraw-provider\">Recevoir sur</label><select id=\"iv-withdraw-provider\"><option value=\"moncash\">MonCash</option><option value=\"natcash\" disabled>NatCash · Indisponible pour le moment</option></select></div>'+f(\"iv-withdraw-phone\",\"Numéro MonCash / NatCash\",\"8 chiffres\",\"tel\",\"\")+'<button class=\"iv-btn gold\" '+(available<1000?'disabled':'')+'>Envoyer la demande de retrait</button></form></div><a class=\"iv-btn light\" href=\"#/groupes-influenceurs\">Mes groupes d’influenceurs</a>');\n  root().querySelector(\"#iv-copy\").onclick=async()=>{try{await navigator.clipboard.writeText(link);msg(\"Lien copié.\");}catch(_){msg(\"Copiez le lien affiché.\");}};\n  root().querySelector(\"#iv-ci\").onsubmit=e=>{e.preventDefault();invite(\"invite_client\",\"iv-ce\",e.currentTarget);};\n  root().querySelector(\"#iv-si\").onsubmit=e=>{e.preventDefault();invite(\"invite_seller\",\"iv-se\",e.currentTarget);};\n  root().querySelectorAll(\"[data-req]\").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await mail(\"request_access\",{invitation_id:b.dataset.req,shop_id:b.dataset.shop});msg(\"Demande transmise au vendeur. Elle attend son accord.\");dashboard();}catch(e){msg(e.message,true);b.disabled=false;}});\n root().querySelector(\"#iv-withdraw\").onsubmit=async e=>{\n   e.preventDefault();const b=e.currentTarget.querySelector(\"button\");b.disabled=true;\n   try{\n    const amount=Number(document.getElementById(\"iv-withdraw-amount\").value);\n    const phone=document.getElementById(\"iv-withdraw-phone\").value.trim();\n    const provider=document.getElementById(\"iv-withdraw-provider\").value;\n    if(provider!=='moncash')throw new Error('NatCash est indisponible pour le moment. Choisissez MonCash.');\n    if(!Number.isFinite(amount)||amount<10)throw new Error(\"Le retrait minimum est de 10 GDS.\");\n    const cents=Math.round(amount*100);\n    if(cents>available)throw new Error(\"Le montant dépasse les commissions disponibles affichées.\");\n    if(!/^[0-9]{8,}$/.test(phone))throw new Error(\"Entrez un numéro composé d’au moins 8 chiffres.\");\n    const id=await rpc(\"withdrawal_request\",{p_amount_cents:cents,p_provider:provider,p_destination:phone,p_idempotency_key:crypto.randomUUID()});\n    out(head(\"Demande de retrait enregistrée\",\"Votre demande a été envoyée à VAlex pour traitement.\")+'<div class=\"iv-card iv-success\"><p>Référence : '+E(id)+'</p><p>Montant demandé : '+M(cents)+'</p><p>Frais VAlex : 0,50 %, calcul exact par le serveur.</p><p>Le net versé et le statut seront visibles dans vos demandes.</p><a class=\"iv-btn gold\" href=\"#/espace-influenceur\">Retour à mon espace</a></div>');\n   }catch(err){msg(err.message,true);b.disabled=false;}\n  };\n }catch(e){out(head(\"Espace influenceur\",\"Chargement impossible.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');}\n}\nasync function acceptClient(){let token=route().q.get(\"token\")||sessionStorage.getItem(\"iv-client-token\")||\"\";if(token)sessionStorage.setItem(\"iv-client-token\",token);if(!me())return login(\"Invitation client\");if(!token){out(head(\"Invitation client\",\"Lien manquant.\"));return;}out(head(\"Invitation client\",\"Vérification en cours…\"));try{await rpc(\"influencer_client_invitation_accept\",{p_token:token});sessionStorage.removeItem(\"iv-client-token\");out(head(\"Parrainage accepté\",\"Votre compte est maintenant rattaché à votre parrain.\")+'<div class=\"iv-card iv-success\">Invitation acceptée.</div><a class=\"iv-btn gold\" href=\"#/explorer\">Découvrir VAlex</a>');}catch(e){out(head(\"Invitation non acceptée\",\"Connectez-vous avec l’adresse e-mail qui a reçu le lien.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');}}\nasync function acceptSeller(){\n let token=route().q.get(\"token\")||sessionStorage.getItem(\"iv-seller-token\")||\"\";\n if(token)sessionStorage.setItem(\"iv-seller-token\",token);\n if(!me())return login(\"Invitation vendeur\");\n let id=sessionStorage.getItem(\"iv-seller-invite\")||\"\";\n try{\n  if(token){\n   id=await rpc(\"influencer_shop_invitation_accept\",{p_token:token});\n   sessionStorage.setItem(\"iv-seller-invite\",id);\n   sessionStorage.removeItem(\"iv-seller-token\");\n  }\n  if(!id)throw new Error(\"Lien ou identifiant d’invitation manquant. Rouvrez le message reçu.\");\n  const invRows=await get(\"influencer_shop_invitations\",\"select=id,status,shop_id&id=eq.\"+encodeURIComponent(id)+\"&limit=1\");\n  const inv=invRows&&invRows[0];\n  if(!inv)throw new Error(\"Invitation introuvable pour ce compte.\");\n  if(inv.status===\"authorized\"){\n   out(head(\"Collaboration autorisée\",\"Le vendeur a accepté les autorisations de gestion.\")+\n    '<div class=\"iv-card iv-success\"><p>Les droits de collaboration sont actifs.</p><a class=\"iv-btn gold\" href=\"#/espace-influenceur\">Mon espace influenceur</a></div>');\n   return;\n  }\n  if(inv.status===\"shop_created\"&&inv.shop_id){\n   const linked=await get(\"shops\",\"select=id,name,slug&id=eq.\"+encodeURIComponent(inv.shop_id)+\"&limit=1\");\n   out(head(\"Boutique associée\",\"Votre boutique est liée à cette invitation. Aucun droit n’est accordé sans une demande distincte et votre accord.\")+\n    '<div class=\"iv-card iv-success\"><h2>'+E(linked&&linked[0]&&linked[0].name||\"Votre boutique\")+'</h2><p>Le vendeur garde le contrôle de son compte et de sa boutique.</p></div>');\n   return;\n  }\n  const shops=await get(\"shops\",\"select=id,name,slug&owner_id=eq.\"+encodeURIComponent(me().id)+\"&limit=30\");\n  if(!shops||!shops.length){\n   out(head(\"Invitation acceptée\",\"Vous pouvez maintenant créer votre boutique. Elle sera associée automatiquement si cette invitation est la seule en attente de rattachement.\")+\n    '<div class=\"iv-card iv-success\"><p>Aucun accès n’a encore été accordé à l’influenceur.</p><div class=\"iv-actions\"><a class=\"iv-btn gold\" href=\"#/devenir-vendeur\">Ouvrir ma boutique</a><button class=\"iv-btn light\" id=\"iv-refresh-shops\">J’ai créé ma boutique</button></div></div>');\n   root().querySelector(\"#iv-refresh-shops\").onclick=()=>acceptSeller();\n   return;\n  }\n  if(shops.length===1){\n   await rpc(\"influencer_shop_invitation_link_existing\",{p_invitation_id:id,p_shop_id:shops[0].id});\n   out(head(\"Boutique associée\",\"Votre boutique est liée à l’invitation. Aucun droit n’est actif avant votre consentement.\")+\n    '<div class=\"iv-card iv-success\"><h2>'+E(shops[0].name)+'</h2><p>Une demande d’autorisation distincte devra être examinée par vous.</p></div>');\n   return;\n  }\n  out(head(\"Choisir la boutique\",\"Vous possédez plusieurs boutiques. Choisissez celle concernée par cette invitation.\")+\n   '<div class=\"iv-card iv-success\"><p>Associer une boutique ne donne aucun droit d’accès. Vous déciderez séparément des autorisations.</p><form id=\"iv-link-shop\"><div class=\"iv-field\"><label for=\"iv-shop-choice\">Votre boutique</label><select id=\"iv-shop-choice\">'+shops.map(s=>'<option value=\"'+E(s.id)+'\">'+E(s.name)+'</option>').join(\"\")+'</select></div><div class=\"iv-actions\"><button class=\"iv-btn gold\">Associer cette boutique</button><a class=\"iv-btn light\" href=\"#/devenir-vendeur\">Créer une nouvelle boutique</a></div></form></div>');\n  root().querySelector(\"#iv-link-shop\").onsubmit=async e=>{\n   e.preventDefault();const b=e.currentTarget.querySelector(\"button\");b.disabled=true;\n   try{await rpc(\"influencer_shop_invitation_link_existing\",{p_invitation_id:id,p_shop_id:document.getElementById(\"iv-shop-choice\").value});acceptSeller();}\n   catch(err){msg(err.message,true);b.disabled=false;}\n  };\n }catch(e){\n  out(head(\"Invitation non finalisée\",\"Le lien ne peut pas être associé à une boutique.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');\n }\n}\nasync function consent(){let id=route().q.get(\"request\")||sessionStorage.getItem(\"iv-consent-request\");if(id)sessionStorage.setItem(\"iv-consent-request\",id);if(!me())return login(\"Autorisation de boutique\");if(!id){out(head(\"Autorisation\",\"Référence manquante.\"));return;}try{let a=await rpc(\"influencer_seller_pending_requests\",{}),r=(a||[]).find(x=>x.request_id===id);if(!r)throw new Error(\"Demande absente ou déjà traitée.\");let social=(r.social_accounts||[]).map(s=>'<div class=\"iv-item\"><strong>'+E(s.platform)+' · '+E(s.handle)+'</strong><p>'+E(s.profile_url)+'</p><span class=\"iv-tag\">'+E(s.verification_status)+'</span><span class=\"iv-tag\">'+E(s.follower_count||0)+' abonnés déclarés</span></div>').join(\"\");let ps=(r.requested_permissions||[]).map(p=>'<label class=\"iv-check\"><input type=\"checkbox\" value=\"'+E(p)+'\" checked> '+E(P[p]||p)+'</label>').join(\"\");out(head(\"Examiner une demande\",\"Boutique : \"+r.shop_name+\". Aucun accès n’est actif avant votre décision.\")+'<div class=\"iv-card\"><h2>'+E(r.influencer_public_name)+'</h2><p>'+E(r.influencer_bio||\"\")+'</p>'+social+'</div><div class=\"iv-card\"><h2>Autorisations demandées</h2><div class=\"iv-checks\" id=\"iv-ps\">'+ps+'</div><div class=\"iv-field\"><label for=\"iv-level\">Niveau</label><select id=\"iv-level\"><option value=\"publisher\">Publication de produits</option><option value=\"manager\">Gestion</option><option value=\"extended\">Gestion étendue</option></select></div><div class=\"iv-field\"><label for=\"iv-note\">Note facultative</label><textarea id=\"iv-note\"></textarea></div><button class=\"iv-btn gold\" id=\"iv-yes\">Accorder les droits cochés</button> <button class=\"iv-btn red\" id=\"iv-no\">Refuser</button></div>');root().querySelector(\"#iv-level\").value=r.requested_access_level||\"publisher\";async function decide(ok){let b=root().querySelector(ok?\"#iv-yes\":\"#iv-no\");b.disabled=true;try{let perms=ok?Array.from(root().querySelectorAll(\"#iv-ps input:checked\")).map(x=>x.value):[];if(ok&&!perms.includes(\"products.read\"))throw new Error(\"La lecture des produits est nécessaire.\");await rpc(\"influencer_shop_access_decide\",{p_request_id:id,p_approve:ok,p_access_level:root().querySelector(\"#iv-level\").value,p_permissions:perms,p_note:root().querySelector(\"#iv-note\").value});sessionStorage.removeItem(\"iv-consent-request\");let text=ok?\"Accès accordé. Vous pouvez le révoquer.\":\"Demande refusée.\";try{await mail(\"access_decision_notice\",{request_id:id});}catch(e){text+=\" E-mail non envoyé : \"+e.message;}out(head(\"Décision enregistrée\",text)+'<div class=\"iv-card iv-success\">'+E(text)+'</div><a class=\"iv-btn gold\" href=\"#/autorisations-influenceur\">Mes autorisations</a>');}catch(e){msg(e.message,true);b.disabled=false;}}root().querySelector(\"#iv-yes\").onclick=()=>decide(true);root().querySelector(\"#iv-no\").onclick=()=>decide(false);}catch(e){out(head(\"Demande indisponible\",\"Cette demande n’est plus accessible.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');}}\nasync function accessPage(){if(!me())return login(\"Autorisations boutique\");try{let shops=await get(\"shops\",\"select=id,name&owner_id=eq.\"+me().id+\"&limit=30\"),pending=await rpc(\"influencer_seller_pending_requests\",{});let h='<div class=\"iv-card\"><h2>Demandes en attente</h2>'+((pending||[]).map(r=>'<div class=\"iv-item\"><strong>'+E(r.influencer_public_name)+' · '+E(r.shop_name)+'</strong><p>'+E((r.requested_permissions||[]).map(p=>P[p]||p).join(\", \"))+'</p><a class=\"iv-btn gold\" href=\"#/consentement-influenceur?request='+E(r.request_id)+'\">Examiner</a></div>').join(\"\")||'<p class=\"iv-muted\">Aucune demande.</p>')+'</div>';for(let s of shops||[]){let rows=await rpc(\"influencer_seller_access_list\",{p_shop_id:s.id}).catch(()=>[]);h+='<div class=\"iv-card\"><h2>'+E(s.name)+'</h2>'+((rows||[]).map(a=>'<div class=\"iv-item\"><strong>'+E(a.influencer_public_name)+'</strong><span class=\"iv-tag\">'+E(a.access_status)+'</span><p>'+E((a.permissions||[]).map(p=>P[p]||p).join(\", \"))+'</p><p class=\"iv-muted\">Attribution 2 % jusqu’au '+E(a.commission_ends_at?new Date(a.commission_ends_at).toLocaleDateString(\"fr-FR\"):\"—\")+'. La révocation ne la supprime pas.</p>'+(a.access_status===\"active\"?'<button class=\"iv-btn red\" data-revoke=\"'+E(a.access_id)+'\">Révoquer</button>':\"\")+'</div>').join(\"\")||'<p class=\"iv-muted\">Aucun accès actif.</p>')+'</div>';}out(head(\"Autorisations de boutique\",\"Vous contrôlez les accès. Les paiements, soldes et retraits restent privés.\")+h);root().querySelectorAll(\"[data-revoke]\").forEach(b=>b.onclick=async()=>{if(!confirm(\"Révoquer cet accès ?\"))return;try{await rpc(\"influencer_shop_access_revoke\",{p_access_id:b.dataset.revoke,p_note:\"Révoqué par le vendeur\"});accessPage();}catch(e){msg(e.message,true);}});}catch(e){out(head(\"Autorisations\",\"Chargement impossible.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');}}\nasync function groupPage(){if(!me())return login(\"Groupes influenceurs\");try{let g=await rpc(\"influencer_my_groups\",{});out(head(\"Groupes d’influenceurs\",\"Créez un groupe privé et invitez des influenceurs vérifiés.\")+'<div class=\"iv-card\"><h2>Créer un groupe</h2><form id=\"iv-new\">'+f(\"iv-name\",\"Nom du groupe\",\"Créateurs du Nord\")+ta(\"iv-desc\",\"Description\",\"\")+'<button class=\"iv-btn gold\">Créer</button></form></div><div class=\"iv-card\"><h2>Inviter par nom d’utilisateur</h2><form id=\"iv-add\">'+f(\"iv-gid\",\"ID du groupe\",\"UUID\")+f(\"iv-user\",\"Nom d’utilisateur VAlex\",\"utilisateur\")+'<button class=\"iv-btn gold\">Inviter</button></form></div><div class=\"iv-card\"><h2>Mes groupes</h2>'+((g||[]).map(x=>'<div class=\"iv-item\"><strong>'+E(x.group_name)+'</strong><p class=\"iv-muted\">'+E(x.membership_status)+' · '+E(x.member_count)+' membres</p>'+(x.membership_status===\"invited\"?'<button class=\"iv-btn gold\" data-g=\"'+E(x.group_id)+'\" data-a=\"true\">Accepter</button> <button class=\"iv-btn light\" data-g=\"'+E(x.group_id)+'\" data-a=\"false\">Refuser</button>':\"\")+'</div>').join(\"\")||'<p>Aucun groupe.</p>')+'</div>');root().querySelector(\"#iv-new\").onsubmit=async e=>{e.preventDefault();try{await rpc(\"influencer_group_create\",{p_name:document.getElementById(\"iv-name\").value,p_description:document.getElementById(\"iv-desc\").value});groupPage();}catch(x){msg(x.message,true);}};root().querySelector(\"#iv-add\").onsubmit=async e=>{e.preventDefault();try{await rpc(\"influencer_group_invite_by_username\",{p_group_id:document.getElementById(\"iv-gid\").value,p_username:document.getElementById(\"iv-user\").value});msg(\"Invitation créée.\");}catch(x){msg(x.message,true);}};root().querySelectorAll(\"[data-g]\").forEach(b=>b.onclick=async()=>{try{await rpc(\"influencer_group_respond\",{p_group_id:b.dataset.g,p_accept:b.dataset.a===\"true\"});groupPage();}catch(x){msg(x.message,true);}});}catch(e){out(head(\"Groupes\",\"Chargement impossible.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');}}\nasync function autoReferral(){let r=route(),code=r.q.get(\"ref\"),u=me();if(!code||!u)return;let k=\"iv-ref-\"+u.id+\"-\"+code;if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,\"1\");try{await rpc(\"influencer_client_referral_attach\",{p_code:code,p_source:\"share_link\"});}catch(_){}}\nfunction shortcut(){\n let r=route();\n if(!me()||!['compte','devenir-vendeur','espace-partenaire','acces-delegues','vendeur'].includes(r.p))return;\n if(sessionStorage.getItem('iv-seller-invite')&&!root().querySelector('.iv-seller-return')){\n  let y=document.createElement('div');y.className='iv-shortcut iv-seller-return';\n  y.innerHTML='<strong>Finaliser une invitation vendeur</strong><a href=#/invitation-vendeur>Choisir ma boutique</a>';root().prepend(y);\n }\n}\nasync function googleOnboarding(){\n const u=me();if(!u)return;\n if(window.__vaGoogleCheckUser===u.id)return;window.__vaGoogleCheckUser=u.id;\n if(root().querySelector(\"#iv-google-onboard\"))return;\n if(sessionStorage.getItem(\"iv-client-token\")){location.hash=\"#/invitation-client\";return;}\n if(sessionStorage.getItem(\"iv-seller-token\")){location.hash=\"#/invitation-vendeur\";return;}\n const consentId=sessionStorage.getItem(\"iv-consent-request\");if(consentId){location.hash=\"#/consentement-influenceur?request=\"+encodeURIComponent(consentId);return;}\n const meta=u.user_metadata||{},am=u.app_metadata||{};\n const isGoogle=(Array.isArray(am.providers)&&am.providers.includes(\"google\"))||am.provider===\"google\"||(u.identities||[]).some(x=>x.provider===\"google\");\n if(!isGoogle){await autoReferral();return;}\n let rows=[];\n try{rows=await get(\"profiles\",\"select=id,first_name,last_name,age,phone,department,city,username,avatar_url,role&id=eq.\"+encodeURIComponent(u.id)+\"&limit=1\");}\n catch(e){out(head(\"Finaliser mon compte\",\"Impossible de charger le profil pour le moment.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');return;}\n const p=rows&&rows[0];if(!p)return;\n const completedKey=\"iv-google-onboard-complete-\"+u.id;const recent=u.created_at&&Date.now()-Date.parse(u.created_at)<30*60*1000;if(sessionStorage.getItem(completedKey))return;if(p.first_name&&p.last_name&&p.age&&p.phone&&p.department&&p.city&&p.username&&!recent){await autoReferral();return;}\n const full=meta.full_name||meta.name||\"\",given=meta.given_name||meta.first_name||(full.split(/\\s+/)[0]||\"\"),family=meta.family_name||meta.last_name||(full.split(/\\s+/).slice(1).join(\" \"));\n const departmentOptions=[\"Artibonite\",\"Centre\",\"Grand’Anse\",\"Nippes\",\"Nord\",\"Nord-Est\",\"Nord-Ouest\",\"Ouest\",\"Sud\",\"Sud-Est\"];\n const departments=departmentOptions.map(x=>'<option value=\"'+E(x)+'\" '+((p.department||\"\")===x?\"selected\":\"\")+'>'+E(x)+'</option>').join(\"\");\n const suggested=(meta.preferred_username||((u.email||\"\").split(\"@\")[0]||\"\")).toLowerCase().replace(/[^a-z0-9._]/g,\"\").slice(0,24);\n const intent=p.role===\"seller\"?\"seller\":\"buyer\";\n const ref=route().q.get(\"ref\");\n out(head(\"Finaliser votre inscription\",\"Votre nom et votre adresse e-mail proviennent de Google. Complétez seulement les informations nécessaires à VAlex.\")+\n  '<div class=\"iv-card\"><p><strong>Compte Google :</strong> '+E(u.email||\"\")+'</p><p class=\"iv-muted\">Votre rôle de sécurité restera géré par VAlex. Choisir vendeur ou influenceur ne donne aucun privilège automatiquement.</p>'+\n  '<form id=\"iv-google-onboard\">'+\n  '<h2>Vos informations</h2>'+f(\"iv-given\",\"Prénom\",\"Votre prénom\",\"text\",p.first_name||given)+f(\"iv-family\",\"Nom\",\"Votre nom\",\"text\",p.last_name||family)+\n  f(\"iv-user-name\",\"Nom d’utilisateur VAlex\",\"3 à 24 caractères\",\"text\",p.username||suggested)+\n  '<div class=\"iv-grid\">'+f(\"iv-age\",\"Âge\",\"Votre âge\",\"number\",p.age||\"\")+f(\"iv-phone\",\"Téléphone haïtien\",\"8 chiffres\",\"tel\",p.phone||\"\")+'</div>'+\n  '<div class=\"iv-field\"><label for=\"iv-department\">Département</label><select id=\"iv-department\"><option value=\"\">Choisir un département</option>'+departments+'</select></div>'+\n  f(\"iv-city\",\"Ville / commune\",\"Votre ville\",\"text\",p.city||\"\")+\n  '<h2>Qui êtes-vous ?</h2><div class=\"iv-checks\">'+\n  '<label class=\"iv-check\"><input type=\"radio\" name=\"iv-kind\" value=\"buyer\" '+(intent===\"buyer\"?\"checked\":\"\")+'> Client / acheteur</label>'+\n  '<label class=\"iv-check\"><input type=\"radio\" name=\"iv-kind\" value=\"seller\" '+(intent===\"seller\"?\"checked\":\"\")+'> Vendeur — je veux ouvrir une boutique</label>'+\n  '<label class=\"iv-check\"><input type=\"radio\" name=\"iv-kind\" value=\"influencer\"> Influenceur — je souhaite parrainer des clients et accompagner des boutiques</label></div>'+\n  (ref?'<div class=\"iv-notice\">Un code de parrainage est présent dans votre lien. VAlex tentera de l’associer à votre compte après validation.</div>':'')+\n  '<p class=\"iv-muted\">Les informations de Google sont préremplies. Le téléphone, l’âge, la ville et le département ne sont pas fournis par Google et restent nécessaires au profil VAlex.</p>'+\n  '<button class=\"iv-btn gold\" type=\"submit\">Enregistrer et continuer</button></form></div>');\n const form=root().querySelector(\"#iv-google-onboard\");\n form.onsubmit=async e=>{\n  e.preventDefault();const b=form.querySelector(\"button[type=submit]\");b.disabled=true;b.textContent=\"Enregistrement…\";\n  try{\n   const first=document.getElementById(\"iv-given\").value.trim(),last=document.getElementById(\"iv-family\").value.trim();\n   const username=document.getElementById(\"iv-user-name\").value.trim().toLowerCase();\n   const age=Number(document.getElementById(\"iv-age\").value),phone=document.getElementById(\"iv-phone\").value.trim();\n   const department=document.getElementById(\"iv-department\").value,city=document.getElementById(\"iv-city\").value.trim();\n   const kind=(form.querySelector('input[name=\"iv-kind\"]:checked')||{}).value||\"buyer\";\n   if(first.length<2||last.length<2)throw new Error(\"Entrez votre prénom et votre nom.\");\n   if(!Number.isInteger(age)||age<1||age>120)throw new Error(\"Vérifiez votre âge.\");\n   if(!/^[0-9]{8}$/.test(phone))throw new Error(\"Le téléphone doit contenir exactement 8 chiffres.\");\n   if(!department||city.length<2)throw new Error(\"Choisissez votre département et votre ville.\");\n   if(!/^[a-z0-9._]{3,24}$/.test(username))throw new Error(\"Le nom d’utilisateur doit contenir 3 à 24 lettres minuscules, chiffres, points ou tirets bas.\");\n   const available=await rpc(\"username_available\",{p_name:username});\n   if(!available||!available.available)throw new Error(available&&available.reason||\"Nom d’utilisateur indisponible.\");\n   await rpc(\"set_username\",{p_name:username});\n   await api(\"/rest/v1/profiles?id=eq.\"+encodeURIComponent(u.id),\"PATCH\",{\n    first_name:first,last_name:last,age:age,phone:phone,department:department,city:city,\n    avatar_url:p.avatar_url||null\n   });\n   if(ref&&kind===\"buyer\"){try{await rpc(\"influencer_client_referral_attach\",{p_code:ref,p_source:\"share_link\"});}catch(_){}}\n   sessionStorage.setItem(completedKey,\"1\");\n   if(kind===\"seller\")location.hash=\"#/devenir-vendeur\";\n   else if(kind===\"influencer\")location.hash=\"#/programme-influenceur\";\n   else location.hash=\"#/\";\n  }catch(err){msg(err.message,true);b.disabled=false;b.textContent=\"Enregistrer et continuer\";}\n };\n}\nasync function partnerPage(){\n const u=me();if(!u)return login(\"Programme ambassadeur / partenaire\");\n let shops=[];\n try{shops=await get(\"shops\",\"select=id,name,status&owner_id=eq.\"+encodeURIComponent(u.id)+\"&limit=1\");}\n catch(e){out(head(\"Programme ambassadeur / partenaire\",\"Impossible de charger votre boutique.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');return;}\n const shop=shops&&shops[0];\n if(!shop){\n  out(head(\"Programme ambassadeur / partenaire\",\"Partagez des codes partenaires et suivez les boutiques parrainées.\")+\n   '<div class=\"iv-card\"><p>Ouvrez d’abord votre boutique pour accéder au programme partenaire.</p><div class=\"iv-actions\"><a class=\"iv-btn gold\" href=\"#/devenir-vendeur\">Ouvrir ma boutique</a></div></div>');\n  return;\n }\n let codes=[],redemptions=[],codeError=\"\",redemptionError=\"\";\n try{const rows=await rpc(\"my_partner_codes\",{});codes=Array.isArray(rows)?rows:[];}\n catch(e){codeError=String(e&&e.message||\"Codes momentanément indisponibles.\");}\n try{const rows=await get(\"partner_redemptions\",\"select=id,new_shop_id,status,created_at,decided_at&order=created_at.desc&limit=30\");redemptions=Array.isArray(rows)?rows:[];}\n catch(e){redemptionError=String(e&&e.message||\"Historique momentanément indisponible.\");}\n const statusLabel={waiting:\"En attente d’une première commande livrée\",earned:\"Récompense acquise · validation VAlex\",paid:\"Payé\",refused:\"Refusé\"};\n const codeHtml=codes.map(c=>{\n  const code=String(c.code||\"\");\n  return '<div class=\"iv-item\"><div class=\"iv-actions\" style=\"justify-content:space-between;align-items:center;margin:0\"><strong>'+E(c.kind===\"pro\"?\"Code partenaire Pro\":\"Code partenaire\")+'</strong><span class=\"iv-tag\">'+(c.active?\"Actif\":\"Désactivé\")+'</span></div><div class=\"iv-copy\" style=\"margin:8px 0\"><strong>'+E(code||\"Code indisponible\")+'</strong></div><div class=\"iv-muted\">Utilisations : '+E(c.uses||0)+' / '+E(c.max_uses||1)+'</div><div class=\"iv-actions\"><button class=\"iv-btn light\" type=\"button\" data-partner-copy=\"'+E(code)+'\" '+(!code?\"disabled\":\"\")+'>Copier le code</button></div></div>';\n }).join(\"\");\n const codeMessage=codeError\n  ?(/doit être validée/i.test(codeError)?\"Les codes de partage seront générés lorsque VAlex aura validé votre boutique.\":codeError)\n  :\"\";\n const redemptionHtml=redemptions.map(r=>{\n  const label=statusLabel[r.status]||r.status||\"Statut inconnu\";\n  const created=r.created_at?new Date(r.created_at).toLocaleDateString(\"fr-HT\"):\"\";\n  const shopId=String(r.new_shop_id||\"\");\n  return '<div class=\"iv-item\"><div class=\"iv-actions\" style=\"justify-content:space-between;align-items:center;margin:0\"><strong>'+E(label)+'</strong><span class=\"iv-tag\">'+E(r.status||\"\")+'</span></div><p class=\"iv-muted\">Boutique associée : '+E(shopId?shopId.slice(0,8):\"—\")+' · '+E(created)+'</p></div>';\n }).join(\"\");\n const shopState=shop.status===\"approved\"?\"Boutique validée\":\"Boutique : \"+String(shop.status||\"en attente\");\n out(head(\"Programme ambassadeur / partenaire\",\"Utilisez et partagez les codes VAlex associés à votre boutique.\")+\n  '<div class=\"iv-card\"><div class=\"iv-actions\" style=\"justify-content:space-between;align-items:center;margin:0\"><strong>'+E(shop.name||\"Ma boutique\")+'</strong><span class=\"iv-tag\">'+E(shopState)+'</span></div><p class=\"iv-muted\">Un code utilisé devient éligible après une première commande livrée dans la nouvelle boutique. Le paiement reste confirmé par VAlex. Aucun montant n’est affiché ici tant qu’il n’est pas calculé par le programme.</p></div>'+\n  '<div class=\"iv-card\"><h2>Mes codes à partager</h2><p class=\"iv-muted\">Partagez vos codes avec de nouveaux vendeurs. Les codes sont personnels à votre boutique et leur nombre d’utilisations est limité.</p>'+\n   (codeMessage?'<div class=\"iv-notice\">'+E(codeMessage)+'</div>':\"\")+\n   (codeHtml||(!codeError?'<p class=\"iv-muted\">Aucun code disponible pour le moment.</p>':\"\"))+'</div>'+\n  '<div class=\"iv-card\"><h2>Utiliser un code reçu</h2><p class=\"iv-muted\">Saisissez ici un code partenaire reçu d’une autre boutique. Une boutique ne peut utiliser qu’un seul code.</p><form id=\"iv-partner-redeem\"><div class=\"iv-field\"><label for=\"iv-partner-code\">Code partenaire</label><input id=\"iv-partner-code\" maxlength=\"32\" autocapitalize=\"characters\" autocomplete=\"off\" placeholder=\"VX-XXXXXX ou VXP-XXXXXXX\" required></div><div class=\"iv-actions\"><button class=\"iv-btn gold\" type=\"submit\">Valider le code</button></div><div class=\"iv-notice\" id=\"iv-partner-msg\" hidden></div></form></div>'+\n  '<div class=\"iv-card\"><h2>Suivi des parrainages</h2><p class=\"iv-muted\">Les utilisations de vos codes et les codes que votre boutique a utilisés apparaissent ici selon les droits du compte.</p>'+\n   (redemptionError?'<div class=\"iv-notice iv-error\">'+E(redemptionError)+'</div>':\"\")+\n   (redemptionHtml||(!redemptionError?'<p class=\"iv-muted\">Aucun parrainage enregistré pour le moment.</p>':\"\"))+'</div>');\n root().querySelectorAll(\"[data-partner-copy]\").forEach(b=>b.addEventListener(\"click\",async()=>{\n  const code=b.getAttribute(\"data-partner-copy\")||\"\";\n  try{await navigator.clipboard.writeText(code);b.textContent=\"Code copié\";}\n  catch(_){b.textContent=\"Copiez le code affiché\";}\n }));\n const form=root().querySelector(\"#iv-partner-redeem\");\n if(form)form.addEventListener(\"submit\",async ev=>{\n  ev.preventDefault();const b=form.querySelector(\"button[type=submit]\"),field=document.getElementById(\"iv-partner-code\");\n  b.disabled=true;b.textContent=\"Vérification…\";\n  try{\n   const answer=await rpc(\"redeem_partner_code\",{p_code:field.value.trim().toUpperCase()});\n   if(typeof answer===\"string\"&&answer.startsWith(\"ERR:\"))throw new Error(answer.slice(4));\n   await partnerPage();\n   const notice=root().querySelector(\"#iv-partner-msg\");\n   if(notice){notice.hidden=false;notice.className=\"iv-notice iv-success\";notice.textContent=\"Code partenaire enregistré.\";}\n  }catch(err){const notice=document.getElementById(\"iv-partner-msg\");if(notice){notice.hidden=false;notice.className=\"iv-notice iv-error\";notice.textContent=err.message||\"Code impossible à enregistrer.\";}b.disabled=false;b.textContent=\"Valider le code\";}\n });\n}" + "\nasync function sellerPartnerPage(){\n const u=me();if(!u)return login(\"Partenaires de boutique\");\n let shops=await get(\"shops\",\"select=id,name&owner_id=eq.\"+encodeURIComponent(u.id)+\"&limit=40\").catch(()=>[]);\n if(!shops.length){out(head(\"Partenariat boutique\",\"Ouvrez votre boutique avant d’inviter un partenaire.\")+'<div class=\"iv-card\"><a class=\"iv-btn gold\" href=\"#/devenir-vendeur\">Créer ma boutique</a></div>');return;}\n let agreements=await get(\"seller_partner_agreements\",\"select=id,shop_id,partner_id,status,commission_rate_bps,starts_at,ends_at,permissions,revoked_at&seller_id=eq.\"+encodeURIComponent(u.id)+\"&order=created_at.desc&limit=100\").catch(()=>[]);\n const shopName=id=>(shops.find(s=>s.id===id)||{}).name||\"Boutique\";\n const cards=(agreements||[]).map(a=>'<article class=\"iv-item\"><div class=\"iv-actions\" style=\"justify-content:space-between\"><strong>'+E(shopName(a.shop_id))+'</strong><span class=\"iv-tag\">'+E(a.status)+'</span></div><p class=\"iv-muted\">Commission : 5 % · Contrat jusqu’au '+E(a.ends_at?new Date(a.ends_at).toLocaleDateString(\"fr-FR\"):\"—\")+'</p><p>'+E((a.permissions||[]).map(p=>P[p]||p).join(\" · \")||\"Aucun droit actif\")+'</p>'+(a.status===\"active\"?'<div class=\"iv-actions\"><button class=\"iv-btn light\" data-partner-perms=\"'+E(a.id)+'\">Ajuster les accès</button><button class=\"iv-btn red\" data-partner-revoke=\"'+E(a.id)+'\">Révoquer</button></div>':\"\")+'</article>').join(\"\");\n out(head(\"Partenaires de boutique\",\"Invitations, contrats et accès depuis votre compte VAlex.\")+'<section class=\"iv-card\"><h2>Inviter un partenaire</h2><p class=\"iv-muted\">Aucun numéro de téléphone ni compte MonCash/NatCash. Contrat : commission obligatoire de 5 % · 1 an.</p><form id=\"seller-partner-invite\"><div class=\"iv-field\"><label for=\"sp-shop\">Boutique</label><select id=\"sp-shop\">'+shops.map(s=>'<option value=\"'+E(s.id)+'\">'+E(s.name)+'</option>').join(\"\")+'</select></div><div class=\"iv-field\"><label for=\"sp-email\">E-mail du partenaire</label><input id=\"sp-email\" type=\"email\" autocomplete=\"email\" required maxlength=\"254\"></div><label class=\"iv-check\"><input id=\"sp-terms\" type=\"checkbox\" required> Je confirme que les conditions présentent clairement les 5 % et la durée d’un an.</label><button class=\"iv-btn gold\" type=\"submit\">Créer l’invitation</button><p id=\"sp-result\" role=\"status\"></p></form></section><section class=\"iv-card\"><h2>Contrats et accès</h2>'+(cards||'<p class=\"iv-muted\">Aucun partenariat pour le moment.</p>')+'</section>');\n root().querySelector(\"#seller-partner-invite\").onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector(\"button\"),msg=root().querySelector(\"#sp-result\");b.disabled=true;msg.textContent=\"Création…\";try{const res=await rpc(\"seller_partner_invite_create\",{p_shop_id:root().querySelector(\"#sp-shop\").value,p_email:root().querySelector(\"#sp-email\").value.trim()});await mail(\"invite_partner\",{invitation_id:res.invitation_id,token:res.token});msg.textContent=\"Invitation envoyée à \"+res.email+\". Elle expire le \"+new Date(res.expires_at).toLocaleDateString(\"fr-FR\")+\". Après acceptation, le partenaire apparaîtra dans vos contrats.\";}catch(err){msg.textContent=err.message;}finally{b.disabled=false;}};\n root().querySelectorAll(\"[data-partner-revoke]\").forEach(b=>b.onclick=async()=>{if(!confirm(\"Révoquer immédiatement les accès ? Les commissions acquises restent enregistrées.\"))return;b.disabled=true;try{await rpc(\"seller_partner_revoke\",{p_agreement_id:b.dataset.partnerRevoke,p_reason:\"Révoqué par le vendeur\"});await sellerPartnerPage();}catch(e){msg(e.message,true);b.disabled=false;}});\n root().querySelectorAll(\"[data-partner-perms]\").forEach(b=>b.onclick=async()=>{const id=b.dataset.partnerPerms,current=(agreements.find(a=>a.id===id)||{}).permissions||[];const selected=prompt(\"Permissions à conserver (séparées par des virgules) :\\nproducts.read, products.create, products.update, products.delete, media.manage, metrics.views, orders.read, orders.customer_name, shop.content.update\",current.join(\",\"));if(selected===null)return;try{await rpc(\"seller_partner_permissions_set\",{p_agreement_id:id,p_permissions:selected.split(\",\").map(x=>x.trim()).filter(Boolean)});await sellerPartnerPage();}catch(e){msg(e.message,true);}});\n}\nasync function partnerWalletPage(){\n const u=me();if(!u)return login(\"Portefeuille partenaire\");\n try{\n  const w=await rpc(\"my_wallet\",{}),hist=await rpc(\"my_wallet_history\",{p_limit:40}),agreements=await get(\"seller_partner_agreements\",\"select=id,shop_id,seller_id,status,commission_rate_bps,ends_at,permissions&partner_id=eq.\"+encodeURIComponent(u.id)+\"&order=created_at.desc&limit=100\").catch(()=>[]);\n  const money=c=>M(Number(c||0));\n  const rows=(hist||[]).map(x=>'<div class=\"iv-item\"><div class=\"iv-actions\" style=\"justify-content:space-between\"><strong>'+E(x.memo||x.kind||\"Mouvement VAlex\")+'</strong><span>'+E(money(x.line_amount_cents))+'</span></div><p class=\"iv-muted\">'+E(x.created_at?new Date(x.created_at).toLocaleString(\"fr-FR\"):\"\")+' · '+E(x.bucket||\"\")+'</p></div>').join(\"\");\n  const contracts=(agreements||[]).map(a=>'<div class=\"iv-item\"><strong>Contrat partenaire</strong><span class=\"iv-tag\">'+E(a.status)+'</span><p class=\"iv-muted\">5 % · Expire le '+E(a.ends_at?new Date(a.ends_at).toLocaleDateString(\"fr-FR\"):\"—\")+'</p></div>').join(\"\");\n  out(head(\"Portefeuille partenaire\",\"Vos commissions VAlex et contrats, réunis dans votre compte.\")+'<section class=\"iv-card\"><div class=\"iv-grid\"><div><span class=\"iv-muted\">Disponible</span><h2>'+E(money(w.available_cents))+' '+E(w.currency||\"HTG\")+'</h2></div><div><span class=\"iv-muted\">En réserve</span><h2>'+E(money(w.blocked_cents))+' '+E(w.currency||\"HTG\")+'</h2></div></div><p class=\"iv-muted\">Les commissions sont versées dans ce portefeuille. Aucun numéro MonCash/NatCash n’est demandé pour les recevoir.</p></section><section class=\"iv-card\"><h2>Mes partenariats</h2>'+(contracts||'<p class=\"iv-muted\">Aucun contrat actif.</p>')+'</section><section class=\"iv-card\"><h2>Historique du portefeuille</h2>'+(rows||'<p class=\"iv-muted\">Aucun mouvement pour le moment.</p>')+'</section>');\n }catch(e){out(head(\"Portefeuille partenaire\",\"Impossible de charger votre solde.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');}\n}\nasync function acceptPartnerPage(){\n const token=route().q.get(\"token\")||sessionStorage.getItem(\"seller-partner-token\")||\"\";if(token)sessionStorage.setItem(\"seller-partner-token\",token);if(!me())return login(\"Invitation partenaire\");\n out(head(\"Invitation partenaire\",\"Lisez et acceptez les conditions avant activation.\")+'<section class=\"iv-card\"><h2>Contrat VAlex</h2><div class=\"iv-item\"><strong>Commission obligatoire : 5 %</strong><p>Durée : 365 jours, renouvellement explicite.</p><p>Les commissions acquises restent dans le portefeuille VAlex. La révocation coupe les accès et les commissions dues sont conservées selon les conditions contractuelles.</p><p class=\"iv-muted\">Aucun numéro de téléphone ni compte de paiement externe n’est requis.</p></div><form id=\"seller-partner-accept\"><label class=\"iv-check\"><input id=\"sp-accept\" type=\"checkbox\" required> J’accepte l’intégralité du contrat et la commission de 5 %.</label><div class=\"iv-item\"><strong>Accès initial : aucun</strong><p class=\"iv-muted\">Après acceptation, le vendeur choisit précisément les permissions dans son tableau de bord. Aucune permission n’est accordée automatiquement au partenaire.</p></div><button class=\"iv-btn gold\" type=\"submit\">Accepter</button><button class=\"iv-btn light\" id=\"sp-decline\" type=\"button\">Refuser</button><p id=\"sp-accept-result\" role=\"status\"></p></form></section>');\n root().querySelector(\"#seller-partner-accept\").onsubmit=async e=>{e.preventDefault();if(!token){root().querySelector(\"#sp-accept-result\").textContent=\"Lien d’invitation manquant ou expiré.\";return;}const perms=[];try{await rpc(\"seller_partner_invitation_decide\",{p_token:token,p_accept:true,p_permissions:perms});sessionStorage.removeItem(\"seller-partner-token\");out(head(\"Partenariat accepté\",\"Le contrat est enregistré dans VAlex.\")+'<div class=\"iv-card iv-success\"><p>Commission : 5 % · Durée : 1 an.</p><p>Accédez à votre espace partenaire et au portefeuille VAlex.</p></div><a class=\"iv-btn gold\" href=\"#/espace-partenaire-boutique\">Mon partenariat</a>');}catch(err){root().querySelector(\"#sp-accept-result\").textContent=err.message;}};\n root().querySelector(\"#sp-decline\").onclick=async()=>{if(!token)return;try{await rpc(\"seller_partner_invitation_decide\",{p_token:token,p_accept:false,p_permissions:[]});sessionStorage.removeItem(\"seller-partner-token\");out(head(\"Invitation refusée\",\"Aucun partenariat n’a été activé.\"));}catch(e){root().querySelector(\"#sp-accept-result\").textContent=e.message;}};\n}\nconst PAGES={\"programme-influenceur\":applyPage,\"espace-influenceur\":dashboard,\"programme-partenaire\":partnerPage,\"invitation-client\":acceptClient,\"invitation-vendeur\":acceptSeller,\"consentement-influenceur\":consent,\"autorisations-influenceur\":accessPage,\"groupes-influenceurs\":groupPage,\"espace-partenaire-boutique\":sellerPartnerPage,\"invitation-partenaire\":acceptPartnerPage,\"portefeuille-partenaire\":partnerWalletPage};\nlet busy=false;\nasync function boot(){if(!document.getElementById(\"iv-css\")){let s=document.createElement(\"style\");s.id=\"iv-css\";s.textContent=CSS;document.head.appendChild(s);}async function run(){let r=route(),fn=PAGES[r.p];if(!fn){if(me()&&sessionStorage.getItem(\"iv-client-token\")){location.hash=\"#/invitation-client\";return;}if(me()&&sessionStorage.getItem(\"iv-seller-token\")){location.hash=\"#/invitation-vendeur\";return;}if(r.p===\"compte\"&&me()){await googleOnboarding();if(route().p===\"compte\"&&!root().querySelector(\"#iv-google-onboard\"))shortcut();return;}shortcut();autoReferral();return;}if(busy)return;busy=true;try{await fn();}catch(e){out(head(\"Erreur\",\"Programme indisponible.\")+'<div class=\"iv-card iv-error\">'+E(e.message)+'</div>');}finally{busy=false;root().dataset.ivRoute=r.p;}}await run();window.addEventListener(\"hashchange\",()=>setTimeout(run,120));new MutationObserver(()=>{let r=route();if((PAGES[r.p]&&root().dataset.ivRoute!==r.p)||(r.p===\"compte\"&&me()))setTimeout(run,100);else shortcut();}).observe(root(),{childList:true});}\nif(document.readyState===\"loading\")document.addEventListener(\"DOMContentLoaded\",boot,{once:true});else boot();";
const UI_CSS = "<style id=\"valex-ui-fixes\">\n.home-ad{display:block;width:100%;aspect-ratio:16/7;max-height:360px;min-height:168px;margin:16px 0 10px;border-radius:20px;overflow:hidden;background:#F2F2F2;box-shadow:0 5px 20px rgba(0,0,0,.09)}\n.home-ad[hidden]{display:none!important}\n.home-ad img{display:block;width:100%;height:100%;object-fit:cover}\n.home-ad:has(img[src^=\"data:image\"]){display:grid!important;place-items:center;text-align:center;padding:24px;background:#F6F6F6}\n.home-ad:has(img[src^=\"data:image\"]) img{display:none!important}\n.home-ad:has(img[src^=\"data:image\"])::after{content:\"Les sélections VAlex s’afficheront ici dès la publication des premiers articles.\";max-width:38ch;color:#444;font-size:14px;font-weight:650;line-height:1.5}\n.home-ad-link{display:none!important}\n.trust__pts .trust__pt:nth-child(2){display:none}\nbody.hasbeta .betabar{overflow:hidden}\nbody.hasbeta .betabar span{display:block;width:max-content;min-width:max-content;white-space:nowrap;padding-right:8rem;animation:valex-beta-marquee 24s linear infinite;will-change:transform}\nbody.hasbeta .betabar span::after{content:\"Avant-première VAlex ouvre bientôt. Essayez tout, et dites-nous ce qui ne va pas.\";margin-left:8rem}\n@keyframes valex-beta-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}\n@media(prefers-reduced-motion:reduce){body.hasbeta .betabar span{animation:none}}\nhtml:has(.modal.on),body:has(.modal.on){height:100%;overflow:hidden;overscroll-behavior:none}\n.modal{overscroll-behavior:contain;touch-action:pan-y}\n.modal__box{display:flex;flex-direction:column;max-height:88dvh;overflow:hidden;overscroll-behavior:contain}\n.modal__box h3{flex:0 0 auto}\n.modal__box .body{flex:1 1 auto;min-height:0;max-height:calc(88dvh - 120px);overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y}\n.modal__box .foot{flex:0 0 auto}\n.page:not(:has(.pcard)) .rail{display:none!important}\n.catpage:has(.catmain .empty) .catside{display:none!important}\n.splash svg{width:84px;height:84px;display:block;opacity:.88}\n.agent__panel{min-height:0}\n.agent__log{min-height:0;overscroll-behavior:contain}\n.agent__form{flex-shrink:0;position:relative;z-index:2;padding-bottom:max(8px,env(safe-area-inset-bottom,0px))}\n.agent__note{flex-shrink:0}\nbody.agent-kb .agent{height:var(--va-viewport-height,100dvh);bottom:auto}\nbody.agent-kb .agent__panel{height:var(--va-viewport-height,100dvh);max-height:var(--va-viewport-height,100dvh);border-radius:0}\nbody.agent-kb .agent__quick,body.agent-kb .agent__note,body.agent-kb .agent__login{display:none!important}\nbody.inchat .chat{height:calc(var(--va-viewport-height,100dvh) - 140px);min-height:0;padding-bottom:0}\nbody.inchat .msgs{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain}\nbody.kb .composer{bottom:var(--va-keyboard-offset,0px)!important}\nbody.kb .quick{bottom:calc(var(--va-keyboard-offset,0px) + 58px)!important}\n@media(min-width:760px){.home-ad{aspect-ratio:16/6;max-height:360px;min-height:250px}}\n.video-loading{height:200px;width:128px;flex:0 0 auto;display:grid;place-items:center;background:var(--sunk);border-radius:var(--r-m)}\n.video-loading .spin{display:inline-block}\n</style>";
const LAUNCH_CSS = '<style id="valex-launch-copy">body.hasbeta #betabar span{font-size:0!important;visibility:hidden!important}body.hasbeta #betabar span b{display:none!important}body.hasbeta #betabar span::before,body.hasbeta #betabar span::after{font-size:12px;line-height:1.35;visibility:visible!important}body.hasbeta #betabar span::before{content:"Bienvenue sur VAlex Boutique · Achetez et vendez en Haïti ·"}body.hasbeta #betabar span::after{content:"Bienvenue sur VAlex Boutique · Achetez et vendez en Haïti ·";margin-left:8rem}</style>';
function authBootstrapHandler(){
  return {
    element(e){
      const src=e.getAttribute('src')||'';
      if(src.includes('@supabase/supabase-js')){
        e.after('<script src="/va-auth-bootstrap.js"></script>',{html:true});
      }
    }
  };
}
const VA_AUTH_BOOTSTRAP_JS="(()=> {\n  const lib=window.supabase;\n  if(!lib||typeof lib.createClient!=='function'||lib.__vaAuthBootstrapApplied)return;\n  const originalCreateClient=lib.createClient.bind(lib);\n  lib.createClient=function(...args){\n    const client=originalCreateClient(...args);\n    const auth=client&&client.auth;\n    if(auth&&typeof auth.onAuthStateChange==='function'&&!auth.__vaSafeAuthListener){\n      const originalSubscribe=auth.onAuthStateChange.bind(auth);\n      auth.onAuthStateChange=function(callback){\n        return originalSubscribe((event,session)=>{\n          setTimeout(()=>{\n            Promise.resolve().then(()=>callback(event,session)).catch(error=>{\n              console.error('[VAlex] Erreur de synchronisation de session:',error);\n            });\n          },0);\n        });\n      };\n      Object.defineProperty(auth,'__vaSafeAuthListener',{value:true,configurable:false});\n    }\n    return client;\n  };\n  Object.defineProperty(lib,'__vaAuthBootstrapApplied',{value:true,configurable:false});\n})();";
const VALEX_FINAL_CSS="<style id=\"va-final-ui-fixes\">\n#topbar .tb-logo .brand{display:inline-flex!important;align-items:center!important;gap:7px!important}\n#topbar .tb-logo .brand img.brand__ic{display:inline-block!important;flex:0 0 36px!important;width:36px!important;height:36px!important;object-fit:contain!important;opacity:1!important;visibility:visible!important}\n#topbar .tb-logo .brand i{margin-left:0!important;color:#111!important}\nhtml[data-va-theme=\"dark\"] #topbar .tb-logo .brand i{color:#F5F5F5!important}\n#betabar,.betabar{display:none!important;visibility:hidden!important;pointer-events:none!important}\nbody.hasbeta .shell{padding-top:0!important}body.hasbeta .topbar{top:0!important}\n.va-tabs{align-items:center!important}\n.va-tabs .va-tab{min-height:42px!important;min-width:76px;box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;line-height:1.2!important;padding:10px 14px!important}\n#view .va-paychoice strong{display:none!important}\n#view .va-paychoice{display:none!important}\n#view label:has(input[name^=\"pay_\"][value=\"moncash\"]),#view label:has(input[name^=\"pay_\"][value=\"natcash\"]){display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:10px!important;min-height:64px!important;padding:10px 14px!important;font-size:0!important;line-height:0!important}\n#view label:has(input[name^=\"pay_\"][value=\"moncash\"])::after{content:\"\";display:inline-block;flex:0 0 68px;width:68px;height:40px;background:url(\"/moncash.svg\") center/contain no-repeat}\n#view label:has(input[name^=\"pay_\"][value=\"natcash\"])::after{content:\"\";display:inline-block;flex:0 0 68px;width:68px;height:40px;background:url(\"/natcash.svg\") center/contain no-repeat}\n#view label:has(input[name^=\"pay_\"][value=\"moncash\"]) input,#view label:has(input[name^=\"pay_\"][value=\"natcash\"]) input{font-size:16px!important;flex:none!important;margin:0!important}\n.va-paymethod-buttons{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:10px 0}\n.va-paymethod-button{width:84px;min-width:84px;height:68px;padding:10px;border:1px solid var(--va-line,#e5e5e5);border-radius:12px;background:var(--va-card,#fff);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:border-color .15s ease,box-shadow .15s ease,transform .15s ease}\n.va-paymethod-button:active{transform:scale(.97)}\n.va-paymethod-button[aria-pressed=\"true\"]{border:2px solid #FF6A00;box-shadow:0 0 0 2px rgba(255,106,0,.12)}\n.va-paymethod-button img{display:block;width:54px;height:48px;object-fit:contain}\n.va-paydestinations{display:flex;flex-wrap:wrap;gap:16px;margin-top:12px}\n.va-paydestination{display:flex;align-items:center;gap:8px;font-variant-numeric:tabular-nums}\n.va-paydestination img{width:38px;height:38px;object-fit:contain}\n.va-paydestination span{font-weight:650}\n</style>";
const VALEX_FEATURE_MODULES="<script type=\"module\" src=\"/account-security.js?v=20261207-auth\"></script><script type=\"module\" src=\"/influencer-challenges.js?v=20261211-tiered1\"></script><script type=\"module\" src=\"/ads.js\"></script><script type=\"module\" src=\"/qg.js\"></script><script type=\"module\" src=\"/finance.js\"></script><script type=\"module\" src=\"/refunds.js\"></script><script type=\"module\" src=\"/disputes.js\"></script><script type=\"module\" src=\"/moderation.js\"></script><script type=\"module\" src=\"/support-staff.js\"></script><script type=\"module\" src=\"/ad-moderation.js\"></script><script type=\"module\" src=\"/notification-prefs.js\"></script>";
function inject(res, { title, desc, image, url, jsonld, body, hash }) {
  const head = `<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="product"><meta property="og:site_name" content="VAlex Boutique"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">${image ? `<meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image">` : ""}
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
<script src="/r.js" data-hash="${esc(hash)}"></script>`;
  return new HTMLRewriter()
    .on('img.brand__ic', { element(e) { e.setAttribute("src", BRAND_MARK); e.setAttribute("class", "brand__ic"); e.setAttribute("alt", ""); e.setAttribute("loading", "eager"); e.setAttribute("decoding", "async"); e.removeAttribute("data-src"); e.removeAttribute("data-lazy-src"); } })
    .on('#betabar', { element(e) { e.remove(); } })
    .on('meta[name="viewport"]', { element(e) { e.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover"); } })
    .on("title", { element(e) { e.remove(); } })
    .on('meta[property^="og:"]', { element(e) { e.remove(); } })
    .on('meta[name="description"]', { element(e) { e.remove(); } })
    .on('meta[name^="twitter:"]', { element(e) { e.remove(); } })
    .on('link[rel="canonical"]', { element(e) { e.remove(); } })
    .on("script", checkoutScriptHandler())
    .on("script", authBootstrapHandler())
    .on('meta[name="theme-color"]', { element(e) { e.setAttribute("content", "#FFFFFF"); } })

    .on("head", { element(e) { e.append(head + BRAND_CSS + UI_CSS + LAUNCH_CSS + VALEX_FINAL_CSS + '<script defer src="/va-brand.js"></script><script defer src="/va-enhancements.js"></script><script defer src="/legal-redirect.js"></script><script type="module" src="/influencer-program.js?v=20261206-safe"></script>' + VALEX_FEATURE_MODULES, { html: true }); } })
    .on("body", { element(e) { e.prepend(`<noscript><main style="font-family:sans-serif;padding:16px">${body}</main></noscript>`, { html: true }); } })
    .transform(res);
}
async function homeMeta(res, origin) {
  const originUrl=String(origin||"").replace(/\/+$/,"");
  const base=esc(originUrl);
  const title="VAlex Boutique — Acheter et vendre en Haïti";
  const desc="Découvrez des boutiques et des produits en Haïti sur VAlex Boutique. Parcourez le catalogue, comparez les offres et commandez en ligne auprès des vendeurs."; 
  let publicProducts = [], publicShops = [];
  try {
    const [productRows, shopRows] = await Promise.all([
      rest("catalog_products?is_demo=eq.false&select=id,title,min_price_cents,shop_name&order=published_at.desc&limit=6"),
      rest("shops?status=eq.approved&is_active=eq.true&is_demo=eq.false&select=slug,name,activity,city,created_at&order=created_at.desc&limit=6")
    ]);
    publicProducts = Array.isArray(productRows) ? productRows : [];
    publicShops = Array.isArray(shopRows) ? shopRows : [];
  } catch (_) { /* Le secours SEO ne doit jamais bloquer l’accueil. */ }
  const fallback =
    '<noscript><main lang="fr" style="font-family:system-ui,sans-serif;max-width:760px;margin:auto;padding:24px;line-height:1.6">' +
    '<h1>VAlex Boutique — acheter et vendre en Haïti</h1>' +
    '<p>VAlex est une place de marché en ligne où les acheteurs découvrent des boutiques et des produits proposés en Haïti.</p>' +
    (publicShops.length ? '<h2>Boutiques publiques</h2><ul>' + publicShops.map(s => '<li><a href="/b/' + esc(s.slug) + '">' + esc(s.name) + '</a>' + (s.city ? ' — ' + esc(s.city) : '') + '</li>').join("") + '</ul>' : '<p>Les boutiques publiques apparaîtront ici après validation.</p>') +
    (publicProducts.length ? '<h2>Produits publiés</h2><ul>' + publicProducts.map(p => '<li><a href="/p/' + esc(p.id) + '">' + esc(p.title) + '</a> — ' + gds(p.min_price_cents) + (p.shop_name ? ' · ' + esc(p.shop_name) : '') + '</li>').join("") + '</ul>' : '<p>Les produits apparaîtront ici après publication par les boutiques approuvées.</p>') +
    '<nav aria-label="Pages utiles"><ul><li><a href="/a-propos">À propos de VAlex</a></li><li><a href="/faq">Questions fréquentes</a></li><li><a href="/sitemap.xml">Toutes les pages publiques publiées</a></li></ul></nav>' +
    '<p>Activez JavaScript pour utiliser toutes les fonctionnalités interactives de VAlex.</p></main></noscript>';
  const graph={"@context":"https://schema.org","@graph":[{"@type":"Organization","@id":originUrl+"/#organization","name":"VAlex Boutique","url":originUrl+"/","description":desc},{"@type":"WebSite","@id":originUrl+"/#website","name":"VAlex Boutique","url":originUrl+"/","inLanguage":["fr-HT","ht"],"publisher":{"@id":originUrl+"/#organization"}}]};
  const ld=JSON.stringify(graph).replace(/</g,"\\u003c");
  const head="<title>"+esc(title)+"</title><meta name=\"description\" content=\""+esc(desc)+"\"><meta name=\"robots\" content=\"index,follow,max-image-preview:large\"><link rel=\"canonical\" href=\""+base+"/\"><meta property=\"og:type\" content=\"website\"><meta property=\"og:site_name\" content=\"VAlex Boutique\"><meta property=\"og:title\" content=\""+esc(title)+"\"><meta property=\"og:description\" content=\""+esc(desc)+"\"><meta property=\"og:url\" content=\""+base+"/\"><meta property=\"og:image\" content=\""+base+"/og-image.png\"><meta name=\"twitter:card\" content=\"summary_large_image\"><meta name=\"twitter:title\" content=\""+esc(title)+"\"><meta name=\"twitter:description\" content=\""+esc(desc)+"\"><meta name=\"twitter:image\" content=\""+base+"/og-image.png\"><script type=\"application/ld+json\">"+ld+"</script>" + "<meta name=\"google-site-verification\" content=\"gF_Np6VrK_iLoYVXB6S2GX4o-tJsW4oSjaMJTNggAuI\">";
  return new HTMLRewriter()
    .on('img.brand__ic', { element(e) { e.setAttribute("src", BRAND_MARK); e.setAttribute("class", "brand__ic"); e.setAttribute("alt", ""); e.setAttribute("loading", "eager"); e.setAttribute("decoding", "async"); e.removeAttribute("data-src"); e.removeAttribute("data-lazy-src"); } })
    .on('#boot .splash svg path', { element(e) { e.setAttribute("fill", "#111111"); } })
    .on('#boot .splash svg rect', { element(e) { e.setAttribute("fill", "#FF6A00"); } })
    .on('#betabar', { element(e) { e.remove(); } })
    .on('meta[name="viewport"]', { element(e) { e.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover"); } })
    .on("title", { element(e) { e.remove(); } })
    .on('meta[name="description"]', { element(e) { e.remove(); } })
    .on('meta[name="robots"]', { element(e) { e.remove(); } })
    .on('meta[property^="og:"]', { element(e) { e.remove(); } })
    .on('meta[name^="twitter:"]', { element(e) { e.remove(); } })
    .on('link[rel="canonical"]', { element(e) { e.remove(); } })
    .on("script", homepageFeatureScriptHandler())
    .on("script", authBootstrapHandler())
    .on('meta[name="theme-color"]', { element(e) { e.setAttribute("content", "#FFFFFF"); } })

    .on("head", { element(e) { e.append(head + BRAND_CSS + UI_CSS + LAUNCH_CSS + VALEX_FINAL_CSS + '<script defer src="/va-brand.js"></script><script defer src="/va-enhancements.js"></script><script defer src="/legal-redirect.js"></script><script type="module" src="/influencer-program.js?v=20261206-safe"></script>' + VALEX_FEATURE_MODULES, { html: true }); } })
    .on("body", { element(e) { e.prepend(BRAND_CSS + fallback, { html: true }); } })
    .transform(res);
}
async function publicPageMeta(res, origin, path) {
  const url = String(origin || '') + String(path || '');
  const head = '<link rel="canonical" href="' + esc(url) + '"><meta property="og:url" content="' + esc(url) + '">';
  const transformed = new HTMLRewriter()
    .on('img.brand__ic', { element(e) { e.setAttribute("src", BRAND_MARK); e.setAttribute("class", "brand__ic"); e.setAttribute("alt", ""); e.setAttribute("loading", "eager"); e.setAttribute("decoding", "async"); e.removeAttribute("data-src"); e.removeAttribute("data-lazy-src"); } })
    .on('#betabar', { element(e) { e.remove(); } })
    .on('meta[name="viewport"]', { element(e) { e.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover"); } })
    .on('link[rel="canonical"]', { element(e) { e.remove(); } })
    .on('meta[property="og:url"]', { element(e) { e.remove(); } })
    .on('meta[name="theme-color"]', { element(e) { e.setAttribute("content", "#FFFFFF"); } })
    .on("head", { element(e) { e.append(head + BRAND_CSS + UI_CSS + LAUNCH_CSS + VALEX_FINAL_CSS + '<script defer src="/va-brand.js"></script><script defer src="/va-enhancements.js"></script><script defer src="/legal-redirect.js"></script><script type="module" src="/influencer-program.js?v=20261206-safe"></script>', { html: true }); } })
    .transform(res);
  if (path !== "/a-propos") return transformed;
  let html = await transformed.text();
  const replacements = [
    ["La collecte de notes et d'avis est fermée. Aucune nouvelle note ne peut être soumise. Les données historiques restent conservées en base, sans être affichées. Aucun avis ne peut être acheté, échangé ou rédigé par un vendeur.", "Les avis de boutique sont réservés aux acheteurs connectés ayant une commande livrée. Les avis de produit exigent également un achat livré. Les faux avis, les avis achetés ou échangés et les avis rédigés par un vendeur sont interdits.", 1]
  ];
  for (const [from, to, expected] of replacements) {
    const count = html.split(from).length - 1;
    if (count !== expected) throw new Error("about_copy_mismatch:" + from.slice(0, 48) + ":" + count + ":expected" + expected);
    html = html.split(from).join(to);
  }
  const headers = new Headers(transformed.headers);
  headers.delete("content-length"); headers.delete("content-encoding"); headers.delete("etag");
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "public, max-age=3600");
  return new Response(html, { status: transformed.status, statusText: transformed.statusText, headers });
}
const ERRORS = {
  400: ["La demande est incomplète", "Il manque une information pour traiter cette demande. Revenez en arrière et vérifiez le formulaire."],
  401: ["Connectez-vous pour continuer", "Cette page demande un compte VAlex. La connexion se fait depuis le menu du compte."],
  403: ["Cet espace ne vous est pas ouvert", "Votre compte n'a pas les droits nécessaires pour cette page. Si vous pensez qu'il s'agit d'une erreur, contactez l'assistance."],
  404: ["Cette page n'existe pas", "Le lien est peut-être ancien, ou l'adresse a été mal recopiée. Le catalogue et les boutiques restent accessibles depuis l'accueil."],
  409: ["Cette action a déjà été faite", "La demande a déjà été enregistrée. Actualisez la page avant de réessayer pour éviter un doublon."],
  422: ["Ces informations n'ont pas pu être vérifiées", "Un champ est invalide ou une donnée a changé entre-temps. Corrigez la demande et recommencez."],
  429: ["Trop de tentatives", "Trop de demandes ont été envoyées en peu de temps. Patientez quelques minutes avant de réessayer."],
  500: ["Une erreur interne est survenue", "VAlex n'a pas pu terminer cette action. Rien n'est perdu : réessayez dans un instant."],
  502: ["Le service ne répond pas", "Un service nécessaire à cette page est momentanément indisponible. Réessayez dans quelques minutes."],
  503: ["Le service est momentanément indisponible", "VAlex effectue une maintenance ou reçoit trop de demandes. Réessayez plus tard, vos données restent en place."],
};
function errorPage(code, origin) {
  const known = ERRORS[code] ? code : 404;
  const [title, lede] = ERRORS[known];
  const txt = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const base = esc(String(origin || "").replace(/\/+$/, ""));
  return new Response(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${txt(title)} | VAlex Boutique</title>
<meta name="description" content="${esc(lede)}"><meta name="robots" content="noindex">
<meta name="theme-color" content="#FFFFFF"><link rel="canonical" href="${base}/erreur/${known}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<style>
:root{--ink:#111;--ink-2:#3D3D3D;--ink-3:#767676;--line:#E8E8E8;--accent:#FF6A00}
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{background:#FFF;color:var(--ink);font-family:"Instrument Sans","Segoe UI",Arial,sans-serif;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 20px;text-align:center}
.mark{display:flex;align-items:center;gap:10px;margin-bottom:40px;color:var(--ink);text-decoration:none}
.mark svg{width:40px;height:40px;display:block}.mark b{font-size:18px;font-weight:700}
.code{font-size:14px;font-weight:700;letter-spacing:2px;color:var(--accent);margin:0 0 12px}
h1{margin:0;font-size:32px;line-height:1.15;font-weight:800;letter-spacing:-.5px;max-width:560px}
p.lede{margin:16px 0 32px;font-size:17px;line-height:1.5;color:var(--ink-2);max-width:500px}
.actions{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}
a.btn{display:inline-block;background:var(--accent);color:#FFF;text-decoration:none;font-weight:700;font-size:16px;padding:14px 22px;border-radius:8px}
a.btn:hover{background:#E85F00}a.second{background:#FFF;color:var(--ink);border:1.5px solid var(--line)}a.second:hover{border-color:var(--ink)}
.foot{margin-top:48px;font-size:13px;color:var(--ink-3)}
@media (min-width:720px){h1{font-size:40px}p.lede{font-size:18px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body>
<a class="mark" href="/" aria-label="VAlex Boutique, accueil"><svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" fill="#FFF"/><path d="M9 11h12.4L32 42.2 42.6 11H55L37.8 55H26.2z" fill="#111"/><rect x="9" y="57" width="46" height="4" fill="#FF6A00"/></svg><b>VAlex Boutique</b></a>
<p class="code">ERREUR ${known}</p><h1>${txt(title)}.</h1><p class="lede">${txt(lede)}</p>
<div class="actions"><a class="btn" href="/">Retour à l'accueil</a><a class="btn second" href="/#/assistance">Contacter l'assistance</a></div>
<p class="foot">VAlex Boutique, Haïti</p></body></html>`, { status: known, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" } });
}
async function mediaIdentity(request) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const response = await fetch(SB + "/auth/v1/user", {
    headers: { apikey: KEY, authorization }
  });
  if (!response.ok) return null;
  const user = await response.json();
  return user && user.id ? { user, authorization } : null;
}
async function mediaIsAdmin(identity) {
  if (!identity) return false;
  try {
    const response = await fetch(SB + "/rest/v1/rpc/is_admin", {
      method: "POST",
      headers: { apikey: KEY, authorization: identity.authorization, "content-type": "application/json" },
      body: "{}"
    });
    return response.ok && (await response.json()) === true;
  } catch (_) { return false; }
}
async function challengeMedia(request, env, url) {
  if (!env.MEDIA_BUCKET) return new Response(JSON.stringify({ error: "Stockage média indisponible." }), { status: 503, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  if (url.pathname === "/api/media/upload") {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
    const identity = await mediaIdentity(request);
    if (!identity) return new Response(JSON.stringify({ error: "Session VAlex requise." }), { status: 401, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    const scope = url.searchParams.get("scope") || "";
    const visibility = url.searchParams.get("visibility") || "private";
    const type = (request.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    const size = Number(request.headers.get("content-length") || request.headers.get("x-file-size") || 0);
    const evidenceTypes = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime"]);
    if (scope !== "challenge-evidence" || visibility !== "private") return new Response(JSON.stringify({ error: "Seules les preuves privées des défis sont acceptées dans R2." }), { status: 400, headers: { "content-type": "application/json; charset=utf-8" } });
    if (!evidenceTypes.has(type)) return new Response(JSON.stringify({ error: "Format média non accepté." }), { status: 415, headers: { "content-type": "application/json; charset=utf-8" } });
    const max = type.startsWith("video/") ? 30 * 1024 * 1024 : 3 * 1024 * 1024;
    if (size < 1 || size > max) return new Response(JSON.stringify({ error: "Fichier vide ou trop volumineux (3 Mo image, 30 Mo vidéo)." }), { status: 413, headers: { "content-type": "application/json; charset=utf-8" } });
    const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" })[type];
    const key = identity.user.id + "/challenges/" + crypto.randomUUID() + "." + ext;
    let actualBytes = 0;
    const limitedBody = request.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        actualBytes += chunk.byteLength;
        if (actualBytes > max) throw new Error("MEDIA_SIZE_LIMIT");
        controller.enqueue(chunk);
      }
    }));
    try {
      await env.MEDIA_BUCKET.put(key, limitedBody, {
        httpMetadata: { contentType: type, cacheControl: "private, no-store" },
        customMetadata: { ownerId: identity.user.id, visibility: "private", scope, uploadedAt: new Date().toISOString() }
      });
    } catch (error) {
      console.error("[VALEX_MEDIA_UPLOAD]", error && (error.stack || error.message) || String(error));
      const tooLarge = error && error.message === "MEDIA_SIZE_LIMIT";
      return new Response(JSON.stringify({ error: tooLarge ? "La preuve dépasse la taille maximale autorisée." : "Échec de l’enregistrement du fichier." }), { status: tooLarge ? 413 : 502, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }
    if (actualBytes < 1) return new Response(JSON.stringify({ error: "Fichier vide." }), { status: 400, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    return new Response(JSON.stringify({ key, url: "/media/challenges/" + key, size: actualBytes, contentType: type }), { status: 201, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  }
  if (url.pathname.startsWith("/media/challenges/")) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    let key = "";
    try { key = decodeURIComponent(url.pathname.slice("/media/challenges/".length)); } catch (_) {}
    if (!/^[0-9a-f-]{36}\/challenges\/[A-Za-z0-9._-]{10,100}$/i.test(key)) return new Response("Not found", { status: 404 });
    const object = await env.MEDIA_BUCKET.get(key);
    if (!object) return new Response("Not found", { status: 404 });
    const meta = object.customMetadata || {};
    if (meta.visibility !== "private" || meta.scope !== "challenge-evidence") return new Response("Not found", { status: 404 });
    const identity = await mediaIdentity(request);
    if (!identity || (identity.user.id !== meta.ownerId && !(await mediaIsAdmin(identity)))) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("etag", object.httpEtag);
    headers.set("x-content-type-options", "nosniff");
    headers.set("content-disposition", "inline");
    headers.set("cache-control", "private, no-store");
    return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
  }
  return new Response("Not found", { status: 404 });
}

const VALEX_INFLUENCER_CHALLENGES_SOURCE="/* VAlex — Défis influenceurs à paliers, reliés à Supabase et Cloudflare R2. */\n(()=>{\"use strict\";\nconst ROUTES=[\"defis-influenceur\",\"defis-influenceurs\"],TIERS=[1,1000,10000,100000,1000000],root=()=>document.getElementById(\"view\"),db=()=>window.sb||null;\nconst esc=v=>String(v==null?\"\":v).replace(/[&<>\"']/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c]));\nconst money=n=>(Number(n||0)/100).toLocaleString(\"fr-HT\",{maximumFractionDigits:2})+\" GDS\",vl=n=>n===1?\"1 vue\":n>=1e6?(n/1e6)+\"M vues\":(n/1000)+\"K vues\",dt=d=>d?new Date(d).toLocaleDateString(\"fr-HT\"):\"—\";\nconst labels={draft:\"Brouillon\",open:\"En cours\",closed:\"Clôturé\",accepted:\"Participant\",submitted:\"Vidéo soumise\",rejected:\"Refusé\",disputed:\"À vérifier\",won:\"Gagnant à valider\",paid:\"Payé\",pending:\"En attente\",approved:\"Approuvé\",suspended:\"Suspendu\",cancelled:\"Annulé\"};\nconst cls=s=>[\"paid\",\"approved\",\"open\"].includes(s)?\"ok\":[\"won\",\"pending\",\"submitted\",\"accepted\"].includes(s)?\"wait\":[\"rejected\",\"disputed\",\"cancelled\"].includes(s)?\"bad\":\"\";\nconst css='.vxc{max-width:960px;margin:auto;padding:14px 14px 110px;color:var(--ink,#111);font-family:var(--ff-b,system-ui)}.vxc-hero{background:#111;color:#FFFCF7;border-radius:18px;padding:22px;margin-bottom:15px}.vxc-hero small{color:#FF9A52;font-weight:800;letter-spacing:.12em}.vxc-hero h1{font:800 clamp(28px,7vw,38px)/1.05 var(--ff-d,system-ui);margin:8px 0}.vxc-hero p{font-size:14px;color:#eee;line-height:1.5}.vxc-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:14px 0}.vxc-tabs button,.vxc-btn{border:1px solid #ddd;border-radius:9px;padding:11px;background:#fff;font-weight:750;font-size:13px}.vxc-tabs button[aria-pressed=true],.vxc-btn.primary{background:#111;color:#fff;border-color:#111}.vxc-btn.orange{background:#FF6A00;color:#111;border-color:#FF6A00}.vxc-card{background:var(--card,#fff);border:1px solid var(--line,#e6dfd3);border-radius:14px;padding:15px;margin:12px 0}.vxc-card h2{font:800 19px var(--ff-d,system-ui);margin:0 0 6px}.vxc-muted{font-size:13px;color:var(--ink-3,#777);line-height:1.5}.vxc-field{display:block;margin:11px 0}.vxc-field span{display:block;font-size:13px;font-weight:700;margin-bottom:5px}.vxc-input,.vxc-area,.vxc-select{width:100%;min-height:43px;padding:10px;border:1px solid #ddd;border-radius:8px;background:#faf9f6;color:#111;font:inherit;font-size:14px}.vxc-area{min-height:90px;resize:vertical}.vxc-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.vxc-note{padding:11px;border-radius:9px;background:#fff6e8;border:1px solid #e9d5b7;color:#65451c;font-size:13px;margin:10px 0}.vxc-note.ok{background:#effaf2;border-color:#b8ddc4;color:#215d37}.vxc-note.bad{background:#fff2f1;border-color:#edc2bf;color:#962f2a}.vxc-campaign{display:grid;grid-template-columns:70px 1fr;border:1.5px solid #222;border-radius:10px;overflow:hidden;margin:10px 0}.vxc-cover{background:#FFF1E6;display:grid;place-items:center;font-size:25px;overflow:hidden}.vxc-cover img{width:100%;height:100%;min-height:100px;object-fit:cover}.vxc-cbody{padding:10px;min-width:0}.vxc-cbody h3{font:800 16px var(--ff-d,system-ui);margin:4px 0 8px}.vxc-pill{display:inline-block;border-radius:99px;padding:3px 8px;background:#f1f1f1;font-size:11px;font-weight:800}.vxc-pill.ok{background:#e5f4ea;color:#1c7a44}.vxc-pill.wait{background:#fff3d6;color:#8a5b13}.vxc-pill.bad{background:#fdecea;color:#b3261e}.vxc-tiers{display:flex;flex-wrap:wrap;gap:5px}.vxc-tier{display:flex;flex-direction:column;border:1.5px solid #ff6a00;background:#fff1e6;border-radius:5px;padding:4px 6px;font-size:10px}.vxc-tier b{font:800 12px var(--ff-d,system-ui)}.vxc-tier.paid{border-color:#ddd;background:#f6f6f6;color:#777}.vxc-tier.won{border-color:#b7791f;background:#fff3d6}.vxc-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}.vxc-btn{cursor:pointer}.vxc-btn:disabled{opacity:.45}.vxc-tier-form{display:grid;grid-template-columns:22px 1fr 105px;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid #eee}.vxc-tier-form input[type=checkbox]{width:19px;height:19px;accent-color:#ff6a00}.vxc-tier-form strong{font:800 14px var(--ff-d,system-ui)}.vxc-tier-form small{display:block;color:#777;font-size:11px}.vxc-summary{border:1.5px solid #111;border-radius:9px;padding:12px;margin:12px 0}.vxc-summary div{display:flex;justify-content:space-between;padding:4px 0;font-size:13px}.vxc-summary .total{border-top:1px dashed #111;margin-top:5px;padding-top:9px;font-weight:850;font-size:17px}.vxc-empty{border:1px dashed #ccc;border-radius:10px;padding:20px;text-align:center;color:#777;font-size:13px}.vxc-review{border:1px solid #ddd;border-radius:10px;padding:11px;margin:9px 0}.vxc-review h3{font:800 15px var(--ff-d,system-ui);margin:0 0 5px}.vxc-media{display:flex;align-items:center;gap:10px;border:1px dashed #ccc;padding:9px;border-radius:9px}.vxc-media img{width:58px;height:58px;object-fit:cover}.vxc-help{font-size:11px;color:#777;margin-top:5px}.vxc-table{width:100%;border-collapse:collapse;font-size:12px}.vxc-table td,.vxc-table th{text-align:left;padding:8px 5px;border-bottom:1px solid #eee}@media(max-width:440px){.vxc-grid{grid-template-columns:1fr}.vxc-campaign{grid-template-columns:60px 1fr}.vxc-tabs button{font-size:11px;padding:9px 3px}.vxc-tier-form{grid-template-columns:20px 1fr 90px}}';\nlet S={role:\"creator\",user:null,application:null,shops:[],products:[],campaigns:[],parts:[],campaignParticipants:[],admin:false};\nconst pill=s=>'<span class=\"vxc-pill '+cls(s)+'\">'+esc(labels[s]||s)+'</span>';\nasync function bearer(){const {data,error}=await db().auth.getSession();if(error||!data?.session?.access_token)throw Error(\"Session expirée.\");return data.session.access_token}\nasync function upload(file,scope,visibility){if(!file)return null;const token=await bearer();const r=await fetch(\"/api/media/upload?scope=\"+scope+\"&visibility=\"+visibility,{method:\"POST\",headers:{authorization:\"Bearer \"+token,\"content-type\":file.type,\"x-file-name\":file.name,\"x-file-size\":String(file.size)},body:file});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||\"Téléversement refusé.\");return d}\nasync function load(){const D=db();if(!D)throw Error(\"Supabase indisponible.\");const u=await D.auth.getUser();if(u.error||!u.data.user){S.user=null;return}S.user=u.data.user;\nconst rs=await Promise.all([\nD.from(\"influencer_ambassador_applications\").select(\"*\").eq(\"user_id\",S.user.id).maybeSingle(),\nD.from(\"shops\").select(\"id,name\").eq(\"owner_id\",S.user.id).eq(\"status\",\"approved\").eq(\"is_active\",true).eq(\"is_demo\",false),\nD.from(\"influencer_campaigns\").select(\"id,shop_id,seller_id,product_id,title,brief,cover_media_path,cover_media_status,cover_media_asset_id,status,fee_bps,publish_fee_cents,min_days_public,deadline_at,reserved_cents,paid_cents,published_at,created_at,shops(name),influencer_campaign_tiers(id,threshold_views,reward_cents,status,winner_creator_id,winner_participation_id,claimed_at,paid_at)\").or(\"status.eq.open,seller_id.eq.\"+S.user.id).order(\"created_at\",{ascending:false}).limit(100),\nD.from(\"influencer_campaign_participations\").select(\"*\").eq(\"creator_id\",S.user.id).order(\"created_at\",{ascending:false}).limit(100),\nD.rpc(\"is_admin\")]);\nfor(const x of rs)if(x.error)throw x.error;S.application=rs[0].data;S.shops=rs[1].data||[];S.campaigns=rs[2].data||[];S.parts=rs[3].data||[];S.admin=rs[4].data===true;\nconst ids=S.parts.map(p=>p.campaign_id).filter(id=>!S.campaigns.some(c=>c.id===id));if(ids.length){const ex=await D.from(\"influencer_campaigns\").select(\"id,shop_id,seller_id,title,brief,status,deadline_at,min_days_public,shops(name),influencer_campaign_tiers(id,threshold_views,reward_cents,status)\").in(\"id\",ids);if(ex.error)throw ex.error;S.campaigns.push(...(ex.data||[]))}\nconst sellerIds=S.campaigns.filter(c=>c.seller_id===S.user.id).map(c=>c.id);S.campaignParticipants=[];if(sellerIds.length){const cp=await D.from(\"influencer_campaign_participations\").select(\"id,campaign_id,creator_id,tiktok_handle,video_url,video_published_at,views_latest,views_checked_at,status,review_note\").in(\"campaign_id\",sellerIds).order(\"created_at\",{ascending:false}).limit(300);if(cp.error)throw cp.error;S.campaignParticipants=cp.data||[]}if(S.shops.length){const p=await D.from(\"products\").select(\"id,title,shop_id\").in(\"shop_id\",S.shops.map(x=>x.id)).eq(\"status\",\"published\").eq(\"is_demo\",false).limit(150);if(p.error)throw p.error;S.products=p.data||[]}}\nfunction campaign(c){const tiers=(c.influencer_campaign_tiers||[]).slice().sort((a,b)=>a.threshold_views-b.threshold_views),publicUrl=c.cover_media_status===\"approved\"&&c.cover_media_path?db().storage.from(\"product-images\").getPublicUrl(c.cover_media_path).data.publicUrl:null,img=publicUrl?'<img loading=\"lazy\" src=\"'+esc(publicUrl)+'\" alt=\"\">':(c.cover_media_status===\"pending\"?\"⏳\":\"🛍️\"),count=S.campaignParticipants.filter(p=>p.campaign_id===c.id).length;return '<article class=\"vxc-campaign\"><div class=\"vxc-cover\">'+img+'</div><div class=\"vxc-cbody\"><div class=\"vxc-muted\">'+esc(c.shops?.name||\"Boutique VAlex\")+' · '+pill(c.status)+'</div><h3>'+esc(c.title)+'</h3><div class=\"vxc-tiers\">'+tiers.map(t=>'<span class=\"vxc-tier '+t.status+'\"><b>'+vl(t.threshold_views)+'</b>'+money(t.reward_cents)+'</span>').join(\"\")+'</div><p class=\"vxc-muted\">Échéance : '+dt(c.deadline_at)+(c.seller_id===S.user?.id?' · '+count+' participant(s) · Réservé '+money(c.reserved_cents)+' · Payé '+money(c.paid_cents):'')+(c.cover_media_status===\"pending\"?' · Couverture en modération':c.cover_media_status===\"rejected\"?' · Couverture refusée':'')+'</p><button class=\"vxc-btn\" data-act=\"detail\" data-id=\"'+c.id+'\">Voir les détails</button></div></article>'}\nfunction creator(){const a=S.application;let box=a?'<div class=\"vxc-card\"><h2>Mon compte ambassadeur</h2><div class=\"vxc-note '+cls(a.status)+'\">'+esc(a.tiktok_handle)+' · '+esc(labels[a.status]||a.status)+'</div>'+(a.review_note?'<p class=\"vxc-muted\">'+esc(a.review_note)+'</p>':\"\")+(a.status!==\"approved\"?'<button class=\"vxc-btn\" data-act=\"edit-app\">Modifier ma demande</button>':\"\")+'</div>':'<div class=\"vxc-card\"><h2>Devenir ambassadeur VAlex</h2><p class=\"vxc-muted\">L’administration vérifie manuellement ton profil TikTok avant d’autoriser les participations.</p><form id=\"vxc-app\"><label class=\"vxc-field\"><span>Identifiant TikTok</span><input class=\"vxc-input\" name=\"handle\" required placeholder=\"@moncompte\"></label><label class=\"vxc-field\"><span>URL du profil</span><input class=\"vxc-input\" name=\"url\" type=\"url\" required placeholder=\"https://www.tiktok.com/@moncompte\"></label><button class=\"vxc-btn primary\">Envoyer ma demande</button></form></div>';\nconst offers=S.campaigns.filter(c=>c.status===\"open\"&&c.seller_id!==S.user.id);return box+'<div class=\"vxc-card\"><h2>Campagnes ouvertes</h2>'+(offers.length?offers.map(campaign).join(\"\"):'<div class=\"vxc-empty\">Aucune campagne ouverte pour le moment.</div>')+'</div><div class=\"vxc-card\"><h2>Mes participations</h2>'+(S.parts.length?S.parts.map(p=>'<div class=\"vxc-review\"><b>'+esc(S.campaigns.find(c=>c.id===p.campaign_id)?.title||\"Campagne\")+'</b><p class=\"vxc-muted\">'+pill(p.status)+' · '+Number(p.views_latest||0).toLocaleString(\"fr-FR\")+' vues</p><button class=\"vxc-btn\" data-act=\"video\" data-id=\"'+p.id+'\">Soumettre / modifier ma vidéo</button></div>').join(\"\"):'<div class=\"vxc-empty\">Tu n’as encore rejoint aucune campagne.</div>')+'</div>'}\nfunction seller(){const products=S.products.map(p=>'<option value=\"'+p.id+'\" data-shop-id=\"'+p.shop_id+'\">'+esc(p.title)+'</option>').join(\"\");const shops=S.shops.map(s=>'<option value=\"'+s.id+'\">'+esc(s.name)+'</option>').join(\"\");\nlet form=shops?'<form id=\"vxc-create\"><div class=\"vxc-grid\"><label class=\"vxc-field\"><span>Boutique</span><select class=\"vxc-select\" name=\"shop\">'+shops+'</select></label><label class=\"vxc-field\"><span>Produit lié (facultatif)</span><select class=\"vxc-select\" name=\"product\"><option value=\"\">Aucun produit précis</option>'+products+'</select></label><label class=\"vxc-field\" style=\"grid-column:1/-1\"><span>Titre</span><input class=\"vxc-input\" name=\"title\" required minlength=\"3\" maxlength=\"120\"></label><label class=\"vxc-field\" style=\"grid-column:1/-1\"><span>Consignes aux créateurs</span><textarea class=\"vxc-area\" name=\"brief\" required minlength=\"20\" maxlength=\"4000\"></textarea></label><label class=\"vxc-field\"><span>Date limite</span><input class=\"vxc-input\" type=\"datetime-local\" name=\"deadline\" required></label></div><label class=\"vxc-field\"><span>Image de couverture facultative</span><div class=\"vxc-media\"><img id=\"vxc-preview\" alt=\"Aperçu\" src=\"data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2758%27 height=%2758%27%3E%3Crect width=%2758%27 height=%2758%27 fill=%27%23FFF1E6%27/%3E%3C/svg%3E\"><input type=\"file\" name=\"cover\" accept=\"image/jpeg,image/png,image/webp\"></div><p class=\"vxc-help\">JPEG, PNG, WebP · 3 Mo maximum · modération VAlex avant publication.</p></label><h3>Paliers et récompenses</h3>'+TIERS.map(n=>'<div class=\"vxc-tier-form\"><input type=\"checkbox\" name=\"tier'+n+'\" '+(n===1000?'checked':\"\")+'><div><strong>'+vl(n)+'</strong><small>Seuil de '+n.toLocaleString(\"fr-FR\")+' vues</small></div><input class=\"vxc-input\" name=\"price'+n+'\" type=\"number\" min=\"1\" step=\".01\" value=\"'+(n===1?50:n===1000?250:n===10000?1500:n===100000?6000:40000)+'\" '+(n===1?'disabled':\"\")+'></div>').join(\"\")+'<div id=\"vxc-total\" class=\"vxc-summary\"></div><button type=\"submit\" class=\"vxc-btn primary\">Enregistrer le brouillon</button><p class=\"vxc-help\">Aucun débit à la création. Les fonds sont réservés à la publication.</p></form>':'<div class=\"vxc-empty\">Aucune boutique active et approuvée n’est associée à ce compte.</div>';\nconst own=S.campaigns.filter(c=>c.seller_id===S.user.id);return '<div class=\"vxc-card\"><h2>Créer une campagne</h2><p class=\"vxc-muted\">Commission VAlex : 10 %. Frais fixes de publication : 250 GDS. Maintien public obligatoire : 30 jours.</p>'+form+'</div><div class=\"vxc-card\"><h2>Mes campagnes</h2>'+(own.length?own.map(campaign).join(\"\"):'<div class=\"vxc-empty\">Aucune campagne créée.</div>')+'</div>'}\nasync function admin(){\n const D=db();\n const r=await Promise.all([\n  D.from(\"influencer_ambassador_applications\").select(\"*\").eq(\"status\",\"pending\").limit(100),\n  D.from(\"influencer_campaign_participations\").select(\"id,campaign_id,tiktok_handle,video_url,video_published_at,evidence_media_key,views_latest,influencer_campaigns(title,influencer_campaign_tiers(id,threshold_views,reward_cents,status))\").in(\"status\",[\"submitted\",\"disputed\"]).limit(100),\n  D.from(\"influencer_campaign_tiers\").select(\"id,threshold_views,reward_cents,claimed_at,winner_participation_id,influencer_campaigns(title,min_days_public)\").eq(\"status\",\"won\").limit(100)\n ]);\n for(const x of r)if(x.error)throw x.error;\n const winnerIds=r[2].data.map(t=>t.winner_participation_id).filter(Boolean);\n const winnerRows=winnerIds.length?await D.from(\"influencer_campaign_participations\").select(\"id,tiktok_handle,video_url,video_published_at,views_latest,evidence_media_key\").in(\"id\",winnerIds):{data:[],error:null};\n if(winnerRows.error)throw winnerRows.error;\n const winnerMap=Object.fromEntries((winnerRows.data||[]).map(p=>[p.id,p]));\n const apps=r[0].data.length?r[0].data.map(a=>'<div class=\"vxc-review\"><b>'+esc(a.tiktok_handle)+'</b><p class=\"vxc-muted\"><a target=\"_blank\" rel=\"noopener\" href=\"'+esc(a.profile_url)+'\">Profil TikTok</a></p><input class=\"vxc-input\" id=\"note-'+a.id+'\" placeholder=\"Note de décision\"><div class=\"vxc-actions\"><button class=\"vxc-btn primary\" data-act=\"review\" data-id=\"'+a.id+'\" data-ok=\"1\">Approuver</button><button class=\"vxc-btn\" data-act=\"review\" data-id=\"'+a.id+'\" data-ok=\"0\">Refuser</button></div></div>').join(\"\"):'<div class=\"vxc-empty\">Aucune candidature en attente.</div>';\n const submissions=r[1].data.length?r[1].data.map(p=>'<div class=\"vxc-review\"><b>'+esc(p.influencer_campaigns?.title||\"Campagne\")+'</b><p class=\"vxc-muted\">'+esc(p.tiktok_handle)+' · '+dt(p.video_published_at)+' · <a href=\"'+esc(p.video_url)+'\" target=\"_blank\" rel=\"noopener\">Ouvrir TikTok</a></p><label class=\"vxc-field\"><span>Nombre de vues constaté</span><input class=\"vxc-input\" type=\"number\" id=\"views-'+p.id+'\" value=\"'+p.views_latest+'\"></label><label class=\"vxc-field\"><span>Palier</span><select class=\"vxc-select\" id=\"tier-'+p.id+'\">'+(p.influencer_campaigns?.influencer_campaign_tiers||[]).filter(t=>t.status===\"open\").map(t=>'<option value=\"'+t.threshold_views+'\">'+vl(t.threshold_views)+' · '+money(t.reward_cents)+'</option>').join(\"\")+'</select></label><label><input type=\"checkbox\" id=\"public-'+p.id+'\" checked> Vidéo toujours publique</label><br><label><input type=\"checkbox\" id=\"owner-'+p.id+'\" checked> Propriété du compte confirmée</label><input class=\"vxc-input\" id=\"reviewnote-'+p.id+'\" placeholder=\"Note de contrôle\"><button class=\"vxc-btn primary\" data-act=\"views\" data-id=\"'+p.id+'\">Enregistrer le contrôle</button>'+(p.evidence_media_key?'<button class=\"vxc-btn\" data-act=\"evidence\" data-key=\"'+esc(p.evidence_media_key)+'\">Ouvrir la preuve privée</button>':'')+'</div>').join(\"\"):'<div class=\"vxc-empty\">Aucune vidéo en attente.</div>';\n const winners=r[2].data.length?r[2].data.map(t=>{\n  const p=winnerMap[t.winner_participation_id];\n  return '<div class=\"vxc-review\"><b>'+esc(t.influencer_campaigns?.title||\"Campagne\")+' · '+vl(t.threshold_views)+'</b><p class=\"vxc-muted\">'+money(t.reward_cents)+' · gagné le '+dt(t.claimed_at)+' · maintien public : '+(t.influencer_campaigns?.min_days_public||30)+' jours</p>'+\n   (p?'<p class=\"vxc-muted\">Gagnant : '+esc(p.tiktok_handle)+' · <a href=\"'+esc(p.video_url||\"#\")+'\" target=\"_blank\" rel=\"noopener\">Ouvrir la vidéo</a></p>':\"\")+\n   (p?.evidence_media_key?'<button class=\"vxc-btn\" data-act=\"evidence\" data-key=\"'+esc(p.evidence_media_key)+'\">Ouvrir la preuve privée</button>':\"\")+\n   '<label class=\"vxc-field\"><span>Vues vérifiées maintenant</span><input class=\"vxc-input\" id=\"payviews-'+t.id+'\" type=\"number\" min=\"0\" value=\"'+(p?.views_latest||0)+'\"></label><label><input type=\"checkbox\" id=\"paypublic-'+t.id+'\" checked> Vidéo toujours publique</label><br><label><input type=\"checkbox\" id=\"payowner-'+t.id+'\" checked> Propriété confirmée</label><input class=\"vxc-input\" id=\"paynote-'+t.id+'\" placeholder=\"Note de validation finale\"><button class=\"vxc-btn primary\" data-act=\"pay\" data-id=\"'+t.id+'\">Recontrôler et payer</button><button class=\"vxc-btn\" data-act=\"forfeit\" data-id=\"'+t.id+'\">Disqualifier et rouvrir le palier</button></div>';\n }).join(\"\"):'<div class=\"vxc-empty\">Aucun palier à payer.</div>';\n return '<div class=\"vxc-card\"><h2>Candidatures ambassadeurs</h2>'+apps+'</div><div class=\"vxc-card\"><h2>Vidéos à contrôler</h2>'+submissions+'</div><div class=\"vxc-card\"><h2>Paliers gagnés à payer</h2>'+winners+'</div>';\n}\nfunction draw(){const h=root();if(!h)return;if(!S.user){h.innerHTML='<div class=\"vxc\"><section class=\"vxc-hero\"><small>VAlex · PROGRAMME CRÉATEUR</small><h1>Défis influenceurs</h1><p>Des récompenses par paliers, vérifiées par VAlex et versées dans le portefeuille.</p></section><div class=\"vxc-note\">Connectez-vous pour accéder aux campagnes.</div><a class=\"vxc-btn primary\" href=\"#/compte\">Se connecter</a></div>';return}\nconst tabs='<div class=\"vxc-tabs\"><button data-act=\"role\" data-role=\"creator\" aria-pressed=\"'+(S.role===\"creator\")+'\">Créateur</button><button data-act=\"role\" data-role=\"seller\" aria-pressed=\"'+(S.role===\"seller\")+'\">Marchand</button>'+(S.admin?'<button data-act=\"role\" data-role=\"admin\" aria-pressed=\"'+(S.role===\"admin\")+'\">Administration</button>':\"\")+'</div>';\nh.innerHTML='<div class=\"vxc\"><section class=\"vxc-hero\"><small>VAlex · PROGRAMME CRÉATEUR</small><h1>Défis influenceurs</h1><p>Le premier créateur validé à chaque palier remporte la récompense. Toutes les données, vérifications et opérations sont enregistrées.</p></section>'+tabs+(S.role===\"creator\"?creator():S.role===\"seller\"?seller():'<div id=\"vxc-admin\"></div>')+'</div>';\nif(S.role===\"admin\")admin().then(x=>{const n=h.querySelector(\"#vxc-admin\");if(n)n.innerHTML=x}).catch(e=>{const n=h.querySelector(\"#vxc-admin\");if(n)n.innerHTML='<div class=\"vxc-note bad\">'+esc(e.message)+'</div>'});\nbind(h)}\nfunction bind(h){const app=h.querySelector(\"#vxc-app\");if(app)app.onsubmit=async e=>{e.preventDefault();const f=new FormData(app),{error}=await db().rpc(\"influencer_ambassador_apply\",{p_tiktok_handle:String(f.get(\"handle\")).replace(/^@/,\"\"),p_profile_url:f.get(\"url\")});if(error){alert(error.message);return}await refresh()};\nconst form=h.querySelector(\"#vxc-create\");if(!form)return;\nconst shopSelect=form.elements.shop,productSelect=form.elements.product;const filterProducts=()=>{Array.from(productSelect.options).forEach(o=>{if(o.value)o.hidden=o.dataset.shopId!==shopSelect.value});if(productSelect.selectedOptions[0]?.hidden)productSelect.value=\"\"};shopSelect.addEventListener(\"change\",filterProducts);filterProducts();const total=()=>{let r=0,f=0;TIERS.forEach(n=>{if(form.elements[\"tier\"+n].checked){const v=Math.round(Number(form.elements[\"price\"+n].value)*100);if(v>0){r+=v;f+=Math.ceil(v*.1)}}});h.querySelector(\"#vxc-total\").innerHTML='<div><span>Récompenses</span><b>'+money(r)+'</b></div><div><span>Commission 10 %</span><b>'+money(f)+'</b></div><div><span>Publication</span><b>250 GDS</b></div><div class=\"total\"><span>Total à réserver</span><b>'+money(r+f+25000)+'</b></div>'};\nTIERS.forEach(n=>{form.elements[\"tier\"+n].onchange=()=>{form.elements[\"price\"+n].disabled=!form.elements[\"tier\"+n].checked;total()};form.elements[\"price\"+n].oninput=total});const file=form.elements.cover,prev=h.querySelector(\"#vxc-preview\");file.onchange=()=>{if(file.files[0])prev.src=URL.createObjectURL(file.files[0])};total();\nform.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('button[type=\"submit\"]');b.disabled=true;try{const f=new FormData(form),tiers=TIERS.filter(n=>form.elements[\"tier\"+n].checked).map(n=>({threshold_views:n,reward_gourdes:Number(form.elements[\"price\"+n].value)}));if(!tiers.length||tiers.some(t=>t.reward_gourdes<=0))throw Error(\"Choisissez au moins un palier avec une récompense positive.\");const deadline=new Date(f.get(\"deadline\"));if(!Number.isFinite(deadline.getTime()))throw Error(\"Date limite invalide.\");let coverAsset=null,coverPath=null,cover=f.get(\"cover\");if(cover&&cover.size){if(cover.size>3*1024*1024)throw Error(\"Image trop volumineuse (3 Mo maximum).\");const ext=({\"image/jpeg\":\"jpg\",\"image/png\":\"png\",\"image/webp\":\"webp\"})[cover.type];if(!ext)throw Error(\"Format de couverture non accepté.\");coverPath=S.user.id+\"/challenges/\"+crypto.randomUUID()+\".\"+ext;const claim=await db().rpc(\"storage_claim\",{p_shop:f.get(\"shop\"),p_product:null,p_bucket:\"media-staging\",p_path:coverPath,p_mime:cover.type,p_bytes:cover.size,p_sha256:null,p_width:null,p_height:null,p_duration_seconds:null});if(claim.error)throw claim.error;coverAsset=claim.data;const up=await db().storage.from(\"media-staging\").upload(coverPath,cover,{contentType:cover.type,upsert:false});if(up.error){await db().rpc(\"storage_release\",{p_asset:coverAsset,p_reason:\"Échec du téléversement de couverture\",p_status:\"deleted\"});throw up.error}const publish=await db().rpc(\"storage_set_publish_bucket\",{p_asset:coverAsset,p_bucket:\"product-images\"});if(publish.error){await db().storage.from(\"media-staging\").remove([coverPath]);await db().rpc(\"storage_release\",{p_asset:coverAsset,p_reason:\"Échec de préparation de la couverture\",p_status:\"deleted\"});throw publish.error}}const {error}=await db().rpc(\"influencer_campaign_create\",{p_shop:f.get(\"shop\"),p_title:f.get(\"title\"),p_brief:f.get(\"brief\"),p_deadline:deadline.toISOString(),p_product:f.get(\"product\")||null,p_cover_media_asset:coverAsset,p_tiers:tiers});if(error){if(coverAsset){await db().storage.from(\"media-staging\").remove([coverPath]);await db().rpc(\"storage_release\",{p_asset:coverAsset,p_reason:\"Échec de création de la campagne\",p_status:\"deleted\"})}throw error}await refresh();S.role=\"seller\";draw()}catch(err){alert(err.message||String(err));b.disabled=false}}}\nasync function refresh(){try{await load();draw()}catch(e){const h=root();if(h)h.innerHTML='<div class=\"vxc\"><div class=\"vxc-note bad\">'+esc(e.message||String(e))+'</div></div>'}}\nasync function act(b){const D=db(),a=b.dataset.act,id=b.dataset.id;if(a===\"role\"){S.role=b.dataset.role;draw();return}if(a===\"edit-app\"){S.application=null;draw();return}\nif(a===\"detail\"){const c=S.campaigns.find(x=>x.id===id);if(!c)return;let tiers=(c.influencer_campaign_tiers||[]).slice().sort((x,y)=>x.threshold_views-y.threshold_views),p=S.parts.find(x=>x.campaign_id===id),html='<div class=\"vxc-card\" id=\"vxc-detail\"><button class=\"vxc-btn\" data-act=\"back\">← Retour</button><h2>'+esc(c.title)+'</h2><p class=\"vxc-muted\">'+esc(c.shops?.name||\"VAlex\")+' · échéance '+dt(c.deadline_at)+'</p><p>'+esc(c.brief)+'</p><table class=\"vxc-table\"><tr><th>Palier</th><th>Récompense</th><th>État</th></tr>'+tiers.map(t=>'<tr><td>'+vl(t.threshold_views)+'</td><td>'+money(t.reward_cents)+'</td><td>'+pill(t.status)+'</td></tr>').join(\"\")+'</table>';\nif(p)html+='<div class=\"vxc-note '+cls(p.status)+'\">Votre participation : '+esc(labels[p.status]||p.status)+' · '+p.views_latest+' vues</div><button class=\"vxc-btn\" data-act=\"video\" data-id=\"'+p.id+'\">Soumettre / modifier la vidéo</button>';\nelse if(c.status===\"open\"&&c.seller_id!==S.user.id&&S.application?.status===\"approved\")html+='<button class=\"vxc-btn primary\" data-act=\"join\" data-id=\"'+c.id+'\">Rejoindre la campagne</button>'; else if(c.status===\"open\"&&c.seller_id!==S.user.id)html+='<div class=\"vxc-note\">Soumets d’abord ta candidature d’ambassadeur et attends son approbation pour participer.</div>';\nif(c.seller_id===S.user.id&&c.status===\"draft\")html+='<button class=\"vxc-btn primary\" data-act=\"publish\" data-id=\"'+id+'\">Publier et réserver</button>';\nif(c.seller_id===S.user.id&&c.status===\"open\")html+='<button class=\"vxc-btn\" data-act=\"close\" data-id=\"'+id+'\">Clôturer et libérer le solde</button>';\nif(c.seller_id===S.user.id){const ps=S.campaignParticipants.filter(x=>x.campaign_id===c.id);html+='<h3>Participants (' + ps.length + ')</h3>'+(ps.length?ps.map(x=>'<div class=\"vxc-review\"><b>'+esc(x.tiktok_handle)+'</b><p class=\"vxc-muted\">'+pill(x.status)+' · '+Number(x.views_latest||0).toLocaleString(\"fr-FR\")+' vues · '+(x.views_checked_at?dt(x.views_checked_at):\"Pas encore contrôlé\")+'</p>'+(x.video_url?'<a href=\"'+esc(x.video_url)+'\" target=\"_blank\" rel=\"noopener\">Voir la vidéo TikTok</a>':\"Vidéo non soumise\")+(x.review_note?'<p class=\"vxc-muted\">'+esc(x.review_note)+'</p>':\"\")+'</div>').join(\"\"):'<div class=\"vxc-empty\">Aucun créateur n’a encore rejoint cette campagne.</div>')}\nhtml+='</div>';const old=root().querySelector(\"#vxc-detail\");if(old)old.remove();root().querySelector(\".vxc\").insertAdjacentHTML(\"beforeend\",html);return}\nif(a===\"back\"){b.closest(\"#vxc-detail\")?.remove();return}\nif(a===\"join\"||a===\"publish\"){b.disabled=true;const {error}=await D.rpc(a===\"join\"?\"influencer_campaign_apply\":\"influencer_campaign_publish\",a===\"join\"?{p_campaign:id}:{p_campaign:id});if(error){alert(error.message);b.disabled=false;return}await refresh();return}\nif(a===\"close\"){if(!confirm(\"Clôturer et libérer le solde non utilisé ?\"))return;b.disabled=true;const {error}=await D.rpc(\"influencer_campaign_close\",{p_campaign:id});if(error){alert(error.message);b.disabled=false;return}await refresh();return}\nif(a===\"video\"){const p=S.parts.find(x=>x.id===id);if(!p)return;const url=prompt(\"Lien public de la vidéo TikTok :\",p.video_url||\"\");if(!url)return;const published=prompt(\"Date de publication (AAAA-MM-JJ) :\",p.video_published_at||new Date().toISOString().slice(0,10));if(!published)return;if(!confirm(\"As-tu activé la déclaration de partenariat rémunéré sur TikTok ?\"))return;let evidence=null;if(confirm(\"Joindre une capture d’écran de preuve ?\")){const i=document.createElement(\"input\");i.type=\"file\";i.accept=\"image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime\";i.click();const f=await new Promise(r=>{i.onchange=()=>r(i.files?.[0]||null);i.addEventListener(\"cancel\",()=>r(null),{once:true})});if(f){const max=f.type.startsWith(\"video/\")?30:3;if(f.size>max*1024*1024)throw Error(\"La preuve dépasse la limite de \"+max+\" Mo.\");evidence=(await upload(f,\"challenge-evidence\",\"private\")).key}}b.disabled=true;const {error}=await D.rpc(\"influencer_campaign_submit\",{p_participation:id,p_video_url:url,p_video_published_at:new Date(published).toISOString(),p_paid_partnership:true,p_evidence_media_key:evidence});if(error){alert(error.message);b.disabled=false;return}await refresh();return}\nif(a===\"review\"){b.disabled=true;const note=root().querySelector(\"#note-\"+id)?.value||null;const {error}=await D.rpc(\"influencer_ambassador_review\",{p_application:id,p_approved:b.dataset.ok===\"1\",p_note:note});if(error){alert(error.message);b.disabled=false;return}await refresh();return}\nif(a===\"views\"){const views=Number(root().querySelector(\"#views-\"+id)?.value),tier=Number(root().querySelector(\"#tier-\"+id)?.value),pub=!!root().querySelector(\"#public-\"+id)?.checked,owner=!!root().querySelector(\"#owner-\"+id)?.checked,note=root().querySelector(\"#reviewnote-\"+id)?.value||null;if(!Number.isInteger(views)||views<0||!tier){alert(\"Nombre de vues ou palier invalide.\");return}b.disabled=true;const {data,error}=await D.rpc(\"influencer_campaign_admin_record_views\",{p_participation:id,p_threshold_views:tier,p_views:views,p_is_public:pub,p_owner_matches:owner,p_note:note});if(error){alert(error.message);b.disabled=false;return}alert(\"Contrôle enregistré : \"+data);await refresh();return}\nif(a===\"evidence\"){const token=await bearer();const win=window.open(\"about:blank\",\"_blank\");const r=await fetch(\"/media/challenges/\"+encodeURIComponent(b.dataset.key),{headers:{authorization:\"Bearer \"+token}});if(!r.ok){if(win)win.close();throw Error(\"La preuve privée est inaccessible.\");}const u=URL.createObjectURL(await r.blob());if(win)win.location=u;else window.location=u;return}\nif(a===\"pay\"){const views=Number(root().querySelector(\"#payviews-\"+id)?.value),pub=!!root().querySelector(\"#paypublic-\"+id)?.checked,owner=!!root().querySelector(\"#payowner-\"+id)?.checked,note=root().querySelector(\"#paynote-\"+id)?.value||null;if(!Number.isInteger(views)||views<0){alert(\"Nombre de vues invalide.\");return}if(!confirm(\"Confirmer le contrôle actuel de la vidéo et le paiement si toutes les conditions sont remplies ?\"))return;b.disabled=true;const {data,error}=await D.rpc(\"influencer_campaign_admin_pay_tier\",{p_tier:id,p_views:views,p_is_public:pub,p_owner_matches:owner,p_note:note});if(error){alert(error.message);b.disabled=false;return}alert(data.message||(\"Paiement : \"+data.status));await refresh();return}\nif(a===\"forfeit\"){const reason=prompt(\"Motif obligatoire de disqualification (au moins 10 caractères) :\");if(!reason||reason.trim().length<10){alert(\"Motif trop court. Aucun changement effectué.\");return}if(!confirm(\"Disqualifier ce gagnant et rouvrir le palier pour les autres participants ?\"))return;b.disabled=true;const {data,error}=await D.rpc(\"influencer_campaign_admin_forfeit_tier\",{p_tier:id,p_reason:reason.trim()});if(error){alert(error.message);b.disabled=false;return}alert(\"Palier rouvert : \"+data);await refresh()}}\ndocument.addEventListener(\"click\",e=>{const b=e.target.closest(\"[data-act]\");if(b)act(b).catch(x=>alert(x.message||String(x)))});\nfunction dispatch(){const p=(location.hash||\"\").replace(/^#\\/?/,\"\").split(/[/?]/)[0].toLowerCase();if(ROUTES.includes(p))refresh()}\nif(!document.getElementById(\"vxc-tier-style\")){const s=document.createElement(\"style\");s.id=\"vxc-tier-style\";s.textContent=css;document.head.appendChild(s)}\nwindow.addEventListener(\"hashchange\",dispatch);if(document.readyState===\"loading\")document.addEventListener(\"DOMContentLoaded\",dispatch,{once:true});else dispatch();\n})();";
const VALEX_SW_SOURCE="// VAlex - service worker PWA.\n//\n// Deux responsabilites distinctes :\n//   1. cache offline du shell et des assets statiques uniquement ;\n//   2. affichage des notifications push recues du serveur.\n//\n// Aucune reponse utilisateur (auth, REST, profil, commande, paiement, wallet,\n// message, notification privee, KYC) n'entre dans le cache. Aucun contenu de\n// notification n'est invente : sans charge utile, un texte neutre s'affiche.\n\n// Invalidation explicite du cache précédent (v53 : intégration VAlex Chat v2).\nconst CACHE = \"valex-static-v54\";\nconst PUBLIC_IMAGE_CACHE = \"valex-public-images-v2\";\nconst PUBLIC_IMAGE_CACHE_LIMIT = 60;\nconst PUBLIC_IMAGE_MAX_BYTES = 1000000;\nconst PUBLIC_MEDIA_ORIGIN = \"https://amigpgmtbyfobbcjlave.supabase.co\";\nconst PUBLIC_MEDIA_PATH = /^\\/storage\\/v1\\/(?:object|render\\/image)\\/public\\/(?:product-images|shop-logos)\\//;\nconst R2_PUBLIC_IMAGE_PATH = /^\\/media\\/(?:images|avatars)\\//;\nconst OFFLINE_SHELL = \"/\";\n\nconst PRECACHE = [\n  \"/\",\n  \"/manifest.json\",\n  \"/icon-192.png\",\n  \"/icon-512.png\",\n  \"/favicon-32.png\",\n  \"/ads-core.mjs\",\n  \"/ads.js\",\n  \"/pwa.js?v=20261211-force-update\",\n  \"/push-core.mjs\",\n  \"/push.js?v=20261214-subscription-recovery1\",\n  \"/locale.js\",\n  \"/account-programs.js?v=20261215-negotiation2\",\n  \"/influencer-challenges.js?v=20261211-tiered1\",\n  \"/account-security.js\",\n  \"/partner-dashboard.js?v=20261215-negotiation2\",\n  \"/partner-dashboard.css?v=20261215-negotiation2\",\n  \"/loading-animations.css?v=20261210-4\",\n  \"/loading-animations.js?v=20261210-4\",\n  \"/navigation-haitienne.css?v=20261211-1\",\n  \"/navigation-haitienne.js?v=20261211-1\",\n  \"/account-messaging.css?v=20261211-5\",\n  \"/chat-viewport.js?v=20261211-2\",\n  \"/chat-v2.js?v=20261215-1\",\n  \"/chat-v2.css?v=20261215-1\",\n  \"/video-upload.js?v=20261214-progress1\",\n  \"/video-upload.css?v=20261214-progress1\",\n  \"/moncash.svg\",\n  \"/natcash.svg\",\n];\n\nconst STATIC_EXT = /\\.(?:js|mjs|css|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf|json)$/i;\n\nself.addEventListener(\"install\", (event) => {\n  event.waitUntil((async () => {\n    const cache = await caches.open(CACHE);\n    await Promise.allSettled(\n      PRECACHE.map((path) => cache.add(new Request(path, { cache: \"reload\" }))),\n    );\n    await self.skipWaiting();\n  })());\n});\n\nself.addEventListener(\"activate\", (event) => {\n  event.waitUntil((async () => {\n    const keys = await caches.keys();\n    await Promise.all(\n      keys\n        .filter((key) => key.startsWith(\"valex-\") && key !== CACHE && key !== PUBLIC_IMAGE_CACHE)\n        .map((key) => caches.delete(key)),\n    );\n    await self.clients.claim();\n  })());\n});\n\nself.addEventListener(\"message\", (event) => {\n  if (event.data && event.data.type === \"SKIP_WAITING\") {\n    self.skipWaiting();\n  }\n});\n\nself.addEventListener(\"fetch\", (event) => {\n  const request = event.request;\n  if (request.method !== \"GET\") return;\n\n  let url;\n  try {\n    url = new URL(request.url);\n  } catch (_) {\n    return;\n  }\n  // Public approved photos only: keep a small offline cache for weak mobile connections.\n  // Private staging, signed URLs, API responses and user data are never cached here.\n  if (\n    ((url.origin === PUBLIC_MEDIA_ORIGIN && PUBLIC_MEDIA_PATH.test(url.pathname)) ||\n      (url.origin === self.location.origin && R2_PUBLIC_IMAGE_PATH.test(url.pathname))) &&\n    !url.searchParams.has(\"token\") &&\n    !request.headers.has(\"authorization\")\n  ) {\n    event.respondWith((async () => {\n      const cache = await caches.open(PUBLIC_IMAGE_CACHE);\n      const cached = await cache.match(request);\n      const refresh = fetch(request).then(async (response) => {\n        const type = response.headers.get(\"content-type\") || \"\";\n        const control = response.headers.get(\"cache-control\") || \"\";\n        const size = Number(response.headers.get(\"content-length\") || 0);\n        if (\n          response.ok &&\n          /^image\\/(?:jpeg|png|webp|gif|avif)(?:;|$)/i.test(type) &&\n          size > 0 &&\n          size <= PUBLIC_IMAGE_MAX_BYTES &&\n          !/no-store|private/i.test(control)\n        ) {\n          try {\n            await cache.put(request, response.clone());\n            const keys = await cache.keys();\n            if (keys.length > PUBLIC_IMAGE_CACHE_LIMIT) await cache.delete(keys[0]);\n          } catch (_) {\n            // A storage quota failure must never prevent the online image from displaying.\n          }\n        }\n        return response;\n      });\n      if (cached) {\n        event.waitUntil(refresh.catch(() => {}));\n        return cached;\n      }\n      try {\n        return await refresh;\n      } catch (_) {\n        return new Response(\"\", { status: 504 });\n      }\n    })());\n    return;\n  }\n\n  if (url.origin !== self.location.origin) return;\n  if (url.pathname === \"/sw.js\") return;\n\n  // Always fetch the live AI hub modules; conversation UI and auth rules must not be stale.\n  if (url.pathname === \"/agent.js\" || url.pathname === \"/agent-hub.js\" || url.pathname === \"/ai-hub.js\") {\n    event.respondWith(fetch(new Request(request, { cache: \"no-store\" })));\n    return;\n  }\n\n  // Navigation : reseau d'abord, shell en cache seulement hors ligne.\n  if (request.mode === \"navigate\") {\n    event.respondWith((async () => {\n      try {\n        return await fetch(request);\n      } catch (_) {\n        const cache = await caches.open(CACHE);\n        const shell = await cache.match(OFFLINE_SHELL);\n        if (shell) return shell;\n        return new Response(\"Hors ligne\", {\n          status: 503,\n          headers: { \"content-type\": \"text/plain; charset=utf-8\" },\n        });\n      }\n    })());\n    return;\n  }\n\n  // Assets statiques : cache d'abord, mise a jour en arriere-plan.\n  if (!STATIC_EXT.test(url.pathname)) return;\n  event.respondWith((async () => {\n    const cache = await caches.open(CACHE);\n    const hit = await cache.match(request);\n    const network = fetch(request)\n      .then((response) => {\n        const control = response.headers.get(\"cache-control\") || \"\";\n        if (\n          response.ok &&\n          response.type === \"basic\" &&\n          !/no-store|private/i.test(control)\n        ) {\n          cache.put(request, response.clone());\n        }\n        return response;\n      })\n      .catch(() => null);\n    event.waitUntil(network.catch(() => {}));\n    if (hit) return hit;\n    const response = await network;\n    return response || new Response(\"\", { status: 504 });\n  })());\n});\n\n// --- Notifications push ------------------------------------------------\nconst FALLBACK_TITLE = \"VAlex Boutique\";\nconst FALLBACK_BODY = \"Nouvelle notification.\";\nconst MAX_TITLE = 120;\nconst MAX_BODY = 500;\nconst MAX_TAG = 64;\n\nfunction cleanText(value, max) {\n  return String(value ?? \"\")\n    .replace(/[\\u0000-\\u001f\\u007f]/g, \" \")\n    .replace(/\\s+/g, \" \")\n    .trim()\n    .slice(0, max);\n}\n\nfunction sameSiteUrl(value) {\n  try {\n    const url = new URL(String(value || \"/\"), self.location.origin);\n    if (url.origin !== self.location.origin) return \"/\";\n    return url.pathname + url.search + url.hash;\n  } catch (_) {\n    return \"/\";\n  }\n}\n\nself.addEventListener(\"push\", (event) => {\n  let payload = {};\n  try {\n    payload = event.data ? event.data.json() : {};\n  } catch (_) {\n    payload = {};\n  }\n  if (!payload || typeof payload !== \"object\" || Array.isArray(payload)) {\n    payload = {};\n  }\n\n  const data = payload.data && typeof payload.data === \"object\" ? payload.data : {};\n  const title = cleanText(payload.title, MAX_TITLE) || FALLBACK_TITLE;\n  const body = cleanText(payload.body, MAX_BODY) || FALLBACK_BODY;\n  const tag = cleanText(data.tag || payload.tag, MAX_TAG) || \"valex\";\n  const target = sameSiteUrl(data.url || payload.url || \"/\");\n\n  event.waitUntil(self.registration.showNotification(title, {\n    body,\n    tag,\n    icon: \"/icon-192.png\",\n    badge: \"/favicon-32.png\",\n    data: { url: target },\n  }));\n});\n\nself.addEventListener(\"notificationclick\", (event) => {\n  event.notification.close();\n  const target = sameSiteUrl(event.notification.data && event.notification.data.url);\n\n  event.waitUntil((async () => {\n    const windows = await self.clients.matchAll({\n      type: \"window\",\n      includeUncontrolled: true,\n    });\n    for (const client of windows) {\n      try {\n        const url = new URL(client.url);\n        if (url.origin !== self.location.origin) continue;\n        await client.focus();\n        if (\"navigate\" in client) await client.navigate(target);\n        return;\n      } catch (_) {\n        // Fenetre disparue : on continue avec les autres.\n      }\n    }\n    if (self.clients.openWindow) await self.clients.openWindow(target);\n  })());\n});\n";

/* R2 video pipeline: Supabase stores ownership/moderation metadata; video bytes live in R2. */
const R2_VIDEO_PATH_RE = /^[0-9a-f-]{36}\/r2-[0-9a-f-]{36}\.(?:mp4|webm|mov)$/i;
const R2_VIDEO_MIME = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const R2_VIDEO_EXT = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

function r2SecureHeaders(input) {
  const headers = new Headers(input || {});
  for (const [key, value] of Object.entries(SEC)) headers.set(key, value);
  headers.set("x-content-type-options", "nosniff");
  return headers;
}
function r2Json(data, status = 200) {
  const headers = r2SecureHeaders({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  return new Response(JSON.stringify(data), { status, headers });
}
function isR2VideoPath(path) {
  return R2_VIDEO_PATH_RE.test(String(path || ""));
}
async function r2Select(identity, table, filters, select) {
  const params = new URLSearchParams({ select: select || "*" });
  for (const [key, value] of Object.entries(filters || {})) params.set(key, value);
  const response = await fetch(SB + "/rest/v1/" + table + "?" + params.toString(), {
    headers: { apikey: KEY, authorization: identity.authorization, accept: "application/json" }
  });
  if (!response.ok) throw new Error("media_metadata_lookup_failed");
  const rows = await response.json();
  return Array.isArray(rows) ? (rows[0] || null) : null;
}
async function r2CanManage(identity, row) {
  const ownerId = row && (row.uploaded_by || row.user_id);
  if (ownerId === identity.user.id) return true;
  try {
    const headers = { apikey: KEY, authorization: identity.authorization, "content-type": "application/json" };
    const [roleResponse, aalResponse] = await Promise.all([
      fetch(SB + "/rest/v1/rpc/current_staff_role", { method: "POST", headers, body: "{}" }),
      fetch(SB + "/rest/v1/rpc/current_aal", { method: "POST", headers, body: "{}" })
    ]);
    if (!roleResponse.ok || !aalResponse.ok) return false;
    const [role, aal] = await Promise.all([roleResponse.json(), aalResponse.json()]);
    return ["owner", "admin", "moderator"].includes(String(role || "")) && aal === "aal2";
  } catch (_) { return false; }
}
function r2VideoKey(stage, path) {
  return "videos/" + stage + "/" + path;
}
async function r2LoadVideoRecord(identity, kind, id) {
  if (kind === "asset") {
    return r2Select(identity, "media_assets", { id: "eq." + id, kind: "eq.video" },
      "id,shop_id,product_id,uploaded_by,bucket,storage_path,mime,bytes,kind,status,publish_bucket,deleted_at");
  }
  return r2Select(identity, "video_posts", { id: "eq." + id },
    "id,user_id,storage_path,moderation_status,moderation_categories,title,caption,category");
}
async function r2CheckObjectOwner(object, row, kind, id) {
  const meta = object && object.customMetadata || {};
  const owner = kind === "asset" ? row.uploaded_by : row.user_id;
  return meta.visibility === "private" && meta.ownerId === owner &&
    (kind === "asset" ? meta.assetId === id && meta.scope === "product-video" :
      meta.postId === id && meta.scope === "video-post");
}
async function r2ServeObject(request, object, options = {}) {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("accept-ranges", "bytes");
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-disposition", "inline");
  headers.set("cache-control", options.public
    ? "public, max-age=31536000, immutable"
    : "private, no-store");
  const range = request.headers.get("range");
  let status = 200;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) return r2Json({ error: "invalid_range" }, 416);
    let start, end;
    if (match[1] === "") {
      const suffix = Number(match[2]);
      if (!Number.isSafeInteger(suffix) || suffix <= 0) return r2Json({ error: "invalid_range" }, 416);
      start = Math.max(0, object.size - suffix);
      end = object.size - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === "" ? object.size - 1 : Number(match[2]);
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= object.size) {
      const invalid = r2SecureHeaders({ "content-range": "bytes */" + object.size, "cache-control": "no-store" });
      return new Response(null, { status: 416, headers: invalid });
    }
    end = Math.min(end, object.size - 1);
    const length = end - start + 1;
    const partial = await options.bucket.get(options.key, { range: { offset: start, length } });
    if (!partial) return r2Json({ error: "video_not_found" }, 404);
    partial.writeHttpMetadata(headers);
    headers.set("content-range", "bytes " + start + "-" + end + "/" + object.size);
    headers.set("content-length", String(length));
    status = 206;
    return new Response(request.method === "HEAD" ? null : partial.body, { status, headers: r2SecureHeaders(headers) });
  }
  headers.set("content-length", String(object.size));
  return new Response(request.method === "HEAD" ? null : object.body, { status, headers: r2SecureHeaders(headers) });
}
async function r2VideoHandler(request, env, url) {
  if (!env.MEDIA_BUCKET) return r2Json({ error: "r2_not_configured" }, 503);

  if (url.pathname.startsWith("/media/videos/")) {
    if (request.method !== "GET" && request.method !== "HEAD") return r2Json({ error: "method_not_allowed" }, 405);
    let path = "";
    try { path = decodeURIComponent(url.pathname.slice("/media/videos/".length)); } catch (_) {}
    if (!isR2VideoPath(path)) return r2Json({ error: "video_not_found" }, 404);
    const key = r2VideoKey("public", path);
    const object = await env.MEDIA_BUCKET.get(key);
    if (!object || object.customMetadata?.visibility !== "public" ||
        !["product-video", "video-post"].includes(object.customMetadata?.scope)) {
      return r2Json({ error: "video_not_found" }, 404);
    }
    return r2ServeObject(request, object, { public: true, bucket: env.MEDIA_BUCKET, key });
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== "https://valexboutique.store") return r2Json({ error: "origin_not_allowed" }, 403);
  const identity = await mediaIdentity(request);
  if (!identity) return r2Json({ error: "session_required" }, 401);

  if (url.pathname === "/api/media/video/upload") {
    if (request.method !== "POST") return r2Json({ error: "method_not_allowed" }, 405);
    const mediaId = String(request.headers.get("x-media-id") || "");
    const kind = String(request.headers.get("x-media-kind") || "");
    const type = String(request.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    const size = Number(request.headers.get("x-file-size") || request.headers.get("content-length") || 0);
    if (!/^[0-9a-f-]{36}$/i.test(mediaId) || !["asset", "post"].includes(kind)) return r2Json({ error: "invalid_video_reference" }, 400);
    if (!R2_VIDEO_MIME.has(type)) return r2Json({ error: "unsupported_video_type" }, 415);
    if (!Number.isSafeInteger(size) || size < 1 || size > 30 * 1024 * 1024) return r2Json({ error: "video_size_invalid" }, 413);
    const row = await r2LoadVideoRecord(identity, kind, mediaId);
    if (!row) return r2Json({ error: "video_record_not_found" }, 404);
    const path = String(row.storage_path || "");
    const ownerId = kind === "asset" ? row.uploaded_by : row.user_id;
    if (ownerId !== identity.user.id || !isR2VideoPath(path) || path.split("/")[0] !== identity.user.id) {
      return r2Json({ error: "video_owner_or_path_invalid" }, 403);
    }
    if (kind === "asset") {
      if (row.bucket !== "video-staging" || row.status !== "pending" || row.deleted_at ||
          Number(row.bytes) !== size || String(row.mime || "").toLowerCase() !== type) {
        return r2Json({ error: "video_claim_invalid" }, 409);
      }
    } else if (row.moderation_status !== "pending") {
      return r2Json({ error: "video_post_not_pending" }, 409);
    }
    const expectedExtension = R2_VIDEO_EXT[type];
    if (!path.toLowerCase().endsWith("." + expectedExtension)) return r2Json({ error: "video_extension_mismatch" }, 415);
    const key = r2VideoKey("staging", path);
    if (await env.MEDIA_BUCKET.head(key)) return r2Json({ error: "video_already_uploaded" }, 409);
    if (!request.body) return r2Json({ error: "video_body_missing" }, 400);
    let actualBytes = 0;
    const limitedBody = request.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        actualBytes += chunk.byteLength;
        if (actualBytes > size || actualBytes > 30 * 1024 * 1024) throw new Error("R2_VIDEO_SIZE_LIMIT");
        controller.enqueue(chunk);
      }
    }));
    try {
      await env.MEDIA_BUCKET.put(key, limitedBody, {
        httpMetadata: { contentType: type, cacheControl: "private, no-store" },
        customMetadata: {
          ownerId, visibility: "private", scope: kind === "asset" ? "product-video" : "video-post",
          assetId: kind === "asset" ? mediaId : "", postId: kind === "post" ? mediaId : "",
          uploadedAt: new Date().toISOString()
        }
      });
    } catch (error) {
      console.error("[VALEX_R2_VIDEO_UPLOAD]", error && (error.stack || error.message) || String(error));
      const tooLarge = error && error.message === "R2_VIDEO_SIZE_LIMIT";
      return r2Json({ error: tooLarge ? "video_size_exceeded" : "r2_upload_failed" }, tooLarge ? 413 : 502);
    }
    if (actualBytes !== size) {
      await env.MEDIA_BUCKET.delete(key);
      return r2Json({ error: "video_size_mismatch" }, 400);
    }
    return r2Json({ key, size: actualBytes, contentType: type, visibility: "private" }, 201);
  }

  if (url.pathname === "/api/media/video/preview") {
    if (request.method !== "GET" && request.method !== "HEAD") return r2Json({ error: "method_not_allowed" }, 405);
    const id = url.searchParams.get("assetId") || "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) return r2Json({ error: "invalid_asset_id" }, 400);
    const row = await r2LoadVideoRecord(identity, "asset", id);
    if (!row || row.bucket !== "video-staging" || !["pending", "quarantined"].includes(row.status) ||
        !isR2VideoPath(row.storage_path) || !(await r2CanManage(identity, row))) return r2Json({ error: "preview_forbidden" }, 403);
    const key = r2VideoKey("staging", row.storage_path);
    const object = await env.MEDIA_BUCKET.get(key);
    if (!object || !(await r2CheckObjectOwner(object, row, "asset", id))) return r2Json({ error: "video_not_found" }, 404);
    return r2ServeObject(request, object, { bucket: env.MEDIA_BUCKET, key });
  }

  if (url.pathname === "/api/media/video/download" || url.pathname === "/api/media/video/publish" ||
      url.pathname === "/api/media/video/delete") {
    if (request.method !== "POST") return r2Json({ error: "method_not_allowed" }, 405);
    let body = {};
    try { body = await request.json(); } catch (_) { return r2Json({ error: "invalid_json" }, 400); }
    const assetId = typeof body.assetId === "string" ? body.assetId : "";
    const postId = typeof body.postId === "string" ? body.postId : "";
    if (!!assetId === !!postId) return r2Json({ error: "provide_one_video_identifier" }, 400);
    const kind = assetId ? "asset" : "post";
    const id = assetId || postId;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return r2Json({ error: "invalid_video_identifier" }, 400);
    const row = await r2LoadVideoRecord(identity, kind, id);
    if (!row || !isR2VideoPath(row.storage_path) || !(await r2CanManage(identity, row))) {
      return r2Json({ error: "video_not_accessible" }, 403);
    }
    const stagingKey = r2VideoKey("staging", row.storage_path);
    const publicKey = r2VideoKey("public", row.storage_path);

    if (url.pathname === "/api/media/video/download") {
      const valid = kind === "asset"
        ? row.bucket === "video-staging" && ["pending", "quarantined"].includes(row.status)
        : row.moderation_status === "pending" ||
          (row.moderation_status === "quarantined" && Array.isArray(row.moderation_categories) &&
            row.moderation_categories.includes("technical_review"));
      if (!valid) return r2Json({ error: "video_not_pending" }, 409);
      const object = await env.MEDIA_BUCKET.get(stagingKey);
      if (!object || !(await r2CheckObjectOwner(object, row, kind, id))) return r2Json({ error: "video_not_found" }, 404);
      return r2ServeObject(request, object, { bucket: env.MEDIA_BUCKET, key: stagingKey });
    }

    if (url.pathname === "/api/media/video/publish") {
      const valid = kind === "asset"
        ? row.bucket === "product-videos-public" && row.status === "approved" && row.kind === "video"
        : row.moderation_status === "published";
      if (!valid) return r2Json({ error: "video_not_approved" }, 409);
      const existing = await env.MEDIA_BUCKET.get(publicKey);
      if (existing && existing.customMetadata?.visibility === "public" && await r2CheckObjectOwner(
        { customMetadata: { ...existing.customMetadata, visibility: "private" } }, row, kind, id
      )) return r2Json({ status: "published", idempotent: true, url: "/media/videos/" + row.storage_path });
      const object = await env.MEDIA_BUCKET.get(stagingKey);
      if (!object || !(await r2CheckObjectOwner(object, row, kind, id))) return r2Json({ error: "staged_video_not_found" }, 404);
      const meta = object.customMetadata || {};
      await env.MEDIA_BUCKET.put(publicKey, object.body, {
        httpMetadata: { contentType: object.httpMetadata?.contentType || (String(row.mime || "").toLowerCase() || "video/mp4"),
          cacheControl: "public, max-age=31536000, immutable" },
        customMetadata: { ...meta, visibility: "public", publishedAt: new Date().toISOString() }
      });
      try { await env.MEDIA_BUCKET.delete(stagingKey); }
      catch (error) { console.error("[VALEX_R2_VIDEO_STAGE_CLEANUP]", error && (error.message || error) || String(error)); }
      return r2Json({ status: "published", url: "/media/videos/" + row.storage_path });
    }

    const staging = await env.MEDIA_BUCKET.get(stagingKey);
    const published = await env.MEDIA_BUCKET.get(publicKey);
    const expectedOwner = kind === "asset" ? row.uploaded_by : row.user_id;
    for (const object of [staging, published]) {
      if (object && object.customMetadata?.ownerId !== expectedOwner) return r2Json({ error: "video_owner_mismatch" }, 403);
    }
    if (staging) await env.MEDIA_BUCKET.delete(stagingKey);
    if (published) await env.MEDIA_BUCKET.delete(publicKey);
    return r2Json({ status: "deleted" });
  }

  return r2Json({ error: "not_found" }, 404);
}


/* R2 product/shop images and avatars: media bytes never enter Supabase Storage. */
const R2_IMAGE_PATH_RE = /^[0-9a-f-]{36}\/r2-[0-9a-f-]{36}\.(?:jpe?g|png|webp|avif)$/i;
const R2_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
function isR2ImagePath(path) {
  return R2_IMAGE_PATH_RE.test(String(path || ""));
}
function r2ImageKey(stage, path) {
  return "images/" + stage + "/" + path;
}
async function r2CanManageImage(identity, row) {
  if (!identity || !row) return false;
  if (row.uploaded_by === identity.user.id) return true;
  if (row.shop_id) {
    try {
      const response = await fetch(SB + "/rest/v1/rpc/owns_shop", {
        method: "POST",
        headers: { apikey: KEY, authorization: identity.authorization, "content-type": "application/json" },
        body: JSON.stringify({ s: row.shop_id })
      });
      if (response.ok && (await response.json()) === true) return true;
    } catch (_) {}
  }
  return r2CanManage(identity, row);
}
async function r2LoadImageRecord(identity, assetId) {
  return r2Select(identity, "media_assets", { id: "eq." + assetId, kind: "eq.image" },
    "id,shop_id,product_id,uploaded_by,bucket,storage_path,mime,bytes,kind,status,publish_bucket,deleted_at");
}
async function r2CheckImageOwner(object, row, assetId) {
  const meta = object && object.customMetadata || {};
  return meta.visibility === "private" && meta.ownerId === row.uploaded_by &&
    meta.assetId === assetId && meta.scope === "product-image";
}
async function r2ImageHandler(request, env, url) {
  if (!env.MEDIA_BUCKET) return r2Json({ error: "r2_not_configured" }, 503);

  if (url.pathname.startsWith("/media/images/")) {
    if (request.method !== "GET" && request.method !== "HEAD") return r2Json({ error: "method_not_allowed" }, 405);
    let path = "";
    try { path = decodeURIComponent(url.pathname.slice("/media/images/".length)); } catch (_) {}
    if (!isR2ImagePath(path)) return r2Json({ error: "image_not_found" }, 404);
    const key = r2ImageKey("public", path);
    const object = await env.MEDIA_BUCKET.get(key);
    if (!object || object.customMetadata?.visibility !== "public" ||
        !["product-image", "shop-logo"].includes(object.customMetadata?.scope)) {
      return r2Json({ error: "image_not_found" }, 404);
    }
    return r2ServeObject(request, object, { public: true, bucket: env.MEDIA_BUCKET, key });
  }

  if (url.pathname.startsWith("/media/avatars/")) {
    if (request.method !== "GET" && request.method !== "HEAD") return r2Json({ error: "method_not_allowed" }, 405);
    let path = "";
    try { path = decodeURIComponent(url.pathname.slice("/media/avatars/".length)); } catch (_) {}
    if (!R2_IMAGE_PATH_RE.test(path)) return r2Json({ error: "avatar_not_found" }, 404);
    const key = "avatars/public/" + path;
    const object = await env.MEDIA_BUCKET.get(key);
    if (!object || object.customMetadata?.visibility !== "public" ||
        object.customMetadata?.scope !== "profile-avatar") return r2Json({ error: "avatar_not_found" }, 404);
    return r2ServeObject(request, object, { public: true, bucket: env.MEDIA_BUCKET, key });
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== "https://valexboutique.store") return r2Json({ error: "origin_not_allowed" }, 403);
  const identity = await mediaIdentity(request);
  if (!identity) return r2Json({ error: "session_required" }, 401);

  if (url.pathname === "/api/media/image/upload") {
    if (request.method !== "POST") return r2Json({ error: "method_not_allowed" }, 405);
    const assetId = String(request.headers.get("x-media-id") || "");
    const type = String(request.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    const size = Number(request.headers.get("x-file-size") || request.headers.get("content-length") || 0);
    if (!/^[0-9a-f-]{36}$/i.test(assetId)) return r2Json({ error: "invalid_image_reference" }, 400);
    if (!R2_IMAGE_MIME.has(type)) return r2Json({ error: "unsupported_image_type" }, 415);
    if (!Number.isSafeInteger(size) || size < 1 || size > 5 * 1024 * 1024) return r2Json({ error: "image_size_invalid" }, 413);
    const row = await r2LoadImageRecord(identity, assetId);
    const path = String(row && row.storage_path || "");
    if (!row || row.uploaded_by !== identity.user.id || row.bucket !== "media-staging" ||
        row.status !== "pending" || row.deleted_at || !isR2ImagePath(path) ||
        path.split("/")[0] !== identity.user.id || Number(row.bytes) !== size ||
        String(row.mime || "").toLowerCase() !== type) {
      return r2Json({ error: "image_claim_invalid" }, 409);
    }
    const key = r2ImageKey("staging", path);
    if (await env.MEDIA_BUCKET.head(key)) return r2Json({ error: "image_already_uploaded" }, 409);
    if (!request.body) return r2Json({ error: "image_body_missing" }, 400);
    let actualBytes = 0;
    const limitedBody = request.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        actualBytes += chunk.byteLength;
        if (actualBytes > size || actualBytes > 5 * 1024 * 1024) throw new Error("R2_IMAGE_SIZE_LIMIT");
        controller.enqueue(chunk);
      }
    }));
    try {
      await env.MEDIA_BUCKET.put(key, limitedBody, {
        httpMetadata: { contentType: type, cacheControl: "private, no-store" },
        customMetadata: { ownerId: row.uploaded_by, visibility: "private", scope: "product-image",
          assetId, shopId: row.shop_id, uploadedAt: new Date().toISOString() }
      });
    } catch (error) {
      console.error("[VALEX_R2_IMAGE_UPLOAD]", error && (error.stack || error.message) || String(error));
      const tooLarge = error && error.message === "R2_IMAGE_SIZE_LIMIT";
      return r2Json({ error: tooLarge ? "image_size_exceeded" : "r2_upload_failed" }, tooLarge ? 413 : 502);
    }
    if (actualBytes !== size) {
      await env.MEDIA_BUCKET.delete(key);
      return r2Json({ error: "image_size_mismatch" }, 400);
    }
    return r2Json({ path, size: actualBytes, contentType: type, visibility: "private" }, 201);
  }

  if (url.pathname === "/api/media/image/preview") {
    if (request.method !== "GET" && request.method !== "HEAD") return r2Json({ error: "method_not_allowed" }, 405);
    const id = url.searchParams.get("assetId") || "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) return r2Json({ error: "invalid_asset_id" }, 400);
    const row = await r2LoadImageRecord(identity, id);
    if (!row || row.bucket !== "media-staging" || !["pending", "quarantined"].includes(row.status) ||
        !isR2ImagePath(row.storage_path) || !(await r2CanManageImage(identity, row))) {
      return r2Json({ error: "preview_forbidden" }, 403);
    }
    const key = r2ImageKey("staging", row.storage_path);
    const object = await env.MEDIA_BUCKET.get(key);
    if (!object || !(await r2CheckImageOwner(object, row, id))) return r2Json({ error: "image_not_found" }, 404);
    return r2ServeObject(request, object, { bucket: env.MEDIA_BUCKET, key });
  }

  if (url.pathname === "/api/media/image/download" ||
      url.pathname === "/api/media/image/publish" ||
      url.pathname === "/api/media/image/delete") {
    if (request.method !== "POST") return r2Json({ error: "method_not_allowed" }, 405);
    let body = {};
    try { body = await request.json(); } catch (_) { return r2Json({ error: "invalid_json" }, 400); }
    const assetId = typeof body.assetId === "string" ? body.assetId : "";
    if (!/^[0-9a-f-]{36}$/i.test(assetId)) return r2Json({ error: "invalid_asset_id" }, 400);
    const row = await r2LoadImageRecord(identity, assetId);
    if (!row || !isR2ImagePath(row.storage_path) || !(await r2CanManageImage(identity, row))) {
      return r2Json({ error: "image_not_accessible" }, 403);
    }
    const stagingKey = r2ImageKey("staging", row.storage_path);
    const publicKey = r2ImageKey("public", row.storage_path);

    if (url.pathname === "/api/media/image/download") {
      if (row.bucket !== "media-staging" || !["pending", "quarantined"].includes(row.status)) {
        return r2Json({ error: "image_not_pending" }, 409);
      }
      const object = await env.MEDIA_BUCKET.get(stagingKey);
      if (!object || !(await r2CheckImageOwner(object, row, assetId))) return r2Json({ error: "image_not_found" }, 404);
      return r2ServeObject(request, object, { bucket: env.MEDIA_BUCKET, key: stagingKey });
    }

    if (url.pathname === "/api/media/image/publish") {
      if (!["product-images", "shop-logos"].includes(row.bucket) || row.status !== "approved" || row.deleted_at) {
        return r2Json({ error: "image_not_approved" }, 409);
      }
      const existing = await env.MEDIA_BUCKET.get(publicKey);
      if (existing && existing.customMetadata?.visibility === "public" &&
          existing.customMetadata?.assetId === assetId && existing.customMetadata?.ownerId === row.uploaded_by) {
        return r2Json({ status: "published", idempotent: true, url: "/media/images/" + row.storage_path });
      }
      const object = await env.MEDIA_BUCKET.get(stagingKey);
      if (!object || !(await r2CheckImageOwner(object, row, assetId))) return r2Json({ error: "staged_image_not_found" }, 404);
      await env.MEDIA_BUCKET.put(publicKey, object.body, {
        httpMetadata: { contentType: object.httpMetadata?.contentType || row.mime || "image/jpeg",
          cacheControl: "public, max-age=31536000, immutable" },
        customMetadata: { ...(object.customMetadata || {}), visibility: "public",
          scope: row.bucket === "shop-logos" ? "shop-logo" : "product-image",
          publishedAt: new Date().toISOString() }
      });
      try { await env.MEDIA_BUCKET.delete(stagingKey); }
      catch (error) { console.error("[VALEX_R2_IMAGE_STAGE_CLEANUP]", error && (error.message || error) || String(error)); }
      return r2Json({ status: "published", url: "/media/images/" + row.storage_path });
    }

    const staging = await env.MEDIA_BUCKET.get(stagingKey);
    const published = await env.MEDIA_BUCKET.get(publicKey);
    for (const object of [staging, published]) {
      if (object && (object.customMetadata?.ownerId !== row.uploaded_by ||
          object.customMetadata?.assetId !== assetId ||
          (object.customMetadata?.visibility === "private" && object.customMetadata?.scope !== "product-image") ||
          (object.customMetadata?.visibility === "public" && !["product-image", "shop-logo"].includes(object.customMetadata?.scope)))) {
        return r2Json({ error: "image_owner_mismatch" }, 403);
      }
    }
    if (staging) await env.MEDIA_BUCKET.delete(stagingKey);
    if (published) await env.MEDIA_BUCKET.delete(publicKey);
    return r2Json({ status: "deleted" });
  }

  if (url.pathname === "/api/media/avatar/upload") {
    if (request.method !== "POST") return r2Json({ error: "method_not_allowed" }, 405);
    const type = String(request.headers.get("content-type") || "").toLowerCase().split(";")[0].trim();
    const size = Number(request.headers.get("x-file-size") || request.headers.get("content-length") || 0);
    if (!R2_IMAGE_MIME.has(type)) return r2Json({ error: "unsupported_image_type" }, 415);
    if (!Number.isSafeInteger(size) || size < 1 || size > 2 * 1024 * 1024 || !request.body) {
      return r2Json({ error: "avatar_size_invalid" }, 413);
    }
    const path = identity.user.id + "/r2-" + crypto.randomUUID() + ".jpg";
    const key = "avatars/public/" + path;
    let actualBytes = 0;
    const limitedBody = request.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        actualBytes += chunk.byteLength;
        if (actualBytes > size || actualBytes > 2 * 1024 * 1024) throw new Error("R2_AVATAR_SIZE_LIMIT");
        controller.enqueue(chunk);
      }
    }));
    try {
      await env.MEDIA_BUCKET.put(key, limitedBody, {
        httpMetadata: { contentType: type, cacheControl: "public, max-age=86400" },
        customMetadata: { ownerId: identity.user.id, visibility: "public", scope: "profile-avatar",
          uploadedAt: new Date().toISOString() }
      });
    } catch (error) {
      const tooLarge = error && error.message === "R2_AVATAR_SIZE_LIMIT";
      return r2Json({ error: tooLarge ? "avatar_size_exceeded" : "r2_upload_failed" }, tooLarge ? 413 : 502);
    }
    if (actualBytes !== size) {
      await env.MEDIA_BUCKET.delete(key);
      return r2Json({ error: "avatar_size_mismatch" }, 400);
    }
    return r2Json({ path, size: actualBytes, contentType: type }, 201);
  }

  if (url.pathname === "/api/media/avatar/delete") {
    if (request.method !== "POST") return r2Json({ error: "method_not_allowed" }, 405);
    let body = {};
    try { body = await request.json(); } catch (_) { return r2Json({ error: "invalid_json" }, 400); }
    const path = String(body.path || "");
    if (!R2_IMAGE_PATH_RE.test(path) || path.split("/")[0] !== identity.user.id) return r2Json({ error: "avatar_not_owned" }, 403);
    const key = "avatars/public/" + path;
    const object = await env.MEDIA_BUCKET.get(key);
    if (object && (object.customMetadata?.ownerId !== identity.user.id ||
        object.customMetadata?.scope !== "profile-avatar")) return r2Json({ error: "avatar_owner_mismatch" }, 403);
    if (object) await env.MEDIA_BUCKET.delete(key);
    return r2Json({ status: "deleted" });
  }

  return r2Json({ error: "not_found" }, 404);
}


/* Private R2 media for chat messages and ephemeral status posts. */
const R2_CHAT_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const R2_CHAT_VIDEO_MIME = new Set(["video/mp4", "video/webm"]);
const R2_CHAT_AUDIO_MIME = new Set(["audio/webm","audio/ogg","audio/mp4","audio/mpeg","audio/wav","audio/aac"]);
const R2_CHAT_EXT = {
  "image/jpeg":"jpg","image/png":"png","image/webp":"webp",
  "video/mp4":"mp4","video/webm":"webm",
  "audio/webm":"webm","audio/ogg":"ogg","audio/mp4":"m4a",
  "audio/mpeg":"mp3","audio/wav":"wav","audio/aac":"aac"
};
function r2ChatMessagePath(path, userId, threadId) {
  const parts=String(path||"").split("/");
  return parts.length===3&&parts[0]===userId&&parts[1]===threadId&&
    /^[0-9a-f-]{36}\.(?:jpg|png|webp|mp4|webm|ogg|m4a|mp3|wav|aac)$/i.test(parts[2]);
}
function r2ChatStatusPath(path, userId) {
  const parts=String(path||"").split("/");
  return parts.length===3&&parts[0]==="r2"&&parts[1]===userId&&
    /^[0-9a-f-]{36}\.(?:jpg|png|webp|mp4|webm)$/i.test(parts[2]);
}
async function r2ChatCanSend(identity, threadId) {
  const response = await fetch(SB + "/rest/v1/rpc/chat_can_send", {
    method:"POST",
    headers:{ apikey:KEY, authorization:identity.authorization, "content-type":"application/json" },
    body:JSON.stringify({t:threadId})
  });
  if (!response.ok) return false;
  return (await response.json()) === true;
}
async function r2ChatMediaHandler(request, env, url) {
  if (!env.MEDIA_BUCKET) return r2Json({error:"r2_not_configured"},503);
  const origin=request.headers.get("origin");
  if (origin && origin!=="https://valexboutique.store") return r2Json({error:"origin_not_allowed"},403);
  const identity=await mediaIdentity(request);
  if(!identity) return r2Json({error:"session_required"},401);

  if(url.pathname==="/api/media/chat/upload"){
    if(request.method!=="POST") return r2Json({error:"method_not_allowed"},405);
    const threadId=String(request.headers.get("x-thread-id")||"");
    const type=String(request.headers.get("content-type")||"").toLowerCase().split(";")[0].trim();
    const size=Number(request.headers.get("x-file-size")||request.headers.get("content-length")||0);
    const allowed=R2_CHAT_IMAGE_MIME.has(type)||R2_CHAT_VIDEO_MIME.has(type)||R2_CHAT_AUDIO_MIME.has(type);
    if(!/^[0-9a-f-]{36}$/i.test(threadId)||!allowed) return r2Json({error:"invalid_chat_media"},400);
    if(!Number.isSafeInteger(size)||size<1||size>16*1024*1024||!request.body) return r2Json({error:"chat_media_size_invalid"},413);
    if(!(await r2ChatCanSend(identity,threadId))) return r2Json({error:"chat_send_forbidden"},403);
    const path=identity.user.id+"/"+threadId+"/"+crypto.randomUUID()+"."+R2_CHAT_EXT[type];
    const key="chat/messages/"+path;
    let actualBytes=0;
    const limitedBody=request.body.pipeThrough(new TransformStream({
      transform(chunk,controller){
        actualBytes+=chunk.byteLength;
        if(actualBytes>size||actualBytes>16*1024*1024) throw new Error("R2_CHAT_SIZE_LIMIT");
        controller.enqueue(chunk);
      }
    }));
    try{
      await env.MEDIA_BUCKET.put(key,limitedBody,{
        httpMetadata:{contentType:type,cacheControl:"private, no-store"},
        customMetadata:{ownerId:identity.user.id,threadId,visibility:"private",
          scope:"chat-attachment",uploadedAt:new Date().toISOString()}
      });
    }catch(error){
      const tooLarge=error&&error.message==="R2_CHAT_SIZE_LIMIT";
      return r2Json({error:tooLarge?"chat_media_size_exceeded":"r2_upload_failed"},tooLarge?413:502);
    }
    if(actualBytes!==size){await env.MEDIA_BUCKET.delete(key);return r2Json({error:"chat_media_size_mismatch"},400);}
    return r2Json({path,bucket:"r2",size:actualBytes,contentType:type},201);
  }

  if(url.pathname==="/api/media/chat/file"){
    if(request.method!=="GET"&&request.method!=="HEAD") return r2Json({error:"method_not_allowed"},405);
    const threadId=url.searchParams.get("threadId")||"";
    const path=url.searchParams.get("path")||"";
    if(!/^[0-9a-f-]{36}$/i.test(threadId)||!r2ChatMessagePath(path,identity.user.id,threadId)) return r2Json({error:"chat_media_forbidden"},403);
    const row=await r2Select(identity,"chat_messages",{
      thread_id:"eq."+threadId,attachment_path:"eq."+path,attachment_bucket:"eq.r2",
      kind:"in.(image,video,voice)"
    },"id,sender_id,kind,attachment_mime,attachment_size_bytes");
    if(!row) return r2Json({error:"chat_media_not_found"},404);
    const key="chat/messages/"+path;
    const object=await env.MEDIA_BUCKET.get(key);
    if(!object||object.customMetadata?.visibility!=="private"||
       object.customMetadata?.scope!=="chat-attachment"||
       object.customMetadata?.ownerId!==row.sender_id||
       object.customMetadata?.threadId!==threadId) return r2Json({error:"chat_media_not_found"},404);
    return r2ServeObject(request,object,{bucket:env.MEDIA_BUCKET,key});
  }

  if(url.pathname==="/api/media/chat/delete"){
    if(request.method!=="POST") return r2Json({error:"method_not_allowed"},405);
    let body={};try{body=await request.json();}catch(_){return r2Json({error:"invalid_json"},400);}
    const threadId=String(body.threadId||""),path=String(body.path||"");
    if(!/^[0-9a-f-]{36}$/i.test(threadId)||!r2ChatMessagePath(path,identity.user.id,threadId)) return r2Json({error:"chat_media_forbidden"},403);
    const key="chat/messages/"+path,object=await env.MEDIA_BUCKET.get(key);
    if(object&&(object.customMetadata?.visibility!=="private"||
      object.customMetadata?.scope!=="chat-attachment"||
      object.customMetadata?.ownerId!==identity.user.id||
      object.customMetadata?.threadId!==threadId)) return r2Json({error:"chat_media_owner_mismatch"},403);
    if(object)await env.MEDIA_BUCKET.delete(key);
    return r2Json({status:"deleted"});
  }

  if(url.pathname==="/api/media/status/upload"){
    if(request.method!=="POST") return r2Json({error:"method_not_allowed"},405);
    const statusId=String(request.headers.get("x-status-id")||"");
    const type=String(request.headers.get("content-type")||"").toLowerCase().split(";")[0].trim();
    const size=Number(request.headers.get("x-file-size")||request.headers.get("content-length")||0);
    const allowed=R2_CHAT_IMAGE_MIME.has(type)||R2_CHAT_VIDEO_MIME.has(type);
    if(!/^[0-9a-f-]{36}$/i.test(statusId)||!allowed) return r2Json({error:"invalid_status_media"},400);
    if(!Number.isSafeInteger(size)||size<1||size>16*1024*1024||!request.body) return r2Json({error:"status_media_size_invalid"},413);
    const row=await r2Select(identity,"chat_statuses",{id:"eq."+statusId,user_id:"eq."+identity.user.id},
      "id,user_id,kind,media_path,media_mime,expires_at");
    if(!row||row.kind!==(R2_CHAT_IMAGE_MIME.has(type)?"image":"video")||
       row.media_mime!==type||!r2ChatStatusPath(row.media_path,identity.user.id)) return r2Json({error:"status_media_claim_invalid"},409);
    const path=row.media_path.slice(3),key="chat/statuses/"+path;
    let actualBytes=0;
    const limitedBody=request.body.pipeThrough(new TransformStream({
      transform(chunk,controller){actualBytes+=chunk.byteLength;if(actualBytes>size||actualBytes>16*1024*1024)throw new Error("R2_STATUS_SIZE_LIMIT");controller.enqueue(chunk);}
    }));
    try{
      await env.MEDIA_BUCKET.put(key,limitedBody,{
        httpMetadata:{contentType:type,cacheControl:"private, no-store"},
        customMetadata:{ownerId:identity.user.id,statusId,visibility:"private",scope:"chat-status",uploadedAt:new Date().toISOString()}
      });
    }catch(error){
      const tooLarge=error&&error.message==="R2_STATUS_SIZE_LIMIT";
      return r2Json({error:tooLarge?"status_media_size_exceeded":"r2_upload_failed"},tooLarge?413:502);
    }
    if(actualBytes!==size){await env.MEDIA_BUCKET.delete(key);return r2Json({error:"status_media_size_mismatch"},400);}
    return r2Json({path:row.media_path,size:actualBytes,contentType:type},201);
  }

  if(url.pathname==="/api/media/status/file"){
    if(request.method!=="GET"&&request.method!=="HEAD") return r2Json({error:"method_not_allowed"},405);
    const statusId=url.searchParams.get("statusId")||"";
    if(!/^[0-9a-f-]{36}$/i.test(statusId)) return r2Json({error:"invalid_status_id"},400);
    const row=await r2Select(identity,"chat_statuses",{id:"eq."+statusId},"id,user_id,kind,media_path,media_mime,expires_at");
    if(!row||!r2ChatStatusPath(row.media_path,row.user_id)) return r2Json({error:"status_media_forbidden"},403);
    const key="chat/statuses/"+row.media_path.slice(3);
    const object=await env.MEDIA_BUCKET.get(key);
    if(!object||object.customMetadata?.visibility!=="private"||
       object.customMetadata?.scope!=="chat-status"||
       object.customMetadata?.ownerId!==row.user_id||
       object.customMetadata?.statusId!==statusId) return r2Json({error:"status_media_not_found"},404);
    return r2ServeObject(request,object,{bucket:env.MEDIA_BUCKET,key});
  }

  if(url.pathname==="/api/media/status/delete"){
    if(request.method!=="POST") return r2Json({error:"method_not_allowed"},405);
    let body={};try{body=await request.json();}catch(_){return r2Json({error:"invalid_json"},400);}
    const statusId=String(body.statusId||"");
    if(!/^[0-9a-f-]{36}$/i.test(statusId)) return r2Json({error:"invalid_status_id"},400);
    const row=await r2Select(identity,"chat_statuses",{id:"eq."+statusId,user_id:"eq."+identity.user.id},"id,user_id,media_path");
    if(!row||!r2ChatStatusPath(row.media_path,identity.user.id)) return r2Json({error:"status_media_forbidden"},403);
    const key="chat/statuses/"+row.media_path.slice(3),object=await env.MEDIA_BUCKET.get(key);
    if(object&&(object.customMetadata?.ownerId!==identity.user.id||object.customMetadata?.statusId!==statusId||object.customMetadata?.scope!=="chat-status")) return r2Json({error:"status_media_owner_mismatch"},403);
    if(object)await env.MEDIA_BUCKET.delete(key);
    return r2Json({status:"deleted"});
  }

  return r2Json({error:"not_found"},404);
}



const R2_LEGACY_IMAGE_MIME = new Set(["image/jpeg","image/png","image/webp"]);
const R2_LEGACY_AUDIO_MIME = new Set(["audio/webm","audio/ogg","audio/mp4","audio/mpeg","audio/wav","audio/aac"]);
const R2_LEGACY_EXT = {
  "image/jpeg":"jpg","image/png":"png","image/webp":"webp",
  "audio/webm":"webm","audio/ogg":"ogg","audio/mp4":"m4a",
  "audio/mpeg":"mp3","audio/wav":"wav","audio/aac":"aac"
};
function r2LegacyMessagePath(path,userId,conversationId){
  const parts=String(path||"").split("/");
  return parts.length===4&&parts[0]==="r2"&&parts[1]===userId&&parts[2]===conversationId&&
    /^[0-9a-f-]{36}\.(?:jpg|png|webp|webm|ogg|m4a|mp3|wav|aac)$/i.test(parts[3]);
}
async function r2LegacyChatHandler(request,env,url){
  if(!env.MEDIA_BUCKET)return r2Json({error:"r2_not_configured"},503);
  const origin=request.headers.get("origin");
  if(origin&&origin!=="https://valexboutique.store")return r2Json({error:"origin_not_allowed"},403);
  const identity=await mediaIdentity(request);
  if(!identity)return r2Json({error:"session_required"},401);

  if(url.pathname==="/api/media/legacy-chat/upload"){
    if(request.method!=="POST")return r2Json({error:"method_not_allowed"},405);
    const conversationId=String(request.headers.get("x-conversation-id")||"");
    const type=String(request.headers.get("content-type")||"").toLowerCase().split(";")[0].trim();
    const size=Number(request.headers.get("x-file-size")||request.headers.get("content-length")||0);
    if(!/^[0-9a-f-]{36}$/i.test(conversationId)||(!R2_LEGACY_IMAGE_MIME.has(type)&&!R2_LEGACY_AUDIO_MIME.has(type)))return r2Json({error:"invalid_message_attachment"},400);
    if(!Number.isSafeInteger(size)||size<1||size>5*1024*1024||!request.body)return r2Json({error:"message_attachment_size_invalid"},413);
    const conversation=await r2Select(identity,"conversations",{id:"eq."+conversationId},"id");
    if(!conversation)return r2Json({error:"conversation_not_accessible"},403);
    const path="r2/"+identity.user.id+"/"+conversationId+"/"+crypto.randomUUID()+"."+R2_LEGACY_EXT[type];
    const key="legacy-chat/"+path.slice(3);
    let actualBytes=0;
    const limitedBody=request.body.pipeThrough(new TransformStream({
      transform(chunk,controller){actualBytes+=chunk.byteLength;if(actualBytes>size||actualBytes>5*1024*1024)throw new Error("R2_LEGACY_CHAT_SIZE_LIMIT");controller.enqueue(chunk);}
    }));
    try{
      await env.MEDIA_BUCKET.put(key,limitedBody,{
        httpMetadata:{contentType:type,cacheControl:"private, no-store"},
        customMetadata:{ownerId:identity.user.id,conversationId,visibility:"private",
          scope:"legacy-chat-attachment",uploadedAt:new Date().toISOString()}
      });
    }catch(error){
      const tooLarge=error&&error.message==="R2_LEGACY_CHAT_SIZE_LIMIT";
      return r2Json({error:tooLarge?"message_attachment_size_exceeded":"r2_upload_failed"},tooLarge?413:502);
    }
    if(actualBytes!==size){await env.MEDIA_BUCKET.delete(key);return r2Json({error:"message_attachment_size_mismatch"},400);}
    return r2Json({path,size:actualBytes,contentType:type},201);
  }

  if(url.pathname==="/api/media/legacy-chat/file"){
    if(request.method!=="GET"&&request.method!=="HEAD")return r2Json({error:"method_not_allowed"},405);
    const conversationId=url.searchParams.get("conversationId")||"";
    const path=url.searchParams.get("path")||"";
    if(!/^[0-9a-f-]{36}$/i.test(conversationId)||!r2LegacyMessagePath(path,identity.user.id,conversationId))return r2Json({error:"message_attachment_forbidden"},403);
    const row=await r2Select(identity,"messages",{conversation_id:"eq."+conversationId,attachment_path:"eq."+path},
      "id,sender_id,attachment_mime,attachment_size_bytes");
    if(!row)return r2Json({error:"message_attachment_not_found"},404);
    const key="legacy-chat/"+path.slice(3),object=await env.MEDIA_BUCKET.get(key);
    if(!object||object.customMetadata?.visibility!=="private"||
       object.customMetadata?.scope!=="legacy-chat-attachment"||
       object.customMetadata?.ownerId!==row.sender_id||
       object.customMetadata?.conversationId!==conversationId)return r2Json({error:"message_attachment_not_found"},404);
    return r2ServeObject(request,object,{bucket:env.MEDIA_BUCKET,key});
  }

  if(url.pathname==="/api/media/legacy-chat/delete"){
    if(request.method!=="POST")return r2Json({error:"method_not_allowed"},405);
    let body={};try{body=await request.json();}catch(_){return r2Json({error:"invalid_json"},400);}
    const conversationId=String(body.conversationId||""),path=String(body.path||"");
    if(!/^[0-9a-f-]{36}$/i.test(conversationId)||!r2LegacyMessagePath(path,identity.user.id,conversationId))return r2Json({error:"message_attachment_forbidden"},403);
    const key="legacy-chat/"+path.slice(3),object=await env.MEDIA_BUCKET.get(key);
    if(object&&(object.customMetadata?.ownerId!==identity.user.id||
      object.customMetadata?.conversationId!==conversationId||object.customMetadata?.scope!=="legacy-chat-attachment"))return r2Json({error:"message_attachment_owner_mismatch"},403);
    if(object)await env.MEDIA_BUCKET.delete(key);
    return r2Json({status:"deleted"});
  }
  return r2Json({error:"not_found"},404);
}



const R2_SUPPORT_IMAGE_MIME = new Set(["image/jpeg","image/png","image/webp"]);
function r2SupportPath(path,ticketId){
  const parts=String(path||"").split("/");
  return parts.length===4&&parts[0]==="r2"&&parts[1]===ticketId&&
    /^[0-9a-f-]{36}$/i.test(parts[2])&&/^[0-9a-f-]{36}\.(?:jpg|png|webp)$/i.test(parts[3]);
}
async function r2SupportCanManage(identity,ticket){
  if(!identity||!ticket)return false;
  if(ticket.requester_id===identity.user.id)return true;
  if(ticket.shop_id){
    try{
      const response=await fetch(SB+"/rest/v1/rpc/owns_shop",{
        method:"POST",headers:{apikey:KEY,authorization:identity.authorization,"content-type":"application/json"},
        body:JSON.stringify({s:ticket.shop_id})
      });
      if(response.ok&&(await response.json())===true)return true;
    }catch(_){}
  }
  return r2CanManage(identity,{uploaded_by:ticket.requester_id,user_id:ticket.requester_id,shop_id:ticket.shop_id});
}
async function r2SupportMediaHandler(request,env,url){
  if(!env.MEDIA_BUCKET)return r2Json({error:"r2_not_configured"},503);
  const origin=request.headers.get("origin");
  if(origin&&origin!=="https://valexboutique.store")return r2Json({error:"origin_not_allowed"},403);
  const identity=await mediaIdentity(request);
  if(!identity)return r2Json({error:"session_required"},401);

  if(url.pathname==="/api/media/support/upload"){
    if(request.method!=="POST")return r2Json({error:"method_not_allowed"},405);
    const ticketId=String(request.headers.get("x-ticket-id")||"");
    const type=String(request.headers.get("content-type")||"").toLowerCase().split(";")[0].trim();
    const size=Number(request.headers.get("x-file-size")||request.headers.get("content-length")||0);
    if(!/^[0-9a-f-]{36}$/i.test(ticketId)||!R2_SUPPORT_IMAGE_MIME.has(type))return r2Json({error:"invalid_support_image"},400);
    if(!Number.isSafeInteger(size)||size<1||size>5*1024*1024||!request.body)return r2Json({error:"support_image_size_invalid"},413);
    const ticket=await r2Select(identity,"support_tickets",{id:"eq."+ticketId},"id,requester_id,shop_id,assigned_to");
    if(!ticket||!(await r2SupportCanManage(identity,ticket)))return r2Json({error:"support_ticket_forbidden"},403);
    const path="r2/"+ticketId+"/"+identity.user.id+"/"+crypto.randomUUID()+"."+({ "image/jpeg":"jpg","image/png":"png","image/webp":"webp" }[type]);
    const key="support/"+path.slice(3);
    let actualBytes=0;
    const limitedBody=request.body.pipeThrough(new TransformStream({
      transform(chunk,controller){actualBytes+=chunk.byteLength;if(actualBytes>size||actualBytes>5*1024*1024)throw new Error("R2_SUPPORT_SIZE_LIMIT");controller.enqueue(chunk);}
    }));
    try{
      await env.MEDIA_BUCKET.put(key,limitedBody,{
        httpMetadata:{contentType:type,cacheControl:"private, no-store"},
        customMetadata:{ownerId:identity.user.id,ticketId,visibility:"private",scope:"support-image",uploadedAt:new Date().toISOString()}
      });
    }catch(error){
      const tooLarge=error&&error.message==="R2_SUPPORT_SIZE_LIMIT";
      return r2Json({error:tooLarge?"support_image_size_exceeded":"r2_upload_failed"},tooLarge?413:502);
    }
    if(actualBytes!==size){await env.MEDIA_BUCKET.delete(key);return r2Json({error:"support_image_size_mismatch"},400);}
    return r2Json({path,size:actualBytes,contentType:type},201);
  }

  if(url.pathname==="/api/media/support/file"){
    if(request.method!=="GET"&&request.method!=="HEAD")return r2Json({error:"method_not_allowed"},405);
    const ticketId=url.searchParams.get("ticketId")||"",path=url.searchParams.get("path")||"";
    if(!/^[0-9a-f-]{36}$/i.test(ticketId)||!r2SupportPath(path,ticketId))return r2Json({error:"support_attachment_forbidden"},403);
    const row=await r2Select(identity,"support_messages",{ticket_id:"eq."+ticketId,attachment_path:"eq."+path},
      "id,sender_id,attachment_path,is_internal");
    if(!row)return r2Json({error:"support_attachment_not_found"},404);
    const key="support/"+path.slice(3),object=await env.MEDIA_BUCKET.get(key);
    if(!object||object.customMetadata?.visibility!=="private"||
      object.customMetadata?.scope!=="support-image"||
      object.customMetadata?.ownerId!==row.sender_id||
      object.customMetadata?.ticketId!==ticketId)return r2Json({error:"support_attachment_not_found"},404);
    return r2ServeObject(request,object,{bucket:env.MEDIA_BUCKET,key});
  }

  if(url.pathname==="/api/media/support/delete"){
    if(request.method!=="POST")return r2Json({error:"method_not_allowed"},405);
    let body={};try{body=await request.json();}catch(_){return r2Json({error:"invalid_json"},400);}
    const ticketId=String(body.ticketId||""),path=String(body.path||"");
    if(!/^[0-9a-f-]{36}$/i.test(ticketId)||!r2SupportPath(path,ticketId)||path.split("/")[2]!==identity.user.id)return r2Json({error:"support_attachment_forbidden"},403);
    const key="support/"+path.slice(3),object=await env.MEDIA_BUCKET.get(key);
    if(object&&(object.customMetadata?.ownerId!==identity.user.id||
      object.customMetadata?.ticketId!==ticketId||object.customMetadata?.scope!=="support-image"))return r2Json({error:"support_attachment_owner_mismatch"},403);
    if(object)await env.MEDIA_BUCKET.delete(key);
    return r2Json({status:"deleted"});
  }
  return r2Json({error:"not_found"},404);
}


export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname.startsWith("/api/media/image/") || u.pathname.startsWith("/media/images/") || u.pathname.startsWith("/media/avatars/") || u.pathname.startsWith("/api/media/avatar/")) return r2ImageHandler(req, env, u);
    if (u.pathname.startsWith("/api/media/chat/") || u.pathname.startsWith("/api/media/status/")) return r2ChatMediaHandler(req, env, u);
    if (u.pathname.startsWith("/api/media/legacy-chat/")) return r2LegacyChatHandler(req, env, u);
    if (u.pathname.startsWith("/api/media/support/")) return r2SupportMediaHandler(req, env, u);
    if (u.pathname.startsWith("/api/media/video/") || u.pathname.startsWith("/media/videos/")) return r2VideoHandler(req, env, u);
    if (u.pathname === "/influencer-challenges.js") return secure(new Response(VALEX_INFLUENCER_CHALLENGES_SOURCE,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}}));
    if (u.pathname === "/sw.js") return secure(new Response(VALEX_SW_SOURCE,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store","service-worker-allowed":"/","x-content-type-options":"nosniff"}}));
    if (u.pathname === "/api/media/upload" || u.pathname.startsWith("/media/challenges/")) return secure(await challengeMedia(req, env, u));
    // Toutes les pages d'information sont servies par leurs sous-domaines dédiés.
    const legalHostPages = {
      "confidentialite.valexboutique.store": "/infos/confidentialite",
      "cookies.valexboutique.store": "/infos/cookies",
      "conditions.valexboutique.store": "/infos/conditions",
      "achats.valexboutique.store": "/infos/achats",
      "vendeurs.valexboutique.store": "/infos/vendeurs",
      "securite.valexboutique.store": "/infos/securite",
      "aide.valexboutique.store": "/infos/aide",
      "apropos.valexboutique.store": "/infos/apropos"
    };
    const legalAssetPath = legalHostPages[u.hostname.toLowerCase()];
    if (legalAssetPath) {
      if (req.method !== "GET" && req.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405, headers: { "allow": "GET, HEAD" } });
      }
      const legalAssetRequestPath = u.pathname === "/" || u.pathname === "" ? legalAssetPath : u.pathname;
      const legalStaticAssets = new Set(["/infos/legal.css"]);
      if (legalAssetRequestPath !== legalAssetPath && !legalStaticAssets.has(legalAssetRequestPath)) {
        return secure(errorPage(404, u.origin));
      }
      // Workers Static Assets matches only the pathname; use the documented neutral host.
      const asset = await env.ASSETS.fetch(new Request("https://assets.local" + legalAssetRequestPath, { method: req.method, redirect: "manual" }));
      if (!asset.ok) return secure(errorPage(404, u.origin));
      const headers = new Headers(asset.headers);
      if (legalAssetRequestPath === legalAssetPath) {
        headers.set("content-type", "text/html; charset=utf-8");
        headers.set("cache-control", "public, max-age=300, s-maxage=900");
      } else {
        headers.set("cache-control", "public, max-age=3600, s-maxage=86400");
      }
      return secure(new Response(req.method === "HEAD" ? null : asset.body, { status: asset.status, headers }));
    }
    if (u.pathname === "/api/firebase-config") {
      if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { "allow": "GET, HEAD" } });
      if (!env.FIREBASE_WEB_API_KEY) return new Response(req.method === "HEAD" ? null : JSON.stringify({ error: "Firebase config unavailable" }), { status: 503, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
      return new Response(req.method === "HEAD" ? null : JSON.stringify({ ...FIREBASE_WEB_CONFIG, apiKey: env.FIREBASE_WEB_API_KEY }), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin" } });
    }

    if (u.pathname === "/ai-studio" || u.pathname === "/ai-studio.html") {
      if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { "allow": "GET, HEAD" } });
      const destination = new URL("/", u);
      destination.searchParams.set("open-ai", "1");
      return Response.redirect(destination.toString(), 302);
    }

    if ((u.pathname === "/buyer-wallet.html" || u.pathname === "/buyer-wallet" || u.pathname === "/buyer-wallet/") && (req.method === "GET" || req.method === "HEAD")) {
      const asset = await env.ASSETS.fetch(req);
      if (asset.status === 404) return secure(errorPage(404, u.origin));
      const secured = await secure(asset);
      const headers = new Headers(secured.headers);
      const policy = headers.get("content-security-policy") || CSP;
      headers.set("content-security-policy", policy.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
      headers.set("x-frame-options", "SAMEORIGIN");
      headers.set("cache-control", "no-store, max-age=0");
      return new Response(req.method === "HEAD" ? null : secured.body, {
        status: secured.status,
        statusText: secured.statusText,
        headers,
      });
    }

    if (u.pathname === "/va-brand.js") return new Response(BRAND_JS, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    if (u.pathname === "/va-enhancements.js") return new Response(ENHANCEMENTS_JS, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    if (u.pathname === "/va-auth-bootstrap.js") return new Response(VA_AUTH_BOOTSTRAP_JS, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    if (u.pathname === "/influencer-program.js") return new Response(INFLUENCER_UI_JS, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    if(req.method==="GET"&&/\/(?:manifest|site)\.(?:webmanifest|json)$/i.test(u.pathname)){
      const manifestResponse=await env.ASSETS.fetch(req);
      if(manifestResponse.ok){
        try{
          const manifest=await manifestResponse.clone().json();
          if(manifest&&typeof manifest==="object"){
            manifest.theme_color="#FFFFFF";
            manifest.background_color="#FFFFFF";
            const headers=new Headers(manifestResponse.headers);
            headers.set("content-type","application/manifest+json; charset=utf-8");
            headers.set("cache-control","no-store");
            return new Response(JSON.stringify(manifest),{status:manifestResponse.status,headers});
          }
        }catch(_){}
      }
      return manifestResponse;
    }
    const page = async () => stripLegacySkeletonStyles(await env.ASSETS.fetch(new Request(new URL("/", u), req)));
    let m;
    if ((m = u.pathname.match(/^\/p\/([0-9a-f-]{36})\/?$/))) {
      const found = await restOne(`catalog_products?id=eq.${m[1]}&is_demo=eq.false&select=id,title,description,min_price_cents,cover_path,shop_name,shop_slug,shop_city,total_stock,category_label`);
      if (!found.ok) return secure(await homeMeta(await page(), u.origin));
      const p = found.item;
      if (!p) return secure(errorPage(404, u.origin));
      const image = img("product-images", p.cover_path), url = `${u.origin}/p/${p.id}`;
      const desc = `${gds(p.min_price_cents)} · ${p.shop_name}${p.shop_city ? " à " + p.shop_city : ""}. ${(p.description || "").slice(0, 140)}`;
      const jsonld = { "@context": "https://schema.org", "@type": "Product", name: p.title, description: p.description || p.title, image: image ? [image] : undefined, category: p.category_label,
        brand: { "@type": "Brand", name: p.shop_name },
        offers: { "@type": "Offer", url, priceCurrency: "HTG", price: Math.round((p.min_price_cents || 0) / 100), availability: (p.total_stock || 0) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock", seller: { "@type": "Organization", name: p.shop_name } } };
      const out = await secure(inject(await page(), { title: `${p.title} — ${gds(p.min_price_cents)} | VAlex`, desc, image, url, jsonld, hash: `#/produit/${p.id}`,
        body: `<h1>${esc(p.title)}</h1><p><b>${gds(p.min_price_cents)}</b> — ${esc(p.shop_name)}, ${esc(p.shop_city || "")}</p>${image ? `<img src="${esc(image)}" alt="${esc(p.title)}" width="320">` : ""}<p>${esc(p.description || "")}</p><p><a href="/b/${esc(p.shop_slug)}">Voir la boutique ${esc(p.shop_name)}</a></p>` }));
      out.headers.set("cache-control", "public, max-age=300");
      return out;
    }
    if ((m = u.pathname.match(/^\/b\/([a-z0-9-]{2,60})\/?$/))) {
      const found = await restOne(`shops?slug=eq.${m[1]}&status=eq.approved&is_active=eq.true&is_demo=eq.false&select=id,name,slug,activity,city,department,logo_url`);
      if (!found.ok) return secure(await homeMeta(await page(), u.origin));
      const s = found.item;
      if (!s) return secure(errorPage(404, u.origin));
      const prods = await rest(`catalog_products?shop_id=eq.${s.id}&is_demo=eq.false&select=id,title,min_price_cents&order=published_at.desc&limit=30`);
      const url = `${u.origin}/b/${s.slug}`, image = img("shop-logos", s.logo_url);
      const out = await secure(inject(await page(), { title: `${s.name} — boutique à ${s.city || "Haïti"} | VAlex`, desc: `${s.activity || "Boutique"} · ${prods.length} articles · ${s.city || ""} ${s.department || ""}. Commandez sur VAlex, paiement à la livraison possible.`,
        image, url, hash: `#/boutique/${s.slug}`,
        jsonld: { "@context": "https://schema.org", "@type": "Store", name: s.name, url, image, address: { "@type": "PostalAddress", addressLocality: s.city, addressRegion: s.department, addressCountry: "HT" } },
        body: `<h1>${esc(s.name)}</h1><p>${esc(s.activity || "")}</p><ul>${prods.map((p) => `<li><a href="/p/${p.id}">${esc(p.title)}</a> — ${gds(p.min_price_cents)}</li>`).join("")}</ul>` }));
      out.headers.set("cache-control", "public, max-age=300");
      return out;
    }
    if (u.pathname === "/a-propos.html" || u.pathname === "/a-propos/" || u.pathname === "/a-propos") {
      return secure(Response.redirect("https://apropos.valexboutique.store/", 301));
    }
    if (u.pathname === "/faq.html" || u.pathname === "/faq/" || u.pathname === "/404.html") {
      const clean = u.pathname === "/404.html" ? "/404" : "/faq";
      return secure(Response.redirect(`${u.origin}${clean}`, 301));
    }
    if (u.pathname === "/faq") {
      // Le rendu SEO ne doit jamais faire tomber le Worker si l'asset
      // renvoie une redirection, un corps vide ou une erreur de transformation.
      // Le contenu HTML original reste le fallback, puis une page autonome.
      try {
        const sourcePath = "/faq-source.htm";
        const asset = await env.ASSETS.fetch(new Request(new URL(sourcePath, u), req));
        if (asset.status !== 200 || !asset.body) throw new Error("public_page_source_asset_unavailable:" + asset.status);
        const headers = new Headers(asset.headers);
        for (const [key, value] of Object.entries(SEC)) headers.set(key, value);
        headers.delete("content-encoding");
        headers.delete("content-length");
        headers.set("content-type", "text/html; charset=utf-8");
        headers.set("cache-control", "public, max-age=3600");
        return new Response(req.method === "HEAD" ? null : asset.body, { status: asset.status, statusText: asset.statusText, headers });
      } catch (error) {
        console.error("[VALEX_PUBLIC_PAGE_RENDER]", u.pathname, error && (error.stack || error.message) || String(error));
        try {
          const sourcePath = "/faq-source.htm";
          const raw = await env.ASSETS.fetch(new Request(new URL(sourcePath, u), req));
          if (raw.status === 200 && raw.body) {
            const headers = new Headers(raw.headers);
            for (const [key, value] of Object.entries(SEC)) headers.set(key, value);
            headers.delete("content-encoding");
            headers.delete("content-length");
            headers.set("content-type", "text/html; charset=utf-8");
            headers.set("cache-control", "no-store");
            return new Response(req.method === "HEAD" ? null : raw.body, { status: raw.status, statusText: raw.statusText, headers });
          }
        } catch (fallbackError) {
          console.error("[VALEX_PUBLIC_PAGE_ASSET_FALLBACK]", u.pathname, fallbackError && (fallbackError.stack || fallbackError.message) || String(fallbackError));
        }
        const isAbout = u.pathname === "/a-propos";
        const title = isAbout ? "À propos de VAlex Boutique" : "Questions fréquentes — VAlex Boutique";
        const body = isAbout
          ? "<p>VAlex Boutique met en relation les acheteurs et les vendeurs indépendants en Haïti.</p><p>Les boutiques et les articles sont consultables depuis le catalogue. Pour une question sur votre compte ou une commande, ouvrez l’assistance depuis le site.</p>"
          : "<p>Consultez le catalogue VAlex pour découvrir les articles et les boutiques.</p><p>Pour toute question sur un compte ou une commande, ouvrez l’assistance depuis le site.</p>";
        const html = "<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + esc(title) + "</title><link rel=\"canonical\" href=\"" + esc(u.origin + u.pathname) + "\"><style>body{font:16px/1.65 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px;color:#171717}a{color:#c95000}h1{font-size:1.8rem}</style></head><body><a href=\"/\">VAlex Boutique — Accueil</a><main><h1>" + esc(title) + "</h1>" + body + "<p><a href=\"/faq\">FAQ</a> · <a href=\"/a-propos\">À propos</a></p></main></body></html>";
        return secure(new Response(req.method === "HEAD" ? null : html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }));
      }
    }
    if (u.pathname === "/404") return secure(errorPage(404, u.origin));
    if (u.pathname === "/google77bfd29c74c086ac.html" && (req.method === "GET" || req.method === "HEAD")) {
      const content = "google-site-verification: google77bfd29c74c086ac.html";
      return secure(new Response(req.method === "HEAD" ? null : content, {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300", "x-robots-tag": "noindex" }
      }));
    }
    if (u.pathname === "/llms.txt") {
      const body = [
        "# VAlex Boutique",
        "> Place de marché en ligne destinée aux acheteurs et vendeurs en Haïti.",
        "",
        "## Pages publiques",
        "- Accueil : " + u.origin + "/",
        "- À propos : " + u.origin + "/a-propos",
        "- FAQ : " + u.origin + "/faq",
        "- Catalogue et boutiques publiques : " + u.origin + "/sitemap.xml",
        "",
        "## Adresses des contenus publics",
        "- Produit publié : /p/{identifiant-produit}",
        "- Boutique approuvée : /b/{slug-boutique}",
        "",
        "## Consignes de consultation",
        "- Consulter uniquement les pages publiques accessibles sans compte.",
        "- Ne pas tenter de consulter les espaces privés, les comptes, les commandes ou les données personnelles.",
        "- Le sitemap XML constitue la référence pour les boutiques et produits actuellement publiés."
      ].join("\n") + "\n";
      return secure(new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } }));
    }
    if (u.pathname === "/sitemap.xml") {
      let prods = [], shops = [];
      try {
        [prods, shops] = await Promise.all([rest("catalog_products?is_demo=eq.false&select=id,published_at&limit=5000"), rest("shops?status=eq.approved&is_active=eq.true&is_demo=eq.false&select=slug,created_at&limit=2000")]);
      } catch (_) { /* un catalogue indisponible ne doit pas casser le plan de site */ }
      const x = [`<url><loc>${esc(u.origin)}/</loc></url>`, `<url><loc>${esc(u.origin)}/a-propos</loc></url>`, `<url><loc>${esc(u.origin)}/faq</loc></url>`, ...shops.map((s) => `<url><loc>${esc(u.origin)}/b/${esc(s.slug)}</loc>${s.created_at ? `<lastmod>${esc(String(s.created_at).slice(0, 10))}</lastmod>` : ""}</url>`), ...prods.map((p) => `<url><loc>${esc(u.origin)}/p/${esc(p.id)}</loc>${p.published_at ? `<lastmod>${esc(String(p.published_at).slice(0, 10))}</lastmod>` : ""}</url>`)];
      return secure(new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${x.join("")}</urlset>`, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } }));
    }
    if (u.pathname === "/robots.txt") {
      const body = [
        "User-agent: Claude-User",
        "Allow: /",
        "Disallow: /qg/",
        "Disallow: /rest/",
        "Disallow: /auth/",
        "Disallow: /functions/",
        "Crawl-delay: 1",
        "",
        "User-agent: Claude-SearchBot",
        "Allow: /",
        "Disallow: /qg/",
        "Disallow: /rest/",
        "Disallow: /auth/",
        "Disallow: /functions/",
        "Crawl-delay: 1",
        "",
        "User-agent: ClaudeBot",
        "Disallow: /",
        "",
        "User-agent: Googlebot",
        "Allow: /",
        "Disallow: /qg/",
        "Disallow: /rest/",
        "Disallow: /auth/",
        "Disallow: /functions/",
        "",
        "User-agent: *",
        "Allow: /",
        "Disallow: /qg/",
        "Disallow: /rest/",
        "Disallow: /auth/",
        "Disallow: /functions/",
        "Sitemap: " + u.origin + "/sitemap.xml"
      ].join("\n") + "\n";
      return secure(new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } }));
    }
    if (u.pathname === "/erreur" || u.pathname === "/erreur/") return secure(errorPage(404, u.origin));
    if (u.pathname === "/" && req.method === "GET") { const homepageAsset=await stripLegacySkeletonStyles(await env.ASSETS.fetch(req)); const homepage=await homeMeta(homepageAsset, u.origin); const response=await secure(homepage); response.headers.set("cache-control","no-store, max-age=0"); response.headers.set("pragma","no-cache"); return response; }
    if (u.pathname === "/agent.js" && (req.method === "GET" || req.method === "HEAD")) {
      const asset = await env.ASSETS.fetch(req);
      const response = new Response(req.method === "HEAD" ? null : asset.body, asset);
      response.headers.set("cache-control", "no-store, max-age=0");
      response.headers.set("pragma", "no-cache");
      return secure(response);
    }
    const out = await secure(await env.ASSETS.fetch(req));
    if (out.status === 404) return secure(errorPage(404, u.origin));
    return out;
  },
};