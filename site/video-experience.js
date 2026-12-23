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
    const [ownResult, likedResult, savedResult] = await Promise.all([
      getSupabase().from("video_posts").select("id,user_id,title,caption,category,views,created_at,moderation_status,moderation_categories,storage_path")
        .eq("user_id", ownerId).order("created_at", { ascending: false }).limit(100),
      getSupabase().from("video_post_likes").select("post_id,created_at")
        .eq("user_id", ownerId).order("created_at", { ascending: false }).limit(100),
      getSupabase().from("video_post_saves").select("post_id,created_at")
        .eq("user_id", ownerId).order("created_at", { ascending: false }).limit(100)
    ]);
    if (location.hash !== routeToken || !content?.isConnected) return;
    if (ownResult.error || likedResult.error || savedResult.error) {
      console.warn("[VAlex] bibliothèque vidéo", ownResult.error || likedResult.error || savedResult.error);
      content.innerHTML = '<div class="video-library__empty"><h3>Impossible de charger votre bibliothèque</h3><p>Vos vidéos n’ont pas été supprimées. Vérifiez votre connexion puis réessayez.</p><button class="btn btn--mango" id="videoLibraryRetry">Réessayer</button></div>';
      SELECT("#videoLibraryRetry")?.addEventListener("click", () => V.feed("mes-videos"));
      return;
    }

    const ownPosts = ownResult.data || [];
    const likedIds = (likedResult.data || []).map((row) => row.post_id);
    const savedIds = (savedResult.data || []).map((row) => row.post_id);
    let rows = [];
    if (activeTab === "published") rows = ownPosts.filter((post) => post.moderation_status === "published");
    else if (activeTab === "waiting") rows = ownPosts.filter((post) => post.moderation_status !== "published");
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
        const result = await getSupabase().from("video_posts")
          .select("id,user_id,title,caption,category,views,created_at,moderation_status,moderation_categories,storage_path")
          .in("id", uniqueIds).eq("moderation_status", "published");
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
      const { data, error } = await getSupabase().functions.invoke("valex-public-video-url", {
        body: { postIds: publishedRows.slice(0, 100).map((row) => row.id) }
      });
      if (!error && data && data.urls) publicUrls = data.urls;
      else console.warn("[VAlex] aperçus de la bibliothèque vidéo", error);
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
      const status = isDraft ? "Brouillon" :
        row.moderation_status === "pending" ? "En attente" :
        row.moderation_status === "quarantined" ? "Contrôle complémentaire" :
        row.moderation_status === "rejected" ? "Refusée" : "";
      const url = isDraft ? draftUrls.get(row.id) : publicUrls[row.id];
      const preview = url
        ? '<video muted playsinline preload="metadata" data-vl-preview src="' + escapeHtml(url) + '"></video>'
        : '<div class="video-library__placeholder"><span>▶</span></div>';
      const action = isDraft
        ? '<button type="button" class="video-library__open" data-vl-draft="' + escapeHtml(row.id) + '" aria-label="Reprendre le brouillon"></button>'
        : row.moderation_status === "published"
          ? '<button type="button" class="video-library__open" data-vl-open="' + escapeHtml(row.id) + '" aria-label="Voir la vidéo"></button>'
          : '<button type="button" class="video-library__open" data-vl-status="' + escapeHtml(row.id) + '" aria-label="État de la vidéo"></button>';
      return '<article class="video-library__tile">' + preview + action +
        (status ? '<span class="video-library__status">' + escapeHtml(status) + '</span>' : '') +
        '<span class="video-library__views">◉ ' + (isDraft ? "Brouillon" : Number(row.views || 0).toLocaleString("fr-FR") + (Number(row.views) > 1 ? " vues" : " vue")) + '</span>' +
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
          if (!draft || draft.userId !== S.user.id || !draft.file) return toast("Le fichier du brouillon n’est plus disponible sur cet appareil.");
          window.__VALEX_VIDEO_DRAFT_RESTORE__ = draft;
          publishVideo();
        } catch (error) {
          console.warn("[VAlex] reprise brouillon", error);
          toast("Impossible d’ouvrir ce brouillon. Le fichier n’a pas été supprimé.");
        }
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
  V.profile = async function videoExperienceProfile(id) {
    const result = await originalProfile.call(this, id);
    if (!id || id === "me") {
      const actions = SELECT("#view .profile-actions");
      if (actions && !SELECT("[data-open-video-library]", actions)) {
        actions.insertAdjacentHTML("afterbegin",
          '<a class="btn btn--wide" data-open-video-library href="#/videos/published">Mes vidéos · Brouillons · Enregistrées</a>');
      }
    }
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