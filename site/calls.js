const FUNCTION_NAME = "valex-calls";
const CALL_POLL_MS = 3500;
const HEARTBEAT_MS = 15000;
const STATE_POLL_MS = 2500;
const SDK = {
  realtimekit: "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit@2.2.0/dist/browser.js",
  realtimekitUi: "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit-ui@2.0.3/loader/index.es2017.js",
  livekit: "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.min.js",
  agora: "https://download.agora.io/sdk/release/AgoraRTC_N-4.24.10.js",
};

let app = null;
let sb = null;
let userId = null;
let activeCall = null;
let incomingCallId = null;
let incomingPending = false;
let overlay = null;
let providerSession = null;
let providerVersion = 0;
let incomingTimer = null;
let authListenerAttached = false;
let stateTimer = null;
let heartbeatTimer = null;
let isJoining = false;
let isEnding = false;
let isMuted = false;
let isCameraOff = false;
let isSpeakerOn = false;
let isDataSaver = true;
let cameraFacingMode = "user";
let previousSpeakerDeviceId = null;
let callNotificationChannel = null;
let callNotificationChannelUserId = null;
let latestState = null;
const scriptLoads = new Map();

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch]));
const statusLabel = (status) => ({
  ringing: "Appel en cours de sonnerie",
  accepted: "Connexion des participants",
  active: "En appel",
  switching: "Reconnexion avec un autre fournisseur",
  ended: "Appel terminé",
  declined: "Appel refusé",
  missed: "Appel manqué",
  failed: "Appel interrompu",
}[status] || "Connexion");

function style() {
  if (document.getElementById("valex-call-style")) return;
  const css = [
    ".vchat2-call-button svg{width:17px;height:17px;display:block}.vchat2-call-button{color:#b89451;border-color:rgba(184,148,81,.35)}.vchat2-call-button:disabled{opacity:.45;cursor:wait}",
    ".valex-call-layer{position:fixed;inset:0;z-index:2147483000;background:#09090d;color:#f7f1e6;display:flex;align-items:center;justify-content:center;padding:env(safe-area-inset-top) 14px env(safe-area-inset-bottom);font-family:inherit}",
    ".valex-call-panel{width:min(100%,720px);height:min(92dvh,900px);background:#111117;border:1px solid rgba(202,165,93,.28);border-radius:24px;box-shadow:0 24px 90px #000a;display:flex;flex-direction:column;overflow:hidden}",
    ".valex-call-top{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid #ffffff16;gap:12px}",
    ".valex-call-brand{font-size:11px;letter-spacing:.17em;color:#c9a45d;font-weight:800}.valex-call-status{font-size:13px;color:#ddd3c2;margin-top:4px}",
    ".valex-call-stage{position:relative;flex:1;min-height:220px;background:radial-gradient(ellipse at 50% 20%,#292337,#111117 65%);display:flex;align-items:center;justify-content:center;overflow:hidden}",
    ".valex-call-stage video{width:100%;height:100%;object-fit:cover}.valex-call-avatar{width:112px;height:112px;border-radius:50%;background:#2a2631;border:2px solid #c9a45d;display:flex;align-items:center;justify-content:center;font-size:38px;font-weight:700;color:#f7f1e6}",
    ".valex-call-stage-name{position:absolute;bottom:18px;left:0;right:0;text-align:center;font-weight:700;text-shadow:0 2px 8px #000}",
    ".valex-call-controls{display:flex;justify-content:center;align-items:center;gap:12px;flex-wrap:wrap;padding:20px 14px 22px;background:#111117}",
    ".valex-call-control{position:relative;border:1px solid #ffffff22;background:#25232c;color:#f7f1e6;border-radius:50%;width:58px;height:58px;font-size:19px;display:flex;align-items:center;justify-content:center;cursor:pointer}",
    ".valex-call-control:disabled{opacity:.45;cursor:wait}.valex-call-control.is-on{background:#2d5d4a;border-color:#4f9876}",
    ".valex-call-control small{position:absolute;margin-top:82px;font-size:10px;color:#d7cbb9;white-space:nowrap}.valex-call-control.is-off{background:#6a3338;border-color:#9d555c}",
    ".valex-call-control.is-end{background:#b52f3b;border-color:#db5963;width:66px;height:66px}",
    ".valex-call-note{font-size:12px;color:#bdb4a7;text-align:center;padding:0 16px 18px}",
    ".valex-call-close{border:0;background:transparent;color:#e5dac7;font-size:26px;line-height:1;cursor:pointer}",
    ".valex-call-incoming-actions{display:flex;justify-content:center;gap:16px;padding:20px}.valex-call-accept{background:#247a58;color:#fff;border:0;border-radius:999px;padding:14px 24px;font-weight:800}.valex-call-decline{background:#b52f3b;color:#fff;border:0;border-radius:999px;padding:14px 24px;font-weight:800}",
    ".valex-call-library{width:100%;height:100%;min-height:300px}.valex-call-library rtk-meeting{display:block;width:100%;height:100%;min-height:300px}",
    ".valex-call-local{position:absolute;right:14px;top:14px;width:min(28%,130px);aspect-ratio:3/4;border:1px solid #c9a45d;border-radius:14px;overflow:hidden;background:#222;z-index:2}.valex-call-local video{width:100%;height:100%;object-fit:cover}",
    "@media(max-width:520px){.valex-call-layer{padding:0}.valex-call-panel{height:100dvh;width:100%;border-radius:0;border:0}.valex-call-top{padding-top:max(14px,env(safe-area-inset-top))}.valex-call-controls{padding-bottom:max(24px,env(safe-area-inset-bottom))}}",
  ].join("");
  const node = document.createElement("style");
  node.id = "valex-call-style";
  node.textContent = css;
  document.head.appendChild(node);
}

function appContext() {
  if (!app && window.VAlexVideoApp) app = window.VAlexVideoApp;
  if (!sb && app?.getSupabase) sb = app.getSupabase();
  const state = app?.getState ? app.getState() : null;
  if (state?.user?.id) userId = state.user.id;
  return { state, sb, userId };
}

async function waitForSupabase() {
  for (let i = 0; i < 60; i += 1) {
    const context = appContext();
    if (context.sb) {
      sb = context.sb;
      attachAuthListener();
    }
    if (context.sb && context.userId) return context;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return appContext();
}

async function api(action, payload = {}) {
  const context = appContext();
  if (!context.sb) throw new Error("Service VAlex indisponible.");
  const { data, error } = await context.sb.functions.invoke(FUNCTION_NAME, {
    body: { action, ...payload },
  });
  if (error) {
    let details = data;
    const response = error.context;
    if ((!details || typeof details !== "object") && response && typeof response.clone === "function") {
      details = await response.clone().json().catch(() => null);
    }
    const message = details?.error || error.message || "call_service_unavailable";
    throw new Error(message);
  }
  if (data?.error) throw new Error(data.error);
  return data || {};
}

function toast(message) {
  try {
    const context = appContext();
    if (app?.toast) app.toast(message);
    else console.info("[VAlex calls]", message);
  } catch (_) {}
}

function ensureOverlay() {
  if (overlay && overlay.isConnected) return overlay;
  style();
  overlay = document.createElement("div");
  overlay.className = "valex-call-layer";
  overlay.id = "valexCallLayer";
  overlay.hidden = true;
  overlay.innerHTML = [
    '<section class="valex-call-panel" role="dialog" aria-modal="true" aria-labelledby="valexCallTitle">',
      '<header class="valex-call-top"><div><div class="valex-call-brand">VALEX · APPELS PRIVÉS</div><div id="valexCallStatus" class="valex-call-status">Connexion</div></div>',
      '<button class="valex-call-close" id="valexCallClose" type="button" aria-label="Fermer">×</button></header>',
      '<div class="valex-call-stage" id="valexCallStage"><div class="valex-call-avatar" id="valexCallAvatar">V</div><div class="valex-call-stage-name" id="valexCallName"></div></div>',
      '<div id="valexCallNote" class="valex-call-note" aria-live="polite">Les appels sont protégés par les contrôles de VAlex.</div>',
      '<div id="valexCallControls" class="valex-call-controls"></div>',
    '</section>',
  ].join("");
  document.body.appendChild(overlay);
  overlay.querySelector("#valexCallClose").addEventListener("click", () => {
    if (activeCall) {
      toast("L’appel continue. Utilisez Terminer pour y mettre fin.");
      return;
    }
    closeOverlay();
  });
  return overlay;
}

function showOverlay(call, mode = "outgoing") {
  activeCall = call;
  const node = ensureOverlay();
  node.hidden = false;
  const peer = call.created_by === userId ? call.target : call.caller;
  const name = peer?.display_name || "Membre VAlex";
  node.querySelector("#valexCallName").textContent = name;
  node.querySelector("#valexCallAvatar").textContent = name.trim().slice(0, 1).toUpperCase() || "V";
  node.querySelector("#valexCallStatus").textContent = mode === "incoming" ? "Appel entrant" : statusLabel(call.status);
  node.querySelector("#valexCallNote").textContent = mode === "incoming"
    ? (call.call_type === "video" ? "Appel vidéo entrant" : "Appel audio entrant")
    : (call.call_type === "video" ? "Appel vidéo VAlex" : "Appel audio VAlex");
  const stage = node.querySelector("#valexCallStage");
  stage.innerHTML = '<div class="valex-call-avatar" id="valexCallAvatar">' +
    escapeHtml(name.trim().slice(0, 1).toUpperCase() || "V") + '</div><div class="valex-call-stage-name" id="valexCallName">' +
    escapeHtml(name) + '</div>';
  renderControls(mode);
}

function updateStatus(label, note) {
  const node = ensureOverlay();
  node.querySelector("#valexCallStatus").textContent = label;
  if (note !== undefined) node.querySelector("#valexCallNote").textContent = note;
}

function renderControls(mode = "active") {
  const node = ensureOverlay();
  const controls = node.querySelector("#valexCallControls");
  if (mode === "incoming") {
    controls.innerHTML = '<div class="valex-call-incoming-actions"><button class="valex-call-accept" id="valexCallAccept">Accepter</button><button class="valex-call-decline" id="valexCallDecline">Refuser</button></div>';
    controls.querySelector("#valexCallAccept").addEventListener("click", acceptIncoming);
    controls.querySelector("#valexCallDecline").addEventListener("click", declineIncoming);
    return;
  }
  controls.innerHTML = [
    '<button class="valex-call-control" type="button" id="valexCallSpeaker" aria-label="Haut-parleur" aria-pressed="false">◖))<small>Haut-parleur</small></button>',
    '<button class="valex-call-control" type="button" id="valexCallMute" aria-label="Microphone" aria-pressed="false">◉<small>Micro</small></button>',
    (activeCall?.call_type === "video" ? '<button class="valex-call-control" type="button" id="valexCallCamera" aria-label="Caméra" aria-pressed="false">▣<small>Caméra</small></button>' : ""),
    (activeCall?.call_type === "video" ? '<button class="valex-call-control" type="button" id="valexCallFlip" aria-label="Retourner la caméra">↻<small>Retourner</small></button>' : ""),
    (activeCall?.call_type === "video" ? '<button class="valex-call-control is-on" type="button" id="valexCallData" aria-label="Économie de données activée" aria-pressed="true">⌁<small>Économie</small></button>' : ""),
    '<button class="valex-call-control is-end" type="button" id="valexCallEnd" aria-label="Terminer l’appel">×<small>Terminer</small></button>',
  ].join("");
  controls.querySelector("#valexCallSpeaker").addEventListener("click", toggleSpeaker);
  controls.querySelector("#valexCallMute").addEventListener("click", toggleMute);
  const camera = controls.querySelector("#valexCallCamera");
  if (camera) camera.addEventListener("click", toggleCamera);
  const flip = controls.querySelector("#valexCallFlip");
  if (flip) flip.addEventListener("click", flipCamera);
  const data = controls.querySelector("#valexCallData");
  if (data) data.addEventListener("click", toggleDataSaver);
  controls.querySelector("#valexCallEnd").addEventListener("click", endCurrentCall);
}

function closeOverlay() {
  if (overlay) overlay.remove();
  overlay = null;
}

function loadScript(src, readyTest) {
  if (readyTest()) return Promise.resolve();
  if (scriptLoads.has(src)) return scriptLoads.get(src);
  const promise = new Promise((resolve, reject) => {
    const existing = Array.from(document.scripts).find((script) => script.src === src);
    const script = existing || document.createElement("script");
    script.onload = () => readyTest() ? resolve() : reject(new Error("SDK indisponible."));
    script.onerror = () => reject(new Error("Chargement du SDK impossible."));
    if (!existing) {
      script.src = src;
      script.async = true;
      script.dataset.valexCallSdk = "1";
      document.head.appendChild(script);
    }
  }).catch((error) => {
    scriptLoads.delete(src);
    throw error;
  });
  scriptLoads.set(src, promise);
  return promise;
}

async function loadRealtimeKitUi() {
  await loadScript(SDK.realtimekit, () => Boolean(window.RealtimeKitClient));
  if (!window.__valexRtkUiReady) {
    const ui = await import(SDK.realtimekitUi);
    await ui.defineCustomElements();
    window.__valexRtkUiReady = true;
  }
}

function attachRemoteVideo(track, stage) {
  const element = track.attach();
  element.autoplay = true;
  element.playsInline = true;
  element.classList.add("valex-call-remote-video");
  stage.appendChild(element);
  return element;
}

async function joinRealtimeKit(credentials, call) {
  await loadRealtimeKitUi();
  const meeting = await window.RealtimeKitClient.init({
    authToken: credentials.auth_token,
    defaults: {
      audio: true,
      video: call.call_type === "video",
      mediaConfiguration: {
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        ...(call.call_type === "video" ? {
          video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 } },
        } : {}),
      },
    },
  });
  providerSession = { provider: "cloudflare_realtimekit", meeting };
  const stage = ensureOverlay().querySelector("#valexCallStage");
  const ui = document.createElement("rtk-meeting");
  ui.id = "valexRealtimeKitMeeting";
  ui.showSetupScreen = false;
  ui.setAttribute("mode", "fill");
  ui.style.width = "100%";
  ui.style.height = "100%";
  stage.innerHTML = "";
  stage.appendChild(ui);
  ui.meeting = meeting;
  await meeting.join();
}

async function joinLiveKit(credentials, call) {
  await loadScript(SDK.livekit, () => Boolean(window.LivekitClient || window.LiveKitClient));
  const LK = window.LivekitClient || window.LiveKitClient;
  if (!LK?.Room) throw new Error("SDK LiveKit indisponible.");
  const room = new LK.Room({ adaptiveStream: true, dynacast: true });
  providerSession = { provider: "livekit", room, LK };
  const stage = ensureOverlay().querySelector("#valexCallStage");
  stage.innerHTML = '<div class="valex-call-local" id="valexCallLocal"></div><div class="valex-call-stage-name" id="valexCallName"></div>';
  room.on(LK.RoomEvent.TrackSubscribed, (track) => {
    if (track.kind === LK.Track.Kind.Video) {
      const element = track.attach();
      element.autoplay = true;
      element.playsInline = true;
      stage.appendChild(element);
    } else {
      const element = track.attach();
      element.autoplay = true;
      element.playsInline = true;
      element.style.display = "none";
      stage.appendChild(element);
    }
  });
  room.on(LK.RoomEvent.TrackUnsubscribed, (track) => {
    for (const el of track.detach()) el.remove();
  });
  await room.connect(credentials.server_url, credentials.token);
  await room.localParticipant.setMicrophoneEnabled(true);
  if (call.call_type === "video") {
    await room.localParticipant.setCameraEnabled(true, {
      facingMode: "user",
      resolution: { width: 320, height: 240, frameRate: 15 },
    });
    const local = document.getElementById("valexCallLocal");
    for (const publication of room.localParticipant.videoTrackPublications.values()) {
      const element = publication.track?.attach();
      if (element && local) {
        element.autoplay = true;
        element.muted = true;
        element.playsInline = true;
        local.appendChild(element);
      }
    }
  }
}

async function joinAgora(credentials, call) {
  await loadScript(SDK.agora, () => Boolean(window.AgoraRTC));
  const agora = window.AgoraRTC;
  if (!agora?.createClient) throw new Error("SDK Agora indisponible.");
  const client = agora.createClient({ mode: "rtc", codec: "vp8" });
  providerSession = { provider: "agora", client, agora, microphone: null, camera: null, remoteAudioTracks: [] };
  const stage = ensureOverlay().querySelector("#valexCallStage");
  stage.innerHTML = '<div class="valex-call-local" id="valexCallLocal"></div><div class="valex-call-stage-name" id="valexCallName"></div>';
  client.on("user-published", async (remote, mediaType) => {
    await client.subscribe(remote, mediaType);
    if (mediaType === "video" && remote.videoTrack) {
      const video = document.createElement("div");
      video.className = "valex-call-remote-video";
      video.style.width = "100%";
      video.style.height = "100%";
      stage.appendChild(video);
      remote.videoTrack.play(video);
    } else if (mediaType === "audio" && remote.audioTrack) {
      remote.audioTrack.play();
      providerSession.remoteAudioTracks.push(remote.audioTrack);
    }
  });
  await client.join(credentials.app_id, credentials.channel, credentials.token, credentials.uid);
  let microphone;
  let camera = null;
  if (call.call_type === "video") {
    microphone = await agora.createMicrophoneAudioTrack();
    camera = await agora.createCameraVideoTrack({
      facingMode: "user",
      encoderConfig: { width: 320, height: 240, frameRate: 15, bitrateMin: 120, bitrateMax: 200 },
      optimizationMode: "motion",
    });
    providerSession.microphone = microphone;
    providerSession.camera = camera;
    camera.play(document.getElementById("valexCallLocal"));
    await client.publish([microphone, camera]);
  } else {
    microphone = await agora.createMicrophoneAudioTrack();
    providerSession.microphone = microphone;
    await client.publish([microphone]);
  }
}

async function leaveProvider() {
  const current = providerSession;
  providerSession = null;
  if (!current) return;
  try {
    if (current.provider === "cloudflare_realtimekit") {
      await current.meeting.leave();
    } else if (current.provider === "livekit") {
      current.room.disconnect(true);
    } else if (current.provider === "agora") {
      current.microphone?.stop();
      current.microphone?.close();
      current.camera?.stop();
      current.camera?.close();
      await current.client.leave();
    }
  } catch (error) {
    console.warn("[VAlex calls] provider cleanup", error);
  }
}

async function joinCurrentProvider() {
  if (!activeCall || isJoining) return;
  isJoining = true;
  updateStatus("Connexion au fournisseur…", "Préparation du microphone et de la caméra.");
  try {
    const response = await api("join", { call_id: activeCall.id });
    if (response.switch?.switched) {
      activeCall = response.switch.call;
      providerVersion = Number(activeCall.provider_session_version);
      await leaveProvider();
      isJoining = false;
      updateStatus("Basculement automatique", "Connexion au fournisseur de secours.");
      return await joinCurrentProvider();
    }
    const credentials = response.credentials;
    if (!credentials) throw new Error("Jeton d’appel indisponible.");
    if (credentials.provider_id === "cloudflare_realtimekit") await joinRealtimeKit(credentials, activeCall);
    else if (credentials.provider_id === "livekit") await joinLiveKit(credentials, activeCall);
    else if (credentials.provider_id === "agora") await joinAgora(credentials, activeCall);
    else throw new Error("Fournisseur d’appel inconnu.");
    providerVersion = Number(credentials.provider_session_version || activeCall.provider_session_version);

    // Confirm only after the provider SDK has successfully joined the media
    // room. Token issuance alone must not start participant-minute accounting.
    const joined = await api("joined", {
      call_id: activeCall.id,
      provider_session_version: providerVersion,
      provider_participant_id: credentials.participant_id || null,
    });
    if (joined.stale_session) {
      await leaveProvider();
      activeCall = joined.call;
      providerVersion = Number(activeCall.provider_session_version);
      isJoining = false;
      updateStatus("Basculement automatique", "Un fournisseur a changé pendant la connexion.");
      return await joinCurrentProvider();
    }
    if (joined.call) activeCall = joined.call;
    if (activeCall.status === "ringing") {
      updateStatus("Sonnerie en cours", "Votre appel est en attente de réponse.");
    } else {
      updateStatus("Appel connecté", "Votre appel est en cours. Terminez-le pour fermer la session.");
    }
    renderControls("active");
  } catch (error) {
    console.error("[VAlex calls] join failed", error);
    const failureCode = String(error?.message || "");
    const failureName = String(error?.name || "");
    const localMediaFailure =
      ["NotAllowedError", "PermissionDeniedError", "NotFoundError", "NotReadableError", "OverconstrainedError", "SecurityError"].includes(failureName) ||
      /permission denied|notallowederror|microphone.*denied|camera.*denied|no device/i.test(failureCode);
    await leaveProvider();
    if (localMediaFailure) {
      const callId = activeCall?.id;
      try { if (callId) await api("end", { call_id: callId }); } catch (_) {}
      activeCall = null;
      clearCallTimers();
      updateStatus("Autorisation média nécessaire", "Autorisez le microphone et, pour un appel vidéo, la caméra dans votre navigateur puis relancez l’appel.");
      setTimeout(closeOverlay, 1800);
      return;
    }
    const accessFailure = [
      "call_access_revoked",
      "call_access_denied",
      "call_not_joinable",
      "accept_call_before_joining",
      "conversation_not_accepted",
      "conversation_access_denied",
      "conversation_members_unavailable",
      "conversation_access_check_failed",
      "calls_not_allowed_for_this_contact",
      "provider_secret_store_unavailable",
      "invalid_session",
      "account_unavailable",
    ].includes(failureCode);
    if (accessFailure) {
      await leaveProvider();
      const callId = activeCall?.id;
      try { if (callId) await api("end", { call_id: callId }); } catch (_) {}
      activeCall = null;
      clearCallTimers();
      updateStatus("Appel indisponible", "La conversation, les droits d’accès ou la configuration du service ne permettent pas de rejoindre l’appel.");
      setTimeout(closeOverlay, 1200);
      return;
    }
    updateStatus("Connexion impossible", "Recherche automatique d’un autre fournisseur…");
    try {
      const switched = await api("failover", { call_id: activeCall.id });
      if (switched?.switch?.switched) {
        activeCall = switched.switch.call;
        providerVersion = Number(activeCall.provider_session_version);
        await leaveProvider();
        isJoining = false;
        await joinCurrentProvider();
      } else {
        updateStatus("Appel indisponible", "Aucun fournisseur gratuit ne peut reprendre cet appel.");
      }
    } catch (switchError) {
      updateStatus("Appel indisponible", "La connexion n’a pas pu être rétablie. Réessayez ou terminez l’appel.");
      console.error("[VAlex calls] failover failed", switchError);
    }
  } finally {
    isJoining = false;
  }
}

async function pollState(forceJoin = false) {
  if (!activeCall) return;
  try {
    const response = await api("state", { call_id: activeCall.id });
    const next = response.call;
    if (!next) return;
    const previousVersion = providerVersion;
    activeCall = next;
    latestState = next;
    if (["ended", "declined", "missed", "failed"].includes(next.status)) {
      incomingPending = false;
      await leaveProvider();
      updateStatus(statusLabel(next.status), "La session média est fermée.");
      activeCall = null;
      clearCallTimers();
      setTimeout(closeOverlay, 900);
      return;
    }
    if (incomingPending && next.status === "ringing") {
      // The callee must not join a media provider before accepting. Keep the
      // incoming overlay alive and remember the newest session generation.
      providerVersion = Number(next.provider_session_version);
      updateStatus("Appel entrant", "Le fournisseur a changé. Acceptez pour rejoindre la nouvelle salle.");
      return;
    }
    if (Number(next.provider_session_version) !== previousVersion || forceJoin) {
      await leaveProvider();
      providerVersion = Number(next.provider_session_version);
      updateStatus("Basculement automatique", "Reconnexion des deux participants au fournisseur suivant.");
      await joinCurrentProvider();
    } else {
      const status = next.status === "ringing"
        ? "Sonnerie en cours"
        : next.status === "switching" ? "Changement de fournisseur" : statusLabel(next.status);
      updateStatus(status);
    }
  } catch (error) {
    console.warn("[VAlex calls] state polling", error);
  }
}

function startCallTimers() {
  clearCallTimers();
  heartbeatTimer = setInterval(async () => {
    if (!activeCall || !providerSession) return;
    try {
      const response = await api("heartbeat", { call_id: activeCall.id });
      if (response.switch?.switched) {
        activeCall = response.switch.call;
        await pollState(true);
      }
    } catch (error) {
      console.warn("[VAlex calls] heartbeat", error);
    }
  }, HEARTBEAT_MS);
  stateTimer = setInterval(() => { void pollState(false); }, STATE_POLL_MS);
}

function clearCallTimers() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (stateTimer) clearInterval(stateTimer);
  heartbeatTimer = null;
  stateTimer = null;
}

async function endCurrentCall() {
  if (!activeCall || isEnding) return;
  isEnding = true;
  const call = activeCall;
  clearCallTimers();
  await leaveProvider();
  try {
    await api("end", { call_id: call.id });
  } catch (error) {
    console.warn("[VAlex calls] end", error);
  }
  activeCall = null;
  incomingCallId = null;
  incomingPending = false;
  isEnding = false;
  isSpeakerOn = false;
  isDataSaver = true;
  cameraFacingMode = "user";
  previousSpeakerDeviceId = null;
  updateStatus("Appel terminé", "La salle a été fermée.");
  setTimeout(closeOverlay, 700);
  toast("Appel terminé.");
}

async function toggleMute() {
  if (!providerSession) return;
  try {
    if (providerSession.provider === "livekit") {
      isMuted = !isMuted;
      await providerSession.room.localParticipant.setMicrophoneEnabled(!isMuted);
    } else if (providerSession.provider === "agora") {
      isMuted = !isMuted;
      await providerSession.microphone?.setMuted(isMuted);
    } else if (providerSession.provider === "cloudflare_realtimekit") {
      isMuted = !isMuted;
      if (isMuted) await providerSession.meeting.self.disableAudio(); else await providerSession.meeting.self.enableAudio();
    }
    const button = document.getElementById("valexCallMute");
    if (button) {
      button.classList.toggle("is-off", isMuted);
      button.setAttribute("aria-pressed", String(isMuted));
      button.innerHTML = (isMuted ? "×" : "◉") + "<small>" + (isMuted ? "Micro coupé" : "Micro") + "</small>";
    }
  } catch (error) {
    toast("Le microphone n’a pas pu être modifié.");
  }
}

async function toggleCamera() {
  if (!providerSession) return;
  try {
    if (providerSession.provider === "livekit") {
      isCameraOff = !isCameraOff;
      await providerSession.room.localParticipant.setCameraEnabled(!isCameraOff);
    } else if (providerSession.provider === "agora") {
      isCameraOff = !isCameraOff;
      await providerSession.camera?.setEnabled(!isCameraOff);
    } else if (providerSession.provider === "cloudflare_realtimekit") {
      isCameraOff = !isCameraOff;
      if (isCameraOff) await providerSession.meeting.self.disableVideo(); else await providerSession.meeting.self.enableVideo();
    }
    const button = document.getElementById("valexCallCamera");
    if (button) {
      button.classList.toggle("is-off", isCameraOff);
      button.setAttribute("aria-pressed", String(isCameraOff));
      button.innerHTML = (isCameraOff ? "×" : "▣") + "<small>" + (isCameraOff ? "Caméra coupée" : "Caméra") + "</small>";
    }
  } catch (_) {
    toast("La caméra n’a pas pu être modifiée.");
  }
}


function mediaDeviceLabel(device) {
  return String(device?.label || "").toLowerCase();
}

function findAlternateOutputDevice(devices, currentId, preferSpeaker) {
  const usable = (devices || []).filter((device) => device?.deviceId);
  if (preferSpeaker) {
    return usable.find((device) =>
      device.deviceId !== currentId &&
      /(speaker|haut.?parleur|loudspeaker|built.?in|internal)/i.test(mediaDeviceLabel(device)) &&
      !/(headphone|headset|earbud|earphone|bluetooth)/i.test(mediaDeviceLabel(device))
    ) || null;
  }
  return usable.find((device) => device.deviceId === previousSpeakerDeviceId) ||
    usable.find((device) => device.deviceId === "default") ||
    usable[0] ||
    null;
}

async function toggleSpeaker() {
  if (!providerSession) return;
  try {
    let devices = [];
    let currentId = null;
    if (providerSession.provider === "cloudflare_realtimekit") {
      const self = providerSession.meeting.self;
      devices = await self.getSpeakerDevices();
      currentId = self.getCurrentDevices()?.speaker?.deviceId || null;
      const target = findAlternateOutputDevice(devices, currentId, !isSpeakerOn);
      if (!target || target.deviceId === currentId) throw new Error("output_device_unavailable");
      if (!isSpeakerOn) previousSpeakerDeviceId = currentId;
      await self.setDevice(target);
    } else if (providerSession.provider === "livekit") {
      devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audiooutput");
      const currentId = await providerSession.room.getActiveDevice("audiooutput").catch(() => null);
      const target = findAlternateOutputDevice(devices, currentId, !isSpeakerOn);
      if (!target) throw new Error("output_device_unavailable");
      if (!isSpeakerOn) {
        previousSpeakerDeviceId = devices.find((device) => device.deviceId === "default")?.deviceId || null;
      }
      const switched = await providerSession.room.switchActiveDevice("audiooutput", target.deviceId, false);
      if (!switched) throw new Error("output_device_not_switched");
    } else if (providerSession.provider === "agora") {
      devices = await providerSession.agora.getPlaybackDevices();
      if (!devices?.length || !providerSession.remoteAudioTracks?.length) {
        throw new Error("output_device_unavailable");
      }
      const currentId = devices.find((device) => device.deviceId === previousSpeakerDeviceId)?.deviceId ||
        devices.find((device) => device.deviceId === "default")?.deviceId || null;
      const target = findAlternateOutputDevice(devices, currentId, !isSpeakerOn);
      if (!target) throw new Error("output_device_unavailable");
      if (!isSpeakerOn) {
        previousSpeakerDeviceId = devices.find((device) => device.deviceId === "default")?.deviceId || null;
      }
      await Promise.all(providerSession.remoteAudioTracks.map((track) => track.setPlaybackDevice(target.deviceId)));
    }

    isSpeakerOn = !isSpeakerOn;
    const button = document.getElementById("valexCallSpeaker");
    if (button) {
      button.classList.toggle("is-on", isSpeakerOn);
      button.setAttribute("aria-pressed", String(isSpeakerOn));
      button.innerHTML = (isSpeakerOn ? "◖))" : "◖)") +
        "<small>" + (isSpeakerOn ? "Haut-parleur ON" : "Haut-parleur") + "</small>";
    }
  } catch (_) {
    toast("Le navigateur ne permet pas de changer séparément la sortie audio sur cet appareil. Utilisez le sélecteur audio du téléphone.");
  }
}

async function flipCamera() {
  if (!providerSession || !activeCall || activeCall.call_type !== "video") return;
  try {
    if (providerSession.provider === "cloudflare_realtimekit") {
      const self = providerSession.meeting.self;
      const devices = await self.getVideoDevices();
      const currentId = self.getCurrentDevices()?.video?.deviceId || null;
      const target = (devices || []).find((device) => device.deviceId !== currentId);
      if (target) {
        await self.setDevice(target);
      } else {
        throw new Error("second_camera_unavailable");
      }
    } else if (providerSession.provider === "livekit") {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
      const publication = providerSession.room.localParticipant.getTrackPublication(providerSession.LK.Track.Source.Camera);
      const currentId = publication?.track?.mediaStreamTrack?.getSettings?.().deviceId || null;
      const target = devices.find((device) => device.deviceId !== currentId);
      if (target) {
        const switched = await providerSession.room.switchActiveDevice("videoinput", target.deviceId, false);
        if (!switched) throw new Error("camera_device_not_switched");
        const currentPublication = providerSession.room.localParticipant.getTrackPublication(providerSession.LK.Track.Source.Camera);
        const facing = currentPublication?.track?.mediaStreamTrack?.getSettings?.().facingMode;
        if (facing === "user" || facing === "environment") cameraFacingMode = facing;
      } else {
        cameraFacingMode = cameraFacingMode === "user" ? "environment" : "user";
        const publication = providerSession.room.localParticipant.getTrackPublication(providerSession.LK.Track.Source.Camera);
        if (!publication?.track) throw new Error("local_camera_track_unavailable");
        await publication.track.restartTrack({
          facingMode: cameraFacingMode,
          resolution: {
            width: isDataSaver ? 320 : 640,
            height: isDataSaver ? 240 : 480,
          },
          frameRate: isDataSaver ? 15 : 24,
        });
      }
    } else if (providerSession.provider === "agora") {
      const devices = await providerSession.agora.getCameras();
      const currentId = providerSession.camera?.getMediaStreamTrack?.().getSettings?.().deviceId || null;
      const target = (devices || []).find((device) => device.deviceId !== currentId);
      if (target) {
        await providerSession.camera.setDevice(target.deviceId);
        const facing = providerSession.camera.getMediaStreamTrack?.().getSettings?.().facingMode;
        if (facing === "user" || facing === "environment") cameraFacingMode = facing;
      } else {
        cameraFacingMode = cameraFacingMode === "user" ? "environment" : "user";
        await providerSession.camera.setDevice({ facingMode: cameraFacingMode });
      }
    }

    const button = document.getElementById("valexCallFlip");
    if (button) button.classList.toggle("is-on");
  } catch (_) {
    toast("La caméra avant/arrière n’a pas pu être changée sur cet appareil.");
  }
}

function updateDataSaverButton() {
  const button = document.getElementById("valexCallData");
  if (!button) return;
  button.classList.toggle("is-on", isDataSaver);
  button.setAttribute("aria-pressed", String(isDataSaver));
  button.setAttribute("aria-label", isDataSaver ? "Économie de données activée" : "Qualité vidéo standard activée");
  button.innerHTML = "⌁<small>" + (isDataSaver ? "Économie ON" : "Qualité standard") + "</small>";
}

async function toggleDataSaver() {
  if (!providerSession || !activeCall || activeCall.call_type !== "video") return;
  const nextValue = !isDataSaver;
  const quality = nextValue
    ? { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15 } }
    : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } };
  try {
    if (providerSession.provider === "cloudflare_realtimekit") {
      await providerSession.meeting.self.updateVideoConstraints(quality);
    } else if (providerSession.provider === "livekit") {
      const publication = providerSession.room.localParticipant.getTrackPublication(providerSession.LK.Track.Source.Camera);
      if (!publication?.track) throw new Error("local_camera_track_unavailable");
      await publication.track.restartTrack({
        facingMode: cameraFacingMode,
        resolution: {
          width: nextValue ? 320 : 640,
          height: nextValue ? 240 : 480,
        },
        frameRate: nextValue ? 15 : 24,
      });
    } else if (providerSession.provider === "agora") {
      await providerSession.camera.setEncoderConfiguration({
        width: nextValue ? 320 : 640,
        height: nextValue ? 240 : 480,
        frameRate: nextValue ? 15 : 24,
        bitrateMin: nextValue ? 100 : 300,
        bitrateMax: nextValue ? 200 : 500,
      });
      if (typeof providerSession.camera.setOptimizationMode === "function") {
        await providerSession.camera.setOptimizationMode("motion");
      }
    }
    isDataSaver = nextValue;
    updateDataSaverButton();
    toast(isDataSaver ? "Économie de données activée : vidéo basse résolution." : "Qualité vidéo standard activée.");
  } catch (_) {
    toast("Le réglage de qualité vidéo n’a pas pu être appliqué.");
  }
}

async function acceptIncoming() {
  if (!activeCall) return;
  try {
    const response = await api("accept", { call_id: activeCall.id });
    activeCall = response.call;
    incomingPending = false;
    providerVersion = Number(activeCall.provider_session_version || 0);
    incomingCallId = null;
    isMuted = false;
    isCameraOff = false;
    isSpeakerOn = false;
    isDataSaver = true;
    cameraFacingMode = "user";
    previousSpeakerDeviceId = null;
    renderControls("active");
    await joinCurrentProvider();
    startCallTimers();
  } catch (error) {
    toast("Impossible d’accepter cet appel.");
    console.error("[VAlex calls] accept", error);
  }
}

async function declineIncoming() {
  if (!activeCall) return;
  const id = activeCall.id;
  incomingPending = false;
  clearCallTimers();
  try { await api("decline", { call_id: id }); } catch (_) {}
  activeCall = null;
  incomingCallId = null;
  closeOverlay();
}

async function showIncoming(call) {
  if (activeCall || incomingCallId === call.id) return;
  incomingCallId = call.id;
  activeCall = call;
  incomingPending = true;
  providerVersion = Number(call.provider_session_version || 0);
  isMuted = false;
  isCameraOff = false;
  isSpeakerOn = false;
  isDataSaver = true;
  cameraFacingMode = "user";
  previousSpeakerDeviceId = null;
  showOverlay(call, "incoming");
  // Keep the incoming overlay synchronized if the caller ends or switches
  // provider before the recipient accepts.
  startCallTimers();
}

async function pollIncoming() {
  if (!userId || activeCall || document.hidden) return;
  try {
    const response = await api("incoming");
    const call = (response.calls || [])[0];
    if (call) await showIncoming(call);
  } catch (_) {
    // Signed-out and transient states are deliberately quiet.
  }
}

async function start({ threadId, targetId, targetName, callType = "audio", sb: client } = {}) {
  if (activeCall) throw new Error("Un appel est déjà actif.");
  const current = appContext();
  sb = client || current.sb;
  if (!sb || !userId) {
    const ready = await waitForSupabase();
    sb = client || ready.sb || sb;
    userId = ready.userId || userId;
  }
  if (!sb || !userId) throw new Error("Connectez-vous à VAlex pour passer un appel.");
  const response = await api("start", { thread_id: threadId, call_type: callType });
  activeCall = response.call;
  isMuted = false;
  isCameraOff = false;
  isSpeakerOn = false;
  isDataSaver = true;
  cameraFacingMode = "user";
  previousSpeakerDeviceId = null;
  showOverlay(activeCall, "outgoing");
  startCallTimers();
  await joinCurrentProvider();
  return activeCall;
}

function removeCallNotificationSubscription() {
  if (callNotificationChannel && sb?.removeChannel) {
    void sb.removeChannel(callNotificationChannel);
  }
  callNotificationChannel = null;
  callNotificationChannelUserId = null;
}

function attachCallNotificationSubscription() {
  if (!userId || !sb?.channel) return;
  if (callNotificationChannel && callNotificationChannelUserId === userId) return;
  removeCallNotificationSubscription();

  const subscribedUserId = userId;
  callNotificationChannelUserId = subscribedUserId;
  const channel = sb.channel("valex-call-notifications-" + subscribedUserId);
  const onCallSessionChange = (payload) => {
    const row = payload?.new || payload?.old || {};
    if (activeCall && String(activeCall.id) === String(row.id)) {
      void pollState(false);
      return;
    }
    if (!activeCall && row.target_user_id === subscribedUserId && row.status === "ringing") {
      void pollIncoming();
    }
  };
  callNotificationChannel = channel
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "notifications",
      filter: "user_id=eq." + subscribedUserId,
    }, (payload) => {
      // RLS limits this stream to the signed-in recipient's own notifications.
      if (payload?.new?.kind === "call_incoming") void pollIncoming();
    })
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "call_sessions",
      filter: "created_by=eq." + subscribedUserId,
    }, onCallSessionChange)
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "call_sessions",
      filter: "target_user_id=eq." + subscribedUserId,
    }, onCallSessionChange)
    .subscribe((status) => {
      if (status === "SUBSCRIBED") void pollIncoming();
    });
}

function startIncomingPolling() {
  if (!userId || !sb) return;
  attachCallNotificationSubscription();
  if (!incomingTimer) incomingTimer = setInterval(() => { void pollIncoming(); }, CALL_POLL_MS);
  void pollIncoming();
}

function attachAuthListener() {
  const context = appContext();
  if (!context.sb || authListenerAttached || !context.sb.auth?.onAuthStateChange) return;
  authListenerAttached = true;
  context.sb.auth.onAuthStateChange((_event, session) => {
    userId = session?.user?.id || null;
    if (userId) {
      startIncomingPolling();
    } else {
      if (incomingTimer) clearInterval(incomingTimer);
      incomingTimer = null;
      removeCallNotificationSubscription();
      clearCallTimers();
      void leaveProvider();
      activeCall = null;
      incomingCallId = null;
      incomingPending = false;
      closeOverlay();
    }
  });
}

async function initialize() {
  style();
  const first = appContext();
  if (first.sb) sb = first.sb;
  attachAuthListener();
  const context = await waitForSupabase();
  sb = context.sb || sb;
  userId = context.userId;
  attachAuthListener();
  if (userId) startIncomingPolling();
}

window.VAlexCalls = Object.freeze({ start, end: endCurrentCall, initialize });

initialize().catch((error) => console.warn("[VAlex calls] initialization", error));
