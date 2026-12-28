import supportApi from "./support.js";

const AI_ENDPOINT = "valex-ai";
const MAX_HISTORY = 60;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_B64 = 850000;

const ASSISTANTS = [
  { id: "maky", name: "Maky", role: "Acheteur", tier: "Gratuit", mode: "buyer", task: "assistant", persona: "maky", color: "free" },
  { id: "vira", name: "Vira", role: "Boutique", tier: "Gratuit", mode: "seller", task: "seller", persona: "vira", color: "free" },
  { id: "macy", name: "Macy", role: "Acheteur", tier: "VAlex Pro", mode: "buyer", task: "assistant", persona: "macy", pro: "buyer", color: "pro" },
  { id: "ulyss", name: "Ulyss", role: "Boutique", tier: "VAlex Pro", mode: "seller", task: "seller", persona: "ulyss", pro: "seller", color: "pro" },
  { id: "luma", name: "Luma", role: "Studio photo", tier: "Gratuit", mode: "seller", task: "seller_photo", persona: "photo", photo: true, color: "free" },
  { id: "luma_pro", name: "Luma Pro", role: "Studio photo", tier: "VAlex Pro", mode: "seller", task: "seller_photo", persona: "photo_pro", pro: "seller", photo: true, color: "pro" },
];

const ICONS = {
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/></svg>',
  bot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="13" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.1 1.9-1.7 2.9-2.2-.5a7.8 7.8 0 0 1-1.7 1l-.5 2.2h-3.4l-.5-2.2a7.8 7.8 0 0 1-1.7-1l-2.2.5-1.7-2.9 1.1-1.9a7.8 7.8 0 0 1 0-2l-1.1-1.9 1.7-2.9 2.2.5a7.8 7.8 0 0 1 1.7-1l.5-2.2h3.4l.5 2.2a7.8 7.8 0 0 1 1.7 1l2.2-.5 1.7 2.9-1.1 1.9a7.8 7.8 0 0 1 0 2Z"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-8-8 18-2-8-8-2Z"/><path d="m11 13 5-5"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 10.5a6.5 6.5 0 0 0 13 0M12 17v4M8.5 21h7"/></svg>',
  micStop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>',
  history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
};

const CSS = `
.agentbtn{z-index:89}
.vahub-head{display:grid;grid-template-columns:42px minmax(0,1fr) 40px 36px;gap:8px;align-items:center;padding:10px 12px;background:#FFFCF7;border-bottom:1px solid #E8E4DE}
.vahub-icon{width:40px;height:40px;display:grid;place-items:center;border:1px solid #E8E4DE;border-radius:13px;background:#fff;color:#17223B;cursor:pointer}
.vahub-icon svg{width:20px;height:20px}
.vahub-icon.primary{background:#111;color:#FF7A24;border-color:#111}
.vahub-icon.settings{border:0;background:transparent;color:#17223B}
.vahub-history{min-width:0;display:flex;align-items:center;gap:8px;text-align:left;border:0;background:transparent;padding:4px 2px;cursor:pointer}
.vahub-history svg{width:19px;height:19px;flex:0 0 auto;color:#B98524}
.vahub-history span{min-width:0;display:flex;flex-direction:column;gap:1px}
.vahub-history strong{font-size:13px;line-height:1.25;color:#151B2C;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vahub-history small{font-size:10.5px;color:#777F8E;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vahub-pop{position:absolute;z-index:8;top:62px;left:12px;right:12px;max-height:min(62dvh,480px);overflow:auto;background:#fff;border:1px solid #E4E2DE;border-radius:16px;padding:9px;box-shadow:0 14px 40px rgba(15,27,54,.18)}
.vahub-pop[hidden]{display:none!important}
.vahub-pop-title{font-size:12px;font-weight:800;color:#747B89;padding:6px 8px 9px;text-transform:uppercase;letter-spacing:.04em}
.vahub-assistant{width:100%;display:flex;align-items:center;gap:10px;padding:11px 9px;border:0;border-radius:12px;background:#fff;text-align:left;cursor:pointer}
.vahub-assistant:hover,.vahub-assistant.active{background:#FFF7E8}
.vahub-assistant:disabled{opacity:.65;cursor:not-allowed}
.vahub-avatar{width:36px;height:36px;flex:0 0 auto;border-radius:12px;display:grid;place-items:center;background:#111;color:#F28B39;font-size:13px;font-weight:800}
.vahub-assistant.pro .vahub-avatar{background:#FFF4D8;color:#A47716;border:1px solid #E7C76F}
.vahub-assistant-copy{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.vahub-assistant-copy strong{font-size:14px;color:#17223B}
.vahub-assistant-copy small{font-size:11px;color:#727A89}
.vahub-tier{font-size:10px;font-weight:800;border-radius:999px;padding:4px 7px;background:#F2F3F5;color:#667085;white-space:nowrap}
.vahub-tier.pro{background:#FFF3D1;color:#91670C}
.vahub-lock{font-size:15px;color:#8A8F99}
.vahub-log{flex:1;min-height:120px;overflow:auto;padding:14px 13px 8px;display:flex;flex-direction:column;gap:11px;background:#FAFAF9;overscroll-behavior:contain}
.vahub-empty{margin:auto;max-width:29ch;text-align:center;color:#737B89;font-size:14px;line-height:1.55}
.vahub-message{max-width:88%;display:flex;flex-direction:column;gap:4px;align-items:flex-start}
.vahub-message.user{align-self:flex-end;align-items:flex-end}
.vahub-who{font-size:10.5px;color:#737B89;padding:0 4px}
.vahub-bubble{padding:10px 12px;border:1px solid #E5E5E3;border-radius:14px 14px 14px 4px;background:#fff;color:#202637;font-size:14px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
.vahub-message.user .vahub-bubble{background:#111;color:#fff;border-color:#111;border-radius:14px 14px 4px 14px}
.vahub-image{display:block;max-width:190px;max-height:190px;object-fit:contain;border-radius:10px;margin-top:7px}
.vahub-typing{font-size:12px;color:#8A6A28;padding:2px 4px}
.vahub-status{min-height:18px;padding:2px 14px 5px;font-size:11px;color:#A15B18;background:#FFFCF7}
.vahub-composer{display:flex!important;flex:0 0 auto;position:relative;z-index:2;gap:8px;align-items:flex-end;padding:9px 12px calc(9px + env(safe-area-inset-bottom,0px));background:#FFFCF7;border-top:1px solid #E8E4DE;visibility:visible;opacity:1}
.vahub-composer textarea{display:block!important;visibility:visible;flex:1 1 auto;min-width:0;resize:none;min-height:44px;max-height:120px;border:1px solid #E2E3E6;border-radius:15px;padding:10px 12px;background:#F8F8F8;font:inherit;font-size:14px;color:#17223B}
.vahub-send,.vahub-photo,.vahub-mic{width:44px;height:44px;flex:0 0 auto;display:grid;place-items:center;border-radius:14px;border:1px solid #FF6A00;background:#FF6A00;color:#fff;cursor:pointer}
.vahub-send svg,.vahub-photo svg,.vahub-mic svg{width:20px;height:20px}
.vahub-mic{border-color:#E5E1D8;background:#FFF7E5;color:#17223B}
.vahub-mic.is-active{border-color:#D34A28;background:#FFF0EA;color:#B42318}
.vahub-mic:disabled{opacity:.42;cursor:not-allowed}
.vahub-send:disabled{opacity:.45;cursor:not-allowed}
.vahub-photo{border-color:#E5E1D8;background:#FFF7E5;color:#17223B}
.vahub-photo[hidden]{display:none!important}
.vahub-photo-preview{display:flex;align-items:center;gap:8px;padding:0 12px 8px;background:#FFFCF7;font-size:11px;color:#777}
.vahub-photo-preview button{border:0;background:none;color:#B42318;font-weight:700}
.vahub-discovery{width:100%;display:flex;flex-direction:column;gap:10px;padding:10px 12px 12px;background:#FFFCF7;border-top:1px solid #eee8dc;max-height:48dvh;overflow:auto}
.vahub-discovery[hidden]{display:none!important}
.vahub-discovery-title{font-size:13px;font-weight:800;color:#17223B}
.vahub-discovery-copy{font-size:12px;line-height:1.45;color:#667085}
.vahub-discovery-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.vahub-discovery input{min-width:0;flex:1 1 160px;padding:10px;border:1px solid #dedbd4;border-radius:9px;background:#fff;color:#17223B;font:inherit;font-size:13px}
.vahub-discovery button{border:1px solid #ddd6c8;border-radius:9px;padding:9px 11px;background:#fff;color:#17223B;font-size:12px;font-weight:800}
.vahub-discovery button.primary{background:#151515;color:#fff;border-color:#151515}
.vahub-discovery-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.vahub-discovery-card{min-width:0;border:1px solid #e8e3d9;border-radius:11px;background:#fff;padding:8px;display:flex;flex-direction:column;gap:6px}
.vahub-discovery-card img{width:100%;height:112px;object-fit:contain;background:#f8f7f4;border-radius:7px}
.vahub-discovery-card strong{font-size:11px;color:#17223B;line-height:1.35}
.vahub-discovery-card small{font-size:10px;color:#667085;line-height:1.4}
.vahub-discovery-card button{width:100%;font-size:10px;padding:7px}
.vahub-discovery-match{font-size:10px;font-weight:800;color:#805d17}
.vahub-discovery-note{border-left:3px solid #c7a450;padding:7px 9px;background:#fff8e7;color:#65532d;font-size:11px;line-height:1.45}
@media(max-width:360px){.vahub-discovery-grid{grid-template-columns:1fr}.vahub-discovery-card img{height:145px}}
.vahub-setting-line{display:flex;justify-content:space-between;gap:12px;padding:10px 8px;border-bottom:1px solid #F0F0EF;font-size:13px;color:#293246}
.vahub-setting-line strong{color:#111}
.vahub-pack{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 8px;border:1px solid #E9E7E2;border-radius:12px;margin:7px 0}
.vahub-pack button{border:1px solid #D9DDE4;border-radius:9px;padding:6px 9px;background:#F5F6F8;color:#7B8290;font-size:11px;font-weight:700}
.vahub-secondary{width:100%;margin-top:9px;padding:10px;border:1px solid #E1E2E5;border-radius:11px;background:#fff;color:#283348;font-weight:700}
.vahub-new{width:100%;display:flex;align-items:center;gap:8px;padding:10px;border:0;border-radius:10px;background:#FFF7E5;color:#7C5A13;font-weight:800;margin-bottom:7px}
.vahub-new svg{width:17px;height:17px}
.vahub-date{font-size:10px;color:#8A909C;margin-top:2px}
/* Clavier ouvert : la marge réservée en bas de l'écran (barre système) devient un vide, on la retire. */
.vahub-composer:focus-within{padding-bottom:9px}
@media(pointer:coarse){#agentShell .agent__panel{max-height:100%}#agentShell:focus-within{padding-bottom:0}}
/* La barre du bas (z-index 1300 ajouté au service) recouvrait la zone d’écriture. */
#agentShell{z-index:1500}
body.agentopen #tabbar{display:none!important}
@media(max-width:599px),(max-height:599px) and (pointer:coarse){#agentShell{grid-template-rows:100%;place-items:stretch;padding:0}#agentShell .agent__panel{width:100%;height:100%;max-height:100%;border-radius:0}#agentShell .vahub-head{padding-top:calc(10px + env(safe-area-inset-top,0px))}#agentShell .vahub-composer textarea{font-size:16px}}
@media(max-width:599px){.vahub-head{grid-template-columns:42px minmax(0,1fr) 38px 34px}.vahub-pop{left:9px;right:9px;top:58px}.vahub-message{max-width:92%}}
`;

function mountVAlexAIHub() {
  if (document.getElementById("agentShell")) return;
  if (!document.getElementById("vahub-style")) {
    const style = document.createElement("style");
    style.id = "vahub-style";
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const launcher = document.createElement("button");
  launcher.id = "agentBtn";
  launcher.type = "button";
  launcher.className = "agentbtn";
  launcher.setAttribute("aria-label", "Ouvrir les assistants IA VAlex");
  launcher.title = "Assistants IA VAlex";
  launcher.innerHTML = ICONS.chat + "<span>Assistant IA</span>";

  const shell = document.createElement("div");
  shell.id = "agentShell";
  shell.className = "agent";
  shell.hidden = true;
  shell.innerHTML = `
    <div class="agent__bg" data-vahub-close></div>
    <section class="agent__panel" role="dialog" aria-modal="true" aria-label="Assistants IA VAlex">
      <header class="vahub-head">
        <button type="button" class="vahub-icon primary" id="vahub-assistant-btn" aria-label="Choisir un assistant" aria-expanded="false">${ICONS.bot}</button>
        <button type="button" class="vahub-history" id="vahub-history-btn" aria-label="Afficher les anciennes conversations" aria-expanded="false">
          ${ICONS.history}<span><strong id="vahub-current-title">Nouvelle conversation</strong><small id="vahub-current-subtitle">Historique des conversations</small></span>
        </button>
        <button type="button" class="vahub-icon settings" id="vahub-settings-btn" aria-label="Paramètres et crédits" aria-expanded="false">${ICONS.settings}</button>
        <button type="button" class="agent__x" data-vahub-close aria-label="Fermer">${ICONS.close}</button>
      </header>
      <section class="vahub-pop" id="vahub-assistant-pop" hidden aria-label="Tous les assistants"></section>
      <section class="vahub-pop" id="vahub-history-pop" hidden aria-label="Anciennes conversations"></section>
      <section class="vahub-pop" id="vahub-settings-pop" hidden aria-label="Paramètres et crédits"></section>
      <div class="vahub-log" id="vahub-log" role="log" aria-live="polite" aria-relevant="additions"></div>
      <div class="vahub-photo-preview" id="vahub-photo-preview" hidden></div>
      <section class="vahub-discovery" id="vahub-discovery" hidden aria-live="polite"></section>
      <div class="vahub-status" id="vahub-status" role="status"></div>
      <form class="vahub-composer" id="vahub-form" autocomplete="off">
        <textarea id="vahub-input" rows="1" maxlength="2000" placeholder="Écrivez votre message…" aria-label="Votre message"></textarea>
        <button type="button" class="vahub-mic" id="vahub-mic" aria-label="Démarrer la dictée vocale" aria-pressed="false" title="Dictée française · 1 crédit réservé par tranche de 60 secondes">${ICONS.mic}</button>
        <input id="vahub-file" type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif" hidden>
        <button type="button" class="vahub-photo" id="vahub-photo-btn" aria-label="Joindre une image" title="Joindre une image">${ICONS.image}</button>
        <button type="submit" class="vahub-send" id="vahub-send" aria-label="Envoyer" disabled>${ICONS.send}</button>
      </form>
    </section>`;

  document.body.append(launcher, shell);

  const state = {
    open: false,
    user: null,
    selected: "maky",
    current: null,
    messages: [],
    history: [],
    proBuyer: false,
    proSeller: false,
    costs: [],
    balances: [],
    packs: [],
    busy: false,
    photoFile: null,
    photoData: null,
    ticketId: null,
    authenticated: false,
    ephemeralMessages: [],
    voice: null,
    voiceBusy: false,
    discoveryBusy: false,
    discoveryResult: null,
  };

  const $ = (id) => document.getElementById(id);
  const client = () => {
    if (!window.sb) throw new Error("Le service VAlex n’est pas prêt. Rechargez la page.");
    return window.sb;
  };
  const setComposerAvailability = (enabled) => {
    state.authenticated = Boolean(enabled);
    const input = $("vahub-input");
    const send = $("vahub-send");
    const photo = $("vahub-photo-btn");
    const mic = $("vahub-mic");
    // Writing stays available; authentication is enforced securely on submit.
    if (input) {
      input.disabled = false;
      input.placeholder = "Écrivez votre message…";
    }
    if (photo) photo.disabled = false;
    if (mic) mic.disabled = !state.authenticated || state.busy || state.voiceBusy || Boolean(selectedAssistant()?.photo);
    if (send) send.disabled = state.busy || !(input?.value.trim() || state.photoData);
  };
  const selectedAssistant = () => ASSISTANTS.find((a) => a.id === state.selected) || ASSISTANTS[0];
  const setStatus = (message, isError = false) => {
    const node = $("vahub-status");
    if (!node) return;
    node.textContent = message || "";
    node.style.color = isError ? "#B42318" : "";
  };
  const closePops = () => {
    ["vahub-assistant-pop", "vahub-history-pop", "vahub-settings-pop"].forEach((id) => { $(id).hidden = true; });
    ["vahub-assistant-btn", "vahub-history-btn", "vahub-settings-btn"].forEach((id) => $(id).setAttribute("aria-expanded", "false"));
  };
  const showPop = (id, buttonId) => {
    const opening = $(id).hidden;
    closePops();
    if (opening) {
      $(id).hidden = false;
      $(buttonId).setAttribute("aria-expanded", "true");
    }
  };
  const signedInUser = async () => {
    const auth = client().auth;
    // Read the persisted browser session first. Calling getUser() without one
    // produces Supabase's raw "Auth session missing!" error.
    const { data: sessionData, error: sessionError } = await auth.getSession();
    if (sessionError) {
      setComposerAvailability(false);
      throw new Error("Impossible de lire votre session VAlex. Rechargez la page puis reconnectez-vous si nécessaire.");
    }
    if (!sessionData?.session?.user) {
      state.user = null;
      setComposerAvailability(false);
      throw new Error("Votre session VAlex n’est pas active. Connectez-vous dans Mon compte, puis rouvrez l’assistant.");
    }
    const { data, error } = await auth.getUser();
    if (error || !data?.user) {
      setComposerAvailability(false);
      throw new Error("Votre session VAlex doit être renouvelée. Reconnectez-vous dans Mon compte, puis rouvrez l’assistant.");
    }
    const nextUser = data.user;
    const previousId = state.user?.id || null;
    const nextId = nextUser?.id || null;
    if (previousId !== nextId) {
      if (state.voice) void stopVoiceCapture(true);
      state.current = null;
      state.messages = [];
      state.ephemeralMessages = [];
      state.history = [];
      state.ticketId = null;
      state.selected = "maky";
      state.proBuyer = false;
      state.proSeller = false;
      state.balances = [];
      state.packs = [];
    }
    state.user = nextUser;
    setComposerAvailability(true);
    return state.user;
  };

  async function importLegacyHistory(userId) {
    const legacyKey = "valex-studio-v2:" + userId;
    try {
      const raw = localStorage.getItem(legacyKey);
      if (raw) {
        const legacy = JSON.parse(raw);
        if (legacy && Array.isArray(legacy.sessions)) {
          const rows = legacy.sessions.filter((c) => c && c.id && Array.isArray(c.msgs)).map((c) => ({
            id: String(c.id).slice(0, 128),
            title: String(c.title || "Conversation importée").slice(0, 80),
            updated: Number(c.updated) || Date.now(),
            msgs: c.msgs.slice(0, 40).map((m) => ({
              role: m?.role === "user" ? "user" : (m?.role === "ai" || m?.role === "assistant") ? "assistant" : null,
              text: String(m?.text || "").slice(0, 4000),
              ai: String(m?.ai || "maky"),
            })).filter((m) => m.role && m.text.trim()),
          }));
          // The import RPC caps each JSON payload at 1 MB. One legacy
          // conversation can contain 40 messages, so import one at a time.
          // The SQL function is idempotent and safely skips completed IDs.
          for (let i = 0; i < rows.length; i += 1) {
            const { error } = await client().rpc("import_legacy_ai_history", {
              p_owner_id: userId,
              p_conversations: rows.slice(i, i + 1),
            });
            if (error) throw error;
          }
          localStorage.removeItem(legacyKey);
        }
      }
    } catch (error) {
      console.warn("[VAlex AI] Import de l’ancien Studio non terminé; le cache est conservé temporairement.", error);
    }

    // Migrate the previous support-panel transcript too, then remove its tab-only cache.
    try {
      const legacySupportRaw = sessionStorage.getItem("valex_agent_chat_v1");
      if (legacySupportRaw) {
        const legacySupport = JSON.parse(legacySupportRaw);
        if (legacySupport?.ownerId === userId && Array.isArray(legacySupport.messages)) {
          const conversation = {
            id: "legacy-support-" + String(legacySupport.ticketId || "session").slice(0, 110),
            title: "Ancienne conversation d’assistance",
            updated: Date.now(),
            msgs: legacySupport.messages.slice(-40).map((m) => ({
              role: m?.role === "user" ? "user" : m?.role === "assistant" ? "assistant" : null,
              text: String(m?.content || "").slice(0, 4000),
              ai: "maky",
            })).filter((m) => m.role && m.text.trim()),
          };
          if (conversation.msgs.length) {
            const { error } = await client().rpc("import_legacy_ai_history", {
              p_owner_id: userId,
              p_conversations: [conversation],
            });
            if (error) throw error;
          }
          sessionStorage.removeItem("valex_agent_chat_v1");
        } else {
          // Do not leave another account's transcript in a shared browser tab.
          sessionStorage.removeItem("valex_agent_chat_v1");
        }
      }
    } catch (error) {
      console.warn("[VAlex AI] Ancien historique support non importé; le cache reste temporairement disponible.", error);
    }
  }

  async function loadPersonaStatus() {
    const { data, error } = await client().functions.invoke(AI_ENDPOINT, { body: { task: "persona_status" } });
    if (error) throw error;
    state.proBuyer = data?.pro_buyer === true;
    state.proSeller = data?.pro_seller === true;
    state.costs = Array.isArray(data?.costs) ? data.costs : [];
    renderHeader();
  }

  function isUnlocked(assistant) {
    if (!assistant.pro) return true;
    return assistant.pro === "buyer" ? state.proBuyer : state.proSeller;
  }

  function renderHeader() {
    const assistant = selectedAssistant();
    $("vahub-current-title").textContent = state.current?.title || "Nouvelle conversation";
    $("vahub-current-subtitle").textContent = assistant.name + " · " + assistant.role;
    $("vahub-photo-btn").hidden = false;
    $("vahub-photo-btn").setAttribute("aria-label", "Joindre une image à " + assistant.name);
    $("vahub-photo-btn").title = "Joindre une image à " + assistant.name;
  }

  function messagePersona(message) {
    const id = String(message?.metadata?.assistant_persona || "maky").toLowerCase();
    if (id === "acheteur") return "maky";
    if (id === "boutique") return "vira";
    if (id === "photo") return "luma";
    if (id === "photo_pro") return "luma_pro";
    return id;
  }

  function renderMessages() {
    const log = $("vahub-log");
    log.textContent = "";
    const visibleMessages = [...(state.messages || []), ...(state.ephemeralMessages || [])];
    if (!visibleMessages.length) {
      const empty = document.createElement("p");
      empty.className = "vahub-empty";
      empty.textContent = "Choisissez un assistant avec l’icône à gauche. Les échanges texte sont enregistrés dans votre compte ; les dictées vocales restent temporaires.";
      log.appendChild(empty);
      return;
    }
    visibleMessages.forEach((message) => {
      const role = message.role === "user" ? "user" : "assistant";
      const assistant = ASSISTANTS.find((a) => a.id === messagePersona(message)) || selectedAssistant();
      const row = document.createElement("div");
      row.className = "vahub-message" + (role === "user" ? " user" : "");
      const who = document.createElement("div");
      who.className = "vahub-who";
      who.textContent = role === "user" ? "Vous · " + assistant.name : assistant.name + " · " + assistant.role;
      const bubble = document.createElement("div");
      bubble.className = "vahub-bubble";
      bubble.textContent = message.content || "";
      row.append(who, bubble);
      const images = [message.metadata?.image, ...(Array.isArray(message.metadata?.images) ? message.metadata.images : [])].filter((v) => typeof v === "string" && v);
      images.slice(0, 3).forEach((src) => {
        const image = document.createElement("img");
        image.className = "vahub-image";
        image.src = src;
        image.alt = "Résultat image de VAlex";
        image.loading = "lazy";
        row.appendChild(image);
      });
      log.appendChild(row);
    });
    log.scrollTop = log.scrollHeight;
  }


  function setVoiceButtonActive(active) {
    const button = $("vahub-mic");
    if (!button) return;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
    button.setAttribute("aria-label", active ? "Terminer la dictée vocale" : "Démarrer la dictée vocale");
    button.title = active
      ? "Terminer la dictée"
      : "VAlex Pro : quota vocal inclus si disponible. Sinon 1 crédit par dictée de 60 secondes. Réponse IA au tarif habituel.";
    button.innerHTML = active ? ICONS.micStop : ICONS.mic;
  }

  function stopVoiceMedia(voice) {
    try { voice.processor?.disconnect(); } catch (_) {}
    try { voice.source?.disconnect(); } catch (_) {}
    try { voice.gain?.disconnect(); } catch (_) {}
    try { voice.stream?.getTracks()?.forEach((track) => track.stop()); } catch (_) {}
    try { if (voice.context && voice.context.state !== "closed") void voice.context.close(); } catch (_) {}
  }

  async function cancelVoiceReservation(sessionId) {
    if (!sessionId) return;
    try {
      await client().functions.invoke("valex-ai-voice-token", {
        body: { action: "cancel", session_id: sessionId },
      });
    } catch (_) {}
  }

  function toPcm16(input, inputRate, outputRate) {
    const ratio = inputRate / outputRate;
    const length = Math.floor(input.length / ratio);
    const output = new Int16Array(length);
    for (let index = 0; index < length; index++) {
      const start = Math.floor(index * ratio);
      const end = Math.min(input.length, Math.floor((index + 1) * ratio));
      let total = 0;
      for (let sample = start; sample < end; sample++) total += input[sample];
      let value = end > start ? total / (end - start) : input[start] || 0;
      value = Math.max(-1, Math.min(1, value));
      output[index] = value < 0 ? value * 0x8000 : value * 0x7fff;
    }
    return output;
  }

  function voiceTranscript(voice) {
    return (voice.finalParts || []).join(" ").replace(/\s+/g, " ").trim()
      || String(voice.interim || "").replace(/\s+/g, " ").trim();
  }

  function renderVoiceSpeech(text) {
    if (!state.open || document.hidden) return;
    if (!("speechSynthesis" in window) || typeof window.SpeechSynthesisUtterance !== "function") {
      setStatus("Réponse prête. La lecture vocale n’est pas disponible sur ce navigateur.");
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(String(text || "").slice(0, 6000));
      utterance.lang = "fr-FR";
      utterance.rate = 1;
      const voices = window.speechSynthesis.getVoices();
      const frenchVoice = voices.find((voice) => /^fr(?:-|$)/i.test(voice.lang));
      if (frenchVoice) utterance.voice = frenchVoice;
      utterance.onerror = () => setStatus("La réponse est affichée. La voix du téléphone n’a pas pu la lire.");
      window.speechSynthesis.speak(utterance);
    } catch (_) {
      setStatus("Réponse prête. Activez une voix française dans les réglages du téléphone pour l’écouter.");
    }
  }

  async function requestVoiceAnswer(transcript, assistant) {
    state.ephemeralMessages.push({
      role: "user",
      content: transcript,
      metadata: { assistant_persona: assistant.persona, voice_ephemeral: true },
    });
    renderMessages();
    state.busy = true;
    setComposerAvailability(state.authenticated);
    setStatus("Votre demande est transcrite. L’assistant prépare sa réponse…");
    try {
      const { data, error } = await client().functions.invoke(AI_ENDPOINT, {
        body: {
          task: assistant.task,
          assistant_mode: assistant.mode,
          assistant_persona: assistant.persona,
          question: transcript.slice(0, 1200),
          language: "fr",
        },
      });
      if (error) {
        let message = error.message || "L’assistant est momentanément indisponible.";
        try {
          const response = error.context;
          if (response && typeof response.json === "function") {
            const payload = await response.json();
            if (payload?.error) message = payload.error;
          }
        } catch (_) {}
        throw new Error(message);
      }
      if (data?.error) throw new Error(data.error);
      const answer = String(data?.answer || data?.note || "").trim();
      if (!answer) throw new Error("L’assistant n’a pas retourné de réponse exploitable.");
      state.ephemeralMessages.push({
        role: "assistant",
        content: answer,
        metadata: { assistant_persona: assistant.persona, voice_ephemeral: true },
      });
      renderMessages();
      setStatus("Réponse VAlex prête. Lecture vocale en cours…");
      renderVoiceSpeech(answer);
    } catch (error) {
      setStatus(error?.message || "Impossible d’obtenir la réponse vocale.", true);
    } finally {
      state.busy = false;
      setComposerAvailability(state.authenticated);
    }
  }

  async function finishVoiceClient(voice, message = {}) {
    if (!voice || voice.completed) return;
    voice.completed = true;
    stopVoiceMedia(voice);
    if (state.voice === voice) state.voice = null;
    state.voiceBusy = false;
    setVoiceButtonActive(false);
    setComposerAvailability(state.authenticated);

    if (!voice.ready && voice.sessionId) await cancelVoiceReservation(voice.sessionId);
    const transcript = voiceTranscript(voice);
    if (voice.cancelled) {
      setStatus("");
      return;
    }
    if (!transcript || message.success === false) {
      const reason = message.message ? String(message.message) + " " : "La dictée vocale n’a pas abouti. ";
      setStatus(reason + "Vous pouvez aussi saisir votre demande dans le champ de texte ci-dessous.", true);
      return;
    }
    await requestVoiceAnswer(transcript, voice.assistant);
  }

  async function stopVoiceCapture(cancel = false) {
    const voice = state.voice;
    if (!voice || voice.stopping || voice.completed) return;
    voice.stopping = true;
    voice.cancelled = Boolean(cancel);
    stopVoiceMedia(voice);
    setStatus(cancel ? "Annulation de la dictée…" : "Finalisation de la transcription…");
    if (voice.socket?.readyState === WebSocket.OPEN) {
      try { voice.socket.send(JSON.stringify({ type: cancel ? "cancel" : "stop" })); }
      catch (_) {
        await cancelVoiceReservation(voice.sessionId);
        await finishVoiceClient(voice, { success: false });
      }
    } else {
      await cancelVoiceReservation(voice.sessionId);
      await finishVoiceClient(voice, { success: false });
    }
  }

  async function startVoiceCapture() {
    if (state.voice) {
      await stopVoiceCapture(false);
      return;
    }
    if (state.busy || state.voiceBusy) return;
    const assistant = selectedAssistant();
    if (assistant.photo) {
      setStatus("La dictée vocale est disponible avec les assistants acheteur et boutique, pas avec le Studio photo.", true);
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof window.WebSocket !== "function") {
      setStatus("La dictée vocale nécessite un navigateur récent et une connexion HTTPS.", true);
      return;
    }

    state.voiceBusy = true;
    setComposerAvailability(state.authenticated);
    setStatus("Autorisez le microphone pour démarrer la dictée française…");
    let stream = null;
    let voice = null;
    try {
      await signedInUser();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const { data, error } = await client().functions.invoke("valex-ai-voice-token", {
        body: { action: "prepare", assistant_mode: assistant.mode },
      });
      if (error || !data?.ok || !data?.ticket || !data?.session_id) {
        let message = data?.error || error?.message || "La session vocale n’a pas pu être préparée.";
        try {
          const response = error?.context;
          if (response && typeof response.json === "function") {
            const payload = await response.json();
            if (payload?.error) message = payload.error;
          }
        } catch (_) {}
        throw new Error(message);
      }

      const endpoint = new URL("/functions/v1/valex-ai-voice-stream", client().supabaseUrl);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(endpoint.toString(), ["valex-voice", data.ticket]);
      socket.binaryType = "arraybuffer";
      voice = {
        socket,
        stream,
        sessionId: data.session_id,
        assistant,
        finalParts: [],
        interim: "",
        ready: false,
        completed: false,
        stopping: false,
        cancelled: false,
        context: null,
        source: null,
        processor: null,
        gain: null,
      };
      state.voice = voice;

      let resolveReady;
      let rejectReady;
      const readyPromise = new Promise((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });
      const readyTimeout = setTimeout(() => rejectReady(new Error("Le service vocal n’a pas répondu. Réessayez.")), 9000);

      socket.addEventListener("open", () => {
        setStatus("Connexion sécurisée établie. Préparation du microphone…");
      }, { once: true });
      socket.addEventListener("message", (event) => {
        let message;
        try { message = JSON.parse(String(event.data)); } catch (_) { return; }
        if (message.type === "ready") {
          voice.ready = true;
          resolveReady(true);
          setStatus("Parlez maintenant en français. La dictée s’arrête après une seconde de silence.");
          return;
        }
        if (message.type === "deepgram") {
          const payload = message.payload || {};
          const text = String(payload.channel?.alternatives?.[0]?.transcript || "").trim();
          if (text) {
            if (payload.is_final === true || payload.speech_final === true) {
              const previous = voice.finalParts[voice.finalParts.length - 1] || "";
              if (previous !== text) voice.finalParts.push(text);
              voice.interim = "";
            } else {
              voice.interim = text;
            }
            const preview = voiceTranscript(voice).slice(-220);
            setStatus(preview ? "Vous : " + preview : "Écoute en cours…");
          }
          return;
        }
        if (message.type === "limit_reached") {
          setStatus("La limite de 60 secondes est atteinte. Finalisation…");
          return;
        }
        if (message.type === "error") {
          if (!voice.ready) rejectReady(new Error(message.message || "Le service vocal est indisponible."));
          void finishVoiceClient(voice, { success: false, message: message.message });
          return;
        }
        if (message.type === "done") {
          clearTimeout(readyTimeout);
          void finishVoiceClient(voice, message);
        }
      });
      socket.addEventListener("error", () => {
        if (!voice.ready) rejectReady(new Error("Connexion vocale impossible. Réessayez."));
        else void finishVoiceClient(voice, { success: false, message: "La connexion vocale a été interrompue." });
      });
      socket.addEventListener("close", () => {
        if (!voice.completed) {
          if (!voice.ready) rejectReady(new Error("Le service vocal a fermé la connexion."));
          void finishVoiceClient(voice, { success: false, message: "La connexion vocale a été fermée." });
        }
      });

      await readyPromise;
      clearTimeout(readyTimeout);

      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) throw new Error("La capture audio n’est pas prise en charge par ce navigateur.");
      const context = new AudioContextCtor({ sampleRate: 16000 });
      await context.resume();
      const sourceNode = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      const gain = context.createGain();
      gain.gain.value = 0;
      processor.onaudioprocess = (event) => {
        if (state.voice !== voice || voice.stopping || voice.completed || socket.readyState !== WebSocket.OPEN) return;
        if (socket.bufferedAmount > 512000) return;
        const input = event.inputBuffer.getChannelData(0);
        const pcm = toPcm16(input, context.sampleRate, 16000);
        if (pcm.length) socket.send(pcm.buffer);
      };
      sourceNode.connect(processor);
      processor.connect(gain);
      gain.connect(context.destination);
      voice.context = context;
      voice.source = sourceNode;
      voice.processor = processor;
      voice.gain = gain;
      state.voiceBusy = false;
      setVoiceButtonActive(true);
      setComposerAvailability(state.authenticated);
      setStatus(data.pro_quota_reserved
        ? "Quota vocal VAlex Pro réservé. Parlez maintenant en français (60 secondes maximum)."
        : "1 crédit vocal réservé. La réponse IA reste facturée au tarif habituel. Parlez en français (60 secondes maximum).");
    } catch (error) {
      if (voice) {
        voice.cancelled = true;
        stopVoiceMedia(voice);
        try { if (voice.socket?.readyState === WebSocket.OPEN) voice.socket.send(JSON.stringify({ type: "cancel" })); } catch (_) {}
        if (!voice.ready && voice.sessionId) await cancelVoiceReservation(voice.sessionId);
        if (state.voice === voice) state.voice = null;
      } else {
        try { stream?.getTracks()?.forEach((track) => track.stop()); } catch (_) {}
      }
      state.voiceBusy = false;
      setVoiceButtonActive(false);
      setComposerAvailability(state.authenticated);
      setStatus(error?.message || "La dictée vocale n’a pas pu démarrer.", true);
    }
  }

  async function enableAssistantSwitching(conversation) {
    if (!conversation?.id || conversation.assistant_mode === "auto") return;
    const { error } = await client().from("ai_conversations")
      .update({ assistant_mode: "auto" })
      .eq("id", conversation.id);
    if (error) throw error;
    conversation.assistant_mode = "auto";
  }

  function applyConversationAssistant(conversation) {
    const latest = [...state.messages].reverse().find((m) => m.metadata?.assistant_persona);
    if (latest) {
      const persona = messagePersona(latest);
      if (ASSISTANTS.some((a) => a.id === persona)) {
        state.selected = persona;
        return;
      }
    }
    state.selected = conversation?.assistant_mode === "seller" ? "vira" : "maky";
  }

  async function loadHistory() {
    const user = await signedInUser();
    await importLegacyHistory(user.id);
    const { data, error } = await client().from("ai_conversations")
      .select("id,title,updated_at,assistant_mode")
      .is("archived_at", null)
      .order("updated_at", { ascending: false })
      .limit(80);
    if (error) throw error;
    state.history = data || [];
    renderHistory();
  }

  function renderHistory() {
    const pop = $("vahub-history-pop");
    pop.textContent = "";
    const title = document.createElement("div");
    title.className = "vahub-pop-title";
    title.textContent = "Vos conversations enregistrées";
    pop.appendChild(title);
    const fresh = document.createElement("button");
    fresh.type = "button";
    fresh.className = "vahub-new";
    fresh.innerHTML = ICONS.plus + "<span>Nouvelle conversation</span>";
    fresh.addEventListener("click", () => {
      if (state.voice) void stopVoiceCapture(true);
      state.current = null;
      state.messages = [];
      state.ephemeralMessages = [];
      state.ticketId = null;
      clearPhoto();
      closePops();
      renderHeader();
      renderMessages();
      setStatus("");
    });
    pop.appendChild(fresh);
    if (!state.history.length) {
      const empty = document.createElement("div");
      empty.className = "vahub-pop-title";
      empty.textContent = "Aucune conversation enregistrée pour le moment.";
      pop.appendChild(empty);
      return;
    }
    state.history.forEach((conversation) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "vahub-assistant" + (state.current?.id === conversation.id ? " active" : "");
      const copy = document.createElement("span");
      copy.className = "vahub-assistant-copy";
      const name = document.createElement("strong");
      name.textContent = conversation.title || "Conversation";
      const date = document.createElement("small");
      date.className = "vahub-date";
      date.textContent = new Date(conversation.updated_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
      copy.append(name, date);
      button.append(copy);
      button.addEventListener("click", async () => {
        if (state.busy || state.voice || state.voiceBusy) {
          setStatus("Terminez la dictée vocale avant de changer de conversation.", true);
          return;
        }
        try {
          const { data, error } = await client().from("ai_conversation_messages")
            .select("id,role,content,metadata,created_at")
            .eq("conversation_id", conversation.id)
            .order("created_at", { ascending: true })
            .limit(MAX_HISTORY);
          if (error) throw error;
          state.current = conversation;
          state.messages = data || [];
          state.ephemeralMessages = [];
          applyConversationAssistant(conversation);
          await enableAssistantSwitching(conversation);
          clearPhoto();
          closePops();
          renderHeader();
          renderMessages();
          setStatus("");
        } catch (error) {
          setStatus(error.message || "Impossible de charger cette conversation.", true);
        }
      });
      pop.appendChild(button);
    });
  }

  async function loadCreditData() {
    const [{ data: balanceData, error: balanceError }, { data: packs, error: packError }] = await Promise.all([
      client().rpc("my_credits"),
      client().from("credit_packs").select("code,side,kind,credits,price_gds").eq("active", true).order("price_gds", { ascending: true }),
    ]);
    if (balanceError) throw balanceError;
    if (packError) throw packError;
    state.balances = Array.isArray(balanceData?.balances) ? balanceData.balances : [];
    state.packs = packs || [];
    renderSettings();
  }

  function creditTotal(side, kind) {
    return state.balances.filter((b) => b.side === side && (!kind || b.kind === kind))
      .reduce((sum, b) => sum + (Number(b.remaining) || 0), 0);
  }

  function renderSettings() {
    const pop = $("vahub-settings-pop");
    pop.textContent = "";
    const heading = document.createElement("div");
    heading.className = "vahub-pop-title";
    heading.textContent = "Crédits IA";
    pop.appendChild(heading);
    const buyer = document.createElement("div");
    buyer.className = "vahub-setting-line";
    buyer.innerHTML = "<span>Crédits acheteur</span><strong>" + creditTotal("buyer", "chat") + "</strong>";
    const seller = document.createElement("div");
    seller.className = "vahub-setting-line";
    seller.innerHTML = "<span>Crédits boutique</span><strong>" + creditTotal("seller", "general") + "</strong>";
    const photo = document.createElement("div");
    photo.className = "vahub-setting-line";
    photo.innerHTML = "<span>Crédits photo</span><strong>" + creditTotal("seller", "photo") + "</strong>";
    pop.append(buyer, seller, photo);
    const activeAssistant = selectedAssistant();
    const packKind = activeAssistant.photo ? "photo" : activeAssistant.mode === "buyer" ? "chat" : "general";
    const relevantPacks = state.packs.filter((pack) =>
      pack.side === activeAssistant.mode && pack.kind === packKind
    );
    const packHeading = document.createElement("div");
    packHeading.className = "vahub-pop-title";
    packHeading.textContent = "Packs disponibles";
    pop.appendChild(packHeading);
    if (!relevantPacks.length) {
      const emptyPacks = document.createElement("div");
      emptyPacks.className = "vahub-setting-line";
      emptyPacks.textContent = activeAssistant.photo
        ? "Aucun pack de crédits photo n’est configuré pour le moment."
        : "Aucun pack n’est disponible pour cet assistant.";
      pop.appendChild(emptyPacks);
    }
    relevantPacks.forEach((pack) => {
      const row = document.createElement("div");
      row.className = "vahub-pack";
      const label = document.createElement("span");
      label.textContent = pack.credits + " crédits · " + Number(pack.price_gds).toLocaleString("fr-FR") + " GDS";
      const button = document.createElement("button");
      button.type = "button";
      button.disabled = true;
      button.textContent = "Bientôt";
      button.title = "L’achat de crédits sera activé lorsque le paiement sécurisé sera prêt.";
      row.append(label, button);
      pop.appendChild(row);
    });
    const costHeading = document.createElement("div");
    costHeading.className = "vahub-pop-title";
    costHeading.textContent = "Coût des actions";
    pop.appendChild(costHeading);
    const relevantCosts = state.costs.filter((cost) =>
      cost.side === activeAssistant.mode && (activeAssistant.photo ? cost.kind === "photo" : cost.kind === "chat")
    );
    relevantCosts.forEach((cost) => {
      const row = document.createElement("div");
      row.className = "vahub-setting-line";
      const label = document.createElement("span");
      label.textContent = cost.label;
      const amount = document.createElement("strong");
      amount.textContent = Number(cost.cost_min) === Number(cost.cost_max)
        ? Number(cost.cost_min) + " crédits"
        : Number(cost.cost_min) + "–" + Number(cost.cost_max) + " crédits";
      row.append(label, amount);
      pop.appendChild(row);
    });
    const note = document.createElement("div");
    note.className = "vahub-pop-title";
    note.textContent = "Les soldes sont lus depuis le service sécurisé VAlex. Aucun achat ni débit n’est lancé depuis cet écran tant que le paiement sécurisé des crédits n’est pas activé.";
    pop.appendChild(note);
    const human = document.createElement("button");
    human.type = "button";
    human.className = "vahub-secondary";
    human.textContent = "Parler à un agent humain";
    human.addEventListener("click", transferToHuman);
    pop.appendChild(human);
    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.className = "vahub-secondary";
    refresh.textContent = "Actualiser les crédits";
    refresh.addEventListener("click", () => loadCreditData().catch((e) => setStatus(e.message, true)));
    pop.appendChild(refresh);
  }

  async function ensureConversation(firstText) {
    if (state.current?.id) return state.current;
    const user = await signedInUser();
    const title = String(firstText || "Nouvelle conversation").trim().slice(0, 80) || "Nouvelle conversation";
    const { data, error } = await client().from("ai_conversations")
      .insert({ user_id: user.id, title, assistant_mode: "auto" })
      .select("id,title,updated_at,assistant_mode")
      .single();
    if (error) throw error;
    state.current = data;
    state.history = [data, ...state.history.filter((c) => c.id !== data.id)];
    renderHeader();
    return data;
  }

  function photoActionFor(text) {
    const t = String(text || "").toLowerCase();
    if (/(fond blanc|white background)/.test(t)) return "pro_background";
    if (/(supprimer|retirer|enlever|effacer|détourer).{0,40}(fond|arrière-plan)|remove background/.test(t)) return "remove_background";
    if (/(trois|3).{0,20}(variantes|versions)|three variants/.test(t)) return "three_variants";
    if (/(nouveau décor|new scene|mise en scène|ambiance)/.test(t)) return "new_scene";
    if (/(retouche avancée|retouche précise)/.test(t)) return "protected_retouch";
    return "light_enhance";
  }

  async function prepareImage(file) {
    if (!file || !/^image\/(jpeg|png|webp|avif|heic|heif)$/i.test(file.type)) throw new Error("Format d’image non pris en charge.");
    if (file.size > MAX_IMAGE_BYTES) throw new Error("La photo dépasse 15 Mo.");
    const bitmap = await createImageBitmap(file);
    let width = bitmap.width;
    let height = bitmap.height;
    const scale = Math.min(1, 1280 / Math.max(width, height));
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    let quality = 0.82;
    let dataUrl = canvas.toDataURL("image/jpeg", quality);
    while (dataUrl.length - "data:image/jpeg;base64,".length > MAX_IMAGE_B64 && quality > 0.42) {
      quality -= 0.08;
      dataUrl = canvas.toDataURL("image/jpeg", quality);
    }
    if (dataUrl.length - "data:image/jpeg;base64,".length > MAX_IMAGE_B64) throw new Error("Impossible de réduire cette photo suffisamment. Choisissez une image plus légère.");
    return dataUrl;
  }

  function clearPhoto() {
    state.photoFile = null;
    state.photoData = null;
    state.discoveryResult = null;
    const preview = $("vahub-photo-preview");
    preview.hidden = true;
    preview.textContent = "";
    const discovery = $("vahub-discovery");
    discovery.hidden = true;
    discovery.textContent = "";
    $("vahub-file").value = "";
  }

  function appendDiscoveryButton(parent, label, primary, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    if (primary) button.className = "primary";
    button.addEventListener("click", onClick);
    parent.appendChild(button);
    return button;
  }

  function renderPhotoControls() {
    const preview = $("vahub-photo-preview");
    preview.textContent = "";
    preview.hidden = false;
    const original = document.createElement("img");
    original.className = "vahub-image";
    original.src = state.photoData;
    original.alt = "Photo originale du vendeur";
    original.loading = "lazy";
    preview.appendChild(original);
    const label = document.createElement("span");
    label.textContent = "Photo originale conservée : " + String(state.photoFile?.name || "image jointe").slice(0, 90);
    preview.appendChild(label);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Retirer";
    remove.addEventListener("click", clearPhoto);
    preview.appendChild(remove);
    if (selectedAssistant().photo) {
      appendDiscoveryButton(preview, "Identifier et rechercher", true, () => startImageDiscovery($("vahub-input").value));
    }
  }

  async function callImageDiscovery(body) {
    const { data, error } = await client().functions.invoke("valex-image-discovery", { body });
    if (error) {
      let message = error.message || "La recherche d’images est momentanément indisponible.";
      try {
        const response = error.context;
        if (response && typeof response.json === "function") {
          const payload = await response.json();
          if (payload?.error) message = payload.error;
        }
      } catch (_) {}
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }

  function discoveryImageData() {
    if (!state.photoData) throw new Error("Joignez une photo avant de lancer la recherche.");
    return state.photoData.replace(/^data:image\/jpeg;base64,/i, "");
  }

  function renderDiscoveryConfirmation(data, description) {
    const panel = $("vahub-discovery");
    panel.textContent = "";
    panel.hidden = false;
    const title = document.createElement("div");
    title.className = "vahub-discovery-title";
    title.textContent = "Vérifions le nom du produit";
    const copy = document.createElement("div");
    copy.className = "vahub-discovery-copy";
    copy.textContent = "VAlex a reconnu : " + String(data.product?.product_type || "un produit") + ". Est-ce bien ce nom ? Cette question ne sera pas reposée pour ce produit sur votre compte.";
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 120;
    input.value = String(data.suggested_term || "");
    input.setAttribute("aria-label", "Nom du produit");
    input.placeholder = "Nom du produit en créole ou français";
    const aliases = document.createElement("input");
    aliases.type = "text";
    aliases.maxLength = 300;
    aliases.placeholder = "Autres noms (séparés par des virgules)";
    aliases.setAttribute("aria-label", "Autres noms du produit");
    const row = document.createElement("div");
    row.className = "vahub-discovery-row";
    const buttons = document.createElement("div");
    buttons.className = "vahub-discovery-row";
    appendDiscoveryButton(buttons, "Confirmer et rechercher", true, () => {
      confirmImageNaming(data.concept_id, input.value, aliases.value, description);
    });
    appendDiscoveryButton(buttons, "Ce n’est pas ce produit", false, () => {
      const replacement = $("vahub-input");
      replacement.value = "La photo ne montre pas " + input.value + ". Identifie l’objet à nouveau en tenant compte de cette correction.";
      setStatus("Ajoutez une précision dans le champ de message, puis relancez la recherche.");
      replacement.focus();
    });
    if (Array.isArray(data.known_aliases) && data.known_aliases.length) {
      const known = document.createElement("div");
      known.className = "vahub-discovery-copy";
      known.textContent = "Noms déjà proposés : " + data.known_aliases.join(", ");
      panel.append(title, copy, known, input, aliases, row, buttons);
    } else {
      panel.append(title, copy, input, aliases, row, buttons);
    }
  }

  function safeHttpsUrl(value) {
    try {
      const url = new URL(String(value || ""));
      return url.protocol === "https:" ? url.href : "";
    } catch (_) { return ""; }
  }

  function safeGoogleThumbnailUrl(value) {
    try {
      const url = new URL(String(value || ""));
      const host = url.hostname.toLowerCase();
      const allowed = host === "gstatic.com" || host.endsWith(".gstatic.com") ||
        host === "googleusercontent.com" || host.endsWith(".googleusercontent.com");
      return url.protocol === "https:" && allowed ? url.href : "";
    } catch (_) { return ""; }
  }

  async function prepareDiscoveryIllustration(imageId, card) {
    const button = card.querySelector("button[data-prepare]");
    if (button) { button.disabled = true; button.textContent = "Préparation…"; }
    try {
      const result = await callImageDiscovery({ action: "enhance", image_id: imageId });
      const image = document.createElement("img");
      image.src = result.preview_url;
      image.alt = "Aperçu d’illustration VAlex";
      image.loading = "lazy";
      card.insertBefore(image, card.querySelector("strong"));
      const note = document.createElement("small");
      note.textContent = result.note || "Aperçu d’illustration privé.";
      card.appendChild(note);
      if (button) button.textContent = "Aperçu prêt";
    } catch (error) {
      if (button) { button.disabled = false; button.textContent = "Réessayer"; }
      setStatus(error.message || "Impossible de préparer cet aperçu.", true);
    }
  }

  async function enhanceOriginalPhoto(parent) {
    if (!state.photoData || state.discoveryBusy) return;
    state.discoveryBusy = true;
    const panel = $("vahub-discovery");
    panel.hidden = false;
    setStatus("Amélioration technique de la photo originale, sans génération IA…");
    try {
      const result = await callImageDiscovery({
        action: "enhance_original",
        image: discoveryImageData(),
      });
      const card = document.createElement("article");
      card.className = "vahub-discovery-card";
      const heading = document.createElement("strong");
      heading.textContent = "Aperçu amélioré par code";
      const image = document.createElement("img");
      image.src = result.preview_url;
      image.alt = "Aperçu de la photo originale améliorée";
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      const note = document.createElement("small");
      note.textContent = result.note || "L’original reste intact.";
      card.append(heading, image, note);
      panel.appendChild(card);
      setStatus("Aperçu prêt. La photo originale reste conservée.");
    } catch (error) {
      setStatus(error.message || "L’amélioration technique n’a pas abouti.", true);
    } finally {
      state.discoveryBusy = false;
    }
  }

  function renderDiscoveryResults(data) {
    const panel = $("vahub-discovery");
    panel.textContent = "";
    panel.hidden = false;
    state.discoveryResult = data;
    const title = document.createElement("div");
    title.className = "vahub-discovery-title";
    title.textContent = "Résultats de recherche";
    const summary = document.createElement("div");
    summary.className = "vahub-discovery-copy";
    summary.textContent = "Produit identifié : " + String(data.product?.canonical_name || "Produit") +
      (data.product?.brand ? " · " + data.product.brand : "") +
      (data.product?.model ? " · " + data.product.model : "");
    const providers = document.createElement("div");
    providers.className = "vahub-discovery-copy";
    const providerState = data.providers || {};
    providers.textContent = "Pixabay : " + String(providerState.pixabay || "inconnu") +
      " · Google Images : " + String(providerState.google_images || "non utilisé") +
      (data.cache_hit ? " · Résultats en cache" : "");
    const queries = document.createElement("div");
    queries.className = "vahub-discovery-copy";
    queries.textContent = "Mots-clés : " + (Array.isArray(data.queries) ? data.queries.join(" · ") : "");
    panel.append(title, summary, providers, queries);

    const rights = document.createElement("div");
    rights.className = "vahub-discovery-note";
    rights.textContent = String(data.rights_notice || "Vérifiez les droits et l’identité avant toute publication.");
    panel.appendChild(rights);

    if (Array.isArray(data.catalog_matches) && data.catalog_matches.length) {
      const duplicateTitle = document.createElement("div");
      duplicateTitle.className = "vahub-discovery-title";
      duplicateTitle.textContent = "Produits ressemblants déjà présents sur VAlex";
      panel.appendChild(duplicateTitle);
      data.catalog_matches.forEach((match) => {
        const item = document.createElement("div");
        item.className = "vahub-discovery-copy";
        item.textContent = match.title + " · " + match.category + " · " + match.shop_name + (match.city ? " · " + match.city : "");
        panel.appendChild(item);
      });
    }

    const images = Array.isArray(data.images) ? data.images : [];
    if (!images.length) {
      const empty = document.createElement("div");
      empty.className = "vahub-discovery-copy";
      empty.textContent = "Aucune image exploitable n’a été trouvée. La photo originale n’a pas été modifiée.";
      panel.appendChild(empty);
    } else {
      const heading = document.createElement("div");
      heading.className = "vahub-discovery-title";
      heading.textContent = "Images candidates · " + images.length;
      panel.appendChild(heading);
      const grid = document.createElement("div");
      grid.className = "vahub-discovery-grid";
      images.slice(0, 12).forEach((item) => {
        const card = document.createElement("article");
        card.className = "vahub-discovery-card";
        const src = item.provider === "google_images"
          ? safeGoogleThumbnailUrl(item.preview_url || item.thumbnail_url)
          : safeHttpsUrl(item.preview_url || item.thumbnail_url);
        if (src) {
          const img = document.createElement("img");
          img.src = src;
          img.alt = "Image candidate depuis " + String(item.provider || "une source externe");
          img.loading = "lazy";
          img.referrerPolicy = "no-referrer";
          card.appendChild(img);
        }
        const name = document.createElement("strong");
        name.textContent = String(item.title || "Image sans titre").slice(0, 100);
        const match = document.createElement("span");
        match.className = "vahub-discovery-match";
        const labels = {
          same_product_candidate: "Même modèle probable · à vérifier",
          similar_product: "Produit similaire",
          illustration_only: "Illustration seulement",
          metadata_only: "Correspondance textuelle seulement",
          unverified_reference: "Référence Google · non vérifiée",
        };
        match.textContent = labels[item.match_level] || "Résultat à examiner";
        const meta = document.createElement("small");
        meta.textContent = String(item.provider || "Source") + " · " + String(item.creator || "Auteur inconnu") +
          " · " + String(item.license || "Licence inconnue");
        card.append(name, match, meta);
        if (item.provider === "pixabay" && Number.isSafeInteger(Number(item.image_id))) {
          const prepare = document.createElement("button");
          prepare.type = "button";
          prepare.dataset.prepare = "1";
          prepare.textContent = "Préparer un aperçu";
          prepare.addEventListener("click", () => prepareDiscoveryIllustration(Number(item.image_id), card));
          card.appendChild(prepare);
        }
        const sourceUrl = safeHttpsUrl(item.page_url);
        if (sourceUrl) {
          const link = document.createElement("a");
          link.href = sourceUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Ouvrir la source";
          link.style.fontSize = "10px";
          link.style.color = "#7A5B21";
          card.appendChild(link);
        }
        grid.appendChild(card);
      });
      panel.appendChild(grid);
    }

    const footer = document.createElement("div");
    footer.className = "vahub-discovery-copy";
    footer.textContent = "Ces images restent des propositions. VAlex ne les ajoute pas automatiquement à votre fiche produit et ne remplace jamais votre photo originale.";
    panel.appendChild(footer);
    appendDiscoveryButton(panel, "Améliorer l’original par code", false, () => enhanceOriginalPhoto(panel));
  }

  async function confirmImageNaming(conceptId, selectedTerm, otherNames, description) {
    if (state.discoveryBusy) return;
    if (!String(selectedTerm || "").trim()) {
      setStatus("Confirmez le nom du produit avant de lancer la recherche.", true);
      return;
    }
    state.discoveryBusy = true;
    state.busy = true;
    setComposerAvailability(state.authenticated);
    setStatus("Enregistrement du nom et recherche des images…");
    try {
      const result = await callImageDiscovery({
        action: "confirm",
        image: discoveryImageData(),
        description: String(description || "").slice(0, 500),
        concept_id: conceptId,
        selected_term: String(selectedTerm).slice(0, 120),
        other_names: String(otherNames || "").slice(0, 300),
      });
      renderDiscoveryResults(result);
      setStatus("Recherche terminée. Vérifiez chaque correspondance et chaque licence.");
    } catch (error) {
      setStatus(error.message || "Impossible d’enregistrer le nom du produit.", true);
    } finally {
      state.discoveryBusy = false;
      state.busy = false;
      setComposerAvailability(state.authenticated);
    }
  }

  async function startImageDiscovery(description) {
    if (state.discoveryBusy) return;
    if (!state.photoData) {
      setStatus("Joignez une photo avant de lancer la recherche.", true);
      return;
    }
    state.discoveryBusy = true;
    state.busy = true;
    setComposerAvailability(state.authenticated);
    const panel = $("vahub-discovery");
    panel.hidden = false;
    panel.textContent = "Analyse visuelle du produit, reconnaissance de ses noms et recherche dans Pixabay…";
    setStatus("VAlex identifie le produit avant toute retouche…");
    try {
      const result = await callImageDiscovery({
        action: "analyze",
        image: discoveryImageData(),
        description: String(description || "").slice(0, 500),
      });
      if (result.status === "needs_confirmation") {
        renderDiscoveryConfirmation(result, description);
        setStatus("Confirmez le nom du produit une seule fois pour votre compte.");
      } else {
        renderDiscoveryResults(result);
        setStatus("Recherche terminée. La photo originale est intacte.");
      }
    } catch (error) {
      panel.textContent = "";
      panel.hidden = true;
      setStatus(error.message || "La recherche d’images a échoué.", true);
    } finally {
      state.discoveryBusy = false;
      state.busy = false;
      setComposerAvailability(state.authenticated);
    }
  }

  async function sendMessage(text) {
    if (state.busy) return;
    if (state.voice || state.voiceBusy) {
      setStatus("Terminez ou annulez la dictée avant d’envoyer un autre message.", true);
      return;
    }
    const value = String(text || "").trim();
    const assistant = selectedAssistant();
    if (!value && !state.photoData) return;
    if (!isUnlocked(assistant)) {
      setStatus("Cet assistant nécessite VAlex Pro pour cet espace.", true);
      return;
    }
    if (assistant.photo && !state.photoData) {
      setStatus("Joignez une photo pour utiliser " + assistant.name + ".", true);
      return;
    }
    if (assistant.photo && state.photoData) {
      await startImageDiscovery(value);
      return;
    }
    state.busy = true;
    $("vahub-send").disabled = true;
    setStatus("Envoi sécurisé…");
    try {
      const user = await signedInUser();
      const question = value || "Améliore fidèlement la photo jointe.";
      const conversation = await ensureConversation(value || "Photo envoyée à " + assistant.name);
      const savedContent = question;
      const userRow = {
        conversation_id: conversation.id,
        user_id: user.id,
        role: "user",
        content: savedContent.slice(0, 4000),
        metadata: {
          assistant_persona: assistant.persona,
          attachment: Boolean(state.photoData),
          attachment_label: state.photoFile?.name ? String(state.photoFile.name).slice(0, 120) : null,
        },
      };
      const { error: saveError } = await client().from("ai_conversation_messages").insert(userRow);
      if (saveError) throw saveError;
      if (conversation.title === "Nouvelle conversation") {
        const { data: updated, error: updateError } = await client().from("ai_conversations")
          .update({ title: savedContent.slice(0, 80) || "Photo envoyée" })
          .eq("id", conversation.id)
          .select("id,title,updated_at,assistant_mode")
          .single();
        if (updateError) throw updateError;
        state.current = updated;
      }
      const body = {
        task: assistant.task,
        assistant_mode: assistant.mode,
        assistant_persona: assistant.persona,
        question,
        conversation_id: conversation.id,
        language: /(?:^|[\\s,.!?])(?:mwen|pale|moun|kijan|poukisa|bonjou|mèsi|mesi|kòb|kob|livrezon|komann)(?=$|[\\s,.!?])/i.test(value) ? "ht" : "fr",
      };
      if (state.photoData) body.image = state.photoData.slice("data:image/jpeg;base64,".length);
      if (assistant.photo) {
        if (!state.photoData) throw new Error("Joignez une photo pour utiliser Luma.");
        body.photo_action = photoActionFor(value);
        body.prompt = value.slice(0, 600);
      }
      const { data, error } = await client().functions.invoke(AI_ENDPOINT, { body });
      if (error) {
        let message = error.message || "L’assistant est momentanément indisponible.";
        try {
          const response = error.context;
          if (response && typeof response.json === "function") {
            const payload = await response.json();
            if (payload?.error) message = payload.error;
          }
        } catch (_) {}
        throw new Error(message);
      }
      if (data?.error) throw new Error(data.error);
      if (!data?.assistant_message_id) throw new Error("La réponse a été produite, mais son enregistrement dans l’historique n’a pas été confirmé. Réessayez avant de quitter cette conversation.");
      $("vahub-input").value = "";
      $("vahub-input").style.height = "auto";
      clearPhoto();
      await loadMessages(conversation.id);
      await loadHistory().catch(() => {});
      await loadCreditData().catch(() => {});
      renderHeader();
      setStatus("");
    } catch (error) {
      setStatus(error.message || "Impossible d’envoyer ce message.", true);
      if (state.current?.id) await loadMessages(state.current.id).catch(() => {});
    } finally {
      state.busy = false;
      setComposerAvailability(state.authenticated);
    }
  }

  async function loadMessages(conversationId) {
    const { data, error } = await client().from("ai_conversation_messages")
      .select("id,role,content,metadata,created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(MAX_HISTORY);
    if (error) throw error;
    state.messages = data || [];
    renderMessages();
  }

  async function transferToHuman() {
    closePops();
    try {
      const user = await signedInUser();
      const transcript = state.messages.slice(-60).map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 4000),
      })).filter((m) => m.content.trim());
      if (!transcript.length) throw new Error("Commencez une conversation avant de demander un agent humain.");
      const support = window.VAlexSupport || supportApi;
      if (!support?.openAITicket || !support?.saveAITranscript || !support?.escalateToHuman) throw new Error("Le transfert vers l’assistance n’est pas disponible.");
      const ticketId = await support.openAITicket({ subject: "Transfert IA VAlex", category: "other", language: "fr" });
      await support.saveAITranscript(ticketId, transcript, "fr");
      await support.escalateToHuman(ticketId, { transcript, language: "fr", priority: "normal" });
      state.ticketId = ticketId;
      setStatus("Votre conversation a été transmise à l’équipe VAlex.");
    } catch (error) {
      setStatus(error.message || "Le transfert n’a pas abouti.", true);
    }
  }

  function renderAssistantPicker() {
    const pop = $("vahub-assistant-pop");
    pop.textContent = "";
    const title = document.createElement("div");
    title.className = "vahub-pop-title";
    title.textContent = "Tous les assistants VAlex";
    pop.appendChild(title);
    ASSISTANTS.forEach((assistant) => {
      const unlocked = isUnlocked(assistant);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "vahub-assistant " + assistant.color + (assistant.id === state.selected ? " active" : "");
      const avatar = document.createElement("span");
      avatar.className = "vahub-avatar";
      avatar.textContent = assistant.name.slice(0, 1);
      const copy = document.createElement("span");
      copy.className = "vahub-assistant-copy";
      const name = document.createElement("strong");
      name.textContent = assistant.name;
      const desc = document.createElement("small");
      desc.textContent = assistant.role + (assistant.photo ? " · Analyse et retouche photo" : " · Assistant conversationnel");
      copy.append(name, desc);
      const tier = document.createElement("span");
      tier.className = "vahub-tier" + (assistant.pro ? " pro" : "");
      tier.textContent = assistant.tier;
      button.append(avatar, copy, tier);
      if (!unlocked) {
        button.appendChild(Object.assign(document.createElement("span"), { className: "vahub-lock", textContent: "🔒" }));
      }
      button.addEventListener("click", async () => {
        if (!unlocked) {
          setStatus("Activez VAlex Pro pour accéder à " + assistant.name + ".", true);
          closePops();
          location.hash = "#/abonnement";
          return;
        }
        try {
          if (state.current?.id && state.current.assistant_mode !== "auto" && state.current.assistant_mode !== assistant.mode) {
            const { error } = await client().from("ai_conversations")
              .update({ assistant_mode: "auto" })
              .eq("id", state.current.id);
            if (error) throw error;
            state.current.assistant_mode = "auto";
          }
          state.selected = assistant.id;
          clearPhoto();
          closePops();
          renderHeader();
          setStatus("");
        } catch (error) {
          setStatus(error.message || "Impossible de changer d’assistant dans cette conversation.", true);
        }
      });
      pop.appendChild(button);
    });
  }

  async function openSettings() {
    try {
      await Promise.all([loadCreditData(), loadPersonaStatus()]);
    } catch (error) {
      setStatus(error.message || "Impossible de charger les paramètres.", true);
    }
    renderSettings();
  }

  /* Sur téléphone, le clavier recouvre le bas de l'écran : la fenêtre du chat suit la zone visible
     pour que la saisie et le bouton Envoyer restent au-dessus du clavier. */
  const phone = window.matchMedia("(max-width:599px),(pointer:coarse)");
  const fitToKeyboard = () => {
    const view = window.visualViewport;
    const follow = Boolean(state.open && view && phone.matches);
    shell.style.top = follow ? view.offsetTop + "px" : "";
    shell.style.height = follow ? view.height + "px" : "";
    shell.style.bottom = follow ? "auto" : "";
    if (follow) $("vahub-log").scrollTop = $("vahub-log").scrollHeight;
  };
  window.visualViewport?.addEventListener("resize", fitToKeyboard);
  window.visualViewport?.addEventListener("scroll", fitToKeyboard);
  /* Certains téléphones donnent la hauteur finale après l'animation du clavier : on recalcule. */
  const refit = () => [100, 350, 700].forEach(delay => setTimeout(fitToKeyboard, delay));
  shell.addEventListener("focusin", refit);
  shell.addEventListener("focusout", refit);

  async function openPanel() {
    shell.hidden = false;
    state.open = true;
    document.body.classList.add("agentopen");
    fitToKeyboard();
    try {
      await signedInUser();
      await loadHistory();
      if (!state.current?.id && state.history.length) state.current = state.history[0];
      if (state.current?.id) {
        await loadMessages(state.current.id);
        applyConversationAssistant(state.current);
        await enableAssistantSwitching(state.current);
      } else {
        renderMessages();
      }
      await Promise.allSettled([loadPersonaStatus(), loadCreditData()]);
      if (!isUnlocked(selectedAssistant())) {
        const assistant = selectedAssistant();
        state.selected = assistant.photo ? "luma" : assistant.mode === "seller" ? "vira" : "maky";
      }
      renderHeader();
      setStatus("");
    } catch (error) {
      // History/credits failures must not erase a valid login or disable writing.
      renderMessages();
      setStatus(error.message || "Impossible de charger vos conversations. Vous pouvez quand même rédiger un message.", true);
    }
  }

  function closePanel() {
    state.open = false;
    shell.hidden = true;
    document.body.classList.remove("agentopen");
    fitToKeyboard();
    closePops();
    clearPhoto();
    void stopVoiceCapture(true);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  launcher.addEventListener("click", openPanel);
  shell.querySelectorAll("[data-vahub-close]").forEach((node) => node.addEventListener("click", closePanel));
  $("vahub-mic").addEventListener("click", () => {
    if (state.voice) void stopVoiceCapture(false);
    else void startVoiceCapture();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    if (state.voice) void stopVoiceCapture(true);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  });
  $("vahub-assistant-btn").addEventListener("click", () => {
    renderAssistantPicker();
    showPop("vahub-assistant-pop", "vahub-assistant-btn");
  });
  $("vahub-history-btn").addEventListener("click", async () => {
    try { await loadHistory(); } catch (error) { setStatus(error.message, true); }
    showPop("vahub-history-pop", "vahub-history-btn");
  });
  $("vahub-settings-btn").addEventListener("click", async () => {
    await openSettings();
    showPop("vahub-settings-pop", "vahub-settings-btn");
  });
  $("vahub-form").addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage($("vahub-input").value);
  });
  $("vahub-input").addEventListener("input", () => {
    const input = $("vahub-input");
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 120) + "px";
    $("vahub-send").disabled = state.busy || !input.value.trim() && !state.photoData;
  });
  $("vahub-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("vahub-form").requestSubmit();
    }
  });
  $("vahub-photo-btn").addEventListener("click", () => $("vahub-file").click());
  $("vahub-file").addEventListener("change", async () => {
    const file = $("vahub-file").files?.[0];
    if (!file) return;
    try {
      state.photoData = await prepareImage(file);
      state.photoFile = file;
      state.discoveryResult = null;
      $("vahub-discovery").hidden = true;
      $("vahub-discovery").textContent = "";
      renderPhotoControls();
      setComposerAvailability(state.authenticated);
      setStatus("");
    } catch (error) {
      clearPhoto();
      setStatus(error.message || "Photo non valide.", true);
    }
  });
  document.addEventListener("click", (event) => {
    if (!shell.contains(event.target)) closePops();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.open) closePanel();
  });
  renderHeader();
  renderMessages();
  // Keep the composer locked until the account session has been verified.
  setComposerAvailability(false);
  if (new URLSearchParams(location.search).get("open-ai") === "1") {
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete("open-ai");
    history.replaceState(history.state, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    openPanel();
  } else if (location.hash === "#/assistant") {
    // La route IA masque le lanceur : elle doit donc ouvrir directement la conversation.
    openPanel();
  }
  window.addEventListener("hashchange", () => {
    if (location.hash === "#/assistant") openPanel();
    else if (state.open) closePanel();
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountVAlexAIHub, { once: true });
} else {
  mountVAlexAIHub();
}

export { mountVAlexAIHub };
