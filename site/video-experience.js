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
  function installVideoModerationStorageGuard() {
    const client = getSupabase();
    const functionsClient = client && client.functions;
    if (!functionsClient || typeof functionsClient.invoke !== "function") return false;
    if (functionsClient.__valexVideoR2GuardInstalled === true) return true;
    const originalInvoke = functionsClient.invoke.bind(functionsClient);
    const guardedInvoke = async function (functionName, options) {
      const postId = functionName === "valex-auto-moderate" && options && options.body && options.body.postId;
      if (!postId) return originalInvoke(functionName, options);
      const id = String(postId);
      const cooldownKey = "valex_video_recovery_at:" + id;
      const clearRecoveryCooldown = () => { try { sessionStorage.removeItem(cooldownKey); } catch (_) {} };
      try {
        if (typeof window.VAlexVideoUploadStatus !== "function") throw new Error("R2 upload status helper is unavailable");
        const uploadState = await window.VAlexVideoUploadStatus(id);
        if (!uploadState || uploadState.uploaded !== true) {
          clearRecoveryCooldown();
          return { data: { status: "quarantined", published: false, code: "video_upload_not_confirmed", reason: "Le fichier vidéo n’est pas encore confirmé dans le stockage privé. La modération n’a pas été lancée." }, error: null };
        }
      } catch (error) {
        clearRecoveryCooldown();
        console.warn("[VAlex] modération bloquée : confirmation R2 indisponible", id, error);
        return { data: { status: "quarantined", published: false, code: "video_upload_status_unavailable", reason: "Le stockage privé n’a pas pu confirmer le fichier. La vidéo reste privée et la modération n’a pas été lancée." }, error: null };
      }
      return originalInvoke(functionName, options);
    };
    try {
      Object.defineProperty(functionsClient, "invoke", { value: guardedInvoke, configurable: true, writable: true });
      Object.defineProperty(functionsClient, "__valexVideoR2GuardInstalled", { value: true, configurable: false });
      return functionsClient.invoke === guardedInvoke;
    } catch (error) {
      console.error("[VAlex] impossible d’installer le verrou de stockage vidéo", error);
      return false;
    }
  }
  const videoModerationStorageGuardInstalled = installVideoModerationStorageGuard();
  if (!videoModerationStorageGuardInstalled) console.error("[VAlex] verrou de stockage vidéo inactif : les contrôles automatiques doivent rester bloqués.");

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
    if (button.dataset.on === "1" || button.classList.contains("is-on")) {
      button.remove();
      return;
    }
    button.classList.add("feed__creator-plus");
    button.innerHTML = '<span aria-hidden="true">+</span>';
    button.setAttribute("aria-label", "Suivre ce créateur");
    button.title = "Suivre";
    avatar.appendChild(button);
    const previousHandler = button.onclick;
    if (typeof previousHandler === "function") {
      button.onclick = async function (event) {
        event.preventDefault();
        event.stopPropagation();
        await previousHandler.call(this, event);
        if (this.dataset.on === "1" || this.classList.contains("is-on")) {
          this.classList.add("feed__creator-plus--done");
          this.setAttribute("aria-label", "Créateur suivi");
          setTimeout(() => this.remove(), 260);
        }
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
      if (side && social && !social.classList.contains("feed__social-rail")) {
        social.classList.add("feed__social-rail");
        const labels = [
          [SELECT("[data-post-like]", social), "J’aime"],
          [SELECT("[data-post-comments]", social), "Commentaires"],
          [SELECT("[data-post-save]", social), "Enregistrer"]
        ];
        labels.forEach(([button, label]) => {
          if (!button) return;
          button.setAttribute("aria-label", label);
          const caption = document.createElement("small");
          caption.textContent = label;
          button.appendChild(caption);
        });
        labels.map(([button]) => button).filter(Boolean).reverse().forEach((button) => side.prepend(button));
        social.remove();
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

  const originalFeed = V.feed;
  V.feed = async function videoExperienceFeed(startId) {
    const mode = typeof startId === "string" ? startId : "";
    if (["mes-videos", "published", "waiting", "liked", "saved", "drafts", "enregistrees", "aimees", "brouillons"].includes(mode)) {
      return renderLibrary.call(this, mode);
    }
    const result = await originalFeed.call(this, startId);
    enhancePlayer();
    return result;
  };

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
      '<small>' + (profile.has_shop ? 'Boutique VAlex' : 'Membre VAlex') + '</small></div></header>' +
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

  window.addEventListener("hashchange", () => {
    if (!location.hash.startsWith("#/videos/")) {
      const oldUrls = window.__VALEX_VIDEO_LIBRARY_URLS__ || [];
      oldUrls.forEach((url) => URL.revokeObjectURL(url));
      window.__VALEX_VIDEO_LIBRARY_URLS__ = [];
    }
  });
})();