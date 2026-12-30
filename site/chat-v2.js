import { getVAlexDeviceId } from "./device-id.mjs";

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MESSAGE_PAGE_SIZE = 40;

function escapeText(ctx, value) {
  return ctx.esc(value == null ? "" : String(value));
}
function escapeAttr(ctx, value) {
  return ctx.attr(value == null ? "" : String(value));
}
function initials(value) {
  const text = String(value || "V").trim();
  return text.slice(0, 1).toUpperCase() || "V";
}
function avatar(ctx, url, name, shop = false) {
  let src = url || "";
  try {
    if (src && shop && ctx.shopImg) src = ctx.shopImg(src);
    else if (src && ctx.avatarImg) src = ctx.avatarImg(src);
  } catch (_) {}
  return '<span class="vchat2-avatar">' +
    (src ? '<img src="' + escapeAttr(ctx, src) + '" alt="" loading="lazy">' : escapeText(ctx, initials(name))) +
    '</span>';
}
function formatClock(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function uuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  if (!globalThis.crypto || !globalThis.crypto.getRandomValues) {
    throw new Error("Votre navigateur ne permet pas de sécuriser cet envoi.");
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" +
    hex.slice(16, 20) + "-" + hex.slice(20);
}
function fireAndForget(operation, label) {
  try {
    const request = operation();
    Promise.resolve(request).then(
      (result) => {
        if (result && result.error) console.warn("[VAlex chat v2] " + label, result.error);
      },
      (error) => console.warn("[VAlex chat v2] " + label, error)
    );
  } catch (error) {
    console.warn("[VAlex chat v2] " + label, error);
  }
}

function messageKind(file) {
  if (!file) return null;
  const mime = String(file.type || "").toLowerCase().split(";")[0];
  const name = String(file.name || "").toLowerCase();
  if (["image/jpeg", "image/png", "image/webp"].includes(mime) || /\.(jpe?g|png|webp)$/.test(name)) return "image";
  if (["video/mp4", "video/webm"].includes(mime) || /\.(mp4|webm)$/.test(name)) return "video";
  if (
    ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/aac"].includes(mime) ||
    /\.(webm|ogg|m4a|mp3|wav|aac)$/.test(name)
  ) return "voice";
  return null;
}
function mimeFor(file, kind) {
  const mime = String(file.type || "").toLowerCase().split(";")[0];
  if (mime) return mime;
  const ext = String(file.name || "").split(".").pop().toLowerCase();
  const map = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
    mp4: kind === "video" ? "video/mp4" : "audio/mp4",
    webm: kind === "video" ? "video/webm" : "audio/webm",
    ogg: "audio/ogg", m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", aac: "audio/aac"
  };
  return map[ext] || "";
}
function withAbortSignal(query, signal) {
  return query && typeof query.abortSignal === "function"
    ? query.abortSignal(signal)
    : query;
}
function renderChatLoginRequired(ctx, title) {
  ctx.topbar("back", { title: title || "Connexion requise" });
  ctx.render(
    '<section class="vchat2-login-required"><div class="vchat2-login-card">' +
      '<span class="vchat2-login-mark" aria-hidden="true">VA</span>' +
      '<h1>Connectez-vous pour accéder à vos messages</h1>' +
      '<p>Votre compte VAlex est nécessaire pour ouvrir une conversation, envoyer un message et protéger vos échanges.</p>' +
      '<a href="#/compte" class="vchat2-login-button">Se connecter</a>' +
      '<a href="#/" class="vchat2-login-back">Retour à l’accueil</a>' +
    '</div></section>'
  );
}
function isChatAuthError(error) {
  const code = String(error && error.code || "");
  const status = Number(error && (error.status || error.statusCode));
  const message = String(error && error.message || "");
  return status === 401 || code === "VALEX_AUTH_REQUIRED" || code === "PGRST301" || code === "JWT_EXPIRED" ||
    /JWT expired|invalid JWT|auth session missing|not authenticated/i.test(message);
}
function isDefiniteMessageRejection(error) {
  const code = String(error && error.code || "");
  const status = Number(error && (error.status || error.statusCode));
  const message = String(error && error.message || "");
  return status === 400 || ["P0001", "23502", "23503", "23514", "23505", "22P02", "22000", "22001", "22023", "42501"].includes(code) || /^22|^23/.test(code) ||
    /trop de messages|message vide|message de reponse invalide|piece jointe invalide|type de message interdit|premier message a deja ete envoye/i.test(message);
}
function friendlyMessageRejection(error) {
  const message = String(error && error.message || "");
  if (/trop de messages/i.test(message)) return "Vous avez envoyé plusieurs messages trop rapidement. Attendez un instant avant de réessayer.";
  if (/premier message a deja ete envoye/i.test(message)) return "Votre premier message a déjà été envoyé. Attendez une réponse avant de relancer.";
  if (/message vide/i.test(message)) return "Écrivez un message ou joignez un fichier avant d’envoyer.";
  if (/piece jointe invalide|format de piece jointe/i.test(message)) return "La pièce jointe n’a pas été acceptée. Choisissez un autre fichier.";
  if (/bloqu|block/i.test(message)) return "Ce message ne peut pas être envoyé dans cette conversation.";
  return "La vérification n’a pas accepté ce message. Vérifiez le texte ou la pièce jointe, puis réessayez.";
}

function extensionFor(mime, kind) {
  const map = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "video/mp4": "mp4", "video/webm": "webm",
    "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a",
    "audio/mpeg": "mp3", "audio/wav": "wav", "audio/aac": "aac"
  };
  const ext = map[mime];
  if (!ext || (kind === "image" && !ext.match(/^(jpg|png|webp)$/)) ||
      (kind === "video" && !ext.match(/^(mp4|webm)$/)) ||
      (kind === "voice" && !ext.match(/^(webm|ogg|m4a|mp3|wav|aac)$/))) {
    throw new Error("Ce format de pièce jointe n'est pas accepté.");
  }
  return ext;
}

export async function renderInbox(ctx) {
  const user = ctx.S && ctx.S.user;
  if (!user) { renderChatLoginRequired(ctx, "Messages"); return; }

  ctx.topbar("back", { title: "Messages et notifications" });
  ctx.render(
    '<section class="vchat2-home">' +
      '<nav class="vchat2-main-tabs" aria-label="Messages et notifications">' +
        '<span class="is-active">Messages</span>' +
        '<button type="button" id="vchat2ShowNotifications">Notifications</button>' +
      '</nav>' +
      '<header class="vchat2-home-head">' +
        '<div><span class="vchat2-eyebrow">VALEX MESSAGES</span><h1>Vos conversations</h1><p>Retrouvez vos échanges avec les acheteurs, les vendeurs et les boutiques VAlex.</p></div>' +
        '<div class="vchat2-head-actions">' +
          '<a class="vchat2-icon-button" href="#/messages/parametres" aria-label="Confidentialité des messages" title="Confidentialité">' + ctx.ico("gear", 2) + '</a>' +
          '<a class="vchat2-add-button" href="#/messages/nouveau">' + ctx.ico("plus", 2) + '<span>Ajouter</span></a>' +
        '</div>' +
      '</header>' +
      '<label class="vchat2-search"><span>' + ctx.ico("search", 2) + '</span><input id="vchat2InboxSearch" type="search" autocomplete="off" placeholder="Rechercher dans mes conversations…"></label>' +
      '<nav class="vchat2-filters" aria-label="Filtrer les conversations">' +
        '<button type="button" class="on" data-filter="all">Tout</button>' +
        '<button type="button" data-filter="people">Personnes</button>' +
        '<button type="button" data-filter="requests">Demandes</button>' +
        '<button type="button" data-filter="groups">Groupes</button>' +
        '<button type="button" data-filter="shops">Boutiques</button>' +
      '</nav>' +
      '<div id="vchat2InboxList"><div class="spin"></div></div>' +
      '<a class="vchat2-shop-link" href="#/messages/boutique">Écrire à une boutique</a>' +
      '<p class="vchat2-private-note">' + ctx.ico("shield", 2) + '<span>Vos conversations sont privées. Seuls les participants autorisés peuvent lire les messages et les pièces jointes.</span></p>' +
    '</section>'
  );

  let threads = [];
  let legacy = [];
  let activeFilter = "all";
  let failed = "";
  const listNode = document.getElementById("vchat2InboxList");
  const searchNode = document.getElementById("vchat2InboxSearch");

  let inboxController = null;
  let inboxRequest = 0;
  let deliveryChannel = null;
  let presenceTimer = null;
  let stopped = false;

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    inboxRequest += 1;
    if (inboxController) {
      inboxController.abort();
      inboxController = null;
    }
    if (deliveryChannel && ctx.sb.removeChannel) {
      const channel = deliveryChannel;
      deliveryChannel = null;
      fireAndForget(() => ctx.sb.removeChannel(channel), "fermeture du canal de messagerie");
    }
    if (presenceTimer !== null) {
      clearInterval(presenceTimer);
      presenceTimer = null;
    }
    window.removeEventListener("hashchange", cleanup);
  };
  window.addEventListener("hashchange", cleanup);

  // Ne pas dépendre d'une nouvelle navigation : #/messages est déjà l'URL active.
  // L'écouteur est posé avant le premier chargement réseau pour rester immédiatement accessible.
  const notificationsButton = document.getElementById("vchat2ShowNotifications");
  if (notificationsButton) notificationsButton.addEventListener("click", () => {
    sessionStorage.setItem("valex_inb", "notif");
    cleanup();
    try {
      if (ctx.V && typeof ctx.V.inbox === "function") {
        Promise.resolve(ctx.V.inbox()).catch((error) => ctx.fail(error, "Notifications"));
      } else {
        ctx.go("#/notifications");
      }
    } catch (error) {
      ctx.fail(error, "Notifications");
    }
  });

  async function loadData(signal, requestId) {
    const inboxQuery = withAbortSignal(ctx.sb.rpc("chat_inbox"), signal);
    const legacyRequest = withAbortSignal(
      ctx.sb.from("conversations").select("*").order("last_at", { ascending: false }).limit(100),
      signal
    );
    const [v2Result, legacyResult] = await Promise.all([inboxQuery, legacyRequest]);
    if (signal.aborted || requestId !== inboxRequest) return;

    const warnings = [];
    if (v2Result.error) warnings.push("Le nouveau service de messagerie est momentanément indisponible.");
    if (legacyResult.error) warnings.push("Les anciennes conversations avec les boutiques n'ont pas pu être chargées.");
    threads = !v2Result.error && Array.isArray(v2Result.data) ? v2Result.data : [];
    const legacyRows = !legacyResult.error && Array.isArray(legacyResult.data) ? legacyResult.data : [];
    const shopIds = Array.from(new Set(legacyRows.map((row) => row.shop_id).filter(Boolean)));
    let shopMap = {};
    if (shopIds.length) {
      const shopQuery = ctx.sb.from("shops").select("id,name,logo_url").in("id", shopIds);
      const shopResult = await withAbortSignal(shopQuery, signal);
      if (signal.aborted || requestId !== inboxRequest) return;
      if (shopResult.error) warnings.push("Les noms de certaines boutiques ne sont pas disponibles.");
      else shopMap = Object.fromEntries((shopResult.data || []).map((shop) => [shop.id, shop]));
    }

    const oldRows = legacyRows.map((row) => {
      const asSeller = Boolean(ctx.S.shop && row.shop_id === ctx.S.shop.id);
      const shop = shopMap[row.shop_id] || {};
      const name = asSeller ? (row.buyer_name || "Client") : (shop.name || "Boutique");
      return {
        source: "legacy",
        id: row.id,
        kind: "shop",
        title: name,
        avatar: asSeller ? null : shop.logo_url,
        preview: row.last_text || "Nouvelle conversation",
        last_at: row.last_at,
        unread: Number(asSeller ? row.seller_unread : row.buyer_unread) || 0,
        pinned: false,
        accepted: true,
        asSeller
      };
    });
    // Les fils historiques doivent utiliser le même modèle que les lignes Chat V2.
    legacy = oldRows;
    failed = warnings.join(" ");
    return oldRows;
  }

  function getRows() {
    const v2Rows = threads.map((row) => ({
      source: "v2",
      id: row.thread_id,
      kind: row.kind,
      title: row.title || (row.kind === "group" ? "Groupe VAlex" : row.kind === "shop" ? "Boutique" : "Membre VAlex"),
      avatar: row.avatar,
      preview: row.last_text || (row.accepted === false ? "Nouvelle demande de contact" : "Commencez la conversation"),
      last_at: row.last_at,
      unread: Number(row.unread) || 0,
      pinned: Boolean(row.pinned),
      accepted: row.accepted !== false,
      archived: Boolean(row.archived),
      other_user_id: row.other_user_id
    }));
    return v2Rows.concat(legacy);
  }

  function rowHtml(row) {
    const isRequest = row.source === "v2" && row.accepted === false;
    const isShop = row.kind === "shop";
    const image = avatar(ctx, row.avatar, row.title, row.source === "legacy" || isShop);
    const badge = row.unread ? '<span class="vchat2-unread">' + row.unread + '</span>' : "";
    const detail = isRequest ? "Demande de contact · Répondez pour accepter" :
      row.archived ? "Archivée" : (row.kind === "group" ? "Groupe" : isShop ? "Boutique" : "Conversation privée");
    const href = row.source === "v2" ? "#/messages/v2-" + encodeURIComponent(row.id) : "#/messages/" + encodeURIComponent(row.id);
    return '<a class="vchat2-row' + (row.unread ? " is-unread" : "") + (isRequest ? " is-request" : "") + '" href="' + escapeAttr(ctx, href) + '">' +
      image +
      '<span class="vchat2-row-main"><strong>' + escapeText(ctx, row.title) + '</strong>' +
      '<span class="vchat2-row-preview">' + escapeText(ctx, row.preview) + '</span>' +
      '<small>' + escapeText(ctx, detail) + '</small></span>' +
      '<span class="vchat2-row-meta"><time>' + escapeText(ctx, ctx.fdt(row.last_at)) + '</time>' + badge +
      (row.pinned ? '<span class="vchat2-pin" aria-label="Épinglée">●</span>' : "") +
      '</span></a>';
  }

  function renderRows() {
    if (!listNode) return;
    const query = String(searchNode && searchNode.value || "").trim().toLowerCase();
    const all = getRows().filter((row) => {
      if (activeFilter === "requests" && !(row.source === "v2" && !row.accepted)) return false;
      if (activeFilter === "people" && !(row.source === "v2" && row.kind === "direct")) return false;
      if (activeFilter === "groups" && !(row.source === "v2" && row.kind === "group")) return false;
      if (activeFilter === "shops" && row.kind !== "shop") return false;
      if (query && ![row.title, row.preview, row.kind].join(" ").toLowerCase().includes(query)) return false;
      return true;
    }).sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.last_at || 0) - new Date(a.last_at || 0);
    });

    if (failed) listNode.innerHTML = '<p class="vchat2-warning">' + escapeText(ctx, failed) + '</p>';
    else listNode.innerHTML = "";
    if (!all.length) {
      listNode.insertAdjacentHTML("beforeend",
        '<div class="vchat2-empty"><span class="vchat2-empty-icon">' + ctx.ico("dots", 2.5) + '</span>' +
        '<strong>' + (activeFilter === "requests" ? "Aucune demande" : "Aucune conversation") + '</strong>' +
        '<p>' + (activeFilter === "requests" ? "Les nouveaux premiers messages apparaîtront ici." : "Recherchez un acheteur ou un vendeur VAlex, ou ouvrez une boutique pour commencer.") + '</p>' +
        '<a href="#/messages/nouveau" class="vchat2-empty-action">' + ctx.ico("plus", 2) + ' Ajouter un contact</a></div>'
      );
      return;
    }
    listNode.insertAdjacentHTML("beforeend", '<div class="vchat2-list">' + all.map(rowHtml).join("") + '</div>');
  }

  async function refreshInbox() {
    if (stopped || !listNode || !listNode.isConnected) return;
    const requestId = ++inboxRequest;
    if (inboxController) inboxController.abort();
    const controller = new AbortController();
    inboxController = controller;
    listNode.innerHTML = '<div class="spin"></div>';
    let timeoutId = 0;
    const deadline = new Promise((_, reject) => {
      timeoutId = window.setTimeout(() => {
        controller.abort();
        reject(new Error("Le chargement des conversations a dépassé 12 secondes."));
      }, 12000);
    });
    try {
      await Promise.race([loadData(controller.signal, requestId), deadline]);
      if (requestId !== inboxRequest || !listNode.isConnected) return;
      renderRows();
    } catch (error) {
      if (requestId !== inboxRequest || !listNode.isConnected) return;
      listNode.innerHTML = '<div class="vchat2-load-error" role="alert"><strong>Impossible de charger vos conversations.</strong><span>Vérifiez votre connexion ou réessayez.</span><button type="button" data-vchat2-inbox-retry>Réessayer</button></div>';
      const retry = listNode.querySelector("[data-vchat2-inbox-retry]");
      if (retry) retry.addEventListener("click", () => refreshInbox());
      ctx.fail(error, "Chargement des conversations");
    } finally {
      window.clearTimeout(timeoutId);
      if (inboxController === controller) inboxController = null;
    }
  }
  await refreshInbox();
  if (stopped || !listNode || !listNode.isConnected) return;

  const touchPresence = () => {
    if (!document.hidden) fireAndForget(() => ctx.sb.rpc("chat_touch_presence"), "mise à jour de présence");
  };
  touchPresence();
  presenceTimer = setInterval(touchPresence, 60000);
  searchNode && searchNode.addEventListener("input", renderRows);
  document.querySelectorAll(".vchat2-filters [data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.filter || "all";
      document.querySelectorAll(".vchat2-filters [data-filter]").forEach((item) => item.classList.toggle("on", item === button));
      renderRows();
    });
  });

  try {
    deliveryChannel = ctx.sb.channel("valex-chat-v2-inbox-" + user.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, async (event) => {
        const message = event && event.new;
        if (!message || message.sender_id === user.id) return;
        try {
          await ctx.sb.rpc("chat_mark_delivered_until", {
            p_thread: message.thread_id,
            p_message_id: message.id
          });
        } catch (_) {}
        await refreshInbox();
      })
      .subscribe();
  } catch (_) {}

}

export async function addContact(ctx) {
  const user = ctx.S && ctx.S.user;
  if (!user) { ctx.go("#/compte"); return; }
  ctx.topbar("back", { title: "Ajouter un contact" });
  ctx.render(
    '<section class="vchat2-add-page">' +
      '<header><span class="vchat2-eyebrow">NOUVELLE DISCUSSION</span><h1>Ajouter un contact</h1>' +
      '<p>Recherchez une personne par son nom, son identifiant ou son numéro VAlex. Les résultats apparaissent pendant votre saisie.</p></header>' +
      '<label class="vchat2-search vchat2-contact-search"><span>' + ctx.ico("search", 2) + '</span><input id="vchat2ContactQuery" type="search" autocomplete="off" spellcheck="false" placeholder="Nom, @identifiant ou numéro VAlex…"></label>' +
      '<p class="vchat2-hint">Pour un nom ou un identifiant : deux caractères suffisent. Pour un téléphone : les quatre premiers chiffres. Pour un numéro VAlex : 487 suivi d’au moins deux chiffres.</p>' +
      '<div id="vchat2ContactResults" class="vchat2-contact-results"><div class="vchat2-empty"><p>Les résultats arrivent pendant la saisie : deux caractères pour un nom ou identifiant, quatre chiffres pour un téléphone.</p></div></div>' +
      '<button type="button" id="vchat2InvitePerson" class="vchat2-shop-link vchat2-invite-trigger">Inviter une personne</button>' +
      '<div id="vchat2InviteFeedback" class="vchat2-invite-feedback" aria-live="polite"></div>' +
      '<p class="vchat2-private-note">' + ctx.ico("shield", 2) + '<span>La recherche respecte la visibilité du profil, les blocages et les préférences de confidentialité de chaque membre.</span></p>' +
    '</section>'
  );

  const input = document.getElementById("vchat2ContactQuery");
  const results = document.getElementById("vchat2ContactResults");
  let timer = null;
  let requestNumber = 0;


  const inviteButton = document.getElementById("vchat2InvitePerson");
  const inviteFeedback = document.getElementById("vchat2InviteFeedback");
  if (inviteButton && inviteFeedback) {
    inviteButton.addEventListener("click", async () => {
      if (inviteButton.disabled) return;
      inviteButton.disabled = true;
      let whatsappWindow = null;
      try {
        // Open synchronously from the tap so mobile browsers do not block the WhatsApp tab.
        try { whatsappWindow = window.open("about:blank", "_blank"); } catch (_) {}
        const { data, error } = await ctx.sb.rpc("chat_invite_create");
        if (error) throw error;
        const payload = Array.isArray(data) ? data[0] : data;
        const token = typeof payload === "string" ? payload : payload && payload.token;
        if (typeof token !== "string" || !/^[0-9a-f]{64}$/i.test(token)) {
          throw new Error("Le service n’a pas retourné un lien d’invitation valide.");
        }

        const inviteUrl = new URL("/#/invitation/" + encodeURIComponent(token), window.location.origin).href;
        const profile = ctx.S && ctx.S.profile || {};
        const inviterName = [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim()
          || profile.username
          || "Un membre VAlex";
        const message = "Bonjour ! " + inviterName +
          " vous invite à discuter sur VAlex. Ouvrez ce lien, créez votre compte ou connectez-vous, puis acceptez l’invitation : " +
          inviteUrl;
        const whatsappUrl = "https://wa.me/?text=" + encodeURIComponent(message);

        inviteFeedback.innerHTML =
          '<div class="vchat2-invite-card">' +
            '<strong>Votre invitation est prête</strong>' +
            '<p>Le lien reste valable sept jours et ne peut être accepté que par un seul compte.</p>' +
            '<div class="vchat2-invite-actions">' +
              '<a class="vchat2-invite-whatsapp" href="' + escapeAttr(ctx, whatsappUrl) + '" target="_blank" rel="noopener noreferrer">Ouvrir WhatsApp</a>' +
              '<button type="button" class="vchat2-invite-copy" id="vchat2CopyInvite">Copier le lien</button>' +
            '</div>' +
            '<input class="vchat2-invite-url" id="vchat2InviteUrl" type="text" readonly aria-label="Lien d’invitation" value="' + escapeAttr(ctx, inviteUrl) + '">' +
            '<span class="vchat2-invite-status" id="vchat2InviteStatus" role="status">Choisissez un contact dans WhatsApp, puis appuyez sur Envoyer.</span>' +
          '</div>';

        const copyButton = document.getElementById("vchat2CopyInvite");
        const inviteUrlInput = document.getElementById("vchat2InviteUrl");
        const status = document.getElementById("vchat2InviteStatus");
        if (copyButton && inviteUrlInput && status) {
          copyButton.addEventListener("click", async () => {
            try {
              if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(inviteUrl);
              } else {
                inviteUrlInput.focus();
                inviteUrlInput.select();
                if (!document.execCommand("copy")) throw new Error("Copie indisponible");
              }
              status.textContent = "Lien copié. Vous pouvez le coller dans WhatsApp ou ailleurs.";
            } catch (_) {
              inviteUrlInput.focus();
              inviteUrlInput.select();
              status.textContent = "Sélectionnez le lien ci-dessus et copiez-le.";
            }
          });
        }

        if (whatsappWindow && !whatsappWindow.closed) {
          try { whatsappWindow.opener = null; whatsappWindow.location.href = whatsappUrl; }
          catch (_) { try { whatsappWindow.close(); } catch (_) {} }
        }
      } catch (error) {
        if (whatsappWindow && !whatsappWindow.closed) {
          try { whatsappWindow.close(); } catch (_) {}
        }
        inviteFeedback.textContent = "Impossible de créer le lien pour le moment. Réessayez.";
        ctx.fail(error, "Créer une invitation");
      } finally {
        inviteButton.disabled = false;
      }
    });
  }

  async function search(currentRequest) {
    const raw = String(input.value || "").trim();
    const query = raw.replace(/^@/, "");
    const digits = query.replace(/\D/g, "");
    if (query.length < 2 || (/^\d+$/.test(query) && digits === "487")) {
      results.innerHTML = '<div class="vchat2-empty"><p>Continuez à saisir le nom ou les premiers chiffres du numéro VAlex.</p></div>';
      return;
    }
    results.innerHTML = '<div class="spin"></div>';
    const { data, error } = await ctx.sb.rpc("chat_search_contacts", { q: raw });
    if (currentRequest !== requestNumber) return;
    if (error) {
      results.innerHTML = '<div class="vchat2-warning">La recherche de contacts est temporairement indisponible. Réessayez dans un instant.</div>';
      return;
    }
    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) {
      results.innerHTML = '<div class="vchat2-empty"><p>Aucun profil visible ne correspond à cette recherche.</p></div>';
      return;
    }
    results.innerHTML = '<div class="vchat2-contact-list">' + rows.map((row) => {
      const name = row.display_name || row.username || "Membre VAlex";
      const number = row.account_number ? String(row.account_number).replace(/^(\\d{3})(\\d+)$/, "$1 $2") : "";
      const canMessage = row.can_message !== false;
      return '<button type="button" class="vchat2-contact-row" data-user-id="' + escapeAttr(ctx, row.id) + '"' +
        (canMessage ? '' : ' disabled aria-disabled="true" title="Cette personne n’accepte pas les nouveaux messages"') + '>' +
        avatar(ctx, row.avatar_url, name) +
        '<span class="vchat2-contact-main"><strong>' + escapeText(ctx, name) + (row.is_verified ? '<span class="vchat2-verified" aria-label="Profil vérifié">✓</span>' : '') + '</strong>' +
        '<small>' + (row.username ? '@' + escapeText(ctx, row.username) : "Membre VAlex") + '</small>' +
        (number ? '<em>Numéro VAlex · ' + escapeText(ctx, number) + '</em>' : '') +
        (canMessage ? '' : '<em>Ce membre n’accepte pas les nouveaux messages.</em>') +
        '</span>' + (canMessage ? '<span class="vchat2-contact-arrow">›</span>' : '<span class="vchat2-contact-arrow" aria-hidden="true">—</span>') + '</button>';
    }).join("") + '</div>';

    results.querySelectorAll("[data-user-id]").forEach((button) => {
      button.addEventListener("click", async () => {
        const id = button.dataset.userId;
        if (!id) return;
        button.disabled = true;
        try {
          const { data: threadId, error: startError } = await ctx.sb.rpc("chat_start_direct", { other: id });
          if (startError) throw startError;
          if (!threadId) throw new Error("La conversation n'a pas pu être ouverte.");
          sessionStorage.setItem("valex_inb", "msg");
          ctx.go("#/messages/v2-" + threadId);
        } catch (error) {
          button.disabled = false;
          ctx.fail(error, "Ajouter un contact");
        }
      });
    });
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const currentRequest = ++requestNumber;
    timer = setTimeout(() => search(currentRequest), 220);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") ctx.go("#/messages");
  });
}


const PENDING_CHAT_INVITE_KEY = "valex_chat_invite_pending_v1";

export async function acceptPendingInvitation(ctx, token) {
  const inviteToken = String(token || "");
  if (!ctx.S || !ctx.S.user) throw new Error("Connectez-vous pour accepter cette invitation.");
  if (!/^[0-9a-f]{64}$/i.test(inviteToken)) throw new Error("Ce lien d’invitation est invalide.");
  const { data, error } = await ctx.sb.rpc("chat_invite_accept", { p_token: inviteToken });
  if (error) throw error;
  const threadId = typeof data === "string" ? data :
    Array.isArray(data) ? data[0] :
    data && (data.thread_id || data.chat_invite_accept);
  if (typeof threadId !== "string" || !/^[0-9a-f-]{36}$/i.test(threadId)) {
    throw new Error("La conversation n’a pas pu être ouverte.");
  }
  try {
    if (window.localStorage.getItem(PENDING_CHAT_INVITE_KEY) === inviteToken) {
      window.localStorage.removeItem(PENDING_CHAT_INVITE_KEY);
    }
  } catch (_) {}
  return threadId;
}

export async function renderInvitation(ctx, token) {
  const inviteToken = String(token || "");
  ctx.topbar("back", { title: "Invitation VAlex" });
  ctx.render('<section class="vchat2-invite-page"><div class="spin"></div></section>');

  if (!/^[0-9a-f]{64}$/i.test(inviteToken)) {
    ctx.render(
      '<section class="vchat2-invite-page"><div class="vchat2-invite-card">' +
        '<h1>Invitation indisponible</h1><p>Ce lien ne semble pas valide. Demandez à la personne qui vous l’a envoyé de créer une nouvelle invitation.</p>' +
        '<a class="vchat2-invite-secondary" href="#/">Retour à VAlex</a>' +
      '</div></section>'
    );
    return;
  }

  let preview = null;
  try {
    const { data, error } = await ctx.sb.rpc("chat_invite_preview", { p_token: inviteToken });
    if (error) throw error;
    preview = Array.isArray(data) ? data[0] : data;
  } catch (error) {
    console.warn("[VAlex Chat V2] aperçu d’invitation indisponible", error);
  }

  if (!preview || typeof preview.display_name !== "string") {
    ctx.render(
      '<section class="vchat2-invite-page"><div class="vchat2-invite-card">' +
        '<h1>Invitation expirée ou déjà utilisée</h1><p>Ce lien n’est plus disponible. Demandez à la personne qui vous l’a envoyé de partager une nouvelle invitation.</p>' +
        '<a class="vchat2-invite-secondary" href="#/">Retour à VAlex</a>' +
      '</div></section>'
    );
    return;
  }

  const displayName = preview.display_name || "Un membre VAlex";
  const signedIn = Boolean(ctx.S && ctx.S.user);
  ctx.render(
    '<section class="vchat2-invite-page">' +
      '<span class="vchat2-eyebrow">VOUS AVEZ ÉTÉ INVITÉ</span>' +
      '<div class="vchat2-invite-card vchat2-invite-person">' +
        avatar(ctx, preview.avatar_url, displayName) +
        '<div><h1>' + escapeText(ctx, displayName) + ' vous invite à discuter sur VAlex</h1>' +
        (preview.username ? '<p>@' + escapeText(ctx, preview.username) + '</p>' : '') +
        '</div>' +
        '<p>Acceptez cette invitation pour ouvrir une conversation privée. ' +
          (signedIn ? "Votre compte VAlex sera utilisé." : "Vous pourrez créer un compte ou vous connecter avant d’ouvrir la conversation.") +
        '</p>' +
        '<button type="button" id="vchat2AcceptInvite" class="vchat2-invite-accept">' +
          (signedIn ? "Accepter et discuter" : "Créer un compte ou se connecter") +
        '</button>' +
        '<span class="vchat2-invite-status" id="vchat2AcceptInviteStatus" role="status"></span>' +
      '</div>' +
      '<p class="vchat2-invite-footnote">Pour votre sécurité, ce lien expire après sept jours et ne peut être accepté qu’une seule fois.</p>' +
    '</section>'
  );

  const acceptButton = document.getElementById("vchat2AcceptInvite");
  const status = document.getElementById("vchat2AcceptInviteStatus");
  if (!acceptButton) return;
  acceptButton.addEventListener("click", async () => {
    if (acceptButton.disabled) return;
    if (!ctx.S || !ctx.S.user) {
      try {
        window.localStorage.setItem(PENDING_CHAT_INVITE_KEY, inviteToken);
      } catch (_) {
        if (status) status.textContent = "Le navigateur ne peut pas conserver l’invitation. Autorisez le stockage puis réessayez.";
        return;
      }
      ctx.go("#/compte");
      return;
    }

    acceptButton.disabled = true;
    if (status) status.textContent = "Ouverture de votre conversation…";
    try {
      window.localStorage.setItem(PENDING_CHAT_INVITE_KEY, inviteToken);
      const threadId = await acceptPendingInvitation(ctx, inviteToken);
      sessionStorage.setItem("valex_inb", "msg");
      ctx.go("#/messages/v2-" + threadId);
    } catch (error) {
      acceptButton.disabled = false;
      if (status) status.textContent = "Cette invitation n’a pas pu être acceptée. Vérifiez le lien et réessayez.";
      ctx.fail(error, "Accepter l’invitation");
    }
  });
}

export async function privacySettings(ctx) {
  const user = ctx.S && ctx.S.user;
  if (!user) { ctx.go("#/compte"); return; }
  ctx.topbar("back", { title: "Confidentialité des messages" });
  ctx.render('<section class="vchat2-settings"><div class="spin"></div></section>');

  const [privacyResult, blocksResult] = await Promise.all([
    ctx.sb.from("chat_privacy").select("*").eq("user_id", user.id).maybeSingle(),
    ctx.sb.rpc("chat_my_blocks")
  ]);
  if (privacyResult.error) {
    ctx.render('<div class="card"><div class="empty"><h3>Paramètres indisponibles</h3><p>Impossible de charger la confidentialité de votre messagerie.</p></div></div>');
    return;
  }
  const value = Object.assign({
    who_can_message: "everyone",
    show_in_directory: true,
    show_online: true,
    show_read_receipts: true
  }, privacyResult.data || {});
  const blocked = Array.isArray(blocksResult.data) ? blocksResult.data : [];

  ctx.render(
    '<section class="vchat2-settings">' +
      '<header><span class="vchat2-eyebrow">VOTRE ESPACE PRIVÉ</span><h1>Confidentialité</h1><p>Choisissez qui peut vous trouver et comment votre activité apparaît dans les conversations.</p></header>' +
      '<div class="vchat2-setting-card">' +
        '<label class="vchat2-setting-row"><span><strong>Profil trouvable dans la messagerie</strong><small>Autoriser les autres membres à vous trouver avec votre nom, votre identifiant ou votre numéro VAlex.</small></span><input id="v2ShowDirectory" type="checkbox" ' + (value.show_in_directory ? "checked" : "") + '></label>' +
        '<label class="vchat2-setting-field"><span><strong>Qui peut vous envoyer un premier message ?</strong><small>Les conversations déjà ouvertes ne sont pas supprimées par ce réglage.</small></span><select id="v2WhoCanMessage">' +
          '<option value="everyone"' + (value.who_can_message === "everyone" ? " selected" : "") + '>Tout le monde</option>' +
          '<option value="requests"' + (value.who_can_message === "requests" ? " selected" : "") + '>Demandes de message</option>' +
          '<option value="nobody"' + (value.who_can_message === "nobody" ? " selected" : "") + '>Personne</option>' +
        '</select><em id="v2WhoHelp">Tout le monde peut vous envoyer un premier message.</em></label>' +
        '<label class="vchat2-setting-row"><span><strong>Afficher mon statut en ligne et ma dernière présence</strong><small>Lorsque cette option est désactivée, vos contacts ne voient plus votre présence ni votre dernière connexion, et vous ne voyez plus non plus la leur.</small></span><input id="v2ShowOnline" type="checkbox" ' + (value.show_online ? "checked" : "") + '></label>' +
        '<label class="vchat2-setting-row"><span><strong>Accusés de lecture</strong><small>Autoriser les doubles coches bleues. Si vous les désactivez, vous ne verrez pas non plus celles des autres.</small></span><input id="v2ShowReads" type="checkbox" ' + (value.show_read_receipts ? "checked" : "") + '></label>' +
        '<div class="vchat2-setting-actions"><button class="btn btn--pri btn--wide" id="v2SavePrivacy">Enregistrer les préférences</button><span id="v2PrivacyStatus" role="status"></span></div>' +
      '</div>' +
      '<div class="vchat2-setting-card"><div class="vchat2-block-head"><div><h2>Personnes bloquées</h2><p>Les personnes bloquées ne peuvent plus échanger de messages avec vous.</p></div></div>' +
        (blocked.length ? '<div class="vchat2-block-list">' + blocked.map((row) =>
          '<div class="vchat2-block-row">' + avatar(ctx, row.avatar_url, row.display_name || row.username) +
          '<span><strong>' + escapeText(ctx, row.display_name || row.username || "Membre VAlex") + '</strong><small>' + (row.username ? '@' + escapeText(ctx, row.username) : 'Membre VAlex') + '</small></span>' +
          '<button type="button" data-unblock="' + escapeAttr(ctx, row.user_id) + '">Débloquer</button></div>'
        ).join("") + '</div>' : '<p class="vchat2-no-blocks">Vous n\'avez bloqué personne.</p>') +
      '</div>' +
      '<p class="vchat2-private-note">' + ctx.ico("shield", 2) + '<span>VAlex ne lit pas le contenu privé de vos conversations. Les permissions d\'accès sont contrôlées par le serveur et la base de données.</span></p>' +
    '</section>'
  );

  const who = document.getElementById("v2WhoCanMessage");
  const help = document.getElementById("v2WhoHelp");
  const updateHelp = () => {
    if (who.value === "requests") help.textContent = "Les nouveaux premiers messages apparaissent dans l'onglet Demandes. La conversation s'ouvre lorsque vous répondez.";
    else if (who.value === "nobody") help.textContent = "Aucun nouveau contact ne pourra démarrer une conversation avec vous.";
    else help.textContent = "Tout membre dont le profil est visible peut vous envoyer un premier message.";
  };
  who.addEventListener("change", updateHelp);
  updateHelp();

  document.getElementById("v2SavePrivacy").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const status = document.getElementById("v2PrivacyStatus");
    button.disabled = true;
    status.textContent = "Enregistrement…";
    const payload = {
      user_id: user.id,
      who_can_message: who.value,
      show_in_directory: document.getElementById("v2ShowDirectory").checked,
      show_online: document.getElementById("v2ShowOnline").checked,
      show_read_receipts: document.getElementById("v2ShowReads").checked,
      updated_at: new Date().toISOString()
    };
    try {
      const { error } = await ctx.sb.from("chat_privacy").upsert(payload, { onConflict: "user_id" });
      if (error) throw error;
      status.textContent = "Préférences enregistrées.";
    } catch (error) {
      status.textContent = "Enregistrement impossible. Réessayez.";
      ctx.fail(error, "Confidentialité");
    } finally {
      button.disabled = false;
    }
  });

  document.querySelectorAll("[data-unblock]").forEach((button) => {
    button.addEventListener("click", async () => {
      const blockedId = button.dataset.unblock;
      button.disabled = true;
      try {
        const { error } = await ctx.sb.from("chat_blocks").delete()
          .eq("blocker_id", user.id).eq("blocked_id", blockedId);
        if (error) throw error;
        await privacySettings(ctx);
      } catch (error) {
        button.disabled = false;
        ctx.fail(error, "Débloquer");
      }
    });
  });
}

export async function openThread(ctx, threadId) {
  const user = ctx.S && ctx.S.user;
  if (!user) { renderChatLoginRequired(ctx, "Conversation"); return; }
  let deviceId = null;
  let deviceRegistrationAvailable = false;
  try {
    deviceId = await getVAlexDeviceId();
  } catch (error) {
    console.warn("[VAlex chat v2] identifiant appareil indisponible", error);
  }
  if (!/^[0-9a-f-]{36}$/i.test(String(threadId || ""))) {
    ctx.render('<div class="card"><div class="empty"><h3>Conversation introuvable</h3></div></div>');
    return;
  }

  const [threadResult, memberResult] = await Promise.all([
    ctx.sb.from("chat_threads").select("id,kind,title,avatar_path,shop_id").eq("id", threadId).maybeSingle(),
    ctx.sb.rpc("chat_thread_members", { p_thread: threadId })
  ]);
  const thread = threadResult.data;
  const members = Array.isArray(memberResult.data) ? memberResult.data : [];
  if (threadResult.error || !thread || memberResult.error || !members.some((member) => member.user_id === user.id)) {
    ctx.topbar("back", { title: "Conversation" });
    ctx.render('<div class="card"><div class="empty"><h3>Conversation introuvable</h3><p>Seuls les participants autorisés peuvent ouvrir cette conversation.</p></div></div>');
    return;
  }

  if (deviceId) {
    const registration = await ctx.sb.rpc("chat_register_device", {
      p_thread: threadId,
      p_device_id: deviceId
    });
    if (registration.error) {
      console.warn("[VAlex chat v2] enregistrement de l'appareil indisponible", registration.error);
    } else {
      deviceRegistrationAvailable = true;
    }
  }

  const others = members.filter((member) => member.user_id !== user.id);
  let other = others[0] || null;
  let title = thread.kind === "group" ? (thread.title || "Groupe VAlex") :
    thread.kind === "shop" ? "Boutique VAlex" :
    (other && (other.display_name || other.username)) || "Membre VAlex";
  let photo = thread.kind === "group" ? thread.avatar_path : (other && other.avatar_url);
  if (thread.kind === "shop" && thread.shop_id) {
    const shopResult = await ctx.sb.from("shops").select("name,logo_url").eq("id", thread.shop_id).maybeSingle();
    if (shopResult.data) {
      title = shopResult.data.name || title;
      photo = shopResult.data.logo_url || photo;
    }
  }

  let blocked = false;
  let blockCheckFailed = false;
  if (thread.kind === "direct" && other) {
    const blockResult = await ctx.sb.rpc("chat_is_blocked_in_thread", {
      p_thread: threadId,
      p_other: other.user_id
    });
    if (blockResult.error) {
      // Fail closed if the server cannot verify the relationship's block state.
      blocked = true;
      blockCheckFailed = true;
    } else {
      blocked = Boolean(blockResult.data);
    }
  }
  const ownMember = await ctx.sb.from("chat_members").select("accepted")
    .eq("thread_id", threadId).eq("user_id", user.id).maybeSingle();
  const isRequest = thread.kind === "direct" && ownMember.data && ownMember.data.accepted === false;

  ctx.topbar("back", { title: "Messages" });
  document.body.classList.add("inchat");
  ctx.render(
    '<section class="vchat2-thread">' +
      '<header class="vchat2-thread-head">' +
        '<div class="vchat2-thread-person">' + avatar(ctx, photo, title, thread.kind === "shop") +
          '<span><strong>' + escapeText(ctx, title) + '</strong><small id="vchat2PresenceLabel">' +
            (thread.kind === "group" ? members.length + " participants" : thread.kind === "shop" ? "Conversation boutique" : (other && other.username ? '@' + escapeText(ctx, other.username) : "Conversation privée")) +
          '</small></span></div>' +
        '<div class="vchat2-thread-actions">' +
          (thread.kind === "direct" && other ? '<button type="button" id="vchat2Block" class="vchat2-icon-button" aria-label="Bloquer ce contact" title="Bloquer">' + ctx.ico("alert", 2) + '</button>' : '') +
          '<a class="vchat2-icon-button" href="#/messages/parametres" aria-label="Confidentialité" title="Confidentialité">' + ctx.ico("gear", 2) + '</a>' +
        '</div>' +
      '</header>' +
      (isRequest ? '<div class="vchat2-request-note">Demande de contact : répondez au premier message pour accepter cette conversation. Il n’y a pas de relance automatique.</div>' : '') +
      '<div class="vchat2-message-list" id="vchat2Messages"><div class="spin"></div></div>' +
      '<div class="vchat2-older-row" id="vchat2OlderRow" hidden><button type="button" id="vchat2LoadOlder">Charger les messages précédents</button></div>' +
      '<div class="vchat2-awaiting" id="vchat2Awaiting" hidden>Votre premier message a été envoyé. Attendez une réponse avant de pouvoir en envoyer un autre.</div>' +
      '<div class="vchat2-login-note" id="vchat2LoginNote" hidden role="status"><span>Votre session VAlex a expiré. Connectez-vous pour envoyer ce message ; votre texte et votre pièce jointe seront conservés.</span><a href="#/compte">Se connecter</a></div>' +
      '<div class="vchat2-blocked-note" id="vchat2BlockedNote" ' + (blocked ? '' : 'hidden') + '>Cette conversation est bloquée. Aucun nouveau message ne peut être envoyé.</div>' +
      '<div class="vchat2-reply-composer" id="vchat2ReplyComposer" hidden><div><small>Réponse à <strong id="vchat2ReplyAuthor"></strong></small><p id="vchat2ReplyExcerpt"></p></div><button type="button" id="vchat2ReplyCancel" aria-label="Annuler la réponse" title="Annuler">×</button></div>' +
      '<div class="vchat2-composer" id="vchat2Composer">' +
        '<input id="vchat2File" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,audio/aac" hidden>' +
        '<button type="button" id="vchat2Attach" aria-label="Joindre une photo ou une vidéo" title="Photo ou vidéo">' + ctx.ico("image", 2) + '</button>' +
        '<button type="button" id="vchat2Record" aria-label="Enregistrer un message vocal" title="Message vocal">' + ctx.ico("sound", 2) + '</button>' +
        '<textarea id="vchat2Input" rows="1" maxlength="4000" placeholder="Votre message…"></textarea>' +
        '<button type="button" id="vchat2Send" class="vchat2-send" aria-label="Envoyer le message" title="Envoyer">' +
          '<svg class="vchat2-send-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/></svg>' +
        '</button>' +
      '</div><div class="vchat2-file-note" id="vchat2FileNote" aria-live="polite"></div>' +
      '<div class="vchat2-message-menu" id="vchat2MessageMenu" role="menu" aria-label="Actions du message" hidden></div>' +
      '<div class="vchat2-forward-overlay" id="vchat2ForwardOverlay" hidden><section class="vchat2-forward-dialog" role="dialog" aria-modal="true" aria-labelledby="vchat2ForwardTitle"><header><strong id="vchat2ForwardTitle">Transférer le message</strong><button type="button" data-vchat2-forward-close aria-label="Fermer">×</button></header><div id="vchat2ForwardThreads" class="vchat2-forward-threads"><div class="spin"></div></div></section></div>' +
    '</section>'
  );

  const box = document.getElementById("vchat2Messages");
  const input = document.getElementById("vchat2Input");
  const fileInput = document.getElementById("vchat2File");
  const sendButton = document.getElementById("vchat2Send");
  const blockButton = document.getElementById("vchat2Block");
  const awaitingNode = document.getElementById("vchat2Awaiting");
  const blockedNode = document.getElementById("vchat2BlockedNote");
  const composer = document.getElementById("vchat2Composer");
  const fileNote = document.getElementById("vchat2FileNote");
  const loginNote = document.getElementById("vchat2LoginNote");
  const replyComposerNode = document.getElementById("vchat2ReplyComposer");
  const replyAuthorNode = document.getElementById("vchat2ReplyAuthor");
  const replyExcerptNode = document.getElementById("vchat2ReplyExcerpt");
  const replyCancelButton = document.getElementById("vchat2ReplyCancel");
  const messageMenuNode = document.getElementById("vchat2MessageMenu");
  const forwardOverlayNode = document.getElementById("vchat2ForwardOverlay");
  const forwardThreadsNode = document.getElementById("vchat2ForwardThreads");

  let messages = [];
  let lastId = 0;
  let firstId = 0;
  let loading = false;
  let waitingForReply = false;
  let sendingMessage = false;
  let channel = null;
  let pollTimer = null;
  let presenceTimer = null;
  let statusTimer = null;
  let mediaRecorder = null;
  let recordingStream = null;
  let audioChunks = [];
  let recordedFile = null;
  let stopped = false;
  let receipts = [];
  let clientMessageIdSupported = null;
  let initialLoadAttempt = 0;
  let initialLoadController = null;
  let replyTarget = null;
  let reactionMap = new Map();
  let pinnedMessageIds = new Set();
  let hiddenMessageIds = new Set();
  let checkedHiddenMessageIds = new Set();
  let replyPreviewMap = new Map();
  let activeMenuMessage = null;
  let activeForwardMessage = null;
  let pointerGesture = null;
  let longPressTimer = null;
  let suppressClickUntil = 0;
  let localReadConfirmationAvailable = deviceRegistrationAvailable;
  let localDbPromise = null;
  let visibleReadTimer = null;
  const localSavedMessageIds = new Set();
  const localMediaUrls = new Map();

  function openLocalChatDb() {
    if (localDbPromise) return localDbPromise;
    localDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("Le stockage local sécurisé n’est pas disponible."));
        return;
      }
      const request = window.indexedDB.open("valex-chat-local-v1", 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("messages")) {
          const store = db.createObjectStore("messages", { keyPath: "key" });
          store.createIndex("user_thread", ["user_id", "thread_id"], { unique: false });
        }
        if (!db.objectStoreNames.contains("media")) {
          db.createObjectStore("media", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Ouverture du stockage local impossible."));
      request.onblocked = () => reject(new Error("Le stockage local est déjà ouvert dans un autre onglet."));
    });
    return localDbPromise;
  }

  function localCacheKey(messageId) {
    return user.id + ":" + threadId + ":" + String(messageId);
  }

  function idbRequest(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Lecture locale impossible."));
    });
  }

  function idbTransaction(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Écriture locale impossible."));
      transaction.onabort = () => reject(transaction.error || new Error("Écriture locale annulée."));
    });
  }

  async function getLocalMessage(messageId) {
    const db = await openLocalChatDb();
    const tx = db.transaction("messages", "readonly");
    const row = await idbRequest(tx.objectStore("messages").get(localCacheKey(messageId)));
    return row || null;
  }

  async function getLocalMediaBlob(messageId) {
    const db = await openLocalChatDb();
    const tx = db.transaction("media", "readonly");
    const record = await idbRequest(tx.objectStore("media").get(localCacheKey(messageId)));
    return record && record.blob instanceof Blob ? record.blob : null;
  }

  async function loadCachedMessages(beforeId = null, limit = MESSAGE_PAGE_SIZE) {
    try {
      const db = await openLocalChatDb();
      const tx = db.transaction("messages", "readonly");
      const result = await idbRequest(tx.objectStore("messages").index("user_thread")
        .getAll(IDBKeyRange.only([user.id, threadId])));
      return (result || [])
        .map((entry) => entry.message)
        .filter((message) => message && (beforeId === null || Number(message.id) < Number(beforeId)))
        .sort((a, b) => Number(a.id) - Number(b.id))
        .slice(-limit);
    } catch (error) {
      console.warn("[VAlex chat v2] historique local indisponible", error);
      return [];
    }
  }

  async function persistRowsLocally(rows) {
    const saved = [];
    for (const message of rows || []) {
      if (!message || !message.id) continue;
      try {
        const key = localCacheKey(message.id);
        const existing = await getLocalMessage(message.id);
        const existingMedia = existing && message.attachment_path
          ? await getLocalMediaBlob(message.id)
          : null;

        let mediaBlob = existingMedia;
        if (message.attachment_path && !existingMedia) {
          const bucket = message.attachment_bucket || "chat-media";
          const downloaded = await ctx.sb.storage.from(bucket).download(message.attachment_path);
          if (downloaded.error || !downloaded.data) {
            throw downloaded.error || new Error("Média indisponible pour l’enregistrement local.");
          }
          mediaBlob = downloaded.data;
        }

        const db = await openLocalChatDb();
        const tx = db.transaction(["messages", "media"], "readwrite");
        tx.objectStore("messages").put({
          key,
          user_id: user.id,
          thread_id: threadId,
          message_id: Number(message.id),
          message
        });
        if (mediaBlob) {
          tx.objectStore("media").put({
            key,
            user_id: user.id,
            thread_id: threadId,
            message_id: Number(message.id),
            blob: mediaBlob,
            mime: message.attachment_mime || mediaBlob.type || ""
          });
        } else if (!message.attachment_path) {
          tx.objectStore("media").delete(key);
        }
        await idbTransaction(tx);
        saved.push(Number(message.id));
      } catch (error) {
        // Do not send a read confirmation for a message whose content/media
        // was not durably written to this device's local database.
        console.warn("[VAlex chat v2] message non enregistré localement", Number(message.id), error);
      }
    }

    saved.forEach((id) => localSavedMessageIds.add(String(id)));
    try {
      if (navigator.storage && typeof navigator.storage.persist === "function") {
        await navigator.storage.persist();
      }
    } catch (_) {}
    return saved;
  }

  async function confirmLocallySavedMessages(ids) {
    if (!localReadConfirmationAvailable || !ids || !ids.length) return;
    const unique = Array.from(new Set(ids.map(Number).filter((id) =>
      Number.isSafeInteger(id) && localSavedMessageIds.has(String(id))
    )));
    if (!unique.length) return;
    try {
      const result = await ctx.sb.rpc("chat_confirm_local_read", {
        p_thread: threadId,
        p_message_ids: unique,
        p_device_id: deviceId
      });
      if (result.error) {
        const code = String(result.error.code || "");
        const message = String(result.error.message || "");
        if (code === "PGRST202" || code === "42883" ||
            (/chat_confirm_local_read/i.test(message) && /(function|rpc|schema cache|does not exist|not found)/i.test(message))) {
          localReadConfirmationAvailable = false;
        }
        console.warn("[VAlex chat v2] confirmation locale non transmise", result.error);
        return;
      }
      await refreshReceipts();
    } catch (error) {
      console.warn("[VAlex chat v2] confirmation locale", error);
    }
  }

  async function localMediaUrl(messageId) {
    const key = String(messageId);
    if (localMediaUrls.has(key)) return localMediaUrls.get(key);
    const blob = await getLocalMediaBlob(messageId);
    if (!blob) return "";
    const url = URL.createObjectURL(blob);
    localMediaUrls.set(key, url);
    return url;
  }

  async function supportsClientMessageId() {
    if (clientMessageIdSupported !== null) return clientMessageIdSupported;
    const probe = await ctx.sb.from("chat_messages").select("client_msg_id").limit(0);
    if (!probe.error) {
      clientMessageIdSupported = true;
      return true;
    }
    const message = String(probe.error.message || "");
    const code = String(probe.error.code || "");
    if (code === "42703" || code === "PGRST204" || (/client_msg_id/i.test(message) && /(column|schema cache|does not exist|not found)/i.test(message))) {
      clientMessageIdSupported = false;
      console.info("[VAlex chat v2] client_msg_id absent; compatibilité avec le schéma de messagerie actuel activée.");
      return false;
    }
    throw probe.error;
  }

  function updateComposerState() {
    const locked = blocked || waitingForReply || sendingMessage;
    if (input) input.disabled = locked;
    if (sendButton) sendButton.disabled = locked;
    const attach = document.getElementById("vchat2Attach");
    const record = document.getElementById("vchat2Record");
    if (attach) attach.disabled = locked;
    if (record) record.disabled = locked;
    if (awaitingNode) awaitingNode.hidden = !waitingForReply;
    if (blockedNode) {
      blockedNode.hidden = !blocked;
      blockedNode.textContent = blockCheckFailed
        ? "Impossible de vérifier le statut de blocage. Actualisez la conversation avant d'envoyer un message."
        : "Cette conversation est bloquée. Aucun nouveau message ne peut être envoyé.";
    }
    if (composer) composer.classList.toggle("is-disabled", locked);
  }

  async function refreshFirstContactState() {
    if (thread.kind !== "direct") { waitingForReply = false; updateComposerState(); return; }
    const firstResult = await ctx.sb.from("chat_messages").select("id,sender_id")
      .eq("thread_id", threadId).order("id", { ascending: true }).limit(1);
    const first = firstResult.data && firstResult.data[0];
    if (!first || first.sender_id !== user.id) {
      waitingForReply = false;
      updateComposerState();
      return;
    }
    const replyResult = await ctx.sb.from("chat_messages").select("id")
      .eq("thread_id", threadId).neq("sender_id", first.sender_id).limit(1);
    waitingForReply = !(replyResult.data && replyResult.data.length);
    updateComposerState();
  }

  async function refreshOtherPresence() {
    if (thread.kind !== "direct" || !other) return;
    const label = document.getElementById("vchat2PresenceLabel");
    if (!label) return;
    let result;
    try {
      result = await ctx.sb.rpc("chat_last_seen", { p_user: other.user_id });
    } catch (error) {
      console.warn("[VAlex chat v2] présence indisponible", error);
      label.textContent = other.username ? "@" + other.username : "Conversation privée";
      label.classList.remove("is-online");
      return;
    }
    const { data, error } = result || {};
    if (error || !data) {
      label.textContent = other.username ? "@" + other.username : "Conversation privée";
      label.classList.remove("is-online");
      return;
    }
    const lastSeen = new Date(data).getTime();
    if (!Number.isFinite(lastSeen)) return;
    const age = Math.max(0, Date.now() - lastSeen);
    if (age <= 90000) {
      label.textContent = "En ligne";
      label.classList.add("is-online");
      return;
    }
    label.classList.remove("is-online");
    if (age < 3600000) label.textContent = "Vu il y a " + Math.max(1, Math.floor(age / 60000)) + " min";
    else if (age < 86400000) label.textContent = "Vu il y a " + Math.floor(age / 3600000) + " h";
    else label.textContent = "Vu le " + new Date(lastSeen).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  }

  async function refreshReceipts() {
    try {
      const result = await ctx.sb.rpc("chat_receipts", { p_thread: threadId });
      if (!result.error) receipts = Array.isArray(result.data) ? result.data : [];
      else console.warn("[VAlex chat v2] accusés de réception indisponibles", result.error);
    } catch (error) {
      console.warn("[VAlex chat v2] accusés de réception", error);
    }
    applyReceiptMarks();
  }

  function receiptState(messageId) {
    if (!receipts.length) return "sent";
    const delivered = receipts.every((row) => Number(row.delivered_id || 0) >= Number(messageId));
    if (!delivered) return "sent";
    const read = receipts.every((row) => row.read_id != null && Number(row.read_id) >= Number(messageId));
    return read ? "read" : "delivered";
  }

  function applyReceiptMarks() {
    box && box.querySelectorAll("[data-vchat2-status]").forEach((node) => {
      const state = receiptState(node.dataset.vchat2Status);
      node.className = "vchat2-status " + state;
      node.textContent = state === "sent" ? "✓" : "✓✓";
      node.setAttribute("aria-label", state === "read" ? "Lu" : state === "delivered" ? "Distribué" : "Envoyé");
    });
  }


  function messagePreviewText(message) {
    if (!message) return "Message cité";
    if (message.hidden) return "Ce message est masqué pour vous.";
    if (message.unavailable) return "Ce message n'est plus disponible.";
    if (message.deleted_at) return "Message supprimé";
    const body = String(message.body || "").trim();
    if (body) return body.length > 120 ? body.slice(0, 117) + "…" : body;
    if (message.kind === "image") return "Photo";
    if (message.kind === "video") return "Vidéo";
    if (message.kind === "voice") return "Message vocal";
    return "Message";
  }

  function messageAuthorLabel(message) {
    if (!message) return "Membre";
    if (message.sender_id === user.id) return "Vous";
    const member = members.find((item) => item.user_id === message.sender_id);
    if (!member) return "Membre";
    return member.display_name || (member.username ? "@" + member.username : "Membre");
  }

  async function loadHiddenMessageIds(ids) {
    const candidates = Array.from(new Set((ids || []).map(String)))
      .filter((id) => /^[0-9]+$/.test(id) && !checkedHiddenMessageIds.has(id));
    if (!candidates.length) return hiddenMessageIds;
    const result = await ctx.sb.from("chat_hidden_messages").select("message_id")
      .eq("user_id", user.id).in("message_id", candidates);
    if (result.error) throw result.error;
    candidates.forEach((id) => checkedHiddenMessageIds.add(id));
    (result.data || []).forEach((row) => hiddenMessageIds.add(String(row.message_id)));
    return hiddenMessageIds;
  }

  async function ensureReplyPreviews(rows) {
    const ids = Array.from(new Set((rows || []).map((message) => message.reply_to)
      .filter((id) => id !== null && id !== undefined).map(String)))
      .filter((id) => !replyPreviewMap.has(id));
    if (!ids.length) return;
    try {
      await loadHiddenMessageIds(ids);
      ids.filter((id) => hiddenMessageIds.has(id))
        .forEach((id) => replyPreviewMap.set(id, { id, hidden: true }));
      let visibleIds = ids.filter((id) => !hiddenMessageIds.has(id));
      if (!visibleIds.length) return;
      const localRows = await loadCachedMessages(null, 10000);
      localRows.forEach((message) => {
        const id = String(message.id);
        if (visibleIds.includes(id) && !replyPreviewMap.has(id)) {
          replyPreviewMap.set(id, message);
        }
      });
      visibleIds = visibleIds.filter((id) => !replyPreviewMap.has(id));
      if (visibleIds.length) {
        const result = await ctx.sb.from("chat_messages")
          .select("id,thread_id,sender_id,kind,body,deleted_at,created_at")
          .eq("thread_id", threadId).in("id", visibleIds);
        if (result.error) throw result.error;
        (result.data || []).forEach((message) => replyPreviewMap.set(String(message.id), message));
      }
      visibleIds.forEach((id) => {
        if (!replyPreviewMap.has(id)) replyPreviewMap.set(id, { id, unavailable: true });
      });
    } catch (error) {
      console.warn("[VAlex chat v2] aperçu de réponse indisponible", error);
      ids.forEach((id) => {
        if (!replyPreviewMap.has(id)) replyPreviewMap.set(id, { id, unavailable: true });
      });
    }
  }

  function replyQuoteMarkup(message) {
    if (message.reply_to === null || message.reply_to === undefined) return "";
    const id = String(message.reply_to);
    const target = replyPreviewMap.get(id);
    const author = target && !target.hidden && !target.unavailable
      ? messageAuthorLabel(target)
      : (target && target.hidden ? "Message masqué" : "Message cité");
    return '<button type="button" class="vchat2-reply-quote" data-vchat2-reply-jump="' +
      escapeAttr(ctx, id) + '" aria-label="Afficher le message cité"><strong>' +
      escapeText(ctx, author) + '</strong><span>' + escapeText(ctx, messagePreviewText(target)) +
      '</span></button>';
  }

  function setReplyTarget(message) {
    if (!message || message.deleted_at || hiddenMessageIds.has(String(message.id))) {
      ctx.toast("Ce message ne peut pas être cité.");
      return;
    }
    replyTarget = message;
    if (replyAuthorNode) replyAuthorNode.textContent = messageAuthorLabel(message);
    if (replyExcerptNode) replyExcerptNode.textContent = messagePreviewText(message);
    if (replyComposerNode) replyComposerNode.hidden = false;
    closeMessageMenu();
    try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); }
  }

  function clearReplyTarget() {
    replyTarget = null;
    if (replyComposerNode) replyComposerNode.hidden = true;
    if (replyAuthorNode) replyAuthorNode.textContent = "";
    if (replyExcerptNode) replyExcerptNode.textContent = "";
  }

  function applyMessageDecorations() {
    if (!box) return;
    box.querySelectorAll(".vchat2-message").forEach((article) => {
      const id = String(article.dataset.messageId || "");
      const reactionsNode = article.querySelector("[data-vchat2-reactions]");
      if (reactionsNode) {
        const groups = new Map();
        (reactionMap.get(id) || []).forEach((row) => {
          const emoji = String(row.emoji || "");
          if (!emoji) return;
          if (!groups.has(emoji)) groups.set(emoji, []);
          groups.get(emoji).push(row);
        });
        reactionsNode.innerHTML = Array.from(groups.entries()).map(([emoji, rows]) => {
          const active = rows.some((row) => row.user_id === user.id);
          return '<button type="button" class="vchat2-reaction' + (active ? ' is-active' : '') +
            '" data-vchat2-reaction="1" data-message-id="' + escapeAttr(ctx, id) +
            '" data-emoji="' + escapeAttr(ctx, emoji) + '" aria-pressed="' + (active ? "true" : "false") +
            '" aria-label="' + rows.length + ' réaction(s) ' + escapeAttr(ctx, emoji) + '">' +
            '<span>' + escapeText(ctx, emoji) + '</span><small>' + rows.length + '</small></button>';
        }).join("");
      }
      const footer = article.querySelector("footer");
      if (footer) {
        let mark = footer.querySelector(".vchat2-pin-mark");
        if (pinnedMessageIds.has(id) && !mark) {
          footer.insertAdjacentHTML("beforeend", '<span class="vchat2-pin-mark">Épinglé</span>');
        } else if (!pinnedMessageIds.has(id) && mark) {
          mark.remove();
        }
      }
    });
  }

  async function refreshPinnedMessages() {
    try {
      const result = await ctx.sb.from("chat_pinned_messages").select("message_id")
        .eq("thread_id", threadId);
      if (result.error) throw result.error;
      pinnedMessageIds = new Set((result.data || []).map((row) => String(row.message_id)));
      applyMessageDecorations();
    } catch (error) {
      console.warn("[VAlex chat v2] messages épinglés indisponibles", error);
    }
  }

  async function refreshReactions() {
    const ids = Array.from(new Set(messages.map((message) => String(message.id))));
    if (!ids.length) {
      reactionMap = new Map();
      applyMessageDecorations();
      return;
    }
    try {
      const result = await ctx.sb.from("chat_reactions").select("message_id,user_id,emoji").in("message_id", ids);
      if (result.error) throw result.error;
      const next = new Map();
      (result.data || []).forEach((row) => {
        const id = String(row.message_id);
        if (!next.has(id)) next.set(id, []);
        next.get(id).push(row);
      });
      reactionMap = next;
      applyMessageDecorations();
    } catch (error) {
      console.warn("[VAlex chat v2] réactions indisponibles", error);
    }
  }

  async function jumpToMessage(messageId) {
    const id = String(messageId || "");
    if (!/^[0-9]+$/.test(id)) return;
    let targetNode = box.querySelector('article.vchat2-message[data-message-id="' + id + '"]');
    if (!targetNode) {
      try {
        await loadHiddenMessageIds([id]);
        if (hiddenMessageIds.has(id)) {
          ctx.toast("Ce message est masqué pour vous.");
          return;
        }
        const result = await ctx.sb.from("chat_messages").select("*")
          .eq("thread_id", threadId).eq("id", id).maybeSingle();
        if (result.error || !result.data) throw result.error || new Error("Message introuvable.");
        const message = result.data;
        await ensureReplyPreviews([message]);
        const html = await messageMarkup(message);
        const next = Array.from(box.querySelectorAll("article.vchat2-message"))
          .find((node) => Number(node.dataset.messageId) > Number(id));
        if (next) next.insertAdjacentHTML("beforebegin", html);
        else box.insertAdjacentHTML("beforeend", html);
        messages = messages.concat(message).sort((a, b) => Number(a.id) - Number(b.id));
        firstId = firstId ? Math.min(firstId, Number(id)) : Number(id);
        await refreshReactions();
        targetNode = box.querySelector('article.vchat2-message[data-message-id="' + id + '"]');
      } catch (error) {
        ctx.fail(error, "Ouverture du message cité");
        return;
      }
    }
    if (!targetNode) return;
    targetNode.scrollIntoView({ behavior: "smooth", block: "center" });
    targetNode.classList.remove("vchat2-message-highlight");
    void targetNode.offsetWidth;
    targetNode.classList.add("vchat2-message-highlight");
    window.setTimeout(() => targetNode && targetNode.classList.remove("vchat2-message-highlight"), 1000);
  }

  async function toggleMessageReaction(message, emoji) {
    if (!message || message.deleted_at || !emoji) return;
    try {
      const existing = await ctx.sb.from("chat_reactions").select("emoji")
        .eq("message_id", message.id).eq("user_id", user.id).eq("emoji", emoji).maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) {
        const removed = await ctx.sb.from("chat_reactions").delete()
          .eq("message_id", message.id).eq("user_id", user.id).eq("emoji", emoji);
        if (removed.error) throw removed.error;
      } else {
        const added = await ctx.sb.from("chat_reactions").insert({
          message_id: message.id, user_id: user.id, emoji
        });
        if (added.error) throw added.error;
      }
      await refreshReactions();
    } catch (error) {
      ctx.fail(error, "Réaction au message");
    }
  }

  async function toggleMessagePin(message) {
    if (!message || message.deleted_at) return;
    const shouldPin = !pinnedMessageIds.has(String(message.id));
    try {
      const result = await ctx.sb.rpc("chat_pin_message", {
        p_id: Number(message.id), p_pin: shouldPin
      });
      if (result.error) throw result.error;
      await refreshPinnedMessages();
      ctx.toast(shouldPin ? "Message épinglé." : "Message désépinglé.");
    } catch (error) {
      ctx.fail(error, "Épinglage du message");
    }
  }

  async function hideMessageForMe(message) {
    if (!message) return;
    if (!await ctx.ask({
      title: "Supprimer ce message pour vous ?",
      body: "<p>Le message sera masqué uniquement dans votre compte. Les autres participants le conserveront.</p>",
      ok: "Supprimer pour moi", cancel: "Annuler"
    })) return;
    try {
      const result = await ctx.sb.from("chat_hidden_messages").upsert({
        message_id: Number(message.id), user_id: user.id
      }, { onConflict: "message_id,user_id" });
      if (result.error) throw result.error;
      const id = String(message.id);
      hiddenMessageIds.add(id);
      checkedHiddenMessageIds.add(id);
      replyPreviewMap.set(id, { id, hidden: true });
      if (replyTarget && String(replyTarget.id) === id) clearReplyTarget();
      messages = messages.filter((item) => String(item.id) !== id);
      const article = box.querySelector('article.vchat2-message[data-message-id="' + id + '"]');
      if (article) article.remove();
      box.querySelectorAll('[data-vchat2-reply-jump="' + id + '"]').forEach((node) => {
        node.innerHTML = '<strong>Message masqué</strong><span>Ce message est masqué pour vous.</span>';
        node.removeAttribute("data-vchat2-reply-jump");
      });
      closeMessageMenu();
      ctx.toast("Message masqué dans votre compte.");
    } catch (error) {
      ctx.fail(error, "Suppression pour vous");
    }
  }

  async function copyMessage(message) {
    if (!message) return;
    const text = String(message.body || "").trim() ||
      (message.kind === "image" ? "Photo" : message.kind === "video" ? "Vidéo" :
        message.kind === "voice" ? "Message vocal" : "");
    if (!text) {
      ctx.toast("Ce message ne contient aucun texte à copier.");
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const temporary = document.createElement("textarea");
        temporary.value = text;
        temporary.setAttribute("readonly", "");
        temporary.style.position = "fixed";
        temporary.style.opacity = "0";
        document.body.appendChild(temporary);
        temporary.select();
        document.execCommand("copy");
        temporary.remove();
      }
      ctx.toast("Message copié.");
    } catch (error) {
      ctx.fail(error, "Copie du message");
    }
    closeMessageMenu();
  }

  async function forwardMessage(message, destinationThreadId) {
    if (!message || message.deleted_at || !destinationThreadId || destinationThreadId === threadId) return;
    let uploadedPath = null;
    const bucket = message.attachment_bucket || "chat-media";
    try {
      let attachmentMime = message.attachment_mime || null;
      let attachmentSize = message.attachment_size_bytes || null;
      if (message.attachment_path) {
        const downloaded = await ctx.sb.storage.from(bucket).download(message.attachment_path);
        if (downloaded.error || !downloaded.data) throw downloaded.error || new Error("Pièce jointe introuvable.");
        const blob = downloaded.data;
        if (blob.size > MAX_ATTACHMENT_BYTES) throw new Error("Cette pièce jointe dépasse la limite de 15 Mo.");
        attachmentMime = (attachmentMime || blob.type || "").split(";")[0].trim();
        const extension = extensionFor(attachmentMime, message.kind);
        uploadedPath = user.id + "/" + destinationThreadId + "/" + uuid() + "." + extension;
        const upload = await ctx.sb.storage.from(bucket).upload(uploadedPath, blob, {
          cacheControl: "3600", contentType: attachmentMime, upsert: false
        });
        if (upload.error) throw upload.error;
        attachmentSize = blob.size;
      }
      const row = {
        thread_id: destinationThreadId, sender_id: user.id,
        kind: message.kind || "text", body: String(message.body || ""),
        forwarded: true,
        attachment_bucket: message.attachment_path ? bucket : null,
        attachment_path: uploadedPath,
        attachment_mime: message.attachment_path ? attachmentMime : null,
        attachment_size_bytes: message.attachment_path ? attachmentSize : null,
        duration_ms: message.duration_ms || null,
        client_msg_id: uuid()
      };
      const inserted = await ctx.sb.from("chat_messages").insert(row).select("id").single();
      if (inserted.error) throw inserted.error;
      if (forwardOverlayNode) forwardOverlayNode.hidden = true;
      activeForwardMessage = null;
      ctx.toast("Message transféré.");
    } catch (error) {
      if (uploadedPath) {
        try { await ctx.sb.storage.from(bucket).remove([uploadedPath]); } catch (_) {}
      }
      ctx.fail(error, "Transfert du message");
    }
  }

  async function openForwardDialog(message) {
    if (!message || message.deleted_at || !forwardOverlayNode || !forwardThreadsNode) return;
    activeForwardMessage = message;
    forwardOverlayNode.hidden = false;
    forwardThreadsNode.innerHTML = '<div class="spin"></div>';
    try {
      const result = await ctx.sb.rpc("chat_inbox");
      if (result.error) throw result.error;
      const rows = (result.data || []).filter((row) =>
        row.thread_id && row.thread_id !== threadId && row.accepted !== false
      );
      if (!rows.length) {
        forwardThreadsNode.innerHTML = '<p class="vchat2-forward-empty">Aucune autre conversation disponible pour le transfert.</p>';
        return;
      }
      forwardThreadsNode.innerHTML = rows.map((row) => {
        const label = row.title || (row.kind === "group" ? "Groupe VAlex" :
          row.kind === "shop" ? "Boutique VAlex" : "Membre VAlex");
        return '<button type="button" class="vchat2-forward-row" data-vchat2-forward-thread="' +
          escapeAttr(ctx, row.thread_id) + '"><span>' + escapeText(ctx, label) +
          '</span><small>' + escapeText(ctx, row.kind === "group" ? "Groupe" :
            row.kind === "shop" ? "Boutique" : "Conversation privée") + '</small></button>';
      }).join("");
    } catch (error) {
      forwardThreadsNode.innerHTML = '<p class="vchat2-forward-empty">Impossible de charger les conversations. Réessayez.</p>';
      ctx.fail(error, "Liste des conversations");
    }
  }

  function openMessageMenu(message, x, y) {
    if (!messageMenuNode || !message) return;
    activeMenuMessage = message;
    const deleted = Boolean(message.deleted_at);
    const pinned = pinnedMessageIds.has(String(message.id));
    const actions = [];
    if (!deleted) {
      actions.push('<button type="button" role="menuitem" data-vchat2-action="reply">Répondre</button>');
      actions.push('<button type="button" role="menuitem" data-vchat2-action="react">Réagir</button>');
    }
    if (String(message.body || "").trim() || message.attachment_path) {
      actions.push('<button type="button" role="menuitem" data-vchat2-action="copy">Copier</button>');
    }
    if (!deleted) actions.push('<button type="button" role="menuitem" data-vchat2-action="forward">Transférer</button>');
    if (!deleted) actions.push('<button type="button" role="menuitem" data-vchat2-action="pin">' +
      (pinned ? "Désépingler" : "Épingler") + '</button>');
    actions.push('<button type="button" role="menuitem" class="is-danger" data-vchat2-action="hide">Supprimer pour moi</button>');
    messageMenuNode.innerHTML = actions.join("");
    messageMenuNode.hidden = false;
    const left = Math.max(8, Math.min(Number(x) || 12, window.innerWidth - 248));
    const top = Math.max(8, Math.min(Number(y) || 12, window.innerHeight - 320));
    messageMenuNode.style.left = left + "px";
    messageMenuNode.style.top = top + "px";
  }

  function closeMessageMenu() {
    if (messageMenuNode) messageMenuNode.hidden = true;
    activeMenuMessage = null;
  }

  async function onMessageMenuClick(event) {
    const emojiButton = event.target.closest("[data-vchat2-emoji]");
    if (emojiButton && activeMenuMessage) {
      const emoji = emojiButton.dataset.vchat2Emoji;
      const message = activeMenuMessage;
      closeMessageMenu();
      await toggleMessageReaction(message, emoji);
      return;
    }
    const actionButton = event.target.closest("[data-vchat2-action]");
    if (!actionButton || !activeMenuMessage) return;
    const message = activeMenuMessage;
    const action = actionButton.dataset.vchat2Action;
    if (action === "react") {
      messageMenuNode.innerHTML = '<div class="vchat2-reaction-picker"><button type="button" data-vchat2-action="back">‹</button>' +
        ["👍","❤️","😂","😮","😢","🙏"].map((emoji) =>
          '<button type="button" data-vchat2-emoji="' + escapeAttr(ctx, emoji) + '" aria-label="Réagir ' +
          escapeAttr(ctx, emoji) + '">' + escapeText(ctx, emoji) + '</button>'
        ).join("") + '</div>';
      return;
    }
    if (action === "back") {
      openMessageMenu(message, 12, 12);
      return;
    }
    if (action === "reply") {
      setReplyTarget(message);
      return;
    }
    if (action === "copy") {
      await copyMessage(message);
      return;
    }
    if (action === "forward") {
      closeMessageMenu();
      await openForwardDialog(message);
      return;
    }
    if (action === "pin") {
      closeMessageMenu();
      await toggleMessagePin(message);
      return;
    }
    if (action === "hide") await hideMessageForMe(message);
  }

  async function onForwardOverlayClick(event) {
    if (event.target === forwardOverlayNode || event.target.closest("[data-vchat2-forward-close]")) {
      forwardOverlayNode.hidden = true;
      activeForwardMessage = null;
      return;
    }
    const row = event.target.closest("[data-vchat2-forward-thread]");
    if (!row || !activeForwardMessage) return;
    row.disabled = true;
    await forwardMessage(activeForwardMessage, row.dataset.vchat2ForwardThread);
  }

  function onMessageBoxClick(event) {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const quote = event.target.closest("[data-vchat2-reply-jump]");
    if (quote) {
      event.preventDefault();
      void jumpToMessage(quote.dataset.vchat2ReplyJump);
      return;
    }
    const reaction = event.target.closest("[data-vchat2-reaction]");
    if (reaction) {
      const message = messages.find((item) => String(item.id) === String(reaction.dataset.messageId));
      if (message) void toggleMessageReaction(message, reaction.dataset.emoji);
    }
  }

  function onMessagePointerDown(event) {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    if (event.target.closest("button,a,video,audio")) return;
    const article = event.target.closest(".vchat2-message");
    if (!article) return;
    const message = messages.find((item) => String(item.id) === String(article.dataset.messageId));
    if (!message) return;
    pointerGesture = { message, x: event.clientX, y: event.clientY, moved: false, longPressed: false };
    if (longPressTimer) window.clearTimeout(longPressTimer);
    const gesture = pointerGesture;
    longPressTimer = window.setTimeout(() => {
      if (pointerGesture !== gesture || gesture.moved) return;
      gesture.longPressed = true;
      suppressClickUntil = Date.now() + 700;
      openMessageMenu(message, gesture.x, gesture.y);
    }, 550);
  }

  function onMessagePointerMove(event) {
    if (!pointerGesture) return;
    const dx = event.clientX - pointerGesture.x;
    const dy = event.clientY - pointerGesture.y;
    if (!pointerGesture.moved && Math.hypot(dx, dy) > 12) {
      pointerGesture.moved = true;
      if (longPressTimer) window.clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function onMessagePointerUp(event) {
    if (!pointerGesture) return;
    const gesture = pointerGesture;
    if (longPressTimer) window.clearTimeout(longPressTimer);
    longPressTimer = null;
    pointerGesture = null;
    if (gesture.longPressed) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (dx >= 64 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      suppressClickUntil = Date.now() + 350;
      setReplyTarget(gesture.message);
    }
  }

  function onMessagePointerCancel() {
    if (longPressTimer) window.clearTimeout(longPressTimer);
    longPressTimer = null;
    pointerGesture = null;
  }

  function onMessageContextMenu(event) {
    const article = event.target.closest(".vchat2-message");
    if (!article) return;
    event.preventDefault();
    const message = messages.find((item) => String(item.id) === String(article.dataset.messageId));
    if (message) openMessageMenu(message, event.clientX, event.clientY);
  }

  function onDocumentPointerDown(event) {
    if (messageMenuNode && !messageMenuNode.hidden && !messageMenuNode.contains(event.target)) {
      closeMessageMenu();
    }
  }

  function onMessageMenuKeydown(event) {
    if (event.key !== "Escape") return;
    closeMessageMenu();
    if (forwardOverlayNode && !forwardOverlayNode.hidden) {
      forwardOverlayNode.hidden = true;
      activeForwardMessage = null;
    }
  }

  async function attachmentMarkup(message) {
    if (!message.attachment_path) return "";
    try {
      let url = await localMediaUrl(message.id);
      if (!url) {
        const bucket = message.attachment_bucket || "chat-media";
        const { data, error } = await ctx.sb.storage.from(bucket).createSignedUrl(message.attachment_path, 600);
        if (error || !data || !data.signedUrl) return '<small class="vchat2-attachment-missing">Pièce jointe indisponible</small>';
        url = data.signedUrl;
      }
      const safeUrl = escapeAttr(ctx, url);
      if (message.kind === "image") {
        return '<a class="vchat2-image-open" href="' + safeUrl + '" target="_blank" rel="noopener"><img src="' + safeUrl + '" alt="Photo jointe" loading="lazy"></a>';
      }
      if (message.kind === "video") {
        return '<video class="vchat2-video" controls playsinline preload="metadata" src="' + safeUrl + '"></video>';
      }
      if (message.kind === "voice") {
        return '<audio class="vchat2-audio" controls preload="metadata" src="' + safeUrl + '"></audio>';
      }
      return '<a class="vchat2-download" href="' + safeUrl + '" target="_blank" rel="noopener">Télécharger la pièce jointe</a>';
    } catch (_) {
      return '<small class="vchat2-attachment-missing">Pièce jointe indisponible</small>';
    }
  }

  async function messageMarkup(message) {
    const mine = message.sender_id === user.id;
    const body = message.deleted_at ? "Message supprimé" : String(message.body || "");
    const attachment = message.deleted_at ? "" : await attachmentMarkup(message);
    const content = escapeText(ctx, body).replace(/\n/g, "<br>");
    const date = formatClock(message.created_at);
    const quote = replyQuoteMarkup(message);
    const forwarded = message.forwarded ? '<small class="vchat2-forwarded-label">Transféré</small>' : "";
    const pinMark = pinnedMessageIds.has(String(message.id)) ? '<span class="vchat2-pin-mark">Épinglé</span>' : "";
    return '<article class="vchat2-message ' + (mine ? "mine" : "theirs") + (message.pending ? " is-pending" : "") + '" data-message-id="' + escapeAttr(ctx, message.id) + '" data-pending-message="' + (message.pending ? "true" : "false") + '">' +
      (message.is_auto ? '<small class="vchat2-auto-label">Réponse automatique</small>' : '') +
      forwarded +
      '<div class="vchat2-bubble">' + quote + (content ? '<div class="vchat2-body">' + content + '</div>' : '') + attachment + '</div>' +
      '<div class="vchat2-reactions" data-vchat2-reactions="' + escapeAttr(ctx, message.id) + '"></div>' +
      '<footer><time>' + escapeText(ctx, date) + '</time>' + pinMark +
      (mine ? (message.pending
        ? '<span class="vchat2-pending-status" aria-label="En cours d’envoi">En cours d’envoi…</span>'
        : '<span class="vchat2-status sent" data-vchat2-status="' + escapeAttr(ctx, message.id) + '" aria-label="Envoyé">✓</span>') : '') +
      '</footer></article>';
  }

  async function appendMessages(rows, prepend = false) {
    if (!Array.isArray(rows) || !rows.length) return;
    await loadHiddenMessageIds(rows.map((message) => message.id));
    const visibleRows = rows.filter((message) => !hiddenMessageIds.has(String(message.id)));
    const known = new Set(messages.map((message) => String(message.id)));
    const fresh = visibleRows.filter((message) => !known.has(String(message.id)));
    if (!fresh.length) return;

    await persistRowsLocally(fresh);
    const senderCopies = fresh
      .filter((message) => message.sender_id === user.id && localSavedMessageIds.has(String(message.id)))
      .map((message) => Number(message.id));
    if (senderCopies.length) await confirmLocallySavedMessages(senderCopies);
    await ensureReplyPreviews(fresh);
    const html = [];
    for (const message of fresh) html.push(await messageMarkup(message));
    if (!prepend && messages.length === 0) box.innerHTML = "";
    if (prepend) {
      box.insertAdjacentHTML("afterbegin", html.join(""));
      messages = fresh.concat(messages);
      firstId = Math.min(firstId || Number(fresh[0].id), ...fresh.map((message) => Number(message.id)));
    } else {
      box.insertAdjacentHTML("beforeend", html.join(""));
      messages = messages.concat(fresh);
      lastId = Math.max(lastId, ...fresh.map((message) => Number(message.id)));
    }
    applyReceiptMarks();
    applyMessageDecorations();
    await refreshReactions();
    if (!prepend) box.scrollTop = box.scrollHeight;
    await markVisibleMessages();
    void refreshFirstContactState().catch((error) => console.warn("[VAlex chat v2] état du premier contact", error));
  }

  async function markVisibleMessages() {
    if (!messages.length || document.visibilityState === "hidden" ||
        !localReadConfirmationAvailable || !box || !box.isConnected) return;
    const bounds = box.getBoundingClientRect();
    const ids = Array.from(box.querySelectorAll(".vchat2-message"))
      .filter((article) => {
        const rect = article.getBoundingClientRect();
        return rect.bottom > bounds.top && rect.top < bounds.bottom &&
          rect.right > bounds.left && rect.left < bounds.right;
      })
      .map((article) => Number(article.dataset.messageId))
      .filter((id) => Number.isSafeInteger(id) && localSavedMessageIds.has(String(id)));
    await confirmLocallySavedMessages(ids);
  }

  function onMessageListScroll() {
    if (visibleReadTimer) window.clearTimeout(visibleReadTimer);
    visibleReadTimer = window.setTimeout(() => {
      visibleReadTimer = null;
      void markVisibleMessages();
    }, 140);
  }

  async function loadInitial() {
    const attempt = ++initialLoadAttempt;
    if (initialLoadController) initialLoadController.abort();
    const controller = new AbortController();
    initialLoadController = controller;
    let timeoutId = 0;

    const deadline = new Promise((_, reject) => {
      timeoutId = window.setTimeout(() => {
        controller.abort();
        reject(new Error("Le chargement des messages a dépassé 12 secondes."));
      }, 12000);
    });

    const readMessages = async () => {
      await refreshPinnedMessages();
      const messageQuery = ctx.sb.from("chat_messages").select("*")
        .eq("thread_id", threadId).order("id", { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);
      const result = await withAbortSignal(messageQuery, controller.signal);
      if (result.error) throw result.error;
      if (attempt !== initialLoadAttempt || stopped || !box.isConnected) return;

      const serverRows = (result.data || []).slice().reverse();
      const localRows = await loadCachedMessages(null, MESSAGE_PAGE_SIZE);
      const mergedRows = new Map();
      localRows.concat(serverRows).forEach((row) => mergedRows.set(String(row.id), row));
      const rawRows = Array.from(mergedRows.values())
        .sort((a, b) => Number(a.id) - Number(b.id))
        .slice(-MESSAGE_PAGE_SIZE);
      box.innerHTML = "";
      messages = [];
      lastId = 0;
      firstId = 0;
      if (!rawRows.length) {
        box.innerHTML = '<div class="vchat2-no-messages"><strong>Commencez la conversation</strong><span>Votre message est privé et visible uniquement par les participants autorisés.</span></div>';
      } else {
        await appendMessages(rawRows);
        firstId = Number(rawRows[0].id);
        lastId = Number(rawRows[rawRows.length - 1].id);
        document.getElementById("vchat2OlderRow").hidden = rawRows.length < MESSAGE_PAGE_SIZE;
        if (!messages.length) {
          box.innerHTML = '<div class="vchat2-no-messages"><strong>Aucun message visible</strong><span>Les messages que vous avez masqués ne sont pas affichés ici.</span></div>';
        } else {
          void markVisibleMessages();
        }
      }
      void refreshFirstContactState().catch((error) => console.warn("[VAlex chat v2] état du premier contact", error));
      void refreshReceipts().catch((error) => console.warn("[VAlex chat v2] accusés", error));
    };

    try {
      await Promise.race([readMessages(), deadline]);
    } catch (error) {
      if (attempt !== initialLoadAttempt || stopped || !box.isConnected) return;
      box.innerHTML = '<div class="vchat2-load-error" role="alert"><strong>Impossible de charger les messages.</strong><span>Vérifiez votre connexion ou réessayez.</span><button type="button" data-vchat2-retry>Réessayer</button></div>';
      const retry = box.querySelector("[data-vchat2-retry]");
      if (retry) retry.addEventListener("click", () => loadInitial());
      ctx.fail(error, "Chargement des messages");
    } finally {
      window.clearTimeout(timeoutId);
      if (initialLoadController === controller) initialLoadController = null;
    }
  }

  async function loadNewMessages() {
    if (loading || stopped || !box.isConnected) return;
    loading = true;
    try {
      const result = await ctx.sb.from("chat_messages").select("*")
        .eq("thread_id", threadId).gt("id", lastId).order("id", { ascending: true }).limit(100);
      if (result.error) throw result.error;
      if (result.data && result.data.length) {
        const rawRows = result.data;
        await appendMessages(rawRows);
        lastId = Math.max(lastId, ...rawRows.map((message) => Number(message.id)));
        if (messages.length) await markVisibleMessages();
      } else {
        await refreshReceipts();
      }
    } catch (error) {
      console.warn("[VAlex chat v2] synchronisation", error);
    } finally {
      loading = false;
    }
  }

  async function loadOlderMessages() {
    if (!firstId || loading) return;
    const button = document.getElementById("vchat2LoadOlder");
    button.disabled = true;
    const oldHeight = box.scrollHeight;
    try {
      const result = await ctx.sb.from("chat_messages").select("*")
        .eq("thread_id", threadId).lt("id", firstId).order("id", { ascending: false }).limit(MESSAGE_PAGE_SIZE);
      if (result.error) throw result.error;
      const serverRows = (result.data || []).slice().reverse();
      const localRows = await loadCachedMessages(firstId, MESSAGE_PAGE_SIZE);
      const mergedRows = new Map();
      localRows.concat(serverRows).forEach((row) => mergedRows.set(String(row.id), row));
      const rawRows = Array.from(mergedRows.values())
        .sort((a, b) => Number(a.id) - Number(b.id))
        .slice(-MESSAGE_PAGE_SIZE);
      await appendMessages(rawRows, true);
      if (rawRows.length) firstId = Math.min(firstId || Number(rawRows[0].id), Number(rawRows[0].id));
      box.scrollTop = box.scrollHeight - oldHeight;
      document.getElementById("vchat2OlderRow").hidden = rawRows.length < MESSAGE_PAGE_SIZE;
      await markVisibleMessages();
    } catch (error) {
      ctx.fail(error, "Historique des messages");
    } finally {
      button.disabled = false;
    }
  }

  function stop() {
    if (stopped) return;
    saveDraftOnExit();
    stopped = true;
    clearInterval(pollTimer);
    if (channel && ctx.sb.removeChannel) ctx.sb.removeChannel(channel);
    clearInterval(presenceTimer);
    clearInterval(statusTimer);
    if (mediaRecorder && mediaRecorder.state === "recording") mediaRecorder.stop();
    if (recordingStream) recordingStream.getTracks().forEach((track) => track.stop());
    document.body.classList.remove("inchat");
    if (longPressTimer) window.clearTimeout(longPressTimer);
    longPressTimer = null;
    if (visibleReadTimer) window.clearTimeout(visibleReadTimer);
    visibleReadTimer = null;
    if (box) box.removeEventListener("scroll", onMessageListScroll);
    localMediaUrls.forEach((url) => URL.revokeObjectURL(url));
    localMediaUrls.clear();
    closeMessageMenu();
    if (forwardOverlayNode) forwardOverlayNode.hidden = true;
    window.removeEventListener("hashchange", stop);
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("pointerdown", onDocumentPointerDown);
    document.removeEventListener("keydown", onMessageMenuKeydown);
  }
  function onVisibility() {
    if (document.visibilityState === "visible") {
      touchPresence();
      loadNewMessages();
      refreshOtherPresence();
    }
  }

  const touchPresence = () => {
    if (!document.hidden) fireAndForget(() => ctx.sb.rpc("chat_touch_presence"), "mise à jour de présence");
  };
  touchPresence();
  presenceTimer = setInterval(touchPresence, 60000);
  statusTimer = setInterval(refreshOtherPresence, 30000);
  await loadInitial();
  void refreshOtherPresence().catch((error) => console.warn("[VAlex chat v2] présence", error));
  try {
    channel = ctx.sb.channel("valex-chat-v2-thread-" + threadId)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "chat_messages", filter: "thread_id=eq." + threadId
      }, () => loadNewMessages())
      .subscribe();
  } catch (_) {}
  pollTimer = setInterval(() => {
    if (document.visibilityState === "visible") loadNewMessages();
  }, 10000);
  window.addEventListener("hashchange", stop);
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("pointerdown", onDocumentPointerDown);
  document.addEventListener("keydown", onMessageMenuKeydown);
  box.addEventListener("click", onMessageBoxClick);
  box.addEventListener("scroll", onMessageListScroll, { passive: true });
  box.addEventListener("pointerdown", onMessagePointerDown);
  box.addEventListener("pointermove", onMessagePointerMove);
  box.addEventListener("pointerup", onMessagePointerUp);
  box.addEventListener("pointercancel", onMessagePointerCancel);
  box.addEventListener("contextmenu", onMessageContextMenu);
  if (messageMenuNode) messageMenuNode.addEventListener("click", onMessageMenuClick);
  if (forwardOverlayNode) forwardOverlayNode.addEventListener("click", onForwardOverlayClick);
  if (replyCancelButton) replyCancelButton.addEventListener("click", clearReplyTarget);

  const olderButton = document.getElementById("vchat2LoadOlder");
  olderButton && olderButton.addEventListener("click", loadOlderMessages);
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = Math.min(112, input.scrollHeight) + "px";
  });
  const legacyDraftKey = "valex_draft_" + threadId;
  const saveDraftOnExit = () => {
    const value = String(input.value || "");
    if (value.trim()) {
      try { sessionStorage.setItem(legacyDraftKey, value.slice(0, 4000)); } catch (_) {}
    }
  };
  window.addEventListener("pagehide", saveDraftOnExit);
  const legacyDraft = sessionStorage.getItem(legacyDraftKey);
  if (legacyDraft) {
    input.value = legacyDraft;
    sessionStorage.removeItem(legacyDraftKey);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // Un lien vidéo partagé depuis le fil est préparé dans le compositeur sécurisé.
  try {
    const pendingVideoShare = JSON.parse(sessionStorage.getItem("valex_video_share_draft_v1") || "null");
    if (pendingVideoShare && pendingVideoShare.threadId === threadId && typeof pendingVideoShare.body === "string") {
      const currentDraft = String(input.value || "").trim();
      input.value = currentDraft ? currentDraft + "\n" + pendingVideoShare.body : pendingVideoShare.body;
      sessionStorage.removeItem("valex_video_share_draft_v1");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
      fileNote.textContent = "Lien vidéo ajouté. Vérifiez votre message puis appuyez sur Envoyer.";
    }
  } catch (error) {
    console.warn("[VAlex chat v2] restauration du lien vidéo partagé", error);
  }
  input.addEventListener("focus", () => setTimeout(() => { box.scrollTop = box.scrollHeight; }, 100));
  document.getElementById("vchat2Attach").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    recordedFile = null;
    if (!file) { fileNote.textContent = ""; return; }
    const kind = messageKind(file);
    if (!kind || file.size > MAX_ATTACHMENT_BYTES) {
      fileInput.value = "";
      fileNote.textContent = "Choisissez une photo, une vidéo MP4/WebM ou un audio accepté (15 Mo maximum).";
      return;
    }
    fileNote.textContent = (kind === "image" ? "Photo prête : " : kind === "video" ? "Vidéo prête : " : "Audio prêt : ") +
      file.name + " · " + Math.ceil(file.size / 1024) + " Ko";
  });

  document.getElementById("vchat2Record").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      fileNote.textContent = "L'enregistrement vocal n'est pas pris en charge par ce navigateur.";
      return;
    }
    try {
      recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      mediaRecorder = preferred ? new MediaRecorder(recordingStream, { mimeType: preferred }) : new MediaRecorder(recordingStream);
      audioChunks = [];
      mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) audioChunks.push(e.data); };
      mediaRecorder.onstop = () => {
        if (recordingStream) recordingStream.getTracks().forEach((track) => track.stop());
        const mime = mediaRecorder.mimeType || "audio/webm";
        const blob = new Blob(audioChunks, { type: mime });
        recordedFile = new File([blob], "message-vocal." + extensionFor(mime.split(";")[0], "voice"), { type: mime.split(";")[0] });
        fileInput.value = "";
        fileNote.textContent = blob.size > MAX_ATTACHMENT_BYTES ? "Audio trop volumineux (15 Mo maximum)." : "Message vocal prêt. Appuyez sur envoyer.";
        button.innerHTML = ctx.ico("sound", 2);
        button.setAttribute("aria-label", "Enregistrer un message vocal");
        mediaRecorder = null;
        recordingStream = null;
        audioChunks = [];
      };
      mediaRecorder.start();
      button.textContent = "■";
      button.setAttribute("aria-label", "Arrêter l'enregistrement");
      fileNote.textContent = "Enregistrement en cours… Appuyez sur ■ pour terminer.";
    } catch (error) {
      fileNote.textContent = "Microphone indisponible. Autorisez son accès puis réessayez.";
      console.warn("[VAlex chat v2] microphone", error);
      if (recordingStream) recordingStream.getTracks().forEach((track) => track.stop());
      recordingStream = null;
    }
  });

  if (blockButton && other) {
    blockButton.addEventListener("click", async () => {
      if (!await ctx.ask({
        title: "Bloquer ce contact",
        body: "<p>Cette personne ne pourra plus vous envoyer de messages. Les autres interactions sur VAlex ne sont pas automatiquement bloquées.</p>",
        ok: "Bloquer",
        cancel: "Annuler"
      })) return;
      blockButton.disabled = true;
      try {
        const { error } = await ctx.sb.from("chat_blocks").upsert({
          blocker_id: user.id,
          blocked_id: other.user_id
        }, { onConflict: "blocker_id,blocked_id" });
        if (error) throw error;
        blocked = true;
        blockCheckFailed = false;
        updateComposerState();
        ctx.toast("Contact bloqué.");
      } catch (error) {
        blockButton.disabled = false;
        ctx.fail(error, "Bloquer ce contact");
      }
    });
  }

  const pendingKey = "valex_chat_v2_pending_" + threadId;
  const getClientMessageId = (text, file) => {
    const fingerprint = [text, file && file.name || "", file && file.size || 0, file && file.lastModified || 0].join("|");
    try {
      const saved = JSON.parse(sessionStorage.getItem(pendingKey) || "null");
      if (saved && saved.fingerprint === fingerprint && saved.id) return saved.id;
      const next = { id: uuid(), fingerprint };
      sessionStorage.setItem(pendingKey, JSON.stringify(next));
      return next.id;
    } catch (_) {
      return uuid();
    }
  };

  async function sendMessage() {
    if (sendingMessage) return;
    const text = String(input.value || "").trim();
    const file = (fileInput.files && fileInput.files[0]) || recordedFile;
    if (!text && !file) return;
    if (blocked || waitingForReply) return;
    if (!deviceId || !deviceRegistrationAvailable) {
      fileNote.textContent = "Cet appareil ne peut pas être enregistré pour conserver les messages localement. Réouvrez la conversation ou vérifiez le stockage de ce navigateur.";
      return;
    }
    if (text.length > 4000) { fileNote.textContent = "Le message dépasse 4 000 caractères."; return; }
    const kind = file ? messageKind(file) : "text";
    if (file && (!kind || file.size > MAX_ATTACHMENT_BYTES)) {
      fileNote.textContent = "Pièce jointe non prise en charge ou trop volumineuse.";
      return;
    }

    const fingerprint = [text, file && file.name || "", file && file.size || 0, file && file.lastModified || 0].join("|");
    const optimisticId = "pending-" + uuid();
    const optimistic = {
      id: optimisticId,
      thread_id: threadId,
      sender_id: user.id,
      kind,
      body: text,
      created_at: new Date().toISOString(),
      pending: true,
    };
    const optimisticHtml = await messageMarkup(optimistic);
    box.insertAdjacentHTML("beforeend", optimisticHtml);
    const optimisticNode = Array.from(box.querySelectorAll(".vchat2-message.is-pending"))
      .find((node) => node.dataset.messageId === optimisticId) || null;
    if (optimisticNode && file) {
      const pendingAttachment = document.createElement("small");
      pendingAttachment.className = "vchat2-pending-attachment";
      pendingAttachment.textContent = kind === "image" ? "Photo jointe · envoi en cours" :
        kind === "video" ? "Vidéo jointe · envoi en cours" : "Message vocal · envoi en cours";
      const bubble = optimisticNode.querySelector(".vchat2-bubble");
      if (bubble) bubble.appendChild(pendingAttachment);
    }
    box.scrollTop = box.scrollHeight;
    sendingMessage = true;
    updateComposerState();
    input.disabled = true;
    fileInput.disabled = true;
    document.getElementById("vchat2Attach").disabled = true;
    document.getElementById("vchat2Record").disabled = true;
    fileNote.textContent = "Votre message apparaît dans la conversation pendant sa vérification.";

    let clientMessageId = null;
    let uploadedPath = null;
    let committed = false;
    try {
      const auth = ctx.sb && ctx.sb.auth;
      if (auth && typeof auth.getSession === "function") {
        const sessionResult = await auth.getSession();
        if (sessionResult.error || !sessionResult.data?.session?.user) {
          const authError = new Error("Votre session VAlex a expiré. Connectez-vous pour envoyer ce message. Votre texte reste dans le champ ; joignez de nouveau le fichier après connexion.");
          authError.code = "VALEX_AUTH_REQUIRED";
          throw authError;
        }
      }

      if (await supportsClientMessageId()) clientMessageId = getClientMessageId(text, file);

      let uploadFile = file;
      let attachmentMime = null;
      if (file) {
        if (kind === "image" && ctx.shrink) {
          try { uploadFile = await ctx.shrink(file, 1600); } catch (_) { uploadFile = file; }
        }
        if (!uploadFile || uploadFile.size > MAX_ATTACHMENT_BYTES) throw new Error("La pièce jointe dépasse 15 Mo.");
        attachmentMime = mimeFor(uploadFile, kind) || mimeFor(file, kind);
        const extension = extensionFor(attachmentMime, kind);
        uploadedPath = user.id + "/" + threadId + "/" + uuid() + "." + extension;
        const { error: uploadError } = await ctx.sb.storage.from("chat-media").upload(uploadedPath, uploadFile, {
          cacheControl: "3600",
          contentType: attachmentMime,
          upsert: false
        });
        if (uploadError) throw uploadError;
      }

      const row = {
        thread_id: threadId,
        sender_id: user.id,
        sender_device_id: deviceId,
        kind,
        body: text,
        attachment_bucket: file ? "chat-media" : null,
        attachment_path: uploadedPath,
        attachment_mime: attachmentMime,
        attachment_size_bytes: file ? uploadFile.size : null
      };
      if (replyTarget && !hiddenMessageIds.has(String(replyTarget.id))) row.reply_to = Number(replyTarget.id);
      if (clientMessageId) row.client_msg_id = clientMessageId;
      const inserted = await ctx.sb.from("chat_messages").insert(row).select("*").single();
      let committedMessage = inserted.data || null;
      if (inserted.error) {
        if (!clientMessageId) throw inserted.error;
        // A timeout may happen after the database has committed. Resolve the
        // same client_msg_id before asking the user to send anything again.
        const duplicate = await ctx.sb.from("chat_messages").select("*")
          .eq("thread_id", threadId).eq("sender_id", user.id).eq("client_msg_id", clientMessageId).maybeSingle();
        if (duplicate.error || !duplicate.data) throw inserted.error;
        committedMessage = duplicate.data;
        if (uploadedPath && duplicate.data.attachment_path !== uploadedPath) {
          fireAndForget(() => ctx.sb.storage.from("chat-media").remove([uploadedPath]), "nettoyage de pièce jointe en double");
          uploadedPath = null;
        }
      }

      if (committedMessage) {
        const senderSavedIds = await persistRowsLocally([committedMessage]);
        if (senderSavedIds.length) await confirmLocallySavedMessages(senderSavedIds);
      }
      committed = true;
      if (clientMessageId) sessionStorage.removeItem(pendingKey);
      if (optimisticNode && optimisticNode.isConnected) optimisticNode.remove();
      input.value = "";
      input.style.height = "auto";
      fileInput.value = "";
      recordedFile = null;
      fileNote.textContent = "";
      clearReplyTarget();
      await loadNewMessages();
    } catch (error) {
      if (optimisticNode && optimisticNode.isConnected) optimisticNode.remove();
      const rejected = isDefiniteMessageRejection(error);
      if (uploadedPath && rejected) {
        try {
          const cleanup = await ctx.sb.storage.from("chat-media").remove([uploadedPath]);
          if (cleanup.error) console.warn("[VAlex chat v2] pièce jointe refusée non nettoyée", cleanup.error);
          uploadedPath = null;
        } catch (cleanupError) {
          console.warn("[VAlex chat v2] pièce jointe refusée non nettoyée", cleanupError);
        }
      }
      if (isChatAuthError(error)) {
        if (loginNote) loginNote.hidden = false;
        fileNote.textContent = "Connectez-vous pour envoyer ce message. Votre texte reste dans le champ ; joignez de nouveau le fichier après connexion.";
      } else if (rejected) {
        fileNote.textContent = "Message non envoyé : " + friendlyMessageRejection(error) + " Votre texte et votre pièce jointe sont conservés. Modifiez-les puis réessayez.";
      } else {
        fileNote.textContent = "Envoi non confirmé. Votre message reste dans la zone d’écriture. Vérifiez la conversation avant de le renvoyer.";
      }
      if (isChatAuthError(error)) {
        console.info("[VAlex chat v2] authentification nécessaire avant l’envoi.");
      } else {
        ctx.fail(error, "Envoi du message");
      }
    } finally {
      sendingMessage = false;
      const locked = blocked || waitingForReply;
      input.disabled = locked;
      fileInput.disabled = false;
      sendButton.disabled = locked;
      document.getElementById("vchat2Attach").disabled = locked;
      document.getElementById("vchat2Record").disabled = locked;
      updateComposerState();
      if (committed && fingerprint) applyReceiptMarks();
    }
  }

  sendButton.addEventListener("click", sendMessage);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  });

  updateComposerState();
  await refreshReceipts();
}
