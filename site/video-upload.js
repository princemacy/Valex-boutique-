/* VAlex — téléversement vidéo avec progression réelle et notifications système. */
(() => {
  "use strict";
  if (window.__VALEX_VIDEO_UPLOAD_PROGRESS__) return;
  window.__VALEX_VIDEO_UPLOAD_PROGRESS__ = true;

  const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
  const UPLOAD_IDLE_TIMEOUT_MS = 180000;
  const NOTIFICATION_TAG = "valex-video-upload";
  let activeUpload = null;
  const uploadTrackers = new Map();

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

  function uploadFailureMessage(error) {
    const status = Number(error && error.status) || 0;
    const code = String(error && error.code || "")
      .trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 64);
    const messages = {
      r2_not_configured: "Le stockage vidéo de VAlex n’est pas disponible pour le moment.",
      origin_not_allowed: "Le serveur a refusé cette requête du site. Actualisez la page et réessayez.",
      session_required: "Votre session VAlex a expiré. Reconnectez-vous puis recommencez.",
      invalid_video_reference: "La référence de cette publication n’est plus valide. Relancez la publication.",
      video_record_not_found: "Le serveur n’a pas retrouvé la publication vidéo à compléter. Relancez la publication.",
      video_owner_or_path_invalid: "Le serveur n’a pas pu valider cette publication. Rechargez la page et recommencez.",
      unsupported_video_type: "Le format vidéo n’est pas accepté. Utilisez MP4, WebM ou MOV.",
      video_extension_mismatch: "L’extension du fichier ne correspond pas à son format vidéo.",
      video_size_invalid: "La taille du fichier vidéo est invalide ou dépasse 30 Mo.",
      video_size_exceeded: "La vidéo dépasse la limite de 30 Mo.",
      video_claim_invalid: "La réservation du fichier vidéo n’est plus valide. Relancez la publication.",
      video_post_not_pending: "Cette publication n’est plus en attente d’envoi. Relancez une nouvelle publication.",
      video_already_uploaded: "Le serveur indique que cette vidéo a déjà été transmise. Actualisez le fil avant de recommencer.",
      video_size_mismatch: "Le serveur n’a pas reçu exactement le fichier sélectionné. Réessayez avec le même fichier.",
      video_body_missing: "Le serveur n’a reçu aucun contenu vidéo.",
      r2_upload_failed: "Le stockage VAlex n’a pas réussi à enregistrer la vidéo. Le transfert a atteint le serveur, mais l’enregistrement a échoué.",
      upload_confirmation_invalid: "Le serveur n’a pas confirmé l’enregistrement de la vidéo."
    };
    if (code && messages[code]) {
      return messages[code] + (status ? " (HTTP " + status + ", code " + code + ")." : "");
    }
    if (status) {
      return "Le serveur n’a pas confirmé l’enregistrement de la vidéo (HTTP " + status +
        (code ? ", code " + code : "") +
        "). Ce n’est pas nécessairement un problème de connexion Internet. Réessayez ou transmettez ce code à l’assistance.";
    }
    if (error && error.name === "NetworkError") {
      return "La connexion a été interrompue avant la confirmation du serveur. La vidéo n’est pas confirmée comme enregistrée ; vérifiez votre connexion puis réessayez.";
    }
    if (error && error.name === "TimeoutError") {
      return error.message || "Le serveur n’a pas répondu à temps. Réessayez.";
    }
    if (error && error.message) {
      return "Une erreur technique a interrompu l’envoi : " + String(error.message).slice(0, 180);
    }
    return "Une erreur technique a interrompu l’envoi. Réessayez.";
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  let feedButtonRestoreTimer = null;

  function updateFeedButton(percent, mode) {
    const button = document.getElementById("vAdd");
    if (!button) return;
    if (!button.classList.contains("vx-video-upload-active")) {
      button.dataset.vxUploadOriginal = button.innerHTML;
      button.dataset.vxUploadLabel = button.getAttribute("aria-label") || "Publier une vidéo";
    }
    const value = Math.max(0, Math.min(100, Math.floor(Number(percent) || 0)));
    const complete = mode === "complete";
    const failed = mode === "error";
    const pending = mode === "pending";
    const label = complete ? "✓" : failed ? "!" : pending ? "…" : value + "%";
    button.innerHTML = '<span class="vx-video-upload-button-ring" role="progressbar" aria-label="Progression du téléversement vidéo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + value + '" style="--vx-upload-angle:' + (value * 3.6) + 'deg"><span>' + label + '</span></span>';
    button.classList.add("vx-video-upload-active");
    button.classList.toggle("vx-video-upload-button-complete", complete);
    button.classList.toggle("vx-video-upload-button-error", failed);
    button.classList.toggle("vx-video-upload-button-pending", pending);
    button.disabled = mode === "uploading";
    button.setAttribute("aria-busy", mode === "uploading" ? "true" : "false");
    button.setAttribute("aria-label", complete ? "Vidéo publiée" : failed ? "Échec de la publication vidéo" : pending ? "Vidéo conservée en attente" : "Téléversement vidéo : " + value + " pour cent");
  }

  function restoreFeedButton() {
    const button = document.getElementById("vAdd");
    if (!button) return;
    if (button.dataset.vxUploadOriginal) button.innerHTML = button.dataset.vxUploadOriginal;
    button.classList.remove("vx-video-upload-active", "vx-video-upload-button-complete", "vx-video-upload-button-error", "vx-video-upload-button-pending");
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.setAttribute("aria-label", button.dataset.vxUploadLabel || "Publier une vidéo");
    delete button.dataset.vxUploadOriginal;
    delete button.dataset.vxUploadLabel;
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
    const dismissButton = makeElement("button", "vx-video-upload-iconbtn vx-video-upload-dismiss", "×");
    dismissButton.type = "button";
    dismissButton.hidden = true;
    dismissButton.setAttribute("aria-label", "Fermer le résultat de la publication");
    header.append(title, collapse, dismissButton);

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
        updateFeedButton(state.percent, "uploading");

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
        card.classList.remove("is-error");
        card.classList.add("is-pending");
        state.render(file.size, true);
        updateFeedButton(100, "pending");
        clearTimeout(feedButtonRestoreTimer);
        feedButtonRestoreTimer = setTimeout(restoreFeedButton, 1800);
        state.setStatus("Vidéo reçue — contrôle automatique en cours…");
        cancelButton.hidden = true;
        notificationButton.hidden = true;
        dismissButton.hidden = true;
        clearTimeout(state.removeTimer);
      },
      finish(message, mode) {
        clearTimeout(state.removeTimer);
        card.classList.remove("is-complete", "is-error", "is-pending");
        card.classList.add(mode === "success" ? "is-complete" : mode === "error" ? "is-error" : "is-pending");
        state.setStatus(message || "Le statut de la vidéo est disponible dans votre fil.");
        details.textContent = mode === "success" ? "Publication terminée." :
          mode === "error" ? "La vidéo n'a pas été publiée." :
          "La vidéo est conservée privée en attente d'une reprise.";
        cancelButton.hidden = true;
        notificationButton.hidden = true;
        dismissButton.hidden = false;
        updateFeedButton(state.percent, mode === "success" ? "complete" : mode === "error" ? "error" : "pending");
        clearTimeout(feedButtonRestoreTimer);
        feedButtonRestoreTimer = setTimeout(restoreFeedButton, 1800);
      },
      dismiss() {
        clearTimeout(state.removeTimer);
        if (state.mediaId) uploadTrackers.delete(String(state.mediaId));
        host.remove();
      },
      fail(error) {
        card.classList.add("is-error");
        cancelButton.hidden = true;
        notificationButton.hidden = true;
        dismissButton.hidden = false;
        const cancelled = state.cancelled || (error && error.name === "AbortError");
        updateFeedButton(state.percent, "error");
        clearTimeout(feedButtonRestoreTimer);
        feedButtonRestoreTimer = setTimeout(restoreFeedButton, 3000);
        state.setStatus(cancelled ? "Envoi annulé — le brouillon reste privé." : uploadFailureMessage(error));
        clearTimeout(state.removeTimer);
      }
    };

    collapse.addEventListener("click", () => {
      const collapsed = host.classList.toggle("is-collapsed");
      collapse.textContent = collapsed ? "+" : "−";
      collapse.setAttribute("aria-expanded", collapsed ? "false" : "true");
      collapse.setAttribute("aria-label", collapsed ? "Afficher la progression" : "Réduire la progression");
    });
    dismissButton.addEventListener("click", () => state.dismiss());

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

  async function persistPostRecoveryDraft(file, id, contentType) {
    if (!file || !id || !window.VAlexVideoDraftStore || typeof window.VAlexVideoDraftStore.put !== "function") return false;
    const app = window.VAlexVideoApp;
    const state = app && typeof app.getState === "function" ? app.getState() : null;
    const userId = state && state.user && state.user.id;
    if (!userId) return false;
    await window.VAlexVideoDraftStore.put(String(id), {
      id: String(id), serverPostId: String(id), recoveryUpload: true, userId,
      fileName: String(file.name || "video").slice(0, 180), mimeType: String(contentType || file.type || "").toLowerCase(),
      fileSize: Number(file.size) || 0, createdAt: new Date().toISOString(), file
    });
    return true;
  }

  window.VAlexVideoUploadStatus = async function getVideoUploadStatus(postId) {
    const app = window.VAlexVideoApp;
    const client = app && typeof app.getSupabase === "function" ? app.getSupabase() : null;
    if (!client || !client.auth || typeof client.auth.getSession !== "function") throw new Error("La session VAlex est indisponible. Rechargez la page et reconnectez-vous.");
    const { data, error } = await client.auth.getSession();
    const token = data && data.session && data.session.access_token;
    if (error || !token) throw new Error("Votre session a expiré. Reconnectez-vous puis réessayez.");
    const response = await fetch("/api/media/video/status", { method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ postId: String(postId || "") }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { const failure = new Error(result.error || "Le statut du fichier vidéo n’a pas pu être vérifié."); failure.status = response.status; failure.code = result.error || ""; throw failure; }
    if (!result || typeof result.uploaded !== "boolean") throw new Error("Le serveur n’a pas fourni une confirmation valide du stockage vidéo.");
    return result;
  };
  window.VAlexVideoUploadFinish = function finishVideoUpload(mediaId, message, mode) {
    const tracker = uploadTrackers.get(String(mediaId || ""));
    if (!tracker) return false;
    tracker.finish(message, mode === "success" || mode === "error" ? mode : "pending");
    return true;
  };

  // Remplace la fonction globale existante sans modifier le flux métier ni le Worker R2.
  window.VAlexVideoUploadWithProgress = async function uploadR2VideoWithProgress(file, kind, id, options) {
    if (activeUpload) throw new Error("Un téléversement vidéo est déjà en cours.");
    if (!file || !Number.isFinite(file.size) || file.size <= 0) throw new Error("Fichier vidéo vide ou invalide.");
    if (file.size > MAX_VIDEO_BYTES) throw new Error("Vidéo trop lourde : 30 Mo maximum.");
    const contentType = String(options && options.mimeType || file.type || "").toLowerCase().split(";")[0].trim();
    if (!["video/mp4", "video/webm", "video/quicktime"].includes(contentType)) throw new Error("Format vidéo non pris en charge. Utilisez MP4, WebM ou MOV.");
    if (!["asset", "post"].includes(kind) || !id) throw new Error("Référence de téléversement vidéo invalide.");

    if (kind === "post") {
      try { await persistPostRecoveryDraft(file, id, contentType); }
      catch (draftError) { console.warn("[VAlex] copie locale de reprise vidéo indisponible", draftError); }
    }
    const tracker = createTracker(file);
    tracker.mediaId = String(id);
    uploadTrackers.set(String(id), tracker);
    activeUpload = tracker;
    try {
      const videoApp = window.VAlexVideoApp;
      const supabaseClient = videoApp && typeof videoApp.getSupabase === "function"
        ? videoApp.getSupabase()
        : window.sb;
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
        let idleTimer = null;
        let idleTimedOut = false;
        const clearIdleTimer = () => {
          if (idleTimer !== null) {
            window.clearTimeout(idleTimer);
            idleTimer = null;
          }
        };
        const resetIdleTimer = () => {
          clearIdleTimer();
          idleTimer = window.setTimeout(() => {
            idleTimedOut = true;
            if (xhr.readyState !== XMLHttpRequest.DONE) xhr.abort();
          }, UPLOAD_IDLE_TIMEOUT_MS);
        };

        xhr.open("POST", "/api/media/video/upload", true);
        xhr.timeout = 0;
        xhr.setRequestHeader("Authorization", "Bearer " + token);
        xhr.setRequestHeader("Content-Type", contentType);
        xhr.setRequestHeader("X-File-Size", String(file.size));
        xhr.setRequestHeader("X-Media-Kind", kind);
        xhr.setRequestHeader("X-Media-Id", id);

        xhr.upload.addEventListener("loadstart", resetIdleTimer);
        xhr.upload.addEventListener("progress", (event) => {
          resetIdleTimer();
          const loaded = event.lengthComputable ? event.loaded : Math.min(file.size, event.loaded);
          tracker.setStatus(loaded >= file.size
            ? "Transfert terminé. Attente de la confirmation du serveur…"
            : "Téléversement vers notre stockage sécurisé…");
          tracker.render(loaded, false);
        });

        xhr.upload.addEventListener("load", () => {
          resetIdleTimer();
          tracker.setStatus("Transfert terminé. Le serveur confirme l’enregistrement…");
        });
        xhr.addEventListener("progress", resetIdleTimer);
        xhr.addEventListener("load", () => {
          clearIdleTimer();
          let payload = {};
          try { payload = JSON.parse(xhr.responseText || "{}"); } catch (_) {}
          if (xhr.status < 200 || xhr.status >= 300) {
            const error = new Error("Le serveur a refusé l’envoi.");
            error.status = xhr.status;
            error.code = typeof payload.error === "string" ? payload.error : "";
            reject(error);
            return;
          }
          if (!payload || typeof payload.key !== "string" ||
              Number(payload.size) !== file.size || payload.visibility !== "private") {
            const error = new Error("Le serveur n’a pas fourni une confirmation valide du stockage.");
            error.status = xhr.status;
            error.code = "upload_confirmation_invalid";
            reject(error);
            return;
          }
          tracker.setStatus("Fichier enregistré. Préparation du contrôle automatique…");
          tracker.render(file.size, true);
          resolve(payload);
        });

        xhr.addEventListener("error", () => {
          clearIdleTimer();
          const error = new Error("La connexion réseau a été interrompue avant la réponse du serveur.");
          error.name = "NetworkError";
          reject(error);
        });
        xhr.addEventListener("timeout", () => {
          clearIdleTimer();
          const error = new Error("Le serveur n’a pas confirmé l’enregistrement avant la fin du délai.");
          error.name = "TimeoutError";
          reject(error);
        });
        xhr.addEventListener("abort", () => {
          clearIdleTimer();
          if (idleTimedOut) {
            const error = new Error("Aucune progression n’a été détectée pendant 3 minutes. Vérifiez la connexion puis réessayez.");
            error.name = "TimeoutError";
            reject(error);
            return;
          }
          reject(makeAbortError());
        });
        xhr.addEventListener("loadend", clearIdleTimer);
        if (tracker.cancelled) {
          reject(makeAbortError());
          return;
        }
        try {
          resetIdleTimer();
          xhr.send(file);
        } catch (error) {
          clearIdleTimer();
          reject(error);
        }
      });
      tracker.complete();
      if (kind === "post" && window.VAlexVideoDraftStore && typeof window.VAlexVideoDraftStore.remove === "function") {
        try { await window.VAlexVideoDraftStore.remove(String(id)); }
        catch (draftError) { console.warn("[VAlex] nettoyage de la copie locale après confirmation R2", draftError); }
      }
      return result;
    } catch (error) {
      tracker.fail(error);
      throw error;
    } finally {
      if (activeUpload === tracker) activeUpload = null;
    }
  };
})();