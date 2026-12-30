/* VAlex Video Experience: familiar player, local drafts, personal video library. */
(() => {
  "use strict";
  const APP = window.VAlexVideoApp;
  if (!APP) throw new Error("VAlex main application bridge is unavailable");
  const V = APP.V;
  const S = APP.getState();
  const getSupabase = () => APP.getSupabase();
  const go = (...args) => APP.go(...args);
  const toast = (...args) => APP.toast(...args);
  const ask = (...args) => APP.ask(...args);
  const publishVideo = (...args) => APP.publishVideo(...args);

  const IDB_NAME = "valex-video-drafts-v1";
  const IDB_STORE = "files";
  const TAB_KEY = "valex-video-library-tab";
  const VIDEO_LIBRARY_LOAD_TIMEOUT_MS = 12000;
  const VIDEO_MANUAL_RETRY_TIMEOUT_MS = 135000;
  const videoManualRetryInFlight = new Set();
  function withLibraryDeadline(promise) {
    let timeoutId = null;
    const timeout = new Promise((_, reject) => { timeoutId = window.setTimeout(() => { const error = new Error("La bibliothèque vidéo met trop de temps à répondre."); error.code = "library_timeout"; reject(error); }, VIDEO_LIBRARY_LOAD_TIMEOUT_MS); });
    return Promise.race([Promise.resolve(promise), timeout]).finally(() => { if (timeoutId !== null) window.clearTimeout(timeoutId); });
  }
  function videoMimeForFile(file) {
    const types = { "video/mp4": "video/mp4", "video/webm": "video/webm", "video/quicktime": "video/quicktime" };
    const exts = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" };
    const type = String(file && file.type || "").toLowerCase().split(";")[0].trim();
    const ext = String(file && file.name || "").toLowerCase().split(".").pop();
    return types[type] || exts[ext] || "";
  }
  async function retryVideoPost(postId, draftOverride) {
    const id = String(postId || ""), state = APP.getState(), ownerId = state && state.user && state.user.id;
    if (!ownerId) throw new Error("Connectez-vous pour reprendre cette vidéo.");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Référence de vidéo invalide.");
    if (videoManualRetryInFlight.has(id)) return { code: "retry_in_progress" };
    videoManualRetryInFlight.add(id);
    try {
      const { data: post, error: postError } = await getSupabase().from("video_posts").select("id,user_id,moderation_status,moderation_categories").eq("id", id).eq("user_id", ownerId).maybeSingle();
      if (postError) throw postError;
      if (!post) throw new Error("Cette vidéo n’est pas accessible dans votre compte.");
      const technicalReview = post.moderation_status === "quarantined" && Array.isArray(post.moderation_categories) && post.moderation_categories.includes("technical_review");
      if (post.moderation_status !== "pending" && !technicalReview) return { code: "post_not_retryable", status: post.moderation_status };
      if (typeof window.VAlexVideoUploadStatus !== "function") throw new Error("La vérification du stockage vidéo n’est pas disponible. Rechargez la page.");
      let uploadState = await window.VAlexVideoUploadStatus(id);
      if (!uploadState.uploaded) {
        let draft = draftOverride || null;
        if (!draft && window.VAlexVideoDraftStore && typeof window.VAlexVideoDraftStore.get === "function") { try { draft = await window.VAlexVideoDraftStore.get(id); } catch (draftError) { console.warn("[VAlex] lecture de la copie locale de reprise", draftError); } }
        const validDraft = draft && draft.userId === ownerId && String(draft.serverPostId || "") === id && draft.file && typeof draft.file.size === "number";
        if (!validDraft) return { code: "upload_missing", contentType: uploadState.contentType, reason: "Le fichier original n’est pas encore reçu par le stockage sécurisé. Choisissez-le pour reprendre le même envoi." };
        const expectedMime = String(uploadState.contentType || draft.mimeType || "").toLowerCase();
        if (!expectedMime || videoMimeForFile(draft.file) !== expectedMime) throw new Error("Le fichier conservé ne correspond pas au format attendu. Choisissez le fichier original.");
        if (draft.file.size <= 0 || draft.file.size > 30 * 1024 * 1024) throw new Error("Le fichier vidéo doit faire entre 1 octet et 30 Mo.");
        if (typeof window.VAlexVideoUploadWithProgress !== "function") throw new Error("Le module de transfert vidéo n’est pas disponible. Rechargez la page.");
        await window.VAlexVideoUploadWithProgress(draft.file, "post", id, { mimeType: expectedMime });
        uploadState = await window.VAlexVideoUploadStatus(id);
        if (!uploadState.uploaded) throw new Error("Le serveur n’a pas confirmé la réception du fichier. La copie locale est conservée.");
      }
      try { if (window.VAlexVideoDraftStore) await window.VAlexVideoDraftStore.remove(id); } catch (draftError) { console.warn("[VAlex] nettoyage de la copie vidéo déjà reçue", draftError); }
      let timer = null;
      try {
        const invocation = await Promise.race([getSupabase().functions.invoke("valex-auto-moderate", { body: { postId: id } }), new Promise((_, reject) => { timer = window.setTimeout(() => reject(new Error("Le contrôle vidéo prend plus de temps que prévu. Le fichier reste privé.")), VIDEO_MANUAL_RETRY_TIMEOUT_MS); })]);
        if (invocation.error) throw invocation.error;
        return invocation.data || { status: "quarantined", reason: "Le serveur n’a pas renvoyé le résultat du contrôle." };
      } finally { if (timer !== null) window.clearTimeout(timer); }
    } finally { videoManualRetryInFlight.delete(id); }
  }
  function attachRecoveryFilePicker(postId, expectedMime, sourceButton, tab) {
    const tile = sourceButton && sourceButton.closest(".video-library__tile");
    if (!tile || tile.querySelector("[data-vl-recovery-for]")) return;
    const choose = document.createElement("button"); choose.type = "button"; choose.className = "video-library__retry video-library__retry-file";
    choose.dataset.vlRecoveryFor = String(postId); choose.textContent = "Choisir le fichier original";
    choose.setAttribute("aria-label", "Choisir le fichier original pour reprendre cette vidéo");
    choose.addEventListener("click", () => {
      const input = document.createElement("input"); input.type = "file"; input.accept = "video/mp4,video/webm,video/quicktime,.mov"; input.hidden = true;
      input.addEventListener("change", async () => {
        const file = input.files && input.files[0]; input.remove(); if (!file) return;
        if (!expectedMime || videoMimeForFile(file) !== expectedMime) return toast("Choisissez le fichier original au même format que la publication.");
        if (file.size <= 0 || file.size > 30 * 1024 * 1024) return toast("Le fichier doit faire entre 1 octet et 30 Mo.");
        choose.disabled = true; choose.textContent = "Transfert…";
        try {
          const state = APP.getState(), userId = state && state.user && state.user.id;
          const result = await retryVideoPost(postId, { userId, serverPostId: String(postId), mimeType: expectedMime, file });
          toast(result && (result.status === "published" || result.published) ? "Votre vidéo a été approuvée et publiée." : String(result && result.reason || "Le fichier est reçu. Le contrôle vidéo continue en privé."));
          await V.feed(tab || "waiting");
        } catch (error) { console.warn("[VAlex] reprise du fichier vidéo original", error); toast(String(error && error.message || "Impossible de reprendre ce fichier pour le moment.")); choose.disabled = false; choose.textContent = "Choisir le fichier original"; }
      }, { once: true });
      input.addEventListener("cancel", () => input.remove(), { once: true });
      document.body.appendChild(input); input.click();
    });
    tile.appendChild(choose);
  }
  const SELECT = (selector, root = document) => root.querySelector(selector);
  const SELECT_ALL = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const toText = (value) => String(value == null ? "" : value);
  const escapeHtml = (value) => {
    const node = document.createElement("span");
    node.textContent = toText(value);
    return node.innerHTML;
  };
  const makeUuid = () => {
    if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
  };

  function openDraftDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Draft database unavailable"));
    });
  }
  async function runDraftTransaction(mode, operation) {
    const db = await openDraftDB();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, mode);
        let request;
        try { request = operation(tx.objectStore(IDB_STORE)); }
        catch (error) { reject(error); return; }
        tx.oncomplete = () => resolve(request && "result" in request ? request.result : true);
        tx.onerror = () => reject(tx.error || new Error("Draft storage failed"));
        tx.onabort = () => reject(tx.error || new Error("Draft storage aborted"));
      });
    } finally {
      db.close();
    }
  }
  window.VAlexVideoDraftStore = Object.freeze({
    put: (id, draft) => runDraftTransaction("readwrite", (store) => store.put(draft, id)),
    get: (id) => runDraftTransaction("readonly", (store) => store.get(id)),
    remove: (id) => runDraftTransaction("readwrite", (store) => store.delete(id)),
    list: () => runDraftTransaction("readonly", (store) => store.getAll())
  });

  const pendingViews = new Map();
  let viewTimer = null;
  let viewFlushRunning = false;
  const fallbackVisitor = (() => {
    try {
      let id = sessionStorage.getItem("valex_video_engine_visitor");
      if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
        id = makeUuid();
        sessionStorage.setItem("valex_video_engine_visitor", id);
      }
      return id;
    } catch (_) { return makeUuid(); }
  })();

  function showNewViewCount(id) {
    SELECT_ALL(".feed__item").filter((item) => item.dataset.id === id).forEach((item) => {
      const next = Number(item.dataset.viewCount || 0) + 1;
      item.dataset.viewCount = String(next);
      const label = SELECT(".feed__views-rail small", item) || SELECT(".feed__views", item);
      if (label) label.textContent = next.toLocaleString("fr-FR") + (next > 1 ? " vues" : " vue");
    });
  }
  async function fallbackViewCounts(events) {
    if (typeof getSupabase() === "undefined" || !getSupabase() || typeof getSupabase().rpc !== "function") return;
    await Promise.allSettled(events.map(async (event) => {
      const { data, error } = await getSupabase().rpc("count_content_view", {
        p_type: "video", p_id: event.id, p_visitor: event.visitor
      });
      if (!error && data === true) showNewViewCount(event.id);
    }));
  }
  async function flushViews() {
    if (viewFlushRunning || !pendingViews.size) return;
    viewFlushRunning = true;
    const events = Array.from(pendingViews.values()).slice(0, 20);
    events.forEach((event) => pendingViews.delete(event.id));
    try {
      const headers = { "content-type": "application/json" };
      try {
        const sessionResult = await getSupabase().auth.getSession();
        const token = sessionResult.data && sessionResult.data.session && sessionResult.data.session.access_token;
        if (token) headers.authorization = "Bearer " + token;
      } catch (_) {}
      const response = await fetch("/api/video/views/batch", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({ events }),
        cache: "no-store"
      });
      if (!response.ok) {
        await fallbackViewCounts(events);
      } else {
        const result = await response.json().catch(() => null);
        if (!result || result.accepted !== events.length ||
            !Array.isArray(result.counted_ids) || !Array.isArray(result.failed_ids)) {
          await fallbackViewCounts(events);
        } else {
          result.counted_ids.forEach(showNewViewCount);
          if (result.failed_ids.length) {
            const failed = new Set(result.failed_ids);
            await fallbackViewCounts(events.filter((event) => failed.has(event.id)));
          }
        }
      }
    } catch (_) {
      await fallbackViewCounts(events);
    } finally {
      viewFlushRunning = false;
      if (pendingViews.size && viewTimer === null) {
        viewTimer = setTimeout(() => { viewTimer = null; flushViews(); }, 80);
      }
    }
  }
  window.VAlexVideoViews = Object.freeze({
    record(id, visitor) {
      const postId = toText(id);
      const visitorId = /^[0-9a-f-]{36}$/i.test(toText(visitor)) ? toText(visitor) : fallbackVisitor;
      if (!/^[0-9a-f-]{36}$/i.test(postId)) return false;
      if (!pendingViews.has(postId)) pendingViews.set(postId, { id: postId, visitor: visitorId });
      if (viewTimer === null) viewTimer = setTimeout(() => { viewTimer = null; flushViews(); }, 160);
      return true;
    },
    flush: flushViews
  });

  let audioUnlocked = false;
  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    SELECT_ALL(".feed__vid").forEach((video) => {
      video.defaultMuted = false;
      video.removeAttribute("muted");
      video.muted = false;
    });
  }
  document.addEventListener("pointerdown", unlockAudio, { capture: true, once: true });
  document.addEventListener("keydown", unlockAudio, { capture: true, once: true });

  function showHeart(item) {
    const burst = document.createElement("span");
    burst.className = "feed__heart-burst";
    burst.setAttribute("aria-hidden", "true");
    burst.textContent = "♥";
    item.appendChild(burst);
    setTimeout(() => burst.remove(), 850);
  }

  function compactFollowButton(button) {
    if (!button || button.dataset.vxPlusReady === "1") return;
    const item = button.closest(".feed__item");
    const avatar = item && item.querySelector(".feed__shop .av");
    if (!avatar) return;

    button.dataset.vxPlusReady = "1";
    button.classList.add("feed__creator-plus");
    button.innerHTML = '<span class="lbl" aria-hidden="true">+</span>';

    const paintState = () => {
      const following = button.dataset.on === "1" || button.classList.contains("is-on");
      const label = button.querySelector(".lbl");
      if (label) label.textContent = following ? "Abonné" : "+";
      button.classList.toggle("feed__creator-plus--following", following);
      button.setAttribute("aria-label", following ? "Abonné. Appuyez pour vous désabonner." : "Suivre ce créateur");
      button.title = following ? "Abonné" : "Suivre";
    };

    avatar.appendChild(button);
    paintState();

    const previousHandler = button.onclick;
    if (typeof previousHandler === "function") {
      button.onclick = async function (event) {
        event.preventDefault();
        event.stopPropagation();
        await previousHandler.call(this, event);
        paintState();
      };
    }
  }

  function enhancePlayer() {
    SELECT_ALL(".feed__item").forEach((item) => {
      const video = SELECT(".feed__vid", item);
      if (video) {
        video.autoplay = true;
        video.loop = true;
        video.playsInline = true;
        video.defaultMuted = !audioUnlocked;
        video.muted = !audioUnlocked;
        if (!audioUnlocked) video.setAttribute("muted", "");
        else video.removeAttribute("muted");
        let tapTimer = null;
        let lastTapAt = 0;
        video.onclick = (event) => {
          event.preventDefault();
          const now = Date.now();
          if (now - lastTapAt <= 280) {
            if (tapTimer) clearTimeout(tapTimer);
            tapTimer = null;
            lastTapAt = 0;
            const action = SELECT("[data-post-like]", item) || SELECT("[data-fav]", item);
            if (!S.user && SELECT("[data-post-like]", item)) {
              ask({
                title: "Aimer cette vidéo",
                body: "<p>Connectez-vous pour aimer cette vidéo et retrouver vos favoris.</p>",
                ok: "Se connecter",
                cancel: "Plus tard"
              }).then((ok) => { if (ok) go("#/compte"); });
            } else if (action && !action.classList.contains("is-on")) {
              action.click();
              showHeart(item);
            } else if (action && action.classList.contains("is-on")) {
              showHeart(item);
            }
            return;
          }
          lastTapAt = now;
          if (tapTimer) clearTimeout(tapTimer);
          tapTimer = setTimeout(() => {
            tapTimer = null;
            if (!video.isConnected) return;
            if (video.paused) video.play().catch(() => {});
            else video.pause();
          }, 280);
        };
      }
      SELECT(".feed__sound", item)?.remove();

      const side = SELECT(".feed__side", item);
      const social = SELECT(".feed__social", item);
      if (side && social && social.dataset.vxSocialRail !== "1") {
        social.classList.add("feed__social-rail");
        const labels = [
          [SELECT("[data-post-like]", social), "J’aime"],
          [SELECT("[data-post-comments]", social), "Commentaires"],
          [SELECT("[data-post-save]", social), "Enregistrer"]
        ];
        labels.forEach(([button, label]) => {
          if (!button) return;
          button.setAttribute("aria-label", label);
          const iconSvg = button.querySelector("svg");
          if (iconSvg && !button.querySelector(".feed__social-icon")) {
            const icon = document.createElement("div");
            icon.className = "feed__social-icon";
            icon.appendChild(iconSvg);
            button.insertBefore(icon, button.firstChild);
          }
          const count = button.querySelector("span");
          if (button.matches("[data-post-save]")) {
            if (count) count.remove();
          } else if (count) {
            count.classList.add("feed__social-count");
          }
          const caption = document.createElement("small");
          caption.className = "feed__social-label";
          caption.textContent = label;
          button.appendChild(caption);
        });
        social.dataset.vxSocialRail = "1";
        side.prepend(social);
      }

      const views = SELECT(".feed__views", item);
      if (side && views && !views.classList.contains("feed__views-rail")) {
        const initial = Number(String(views.textContent || "").replace(/[^\d]/g, "")) || 0;
        item.dataset.viewCount = String(initial);
        views.classList.add("feed__views-rail");
        const label = document.createElement("small");
        label.textContent = initial.toLocaleString("fr-FR") + (initial > 1 ? " vues" : " vue");
        views.replaceChildren();
        const symbol = document.createElement("span");
        symbol.textContent = "◉";
        views.append(symbol, label);
        side.prepend(views);
      }
      compactFollowButton(SELECT(".feed__follow", item));
    });
  }

  const VIDEO_SHARE_DRAFT_KEY = "valex_video_share_draft_v1";
  let activeVideoSheet = null;
  let pausedForVideoSheet = [];

  function sheetEscape(value) {
    return toText(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  function sheetCount(value) {
    return new Intl.NumberFormat("fr-FR").format(Math.max(0, Number(value) || 0));
  }

  function pauseFeedForSheet() {
    pausedForVideoSheet = SELECT_ALL(".feed__vid").filter((video) => !video.paused);
    pausedForVideoSheet.forEach((video) => {
      try { video.pause(); } catch (_) {}
    });
  }

  function closeVideoSheet() {
    if (!activeVideoSheet) return;
    const root = activeVideoSheet;
    activeVideoSheet = null;
    root.remove();
    document.body.classList.remove("vx-video-sheet-open");
    const resume = pausedForVideoSheet.find((video) => video && video.isConnected);
    pausedForVideoSheet = [];
    if (resume) resume.play().catch(() => {});
  }

  function mountVideoSheet(kind, heading, bodyMarkup) {
    closeVideoSheet();
    pauseFeedForSheet();
    const root = document.createElement("div");
    root.className = "vx-video-sheet-overlay vx-video-sheet-overlay--" + kind;
    root.innerHTML =
      '<section class="vx-video-sheet" role="dialog" aria-modal="true" aria-label="' + sheetEscape(heading) + '">' +
        '<header class="vx-video-sheet__head">' +
          '<span class="vx-video-sheet__handle" aria-hidden="true"></span>' +
          '<strong>' + sheetEscape(heading) + '</strong>' +
          '<button type="button" class="vx-video-sheet__close" data-vx-sheet-close aria-label="Fermer">×</button>' +
        '</header>' + bodyMarkup +
      '</section>';
    root.addEventListener("click", (event) => {
      if (event.target === root || event.target.closest("[data-vx-sheet-close]")) {
        event.preventDefault();
        closeVideoSheet();
      }
    });
    document.body.appendChild(root);
    document.body.classList.add("vx-video-sheet-open");
    activeVideoSheet = root;
    const closeButton = root.querySelector("[data-vx-sheet-close]");
    if (closeButton) closeButton.focus({ preventScroll: true });
    return root;
  }

  function updateVideoCommentCount(button, count) {
    if (!button) return;
    const numeric = button.querySelector("span");
    if (numeric) numeric.textContent = String(Math.max(0, Number(count) || 0));
  }

  function relativeVideoDate(value) {
    const timestamp = Date.parse(value || "");
    if (!Number.isFinite(timestamp)) return "";
    const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
    if (minutes < 1) return "À l’instant";
    if (minutes < 60) return "Il y a " + minutes + " min";
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return "Il y a " + hours + " h";
    const days = Math.floor(hours / 24);
    if (days < 7) return "Il y a " + days + " j";
    return new Date(timestamp).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  }

  async function openVideoComments(postId, triggerButton) {
    const post = String(postId || "");
    if (!/^[0-9a-f-]{36}$/i.test(post)) {
      toast("Cette publication ne possède pas de référence de commentaire valide.");
      return;
    }
    const database = getSupabase();
    if (!database) {
      toast("Les commentaires sont momentanément indisponibles.");
      return;
    }

    let newestFirst = true;
    let replyTo = null;
    let sending = false;
    const root = mountVideoSheet("comments", "Commentaires", 
      '<div class="vx-video-comments-summary"><span data-vx-comment-count>Chargement des commentaires…</span>' +
        '<button type="button" data-vx-comment-sort aria-label="Modifier le tri">Les plus récents</button>' +
      '</div>' +
      '<div class="vx-video-comments-list" data-vx-comments-list><div class="vx-video-comments-loading">Chargement…</div></div>' +
      '<div class="vx-video-comment-compose">' +
        '<div class="vx-video-replying" data-vx-replying hidden><span data-vx-reply-label></span><button type="button" data-vx-reply-cancel aria-label="Annuler la réponse">×</button></div>' +
        (APP.getState() && APP.getState().user
          ? '<div class="vx-video-comment-compose__row"><div class="vx-video-comment-avatar">V</div>' +
            '<textarea data-vx-comment-input maxlength="500" rows="1" placeholder="Ajouter un commentaire…"></textarea>' +
            '<button type="button" data-vx-comment-send aria-label="Publier le commentaire">Envoyer</button></div>'
          : '<a class="vx-video-comment-login" href="#/compte">Connectez-vous pour commenter</a>') +
      '</div>');
    const list = root.querySelector("[data-vx-comments-list]");
    const countLabel = root.querySelector("[data-vx-comment-count]");
    const input = root.querySelector("[data-vx-comment-input]");
    const sendButton = root.querySelector("[data-vx-comment-send]");
    const sortButton = root.querySelector("[data-vx-comment-sort]");
    const replying = root.querySelector("[data-vx-replying]");
    const replyLabel = root.querySelector("[data-vx-reply-label]");

    const renderRows = (comments) => {
      const state = APP.getState();
      const currentUserId = state && state.user && state.user.id;
      const roots = comments.filter((comment) => !comment.parent_id);
      const children = new Map();
      comments.filter((comment) => comment.parent_id).forEach((comment) => {
        const group = children.get(comment.parent_id) || [];
        group.push(comment);
        children.set(comment.parent_id, group);
      });
      const author = (comment) => comment.user_id === currentUserId ? "Vous" : "Membre VAlex";
      const row = (comment, isReply) =>
        '<article class="vx-video-comment' + (isReply ? ' vx-video-comment--reply' : '') + '">' +
          '<div class="vx-video-comment-avatar">' + (comment.user_id === currentUserId ? "V" : "M") + '</div>' +
          '<div class="vx-video-comment__body">' +
            '<div class="vx-video-comment__meta"><strong>' + sheetEscape(author(comment)) + '</strong><time>' + sheetEscape(relativeVideoDate(comment.created_at)) + '</time></div>' +
            '<p>' + sheetEscape(comment.content).replace(/\n/g, "<br>") + '</p>' +
            (!isReply ? '<button type="button" data-vx-reply-id="' + sheetEscape(comment.id) + '">Répondre</button>' : '') +
          '</div>' +
        '</article>';
      const html = roots.map((comment) =>
        row(comment, false) +
        (children.get(comment.id) || []).map((reply) => row(reply, true)).join("")
      ).join("");
      list.innerHTML = html || '<div class="vx-video-comments-empty">Aucun commentaire pour le moment. Soyez le premier à réagir.</div>';
    };

    const load = async () => {
      if (!root.isConnected) return;
      list.innerHTML = '<div class="vx-video-comments-loading">Chargement…</div>';
      const [commentsResult, countResult] = await Promise.all([
        database.from("video_post_comments").select("id,user_id,content,created_at,parent_id")
          .eq("post_id", post).order("created_at", { ascending: !newestFirst }).limit(100),
        database.from("video_post_comments").select("id", { count: "exact", head: true }).eq("post_id", post)
      ]);
      if (!root.isConnected) return;
      if (commentsResult.error) {
        list.innerHTML = '<div class="vx-video-comments-empty">Impossible de charger les commentaires. Fermez puis réessayez.</div>';
        toast("Impossible de charger les commentaires.");
        return;
      }
      const comments = Array.isArray(commentsResult.data) ? commentsResult.data : [];
      const visibleCount = Number(triggerButton && triggerButton.querySelector("span") && triggerButton.querySelector("span").textContent);
      const totalComments = countResult && !countResult.error && Number.isFinite(Number(countResult.count))
        ? Number(countResult.count)
        : (Number.isFinite(visibleCount) ? visibleCount : comments.length);
      countLabel.textContent = sheetCount(totalComments) + (totalComments > 1 ? " commentaires" : " commentaire");
      updateVideoCommentCount(triggerButton, totalComments);
      renderRows(comments);
    };

    sortButton.addEventListener("click", () => {
      newestFirst = !newestFirst;
      sortButton.textContent = newestFirst ? "Les plus récents" : "Les plus anciens";
      void load();
    });
    root.addEventListener("click", (event) => {
      const replyButton = event.target.closest("[data-vx-reply-id]");
      if (replyButton && input) {
        replyTo = replyButton.dataset.vxReplyId;
        replyLabel.textContent = "Réponse à ce commentaire";
        replying.hidden = false;
        input.placeholder = "Écrire une réponse…";
        input.focus();
        return;
      }
      if (event.target.closest("[data-vx-reply-cancel]")) {
        replyTo = null;
        replying.hidden = true;
        if (input) input.placeholder = "Ajouter un commentaire…";
      }
    });

    const submit = async () => {
      const state = APP.getState();
      const user = state && state.user;
      const content = String(input && input.value || "").trim();
      if (!user) {
        toast("Connectez-vous pour commenter.");
        go("#/compte");
        return;
      }
      if (!content) {
        toast("Écrivez un commentaire avant de l’envoyer.");
        return;
      }
      if (content.length > 500 || sending) return;
      sending = true;
      sendButton.disabled = true;
      try {
        const payload = { post_id: post, user_id: user.id, content };
        if (replyTo) payload.parent_id = replyTo;
        const { error } = await database.from("video_post_comments").insert(payload);
        if (error) throw error;
        input.value = "";
        replyTo = null;
        replying.hidden = true;
        input.placeholder = "Ajouter un commentaire…";
        toast("Commentaire publié.");
        await load();
        input.focus();
      } catch (error) {
        console.warn("[VAlex video] publication du commentaire", error);
        toast("Impossible de publier ce commentaire. Réessayez.");
      } finally {
        sending = false;
        if (sendButton) sendButton.disabled = false;
      }
    };

    if (sendButton) sendButton.addEventListener("click", submit);
    if (input) input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void submit();
      }
    });
    void load();
  }

  async function copyVideoShareText(text) {
    const value = String(text || "");
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch (_) {}
    }
    try {
      const field = document.createElement("textarea");
      field.value = value;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      const copied = document.execCommand("copy");
      field.remove();
      return Boolean(copied);
    } catch (_) {
      return false;
    }
  }

  function shareAvatarMarkup(url, name) {
    const label = String(name || "M").trim();
    const initials = sheetEscape(label.slice(0, 1).toUpperCase() || "M");
    const safeUrl = /^https?:\/\//i.test(String(url || "")) ? String(url) : "";
    return safeUrl
      ? '<span class="vx-share-contact__avatar"><img src="' + sheetEscape(safeUrl) + '" alt="" loading="lazy"></span>'
      : '<span class="vx-share-contact__avatar">' + initials + '</span>';
  }

  async function openVideoShareSheet(videoId, kind, title, url) {
    const state = APP.getState();
    const user = state && state.user;
    const videoTitle = String(title || "Vidéo VAlex").trim();
    const shareUrl = String(url || location.href);
    const shareText = videoTitle + " sur VAlex";
    const sharePayload = shareText + " " + shareUrl;
    const bodyMarkup =
      '<div class="vx-video-share-search"><input type="search" data-vx-share-search placeholder="Rechercher une personne VAlex…" autocomplete="off"></div>' +
      '<div class="vx-video-share-section"><strong>Contacts récents</strong><div class="vx-video-share-contacts" data-vx-share-contacts><div class="vx-video-share-loading">Chargement des contacts…</div></div></div>' +
      '<div class="vx-video-share-divider"></div>' +
      '<div class="vx-video-share-actions">' +
        '<button type="button" data-vx-share-copy><span class="vx-video-share-icon">↗</span><strong>Copier le lien</strong></button>' +
        '<a href="https://wa.me/?text=' + encodeURIComponent(sharePayload) + '" target="_blank" rel="noopener noreferrer"><span class="vx-video-share-icon">W</span><strong>WhatsApp</strong></a>' +
        '<a href="https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(shareUrl) + '" target="_blank" rel="noopener noreferrer"><span class="vx-video-share-icon">f</span><strong>Facebook</strong></a>' +
        '<button type="button" data-vx-share-native><span class="vx-video-share-icon">•••</span><strong>Autres applications</strong></button>' +
      '</div>' +
      '<p class="vx-video-share-note" data-vx-share-status aria-live="polite"></p>';
    const root = mountVideoSheet("share", "Envoyer à", bodyMarkup);
    const contactNode = root.querySelector("[data-vx-share-contacts]");
    const searchInput = root.querySelector("[data-vx-share-search]");
    const statusNode = root.querySelector("[data-vx-share-status]");
    let recentContacts = [];
    let searchTimer = null;
    let searchRequest = 0;

    const renderContacts = (rows, isSearch) => {
      const unique = new Map();
      (Array.isArray(rows) ? rows : []).forEach((row) => {
        const id = String(row.id || row.other_user_id || "");
        if (!/^[0-9a-f-]{36}$/i.test(id) || id === String(user && user.id || "")) return;
        if (!unique.has(id)) unique.set(id, {
          id,
          name: row.display_name || row.title || row.username || "Membre VAlex",
          username: row.username || "",
          avatar: row.avatar_url || row.avatar || "",
          canMessage: row.can_message !== false && row.accepted !== false
        });
      });
      const contacts = Array.from(unique.values()).slice(0, 12);
      if (!contacts.length) {
        contactNode.innerHTML = '<div class="vx-video-share-empty">' +
          (isSearch ? "Aucun membre visible ne correspond à cette recherche." : "Aucun contact récent. Recherchez un membre VAlex.") +
          '</div>';
        return;
      }
      contactNode.innerHTML = contacts.map((contact) =>
        '<button type="button" class="vx-share-contact" data-vx-contact-id="' + sheetEscape(contact.id) + '"' +
          (contact.canMessage ? "" : ' disabled aria-disabled="true" title="Ce membre n’accepte pas les nouveaux messages"') + '>' +
          shareAvatarMarkup(contact.avatar, contact.name) +
          '<span>' + sheetEscape(contact.name) + '</span>' +
        '</button>'
      ).join("");
    };

    if (!user) {
      contactNode.innerHTML = '<a class="vx-video-share-login" href="#/compte">Connectez-vous pour envoyer cette vidéo à un membre VAlex.</a>';
    } else {
      try {
        const { data, error } = await getSupabase().rpc("chat_inbox");
        if (error) throw error;
        recentContacts = (Array.isArray(data) ? data : [])
          .filter((row) => row.kind === "direct" && row.other_user_id && row.accepted !== false)
          .map((row) => ({
            id: row.other_user_id, title: row.title, avatar: row.avatar,
            accepted: row.accepted, username: row.username
          }));
        if (root.isConnected) renderContacts(recentContacts, false);
      } catch (error) {
        console.warn("[VAlex video] chargement des contacts de partage", error);
        if (root.isConnected) contactNode.innerHTML = '<div class="vx-video-share-empty">Les contacts récents ne sont pas disponibles. Recherchez un membre VAlex.</div>';
      }
    }

    if (searchInput && user) {
      searchInput.addEventListener("input", () => {
        clearTimeout(searchTimer);
        const query = searchInput.value.trim();
        const requestId = ++searchRequest;
        if (query.length < 2) {
          renderContacts(recentContacts, false);
          return;
        }
        searchTimer = window.setTimeout(async () => {
          contactNode.innerHTML = '<div class="vx-video-share-loading">Recherche…</div>';
          try {
            const { data, error } = await getSupabase().rpc("chat_search_contacts", { q: query });
            if (requestId !== searchRequest || !root.isConnected) return;
            if (error) throw error;
            renderContacts(data, true);
          } catch (error) {
            if (requestId !== searchRequest || !root.isConnected) return;
            console.warn("[VAlex video] recherche de contacts pour partage", error);
            contactNode.innerHTML = '<div class="vx-video-share-empty">Recherche indisponible. Réessayez.</div>';
          }
        }, 240);
      });
    }

    root.addEventListener("click", async (event) => {
      const contactButton = event.target.closest("[data-vx-contact-id]");
      if (contactButton) {
        const recipientId = contactButton.dataset.vxContactId;
        if (!user || !recipientId) {
          go("#/compte");
          return;
        }
        contactButton.disabled = true;
        contactButton.classList.add("is-loading");
        try {
          const { data, error } = await getSupabase().rpc("chat_start_direct", { other: recipientId });
          if (error) throw error;
          const threadId = typeof data === "string" ? data :
            Array.isArray(data) ? data[0] :
            data && (data.thread_id || data.chat_start_direct);
          if (typeof threadId !== "string" || !/^[0-9a-f-]{36}$/i.test(threadId)) {
            throw new Error("Conversation indisponible.");
          }
          try {
            sessionStorage.setItem(VIDEO_SHARE_DRAFT_KEY, JSON.stringify({
              threadId,
              body: "Regardez cette vidéo sur VAlex : " + shareUrl
            }));
          } catch (_) {}
          closeVideoSheet();
          try { sessionStorage.setItem("valex_inb", "msg"); } catch (_) {}
          go("#/messages/v2-" + threadId);
        } catch (error) {
          contactButton.disabled = false;
          contactButton.classList.remove("is-loading");
          console.warn("[VAlex video] ouverture du partage privé", error);
          toast("Impossible d’ouvrir cette conversation. Vérifiez les paramètres de confidentialité du membre.");
        }
        return;
      }

      if (event.target.closest("[data-vx-share-copy]")) {
        const copied = await copyVideoShareText(sharePayload);
        if (statusNode) statusNode.textContent = copied ? "Lien copié." : "Copie impossible sur cet appareil.";
        if (copied) toast("Lien de la vidéo copié.");
        return;
      }

      if (event.target.closest("[data-vx-share-native]")) {
        if (typeof navigator.share === "function") {
          try {
            await navigator.share({ title: videoTitle, text: shareText, url: shareUrl });
          } catch (error) {
            if (error && error.name !== "AbortError") toast("Le partage du téléphone n’a pas abouti.");
          }
        } else {
          const copied = await copyVideoShareText(sharePayload);
          if (statusNode) statusNode.textContent = copied ? "Lien copié pour les autres applications." : "Partage indisponible sur cet appareil.";
        }
      }
    });
  }

  function installVideoSocialSheets() {
    if (document.documentElement.dataset.vxSocialSheets === "1") return;
    document.documentElement.dataset.vxSocialSheets = "1";
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && activeVideoSheet) closeVideoSheet();
    });
    document.addEventListener("click", (event) => {
      const target = event.target && event.target.closest ? event.target : null;
      if (!target) return;
      const commentsButton = target.closest("[data-post-comments]");
      if (commentsButton && commentsButton.closest(".feed__item")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void openVideoComments(commentsButton.dataset.postComments, commentsButton);
        return;
      }
      const shareButton = target.closest("[data-share]");
      const card = shareButton && shareButton.closest(".feed__item");
      if (!shareButton || !card) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const kind = shareButton.dataset.kind === "product" ? "product" : "post";
      const id = String(shareButton.dataset.share || card.dataset.id || "");
      const title = (SELECT(".feed__title", card)?.textContent || "Vidéo VAlex").trim();
      const cleanHost = location.protocol === "https:" && !/^(localhost|127\.)/.test(location.hostname);
      const siteBase = location.origin + (/^\/(p|b)\//.test(location.pathname) ? "/" : location.pathname);
      const shareUrl = kind === "product"
        ? (cleanHost ? location.origin + "/p/" + encodeURIComponent(id) : siteBase + "#/produit/" + encodeURIComponent(id))
        : location.origin + location.pathname + "#/videos/" + encodeURIComponent(id);
      void openVideoShareSheet(id, kind, title, shareUrl);
    }, true);
  }

  installVideoSocialSheets();

  function libraryShell(activeTab) {
    const tabs = [
      ["published", "Mes vidéos"],
      ["waiting", "En attente"],
      ["liked", "Aimées"],
      ["saved", "Enregistrées"],
      ["drafts", "Brouillons"]
    ];
    return '<section class="video-library" id="videoLibraryRoot">' +
      '<header class="video-library__header"><div><p>VAlex Vidéos</p><h1>Ma bibliothèque</h1></div>' +
      '<button type="button" class="video-library__publish" id="videoLibraryPublish" aria-label="Publier une vidéo">+</button></header>' +
      '<nav class="video-library__tabs" aria-label="Catégories de vidéos">' +
      tabs.map(([key, label]) => '<button type="button" data-vl-tab="' + key + '" class="' + (activeTab === key ? "is-active" : "") + '">' + label + '</button>').join("") +
      '</nav><div class="video-library__content" id="videoLibraryContent"><div class="video-library__loading">Chargement de vos vidéos…</div></div>' +
      '<a class="video-library__back" href="#/videos">Retour au fil vidéo</a></section>';
  }
  function setLibraryTab(tab) {
    try { sessionStorage.setItem(TAB_KEY, tab); } catch (_) {}
  }

  async function renderLibrary(mode) {
    if (V._feedIO) { V._feedIO.disconnect(); V._feedIO = null; }
    const routeToken = location.hash;
    const activeTab = mode === "enregistrees" ? "saved" :
      mode === "aimees" ? "liked" :
      ["published", "waiting", "liked", "saved", "drafts"].includes(mode) ? mode :
      (() => { try { return sessionStorage.getItem(TAB_KEY) || "published"; } catch (_) { return "published"; } })();
    SELECT("#topbar")?.replaceChildren();
    this.set(libraryShell(activeTab));
    const root = SELECT("#videoLibraryRoot");
    const content = SELECT("#videoLibraryContent", root || document);
    if (!S.user) {
      if (content) content.innerHTML = '<div class="video-library__empty"><h3>Connectez-vous pour retrouver vos vidéos</h3><p>Vos publications, brouillons, vidéos aimées et enregistrées restent privées dans votre espace.</p><a class="btn btn--mango" href="#/compte">Se connecter</a></div>';
      return;
    }
    SELECT("#videoLibraryPublish")?.addEventListener("click", () => publishVideo());
    SELECT_ALL("[data-vl-tab]", root || document).forEach((button) => {
      button.addEventListener("click", () => {
        setLibraryTab(button.dataset.vlTab);
        go("#/videos/" + button.dataset.vlTab);
      });
    });

    const ownerId = S.user.id;
    const emptyResult = { data: [], error: null };
    let ownResult = emptyResult, likedResult = emptyResult, savedResult = emptyResult;
    try {
      [ownResult, likedResult, savedResult] = await withLibraryDeadline(Promise.all([
        activeTab === "published" || activeTab === "waiting" ? getSupabase().from("video_posts").select("id,user_id,title,caption,category,views,created_at,moderation_status,moderation_categories,storage_path").eq("user_id", ownerId).order("created_at", { ascending: false }).limit(100) : Promise.resolve(emptyResult),
        activeTab === "liked" ? getSupabase().from("video_post_likes").select("post_id,created_at").eq("user_id", ownerId).order("created_at", { ascending: false }).limit(100) : Promise.resolve(emptyResult),
        activeTab === "saved" ? getSupabase().from("video_post_saves").select("post_id,created_at").eq("user_id", ownerId).order("created_at", { ascending: false }).limit(100) : Promise.resolve(emptyResult)
      ]));
    } catch (error) {
      if (location.hash !== routeToken || !content?.isConnected) return;
      console.warn("[VAlex] délai ou erreur de chargement de la bibliothèque vidéo", error);
      content.innerHTML = '<div class="video-library__empty"><h3>Votre bibliothèque ne répond pas</h3><p>Vos vidéos n’ont pas été supprimées. Vérifiez votre connexion puis réessayez.</p><button class="btn btn--mango" id="videoLibraryRetry">Réessayer</button></div>';
      SELECT("#videoLibraryRetry")?.addEventListener("click", () => V.feed(activeTab));
      return;
    }
    if (location.hash !== routeToken || !content?.isConnected) return;
    if (ownResult.error || likedResult.error || savedResult.error) {
      console.warn("[VAlex] bibliothèque vidéo", ownResult.error || likedResult.error || savedResult.error);
      content.innerHTML = '<div class="video-library__empty"><h3>Impossible de charger cette catégorie</h3><p>Vos vidéos n’ont pas été supprimées. Réessayez sans quitter votre bibliothèque.</p><button class="btn btn--mango" id="videoLibraryRetry">Réessayer</button></div>';
      SELECT("#videoLibraryRetry")?.addEventListener("click", () => V.feed(activeTab));
      return;
    }
    const ownPosts = ownResult.data || [];
    const likedIds = (likedResult.data || []).map((row) => row.post_id);
    const savedIds = (savedResult.data || []).map((row) => row.post_id);
    let rows = [];
    if (activeTab === "published") rows = ownPosts.filter((post) => post.moderation_status === "published");
    else if (activeTab === "waiting") rows = ownPosts.filter((post) => ["pending", "quarantined", "rejected"].includes(post.moderation_status));
    else if (activeTab === "drafts") {
      try {
        rows = (await window.VAlexVideoDraftStore.list()).filter((draft) => draft.userId === ownerId)
          .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      } catch (error) {
        console.warn("[VAlex] brouillons vidéo locaux", error);
        content.innerHTML = '<div class="video-library__empty"><h3>Brouillons indisponibles</h3><p>Ce navigateur ne permet pas d’ouvrir le stockage local des brouillons.</p></div>';
        return;
      }
    } else {
      const ids = activeTab === "liked" ? likedIds : savedIds;
      const uniqueIds = Array.from(new Set(ids)).slice(0, 100);
      if (uniqueIds.length) {
        const result = await withLibraryDeadline(getSupabase().from("video_posts")
          .select("id,user_id,title,caption,category,views,created_at,moderation_status,moderation_categories,storage_path")
          .in("id", uniqueIds).eq("moderation_status", "published"));
        if (result.error) {
          console.warn("[VAlex] vidéos sociales de la bibliothèque", result.error);
          content.innerHTML = '<div class="video-library__empty"><h3>Impossible de charger cette catégorie</h3><p>Réessayez sans quitter votre bibliothèque.</p></div>';
          return;
        }
        const byId = new Map((result.data || []).map((post) => [post.id, post]));
        rows = uniqueIds.map((id) => byId.get(id)).filter(Boolean);
      }
    }
    if (location.hash !== routeToken || !content.isConnected) return;

    const publishedRows = rows.filter((row) => row.moderation_status === "published" && row.id);
    let publicUrls = {};
    if (publishedRows.length) {
      try {
        const { data, error } = await withLibraryDeadline(getSupabase().functions.invoke("valex-public-video-url", {
          body: { postIds: publishedRows.slice(0, 100).map((row) => row.id) }
        }));
        if (!error && data && data.urls) publicUrls = data.urls;
        else console.warn("[VAlex] aperçus de la bibliothèque vidéo", error);
      } catch (error) { console.warn("[VAlex] délai des aperçus de la bibliothèque vidéo", error); }
    }

    const oldUrls = window.__VALEX_VIDEO_LIBRARY_URLS__ || [];
    oldUrls.forEach((url) => URL.revokeObjectURL(url));
    const draftUrls = new Map();
    if (activeTab === "drafts") {
      rows.forEach((draft) => {
        if (draft.file instanceof Blob) draftUrls.set(draft.id, URL.createObjectURL(draft.file));
      });
    }
    window.__VALEX_VIDEO_LIBRARY_URLS__ = Array.from(draftUrls.values());
    if (location.hash !== routeToken || !content.isConnected) {
      draftUrls.forEach((url) => URL.revokeObjectURL(url));
      return;
    }

    content.innerHTML = rows.length ? '<div class="video-library__grid">' + rows.map((row) => {
      const isDraft = activeTab === "drafts";
      const technicalReview = Array.isArray(row.moderation_categories) && row.moderation_categories.includes("technical_review");
      const status = isDraft ? (row.serverPostId ? "Envoi à reprendre" : "Brouillon") :
        row.moderation_status === "pending" ? "Analyse en attente" :
        row.moderation_status === "quarantined" ? (technicalReview ? "Vérification technique" : "Vérification complémentaire") :
        row.moderation_status === "rejected" ? "Refusée" : "";
      const note = isDraft ? (row.serverPostId ? "Le fichier original est conservé sur cet appareil. Reprenez le transfert pour continuer." : "") :
        row.moderation_status === "pending" ? "Votre vidéo reste privée pendant son analyse." :
        row.moderation_status === "quarantined" && technicalReview ? "Un incident technique a interrompu le contrôle. Vous pouvez reprendre l’envoi." :
        row.moderation_status === "quarantined" ? "Votre vidéo reste privée pendant une vérification complémentaire." :
        row.moderation_status === "rejected" ? "Cette vidéo n’a pas été approuvée." : "";
      const canRetry = !isDraft && (row.moderation_status === "pending" || (row.moderation_status === "quarantined" && technicalReview));
      const url = isDraft ? draftUrls.get(row.id) : publicUrls[row.id];
      const preview = url
        ? '<video muted playsinline preload="metadata" data-vl-preview src="' + escapeHtml(url) + '"></video>'
        : '<div class="video-library__placeholder"><span>▶</span></div>';
      const action = isDraft
        ? '<button type="button" class="video-library__open" data-vl-draft="' + escapeHtml(row.id) + '" aria-label="' + (row.serverPostId ? "Reprendre le transfert" : "Reprendre le brouillon") + '"></button>'
        : row.moderation_status === "published"
          ? '<button type="button" class="video-library__open" data-vl-open="' + escapeHtml(row.id) + '" aria-label="Voir la vidéo"></button>'
          : canRetry
            ? '<button type="button" class="video-library__open" data-vl-retry="' + escapeHtml(row.id) + '" aria-label="Reprendre le contrôle vidéo"></button>'
            : '<button type="button" class="video-library__open" data-vl-status="' + escapeHtml(row.id) + '" aria-label="État de la vidéo"></button>';
      return '<article class="video-library__tile">' + preview + action +
        (status ? '<span class="video-library__status">' + escapeHtml(status) + '</span>' : '') +
        (note ? '<span class="video-library__note">' + escapeHtml(note) + '</span>' : '') +
        '<span class="video-library__views>◉ ' + (isDraft ? "Brouillon" : Number(row.views || 0).toLocaleString("fr-FR") + (Number(row.views) > 1 ? " vues" : " vue")) + '</span>' +
        '<span class="video-library__title">' + escapeHtml(row.title || row.fileName || "Vidéo sans titre") + '</span></article>';
    }).join("") + '</div>'
      : '<div class="video-library__empty"><h3>' +
        (activeTab === "published" ? "Vous n’avez pas encore publié de vidéo" :
          activeTab === "waiting" ? "Aucune vidéo en attente de contrôle" :
          activeTab === "liked" ? "Aucune vidéo aimée" :
          activeTab === "saved" ? "Aucune vidéo enregistrée" : "Aucun brouillon") +
        '</h3><p>' +
        (activeTab === "published" ? "Vos publications approuvées apparaîtront ici." :
          activeTab === "waiting" ? "Les vidéos en attente de contrôle ou refusées restent visibles ici, uniquement pour vous." :
          activeTab === "liked" ? "Les vidéos auxquelles vous donnez un J’aime seront retrouvables ici." :
          activeTab === "saved" ? "Les vidéos que vous enregistrez apparaîtront ici." :
          "Les brouillons enregistrés sur cet appareil apparaîtront ici.") +
        '</p>' + (activeTab === "published" || activeTab === "drafts" ?
          '<button class="btn btn--mango" id="videoLibraryEmptyPublish" type="button">Publier une vidéo</button>' : '') + '</div>';

    SELECT_ALL("[data-vl-open]", content).forEach((button) => {
      button.addEventListener("click", () => {
        try { sessionStorage.setItem("valex_feed", "pour"); } catch (_) {}
        go("#/videos/" + encodeURIComponent(button.dataset.vlOpen));
      });
    });
    SELECT_ALL("[data-vl-draft]", content).forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          const draft = await window.VAlexVideoDraftStore.get(button.dataset.vlDraft);
          if (!draft || draft.userId !== S.user.id) return toast("Ce brouillon n’est pas disponible dans ce compte.");
          if (draft.serverPostId) {
            const result = await retryVideoPost(draft.serverPostId, draft);
            if (result && result.code === "upload_missing") { attachRecoveryFilePicker(draft.serverPostId, result.contentType, button, "waiting"); toast(result.reason); return; }
            toast(result && (result.status === "published" || result.published) ? "Votre vidéo a été approuvée et publiée." : String(result && result.reason || "La vidéo reste privée pendant le contrôle."));
            await V.feed("waiting"); return;
          }
          if (!draft.file) return toast("Le fichier du brouillon n’est plus disponible sur cet appareil.");
          window.__VALEX_VIDEO_DRAFT_RESTORE__ = draft; publishVideo();
        } catch (error) { console.warn("[VAlex] reprise brouillon", error); toast(String(error && error.message || "Impossible d’ouvrir ce brouillon.")); }
      });
    });
    SELECT_ALL("[data-vl-retry]", content).forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true; button.textContent = "Reprise…";
        try {
          const result = await retryVideoPost(button.dataset.vlRetry);
          if (result && result.code === "upload_missing") { attachRecoveryFilePicker(button.dataset.vlRetry, result.contentType, button, activeTab); toast(result.reason); return; }
          if (result && (result.status === "published" || result.published)) toast("Votre vidéo a été approuvée et publiée.");
          else if (result && result.code === "retry_in_progress") toast("Le contrôle de cette vidéo est déjà en cours.");
          else toast(String(result && result.reason || "Le contrôle vidéo a été relancé. La vidéo reste privée pendant la vérification."));
          await V.feed(activeTab);
        } catch (error) { console.warn("[VAlex] reprise modération vidéo", error); toast(String(error && error.message || "Impossible de relancer le contrôle vidéo.")); button.disabled = false; button.textContent = "Reprise…"; }
      });
    });
    SELECT_ALL("[data-vl-status]", content).forEach((button) => {
      button.addEventListener("click", () => toast("Cette vidéo reste privée pendant son contrôle. Consultez de nouveau « En attente » plus tard."));
    });
    SELECT("#videoLibraryEmptyPublish", content)?.addEventListener("click", () => publishVideo());

    SELECT_ALL("[data-vl-preview]", content).forEach((video) => {
      video.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          try { video.currentTime = Math.min(0.35, video.duration / 20); } catch (_) {}
        }
      }, { once: true });
    });
  }

  let videoFeedObserver = null;
  let observedVideoFeed = null;
  function observeVideoFeedList() {
    const list = SELECT("#feedL");
    if (!list || list === observedVideoFeed) return;
    if (videoFeedObserver) videoFeedObserver.disconnect();
    observedVideoFeed = list;
    videoFeedObserver = new MutationObserver((records) => {
      const addedCards = records.some((record) => Array.from(record.addedNodes || []).some((node) =>
        node && node.nodeType === 1 &&
        (node.matches(".feed__item") || (node.querySelector && node.querySelector(".feed__item")))
      ));
      if (addedCards) window.requestAnimationFrame(() => enhancePlayer());
    });
    videoFeedObserver.observe(list, { childList: true });
  }

  const originalFeed = V.feed;
  V.feed = async function videoExperienceFeed(startId) {
    const mode = typeof startId === "string" ? startId : "";
    if (["mes-videos", "published", "waiting", "liked", "saved", "drafts", "enregistrees", "aimees", "brouillons"].includes(mode)) {
      return renderLibrary.call(this, mode);
    }
    const result = await originalFeed.call(this, startId);
    enhancePlayer();
    observeVideoFeedList();
    return result;
  };

  const initialLibraryRoute = location.hash.match(/^#\/videos\/(published|waiting|liked|saved|drafts|mes-videos|enregistrees|aimees|brouillons)(?:[/?]|$)/);
  if (initialLibraryRoute && window.__VALEX_LAST_ROUTE_HASH__ === location.hash && !SELECT("#videoLibraryRoot")) {
    Promise.resolve(V.feed(initialLibraryRoute[1])).catch((error) => {
      console.warn("[VAlex] reprise de la route de bibliothèque vidéo au démarrage", error);
    });
  }

  const originalProfile = V.profile;
  const PROFILE_PAGE_SIZE = 20;

  function profileAvatarUrl(path) {
    const value = toText(path).trim();
    if (!value) return "";
    if (/^(https?:|data:|blob:)/i.test(value)) return value;
    const isProfileAvatar = /(?:^|\/)avatar-[a-f0-9]{32}\.jpg$/i.test(value) || /^profile-avatars\//i.test(value);
    const bucket = isProfileAvatar ? "profile-avatars" : "shop-logos";
    const storagePath = value.replace(new RegExp("^" + bucket + "/"), "");
    return getSupabase().storage.from(bucket).getPublicUrl(storagePath).data.publicUrl || "";
  }

  function profileProductImageUrl(path) {
    const value = toText(path).trim();
    if (!value) return "";
    if (/^(https?:|data:|blob:)/i.test(value)) return value;
    const storagePath = value.replace(/^product-images\//, "");
    return getSupabase().storage.from("product-images").getPublicUrl(storagePath).data.publicUrl || "";
  }

  function profileCount(value) {
    return Number(value || 0).toLocaleString("fr-FR");
  }

  function profilePrice(cents) {
    const amount = Math.round(Number(cents || 0) / 100);
    return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount) + " GDS";
  }

  function profileProductCard(product) {
    const imageRows = Array.isArray(product.product_images) ? product.product_images.slice() : [];
    imageRows.sort((a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) ||
      Number(a.position || 0) - Number(b.position || 0));
    const imageUrl = imageRows.length ? profileProductImageUrl(imageRows[0].storage_path) : "";
    return '<a class="profile-content-card profile-product-card" href="#/produit/' + encodeURIComponent(product.id) + '">' +
      (imageUrl ? '<img src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(product.title || "Produit") + '" loading="lazy">' :
        '<span class="profile-product-placeholder">VAlex</span>') +
      '<span class="profile-content-card__meta"><strong>' + escapeHtml(product.title || "Produit") + '</strong>' +
      '<small>' + escapeHtml(profilePrice(product.base_price_cents)) + '</small></span></a>';
  }

  async function profileVideoUrlMap(rows) {
    const postIds = (rows || []).map((row) => String(row.id)).filter(Boolean);
    if (!postIds.length) return {};
    try {
      const result = await getSupabase().functions.invoke("valex-public-video-url", {
        body: { postIds: postIds.slice(0, PROFILE_PAGE_SIZE) }
      });
      if (result.error) throw result.error;
      return result.data && result.data.urls && typeof result.data.urls === "object" ? result.data.urls : {};
    } catch (error) {
      console.warn("[VAlex profile] public video URLs unavailable", error);
      return {};
    }
  }

  async function profileVideoCards(rows) {
    const urls = await profileVideoUrlMap(rows);
    return (rows || []).map((row) => {
      const url = urls[row.id] || "";
      const preview = url
        ? '<video class="profile-video-thumb" src="' + escapeHtml(url) + '" muted playsinline preload="metadata"></video>'
        : '<span class="profile-video-placeholder"><span>▶</span></span>';
      return '<a class="profile-content-card profile-video-card" href="#/videos/' + encodeURIComponent(row.id) + '">' +
        preview +
        '<span class="profile-video-title">' + escapeHtml(row.title || "Vidéo VAlex") + '</span>' +
        '<span class="profile-video-views">▶ ' + escapeHtml(profileCount(row.views)) + ' vue' + (Number(row.views || 0) > 1 ? 's' : '') + '</span>' +
        '</a>';
    }).join("");
  }

  V.profile = async function videoExperienceProfile(id) {
    const routeToken = location.hash;
    const result = await originalProfile.call(this, id);
    if (location.hash !== routeToken) return result;
    const state = APP.getState();
    const user = state && state.user;
    const identifier = (!id || id === "me") && user ? user.id : String(id || "");
    if (!identifier || location.hash !== routeToken) return result;

    let summaryResult;
    try {
      summaryResult = await getSupabase().rpc("profile_summary", { p_identifier: identifier });
      if (summaryResult.error) throw summaryResult.error;
    } catch (error) {
      console.warn("[VAlex profile] profile summary unavailable", error);
      toast("Les statistiques du profil sont momentanément indisponibles.");
      return result;
    }
    if (location.hash !== routeToken) return result;
    const profile = Array.isArray(summaryResult.data) ? summaryResult.data[0] : summaryResult.data;
    const root = SELECT("#view");
    if (!root) return result;
    if (!profile || !profile.id) {
      root.innerHTML = '<div class="card"><div class="empty"><h3>Profil introuvable</h3><p>Ce profil n’est pas disponible.</p></div></div>';
      return result;
    }

    const isOwnProfile = Boolean(user && String(user.id) === String(profile.id));
    const avatarUrl = profileAvatarUrl(profile.avatar_url);
    const avatar = avatarUrl
      ? '<img src="' + escapeHtml(avatarUrl) + '" alt="Photo de profil">'
      : '<span>' + escapeHtml((profile.display_name || profile.username || "V").trim().charAt(0).toUpperCase()) + '</span>';
    const verifiedBadge = profile.is_verified
      ? '<span class="profile-experience__verified" aria-label="Compte vérifié" title="Compte vérifié">✓</span>' : "";
    const shopLink = profile.has_shop && profile.shop_slug
      ? '<a class="profile-experience__shop" href="#/boutique/' + encodeURIComponent(profile.shop_slug) + '">Voir la boutique ' + escapeHtml(profile.shop_name || "") + ' →</a>' : "";
    const actions = isOwnProfile
      ? '<div class="profile-experience__actions">' +
        '<a class="btn btn--pri btn--wide" href="#/compte/infos">Modifier mon profil</a>' +
        (state.shop ? '<a class="btn btn--wide" href="#/tableau-de-bord">Ouvrir mon espace vendeur</a>' : '') +
        '<a class="btn btn--wide" href="#/videos/published">Mes vidéos · Brouillons · Enregistrées</a>' +
        '<a class="btn btn--wide" href="#/messages">Mes conversations</a>' +
        '<a class="btn btn--wide" href="#/compte">Paramètres du compte</a>' +
        '</div>'
      : '<div class="profile-experience__actions">' +
        '<button class="btn btn--pri" type="button" id="profileFollowButton">' +
        (profile.is_following ? 'Abonné' : 'Suivre') + '</button>' +
        '<button class="btn" type="button" id="profileMessageButton">Message</button>' +
        '</div>';

    root.innerHTML = '<section class="profile-experience">' +
      '<header class="profile-experience__hero"><div class="profile-experience__avatar">' + avatar + '</div>' +
      '<div class="profile-experience__identity"><h1>' + escapeHtml(profile.display_name || profile.username || "Membre VAlex") +
      verifiedBadge + '</h1><p>@' + escapeHtml(profile.username || "membre") + '</p>' +
      '<small>' + (profile.has_shop ? 'Propriétaire d’une boutique' : 'Membre VAlex') + '</small></div></header>' +
      '<div class="profile-experience__stats">' +
      '<div><strong id="profileFollowers">' + escapeHtml(profileCount(profile.follower_count)) + '</strong><span>Abonnés</span></div>' +
      '<div><strong>' + escapeHtml(profileCount(profile.following_count)) + '</strong><span>Abonnements</span></div>' +
      '<div><strong>' + escapeHtml(profileCount(profile.total_likes)) + '</strong><span>J’aime</span></div>' +
      '</div>' + shopLink + actions +
      '<nav class="profile-experience__tabs" role="tablist" aria-label="Contenu du profil">' +
      '<button type="button" role="tab" aria-selected="true" class="is-active" data-profile-tab="products">Produits</button>' +
      '<button type="button" role="tab" aria-selected="false" data-profile-tab="videos">Vidéos</button>' +
      (isOwnProfile ? '<button type="button" role="tab" aria-selected="false" data-profile-tab="private">Aimés ou enregistrés</button>' : '') +
      '</nav>' +
      '<section class="profile-experience__panel" id="profilePanel">' +
      '<div class="profile-experience__grid profile-experience__grid--products" id="profileGrid"></div>' +
      '<div class="profile-experience__status" id="profileStatus" aria-live="polite"></div>' +
      '<div class="profile-experience__more" id="profileMore"><button class="btn" type="button" id="profileLoadMore">Charger plus</button></div>' +
      '</section></section>';

    let activeTab = "products";
    let privateFilter = "liked";
    let offset = 0;
    let loading = false;
    let hasMore = true;
    let generation = 0;
    let observer = null;
    const grid = SELECT("#profileGrid", root);
    const statusNode = SELECT("#profileStatus", root);
    const moreNode = SELECT("#profileMore", root);
    const moreButton = SELECT("#profileLoadMore", root);
    const profileClient = getSupabase();

    const isCurrent = () => location.hash === routeToken && root.isConnected;
    const disconnectObserver = () => {
      if (observer) observer.disconnect();
      observer = null;
    };
    const setStatus = (message) => {
      if (statusNode) statusNode.textContent = message || "";
    };
    const resetPanel = () => {
      generation += 1;
      offset = 0;
      loading = false;
      hasMore = true;
      grid.innerHTML = "";
      setStatus("");
      if (moreNode) moreNode.hidden = false;
      disconnectObserver();
      SELECT(".profile-experience__private-tabs", root)?.remove();
      if (activeTab === "private") {
        const filters = '<div class="profile-experience__private-tabs">' +
          '<button type="button" data-private-filter="liked" class="' + (privateFilter === "liked" ? "is-active" : "") + '">Vidéos aimées</button>' +
          '<button type="button" data-private-filter="saved" class="' + (privateFilter === "saved" ? "is-active" : "") + '">Vidéos enregistrées</button></div>';
        grid.insertAdjacentHTML("beforebegin", filters);
      } else {
        SELECT(".profile-experience__private-tabs", root)?.remove();
      }
      void loadMore();
    };

    async function loadMore() {
      if (loading || !hasMore || !isCurrent()) return;
      loading = true;
      const requestGeneration = generation;
      const start = offset;
      setStatus(start === 0 ? "Chargement…" : "Chargement de la suite…");
      if (moreButton) moreButton.disabled = true;
      try {
        let rows = [];
        let consumed = 0;
        if (activeTab === "products") {
          if (profile.shop_id) {
            const result = await profileClient.from("products")
              .select("id,title,base_price_cents,created_at,product_images(storage_path,position,is_primary)")
              .eq("shop_id", profile.shop_id)
              .eq("status", "published")
              .eq("is_demo", false)
              .order("created_at", { ascending: false })
              .order("id", { ascending: false })
              .range(start, start + PROFILE_PAGE_SIZE - 1);
            if (result.error) throw result.error;
            rows = result.data || [];
          }
          consumed = rows.length;
        } else if (activeTab === "videos") {
          const result = await profileClient.from("video_posts")
            .select("id,title,views,created_at,storage_path")
            .eq("user_id", profile.id)
            .eq("moderation_status", "published")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(start, start + PROFILE_PAGE_SIZE - 1);
          if (result.error) throw result.error;
          rows = result.data || [];
          consumed = rows.length;
        } else {
          if (!isOwnProfile || !user) throw new Error("Cette liste est privée.");
          const table = privateFilter === "liked" ? "video_post_likes" : "video_post_saves";
          const relation = await profileClient.from(table).select("post_id,created_at")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .range(start, start + PROFILE_PAGE_SIZE - 1);
          if (relation.error) throw relation.error;
          consumed = (relation.data || []).length;
          const ids = (relation.data || []).map((row) => row.post_id);
          if (ids.length) {
            const posts = await profileClient.from("video_posts")
              .select("id,title,views,created_at,storage_path")
              .in("id", ids)
              .eq("moderation_status", "published");
            if (posts.error) throw posts.error;
            const byId = new Map((posts.data || []).map((row) => [String(row.id), row]));
            rows = ids.map((postId) => byId.get(String(postId))).filter(Boolean);
          }
        }

        if (!isCurrent() || requestGeneration !== generation) return;
        if (activeTab === "products") {
          const html = rows.map(profileProductCard).join("");
          if (html) grid.insertAdjacentHTML("beforeend", html);
        } else {
          const html = await profileVideoCards(rows);
          if (!isCurrent() || requestGeneration !== generation) return;
          if (html) grid.insertAdjacentHTML("beforeend", html);
          SELECT_ALL(".profile-video-thumb", grid).slice(-PROFILE_PAGE_SIZE).forEach((video) => {
            video.addEventListener("loadedmetadata", () => {
              if (Number.isFinite(video.duration) && video.duration > 0) {
                try { video.currentTime = Math.min(0.35, video.duration / 20); } catch (_) {}
              }
            }, { once: true });
          });
        }

        offset += consumed;
        hasMore = consumed === PROFILE_PAGE_SIZE;
        setStatus("");
        if (start === 0 && grid.children.length === 0 && consumed === 0) {
          const emptyText = activeTab === "products" ? "Aucun produit publié pour le moment." :
            activeTab === "videos" ? "Aucune vidéo publiée pour le moment." :
              privateFilter === "liked" ? "Vous n’avez aimé aucune vidéo publiée." : "Vous n’avez enregistré aucune vidéo publiée.";
          setStatus(emptyText);
          hasMore = false;
        } else if (consumed === 0) {
          hasMore = false;
        }
        if (!hasMore && moreNode) moreNode.hidden = true;
        if (hasMore) connectObserver();
      } catch (error) {
        if (!isCurrent() || requestGeneration !== generation) return;
        console.warn("[VAlex profile] loading profile content", error);
        setStatus("Impossible de charger le contenu. Vérifiez votre connexion puis réessayez.");
        if (moreNode) moreNode.hidden = false;
      } finally {
        if (requestGeneration === generation) {
          loading = false;
          if (moreButton) moreButton.disabled = false;
        }
      }
    }

    function connectObserver() {
      disconnectObserver();
      if (!("IntersectionObserver" in window) || !moreNode || moreNode.hidden) return;
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      }, { root: null, rootMargin: "280px 0px" });
      observer.observe(moreNode);
    }

    SELECT_ALL("[data-profile-tab]", root).forEach((button) => {
      button.addEventListener("click", () => {
        activeTab = button.dataset.profileTab;
        SELECT_ALL("[data-profile-tab]", root).forEach((tab) => {
          const selected = tab === button;
          tab.classList.toggle("is-active", selected);
          tab.setAttribute("aria-selected", selected ? "true" : "false");
        });
        privateFilter = "liked";
        resetPanel();
      });
    });
    SELECT("#profileLoadMore", root)?.addEventListener("click", () => void loadMore());
    root.addEventListener("click", (event) => {
      const filter = event.target.closest("[data-private-filter]");
      if (!filter || activeTab !== "private") return;
      privateFilter = filter.dataset.privateFilter;
      SELECT_ALL("[data-private-filter]", root).forEach((button) => {
        button.classList.toggle("is-active", button === filter);
      });
      resetPanel();
    });

    if (!isOwnProfile) {
      SELECT("#profileFollowButton", root)?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        if (!S.user) { go("#/compte"); return; }
        button.disabled = true;
        try {
          const operation = profile.is_following
            ? profileClient.from("video_creator_follows").delete().eq("follower_id", user.id).eq("creator_id", profile.id)
            : profileClient.from("video_creator_follows").insert({ follower_id: user.id, creator_id: profile.id });
          const update = await operation;
          if (update.error) throw update.error;
          const refreshed = await profileClient.rpc("profile_summary", { p_identifier: String(profile.id) });
          if (refreshed.error) throw refreshed.error;
          const next = Array.isArray(refreshed.data) ? refreshed.data[0] : refreshed.data;
          profile.is_following = Boolean(next && next.is_following);
          profile.follower_count = Number(next && next.follower_count || 0);
          const followers = SELECT("#profileFollowers", root);
          if (followers) followers.textContent = profileCount(profile.follower_count);
          button.textContent = profile.is_following ? "Abonné" : "Suivre";
          toast(profile.is_following ? "Vous suivez maintenant ce profil." : "Vous ne suivez plus ce profil.");
        } catch (error) {
          console.warn("[VAlex profile] follow action", error);
          toast("Impossible de modifier cet abonnement. Réessayez.");
        } finally {
          button.disabled = false;
        }
      });
      SELECT("#profileMessageButton", root)?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        if (!S.user) { go("#/compte"); return; }
        button.disabled = true;
        try {
          const result = await profileClient.rpc("chat_start_direct", { other: profile.id });
          if (result.error) throw result.error;
          const threadId = typeof result.data === "string" ? result.data :
            Array.isArray(result.data) ? result.data[0] : result.data && result.data.thread_id;
          if (!threadId) throw new Error("Conversation indisponible.");
          try { sessionStorage.setItem("valex_inb", "msg"); } catch (_) {}
          go("#/messages/v2-" + threadId);
        } catch (error) {
          console.warn("[VAlex profile] start chat", error);
          toast("Cette personne ne peut pas recevoir de nouveau message pour le moment.");
        } finally {
          button.disabled = false;
        }
      });
    }

    resetPanel();
    const stopProfileObserver = () => {
      if (location.hash === routeToken) return;
      disconnectObserver();
      window.removeEventListener("hashchange", stopProfileObserver);
    };
    window.addEventListener("hashchange", stopProfileObserver);
    return result;
  };

  // A shop is a publication space owned by a person; its video gallery reads
  // the owner's published posts, never a shop-specific social identity.
  const originalShopPage = V.shopPage;
  if (typeof originalShopPage === "function") {
    V.shopPage = async function videoExperienceShopPage(slug) {
      const routeToken = location.hash;
      const result = await originalShopPage.call(this, slug);
      if (location.hash !== routeToken) return result;

      const root = SELECT("#view");
      if (!root) return result;
      const tabs = SELECT_ALL("[data-shop-profile-tab]", root);
      const productsPanel = SELECT("#shopProductsPanel", root);
      const videosPanel = SELECT("#shopVideosPanel", root);
      const grid = SELECT("#shopVideoGrid", root);
      const status = SELECT("#shopVideoStatus", root);
      const more = SELECT("#shopVideoMore", root);
      const moreButton = SELECT("#shopVideoLoadMore", root);
      if (!tabs.length || !productsPanel || !videosPanel || !grid || !status) return result;

      const isCurrent = () => location.hash === routeToken && root.isConnected;
      const setStatus = (message) => { if (status) status.textContent = message || ""; };
      const setTab = (name) => {
        if (!isCurrent()) return;
        tabs.forEach((button) => {
          const selected = button.dataset.shopProfileTab === name;
          button.classList.toggle("is-active", selected);
          button.setAttribute("aria-selected", selected ? "true" : "false");
        });
        productsPanel.hidden = name !== "products";
        videosPanel.hidden = name !== "videos";
      };
      tabs.forEach((button) => button.addEventListener("click", () => setTab(button.dataset.shopProfileTab)));

      let ownerId = "";
      try {
        const shopResult = await getSupabase().from("shops")
          .select("owner_id")
          .eq("slug", String(slug))
          .maybeSingle();
        if (shopResult.error) throw shopResult.error;
        ownerId = shopResult.data && shopResult.data.owner_id || "";
      } catch (error) {
        if (isCurrent()) setStatus("Impossible de charger les vidéos pour le moment.");
        console.warn("[VAlex shop profile] owner lookup failed", error);
        return result;
      }
      if (!isCurrent()) return result;
      if (!ownerId) { setStatus("Aucune vidéo publiée pour le moment."); return result; }

      let offset = 0;
      let loading = false;
      let hasMore = true;
      const pageSize = PROFILE_PAGE_SIZE;
      async function loadVideos() {
        if (loading || !hasMore || !isCurrent()) return;
        loading = true;
        if (moreButton) moreButton.disabled = true;
        setStatus(offset === 0 ? "Chargement des vidéos…" : "Chargement de la suite…");
        try {
          const response = await getSupabase().from("video_posts")
            .select("id,title,views,created_at,storage_path")
            .eq("user_id", ownerId)
            .eq("moderation_status", "published")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (response.error) throw response.error;
          if (!isCurrent()) return;
          const rows = response.data || [];
          const html = await profileVideoCards(rows);
          if (!isCurrent()) return;
          if (html) grid.insertAdjacentHTML("beforeend", html);
          offset += rows.length;
          hasMore = rows.length === pageSize;
          if (rows.length === 0 && offset === 0) setStatus("Aucune vidéo publiée pour le moment.");
          else setStatus("");
          if (more) more.hidden = !hasMore;
        } catch (error) {
          if (!isCurrent()) return;
          console.warn("[VAlex shop profile] video gallery loading failed", error);
          setStatus("Impossible de charger les vidéos. Vérifiez votre connexion puis réessayez.");
          if (more) more.hidden = false;
        } finally {
          loading = false;
          if (moreButton) moreButton.disabled = false;
        }
      }
      if (moreButton) moreButton.addEventListener("click", () => void loadVideos());

      await loadVideos();
      if (!isCurrent()) return result;
      // When a shop has no products, put its published videos first.
      const hasProducts = productsPanel.dataset.shopHasProducts === "1";
      if (!hasProducts && grid.children.length) setTab("videos");
      else setTab("products");
      return result;
    };
  }

  window.addEventListener("hashchange", () => {
    if (!location.hash.startsWith("#/videos/")) {
      const oldUrls = window.__VALEX_VIDEO_LIBRARY_URLS__ || [];
      oldUrls.forEach((url) => URL.revokeObjectURL(url));
      window.__VALEX_VIDEO_LIBRARY_URLS__ = [];
    }
  });
})();