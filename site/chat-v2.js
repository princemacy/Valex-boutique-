/* VAlex Chat v2 — client indépendant de l’ancienne messagerie commandes. */
(() => {
  "use strict";

  const ROOT_ID = "vx-chat-root";
  const CHAT_BUCKET = "chat-media";
  const STATUS_BUCKET = "chat-status";
  const MAX_UPLOAD = 16 * 1024 * 1024;
  const state = {
    user: null, root: null, path: null, threadId: null, thread: null,
    members: [], messages: [], reactions: [], receipts: [], channel: null,
    observer: null, reloadTimer: null, pollTimer: null, presenceTimer: null, reloadBusy: false,
    mediaRecorder: null, mediaStream: null, recordStartedAt: 0,
    selectedMembers: new Set(), shops: [], initialized: false, r2MediaUrls: new Map(),
  };

  const $ = (selector, parent = document) => parent.querySelector(selector);
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
  const client = () => {
    if (!window.sb) throw new Error("La connexion VAlex n’est pas encore prête.");
    return window.sb;
  };
  async function r2SessionToken() {
    const { data, error } = await client().auth.getSession();
    const token = data && data.session && data.session.access_token;
    if (error || !token) throw new Error("Votre session VAlex a expiré. Reconnectez-vous.");
    return token;
  }
  async function r2MediaBlobUrl(url) {
    const token = await r2SessionToken();
    const response = await fetch(url, { headers: { Authorization: "Bearer " + token } });
    if (!response.ok) throw new Error("Média privé indisponible.");
    return URL.createObjectURL(await response.blob());
  }
  function rememberMediaUrl(key, url) {
    const previous = state.r2MediaUrls.get(key);
    if (previous && previous !== url) URL.revokeObjectURL(previous);
    state.r2MediaUrls.set(key, url);
    return url;
  }
  const active = () => location.hash.split("?")[0] === "#/whatsapp" ||
    location.hash.split("?")[0].startsWith("#/whatsapp/");
  const pathParts = () => location.hash.split("?")[0].replace(/^#\/whatsapp\/?/, "").split("/").filter(Boolean);
  const newId = () => window.crypto && typeof window.crypto.randomUUID === "function"
    ? window.crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = Math.random() * 16 | 0;
        return (c === "x" ? r : (r & 3 | 8)).toString(16);
      });
  const go = (path = "") => { location.hash = "#/whatsapp" + (path ? "/" + path : ""); };
  const fmtTime = (value) => {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  };
  const fmtDate = (value) => {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    const now = new Date();
    return d.toDateString() === now.toDateString()
      ? fmtTime(value)
      : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
  };
  const flash = (message, error = false) => {
    let node = $("#vx-chat-toast");
    if (!node) {
      node = document.createElement("div");
      node.id = "vx-chat-toast";
      node.style.cssText = "position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:150;max-width:90vw;padding:11px 15px;border-radius:12px;background:#191919;color:#fff;font:13px system-ui;box-shadow:0 8px 24px #0003";
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.style.background = error ? "#8c291e" : "#191919";
    node.hidden = false;
    clearTimeout(node._hideTimer);
    node._hideTimer = setTimeout(() => { node.hidden = true; }, 3200);
  };
  const rpc = async (name, args = {}) => {
    const { data, error } = await client().rpc(name, args);
    if (error) throw error;
    return data;
  };
  const authUser = async () => {
    for (let i = 0; i < 30 && !window.sb; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const { data, error } = await client().auth.getUser();
    if (error) throw error;
    return data && data.user ? data.user : null;
  };
  const errorText = (error) => {
    const raw = String(error && error.message ? error.message : error || "Erreur inconnue");
    if (/non connecte|not authenticated|jwt/i.test(raw)) return "Votre session a expiré. Reconnectez-vous.";
    if (/trop de messages/i.test(raw)) return "Vous envoyez des messages trop rapidement. Réessayez dans un instant.";
    if (/format|piece jointe|media invalide/i.test(raw)) return "Ce fichier n’est pas accepté par VAlex Chat.";
    return raw.replace(/^.*?ERROR:\s*/i, "").slice(0, 240);
  };
  const currentRoot = () => document.getElementById(ROOT_ID);
  const screen = () => $("#vx-chat-screen", currentRoot() || document);
  const setBar = () => {
    const bar = $("#topbar");
    if (!bar) return;
    bar.innerHTML = '<button class="iconbtn" id="vx-chat-back" aria-label="Retour">‹</button>' +
      '<strong style="font-family:var(--ff-d);font-size:16px;letter-spacing:-.02em">VAlex Chat</strong>' +
      '<div class="topbar__sp"></div><a class="iconbtn" href="#/messages" aria-label="Ancienne messagerie">↗</a>';
    const back = $("#vx-chat-back");
    if (back) back.onclick = () => { location.hash = "#/messages"; };
  };
  const setRoot = () => {
    const view = $("#view");
    if (!view) return null;
    let root = currentRoot();
    if (!root) {
      view.innerHTML = '<div id="' + ROOT_ID + '" class="vxchat-app"><div id="vx-chat-screen" class="vxchat-scroll"><div class="vxchat-empty">Chargement de VAlex Chat…</div></div></div>';
      root = currentRoot();
      state.path = null;
    }
    state.root = root;
    if (!root.dataset.bound) {
      root.dataset.bound = "1";
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      root.addEventListener("keydown", onKeydown);
    }
    document.body.classList.add("inchat", "vx-chat-mode");
    setBar();
    return root;
  };
  const cleanupChannel = async () => {
    if (state.channel) {
      try { await client().removeChannel(state.channel); } catch (_) {}
      state.channel = null;
    }
    if (state.reloadTimer) clearTimeout(state.reloadTimer);
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.reloadTimer = null;
    state.pollTimer = null;
    state.threadId = null;
  };
  const exitMode = () => {
    document.body.classList.remove("inchat", "vx-chat-mode");
    state.path = null;
    state.root = null;
    cleanupChannel();
    stopRecording();
    for (const url of state.r2MediaUrls.values()) URL.revokeObjectURL(url);
    state.r2MediaUrls.clear();
  };
  const addLaunchButton = () => {
    if (location.hash.split("?")[0] !== "#/messages") return;
    const host = $("#ires");
    if (!host || $("#vx-chat-launch", host)) return;
    const link = document.createElement("a");
    link.id = "vx-chat-launch";
    link.className = "vx-chat-launch";
    link.href = "#/whatsapp";
    link.innerHTML = '<span><b>VAlex Chat</b><small>Messages privés, groupes, photos, vidéos et messages vocaux.</small></span><strong aria-hidden="true">›</strong>';
    host.insertBefore(link, host.firstChild);
  };

  async function mount() {
    if (!active()) return;
    const view = $("#view");
    if (!view) return;
    try {
      if (!state.user) {
        state.user = await authUser();
        if (!state.user) {
          flash("Connectez-vous pour utiliser VAlex Chat.");
          location.hash = "#/compte";
          return;
        }
        await rpc("chat_touch_presence").catch(() => {});
        if (!state.presenceTimer) {
          state.presenceTimer = setInterval(() => {
            if (active() && !document.hidden) rpc("chat_touch_presence").catch(() => {});
          }, 45000);
        }
      }
      const root = setRoot();
      if (!root) return;
      const next = pathParts().join("/");
      if (state.path === next && $("#vx-chat-screen", root)) return;
      state.path = next;
      await renderRoute(next);
    } catch (error) {
      const target = screen();
      if (target) target.innerHTML = '<div class="vxchat-error">' + esc(errorText(error)) + '</div>';
    }
  }
  function scheduleMount() {
    if (state._mountTimer) clearTimeout(state._mountTimer);
    state._mountTimer = setTimeout(() => mount(), 70);
  }

  async function renderRoute(path) {
    await cleanupChannel();
    const p = (path || "").split("/").filter(Boolean);
    if (!p.length) return renderInbox();
    if (p[0] === "nouveau") return renderNewMessage();
    if (p[0] === "groupe") return renderGroupCreate();
    if (p[0] === "reglages") return renderSettings();
    if (p[0] === "statuts") return renderInbox();
    if (/^[0-9a-f-]{36}$/i.test(p[0])) return renderThread(p[0]);
    go("");
  }

  async function loadStatusFeed() {
    const out = { feed: [], own: [] };
    try { out.feed = await rpc("chat_status_feed"); } catch (_) {}
    try {
      const { data } = await client().from("chat_statuses")
        .select("id,kind,body,media_path,media_mime,created_at,expires_at")
        .eq("user_id", state.user.id).gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }).limit(20);
      out.own = data || [];
    } catch (_) {}
    return out;
  }
  async function renderInbox() {
    const target = screen();
    target.innerHTML = '<div class="vxchat-toolbar"><h2>Messages</h2>' +
      '<button class="vxchat-btn primary" data-vx-action="new">＋ Nouveau</button></div>' +
      '<section class="vxchat-section"><h3>Statuts</h3><div id="vxchat-statuses" class="vxchat-status-row"><span class="vxchat-hint">Chargement…</span></div></section>' +
      '<input type="file" id="vxchat-status-file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" hidden>' +
      '<section class="vxchat-section"><div class="vxchat-toolbar"><h2 style="font-size:15px">Conversations</h2>' +
      '<button class="vxchat-btn" data-vx-action="group">＋ Groupe</button><button class="vxchat-btn" data-vx-action="settings">Réglages</button></div>' +
      '<div id="vxchat-inbox" class="vxchat-list"><div class="vxchat-empty">Chargement des conversations…</div></div></section>' +
      '<p class="vxchat-footer-note">Les conversations sont privées et accessibles uniquement à leurs participants.</p>';
    const results = await Promise.all([
      rpc("chat_inbox"),
      loadStatusFeed(),
    ]);
    if (!active() || !currentRoot()) return;
    const threads = Array.isArray(results[0]) ? results[0] : [];
    const statuses = results[1];
    const list = $("#vxchat-inbox");
    const relevant = threads.filter((t) => !t.archived);
    list.innerHTML = relevant.length ? relevant.map((t) => {
      const title = t.title || (t.kind === "group" ? "Groupe" : "Conversation");
      const detail = t.last_text || (t.kind === "group" ? "Nouveau groupe" : "Conversation démarrée");
      const unread = Number(t.unread || 0);
      const kind = t.kind === "group" ? "Groupe" : t.kind === "shop" ? "Boutique" : "Privé";
      const first = (title.trim()[0] || "?").toUpperCase();
      const tag = t.accepted === false ? '<span class="vxchat-tag">Demande</span>' : "";
      return '<a class="vxchat-item" href="#/whatsapp/' + esc(t.thread_id) + '">' +
        '<span class="vxchat-avatar">' + esc(first) + '</span><span class="vxchat-item-main"><strong>' + esc(title) + '</strong>' +
        '<small>' + esc(detail) + '</small></span><span class="vxchat-item-meta"><span>' + esc(fmtDate(t.last_at)) + '</span>' +
        tag + (unread ? '<b class="vxchat-unread">' + unread + '</b>' : '<small>' + kind + '</small>') + '</span></a>';
    }).join("") : '<div class="vxchat-empty">Aucune conversation pour le moment. Appuyez sur « Nouveau » pour écrire à un membre ou à une boutique.</div>';
    renderStatuses(statuses);
  }
  function renderStatuses(data) {
    const host = $("#vxchat-statuses");
    if (!host) return;
    const own = data.own || [];
    const feed = data.feed || [];
    host.innerHTML = '<button class="vxchat-status" data-vx-action="status-text"><span class="vxchat-status-ring"><span>＋</span></span><span class="vxchat-status-name">Mon statut</span></button>' +
      '<button class="vxchat-status" data-vx-action="status-media"><span class="vxchat-status-ring"><span>▧</span></span><span class="vxchat-status-name">Photo/vidéo</span></button>' +
      (own.length ? '<button class="vxchat-status" data-vx-action="status-own"><span class="vxchat-status-ring"><span>●</span></span><span class="vxchat-status-name">Mes statuts (' + own.length + ')</span></button>' : "") +
      feed.map((s) => '<button class="vxchat-status" data-vx-status-user="' + esc(s.user_id) + '">' +
        '<span class="vxchat-status-ring"><span>' + esc((s.display_name || s.username || "?").slice(0,1).toUpperCase()) + '</span></span>' +
        '<span class="vxchat-status-name">' + esc(s.display_name || s.username || "Membre") + '</span></button>').join("");
    if (!feed.length && !own.length) host.insertAdjacentHTML("beforeend", '<span class="vxchat-hint" style="align-self:center">Les statuts de vos contacts apparaîtront ici.</span>');
  }

  async function renderNewMessage() {
    const target = screen();
    target.innerHTML = '<div class="vxchat-toolbar"><h2>Nouveau message</h2><button class="vxchat-btn" data-vx-action="back">Retour</button></div>' +
      '<div class="vxchat-form"><div class="vxchat-field"><label for="vxchat-user-search">Rechercher un membre</label>' +
      '<input id="vxchat-user-search" type="search" placeholder="Nom d’utilisateur (3 caractères minimum)" autocomplete="off"></div>' +
      '<p class="vxchat-hint">La recherche des membres utilise leur nom d’utilisateur VAlex.</p><div id="vxchat-user-results" class="vxchat-search-results"></div></div>' +
      '<section class="vxchat-section"><h3>Écrire à une boutique</h3><div class="vxchat-field"><input id="vxchat-shop-search" type="search" placeholder="Rechercher une boutique…" autocomplete="off"></div>' +
      '<div id="vxchat-shop-results" class="vxchat-search-results"><span class="vxchat-hint">Chargement des boutiques approuvées…</span></div></section>';
    const input = $("#vxchat-user-search");
    let timer = null;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = input.value.trim();
        const host = $("#vxchat-user-results");
        if (q.length < 3) { host.innerHTML = '<span class="vxchat-hint">Entrez au moins 3 caractères.</span>'; return; }
        host.innerHTML = '<span class="vxchat-hint">Recherche…</span>';
        try {
          const users = await rpc("chat_search_users", { q });
          host.innerHTML = users.length ? users.map((u) => '<button class="vxchat-search-result" data-vx-user="' + esc(u.id) + '">' +
            '<span class="vxchat-avatar">' + esc((u.display_name || u.username || "?").slice(0,1).toUpperCase()) + '</span>' +
            '<span><strong>' + esc(u.display_name || u.username) + (u.is_verified ? " ✓" : "") + '</strong><small>@' + esc(u.username || "") + '</small></span><b>›</b></button>').join("") :
            '<span class="vxchat-hint">Aucun membre trouvé. Vérifiez le nom d’utilisateur.</span>';
        } catch (error) { host.innerHTML = '<div class="vxchat-error">' + esc(errorText(error)) + '</div>'; }
      }, 260);
    });
    try {
      const { data, error } = await client().from("shops")
        .select("id,name,city,department,logo_url").eq("is_active", true).eq("status", "approved")
        .order("name", { ascending: true }).limit(100);
      if (error) throw error;
      state.shops = data || [];
      renderShopSearch("");
    } catch (error) {
      $("#vxchat-shop-results").innerHTML = '<div class="vxchat-error">Impossible de charger les boutiques : ' + esc(errorText(error)) + '</div>';
    }
    $("#vxchat-shop-search").addEventListener("input", (event) => renderShopSearch(event.target.value));
  }
  function renderShopSearch(query) {
    const host = $("#vxchat-shop-results");
    if (!host) return;
    const q = String(query || "").trim().toLowerCase();
    const rows = state.shops.filter((s) => [s.name, s.city, s.department].join(" ").toLowerCase().includes(q));
    host.innerHTML = rows.length ? rows.slice(0, 40).map((s) => '<button class="vxchat-search-result" data-vx-shop="' + esc(s.id) + '">' +
      '<span class="vxchat-avatar">' + esc((s.name || "?").slice(0,1).toUpperCase()) + '</span><span><strong>' + esc(s.name) +
      '</strong><small>' + esc([s.city, s.department].filter(Boolean).join(" · ") || "Boutique VAlex") + '</small></span><b>›</b></button>').join("") :
      '<span class="vxchat-hint">Aucune boutique correspondante.</span>';
  }
  async function startDirect(userId) {
    const id = await rpc("chat_start_direct", { other: userId });
    go(id);
  }
  async function startShop(shopId) {
    const id = await rpc("chat_start_shop", { p_shop: shopId, p_product: null });
    go(id);
  }

  async function renderGroupCreate() {
    state.selectedMembers = new Set();
    const target = screen();
    target.innerHTML = '<div class="vxchat-toolbar"><h2>Nouveau groupe</h2><button class="vxchat-btn" data-vx-action="back">Retour</button></div>' +
      '<div class="vxchat-form"><div class="vxchat-field"><label for="vxchat-group-title">Nom du groupe</label><input id="vxchat-group-title" maxlength="80" placeholder="Ex. Équipe VAlex"></div>' +
      '<div class="vxchat-field"><label for="vxchat-group-search">Ajouter des membres</label><input id="vxchat-group-search" type="search" placeholder="Nom d’utilisateur (3 caractères minimum)"></div>' +
      '<div id="vxchat-group-results" class="vxchat-search-results"><span class="vxchat-hint">Recherchez les membres à ajouter.</span></div>' +
      '<p id="vxchat-group-count" class="vxchat-hint">0 membre sélectionné.</p>' +
      '<button class="vxchat-btn primary" data-vx-action="create-group">Créer le groupe</button></div>';
    let timer = null;
    $("#vxchat-group-search").addEventListener("input", (event) => {
      clearTimeout(timer);
      const q = event.target.value.trim();
      timer = setTimeout(async () => {
        const host = $("#vxchat-group-results");
        if (q.length < 3) { host.innerHTML = '<span class="vxchat-hint">Entrez au moins 3 caractères.</span>'; return; }
        try {
          const users = await rpc("chat_search_users", { q });
          host.innerHTML = users.length ? users.map((u) => {
            const checked = state.selectedMembers.has(u.id) ? " checked" : "";
            return '<label class="vxchat-search-result"><input type="checkbox" data-vx-member="' + esc(u.id) + '"' + checked + '>' +
              '<span class="vxchat-avatar">' + esc((u.display_name || "?").slice(0,1).toUpperCase()) + '</span>' +
              '<span><strong>' + esc(u.display_name || u.username) + '</strong><small>@' + esc(u.username || "") + '</small></span></label>';
          }).join("") : '<span class="vxchat-hint">Aucun membre trouvé.</span>';
        } catch (error) { host.innerHTML = '<div class="vxchat-error">' + esc(errorText(error)) + '</div>'; }
      }, 260);
    });
  }
  async function createGroup() {
    const title = ($("#vxchat-group-title") || {}).value || "";
    const members = Array.from(state.selectedMembers);
    if (!title.trim()) return flash("Donnez un nom au groupe.", true);
    if (!members.length) return flash("Ajoutez au moins un membre.", true);
    const id = await rpc("chat_create_group", { p_title: title.trim(), p_members: members });
    go(id);
  }

  async function renderSettings() {
    const target = screen();
    target.innerHTML = '<div class="vxchat-toolbar"><h2>Confidentialité</h2><button class="vxchat-btn" data-vx-action="back">Retour</button></div>' +
      '<div class="vxchat-form"><div class="vxchat-field"><label for="vxchat-who">Qui peut vous écrire ?</label>' +
      '<select id="vxchat-who"><option value="everyone">Tout le monde</option><option value="requests">Demandes de message</option><option value="nobody">Personne</option></select></div>' +
      '<label class="vxchat-search-result"><input type="checkbox" id="vxchat-online" checked><span><strong>Afficher ma dernière présence</strong><small>Les personnes pourront voir ma dernière activité.</small></span></label>' +
      '<label class="vxchat-search-result"><input type="checkbox" id="vxchat-receipts" checked><span><strong>Confirmations de lecture</strong><small>Autoriser les confirmations de lecture dans les conversations.</small></span></label>' +
      '<button class="vxchat-btn primary" data-vx-action="save-settings">Enregistrer</button></div>' +
      '<p class="vxchat-footer-note">Les paramètres sont appliqués côté serveur et protégés par les règles d’accès VAlex.</p>';
    try {
      const { data, error } = await client().from("chat_privacy").select("*").eq("user_id", state.user.id).maybeSingle();
      if (error) throw error;
      $("#vxchat-who").value = data && data.who_can_message || "everyone";
      $("#vxchat-online").checked = data ? data.show_online !== false : true;
      $("#vxchat-receipts").checked = data ? data.show_read_receipts !== false : true;
    } catch (error) { flash(errorText(error), true); }
  }
  async function saveSettings() {
    const row = {
      user_id: state.user.id,
      who_can_message: $("#vxchat-who").value,
      show_online: $("#vxchat-online").checked,
      show_read_receipts: $("#vxchat-receipts").checked,
      updated_at: new Date().toISOString(),
    };
    const { error } = await client().from("chat_privacy").upsert(row, { onConflict: "user_id" });
    if (error) throw error;
    flash("Paramètres de confidentialité enregistrés.");
    go("");
  }

  async function renderThread(threadId) {
    if (state.threadId !== threadId) await cleanupChannel();
    state.threadId = threadId;
    const target = screen();
    target.innerHTML = '<div class="vxchat-thread"><div class="vxchat-thread-head"><span class="vxchat-avatar">…</span>' +
      '<div><strong>Conversation</strong><small>Chargement…</small></div><div class="vxchat-thread-actions"><button class="vxchat-iconbtn" data-vx-action="thread-menu" aria-label="Options">⋯</button></div></div>' +
      '<div id="vxchat-pinned"></div><div id="vxchat-request"></div><div id="vxchat-messages" class="vxchat-messages"><div class="vxchat-empty">Chargement des messages…</div></div>' +
      '<div class="vxchat-composer"><button type="button" class="vxchat-compose-btn" data-vx-action="attach" aria-label="Joindre un fichier">＋</button>' +
      '<input type="file" id="vxchat-file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,audio/aac" hidden>' +
      '<button type="button" class="vxchat-compose-btn" data-vx-action="record" aria-label="Enregistrer un vocal">♩</button>' +
      '<textarea id="vxchat-input" rows="1" maxlength="4000" placeholder="Écrire un message…"></textarea>' +
      '<button type="button" class="vxchat-compose-btn send" data-vx-action="send" aria-label="Envoyer">➤</button></div></div>';
    const summaries = await rpc("chat_inbox");
    const summary = (summaries || []).find((t) => t.thread_id === threadId);
    if (!summary) {
      target.innerHTML = '<div class="vxchat-error">Cette conversation est introuvable ou vous n’y avez plus accès.</div>';
      return;
    }
    state.thread = summary;
    const [memberRows, threadRow] = await Promise.all([
      rpc("chat_thread_members", { p_thread: threadId }),
      client().from("chat_threads").select("kind,title,shop_id").eq("id", threadId).maybeSingle(),
    ]);
    state.members = memberRows || [];
    const other = state.members.find((m) => m.user_id !== state.user.id);
    const title = summary.title || (summary.kind === "group" ? "Groupe" : "Conversation");
    const avatarText = (title.trim()[0] || "?").toUpperCase();
    let statusText = summary.kind === "group" ? "Groupe VAlex" : summary.kind === "shop" ? "Boutique VAlex" : "Conversation privée";
    if (other && summary.kind !== "group") {
      try {
        const last = await rpc("chat_last_seen", { p_user: other.user_id });
        if (last) statusText = new Date(last).getTime() > Date.now() - 120000 ? "En ligne" : "Vu " + fmtDate(last);
      } catch (_) {}
    }
    const head = $(".vxchat-thread-head", target);
    head.innerHTML = '<span class="vxchat-avatar">' + esc(avatarText) + '</span><div><strong>' + esc(title) +
      '</strong><small>' + esc(statusText) + '</small></div><div class="vxchat-thread-actions">' +
      '<button class="vxchat-iconbtn" data-vx-action="thread-menu" aria-label="Options">⋯</button></div>';
    if (summary.accepted === false) {
      $("#vxchat-request", target).innerHTML = '<div class="vxchat-request">Cette personne souhaite démarrer une conversation avec vous. Acceptez pour répondre.' +
        '<div style="margin-top:8px"><button class="vxchat-btn primary" data-vx-action="accept">Accepter la conversation</button></div></div>';
      $("#vxchat-input", target).disabled = true;
      $(".vxchat-compose-btn.send", target).disabled = true;
    }
    await refreshThreadMessages(threadId);
    await rpc("chat_mark_delivered", { p_thread: threadId }).catch(() => {});
    await rpc("chat_mark_read", { p_thread: threadId }).catch(() => {});
    state.channel = client().channel("vx-chat-" + threadId)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: "thread_id=eq." + threadId }, () => {
        if (!document.hidden) {
          clearTimeout(state.reloadTimer);
          state.reloadTimer = setTimeout(() => refreshThreadMessages(threadId), 180);
        }
      }).subscribe();
    state.pollTimer = setInterval(() => {
      if (active() && !document.hidden) refreshThreadMessages(threadId);
    }, 25000);
    const input = $("#vxchat-input", target);
    if (input) input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = Math.min(110, input.scrollHeight) + "px";
    });
  }

  async function refreshThreadMessages(threadId) {
    if (!active() || state.threadId !== threadId || state.reloadBusy) return;
    state.reloadBusy = true;
    try {
      const { data, error } = await client().from("chat_messages").select(
        "id,thread_id,sender_id,kind,body,reply_to,forwarded,product_id,attachment_path,attachment_mime,attachment_size_bytes,attachment_bucket,duration_ms,latitude,longitude,edited_at,deleted_at,created_at,is_auto"
      ).eq("thread_id", threadId).order("id", { ascending: true }).limit(100);
      if (error) throw error;
      state.messages = data || [];
      const ids = state.messages.map((m) => m.id);
      if (ids.length) {
        const reactions = await client().from("chat_reactions").select("message_id,user_id,emoji").in("message_id", ids);
        state.reactions = reactions.data || [];
      } else state.reactions = [];
      const [pins, receipts] = await Promise.all([
        client().from("chat_pinned_messages").select("message_id").eq("thread_id", threadId),
        rpc("chat_receipts", { p_thread: threadId }),
      ]);
      state.receipts = receipts || [];
      renderPinned(pins.data || []);
      await renderMessageRows();
      await rpc("chat_mark_read", { p_thread: threadId }).catch(() => {});
    } catch (error) {
      const list = $("#vxchat-messages");
      if (list) list.innerHTML = '<div class="vxchat-error">' + esc(errorText(error)) + '</div>';
    } finally { state.reloadBusy = false; }
  }
  function renderPinned(pins) {
    const host = $("#vxchat-pinned");
    if (!host) return;
    const found = (pins || []).map((p) => state.messages.find((m) => String(m.id) === String(p.message_id))).filter(Boolean);
    host.innerHTML = found.length ? '<div class="vxchat-pinned">Épinglé : ' + esc(found[found.length - 1].body || "Pièce jointe") + '</div>' : "";
  }
  async function renderMessageRows() {
    const host = $("#vxchat-messages");
    if (!host) return;
    const activeMedia = new Set(state.messages.filter((m) => m.attachment_bucket === "r2" && m.attachment_path && !m.deleted_at).map((m) => "message:" + m.id));
    for (const [key, url] of state.r2MediaUrls) {
      if (key.startsWith("message:") && !activeMedia.has(key)) {
        URL.revokeObjectURL(url);
        state.r2MediaUrls.delete(key);
      }
    }
    const rows = await Promise.all(state.messages.map(async (m) => {
      const mine = m.sender_id === state.user.id;
      let media = "";
      if (m.attachment_path) {
        try {
          let mediaUrl = null;
          if (m.attachment_bucket === "r2" && ["image", "video"].includes(m.kind)) {
            const cacheKey = "message:" + m.id;
            mediaUrl = state.r2MediaUrls.get(cacheKey);
            if (!mediaUrl) {
              const qs = new URLSearchParams({ threadId: m.thread_id, path: m.attachment_path });
              mediaUrl = rememberMediaUrl(cacheKey, await r2MediaBlobUrl("/api/media/chat/file?" + qs.toString()));
            }
          } else {
            const { data, error } = await client().storage.from(CHAT_BUCKET).createSignedUrl(m.attachment_path, 600);
            if (!error && data && data.signedUrl) mediaUrl = data.signedUrl;
          }
          if (mediaUrl) {
            const url = esc(mediaUrl);
            if (m.kind === "image") media = '<a href="' + url + '" target="_blank" rel="noopener"><img class="vxchat-attachment" loading="lazy" src="' + url + '" alt="Image partagée"></a>';
            else if (m.kind === "video") media = '<video class="vxchat-attachment" controls preload="metadata" playsinline src="' + url + '"></video>';
            else if (m.kind === "voice") media = '<audio controls preload="metadata" src="' + url + '"></audio>';
            else media = '<a href="' + url + '" target="_blank" rel="noopener">Ouvrir le fichier</a>';
          } else media = '<span class="vxchat-hint">Pièce jointe indisponible.</span>';
        } catch (_) { media = '<span class="vxchat-hint">Pièce jointe indisponible.</span>'; }
      }
      let body = m.deleted_at ? "Ce message a été supprimé." : m.body || "";
      if (m.kind === "product" && !body) body = "Produit partagé dans la conversation.";
      if (m.kind === "location") body = "Position partagée : " + Number(m.latitude).toFixed(5) + ", " + Number(m.longitude).toFixed(5);
      if (m.kind === "system" && !body) body = "Événement de conversation";
      const react = state.reactions.filter((r) => String(r.message_id) === String(m.id));
      const counts = {};
      react.forEach((r) => { counts[r.emoji] = (counts[r.emoji] || 0) + 1; });
      const reactionMarkup = Object.keys(counts).map((emoji) => '<button data-vx-action="react" data-id="' + esc(m.id) + '" data-emoji="' + esc(emoji) + '">' + esc(emoji) + ' ' + counts[emoji] + '</button>').join("");
      const receipt = state.receipts.some((r) => Number(r.read_id || 0) >= Number(m.id))
        ? "✓✓" : state.receipts.some((r) => Number(r.delivered_id || 0) >= Number(m.id)) ? "✓✓" : "✓";
      const canPin = state.thread && (state.thread.kind !== "group" || state.thread.my_role === "owner" || state.thread.my_role === "admin");
      const actions = m.deleted_at ? "" :
        '<div class="vxchat-message-actions"><button data-vx-action="react" data-id="' + esc(m.id) + '" data-emoji="👍">👍</button>' +
        (canPin ? '<button data-vx-action="pin" data-id="' + esc(m.id) + '">Épingler</button>' : "") +
        (mine && m.kind === "text" ? '<button data-vx-action="edit" data-id="' + esc(m.id) + '">Modifier</button>' : "") +
        (mine ? '<button data-vx-action="delete" data-id="' + esc(m.id) + '">Supprimer</button>' :
          '<button data-vx-action="report" data-id="' + esc(m.id) + '" data-user="' + esc(m.sender_id) + '">Signaler</button>') +
        '</div>';
      return '<div class="vxchat-bubble-row' + (mine ? " mine" : "") + '">' +
        '<div class="vxchat-bubble' + (m.is_auto ? " auto" : "") + '">' +
        (media || "") + (body ? '<div class="vxchat-bubble-body">' + esc(body) + '</div>' : "") +
        '<div class="vxchat-bubble-meta"><span>' + esc(fmtTime(m.created_at)) + (m.edited_at ? " · modifié" : "") +
        '</span>' + (mine ? '<span aria-label="État du message">' + receipt + '</span>' : "") + '</div>' +
        (reactionMarkup ? '<div class="vxchat-message-actions">' + reactionMarkup + '</div>' : "") + actions +
        '</div></div>';
    }));
    host.innerHTML = rows.join("") || '<div class="vxchat-empty">Aucun message pour l’instant. Écrivez le premier.</div>';
    host.scrollTop = host.scrollHeight;
  }

  async function sendText() {
    const input = $("#vxchat-input");
    if (!input || !state.threadId) return;
    const body = input.value.trim();
    if (!body) return;
    if (state.thread && state.thread.accepted === false) return flash("Acceptez d’abord cette demande de message.", true);
    input.disabled = true;
    try {
      const { error } = await client().from("chat_messages").insert({
        thread_id: state.threadId, sender_id: state.user.id, kind: "text", body,
      });
      if (error) throw error;
      input.value = "";
      input.style.height = "42px";
      await refreshThreadMessages(state.threadId);
    } catch (error) { flash(errorText(error), true); }
    finally { input.disabled = false; input.focus(); }
  }
  async function sendFile(file, forcedKind = null, duration = null) {
    if (!file || !state.threadId) return;
    if (state.thread && state.thread.accepted === false) return flash("Acceptez d’abord cette demande de message.", true);
    if (file.size > MAX_UPLOAD) return flash("La taille maximale autorisée est de 16 Mo.", true);
    const mime = String(file.type || "").toLowerCase().split(";")[0];
    const extMap = {
      "image/jpeg": ["jpg", "image"], "image/png": ["png", "image"], "image/webp": ["webp", "image"],
      "video/mp4": ["mp4", "video"], "video/webm": ["webm", "video"],
      "audio/webm": ["webm", "voice"], "audio/ogg": ["ogg", "voice"], "audio/mp4": ["m4a", "voice"],
      "audio/mpeg": ["mp3", "voice"], "audio/wav": ["wav", "voice"], "audio/aac": ["aac", "voice"],
    };
    const mapped = extMap[mime];
    if (!mapped) return flash("Format non accepté. Utilisez JPG, PNG, WebP, MP4, WebM ou un format audio courant.", true);
    const kind = forcedKind || mapped[1];
    let path = "";
    const useR2 = kind === "image" || kind === "video" || kind === "voice";
    flash("Envoi du fichier…");
    try {
      if (useR2) {
        const token = await r2SessionToken();
        const response = await fetch("/api/media/chat/upload", {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "X-Thread-Id": state.threadId,
            "X-File-Size": String(file.size), "Content-Type": mime },
          body: file,
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.path) throw new Error(payload.error || "Envoi R2 impossible.");
        path = payload.path;
      } else {
        path = state.user.id + "/" + state.threadId + "/" + newId() + "." + mapped[0];
        const { error: uploadError } = await client().storage.from(CHAT_BUCKET).upload(path, file, {
          contentType: mime, cacheControl: "3600", upsert: false,
        });
        if (uploadError) throw uploadError;
      }
      const { error: messageError } = await client().from("chat_messages").insert({
        thread_id: state.threadId, sender_id: state.user.id, kind, body: "",
        attachment_path: path, attachment_mime: mime, attachment_size_bytes: file.size,
        attachment_bucket: useR2 ? "r2" : CHAT_BUCKET,
        duration_ms: duration && (kind === "voice" || kind === "video") ? Math.min(Math.round(duration), 900000) : null,
      });
      if (messageError) {
        if (useR2) {
          const token = await r2SessionToken();
          await fetch("/api/media/chat/delete", { method: "POST",
            headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
            body: JSON.stringify({ threadId: state.threadId, path }) }).catch(() => {});
        } else await client().storage.from(CHAT_BUCKET).remove([path]).catch(() => {});
        throw messageError;
      }
      flash("Fichier envoyé.");
      await refreshThreadMessages(state.threadId);
    } catch (error) { flash(errorText(error), true); }
  }
  async function toggleRecording() {
    if (state.mediaRecorder && state.mediaRecorder.state === "recording") {
      state.mediaRecorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      flash("Les messages vocaux ne sont pas pris en charge par ce navigateur.", true);
      return;
    }
    try {
      state.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const types = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
      const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || "";
      state.mediaRecorder = new MediaRecorder(state.mediaStream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      state.recordStartedAt = Date.now();
      state.mediaRecorder.ondataavailable = (event) => { if (event.data && event.data.size) chunks.push(event.data); };
      state.mediaRecorder.onstop = async () => {
        const elapsed = Date.now() - state.recordStartedAt;
        const type = state.mediaRecorder && state.mediaRecorder.mimeType || chunks[0]?.type || "audio/webm";
        const blob = new Blob(chunks, { type });
        const extension = type.split(";")[0] === "audio/mp4" ? "m4a" : type.split(";")[0] === "audio/ogg" ? "ogg" : "webm";
        const file = new File([blob], "valex-vocal." + extension, { type: type.split(";")[0] });
        if (state.mediaStream) state.mediaStream.getTracks().forEach((track) => track.stop());
        state.mediaStream = null;
        state.mediaRecorder = null;
        if (file.size) await sendFile(file, "voice", elapsed);
      };
      state.mediaRecorder.start();
      flash("Enregistrement en cours. Touchez le micro pour terminer.");
      const mic = $('[data-vx-action="record"]', currentRoot());
      if (mic) mic.classList.add("vxchat-recording");
    } catch (error) {
      if (state.mediaStream) state.mediaStream.getTracks().forEach((track) => track.stop());
      state.mediaStream = null;
      flash("Micro indisponible : autorisez son accès dans le navigateur.", true);
    }
  }
  function stopRecording() {
    try {
      if (state.mediaRecorder && state.mediaRecorder.state === "recording") state.mediaRecorder.stop();
      else if (state.mediaStream) state.mediaStream.getTracks().forEach((track) => track.stop());
    } catch (_) {}
    state.mediaStream = null;
    state.mediaRecorder = null;
  }
  async function acceptThread() {
    const acceptedThreadId = state.threadId;
    await rpc("chat_accept", { p_thread: acceptedThreadId });
    flash("Conversation acceptée.");
    await cleanupChannel();
    await renderThread(acceptedThreadId);
  }
  async function toggleReaction(messageId, emoji) {
    const existing = state.reactions.find((r) => String(r.message_id) === String(messageId) && r.user_id === state.user.id);
    if (existing && existing.emoji === emoji) {
      const { error } = await client().from("chat_reactions").delete().eq("message_id", messageId).eq("user_id", state.user.id);
      if (error) throw error;
    } else {
      const { error } = await client().from("chat_reactions").upsert({ message_id: messageId, user_id: state.user.id, emoji }, { onConflict: "message_id,user_id" });
      if (error) throw error;
    }
    await refreshThreadMessages(state.threadId);
  }
  async function pinMessage(messageId) {
    const { data } = await client().from("chat_pinned_messages").select("message_id").eq("thread_id", state.threadId).eq("message_id", messageId).maybeSingle();
    await rpc("chat_pin_message", { p_id: Number(messageId), p_pin: !data });
    flash(data ? "Message désépinglé." : "Message épinglé.");
    await refreshThreadMessages(state.threadId);
  }
  async function editMessage(messageId) {
    const message = state.messages.find((m) => String(m.id) === String(messageId));
    if (!message) return;
    const body = window.prompt("Modifier le message (15 minutes maximum) :", message.body || "");
    if (body == null || !body.trim()) return;
    await rpc("chat_edit_message", { p_id: Number(messageId), p_body: body.trim() });
    await refreshThreadMessages(state.threadId);
  }
  async function deleteMessage(messageId) {
    if (!window.confirm("Supprimer ce message pour tous les participants ?")) return;
    await rpc("chat_delete_for_everyone", { p_id: Number(messageId) });
    await refreshThreadMessages(state.threadId);
  }
  async function reportMessage(messageId, userId) {
    const { error } = await client().from("chat_reports").insert({
      reporter_id: state.user.id, reported_user_id: userId, message_id: Number(messageId),
      thread_id: state.threadId, reason: "autre", details: "Signalement envoyé depuis VAlex Chat.",
    });
    if (error) throw error;
    flash("Signalement envoyé à l’équipe VAlex.");
  }
  async function blockUser() {
    const other = state.members.find((m) => m.user_id !== state.user.id);
    if (!other) return;
    if (!window.confirm("Bloquer ce membre ? Il ne pourra plus vous envoyer de nouveaux messages.")) return;
    const { error } = await client().from("chat_blocks").insert({ blocker_id: state.user.id, blocked_id: other.user_id });
    if (error && error.code !== "23505") throw error;
    flash("Membre bloqué.");
    go("");
  }
  async function leaveGroup() {
    if (!window.confirm("Quitter ce groupe ? Vous ne recevrez plus ses nouveaux messages.")) return;
    await rpc("chat_leave", { p_thread: state.threadId });
    flash("Vous avez quitté le groupe.");
    go("");
  }

  async function createTextStatus() {
    const body = window.prompt("Écrivez votre statut (visible pendant 24 heures) :");
    if (body == null || !body.trim()) return;
    const { error } = await client().from("chat_statuses").insert({
      user_id: state.user.id, kind: "text", body: body.trim().slice(0, 700), audience: "contacts",
    });
    if (error) throw error;
    flash("Statut publié pour 24 heures.");
    await renderInbox();
  }
  async function createMediaStatus(file) {
    if (!file) return;
    if (file.size > MAX_UPLOAD) return flash("La taille maximale autorisée est de 16 Mo.", true);
    const mime = String(file.type || "").toLowerCase().split(";")[0];
    const map = { "image/jpeg": ["jpg", "image"], "image/png": ["png", "image"], "image/webp": ["webp", "image"], "video/mp4": ["mp4", "video"], "video/webm": ["webm", "video"] };
    if (!map[mime]) return flash("Choisissez une image JPG, PNG, WebP ou une vidéo MP4/WebM.", true);
    const statusId = newId();
    const path = "r2/" + state.user.id + "/" + statusId + "." + map[mime][0];
    let statusCreated = false;
    try {
      const { error } = await client().from("chat_statuses").insert({
        id: statusId, user_id: state.user.id, kind: map[mime][1], body: "",
        media_path: path, media_mime: mime, audience: "contacts",
      });
      if (error) throw error;
      statusCreated = true;
      const token = await r2SessionToken();
      const response = await fetch("/api/media/status/upload", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "X-Status-Id": statusId,
          "X-File-Size": String(file.size), "Content-Type": mime },
        body: file,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Envoi du statut dans R2 impossible.");
      flash("Statut publié pour 24 heures.");
      await renderInbox();
    } catch (error) {
      if (statusCreated) {
        const token = await r2SessionToken().catch(() => null);
        if (token) await fetch("/api/media/status/delete", {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ statusId }),
        }).catch(() => {});
        await client().from("chat_statuses").delete().eq("id", statusId).catch(() => {});
      }
      flash(errorText(error), true);
    }
  }
  async function openStatuses(userId, own = false) {
    const user = userId || state.user.id;
    const rows = await rpc("chat_status_list", { p_user: user });
    if (!rows || !rows.length) return flash("Aucun statut actif.");
    const card = document.createElement("div");
    card.className = "vxchat-modal";
    const inner = document.createElement("div");
    inner.className = "vxchat-modal-card";
    const statusHtml = [];
    for (const status of rows) {
      if (!own && !status.seen) await rpc("chat_status_view", { p_id: status.id }).catch(() => {});
      let media = "";
      if (status.media_path) {
        let mediaUrl = null;
        if (String(status.media_path).startsWith("r2/")) {
          try {
            const cacheKey = "status:" + status.id;
            mediaUrl = state.r2MediaUrls.get(cacheKey);
            if (!mediaUrl) mediaUrl = rememberMediaUrl(cacheKey, await r2MediaBlobUrl("/api/media/status/file?statusId=" + encodeURIComponent(status.id)));
          } catch (_) {}
        } else {
          const { data } = await client().storage.from(STATUS_BUCKET).createSignedUrl(status.media_path, 600);
          mediaUrl = data && data.signedUrl ? data.signedUrl : null;
        }
        const url = mediaUrl ? esc(mediaUrl) : "";
        if (url && status.kind === "image") media = '<img class="vxchat-status-media" src="' + url + '" alt="Statut">';
        if (url && status.kind === "video") media = '<video class="vxchat-status-media" controls playsinline preload="metadata" src="' + url + '"></video>';
      }
      statusHtml.push('<article style="padding:10px 0;border-bottom:1px solid #eee5dc">' +
        (media || '<p style="font-size:20px;line-height:1.45;text-align:center;white-space:pre-wrap">' + esc(status.body || "") + '</p>') +
        '<p class="vxchat-hint" style="text-align:right">' + esc(fmtDate(status.created_at)) + (status.seen ? " · Vu" : "") + '</p></article>');
    }
    inner.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h3>' + (own ? "Mes statuts" : "Statuts") + '</h3><button class="vxchat-btn" data-vx-modal-close>Fermer</button></div>' + statusHtml.join("");
    card.appendChild(inner);
    document.body.appendChild(card);
    card.addEventListener("click", (event) => { if (event.target === card || event.target.closest("[data-vx-modal-close]")) card.remove(); });
  }

  async function onClick(event) {
    const statusButton = event.target.closest("[data-vx-status-user]");
    if (statusButton) {
      try { await openStatuses(statusButton.dataset.vxStatusUser, false); } catch (error) { flash(errorText(error), true); }
      return;
    }
    const button = event.target.closest("[data-vx-action]");
    if (!button) return;
    const action = button.dataset.vxAction;
    try {
      if (action === "new") go("nouveau");
      else if (action === "group") go("groupe");
      else if (action === "settings") go("reglages");
      else if (action === "back") go("");
      else if (action === "send") await sendText();
      else if (action === "attach") $("#vxchat-file")?.click();
      else if (action === "record") await toggleRecording();
      else if (action === "accept") await acceptThread();
      else if (action === "react") await toggleReaction(button.dataset.id, button.dataset.emoji || "👍");
      else if (action === "pin") await pinMessage(button.dataset.id);
      else if (action === "edit") await editMessage(button.dataset.id);
      else if (action === "delete") await deleteMessage(button.dataset.id);
      else if (action === "report") await reportMessage(button.dataset.id, button.dataset.user);
      else if (action === "thread-menu") {
        const choice = window.prompt("Options : tapez 1 pour bloquer le membre, 2 pour quitter le groupe.");
        if (choice === "1") await blockUser();
        else if (choice === "2" && state.thread && state.thread.kind === "group") await leaveGroup();
      } else if (action === "create-group") await createGroup();
      else if (action === "save-settings") await saveSettings();
      else if (action === "status-text") await createTextStatus();
      else if (action === "status-media") $("#vxchat-status-file")?.click();
      else if (action === "status-own") await openStatuses(state.user.id, true);
    } catch (error) { flash(errorText(error), true); }
  }
  async function onChange(event) {
    const target = event.target;
    if (target.id === "vxchat-file" && target.files && target.files[0]) {
      await sendFile(target.files[0]);
      target.value = "";
    } else if (target.id === "vxchat-status-file" && target.files && target.files[0]) {
      await createMediaStatus(target.files[0]);
      target.value = "";
    } else if (target.matches("[data-vx-member]")) {
      if (target.checked) state.selectedMembers.add(target.dataset.vxMember);
      else state.selectedMembers.delete(target.dataset.vxMember);
      const count = $("#vxchat-group-count");
      if (count) count.textContent = state.selectedMembers.size + " membre(s) sélectionné(s).";
    }
  }
  function onKeydown(event) {
    if (event.target.id === "vxchat-input" && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendText();
    }
  }

  function watchView() {
    const view = $("#view");
    if (!view || state.observer) return;
    state.observer = new MutationObserver(() => {
      if (active()) {
        if (!currentRoot()) scheduleMount();
      } else {
        exitMode();
        addLaunchButton();
      }
    });
    state.observer.observe(view, { childList: true, subtree: true });
  }
  function onHashChange() {
    if (active()) scheduleMount();
    else {
      exitMode();
      setTimeout(addLaunchButton, 80);
    }
  }
  function init() {
    if (state.initialized) return;
    state.initialized = true;
    watchView();
    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("visibilitychange", () => {
      if (active() && !document.hidden && state.threadId) refreshThreadMessages(state.threadId);
    });
    if (active()) scheduleMount();
    else addLaunchButton();
  }

  window.VAlexChatV2 = { mount, refresh: () => active() ? mount() : null };
  init();
})();