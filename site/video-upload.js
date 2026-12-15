/* VAlex — téléversement vidéo avec progression réelle et notifications système. */
(() => {
  "use strict";
  if (window.__VALEX_VIDEO_UPLOAD_PROGRESS__) return;
  window.__VALEX_VIDEO_UPLOAD_PROGRESS__ = true;

  const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
  const NOTIFICATION_TAG = "valex-video-upload";
  let activeUpload = null;

  function formatBytes(value) {
    const bytes = Math.max(0, Number(value) || 0);
    if (bytes >= 1024 * 1024) {
      return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024)) + " Mo";
    }
    if (bytes >= 1024) {
      return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(bytes / 1024) + " Ko";
    }
    return bytes + " octets";
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 1) return "moins d’une seconde";
    const value = Math.ceil(seconds);
    if (value < 60) return value + " s";
    const minutes = Math.floor(value / 60);
    const rest = value % 60;
    return minutes + " min" + (rest ? " " + rest + " s" : "");
  }

  function makeAbortError() {
    const error = new Error("Téléversement annulé.");
    error.name = "AbortError";
    return error;
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function createTracker(file) {
    const host = makeElement("div", "vx-video-upload-host");
    host.id = "vxVideoUpload";
    host.setAttribute("role", "status");
    host.setAttribute("aria-live", "polite");

    const card = makeElement("section", "vx-video-upload-card");
    const ring = makeElement("div", "vx-video-upload-ring");
    ring.setAttribute("role", "progressbar");
    ring.setAttribute("aria-label", "Progression du téléversement vidéo");
    ring.setAttribute("aria-valuemin", "0");
    ring.setAttribute("aria-valuemax", "100");
    ring.setAttribute("aria-valuenow", "0");
    const ringValue = makeElement("span", "", "0%");
    ring.appendChild(ringValue);

    const content = makeElement("div", "vx-video-upload-content");
    const header = makeElement("div", "vx-video-upload-header");
    const title = makeElement("strong", "", "Envoi de votre vidéo");
    const collapse = makeElement("button", "vx-video-upload-iconbtn", "−");
    collapse.type = "button";
    collapse.setAttribute("aria-label", "Réduire la progression");
    collapse.setAttribute("aria-expanded", "true");
    header.append(title, collapse);

    const filename = makeElement("div", "vx-video-upload-filename", file.name || "Vidéo sélectionnée");
    const track = makeElement("div", "vx-video-upload-track");
    const fill = makeElement("span", "vx-video-upload-fill");
    track.appendChild(fill);
    const status = makeElement("div", "vx-video-upload-status", "Préparation de l’envoi sécurisé…");
    const details = makeElement("div", "vx-video-upload-details", "0% · " + formatBytes(0) + " / " + formatBytes(file.size));

    const actions = makeElement("div", "vx-video-upload-actions");
    const notificationButton = makeElement("button", "vx-video-upload-notify", "Activer les notifications");
    notificationButton.type = "button";
    const cancelButton = makeElement("button", "vx-video-upload-cancel", "Annuler l’envoi");
    cancelButton.type = "button";
    actions.append(notificationButton, cancelButton);
    content.append(header, filename, track, status, details, actions);
    card.append(ring, content);
    host.appendChild(card);
    document.body.appendChild(host);

    const state = {
      file,
      xhr: null,
      cancelled: false,
      loaded: 0,
      percent: 0,
      speed: 0,
      lastLoaded: 0,
      lastAt: Date.now(),
      lastNotificationPercent: -5,
      lastNotificationAt: 0,
      notificationQueue: Promise.resolve(),
      removeTimer: null,
      root: host,
      ring,
      ringValue,
      fill,
      status,
      details,
      cancelButton,
      notificationButton,
      setStatus(message) {
        if (host.isConnected) status.textContent = message;
      },
      render(loaded, forceNotification) {
        const total = file.size || 1;
        const safeLoaded = Math.min(total, Math.max(0, Number(loaded) || 0));
        const now = Date.now();
        const elapsed = Math.max(1, now - state.lastAt);
        const delta = Math.max(0, safeLoaded - state.lastLoaded);
        if (delta > 0) {
          const sample = (delta * 1000) / elapsed;
          state.speed = state.speed ? state.speed * 0.68 + sample * 0.32 : sample;
        }
        state.lastLoaded = safeLoaded;
        state.lastAt = now;
        state.loaded = safeLoaded;
        state.percent = Math.min(100, Math.floor((safeLoaded / total) * 100));
        ring.style.setProperty("--vx-upload-angle", (state.percent * 3.6) + "deg");
        ring.setAttribute("aria-valuenow", String(state.percent));
        ringValue.textContent = state.percent + "%";
        fill.style.width = state.percent + "%";

        const speedText = state.speed > 0 ? " · " + formatBytes(state.speed) + "/s" : "";
        const etaText = state.speed > 0 && safeLoaded < total
          ? " · reste ~" + formatTime((total - safeLoaded) / state.speed)
          : "";
        details.textContent = state.percent + "% · " + formatBytes(safeLoaded) + " / " + formatBytes(total) + speedText + etaText;

        if (forceNotification || state.percent >= state.lastNotificationPercent + 5 || now - state.lastNotificationAt >= 1300) {
          state.notify(forceNotification);
        }
      },
      notify(force) {
        if (!("Notification" in window) || Notification.permission !== "granted") return;
        const now = Date.now();
        if (!force && state.percent < state.lastNotificationPercent + 5 && now - state.lastNotificationAt < 1300) return;
        state.lastNotificationPercent = state.percent;
        state.lastNotificationAt = now;

        const percent = state.percent;
        const body = percent >= 100
          ? "100 % — envoi terminé. Contrôle automatique en cours."
          : percent + " % — " + formatBytes(state.loaded) + " sur " + formatBytes(file.size) +
            (state.speed > 0 ? " · " + formatBytes(state.speed) + "/s" : "");
        state.notificationQueue = state.notificationQueue.then(async () => {
          if (!("serviceWorker" in navigator)) return;
          const registration = await navigator.serviceWorker.getRegistration() || await navigator.serviceWorker.ready;
          if (!registration || typeof registration.showNotification !== "function") return;
          await registration.showNotification("VAlex — Envoi vidéo", {
            body,
            icon: "/icon-192.png",
            badge: "/favicon-32.png",
            tag: NOTIFICATION_TAG,
            renotify: false,
            silent: true,
            timestamp: now,
            data: { url: window.location.origin + "/#/videos" }
          });
        }).catch(() => {});
      },
      complete() {
        card.classList.add("is-complete");
        state.render(file.size, true);
        state.setStatus("Envoi terminé — contrôle automatique de la vidéo…");
        cancelButton.hidden = true;
        notificationButton.hidden = true;
        clearTimeout(state.removeTimer);
        state.removeTimer = setTimeout(() => host.remove(), 7000);
      },
      fail(error) {
        card.classList.add("is-error");
        cancelButton.hidden = true;
        notificationButton.hidden = true;
        const cancelled = state.cancelled || (error && error.name === "AbortError");
        state.setStatus(cancelled
          ? "Envoi annulé — nettoyage du fichier temporaire."
          : "Envoi interrompu. Vérifiez la connexion puis réessayez.");
        clearTimeout(state.removeTimer);
        state.removeTimer = setTimeout(() => host.remove(), 10000);
      }
    };

    collapse.addEventListener("click", () => {
      const collapsed = host.classList.toggle("is-collapsed");
      collapse.textContent = collapsed ? "+" : "−";
      collapse.setAttribute("aria-expanded", collapsed ? "false" : "true");
      collapse.setAttribute("aria-label", collapsed ? "Afficher la progression" : "Réduire la progression");
    });

    cancelButton.addEventListener("click", () => {
      if (state.cancelled) return;
      state.cancelled = true;
      cancelButton.disabled = true;
      cancelButton.textContent = "Annulation…";
      state.setStatus("Annulation du transfert…");
      if (state.xhr) state.xhr.abort();
    });

    if (!("Notification" in window) || Notification.permission !== "default") {
      notificationButton.hidden = true;
    } else {
      notificationButton.addEventListener("click", async () => {
        if (!("Notification" in window)) return;
        notificationButton.disabled = true;
        try {
          const permission = await Notification.requestPermission();
          notificationButton.hidden = true;
          if (permission === "granted") {
            state.lastNotificationPercent = -5;
            state.lastNotificationAt = 0;
            state.notify(true);
          } else {
            state.setStatus("Les alertes système ne sont pas autorisées. La progression reste visible ici.");
          }
        } catch (_) {
          notificationButton.disabled = false;
        }
      });
    }

    return state;
  }

  // Remplace la fonction globale existante sans modifier le flux métier ni le Worker R2.
  window.VAlexVideoUploadWithProgress = async function uploadR2VideoWithProgress(file, kind, id) {
    if (activeUpload) throw new Error("Un téléversement vidéo est déjà en cours.");
    if (!file || !Number.isFinite(file.size) || file.size <= 0) throw new Error("Fichier vidéo vide ou invalide.");
    if (file.size > MAX_VIDEO_BYTES) throw new Error("Vidéo trop lourde : 30 Mo maximum.");
    if (!/^video\/(mp4|webm|quicktime)$/i.test(file.type || "")) throw new Error("Format vidéo non pris en charge. Utilisez MP4, WebM ou MOV.");
    if (!["asset", "post"].includes(kind) || !id) throw new Error("Référence de téléversement vidéo invalide.");

    const tracker = createTracker(file);
    activeUpload = tracker;
    try {
      const supabaseClient = window.sb;
      if (!supabaseClient || !supabaseClient.auth || typeof supabaseClient.auth.getSession !== "function") {
        throw new Error("La session VAlex est indisponible. Rechargez la page et reconnectez-vous.");
      }
      const { data, error } = await supabaseClient.auth.getSession();
      if (error) throw error;
      const token = data && data.session && data.session.access_token;
      if (!token) throw new Error("Votre session a expiré. Reconnectez-vous avant d’envoyer la vidéo.");
      if (tracker.cancelled) throw makeAbortError();

      tracker.setStatus("Connexion à notre stockage sécurisé…");
      tracker.render(0, true);

      const result = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        tracker.xhr = xhr;
        xhr.open("POST", "/api/media/video/upload", true);
        xhr.setRequestHeader("Authorization", "Bearer " + token);
        xhr.setRequestHeader("Content-Type", file.type);
        xhr.setRequestHeader("X-File-Size", String(file.size));
        xhr.setRequestHeader("X-Media-Kind", kind);
        xhr.setRequestHeader("X-Media-Id", id);

        xhr.upload.addEventListener("progress", (event) => {
          const loaded = event.lengthComputable ? event.loaded : Math.min(file.size, event.loaded);
          tracker.setStatus("Téléversement vers notre stockage sécurisé…");
          tracker.render(loaded, false);
        });

        xhr.addEventListener("load", () => {
          let payload = {};
          try { payload = JSON.parse(xhr.responseText || "{}"); } catch (_) {}
          if (xhr.status < 200 || xhr.status >= 300) {
            const error = new Error(payload.error || "Le stockage sécurisé ne répond pas correctement (" + xhr.status + ").");
            error.status = xhr.status;
            reject(error);
            return;
          }
          tracker.render(file.size, true);
          resolve(payload);
        });

        xhr.addEventListener("error", () => reject(new Error("Connexion interrompue pendant l’envoi. Vérifiez internet puis réessayez.")));
        xhr.addEventListener("timeout", () => reject(new Error("Le réseau met trop de temps à répondre. Réessayez avec une connexion plus stable.")));
        xhr.addEventListener("abort", () => reject(makeAbortError()));
        if (tracker.cancelled) {
          reject(makeAbortError());
          return;
        }
        try {
          xhr.send(file);
        } catch (error) {
          reject(error);
        }
      });
      tracker.complete();
      return result;
    } catch (error) {
      tracker.fail(error);
      throw error;
    } finally {
      if (activeUpload === tracker) activeUpload = null;
    }
  };
})();